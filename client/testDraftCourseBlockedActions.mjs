import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { createServer } from "vite";
import { chromium } from "playwright";

// Isolated routed UI fixtures: no live API or database writes.
const term = { id: "term1", _id: "term1", season: "WINTER", academicYear: "2026/2027" };
const course = { courseId: "course1", courseOfferingId: "offering1", code: "CSEN 501", name: "Introduction to Databases", courseType: "CORE", semester: 5, creditHours: 4, lectureHours: 2, tutorialHours: 2, labHours: 0 };
const student = { studentId: "61-00001", fullName: "Fixture Student", studentType: "ADVISING", enrollmentStatus: "ACTIVE", currentSemester: 5, gpa: 2, academicStanding: "GOOD_ACADEMIC_STANDING", schedule: { id: "draft1", status: "DRAFT", version: 1 }, workflow: { status: "DRAFT", label: "Draft" }, pendingRequests: [], advisingReasons: [] };
let mode = "unapproved";
let added = false;
let addCalls = 0;
let slotCalls = 0;
const server = await createServer({ logLevel: "error", server: { host: "127.0.0.1", port: 0 } });
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ channel: "msedge", headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.addInitScript(() => {
    localStorage.setItem("gucToken", "fixture");
    localStorage.setItem("gucUser", JSON.stringify({ id: "coordinator1", role: "COORDINATOR", fullName: "Fixture Coordinator" }));
  });
  await page.route("https://fonts.googleapis.com/**", route => route.fulfill({ body: "", contentType: "text/css" }));
  await page.route("http://localhost:5000/api/**", async route => {
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,OPTIONS" };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const path = new URL(route.request().url()).pathname;
    let json = {};
    if (path === "/api/advising-students/61-00001") json = { student, academicTerm: term, preferences: null, bachelorProject: null, labels: { advisingReasons: {} }, mandatoryCourses: { candidates: [], removedByApproval: [] } };
    else if (path === "/api/academic-terms") json = { terms: [term] };
    else if (path.endsWith("/current")) json = { academicTermId: term.id, scheduleId: "draft1", status: mode === "processed" ? "PROCESSED" : "DRAFT", courses: [], weeklyActivities: [], daysOff: [] };
    else if (path.endsWith("/eligible-courses")) {
      const allowed = ["allowed", "missing-groups", "regular"].includes(mode);
      json = { academicTerm: term, count: 1, currentSemester: 5, courses: [course],
        selectedCourses: added || mode === "processed" ? [course] : [],
        mandatoryCourses: mode === "mandatory" ? [{ ...course, courseId: "mandatory1", courseOfferingId: "mandatory-offering", code: "CSEN 201", name: "Mandatory course", selectable: true, inDraft: false, reasons: ["FAILED"] }] : [],
        selection: { canAddCourses: !["closed", "processed"].includes(mode), message: mode === "closed" ? "The advising period has closed." : mode === "processed" ? "Courses can only be added to an open advising draft." : "", draft: { id: "draft1", status: mode === "processed" ? "PROCESSED" : "DRAFT", version: added ? 2 : 1, courseIds: added ? [course.courseId] : [] } },
        creditHourSummary: { available: mode !== "unavailable", draftVersion: added ? 2 : 1, selected: added ? 4 : 0, allowed: allowed ? 32 : 28, standardForCourses: 0, extra: allowed ? 4 : 0, remaining: allowed ? 4 : 0, reservedForBachelor: 28,
          activatedExtraHourGrants: allowed ? [{ courseId: course.courseId, hours: 4, totalAllowed: 4 }] : [] },
        extraHours: { canRequest: true, courseRequestStatuses: { [course.courseId]: mode === "pending" ? "PENDING_COORDINATOR" : mode === "settlement" ? "AWAITING_SETTLEMENT" : undefined } },
        bachelorProject: { selected: ["regular", "processed"].includes(mode) ? null : { takenThisTerm: true }, companions: { total: 0, core: 0, humanities: 0 } }, bachelorOfferings: [],
      };
    } else if (path.endsWith("/slots")) {
      slotCalls++;
      json = { course, draftVersion: added ? 2 : 1, assignment: added ? { lectureGroupNumber: 1, tutorialGroupNumber: 1 } : {}, groups: ["LECTURE", "TUTORIAL"].map((type, index) => ({ id: `slot${index}`, type, groupNumber: 1, lectureGroupNumber: 1, remainingCapacity: 10, maximumCapacity: 20, day: "MONDAY", startTime: "10:00", endTime: "11:30", room: "C1.301" })) };
    } else if (path.endsWith("/draft-schedule/courses") && route.request().method() === "POST") {
      addCalls++;
      assert.equal(mode, "allowed", "Blocked scenarios must not reach the add API");
      assert.deepEqual(route.request().postDataJSON(), { academicTerm: term.id, courseOffering: course.courseOfferingId, version: 1, lectureGroupNumber: 1, tutorialGroupNumber: 1 });
      added = true;
      json = { message: "Course added.", draft: { id: "draft1", status: "DRAFT", version: 2, courseIds: [course.courseId] } };
    }
    return route.fulfill({ headers, json });
  });
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  const open = async scenario => {
    mode = scenario;
    added = false;
    await page.goto(`${origin}/coordinator/students/61-00001/draft-schedule`);
    if (!["regular", "processed"].includes(scenario)) {
      const steps = page.getByRole("navigation", { name: "Draft selection steps", exact: true });
      const bachelor = steps.getByRole("button", { name: "Bachelor", exact: true });
      await bachelor.waitFor();
      assert((await steps.boundingBox()).height < 80, "The circular steps remain compact");
      const panelBox = await page.locator('.advising-course-picker').boundingBox();
      const pickerHeader = await page.locator('.advising-course-picker > .advising-draft-panel-heading').boundingBox();
      const stepsBox = await steps.boundingBox();
      const circleBox = await bachelor.locator('.draft-picker-step-circle').boundingBox();
      const termBox = await page.getByRole('combobox', { name: 'Academic term', exact: true }).boundingBox();
      assert(panelBox.x + panelBox.width - stepsBox.x - stepsBox.width <= 16 && circleBox.y - pickerHeader.y <= 16, 'Steps sit near the header top-right corner');
      assert(termBox.x - panelBox.x <= 16 && termBox.y - pickerHeader.y <= 16, 'Term menu sits near the header top-left corner');
      assert.equal(await bachelor.getAttribute("aria-current"), "step");
      assert.equal(await page.getByRole("heading", { name: "Courses to add", exact: true }).count(), 0);
      assert(await page.getByRole("group", { name: "Bachelor project offerings", exact: true }).isVisible());
      await mkdir("../../artifacts/draft-picker-steps", { recursive: true });
      await page.screenshot({ path: `../../artifacts/draft-picker-steps/bachelor-${page.viewportSize().width}.png`, fullPage: true });
      const courses = steps.getByRole("button", { name: "Courses", exact: true });
      await courses.focus();
      await courses.press("Enter");
      assert.equal(await courses.getAttribute("aria-current"), "step");
      assert.equal(await page.getByRole("group", { name: "Bachelor project offerings", exact: true }).count(), 0);
    }
    await page.getByRole("button", { name: `${["closed", "processed"].includes(mode) ? "View" : "Choose"} course groups for ${course.name}`, exact: true }).waitFor();
  };
  const previewGroups = async () => {
    const before = slotCalls;
    await page.getByRole("button", { name: `${["closed", "processed"].includes(mode) ? "View" : "Choose"} course groups for ${course.name}`, exact: true }).click();
    const dialog = page.getByRole("dialog", { name: course.name, exact: true });
    await dialog.getByRole("cell", { name: "Lecture", exact: true }).waitFor();
    assert(slotCalls > before);
    const lecture = dialog.getByRole("combobox", { name: /^Lecture group/ });
    if (await lecture.count()) {
      await lecture.selectOption("1");
      await dialog.getByRole("combobox", { name: /^Tutorial group/ }).selectOption("1");
    }
    await dialog.getByRole("button", { name: ["closed", "processed"].includes(mode) ? "Close" : "Done", exact: true }).click();
    await dialog.waitFor({ state: "hidden" });
  };
  const assertBlocked = async (reason, keyboard = false) => {
    const button = page.getByRole("button", { name: `Add ${course.name} to draft`, exact: true });
    assert.equal(await button.getAttribute("aria-disabled"), "true");
    assert.equal(await button.evaluate(el => el.disabled), false, "Business-rule blocking still permits explanatory activation");
    assert.equal(await page.locator('.advising-course-card-guidance').count(), 0, "Blocking explanations are shown through Sileo only");
    await button.hover({ force: true });
    await button.evaluate(async el => { await Promise.allSettled(el.getAnimations().map(animation => animation.finished)); });
    assert.match(await button.evaluate(el => getComputedStyle(el).boxShadow), /rgba\(0, 0, 0, 0\.14\)/, "Add to draft has a soft neutral hover shadow");
    if (keyboard) { await button.focus(); await button.press("Enter"); }
    else { await button.scrollIntoViewIfNeeded(); const box = await button.boundingBox(); await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2); }
    const toast = page.locator('[data-sileo-toast="true"][data-state="error"]');
    await toast.getByText("Course cannot be added", { exact: true }).waitFor();
    assert((await toast.textContent()).includes(reason));
    assert.equal(addCalls, 0);
  };
  for (const [scenario, reason] of [
    ["unapproved", "Request extra hours"], ["pending", "waiting for Coordinator approval"],
    ["settlement", "waiting for the student to pay"], ["unavailable", "Credit hours are unavailable"],
    ["mandatory", "Add the mandatory courses first"], ["closed", "The advising period has closed"],
  ]) {
    await open(scenario);
    await previewGroups();
    await assertBlocked(reason, scenario === "pending");
    console.log(`PASS ${scenario}: groups preview opens and blocked add shows Sileo without an API write`);
  }
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await open('processed');
    const picker = page.locator('.advising-course-picker');
    const notice = picker.getByRole('status');
    await notice.getByText('Courses can only be added to an open advising draft.', { exact: true }).waitFor();
    const noticeBox = await notice.boundingBox();
    const headingBox = await picker.getByRole('heading', { name: 'Courses to add', exact: true }).boundingBox();
    assert(noticeBox.y + noticeBox.height <= headingBox.y, 'Thin notice sits above Courses to add');
    assert(noticeBox.height < 55);
    assert.equal(await page.locator('.advising-draft-schedule-panel').getByText('Courses can only be added to an open advising draft.', { exact: true }).count(), 0);
    await page.getByRole('heading', { name: 'Courses in schedule', exact: true }).waitFor();
    assert.equal(await page.getByRole('button', { name: /^(Choose|Change).*groups/ }).count(), 0);
    assert.equal(await page.getByRole('button', { name: `Add ${course.name} to draft`, exact: true }).count(), 0);
    await page.getByRole('button', { name: `View timetable groups for ${course.name}`, exact: true }).click();
    const readonlyDialog = page.getByRole('dialog', { name: course.name, exact: true });
    await readonlyDialog.getByRole('cell', { name: 'Lecture', exact: true }).waitFor();
    assert.equal(await readonlyDialog.getByRole('combobox').count(), 0, 'Processed schedules show no group editing controls');
    await readonlyDialog.getByText('View published groups. Changes require an open advising draft.', { exact: true }).waitFor();
    await readonlyDialog.getByRole('button', { name: 'Close', exact: true }).click();
    await previewGroups();
    assert.equal(addCalls, 0);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.screenshot({ path: `../../artifacts/draft-picker-steps/processed-${width}.png`, fullPage: true });
  }
  console.log('PASS processed schedules: view-only groups, no editable controls, no add writes, and thin notice above the picker at desktop/mobile widths');
  await page.setViewportSize({ width: 390, height: 844 });
  await open("regular");
  assert.equal(await page.getByRole("navigation", { name: "Draft selection steps", exact: true }).count(), 0);
  await page.getByRole("heading", { name: "Courses to add", exact: true }).waitFor();
  await open("missing-groups");
  await assertBlocked("Choose all required course groups", true);
  mode = "allowed";
  await previewGroups();
  const steps = page.getByRole("navigation", { name: "Draft selection steps", exact: true });
  await steps.getByRole("button", { name: "Bachelor", exact: true }).click();
  await steps.getByRole("button", { name: "Courses", exact: true }).click();
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.screenshot({ path: "../../artifacts/draft-picker-steps/courses-390.png", fullPage: true });
  const add = page.getByRole("button", { name: `Add ${course.name} to draft`, exact: true });
  assert.equal(await add.getAttribute("aria-disabled"), null);
  await add.hover();
  await add.evaluate(async el => { await Promise.allSettled(el.getAnimations().map(animation => animation.finished)); });
  assert.match(await add.evaluate(el => getComputedStyle(el).boxShadow), /rgba\(0, 0, 0, 0\.14\)/);
  await add.click();
  await page.getByText(`${course.code} added to draft`, { exact: true }).waitFor();
  assert.equal(addCalls, 1);
  await page.getByRole('button', { name: `Change timetable groups for ${course.name}`, exact: true }).click();
  const editDialog = page.getByRole('dialog', { name: course.name, exact: true });
  await editDialog.getByRole('combobox', { name: 'Lecture group', exact: true }).waitFor();
  await editDialog.getByText('Assigned', { exact: true }).first().waitFor();
  assert.equal(await editDialog.getByRole('combobox', { name: 'Lecture group', exact: true }).inputValue(), '1');
  assert.equal(await editDialog.getByRole('combobox', { name: 'Tutorial group', exact: true }).inputValue(), '1');
  assert.equal(await editDialog.getByRole('button', { name: /Remove.*(slot|group)/i }).count(), 0);
  const done = editDialog.getByRole('button', { name: 'Done', exact: true });
  const lecture = editDialog.getByRole('combobox', { name: 'Lecture group', exact: true });
  await lecture.selectOption('');
  assert.equal(await done.getAttribute('aria-disabled'), 'true');
  await done.hover();
  assert.equal(await done.evaluate(el => getComputedStyle(el).cursor), 'not-allowed');
  assert.equal(await done.evaluate(el => getComputedStyle(el).boxShadow), 'none');
  await done.click({ force: true });
  await page.getByText('Choose a lecture group before saving your changes.', { exact: true }).waitFor({ state: 'attached' });
  const toastLayer = page.locator('.app-toast-layer');
  assert(await toastLayer.evaluate(el => el.matches(':popover-open') && el.parentElement.matches('dialog:modal')), 'Toast is above the active modal backdrop');
  const toastTitle = page.getByText('Course groups cannot be saved', { exact: true });
  await toastTitle.waitFor();
  await toastTitle.hover();
  await page.getByText('Choose a lecture group before saving your changes.', { exact: true }).waitFor();
  await toastLayer.evaluate(async el => { await Promise.allSettled(el.getAnimations({ subtree: true }).map(animation => animation.finished)); });
  assert(await toastTitle.evaluate(el => {
    const bounds = el.getBoundingClientRect();
    const top = document.elementFromPoint(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
    return Boolean(top?.closest('[data-sileo-toast]')?.contains(el));
  }), 'Toast is reachable above the backdrop');
  await page.screenshot({ path: '../../artifacts/draft-picker-steps/group-validation-toast-390.png', fullPage: true });
  assert(await editDialog.isVisible());
  await done.focus();
  await done.press('Enter');
  assert(await editDialog.isVisible());
  await lecture.selectOption('1');
  await lecture.hover();
  assert.equal(await lecture.evaluate(el => getComputedStyle(el).boxShadow), 'none');
  assert.equal(await done.getAttribute('aria-disabled'), null);
  await editDialog.getByRole('button', { name: 'Done', exact: true }).click();
  await editDialog.waitFor({ state: 'hidden' });
  assert(await toastLayer.evaluate(el => el.parentElement === document.body && el.matches(':popover-open')), 'Toast returns to the page after the modal closes');
  assert.deepEqual(errors, []);
  console.log("PASS mobile: missing groups produces keyboard feedback; approved and settled hours plus selected groups add exactly once");
} finally {
  await browser?.close();
  await server.close();
}
