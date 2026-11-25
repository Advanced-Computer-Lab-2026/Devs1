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
  studyGroup: "1", schedule: { status: "DRAFT" }, advisor: advisorStaff, lastUpdatedAt: "2026-11-01T10:14:37.000Z",
  workflow: { status: "DRAFT", label: "Draft", blockingStep: "Advisor to complete the draft", waitingOn: "ADVISOR" } };
const unscheduledRow = { ...row, id: "s2", userId: "u2", studentId: "61-00002", fullName: "Advising Two",
  email: "two@student.guc.edu.eg", schedule: null, advisor: null, accountStatus: "INACTIVE", lastUpdatedAt: null,
  workflow: { ...row.workflow, blockingStep: null } };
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
  const page = await (await browser.newContext({ locale: "en-US", timezoneId: "UTC" })).newPage();
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("https://fonts.googleapis.com/**", (route) => route.fulfill({ contentType: "text/css", body: "" }));
  const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET, OPTIONS" };
  const reply = (route, status, json) => route.fulfill({ headers, status, json });
  await page.route("http://localhost:5000/api/**", async (route) => {
    const { pathname } = new URL(route.request().url());
    if (route.request().method() === "OPTIONS") return route.fulfill({ headers, status: 204, body: "" });
    if (pathname === "/api/schedule-activities") {
      globalCalls += 1;
      if (mode === "error") return reply(route, 500, { message: "Unable to load the schedule history." });
      return reply(route, 200, { count: mode === "empty" ? 0 : entries.length, activities: mode === "empty" ? [] : entries.map(entry => ({ ...entry, student: { studentId: entry.studentId, fullName: entry.studentName } })) });
    }
    if (pathname === "/api/coordinator/students/61-00001/schedule-history") {
      if (mode === "student-error") return reply(route, 500, { message: "Unable to load the schedule history." });
      const own = mode === "empty" ? [] : entries.filter((item) => item.studentId === "61-00001");
      return reply(route, 200, { student: { studentId: "61-00001", fullName: "Advising One" }, count: own.length, entries: own });
    }
    if (pathname === "/api/coordinator/students") return reply(route, 200, { academicTerm: null, count: 2, students: [row, unscheduledRow] });
    if (pathname === "/api/coordinator/students/61-00001") return reply(route, 200, row);
    if (pathname === "/api/advising-students/61-00001/advising-summary") return reply(route, 200, summary);
    if (pathname === "/api/coordinator/pending-work") return reply(route, 200, {
      summary: { studentCount: 0, withPendingWork: 0, requestsAwaitingAction: 0, waitingOn: {} },
    });
    if (pathname === "/api/advising-students") return reply(route, 200, {
      total: 0, students: [], summary: { assignedToMe: 0, waitingOnStep: 0 },
    });
    if (pathname === "/api/advising-students/graduation-plans") return reply(route, 200, { students: [], submitted: [] });
    if (pathname === "/api/schedules/me/current") return reply(route, 200, {
      weeklyActivities: [], courses: [], registeredCreditHours: 0,
    });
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
  const globalTable = page.getByRole("region", { name: "Schedule Activity History", exact: true });

  await check("Coordinator opens the global history from the home page", async () => {
    await enter("COORDINATOR", "/home");
    await page.getByRole("link", { name: /View Audit History/ }).click();
    await page.waitForURL("**/schedule-history");
    await globalTable.getByText("3 records", { exact: true }).waitFor();
  });

  await check("each entry shows student ID, action, version, staff name, email and role, date and reason", async () => {
    const rows = globalTable.locator("tbody tr:not([aria-hidden])");
    assert.equal(await rows.count(), 3);
    const first = rows.nth(0);
    for (const text of ["61-00001", "Advising One", "Reopened", "Version 3", "Main Coordinator", "coordinator@guc.edu.eg",
      "Coordinator", "Student passed a makeup exam.", "Winter 2026/2027"]) {
      await first.getByText(text, { exact: true }).first().waitFor();
    }
    assert.match(await first.getByRole("cell").nth(5).innerText(), /^11\/3\/2026/);
    const second = rows.nth(1);
    for (const text of ["61-00002", "Processed", "Version 2", "Sara Advisor", "sara.advisor@guc.edu.eg", "Advisor", "Not applicable"]) {
      await second.getByText(text, { exact: true }).first().waitFor();
    }
    assert.equal(await page.getByRole("button", { name: /process schedule|reopen schedule/i }).count(), 0, "history offers no schedule mutations");
  });

  await check("opening the page again reloads the history; empty history explains itself", async () => {
    const before = globalCalls;
    mode = "empty";
    assert.equal(await page.getByRole("button", { name: /refresh/i }).count(), 0, "the page has no Refresh button");
    await page.reload();
    await globalTable.getByText("No schedule activity records match your search and filters.").waitFor();
    assert.ok(globalCalls > before);
    mode = "ok";
  });

  await check("a load failure is shown and retry recovers", async () => {
    mode = "error";
    await enter("COORDINATOR", "/schedule-history");
    await page.getByRole("alert").getByText("Unable to load the schedule history.").waitFor();
    mode = "ok";
    await page.getByRole("button", { name: "Retry history" }).click();
    await globalTable.getByText("3 records", { exact: true }).waitFor();
  });

  await check("Administrator reaches the directory-style history from the admin dashboard", async () => {
    await enter("ADMINISTRATOR", "/home");
    await page.getByRole("link", { name: /Schedule Activity History/i }).and(page.locator('a[href="/admin/schedule-history"]')).first().click();
    await page.waitForURL("**/schedule-history");
    await globalTable.getByText("3 records", { exact: true }).waitFor();
    await globalTable.getByRole("link", { name: "Home" }).waitFor();
    const table = globalTable.getByRole("group", { name: "Schedule activity history table" });
    assert.equal(await table.getByRole("columnheader").first().textContent(), "Student");
    const filters = page.getByRole("form", { name: "Schedule activity filters" });
    await filters.waitFor({ state: "hidden" });
    await globalTable.getByRole("button", { name: "Open filters" }).click();
    await filters.getByRole("searchbox", { name: "Search history" }).waitFor();
    await page.getByRole("button", { name: "Close filters" }).click();
    await filters.waitFor({ state: "hidden" });
  });

  await check("Admin directory keeps secondary information in details and shows compact row actions", async () => {
    for (const [role, directory, columns] of [["ADMINISTRATOR", "/admin/students", 8], ["COORDINATOR", "/coordinator/students", 9]]) {
      await enter(role, directory);
      const table = page.getByRole("group", { name: "Student directory table" }).getByRole("table");
      await table.getByText(row.fullName, { exact: true }).waitFor();
      const expectedMatches = role === "ADMINISTRATOR" ? 0 : 1;
      assert.equal(await table.getByRole("columnheader", { name: "Blocking step" }).count(), expectedMatches);
      assert.equal(await table.getByText(row.workflow.blockingStep, { exact: true }).count(), expectedMatches);
      assert.equal(await table.getByText(row.email, { exact: true }).count(), expectedMatches);
      assert.equal(await table.getByText(row.advisor.email, { exact: true }).count(), expectedMatches);
      await table.getByText(row.advisor.fullName, { exact: true }).waitFor();
      assert.deepEqual(await table.locator("tbody tr").evaluateAll((rows) => rows.map((item) => item.cells.length)), [columns, columns, columns]);
      const detailsButton = table.getByRole("button", { name: "View details for Advising One" });
      const studentRow = table.getByRole("row").filter({ hasText: row.fullName });
      if (role === "ADMINISTRATOR") {
        await table.getByRole("columnheader", { name: "Semester / major" }).waitFor();
        await table.getByRole("columnheader", { name: "Type / standing" }).waitFor();
        const cells = studentRow.getByRole("cell");
        assert.match(await cells.nth(1).innerText(), /^5\s+CS$/);
        assert.match(await cells.nth(2).innerText(), /^ADVISING\s+GOOD ACADEMIC STANDING$/);
        await studentRow.getByRole("cell", { name: "11/1/2026, 10:14 AM", exact: true }).waitFor();
        await studentRow.locator(".status-badge.account-active").getByText("Active", { exact: true }).waitFor();
        const noSchedule = table.getByRole("row").filter({ hasText: unscheduledRow.fullName });
        await noSchedule.getByRole("cell", { name: "—", exact: true }).waitFor();
        await noSchedule.locator(".status-badge.account-inactive").getByText("Inactive", { exact: true }).waitFor();
        const scheduleLink = table.getByRole("link", { name: "View schedule for Advising One" });
        assert.equal(await detailsButton.innerText(), "Details");
        assert.equal(await scheduleLink.innerText(), "Schedule");
        assert.equal(await scheduleLink.getAttribute("href"), `/admin/students/${row.studentId}/schedule`);
        const unavailableSchedule = noSchedule.getByRole("button", { name: "View schedule for Advising Two" });
        assert.equal(await unavailableSchedule.innerText(), "Schedule");
        assert.equal(await unavailableSchedule.isDisabled(), true);
        const tooltip = noSchedule.getByRole("tooltip");
        await unavailableSchedule.hover();
        await tooltip.waitFor();
        assert.equal(await tooltip.innerText(), "This student has no schedule.");
        await detailsButton.hover();
        await tooltip.waitFor({ state: "hidden" });
        await unavailableSchedule.focus();
        await tooltip.waitFor();
      } else {
        await studentRow.getByRole("cell", { name: "11/1/2026, 10:14:37 AM", exact: true }).waitFor();
      }
      await detailsButton.click();
      const details = page.getByRole("dialog");
      await details.getByText(row.workflow.blockingStep, { exact: true }).first().waitFor();
      await details.getByText(`${row.email} · ${row.studentId}`, { exact: true }).waitFor();
      await details.getByText(`${row.advisor.fullName} · ${row.advisor.email}`, { exact: true }).waitFor();
    }
  });

  await check("a selected student's advising details show only that student's history", async () => {
    for (const [role, directory] of [["COORDINATOR", "/coordinator/students"], ["ADMINISTRATOR", "/admin/students"]]) {
      await enter(role, directory);
      await page.getByRole("button", { name: "View details for Advising One" }).click();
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
    await page.getByRole("button", { name: "View details for Advising One" }).click();
    await page.getByText("This student's schedule has not been processed or reopened yet.").waitFor();
    mode = "student-error";
    await page.getByRole("button", { name: "Close" }).first().click();
    await page.getByRole("button", { name: "View details for Advising One" }).click();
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
    await globalTable.getByText("3 records", { exact: true }).waitFor();
    const widths = await page.evaluate(() => ({ page: document.documentElement.scrollWidth, viewport: window.innerWidth }));
    assert.ok(widths.page <= widths.viewport, JSON.stringify(widths));
  });

  assert.deepEqual(errors, []);
  console.log(`Requirement 123 UI: ${passed} checks passed.`);
} finally {
  if (browser) await browser.close();
  await vite.close();
}
