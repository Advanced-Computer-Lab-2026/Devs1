// Requirements 81 and 82 UI. Uses isolated API responses shaped like the real
// backend and the actual routed React application; no database.
// Supply an installed Playwright entry point via SCHEDULE_PROCESSING_PLAYWRIGHT_MODULE if needed.
import assert from "node:assert/strict";
import { createServer } from "vite";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";

const moduleName = process.env.SCHEDULE_PROCESSING_PLAYWRIGHT_MODULE || "playwright";
const imported = await import(path.isAbsolute(moduleName) ? pathToFileURL(moduleName).href : moduleName);
const { chromium } = imported.default || imported;
const root = fileURLToPath(new URL(".", import.meta.url));
const vite = await createServer({ root, configFile: path.join(root, "vite.config.js"), logLevel: "error", server: { host: "127.0.0.1", port: 0 } });

const TERM = "a".repeat(24);
const STUDENT = "61-00001";
const state = {};
const reset = (fields = {}) => Object.assign(state, {
  status: "READY_FOR_STUDENT_REVIEW", version: 1, processedAt: null, reopenedAt: null, reopenReason: "",
  blockers: [], validationIssues: [], statusMode: "ok", processMode: "ok", bodies: [], scheduleLoads: 0, ...fields,
});
reset();
const summary = () => ({ id: "b".repeat(24), academicTerm: TERM, status: state.status, version: state.version,
  processedAt: state.processedAt, reopenedAt: state.reopenedAt, reopenReason: state.reopenReason });
const processable = () => ["READY_FOR_STUDENT_REVIEW", "READY_TO_PROCESS", "DEFERRED_TO_NEXT_INSTALLMENT"].includes(state.status);
const scheduleView = () => ({
  scheduleId: "b".repeat(24), studentGucId: STUDENT, studentName: "Advising One", status: state.status, type: "ADVISING",
  academicTermId: TERM, registeredCreditHours: 4,
  courses: [{ courseId: "c".repeat(24), courseOfferingId: "o".repeat(24), code: "CSEN 501", name: "Databases", creditHours: 4, lectureGroupNumber: 1 }],
  weeklyActivities: [{ courseId: "c".repeat(24), courseCode: "CSEN 501", courseName: "Databases", type: "LECTURE", day: "MONDAY",
    dayName: "Monday", dayIndex: 1, startTime: "08:15", endTime: "09:45", room: "H1", groupNumber: 1 }],
  daysOff: ["Sunday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
});

let browser;
let passed = 0;
const check = async (name, fn) => { await fn(); passed += 1; console.log(`PASS ${name}`); };
try {
  await vite.listen();
  const url = `http://127.0.0.1:${vite.httpServer.address().port}`;
  browser = await chromium.launch({ channel: "msedge", headless: true });
  const page = await (await browser.newContext()).newPage();
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("https://fonts.googleapis.com/**", (route) => route.fulfill({ contentType: "text/css", body: "" }));
  const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET, POST, OPTIONS" };
  const reply = (route, status, json) => route.fulfill({ headers, status, json });
  await page.route("http://localhost:5000/api/**", async (route) => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    if (request.method() === "OPTIONS") return route.fulfill({ headers, status: 204, body: "" });
    if (pathname === `/api/schedules/${STUDENT}/current`) {
      state.scheduleLoads += 1;
      return reply(route, 200, scheduleView());
    }
    if (pathname === `/api/advising-students/${STUDENT}/schedule/processing`) {
      if (state.statusMode === "error") return reply(route, 500, { message: "Unable to load the schedule processing status." });
      return reply(route, 200, { schedule: summary(), canProcess: processable() && !state.blockers.length && !state.validationIssues.length,
        canReopen: state.status === "PROCESSED", blockers: processable() ? state.blockers : [], validationIssues: processable() ? state.validationIssues : [] });
    }
    if (pathname === `/api/advising-students/${STUDENT}/schedule/review-readiness`) {
      return reply(route, 200, { schedule: summary(), canMarkReady: true, blockers: [], validationIssues: [] });
    }
    if (pathname === `/api/advising-students/${STUDENT}/schedule/ready-for-review`) {
      state.bodies.push({ action: "ready", body: request.postDataJSON() });
      Object.assign(state, { status: "READY_FOR_STUDENT_REVIEW", version: state.version + 1 });
      return reply(route, 200, { message: "Schedule is ready for student review.", schedule: summary() });
    }
    if (pathname === `/api/advising-students/${STUDENT}/schedule/process`) {
      state.bodies.push({ action: "process", body: request.postDataJSON() });
      if (state.processMode === "conflict") {
        state.blockers = [{ type: "SLOT_CHANGE_PENDING", message: "1 slot-change request must be approved or rejected first." }];
        return reply(route, 409, { message: "The schedule cannot be processed yet. 1 slot-change request must be approved or rejected first.",
          blockers: state.blockers, validationIssues: [] });
      }
      Object.assign(state, { status: "PROCESSED", version: state.version + 1, processedAt: "2026-11-01T10:00:00.000Z" });
      return reply(route, 200, { message: "The schedule has been processed and is now final.", schedule: summary() });
    }
    if (pathname === `/api/advising-students/${STUDENT}/schedule/reopen`) {
      const body = request.postDataJSON();
      state.bodies.push({ action: "reopen", body });
      Object.assign(state, { status: "DRAFT", version: state.version + 1, reopenedAt: "2026-11-01T11:00:00.000Z", reopenReason: body.reason });
      return reply(route, 200, { message: "The schedule has been reopened and returned to Draft.", schedule: summary() });
    }
    return reply(route, 200, {});
  });
  const enter = async (role, target = `/advising/students/${STUDENT}/schedule`) => {
    if (page.url().startsWith(url)) await page.evaluate(() => localStorage.clear());
    await page.goto(`${url}/login`);
    await page.evaluate((userRole) => {
      localStorage.setItem("gucToken", "isolated-ui-token");
      localStorage.setItem("gucUser", JSON.stringify({ id: "staff", role: userRole, fullName: "Test Staff", studentType: "ADVISING" }));
    }, role);
    await page.goto(`${url}${target}`);
    if (["ADVISOR", "COORDINATOR"].includes(role)) await page.getByRole("button", { name: "Schedule processing", exact: true }).click();
  };
  const panel = page.getByRole("region", { name: "Schedule processing" });
  const processButton = panel.getByRole("button", { name: "Process schedule" });

  // ---------------- Requirement 81 ----------------
  await check("Coordinator sees a processable schedule and processes it after confirming", async () => {
    await enter("COORDINATOR");
    await panel.getByText("No pending requests or validation issues block processing.").waitFor();
    const loadsBefore = state.scheduleLoads;
    await processButton.click();
    await panel.getByText("It becomes final, and the student can no longer request slot changes.").waitFor();
    await panel.getByRole("button", { name: "Confirm processing" }).click();
    await panel.getByLabel("Reason for reopening (required)").waitFor();
    assert.deepEqual(state.bodies.at(-1), { action: "process", body: { academicTerm: TERM, version: 1 } });
    await page.getByText("Processed", { exact: true }).first().waitFor();
    assert.ok(state.scheduleLoads > loadsBefore, "schedule reloaded after processing");
    await panel.getByLabel("Reason for reopening (required)").waitFor();
    assert.equal(await processButton.count(), 0);
  });

  await check("cancelling the confirmation does not process", async () => {
    reset();
    await enter("ADVISOR");
    await processButton.click();
    await panel.getByRole("button", { name: "Cancel" }).click();
    await processButton.waitFor();
    assert.equal(state.bodies.length, 0);
  });

  await check("blockers and validation issues are listed and disable processing", async () => {
    reset({
      blockers: [{ type: "PAYMENT_CHOICE_PENDING", message: "The student must choose how to settle 1 approved extra-hours request first." }],
      validationIssues: [{ type: "CLASH", message: "CSEN 501 lecture group 1 clashes with CSEN 502 lecture group 1 on Monday." }],
    });
    await enter("ADVISOR");
    await panel.getByText("Resolve before processing").waitFor();
    await panel.getByText("must choose how to settle").waitFor();
    await panel.getByText("clashes with CSEN 502").waitFor();
    assert.equal(await processButton.isDisabled(), true);
  });

  await check("a request submitted meanwhile (409) is shown and the status refreshes", async () => {
    reset({ processMode: "conflict" });
    await enter("COORDINATOR");
    await processButton.click();
    await panel.getByRole("button", { name: "Confirm processing" }).click();
    await panel.getByRole("alert").getByText("The schedule cannot be processed yet.", { exact: false }).waitFor();
    await panel.getByText("Resolve before processing").waitFor();
    assert.equal(await processButton.isDisabled(), true);
    assert.equal(state.status, "READY_FOR_STUDENT_REVIEW");
  });

  await check("a draft cannot be processed from the panel", async () => {
    reset({ status: "DRAFT" });
    await enter("COORDINATOR");
    await panel.waitFor();
    assert.equal(await processButton.count(), 0);
    assert.equal(await panel.getByLabel("Reason for reopening (required)").count(), 0);
  });

  await check("a processing-status load error offers a working retry", async () => {
    reset({ statusMode: "error" });
    await enter("COORDINATOR");
    await panel.getByText("Unable to load the schedule processing status.").waitFor();
    state.statusMode = "ok";
    await panel.getByRole("button", { name: "Retry" }).click();
    await processButton.waitFor();
  });

  // ---------------- Requirement 82 ----------------
  await check("reopening requires a reason of at most 1000 characters", async () => {
    reset({ status: "PROCESSED", version: 2, processedAt: "2026-11-01T10:00:00.000Z" });
    await enter("ADVISOR");
    const reopenButton = panel.getByRole("button", { name: "Reopen schedule" });
    await reopenButton.waitFor();
    assert.equal(await reopenButton.isDisabled(), true);
    await panel.getByLabel("Reason for reopening (required)").fill("    ");
    assert.equal(await reopenButton.isDisabled(), true);
    await panel.getByLabel("Reason for reopening (required)").fill("x".repeat(1001));
    await panel.getByText("The reason is too long.").waitFor();
    assert.equal(await reopenButton.isDisabled(), true);
  });

  await check("Advisor reopens with a reason after confirming; the panel shows the reopened draft", async () => {
    await panel.getByLabel("Reason for reopening (required)").fill("  Failed a prerequisite in the makeup exam.  ");
    await panel.getByRole("button", { name: "Reopen schedule" }).click();
    await panel.getByText("It returns to Draft and is hidden from the student").waitFor();
    await panel.getByRole("button", { name: "Confirm reopening" }).click();
    await panel.getByText("Failed a prerequisite in the makeup exam.", { exact: true }).waitFor();
    assert.deepEqual(state.bodies.at(-1), { action: "reopen",
      body: { academicTerm: TERM, version: 2, reason: "Failed a prerequisite in the makeup exam." } });
    await panel.getByText("Failed a prerequisite in the makeup exam.", { exact: true }).waitFor();
    await panel.getByText("hidden from the student until it is completed").waitFor();
    await page.getByRole("link", { name: "Continue editing draft" }).waitFor();
  });

  // ---------------- Roles and layout ----------------
  await check("Advisor left container fits without scrolling at desktop heights", async () => {
    reset({ status: "DRAFT" });
    for (const height of [900, 800, 768]) {
      await page.setViewportSize({ width: 1440, height });
      await enter("ADVISOR");
      await panel.getByRole("button", { name: "Mark Ready for Student Review", exact: true }).waitFor();
      await page.keyboard.press("Escape");
      const content = page.locator(".schedule-page-content");
      assert(await content.evaluate(el => el.scrollHeight <= el.clientHeight + 1), `No left-container scroll at ${height}px`);
      assert(await page.locator(".student-home-table-scroll").evaluate(el => el.scrollHeight <= el.clientHeight + 1));
      await page.screenshot({ path: `../docs/screenshots/advisor-schedule-fit-${height}.png`, animations: "disabled" });
    }
  });
  await check("Advisor processing button fills Details width and opens an accessible responsive modal", async () => {
    for (const width of [1440, 390]) {
      reset({ status: "DRAFT" });
      await page.setViewportSize({ width, height: 900 });
      await enter("ADVISOR");
      const dialog = page.getByRole("dialog", { name: "Schedule processing", exact: true });
      await panel.getByText("The completed draft has no blocking validation issues.").waitFor();
      await panel.getByRole("button", { name: "Refresh validation", exact: true }).click();
      await panel.getByText("The completed draft has no blocking validation issues.").waitFor();
      const box = await dialog.boundingBox();
      assert(box.width <= width && box.height <= 900);
      await page.screenshot({ path: `../docs/screenshots/advisor-schedule-processing-${width}.png`, animations: "disabled" });
      await page.keyboard.press("Escape");
      assert.equal(await dialog.isVisible(), false);
      const trigger = page.getByRole("button", { name: "Schedule processing", exact: true });
      assert(await trigger.evaluate(el => el === document.activeElement));
      assert.deepEqual(await trigger.evaluate(el => {
        const style = getComputedStyle(el);
        return [style.justifyContent, style.alignItems, style.textAlign];
      }), ["center", "center", "center"]);
      assert(await page.locator(".student-home-table-scroll").evaluate(el => el.scrollHeight <= el.clientHeight + 1), "Advisor timetable has no internal vertical scrolling");
      const buttonBox = await trigger.boundingBox();
      const detailsBox = await page.locator(".schedule-details-panel").boundingBox();
      assert(Math.abs(buttonBox.width - detailsBox.width) < 1);
      assert(buttonBox.y >= detailsBox.y + detailsBox.height);
      const colors = await trigger.evaluate(el => ({ bg: getComputedStyle(el).backgroundColor, text: getComputedStyle(el).color }));
      assert.deepEqual(colors, { bg: "rgb(8, 127, 140)", text: "rgb(255, 255, 255)" });
      await trigger.click();
      await panel.getByRole("button", { name: "Mark Ready for Student Review", exact: true }).click();
      await panel.getByRole("button", { name: "Confirm student review", exact: true }).click();
      await processButton.waitFor();
      assert.deepEqual(state.bodies.at(-1), { action: "ready", body: { academicTerm: TERM, version: 1 } });
      await page.getByRole("button", { name: "Close schedule processing", exact: true }).click();
      assert.equal(await dialog.isVisible(), false);
    }
  });
  await check("the panel is staff-only: no panel for the Administrator's read-only view", async () => {
    reset({ status: "PROCESSED" });
    await enter("ADMINISTRATOR", `/admin/students/${STUDENT}/schedule`);
    await page.getByText("Advising One", { exact: false }).first().waitFor();
    assert.equal(await panel.count(), 0);
  });

  await check("panel fits a phone-width screen", async () => {
    reset();
    await page.setViewportSize({ width: 375, height: 812 });
    await enter("COORDINATOR");
    await processButton.waitFor();
    const widths = await page.evaluate(() => ({ page: document.documentElement.scrollWidth, viewport: window.innerWidth }));
    assert.ok(widths.page <= widths.viewport, JSON.stringify(widths));
  });

  assert.deepEqual(errors, []);
  console.log(`Requirements 81 and 82 UI: ${passed} checks passed.`);
} finally {
  if (browser) await browser.close();
  await vite.close();
}
