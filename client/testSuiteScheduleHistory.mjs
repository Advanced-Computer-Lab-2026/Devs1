// Requirement 123 UI. Uses isolated API responses shaped like the real backend
// and the actual routed React application; no database.
// Supply an installed Playwright entry point via SCHEDULE_HISTORY_PLAYWRIGHT_MODULE if needed.
import assert from "node:assert/strict";
import { createServer } from "vite";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";

const moduleName = process.env.SCHEDULE_HISTORY_PLAYWRIGHT_MODULE || "playwright";
const imported = await import(path.isAbsolute(moduleName) ? pathToFileURL(moduleName).href : moduleName);
const { chromium } = imported.default || imported;
const root = fileURLToPath(new URL(".", import.meta.url));
const vite = await createServer({ root, configFile: path.join(root, "vite.config.js"), logLevel: "error", server: { host: "127.0.0.1", port: 0 } });

const entry = (id, studentId, studentName, action, version, staff, reason) => ({
  id, studentId, studentName, action, scheduleVersion: version, academicTerm: "Winter 2026/2027",
  staff, occurredAt: `2026-11-0${version}T10:00:00.000Z`, reopeningReason: action === "REOPENED" ? reason : null,
});
const coordinatorStaff = { fullName: "Main Coordinator", email: "coordinator@guc.edu.eg", role: "COORDINATOR" };
const advisorStaff = { fullName: "Sara Advisor", email: "sara.advisor@guc.edu.eg", role: "ADVISOR" };
const entries = [
  entry("e3", "61-00001", "Advising One", "REOPENED", 3, coordinatorStaff, "Student passed a makeup exam."),
  entry("e2", "61-00002", "Advising Two", "PROCESSED", 2, advisorStaff),
  entry("e1", "61-00001", "Advising One", "PROCESSED", 2, advisorStaff),
];
const row = { id: "s1", userId: "u1", studentId: "61-00001", fullName: "Advising One", email: "one@student.guc.edu.eg",
  studentType: "ADVISING", major: "CS", currentSemester: 5, academicStanding: "GOOD_ACADEMIC_STANDING", accountStatus: "ACTIVE",
  studyGroup: "1", schedule: null, advisor: null, lastUpdatedAt: "2026-11-01T10:00:00.000Z",
  workflow: { status: "DRAFT", label: "Draft", blockingStep: "Advisor to complete the draft", waitingOn: "ADVISOR" } };
const summary = { advisingReasons: [], creditHourAllowance: { allowedHours: 21, probation: false, standardHours: 21, currentSemester: 5 },
  workflow: { status: "DRAFT", label: "Draft", blockingStep: "Advisor to complete the draft" },
  bachelorProject: { eligible: false, failedCourses: [], reasons: ["Not yet eligible"] } };

let mode = "ok";
let globalCalls = 0;
let browser;
let passed = 0;
const check = async (name, fn) => { await fn(); passed += 1; console.log(`PASS ${name}`); };
try {
  await vite.listen();
  const url = `http://127.0.0.1:${vite.httpServer.address().port}`;
  browser = await chromium.launch({ channel: process.env.HISTORY_BROWSER_CHANNEL, headless: true });
  const page = await (await browser.newContext()).newPage();
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("https://fonts.googleapis.com/**", (route) => route.fulfill({ contentType: "text/css", body: "" }));
  const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET, OPTIONS" };
  const reply = (route, status, json) => route.fulfill({ headers, status, json });
  await page.route("http://localhost:5000/api/**", async (route) => {
    const { pathname } = new URL(route.request().url());
    if (route.request().method() === "OPTIONS") return route.fulfill({ headers, status: 204, body: "" });
    if (pathname === "/api/coordinator/schedule-history") {
      globalCalls += 1;
      if (mode === "error") return reply(route, 500, { message: "Unable to load the schedule history." });
      if (mode === "many") return reply(route, 200, { count: 8, entries: Array.from({ length: 8 }, (_, index) => ({ ...entries[index % entries.length], id: `paged-${index}` })) });
      return reply(route, 200, mode === "empty" ? { count: 0, entries: [] } : { count: entries.length, entries });
    }
    if (pathname === "/api/coordinator/students/61-00001/schedule-history") {
      if (mode === "student-error") return reply(route, 500, { message: "Unable to load the schedule history." });
      const own = mode === "empty" ? [] : entries.filter((item) => item.studentId === "61-00001");
      return reply(route, 200, { student: { studentId: "61-00001", fullName: "Advising One" }, count: own.length, entries: own });
    }
    if (pathname === "/api/coordinator/students") return reply(route, 200, { academicTerm: null, count: 1, students: [row] });
    if (pathname === "/api/coordinator/students/61-00001") return reply(route, 200, row);
    if (pathname === "/api/advising-students/61-00001/advising-summary") return reply(route, 200, summary);
    if (pathname === "/api/standard-schedules") return reply(route, 200, { templates: [] });
    if (pathname === "/api/notifications") return reply(route, 200, { notifications: [] });
    return reply(route, 200, {});
  });
  const enter = async (role, target) => {
    await page.goto(url);
    await page.evaluate((userRole) => {
      localStorage.setItem("gucToken", "isolated-ui-token");
      localStorage.setItem("gucUser", JSON.stringify({ id: "u9", role: userRole, fullName: "Test User" }));
    }, role);
    await page.goto(`${url}${target}`);
  };
  const globalTable = page.getByRole("region", { name: "Schedule history" });

  await check("Coordinator opens the global history from the home page", async () => {
    await enter("COORDINATOR", "/home");
    await page.getByRole("button", { name: "Browse workspace" }).click();
    await page.getByRole("link", { name: "Processing history", exact: true }).click();
    await page.waitForURL("**/schedule-history");
    await globalTable.getByText("3 recorded actions").waitFor();
  });

  await check("each entry shows student ID, action, version, staff name, email and role, date and reason", async () => {
    const rows = globalTable.locator("tbody tr");
    assert.equal(await rows.count(), 3);
    const first = rows.nth(0);
    for (const text of ["61-00001", "Advising One", "Reopened", "Version 3", "Main Coordinator", "coordinator@guc.edu.eg",
      "Coordinator", "Student passed a makeup exam.", "Winter 2026/2027"]) {
      await first.getByText(text, { exact: true }).first().waitFor();
    }
    assert.match(await first.locator("td").first().innerText(), /2026/);
    const second = rows.nth(1);
    for (const text of ["61-00002", "Processed", "Version 2", "Sara Advisor", "sara.advisor@guc.edu.eg", "Advisor", "Not applicable"]) {
      await second.getByText(text, { exact: true }).first().waitFor();
    }
    assert.equal(await page.getByRole("button", { name: /process schedule|reopen schedule/i }).count(), 0, "history offers no schedule mutations");
  });

  await check("refresh reloads the history; empty history explains itself", async () => {
    const before = globalCalls;
    mode = "empty";
    await page.getByRole("button", { name: "Refresh" }).click();
    await globalTable.getByText("No schedule processing or reopening has been recorded yet.").waitFor();
    assert.ok(globalCalls > before);
    mode = "ok";
  });

  await check("a load failure is shown and retry recovers", async () => {
    mode = "error";
    await enter("COORDINATOR", "/schedule-history");
    await page.getByRole("alert").getByText("Unable to load the schedule history.").waitFor();
    mode = "ok";
    await page.getByRole("button", { name: "Retry" }).click();
    await globalTable.getByText("3 recorded actions").waitFor();
  });

  await check("Administrator reaches the history from the admin dashboard", async () => {
    await enter("ADMINISTRATOR", "/home");
    await page.getByRole("button", { name: "Browse workspace" }).click();
    await page.getByRole("link", { name: "Processing history", exact: true }).click();
    await page.waitForURL("**/schedule-history");
    await globalTable.getByText("3 recorded actions").waitFor();
  });

  await check("history pages retain every record and reset after a new result set", async () => {
    mode = "many";
    await enter("COORDINATOR", "/schedule-history");
    await globalTable.getByText("8 recorded actions").waitFor();
    assert.equal(await globalTable.locator("tbody tr").count(), 5);
    await globalTable.getByRole("button", { name: "Next records" }).click();
    assert.equal(await globalTable.locator("tbody tr").count(), 3);
    assert.equal(await globalTable.getByRole("button", { name: "Next records" }).isDisabled(), true);
    mode = "ok";
    await page.getByRole("button", { name: "Refresh", exact: true }).click();
    await globalTable.getByText("3 recorded actions").waitFor();
    assert.equal(await globalTable.locator("tbody tr").count(), 3);
    assert.equal(await globalTable.getByRole("navigation", { name: "History pages" }).count(), 0);
  });

  await check("a selected student's advising details show only that student's history", async () => {
    for (const [role, directory] of [["COORDINATOR", "/coordinator/students"], ["ADMINISTRATOR", "/admin/students"]]) {
      await enter(role, directory);
      await page.getByRole("button", { name: "Details for Advising One" }).click();
      const history = page.getByRole("dialog").getByRole("region", { name: "Schedule history" });
      await history.getByText("Student passed a makeup exam.").waitFor();
      assert.equal(await history.locator("tbody tr").count(), 2, role);
      assert.equal(await history.getByText("61-00002").count(), 0);
      assert.equal(await history.locator("th", { hasText: "Student" }).count(), 0, "student column hidden for one student");
    }
  });

  await check("student history: empty and error states", async () => {
    mode = "empty";
    await enter("COORDINATOR", "/coordinator/students");
    await page.getByRole("button", { name: "Details for Advising One" }).click();
    await page.getByText("This student's schedule has not been processed or reopened yet.").waitFor();
    mode = "student-error";
    await page.getByRole("button", { name: "Close" }).first().click();
    await page.getByRole("button", { name: "Details for Advising One" }).click();
    await page.getByRole("dialog").getByRole("alert").getByText("Unable to load the schedule history.").waitFor();
    mode = "ok";
    await page.getByRole("button", { name: "Retry schedule history" }).click();
    await page.getByRole("dialog").getByText("Student passed a makeup exam.").waitFor();
  });

  await check("Advisors and students cannot open the history page", async () => {
    for (const role of ["ADVISOR", "STUDENT"]) {
      await enter(role, "/schedule-history");
      await page.waitForURL("**/home");
    }
  });

  await check("history fits a phone-width screen", async () => {
    await page.setViewportSize({ width: 375, height: 812 });
    await enter("ADMINISTRATOR", "/schedule-history");
    await globalTable.getByText("3 recorded actions").waitFor();
    const widths = await page.evaluate(() => ({ page: document.documentElement.scrollWidth, viewport: window.innerWidth }));
    assert.ok(widths.page <= widths.viewport, JSON.stringify(widths));
  });

  assert.deepEqual(errors, []);
  console.log(`Requirement 123 UI: ${passed} checks passed.`);
} finally {
  if (browser) await browser.close();
  await vite.close();
}
