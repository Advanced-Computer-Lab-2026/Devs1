import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { createServer } from "vite";
import { chromium } from "playwright";

const server = await createServer({ logLevel: "error", server: { host: "127.0.0.1", port: 0 } });
await server.listen();
const browser = await chromium.launch({ channel: "msedge", headless: true });
const context = await browser.newContext();
const page = await context.newPage();
const errors = [];
page.on("pageerror", error => errors.push(error.message));
await page.addInitScript(() => {
  localStorage.setItem("gucToken", "fixture");
  localStorage.setItem("gucUser", JSON.stringify({ id: "student", role: "STUDENT", studentType: "NORMAL", fullName: "Test Student" }));
});
const schedule = { scheduleId: "s1", type: "STANDARD", status: "PROCESSED", registeredCreditHours: 18,
  courses: Array.from({ length: 6 }, (_, index) => ({ courseId: `c${index}`, code: `CSEN ${101 + index}`, name: `Computing ${index}`, creditHours: 3 })),
  weeklyActivities: [{ dayName: "MONDAY", startTime: "08:15", endTime: "09:45", courseCode: "CSEN 101", type: "LECTURE", room: "H1" }], daysOff: [] };
const notifications = Array.from({ length: 8 }, (_, index) => ({ _id: `n${index}`, title: `Schedule notice ${index + 1}`, message: "Your university schedule has been updated. Please review your latest timetable.", isRead: index % 2 === 0 }));
let mode = "populated", scheduleStatus = "PROCESSED", gate = Promise.resolve(), release = () => {};
const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
const box = selector => page.locator(selector).boundingBox();
try {
  await page.route("https://fonts.googleapis.com/**", r => r.fulfill({ contentType: "text/css", body: "" }));
  await page.route("http://localhost:5000/api/**", async r => {
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
    if (r.request().method() === "OPTIONS") return r.fulfill({ status: 204, headers });
    assert.equal(r.request().method(), "GET", "Navigation does not mutate data");
    await gate;
    const path = new URL(r.request().url()).pathname;
    const json = path.includes("swap-requests") ? { requests: [] }
      : path.endsWith("swap-groups") ? { eligibleGroups: [], currentGroupNumber: 1 }
        : path.includes("/schedules/") ? { ...schedule, status: scheduleStatus }
          : path.includes("academic-terms") ? { term: { wholeScheduleSwapDeadline: "2099-01-01T00:00:00Z" } }
            : path.includes("calendar") ? { status: "DISCONNECTED", configured: false }
              : { notifications: mode === "empty" ? [] : notifications };
    await r.fulfill({ headers, status: mode === "error" && path.includes("notifications") ? 503 : 200, json });
  });
  await mkdir("../docs/screenshots/normal-home", { recursive: true });
  for (const [width, height] of [[1440, 900], [1280, 600], [768, 900], [390, 844], [320, 568]]) {
    await page.setViewportSize({ width, height });
    gate = new Promise(resolve => { release = resolve; });
    await page.goto(origin + "/home");
    await page.locator(".content-skeleton-notifications .skeleton-card").first().waitFor();
    assert.equal(await page.locator(".content-skeleton-notifications .skeleton-card").count(), 6);
    const before = await box(".standard-student-notices");
    assert.equal(await page.locator(".content-skeleton .loading-indicator").count(), 0);
    if (width === 1440) await page.screenshot({ path: "../docs/screenshots/normal-home/loading.png" });
    release();
    await page.locator(".student-home-notification-list li").first().waitFor();
    assert.equal(await page.locator(".student-home-notification-list li").count(), 8);
    assert.equal(await page.getByRole("heading", { name: "Schedule options", exact: true }).count(), 0);
    assert.equal(await page.locator('a[href="/my/academic-history"], a[href="/schedule/swap-groups"], a[href="/schedule/swap-requests"]').count(), 0);
    const after = await box(".standard-student-notices");
    for (const key of ["x", "y", "width", "height"]) assert(Math.abs(before[key] - after[key]) <= 1, `${width}: notification ${key} stays stable ${JSON.stringify({before, after})}`);
    if (width > 880) {
      const week = await box(".standard-student-week");
      assert(Math.abs(after.y - week.y) <= 1 && Math.abs(after.y + after.height - week.y - week.height) <= 1, "Notifications fill the complete sidebar height");
      assert(await page.locator(".student-home-notification-list li").nth(3).evaluate(el => el.getBoundingClientRect().bottom <= el.closest(".standard-student-notification-preview").getBoundingClientRect().bottom));
    }
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.getByRole("link", { name: "All notifications" }).click();
    await page.waitForURL(origin + "/notifications");
    await page.goto(origin + "/home");
    await page.getByRole("link", { name: "View schedule" }).click();
    await page.getByRole("link", { name: "New swap request", exact: true }).waitFor();
    assert.equal(await page.getByRole("link", { name: "View swap requests", exact: true }).getAttribute("href"), "/schedule/swap-requests");
    console.log(`PASS ${width}×${height}: full-height notifications, matching skeleton, removed shortcuts and schedule actions`);
  }
  await page.goto(origin + "/home");
  await page.locator(".student-home-notification-list li").first().waitFor();
  await page.locator(".standard-student-notices").scrollIntoViewIfNeeded();
  await page.screenshot({ path: "../docs/screenshots/normal-home/mobile.png" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(origin + "/home");
  await page.locator(".student-home-notification-list li").first().waitFor();
  await page.screenshot({ path: "../docs/screenshots/normal-home/loaded.png" });
  await page.getByRole("link", { name: "View schedule" }).click();
  await page.getByRole("link", { name: "New swap request", exact: true }).click();
  await page.waitForURL(origin + "/schedule/swap-groups");
  await page.getByText("No eligible swap destinations are available", { exact: false }).waitFor();
  await page.goto(origin + "/my/schedule");
  await page.getByRole("link", { name: "View swap requests", exact: true }).click();
  await page.waitForURL(origin + "/schedule/swap-requests");
  await page.getByRole("heading", { name: "Open requests", exact: true }).waitFor();
  for (mode of ["empty", "error"]) {
    await page.goto(origin + "/home");
    await page.getByText(mode === "empty" ? "You have no notifications." : "Unable to load notifications.", { exact: true }).waitFor();
  }
  mode = "populated";
  for (scheduleStatus of ["NOT_STARTED", "DRAFT", "READY_FOR_STUDENT_REVIEW", "READY_TO_PROCESS", "REOPENED"]) {
    await page.goto(origin + "/my/schedule");
    assert(await page.getByRole("button", { name: "New swap request", exact: true }).isDisabled());
    await page.getByText("Your schedule must be processed before you can submit a swap request.", { exact: true }).waitFor();
    assert.equal(await page.getByText("Checking the swap deadline...", { exact: true }).count(), 0);
  }
  await page.getByRole("link", { name: "View swap requests", exact: true }).click();
  await page.getByRole("heading", { name: "Submitted requests", exact: true }).waitFor();
  assert.deepEqual(errors, []);
  console.log("PASS both swap destinations, unprocessed restriction/message, existing request access, empty/error states, no mutations or runtime errors");
} finally { release(); await browser.close(); await server.close(); }
