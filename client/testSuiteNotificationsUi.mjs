// Actual notification route and header with intercepted APIs; no database writes.
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";

const userKey = "notifications-ui-user";
const storageKey = `notifications:last-opened:${userKey}`;
const firstId = "a".repeat(24);
const secondId = "b".repeat(24);
const notifications = [
  { _id: firstId, title: "Schedule ready", message: "Your weekly schedule is ready for review.", isRead: false, createdAt: "2026-11-09T10:00:00Z" },
  { _id: secondId, title: "Advisor response", message: "Your Advisor responded to the request.", isRead: false, createdAt: "2026-11-08T09:00:00Z" },
];
const state = { mode: "valid", read: new Set(), failures: new Set(), gates: new Map() };
const writes = [];
const errors = [];
const unexpected = [];
const results = [];
const releases = [];
const gate = (id) => {
  let release;
  state.gates.set(id, new Promise((resolve) => { release = resolve; }));
  releases.push(release);
  return () => { release(); state.gates.delete(id); };
};
const check = async (name, run) => { await run(); results.push({ name, status: "PASS" }); console.log(`PASS ${name}`); };
const root = fileURLToPath(new URL(".", import.meta.url));
const vite = await createServer({ root, cacheDir: "node_modules/.vite-notifications-ui", logLevel: "error", server: { host: "127.0.0.1", port: 0 } });
let browser;
try {
  await vite.listen();
  const origin = `http://127.0.0.1:${vite.httpServer.address().port}`;
  browser = await chromium.launch({ channel: "msedge", headless: true });
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  await context.addInitScript(({ userKey, storageKey }) => {
    localStorage.setItem("gucToken", "isolated-notifications-token");
    localStorage.setItem("gucUser", JSON.stringify({ id: userKey, role: "ADMINISTRATOR", fullName: "Notification Reviewer", email: "reviewer@example.invalid" }));
    if (!localStorage.getItem(storageKey)) localStorage.setItem(storageKey, "1");
    window.notificationSeenEvents = [];
    window.addEventListener("guc:notifications-seen", (event) => window.notificationSeenEvents.push(event.detail));
  }, { userKey, storageKey });
  const routeApi = async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, body: "" });
    if (path === "/api/courses") return route.fulfill({ json: { courses: [] } });
    if (path === "/api/notifications" && request.method() === "GET") {
      if (state.mode === "missing") return route.fulfill({ json: {} });
      if (state.mode === "null") return route.fulfill({ json: { notifications: null } });
      if (state.mode === "invalid-row") return route.fulfill({ json: { notifications: [null] } });
      if (state.mode === "error") return route.fulfill({ status: 503, json: { message: "Notification service unavailable. Please retry." } });
      return route.fulfill({ json: { notifications: state.mode === "empty" ? [] : notifications.map((notification) => ({ ...notification, isRead: state.read.has(notification._id) })) } });
    }
    const match = path.match(/^\/api\/notifications\/([a-f0-9]{24})\/read$/);
    if (match && request.method() === "PATCH") {
      const id = match[1];
      writes.push(id);
      if (state.gates.has(id)) await state.gates.get(id);
      if (state.failures.has(id)) return route.fulfill({ status: 500, json: { message: "Could not mark this notification. Try again." } });
      state.read.add(id);
      return route.fulfill({ json: { message: "Notification marked as read." } });
    }
    unexpected.push(`${request.method()} ${path}`);
    return route.fulfill({ status: 404, json: { message: "No notification fixture for this request." } });
  };
  await context.route("http://localhost:5000/**", routeApi);
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  page.on("pageerror", (error) => errors.push(error.message));
  const row = (title) => page.getByRole("row").filter({ has: page.getByText(title, { exact: true }) });

  await check("Failed or malformed notification loads keep the page recoverable and leave new notifications unacknowledged", async () => {
    await page.goto(`${origin}/courses`);
    await page.locator(".notification-unread").waitFor();
    await page.getByRole("button", { name: "Notifications", exact: true }).click();
    await page.locator(".notification-preview-list").waitFor();
    state.mode = "missing";
    await page.getByRole("link", { name: "All notifications", exact: true }).click();
    await page.getByRole("heading", { name: "Notifications", exact: true }).waitFor();
    for (const mode of ["missing", "null", "invalid-row", "error"]) {
      if (mode !== "missing") {
        state.mode = mode;
        await page.getByRole("button", { name: "Try again", exact: true }).click();
      }
      await page.getByRole("alert").waitFor();
      assert.equal(await page.evaluate((key) => localStorage.getItem(key), storageKey), "1");
      assert.equal(await page.evaluate(() => window.notificationSeenEvents.length), 0);
      assert.equal(await page.locator(".notification-unread").isVisible(), true);
      assert.equal(await page.getByRole("link", { name: "Home", exact: true }).getAttribute("href"), "/home");
    }
  });

  await check("Successful retry acknowledges the loaded list and updates the header badge immediately", async () => {
    state.mode = "valid";
    await page.getByRole("button", { name: "Try again", exact: true }).click();
    await row("Schedule ready").waitFor();
    await row("Advisor response").waitFor();
    assert.ok(Number(await page.evaluate((key) => localStorage.getItem(key), storageKey)) > 1);
    assert.equal(await page.evaluate(() => window.notificationSeenEvents.length), 1);
    assert.equal(await page.evaluate(() => window.notificationSeenEvents[0].userKey), userKey);
    await page.locator(".notification-unread").waitFor({ state: "hidden" });
    assert.equal(await page.getByRole("alert").count(), 0);
  });

  await check("Concurrent mark-as-read actions retain independent pending states and block duplicate writes", async () => {
    const releaseFirst = gate(firstId);
    const releaseSecond = gate(secondId);
    const firstRow = row("Schedule ready");
    const secondRow = row("Advisor response");
    await firstRow.getByRole("button", { name: "Mark as read", exact: true }).evaluate((button) => { button.click(); button.click(); });
    await secondRow.getByRole("button", { name: "Mark as read", exact: true }).click();
    await firstRow.getByRole("button", { name: "Marking...", exact: true }).waitFor();
    await secondRow.getByRole("button", { name: "Marking...", exact: true }).waitFor();
    assert.equal(await firstRow.getAttribute("aria-busy"), "true");
    assert.equal(await secondRow.getAttribute("aria-busy"), "true");
    releaseFirst();
    await firstRow.getByText("Read", { exact: true }).waitFor();
    assert.equal(await secondRow.getByRole("button", { name: "Marking...", exact: true }).isDisabled(), true);
    assert.equal(await secondRow.getAttribute("aria-busy"), "true");
    releaseSecond();
    await secondRow.getByText("Read", { exact: true }).waitFor();
    assert.deepEqual(writes, [firstId, secondId]);
    assert.equal(await secondRow.getAttribute("aria-busy"), "false");
    await page.locator(".page-description").filter({ hasText: "0 unread notifications." }).waitFor();
  });

  await check("A mark-as-read failure remains beside its row, preserves the list and retries by keyboard", async () => {
    state.read.clear();
    state.failures.add(firstId);
    await page.reload();
    const firstRow = row("Schedule ready");
    const secondRow = row("Advisor response");
    await firstRow.getByRole("button", { name: "Mark as read", exact: true }).click();
    await firstRow.getByRole("alert").filter({ hasText: "Could not mark this notification." }).waitFor();
    assert.equal(await firstRow.getByText("Unread", { exact: true }).isVisible(), true);
    assert.equal(await secondRow.getByRole("button", { name: "Mark as read", exact: true }).isEnabled(), true);
    const details = firstRow.getByText("Details", { exact: true });
    await details.focus();
    await page.keyboard.press("Enter");
    await firstRow.getByText(notifications[0].message, { exact: true }).waitFor();
    await page.keyboard.press("Enter");
    await firstRow.getByText(notifications[0].message, { exact: true }).waitFor({ state: "hidden" });
    state.failures.delete(firstId);
    const mark = firstRow.getByRole("button", { name: "Mark as read", exact: true });
    await mark.focus();
    await page.keyboard.press("Enter");
    await firstRow.getByText("Read", { exact: true }).waitFor();
    assert.equal(await firstRow.getByRole("alert").count(), 0);
    assert.equal(await secondRow.getByText("Unread", { exact: true }).isVisible(), true);
  });

  await check("Touch users can disclose a notification and mark it as read without page overflow", async () => {
    const touch = await browser.newContext({ hasTouch: true, viewport: { width: 390, height: 844 }, storageState: await context.storageState() });
    try {
      await touch.route("http://localhost:5000/**", routeApi);
      const touchPage = await touch.newPage();
      touchPage.setDefaultTimeout(12000);
      touchPage.on("pageerror", (error) => errors.push(error.message));
      await touchPage.goto(`${origin}/notifications`);
      const secondRow = touchPage.getByRole("row").filter({ has: touchPage.getByText("Advisor response", { exact: true }) });
      await secondRow.getByText("Details", { exact: true }).tap();
      await secondRow.getByText(notifications[1].message, { exact: true }).waitFor();
      await secondRow.getByRole("button", { name: "Mark as read", exact: true }).tap();
      await secondRow.getByText("Read", { exact: true }).waitFor();
      assert.ok(await touchPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    } finally { await touch.close(); }
  });

  await check("An empty successful notification list has an honest empty state and acknowledges the visit", async () => {
    state.mode = "empty";
    await page.reload();
    await page.getByText("You have no notifications.", { exact: true }).waitFor();
    assert.equal(await page.evaluate(() => window.notificationSeenEvents.length), 1);
    assert.equal(await page.getByRole("button", { name: "Mark as read", exact: true }).count(), 0);
  });

  await check("No unexpected API requests or unhandled browser errors", async () => {
    assert.deepEqual(unexpected, []);
    assert.deepEqual(errors, []);
  });
  await writeFile(new URL("../docs/integration-2026-11-09/notifications-ui.json", import.meta.url), JSON.stringify({ passed: results.length, results, api: "isolated fixtures", database: "not used" }, null, 2));
  console.log(`${results.length} notification UI checks passed.`);
  await context.close();
} finally {
  releases.forEach((release) => release());
  await browser?.close();
  await vite.close();
}
