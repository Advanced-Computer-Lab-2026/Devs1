// Requirements 40, 46 and 48 UI. Uses isolated API responses shaped like the
// real backend and the actual routed React application; no database.
// Supply an installed Playwright entry point via SLOT_CHANGE_PLAYWRIGHT_MODULE
// (or REQ47_PLAYWRIGHT_MODULE) if "playwright" is not resolvable.
import assert from "node:assert/strict";
import { createServer } from "vite";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";

const moduleName = process.env.SLOT_CHANGE_PLAYWRIGHT_MODULE || process.env.REQ47_PLAYWRIGHT_MODULE || "playwright";
const imported = await import(path.isAbsolute(moduleName) ? pathToFileURL(moduleName).href : moduleName);
const { chromium } = imported.default || imported;
const root = fileURLToPath(new URL(".", import.meta.url));
const vite = await createServer({ root, configFile: path.join(root, "vite.config.js"), logLevel: "error", server: { host: "127.0.0.1", port: 0 } });

const OFFERING = "a".repeat(24);
const REQUEST_ID = "b".repeat(24);
const COURSE = "c".repeat(24);
const schedule = (status) => ({
  scheduleId: "d".repeat(24), studentGucId: "61-00001", studentName: "Advising One", status, type: "ADVISING",
  registeredCreditHours: 4,
  courses: [{ courseId: COURSE, courseOfferingId: OFFERING, code: "CSEN 501", name: "Databases", creditHours: 4,
    lectureGroupNumber: 1, tutorialGroupNumber: 3, labGroupNumber: null }],
  weeklyActivities: [
    { courseId: COURSE, courseCode: "CSEN 501", courseName: "Databases", type: "LECTURE", day: "MONDAY", dayName: "Monday", dayIndex: 1, startTime: "08:15", endTime: "09:45", room: "H1", groupNumber: 1 },
    { courseId: COURSE, courseCode: "CSEN 501", courseName: "Databases", type: "LECTURE", day: "WEDNESDAY", dayName: "Wednesday", dayIndex: 3, startTime: "08:15", endTime: "09:45", room: "H1", groupNumber: 1 },
    { courseId: COURSE, courseCode: "CSEN 501", courseName: "Databases", type: "TUTORIAL", day: "SUNDAY", dayName: "Sunday", dayIndex: 0, startTime: "10:00", endTime: "11:30", room: "c2.101", groupNumber: 3 },
  ],
  daysOff: ["Tuesday", "Thursday", "Friday", "Saturday"],
});
const currentSlot = { courseOffering: OFFERING, groupNumber: 1, day: "MONDAY", startTime: "08:15", endTime: "09:45", room: "H1" };
const listRow = (status = "PENDING", assignedAdvisor = { fullName: "Assigned Advisor", email: "advisor@guc.edu.eg" }) => ({
  id: REQUEST_ID, student: { id: "e".repeat(24), studentId: "61-00001", fullName: "Advising One", email: "one@student.guc.edu.eg", major: "CS", currentSemester: 5 },
  assignedAdvisor,
  course: { id: COURSE, code: "CSEN 501", name: "Databases", creditHours: 4 }, componentType: "LECTURE", currentSlot,
  requestedReplacementSlot: null, preferenceNote: "Prefer Tuesday", status, responseNote: "", submittedAt: "2026-11-01T10:00:00.000Z",
});
const slot = (id, day, used) => ({ id, day, startTime: "08:15", endTime: "09:45", room: "H1", maximumCapacity: 10, assignedStudentCount: used, remainingCapacity: 10 - used });
const group = (groupNumber, fields) => ({ groupNumber, slots: [slot(`s${groupNumber}`, "TUESDAY", 9)], remainingSeats: 1, clashes: [], restrictions: [], available: true, isRequested: false, ...fields });
const comparison = (fullGroupTwo = false) => ({
  requestId: REQUEST_ID, scheduleVersion: 1, student: { studentId: "61-00001", fullName: "Advising One" }, course: { code: "CSEN 501", name: "Databases" },
  componentType: "LECTURE", submittedSlot: currentSlot, snapshotChanged: false, current: group(1, { slots: [slot("s1", "MONDAY", 5)], remainingSeats: 5 }),
  alternatives: [
    group(2, fullGroupTwo ? { remainingSeats: 0, available: false } : { isRequested: true }),
    group(3, { remainingSeats: 0, available: false }),
    group(4, { available: false, clashes: [{ courseCode: "CSEN 502", componentType: "LECTURE", groupNumber: 1, day: "THURSDAY", startTime: "08:15", endTime: "09:45" }] }),
  ],
});

const state = {};
const reset = () => Object.assign(state, {
  scheduleStatus: "READY_FOR_STUDENT_REVIEW", myRequests: [], createMode: "success", createBodies: [],
  rowStatus: "PENDING", assignedAdvisor: { fullName: "Assigned Advisor", email: "advisor@guc.edu.eg" },
  detailsMode: "success", decideMode: "success", decideBodies: [], comparisonCalls: 0, fullGroupTwo: false,
  decided: null,
});
reset();

let browser;
let passed = 0;
const check = async (name, fn) => { await fn(); passed += 1; console.log(`PASS ${name}`); };
try {
  await vite.listen();
  const url = `http://127.0.0.1:${vite.httpServer.address().port}`;
  browser = await chromium.launch({ headless: true });
  const page = await (await browser.newContext()).newPage();
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("https://fonts.googleapis.com/**", (route) => route.fulfill({ contentType: "text/css", body: "" }));
  const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET, POST, PATCH, OPTIONS" };
  const reply = (route, status, json) => route.fulfill({ headers, status, json });
  await page.route("http://localhost:5000/api/**", (route) => reply(route, 200, {}));
  await page.route(/http:\/\/localhost:5000\/api\/(schedules|slot-change-requests).*/, async (route) => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    const method = request.method();
    if (method === "OPTIONS") return route.fulfill({ headers, status: 204, body: "" });
    if (pathname === "/api/schedules/me/current") return reply(route, 200, schedule(state.scheduleStatus));
    if (pathname === "/api/slot-change-requests/me") return reply(route, 200, { count: state.myRequests.length, requests: state.myRequests });
    if (pathname === "/api/slot-change-requests" && method === "POST") {
      const body = request.postDataJSON();
      state.createBodies.push(body);
      if (state.createMode === "closed") return reply(route, 403, { message: "Advising deadline has passed for this academic term.", code: "DEADLINE_PASSED" });
      return reply(route, 201, { message: "Slot-change request submitted successfully.", request: { id: "f".repeat(24), status: "PENDING" } });
    }
    if (pathname === "/api/slot-change-requests") return reply(route, 200, {
      count: 1,
      requests: [listRow(state.rowStatus, state.assignedAdvisor)],
      filterOptions: {
        advisors: [{ id: "advisor-1", fullName: "Advisor One" }],
        courses: [{ id: COURSE, code: "CSEN 501", name: "Databases" }],
        statuses: [],
      },
    });
    if (pathname.endsWith("/comparison")) { state.comparisonCalls += 1; return reply(route, 200, comparison(state.fullGroupTwo)); }
    if (pathname.endsWith("/decide")) {
      const body = request.postDataJSON();
      state.decideBodies.push(body);
      if (state.decideMode === "full") { state.fullGroupTwo = true; return reply(route, 409, { message: "The replacement slot is now full." }); }
      state.rowStatus = body.decision;
      state.decided = body;
      const approved = body.decision === "APPROVED" ? { ...currentSlot, groupNumber: body.replacementSlot.groupNumber, day: "TUESDAY" } : null;
      return reply(route, 200, { message: `Slot-change request ${body.decision === "APPROVED" ? "approved" : "rejected"} successfully.`,
        request: { id: REQUEST_ID, status: body.decision, responseNote: body.responseNote || "", approvedReplacementSlot: approved } });
    }
    if (pathname === `/api/slot-change-requests/${REQUEST_ID}`) {
      if (state.detailsMode === "forbidden") return reply(route, 403, { message: "You are not assigned to this student." });
      const row = listRow(state.rowStatus);
      return reply(route, 200, { request: { ...row, scheduleId: "d".repeat(24), assignedAdvisor: { fullName: "Assigned Advisor", email: "advisor@guc.edu.eg" },
        responseNote: state.decided?.responseNote || "", decidedAt: state.decided ? "2026-11-01T11:00:00.000Z" : null,
        decidedBy: state.decided ? { fullName: "Assigned Advisor", email: "advisor@guc.edu.eg", role: "ADVISOR" } : null,
        requestedReplacementSlot: state.decided?.decision === "APPROVED" ? { ...currentSlot, groupNumber: 2, day: "TUESDAY" } : null } });
    }
    return reply(route, 404, { message: "Not found" });
  });
  const enter = async (user, target) => {
    await page.goto(url);
    await page.evaluate((stored) => {
      localStorage.setItem("gucToken", "isolated-ui-token");
      localStorage.setItem("gucUser", JSON.stringify(stored));
    }, user);
    await page.goto(`${url}${target}`);
  };
  const student = { id: "student", role: "STUDENT", studentType: "ADVISING", fullName: "Advising One" };
  const advisor = { id: "advisor", role: "ADVISOR", fullName: "Assigned Advisor" };
  const coordinator = { id: "coordinator", role: "COORDINATOR", fullName: "Coordinator One" };

  // ---------------- Requirement 40 ----------------
  await check("student sees the request form and every assigned slot of the review-ready schedule", async () => {
    await enter(student, "/my/schedule");
    const form = page.getByRole("region", { name: "Request a slot change" });
    await form.waitFor();
    const options = await page.locator("#slot-change-slot option").allTextContents();
    assert.deepEqual(options, ["Select a course and component", "CSEN 501 · Lecture group 1", "CSEN 501 · Tutorial group 3"]);
    assert.equal(await form.getByRole("button", { name: "Submit request" }).isDisabled(), true);
  });

  await check("selecting a slot shows all its meetings; submit sends the backend contract", async () => {
    await page.locator("#slot-change-slot").selectOption({ label: "CSEN 501 · Lecture group 1" });
    await page.getByText("Monday 8:15 AM–9:45 AM · Room H1").waitFor();
    await page.getByText("Wednesday 8:15 AM–9:45 AM · Room H1").waitFor();
    await page.locator("#slot-change-note").fill("  Prefer Tuesday  ");
    await page.getByRole("button", { name: "Submit request" }).click();
    await page.getByText(/is awaiting a decision/).waitFor();
    assert.deepEqual(state.createBodies.at(-1), {
      course: COURSE, componentType: "LECTURE", preferenceNote: "Prefer Tuesday",
      currentSlot: { courseOffering: OFFERING, groupNumber: 1, day: "MONDAY", startTime: "08:15", endTime: "09:45", room: "H1" },
    });
    assert.equal(await page.locator("#slot-change-note").inputValue(), "");
  });

  await check("a slot with a pending request is marked and cannot be submitted again", async () => {
    await page.locator("#slot-change-slot").selectOption({ label: "CSEN 501 · Lecture group 1 (request pending)" });
    await page.getByText("You already have a pending request for this slot").waitFor();
    assert.equal(await page.getByRole("button", { name: "Submit request" }).isDisabled(), true);
  });

  await check("note is optional and limited to 1000 characters, like the create route", async () => {
    await page.locator("#slot-change-slot").selectOption({ label: "CSEN 501 · Tutorial group 3" });
    await page.locator("#slot-change-note").fill("x".repeat(1000));
    await page.getByText("1000/1000").waitFor();
    assert.equal(await page.getByRole("button", { name: "Submit request" }).isDisabled(), false);
    await page.locator("#slot-change-note").fill("x".repeat(1001));
    await page.getByText("The note is too long.").waitFor();
    assert.equal(await page.getByRole("button", { name: "Submit request" }).isDisabled(), true);
    await page.locator("#slot-change-note").fill("");
    await page.getByRole("button", { name: "Submit request" }).click();
    await page.getByText(/is awaiting a decision/).waitFor();
    assert.equal("preferenceNote" in state.createBodies.at(-1), false);
  });

  await check("a backend rejection (deadline passed) is shown as an alert", async () => {
    state.createMode = "closed";
    state.createBodies = [];
    await enter(student, "/my/schedule");
    await page.locator("#slot-change-slot").selectOption({ label: "CSEN 501 · Lecture group 1" });
    await page.getByRole("button", { name: "Submit request" }).click();
    const alert = page.getByRole("alert").filter({ hasText: "Advising deadline has passed" });
    await alert.waitFor();
  });

  await check("the form is hidden once the schedule is no longer ready for review", async () => {
    reset();
    state.scheduleStatus = "PROCESSED";
    await enter(student, "/my/schedule");
    await page.getByText("Processed", { exact: true }).first().waitFor();
    assert.equal(await page.getByRole("region", { name: "Request a slot change" }).count(), 0);
  });

  // ---------------- Requirement 46 ----------------
  await check("staff table shows Advisor column and dd/mm/yyyy Submitted date", async () => {
    reset();
    await enter(coordinator, "/advising/slot-change-requests");
    const table = page.getByRole("table", { name: "Slot-Change Requests" });
    await table.getByRole("columnheader", { name: "Advisor" }).waitFor();
    await table.getByRole("columnheader", { name: "Submitted" }).waitFor();
    await table.getByText("Assigned Advisor").waitFor();
    await table.getByText("advisor@guc.edu.eg").waitFor();
    await table.getByText("01/11/2026").waitFor();
    state.assignedAdvisor = null;
    await page.reload();
    await table.getByText("Unassigned").waitFor();
  });

  await check("staff can open the filter panel and combine, clear, and close filters", async () => {
    reset();
    await enter(coordinator, "/advising/slot-change-requests");
    await page.getByRole("button", { name: "Open filters" }).click();
    const filters = page.getByRole("complementary", { name: "Filters" });
    await filters.getByRole("searchbox").fill("61-00001");
    await filters.getByRole("button", { name: "Search", exact: true }).click();
    await filters.getByRole("button", { name: "PENDING" }).click();
    await filters.getByLabel("Advisor").selectOption("advisor-1");
    await filters.getByRole("combobox", { name: /Course/ }).selectOption("CSEN 501");
    await filters.getByLabel("Submitted on").fill("01/11/2026");
    assert.deepEqual(Object.fromEntries(new URL(page.url()).searchParams), {
      search: "61-00001", status: "PENDING", advisor: "advisor-1", course: "CSEN 501", submissionDate: "2026-11-01",
    });
    await filters.getByRole("button", { name: "Clear search" }).click();
    assert.equal(new URL(page.url()).searchParams.has("search"), false);
    await filters.getByRole("button", { name: "Clear all filters" }).click();
    assert.equal(new URL(page.url()).search, "");
    await filters.getByRole("button", { name: "Close filters" }).click();
    await filters.waitFor({ state: "hidden" });
    await page.getByRole("button", { name: "Open filters" }).waitFor();
  });

  await check("staff open a request's details from the filtered results", async () => {
    reset();
    await enter(advisor, "/advising/slot-change-requests?status=PENDING");
    await page.getByRole("button", { name: /Open details for 61-00001 CSEN 501 LECTURE/ }).click();
    const dialog = page.getByRole("dialog");
    for (const text of ["Advising One", "61-00001", "Assigned Advisor", "Databases", "Group 1 · Monday 8:15 AM–9:45 AM · Room H1", "Prefer Tuesday"]) {
      await dialog.getByText(text, { exact: false }).first().waitFor();
    }
    assert.match(page.url(), new RegExp(`status=PENDING.*request=${REQUEST_ID}`));
    const compare = dialog.getByRole("button", { name: "Compare alternatives" });
    await compare.click();
    const comparisonDialog = page.getByRole("dialog", { name: "Slot comparison" });
    await comparisonDialog.getByRole("rowheader", { name: "Current group 1" }).waitFor();
    await page.keyboard.press("Escape");
    await comparisonDialog.waitFor({ state: "detached" });
    assert.match(page.url(), new RegExp(`request=${REQUEST_ID}`));
    assert.equal(await compare.evaluate((button) => document.activeElement === button), true);
    const closeDetails = dialog.getByRole("button", { name: "Close request details" });
    await closeDetails.hover();
    assert.equal(await closeDetails.evaluate((button) => getComputedStyle(button).color), "rgb(220, 38, 38)");
    await closeDetails.click();
    await dialog.waitFor({ state: "detached" });
    await page.getByRole("button", { name: /Open details for 61-00001 CSEN 501 LECTURE/ }).click();
    await dialog.waitFor();
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
    assert.doesNotMatch(page.url(), /request=/);
  });

  await check("a forbidden request shows the server message and no decision form", async () => {
    state.detailsMode = "forbidden";
    await page.goto(`${url}/advising/slot-change-requests?request=${REQUEST_ID}`);
    await page.getByRole("dialog").getByText("You are not assigned to this student.").waitFor();
    assert.equal(await page.getByRole("form", { name: /Decision for/ }).count(), 0);
    state.detailsMode = "success";
  });

  // ---------------- Requirement 48 ----------------
  await check("approval lists alternatives with seats, full and clash reasons", async () => {
    await page.goto(`${url}/advising/slot-change-requests?request=${REQUEST_ID}`);
    await page.getByLabel("Approve and choose the replacement lecture group").check();
    await page.getByText("1 seat remaining").waitFor();
    await page.getByText("Clashes with CSEN 502").waitFor();
    assert.equal(await page.locator('input[name="slot-change-replacement"][value="2"]').isDisabled(), false);
    assert.equal(await page.locator('input[name="slot-change-replacement"][value="3"]').isDisabled(), true);
    assert.equal(await page.locator('input[name="slot-change-replacement"][value="4"]').isDisabled(), true);
  });

  await check("a seat taken meanwhile (409) is reported and the alternatives refresh", async () => {
    state.decideMode = "full";
    const before = state.comparisonCalls;
    await page.locator('input[name="slot-change-replacement"][value="2"]').check();
    await page.getByRole("button", { name: "Approve · move to group 2" }).click();
    await page.getByRole("alert").filter({ hasText: "The replacement slot is now full." }).waitFor();
    await page.waitForFunction(() => document.querySelector('input[name="slot-change-replacement"][value="2"]')?.disabled === true);
    assert.ok(state.comparisonCalls > before);
    assert.equal(await page.getByRole("button", { name: "Choose a replacement group" }).isDisabled(), true);
  });

  await check("approval sends the exact replacement group and shows the saved decision", async () => {
    reset();
    await page.goto(`${url}/advising/slot-change-requests?request=${REQUEST_ID}`);
    await page.getByLabel("Approve and choose the replacement lecture group").check();
    await page.locator('input[name="slot-change-replacement"][value="2"]').check();
    await page.getByLabel("Response note (optional)").fill("Moved to Tuesday");
    await page.getByRole("button", { name: "Approve · move to group 2" }).click();
    await page.getByText("Slot-change request approved successfully.").waitFor();
    assert.deepEqual(state.decideBodies.at(-1), {
      decision: "APPROVED", replacementSlot: { courseOffering: OFFERING, groupNumber: 2 }, responseNote: "Moved to Tuesday",
    });
    await page.getByText("can no longer be decided").waitFor();
    await page.getByRole("dialog").getByText("Moved to Tuesday").waitFor();
  });

  await check("rejection without a note sends only the decision", async () => {
    reset();
    await page.goto(`${url}/advising/slot-change-requests?request=${REQUEST_ID}`);
    await page.getByLabel("Reject and keep the current slot").check();
    await page.getByRole("button", { name: "Reject request" }).click();
    await page.getByText("Slot-change request rejected successfully.").waitFor();
    assert.deepEqual(state.decideBodies.at(-1), { decision: "REJECTED" });
  });

  await check("details and decision form fit a phone-width screen", async () => {
    reset();
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto(`${url}/advising/slot-change-requests?request=${REQUEST_ID}`);
    await page.getByLabel("Approve and choose the replacement lecture group").check();
    await page.getByText("1 seat remaining").waitFor();
    const widths = await page.evaluate(() => ({ page: document.documentElement.scrollWidth, viewport: window.innerWidth }));
    assert.ok(widths.page <= widths.viewport, JSON.stringify(widths));
  });

  await check("the administrator is kept out of the staff request pages", async () => {
    await page.evaluate(() => localStorage.setItem("gucUser", JSON.stringify({ role: "ADMINISTRATOR", fullName: "Admin" })));
    await page.goto(`${url}/advising/slot-change-requests?request=${REQUEST_ID}`);
    await page.waitForURL("**/home");
  });

  assert.deepEqual(errors, []);
  console.log(`Requirements 40, 46 and 48 UI: ${passed} checks passed.`);
} finally {
  if (browser) await browser.close();
  await vite.close();
}
