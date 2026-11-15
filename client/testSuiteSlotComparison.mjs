// Uses isolated API responses and the actual routed React application; no database.
// Supply an installed Playwright entry point via REQ47_PLAYWRIGHT_MODULE if needed.
import assert from "node:assert/strict";
import { createServer } from "vite";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";

const moduleName = process.env.REQ47_PLAYWRIGHT_MODULE || "playwright";
const imported = await import(path.isAbsolute(moduleName) ? pathToFileURL(moduleName).href : moduleName);
const { chromium } = imported.default || imported;
const root = fileURLToPath(new URL(".", import.meta.url));
const vite = await createServer({ root, configFile: path.join(root, "vite.config.js"), logLevel: "error", server: { host: "127.0.0.1", port: 0 } });
let browser;
const slots = [{ id: "slot1", day: "MONDAY", startTime: "08:30", endTime: "10:00", room: "H1", maximumCapacity: 10, assignedStudentCount: 3 }];
const group = (groupNumber, fields = {}) => ({ groupNumber, slots, remainingSeats: 7, clashes: [], restrictions: [], available: true, ...fields });
const comparison = {
  student: { studentId: "61-10001", fullName: "Test Student" }, course: { code: "CSEN501" }, componentType: "LECTURE",
  snapshotChanged: true, current: group(1), alternatives: [
    group(2, { isRequested: true }),
    group(3, { remainingSeats: 0, available: false }),
    group(4, { available: false, clashes: [{ courseCode: "CSEN502", componentType: "LAB", groupNumber: 1, day: "TUESDAY", startTime: "10:00", endTime: "11:30" }] }),
    group(5, { available: false, restrictions: ["The selected tutorial belongs to a different lecture group."] }),
  ],
};
const requests = [1, 2].map((id) => ({
  id: String(id).padStart(24, "0"), student: comparison.student, course: comparison.course,
  currentSlot: { ...slots[0], groupNumber: 1 }, componentType: "LECTURE", status: "PENDING",
}));
let mode = "success";
let release;
const pendingReleases = [];
let passed = 0;
try {
  await vite.listen();
  const url = `http://127.0.0.1:${vite.httpServer.address().port}`;
  browser = await chromium.launch({ headless: true });
  const context = await browser.newContext();
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  page.setDefaultNavigationTimeout(15000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => { if (message.type() === "error") console.error("Browser console:", message.text()); });
  page.on("requestfailed", (request) => console.error("Browser request:", request.url(), request.failure()));
  await page.route("https://fonts.googleapis.com/**", (route) => route.fulfill({ contentType: "text/css", body: "" }));
  const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET, OPTIONS" };
  await page.route("http://localhost:5000/api/**", (route) => route.fulfill({ headers, json: {} }));
  await page.route("http://localhost:5000/api/notifications", (route) => route.fulfill({
    headers, json: { notifications: [] },
  }));
  await page.route("http://localhost:5000/api/advising-students", (route) => route.fulfill({
    headers,
    json: { total: 0, summary: { assignedToMe: 0, waitingOnStep: 0 }, academicTerm: null, students: [] },
  }));
  await page.route("http://localhost:5000/api/advising-students/graduation-plans", (route) => route.fulfill({
    headers, json: { students: [], submitted: [] },
  }));
  await page.route("http://localhost:5000/api/slot-change-requests**", async (route) => {
    if (!route.request().url().includes("/comparison")) {
      return route.fulfill({ headers, json: { requests, filterOptions: { advisors: [], courses: [] } } });
    }
    const selectedMode = mode;
    if (selectedMode === "delay") await new Promise((resolve) => {
      pendingReleases.push(resolve);
      release = () => pendingReleases.splice(0).forEach((finish) => finish());
    });
    if (selectedMode === "error") return route.fulfill({ headers, status: 409, json: { message: "The requested component is no longer in the student's schedule." } });
    return route.fulfill({ headers, json: { ...comparison, alternatives: selectedMode === "empty" ? [] : comparison.alternatives } });
  });
  const enter = async (role) => {
    await page.goto(`${url}/login`);
    await page.evaluate((userRole) => {
      localStorage.setItem("gucToken", "isolated-ui-token");
      localStorage.setItem("gucUser", JSON.stringify({ id: "test-user", role: userRole, fullName: "Test Staff" }));
    }, role);
    await page.goto(`${url}/advising/slot-change-requests`);
    await page.getByRole("button", { name: /Compare alternatives for/ }).first().waitFor().catch(async (error) => {
      console.error({ url: page.url(), errors, body: await page.locator("body").innerText() });
      throw error;
    });
  };
  const panel = page.getByRole("dialog", { name: "Slot comparison" });
  const waitText = async (locator, text) => { await locator.getByText(text, { exact: false }).first().waitFor(); };
  await enter("ADVISOR");
  await page.getByRole("button", { name: /Compare alternatives for/ }).first().click();
  await waitText(panel, "Current group 1");
  for (const text of ["7 remaining", "Student requested", "Full", "CSEN502 LAB", "different lecture group", "live schedule", "No timetable clashes"]) {
    await waitText(panel, text);
  }
  assert.equal(await panel.getByRole("row").count(), 6);
  console.log("PASS advisor sees current slot, alternatives, seats, clashes, restrictions and stale-snapshot warning"); passed++;
  await panel.getByRole("button", { name: "Close comparison" }).click();
  assert.equal(await panel.count(), 0);
  mode = "delay";
  await page.getByRole("button", { name: /Compare alternatives for/ }).first().click();
  await waitText(panel, "Loading slot comparison");
  await page.waitForFunction(() => document.querySelector('[aria-label="Slot comparison"]').getAttribute("aria-busy") === "true");
  while (!release) await new Promise((resolve) => setTimeout(resolve, 10));
  // A new comparison must not be overwritten by an earlier modal's response.
  await page.keyboard.press("Escape");
  await panel.waitFor({ state: "detached" });
  mode = "empty";
  await page.getByRole("button", { name: /Compare alternatives for/ }).nth(1).click();
  await waitText(panel, "No alternative groups");
  release();
  await page.waitForLoadState("networkidle");
  await waitText(panel, "No alternative groups");
  console.log("PASS loading, close, empty alternatives and overlapping requests"); passed++;
  await panel.getByRole("button", { name: "Close comparison" }).click();
  mode = "error";
  await page.getByRole("button", { name: /Compare alternatives for/ }).first().click();
  await waitText(panel, "no longer in the student's schedule");
  mode = "success";
  await panel.getByRole("button", { name: "Retry comparison" }).click();
  await waitText(panel, "Current group 1");
  console.log("PASS API error is displayed and retry succeeds"); passed++;
  await enter("COORDINATOR");
  await page.getByRole("button", { name: /Compare alternatives for/ }).first().click();
  await waitText(panel, "Current group 1");
  await page.setViewportSize({ width: 390, height: 844 });
  await waitText(panel, "Alternative group 2");
  assert.ok(await panel.locator("table").isVisible());
  console.log("PASS coordinator comparison remains accessible at mobile width"); passed++;
  await page.evaluate(() => localStorage.setItem("gucUser", JSON.stringify({ role: "ADMINISTRATOR", fullName: "Test Administrator" })));
  await page.reload();
  await page.waitForURL("**/home");
  assert.equal(await page.getByRole("button", { name: /Compare alternatives for/ }).count(), 0);
  console.log("PASS existing route guard excludes administrator from the advising comparison page"); passed++;
  assert.deepEqual(errors, []);
  console.log(`Requirement 47 UI: ${passed} checks passed.`);
} finally {
  if (release) release();
  if (browser) await browser.close();
  await vite.close();
}
