// Actual role workspaces with intercepted, contract-shaped APIs. No configured
// backend/database, notifications, or real graduation records are changed.
import assert from "node:assert/strict";
import { createServer } from "vite";
import { chromium } from "playwright";
import { fileURLToPath } from "node:url";
import { writeFile } from "node:fs/promises";

const STUDENT = "70-10001";
const PLAN = "d".repeat(24);
const ADVISOR = "e".repeat(24);
const terms = [
  { id: "a".repeat(24), season: "WINTER", academicYear: "2026/2027", creditHourLimit: 3 },
  { id: "b".repeat(24), season: "SPRING", academicYear: "2026/2027", creditHourLimit: 6 },
  { id: "f".repeat(24), season: "WINTER", academicYear: "2027/2028", creditHourLimit: 6 },
];
const courses = [
  { courseId: "1".repeat(24), code: "CSEN 101", name: "Introduction to Computing", creditHours: 3, status: "NOT_TAKEN", offeringSeasons: ["WINTER"], prerequisites: [] },
  { courseId: "2".repeat(24), code: "CSEN 202", name: "Data Structures", creditHours: 3, status: "NOT_TAKEN", offeringSeasons: ["SPRING"], prerequisites: [{ courseId: "1".repeat(24), code: "CSEN 101", completed: false }] },
  { courseId: "3".repeat(24), code: "HUMA 101", name: "Communication", creditHours: 3, status: "NOT_TAKEN", offeringSeasons: ["WINTER"], prerequisites: [] },
];
const student = { id: "student-test", userId: "user-test", studentId: STUDENT, fullName: "Mariam Planner", email: "mariam@student.guc.edu.eg", major: "CS", currentSemester: 7, studentType: "NORMAL", academicStanding: "GOOD_ACADEMIC_STANDING", accountStatus: "ACTIVE", advisor: null, schedule: null, workflow: { status: "NOT_STARTED", label: "Not started", blockingStep: "Coordinator to assign a schedule", waitingOn: "COORDINATOR" } };
const state = { savedTerms: [], builderStatus: "DRAFT", builderError: false, saveError: false, holdSave: null, advisorError: false, holdAdvisor: null, advisorDraft: true, deleteError: false, coordinatorError: false, planError: false, submittedStatus: "SUBMITTED" };
const writes = [];
const queries = [];
const unexpected = [];
const errors = [];
const results = [];
const gates = [];
const gate = () => { let release; const promise = new Promise(resolve => { release = resolve; }); gates.push(release); return { promise, release }; };
const root = fileURLToPath(new URL(".", import.meta.url));
const vite = await createServer({ root, cacheDir: "node_modules/.vite-graduation-workspace", logLevel: "error", server: { host: "127.0.0.1", port: 0 } });
let browser;
let context;
const check = async (name, run) => { await run(); results.push({ name, status: "PASS" }); console.log(`PASS ${name}`); };
try {
  await vite.listen();
  const origin = `http://127.0.0.1:${vite.httpServer.address().port}`;
  browser = await chromium.launch({ channel: "msedge", headless: true });
  context = await browser.newContext({ viewport: { width: 1440, height: 950 } });
  await context.route(/https:\/\/fonts\.(googleapis|gstatic)\.com\//, route => route.abort());
  const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET, PUT, PATCH, DELETE, OPTIONS" };
  const apiFixture = async route => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    const reply = (json, status = 200) => route.fulfill({ headers, status, json });
    if (request.method() === "OPTIONS") return route.fulfill({ headers, status: 204, body: "" });
    if (path === "/api/notifications") return reply({ notifications: [] });
    if (path === "/api/standard-schedules") return reply({ templates: [] });
    if (path === `/api/advising-students/${STUDENT}/graduation-plan`) {
      if (request.method() === "GET") return state.builderError ? reply({ message: "Builder temporarily unavailable." }, 503) : reply({ student, terms, remainingCourses: courses, approvedExitExams: [], plan: { id: PLAN, status: state.builderStatus, terms: state.savedTerms } });
      const body = request.postDataJSON(); writes.push({ kind: "builder", body });
      if (state.holdSave) await state.holdSave;
      if (state.saveError) return reply({ message: "Plan save failed. Please retry." }, 500);
      state.savedTerms = body.terms; state.builderStatus = body.action === "SUBMIT" ? "SUBMITTED" : "DRAFT";
      return reply({ id: PLAN, status: state.builderStatus, message: body.action === "SUBMIT" ? "Graduation plan submitted." : "Graduation plan saved as a private draft." });
    }
    if (path === "/api/advising-students/graduation-plans") {
      if (state.holdAdvisor) await state.holdAdvisor;
      if (state.advisorError) return reply({ message: "Advisor plans temporarily unavailable." }, 503);
      return reply({ students: [{ id: student.id, studentId: STUDENT, studentName: student.fullName, draft: state.advisorDraft ? { id: PLAN, updatedAt: "2026-11-10T10:00:00Z" } : null }], submitted: [] });
    }
    if (path === `/api/advising-students/graduation-plans/${PLAN}` && request.method() === "DELETE") {
      writes.push({ kind: "delete" });
      if (state.deleteError) return reply({ message: "Draft delete failed. Please retry." }, 500);
      state.advisorDraft = false; return reply({ message: "Graduation draft deleted." });
    }
    if (path === "/api/coordinator/graduation-plans") {
      queries.push(url.searchParams);
      if (state.coordinatorError) return reply({ message: "Submitted plans temporarily unavailable." }, 503);
      return reply({ plans: state.submittedStatus === "SUBMITTED" ? [{ id: PLAN, studentId: STUDENT, studentName: student.fullName, advisor: { id: ADVISOR, name: "Dr. Sara", email: "sara@guc.edu.eg" }, submittedAt: "2026-11-10T10:00:00Z" }] : [], advisors: [{ id: ADVISOR, name: "Dr. Sara", email: "sara@guc.edu.eg" }], total: state.submittedStatus === "SUBMITTED" ? 1 : 0 });
    }
    if (path === `/api/coordinator/graduation-plans/${PLAN}`) return state.planError ? reply({ message: "Submitted plan temporarily unavailable." }, 503) : reply({ id: PLAN, student, status: state.submittedStatus, submittedAt: "2026-11-10T10:00:00Z", detailsAvailable: true, completionWithinOneYear: true, terms: [], advisor: { name: "Dr. Sara", email: "sara@guc.edu.eg" } });
    if (path === `/api/coordinator/graduation-plans/${PLAN}/decision`) {
      const body = request.postDataJSON(); writes.push({ kind: "decision", body }); state.submittedStatus = body.status === "REJECTED" ? "DRAFT" : "ACCEPTED";
      return reply({ status: state.submittedStatus, message: body.status === "REJECTED" ? "Plan rejected and returned to the Advisor as a private draft." : "Graduation plan accepted." });
    }
    if (path === "/api/coordinator/pending-work") return reply({ generatedAt: "2026-11-10T10:00:00Z", academicTerm: terms[0], summary: { studentCount: 1, withPendingWork: 1, requestsAwaitingAction: 0, waitingOn: { COORDINATOR: 1 } }, students: [{ ...student, requestsAwaitingAction: [] }], groups: { byStudentType: [{ key: "NORMAL", label: "Normal students", studentCount: 1, withPendingWork: 1, requestsAwaitingAction: 0, statusCounts: { "Not started": 1 }, studentIds: [student.id] }], byAdvisor: [], byRequestType: [] } });
    if (path === "/api/coordinator/students") return reply({ students: [student] });
    if (path === `/api/coordinator/students/${STUDENT}`) return reply(student);
    unexpected.push(`${request.method()} ${path}`); return reply({ message: "Missing isolated fixture." }, 404);
  };
  await context.route("http://localhost:5000/**", apiFixture);
  const page = await context.newPage(); page.setDefaultTimeout(12000); page.on("pageerror", error => errors.push(error.message));
  const enter = async (role, path) => {
    // Avoid visiting login with an existing token: its legitimate Home redirect
    // would start an unrelated role workspace read between test scenarios.
    if (!page.url().startsWith(`${origin}/`)) await page.goto(`${origin}/login`);
    await page.evaluate(role => { localStorage.setItem("gucToken", "isolated-graduation-test"); localStorage.setItem("gucUser", JSON.stringify({ id: "staff", role, fullName: "Staff Tester", email: "staff@guc.edu.eg" })); }, role);
    await page.goto(`${origin}${path}`, { waitUntil: "domcontentloaded" });
  };
  const builder = () => enter("ADVISOR", `/advising/students/${STUDENT}/graduation-plan`);

  await check("Builder read failure has retry and does not offer a save without loaded data", async () => {
    state.builderError = true; await builder();
    await page.getByRole("alert").filter({ hasText: "Builder temporarily unavailable" }).waitFor();
    assert.equal(await page.getByRole("button", { name: "Save draft", exact: true }).isDisabled(), true);
    state.builderError = false; await page.getByRole("button", { name: "Retry graduation plan" }).click();
    await page.getByLabel("Plan CSEN 101 in").waitFor();
  });
  await check("Incomplete submit is clickable, shows an explanation and focuses the remaining-course selector", async () => {
    const before = writes.length;
    await page.getByRole("button", { name: "Submit plan", exact: true }).click();
    await page.getByRole("alert").filter({ hasText: "Assign every remaining course" }).waitFor();
    assert.equal(await page.getByLabel("Plan CSEN 101 in").evaluate(el => el === document.activeElement), true);
    assert.equal(writes.length, before);
  });
  await check("Keyboard placement respects offering seasons and term capacity", async () => {
    const select = page.getByLabel("Plan CSEN 101 in");
    await select.focus(); await page.keyboard.press("ArrowDown");
    await page.locator(`[id="planned-course-${courses[0].courseId}"]`).waitFor();
    assert.equal(await page.getByLabel("Plan HUMA 101 in").locator(`option[value="${terms[0].id}"]`).evaluate(option => option.disabled), true);
    assert.equal(await page.getByLabel("Plan CSEN 202 in").locator(`option[value="${terms[0].id}"]`).evaluate(option => option.disabled), true);
    await page.getByLabel("Plan CSEN 202 in").selectOption(terms[1].id);
    await page.getByLabel("Plan HUMA 101 in").selectOption(terms[2].id);
    assert.equal(await page.locator(".graduation-course-card.is-placed").count(), 3);
  });
  await check("Save locks placements/removals until persistence and refresh finish, then keeps success feedback", async () => {
    const held = gate(); state.holdSave = held.promise;
    await page.getByRole("button", { name: "Save draft", exact: true }).click();
    await page.waitForFunction(() => document.querySelector(".graduation-course-remove")?.disabled);
    for (const button of await page.locator(".graduation-course-remove").all()) assert.equal(await button.isDisabled(), true);
    assert.equal(await page.getByRole("button", { name: "Saving…", exact: true }).isDisabled(), true);
    held.release(); state.holdSave = null;
    await page.getByRole("status").filter({ hasText: "Graduation plan saved as a private draft." }).waitFor();
    assert.equal(writes.at(-1).body.terms.flatMap(term => term.courses).length, 3);
    assert.equal(await page.locator(".graduation-course-card.is-placed").count(), 3);
  });
  await check("Save failure keeps all placements and offers a working retry", async () => {
    state.saveError = true;
    await page.getByRole("button", { name: "Save draft", exact: true }).click();
    await page.getByRole("alert").filter({ hasText: "Plan save failed" }).waitFor();
    assert.equal(await page.locator(".graduation-course-card.is-placed").count(), 3);
    state.saveError = false;
    await page.getByRole("button", { name: "Save draft", exact: true }).click();
    await page.getByRole("status").filter({ hasText: "saved as a private draft" }).waitFor();
  });
  await check("Prerequisite warnings prevent invalid submission while draft saves stay available", async () => {
    await page.getByRole("button", { name: "Remove CSEN 101 from plan" }).click();
    await page.getByLabel("Plan CSEN 101 in").selectOption(terms[2].id);
    const before = writes.length;
    await page.getByRole("button", { name: "Submit plan", exact: true }).click();
    await page.getByRole("alert").filter({ hasText: "Resolve the prerequisite order warnings" }).waitFor();
    assert.equal(writes.length, before);
    await page.getByRole("button", { name: "Remove CSEN 101 from plan" }).click();
    await page.getByLabel("Plan CSEN 101 in").selectOption(terms[0].id);
    await page.getByRole("button", { name: "Submit plan", exact: true }).click();
    await page.getByText("Submitted · read only", { exact: true }).waitFor();
    assert.equal(writes.at(-1).body.action, "SUBMIT");
    assert.equal(await page.locator(".graduation-course-remove, .graduation-course-placement select").count(), 0);
  });
  await check("Term placement and course removal are usable with touch at phone width", async () => {
    state.builderStatus = "DRAFT"; state.savedTerms = [];
    const mobile = await browser.newContext({ hasTouch: true, viewport: { width: 390, height: 844 } });
    try {
      await mobile.route("http://localhost:5000/**", apiFixture);
      await mobile.route(/https:\/\/fonts\.(googleapis|gstatic)\.com\//, route => route.abort());
      await mobile.addInitScript(() => { localStorage.setItem("gucToken", "isolated-touch-test"); localStorage.setItem("gucUser", JSON.stringify({ id: "advisor-touch", role: "ADVISOR", fullName: "Touch Advisor" })); });
      const touchPage = await mobile.newPage(); touchPage.on("pageerror", error => errors.push(error.message));
      await touchPage.goto(`${origin}/advising/students/${STUDENT}/graduation-plan`);
      await touchPage.getByLabel("Plan CSEN 101 in").selectOption(terms[0].id);
      await touchPage.getByRole("button", { name: "Remove CSEN 101 from plan" }).tap();
      await touchPage.getByLabel("Plan CSEN 101 in").waitFor();
      assert.equal(await touchPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    } finally { await mobile.close(); }
  });
  await check("Advisor plans show honest loading and a recoverable read error", async () => {
    const held = gate(); state.holdAdvisor = held.promise;
    await enter("ADVISOR", "/advising/graduation-plans");
    await page.getByRole("status").filter({ hasText: "Loading your graduation plans" }).waitFor();
    assert.equal(await page.locator(".advisor-plans-empty").count(), 0);
    state.advisorError = true; held.release(); state.holdAdvisor = null;
    await page.getByRole("alert").filter({ hasText: "Advisor plans temporarily unavailable" }).waitFor();
    assert.equal(await page.locator(".advisor-plans-empty").count(), 0);
    state.advisorError = false; await page.getByRole("button", { name: "Retry graduation plans" }).click();
    await page.getByRole("link", { name: `Edit draft for ${student.fullName}` }).waitFor();
  });
  await check("Advisor draft deletion preserves error recovery and its committed success message", async () => {
    state.deleteError = true;
    await page.getByRole("button", { name: `Delete draft for ${student.fullName}` }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete draft", exact: true }).click();
    await page.getByRole("alert").filter({ hasText: "Draft delete failed" }).waitFor();
    assert.equal(await page.getByRole("alertdialog").count(), 1);
    state.deleteError = false;
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete draft", exact: true }).click();
    await page.getByRole("status").filter({ hasText: "Graduation draft deleted" }).waitFor();
    await page.getByRole("link", { name: "Create", exact: true }).waitFor();
  });
  const listQuery = `search=${STUDENT}&status=SUBMITTED&advisor=${ADVISOR}&submittedFrom=2026-11-01`;
  await check("Coordinator plan filters survive Details and return navigation", async () => {
    await enter("COORDINATOR", `/coordinator/graduation-plans?${listQuery}`);
    await page.getByRole("link", { name: "Details", exact: true }).click();
    await page.getByRole("heading", { name: `${student.fullName}'s plan.`, exact: true }).waitFor();
    assert.equal(await page.locator(".page-back-button").getAttribute("href"), `/coordinator/graduation-plans?${listQuery}`);
    await page.locator(".page-back-button").click();
    await page.getByRole("link", { name: "Details", exact: true }).waitFor();
    assert.equal(await page.locator('input[name="search"]').inputValue(), STUDENT);
    assert.equal(await page.locator('select[name="status"]').inputValue(), "SUBMITTED");
    assert.equal(queries.at(-1).get("advisor"), ADVISOR);
    assert.equal(queries.at(-1).get("submittedFrom"), "2026-11-01");
  });
  await check("Coordinator rejection returns immediately to the same filtered list with feedback", async () => {
    await page.getByRole("link", { name: "Details", exact: true }).click();
    await page.getByLabel("Response note").fill("Please revise the completion plan.");
    await page.getByRole("button", { name: "Reject and return as draft", exact: true }).click();
    await page.waitForURL(`${origin}/coordinator/graduation-plans?${listQuery}`);
    await page.getByRole("status").filter({ hasText: "Plan rejected and returned" }).waitFor();
    assert.equal(writes.at(-1).body.responseNote, "Please revise the completion plan.");
  });
  await check("Coordinator list read errors do not masquerade as empty results and Retry works", async () => {
    state.coordinatorError = true;
    await enter("COORDINATOR", "/coordinator/graduation-plans");
    await page.getByRole("alert").filter({ hasText: "Submitted plans temporarily unavailable" }).waitFor();
    assert.equal(await page.locator(".advisor-plans-empty").count(), 0);
    state.coordinatorError = false; await page.getByRole("button", { name: "Retry submitted plans" }).click();
    await page.getByText("No submitted plans match these filters.", { exact: true }).waitFor();
    await page.locator(".filter-trigger").click(); await page.locator(".filter-popover-heading button").click();
    assert.equal(await page.locator(".coordinator-submitted-panel").getAttribute("aria-busy"), "false");
  });
  await check("Submitted plan read errors have a working retry", async () => {
    state.planError = true;
    await enter("COORDINATOR", `/coordinator/graduation-plans/${PLAN}`);
    await page.getByRole("alert").filter({ hasText: "Submitted plan temporarily unavailable" }).waitFor();
    state.planError = false; await page.getByRole("button", { name: "Retry submitted plan" }).click();
    await page.getByRole("heading", { name: `${student.fullName}'s plan.`, exact: true }).waitFor();
  });
  await check("Pending-work Normal student without a schedule opens the correct directory record", async () => {
    await enter("COORDINATOR", "/coordinator/pending-work");
    const record = page.getByRole("link", { name: student.fullName, exact: true });
    assert.equal(await record.getAttribute("href"), `/coordinator/students?search=${STUDENT}`);
    await record.click(); await page.getByRole("button", { name: `Details for ${student.fullName}`, exact: true }).click();
    await page.getByRole("dialog", { name: student.fullName }).locator(".student-detail-grid").waitFor();
    assert.equal(new URL(page.url()).searchParams.get("search"), STUDENT);
  });
  await check("No unhandled errors or non-fixture API calls", async () => { assert.deepEqual(errors, []); assert.deepEqual(unexpected, []); });
  await writeFile(new URL("../docs/integration-2026-11-09/graduation-workspace-ui.json", import.meta.url), JSON.stringify({ passed: results.length, results, errors, unexpected, api: "isolated fixtures", database: "not used" }, null, 2));
  console.log(`${results.length} graduation workspace checks passed.`);
} finally {
  for (const release of gates) release();
  await context?.unrouteAll({ behavior: "wait" });
  await browser?.close(); await vite.close();
}
