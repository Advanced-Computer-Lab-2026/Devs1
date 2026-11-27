import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { createServer } from "vite";
import { chromium } from "playwright";
import { hideCoordinatorNavbar } from "./coordinatorStudentNavbarQa.mjs";

// Routed UI with isolated API fixtures; never reads or writes a live database.
const term = { id: "term1", _id: "term1", academicYear: "2026/2027", season: "WINTER" };
const studentId = "61-00001";
const student = {
  id: "student1", studentId, fullName: "Mariam Ahmed Hassan", email: "mariam.ahmed@student.guc.edu.eg",
  major: "Computer Science", faculty: "Media Engineering and Technology", currentSemester: 5, gpa: 1.85,
  enrollmentStatus: "ACTIVE", studentType: "ADVISING", accountStatus: "ACTIVE", academicStanding: "GOOD_ACADEMIC_STANDING",
  advisor: { fullName: "Dr. Sara Mahmoud", email: "sara.mahmoud@guc.edu.eg" }, isMyStudent: false,
  lastUpdatedAt: "2026-11-26T10:00:00Z", schedule: null, advisingReasons: ["TRANSFER_STUDENT"], pendingRequests: [],
  workflow: { status: "NOT_STARTED", label: "Not started", blockingStep: "Create the draft schedule", waitingOn: "ADVISOR" },
};
const bachelorProject = { academicTerm: term, eligible: false, reasons: ["Complete the required semester 1–6 courses first."], failedCourses: [], selected: null, seasonOptions: [], canAdd: false, canRemove: false };
const mandatoryCandidates = [];
const approvedRemovals = [];
const creditHourAllowance = { allowedHours: 28, standardHours: 28, currentSemester: 5, probation: false };
const details = () => ({ student, academicTerm: term, bachelorProject, preferences: null,
  labels: { advisingReasons: { TRANSFER_STUDENT: "Transfer student" }, pendingRequestTypes: {} },
  mandatoryCourses: { candidates: mandatoryCandidates, removedByApproval: approvedRemovals },
});
const courses = [
  ["c1", "CSEN 501", "Introduction to Databases", "CORE", 5],
  ["c2", "CSEN 503", "Introduction to Communication Networks", "CORE", 5],
  ["c3", "HUMA 301", "Introduction to Management", "HUMANITIES", 3],
].map(([courseId, code, name, courseType, semester]) => ({ courseId, code, name, courseType, semester, creditHours: 4, courseOfferingId: `offering-${courseId}` }));
const history = [
  { id: "history2", action: "REOPENED", scheduleVersion: 2, occurredAt: "2026-11-06T07:15:19Z", academicTerm: "Spring 2026/2027", reopeningReason: "Urgent timetable adjustment due to room reallocation.", staff: { fullName: "System Administrator", email: "administrator@guc.edu.eg", role: "ADMINISTRATOR" } },
  { id: "history1", action: "PROCESSED", scheduleVersion: 1, occurredAt: "2026-11-05T21:15:19Z", academicTerm: "Spring 2026/2027", staff: { fullName: "System Coordinator", email: "coordinator@guc.edu.eg", role: "COORDINATOR" } },
];
const vite = await createServer({ logLevel: "error", server: { host: "127.0.0.1", port: 0 } });
let browser;
let failDetails = false;
let createCalls = 0;
let assignmentCalls = 0;
let failAccount = false;
let failDecision = false;
let decisionCalls = 0;
let slotsGate;
let selectedDraftCourses = [];
try {
  await vite.listen();
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const withoutNavbar = process.argv.includes("--without-coordinator-navbar");
  if (withoutNavbar) await hideCoordinatorNavbar(context);
  await context.addInitScript(() => {
    localStorage.setItem("gucToken", "fixture");
    if (!localStorage.getItem("gucUser")) localStorage.setItem("gucUser", JSON.stringify({ id: "staff", role: "COORDINATOR", fullName: "Main Coordinator" }));
  });
  const page = await context.newPage();
  const screenshot = (options) => withoutNavbar ? Promise.resolve() : page.screenshot(options);
  page.setDefaultTimeout(10000);
  page.setDefaultNavigationTimeout(30000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => { if (message.type() === "error" && !message.text().startsWith("Failed to load resource")) errors.push(message.text()); });
  await page.route("https://fonts.googleapis.com/**", (route) => route.fulfill({ body: "", contentType: "text/css" }));
  await page.route("http://localhost:5000/api/**", async (route) => {
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PUT,PATCH,OPTIONS" };
    if (route.request().method() === "OPTIONS") return route.fulfill({ headers, status: 204 });
    const requestUrl = new URL(route.request().url());
    const pathname = requestUrl.pathname;
    if (pathname.endsWith("/slots") && slotsGate) await slotsGate;
    let json = {};
    if (pathname === `/api/advising-students/${studentId}`) {
      if (failDetails) return route.fulfill({ headers, status: 503, json: { message: "Student details are unavailable." } });
      json = details();
    } else if (pathname === '/api/coordinator/mandatory-course-removal-requests/removal-fixture/decision') {
      decisionCalls++;
      assert.equal(route.request().method(), 'PATCH');
      assert.deepEqual(route.request().postDataJSON(), { status: 'APPROVED', responseNote: 'Fixture decision note' });
      if (failDecision) return route.fulfill({ headers, status: 503, json: { message: 'Decision service is temporarily unavailable.' } });
      student.pendingRequests = student.pendingRequests.filter(request => request.requestId !== 'removal-fixture');
      json = { message: 'Removal approved.' };
    } else if (pathname === "/api/advising-students") json = { students: [], total: 0, summary: { assignedToMe: 0, waitingOnStep: 0 } };
    else if (pathname === "/api/advising-students/graduation-plans") json = { students: [], submitted: [] };
    else if (pathname === `/api/coordinator/students/${studentId}`) {
      if (failAccount) return route.fulfill({ headers, status: 503, json: { message: "Student account information is unavailable." } });
      json = student;
    } else if (pathname.endsWith("/advising-summary")) json = {
      advisingReasons: [{ value: "TRANSFER_STUDENT", label: "Transfer from another major or university" }],
      creditHourAllowance,
      workflow: student.workflow, bachelorProject,
    };
    else if (pathname.endsWith("/schedule-history")) json = { entries: history.filter((entry) => !requestUrl.searchParams.get("action") || entry.action === requestUrl.searchParams.get("action")).filter((entry) => !requestUrl.searchParams.get("search") || `${entry.staff.fullName} ${entry.staff.email}`.toLowerCase().includes(requestUrl.searchParams.get("search").toLowerCase())) };
    else if (pathname.endsWith("/advisor-assignment")) {
      assignmentCalls++;
      const body = route.request().postDataJSON();
      if (body.email !== "new.advisor@guc.edu.eg") return route.fulfill({ headers, status: 400, json: { message: "Advisor not found." } });
      student.advisor = { id: "new-advisor", fullName: "Dr. New Advisor", email: body.email };
      json = { advisor: student.advisor };
    } else if (pathname.endsWith("/draft-schedule")) {
      createCalls++;
      assert.deepEqual(route.request().postDataJSON(), { academicTerm: term.id });
      student.schedule = { id: "draft1", status: "DRAFT", version: 1, courseIds: [] };
      student.workflow = { ...student.workflow, status: "DRAFT", label: "Draft", blockingStep: "Advisor to complete the draft and send it for student review" };
      json = { ...details(), message: "Draft schedule created." };
    } else if (pathname === "/api/academic-terms") json = { terms: [term] };
    else if (pathname.endsWith("/eligible-courses")) json = {
      academicTerm: term, count: courses.length, currentSemester: 5, courses, selectedCourses: selectedDraftCourses, mandatoryCourses: [],
      selection: { canAddCourses: Boolean(student.schedule), draft: student.schedule },
      creditHourSummary: { available: true, draftVersion: student.schedule?.version ?? null, selected: 0, allowed: 28, standardForCourses: 28, extra: 0, remaining: 28, reservedForBachelor: 0 },
    };
    else if (pathname === `/api/schedules/${studentId}/current`) json = { academicTermId: term.id, scheduleId: student.schedule?.id, status: student.schedule?.status, courses: [], weeklyActivities: [], daysOff: [] };
    else if (pathname.endsWith("/slots")) json = { groups: ["LECTURE", "TUTORIAL", "LAB"].map((type, index) => ({ id: `group-${index}`, type, groupNumber: 1, lectureGroupNumber: 1, day: "MONDAY", startTime: "10:00", endTime: "11:30", room: `C${index + 1}.301`, remainingCapacity: 20, maximumCapacity: 30 })), assignment: {}, course: { ...courses[0], lectureHours: 2, tutorialHours: 2, labHours: 2 } };
    else if (pathname === "/api/coordinator/pending-work") json = {
      generatedAt: "2026-11-26T10:00:00Z", students: [{ ...student, requestsAwaitingAction: [] }],
      summary: { studentCount: 1, withPendingWork: 1, requestsAwaitingAction: 0, waitingOn: { ADVISOR: 1 } },
      groups: { byAdvisor: [], byRequestType: [] },
    };
    return route.fulfill({ headers, json });
  });
  const origin = `http://127.0.0.1:${vite.httpServer.address().port}`;
  if (process.argv.includes('--requests-only')) {
    await mkdir('../../artifacts/coordinator-student-details', { recursive: true });
    student.pendingRequests.push(
      { requestId: 'removal-fixture', type: 'MANDATORY_REMOVAL', course: { code: 'MATH 401', name: 'Mathematics IV Probability and Statistics' }, detail: 'Removal requested because of a documented academic exception.', submittedAt: '2026-11-26T10:00:00Z' },
      { type: 'SLOT_CHANGE', course: { code: 'CSEN 501', name: 'Introduction to Databases' }, detail: 'Tutorial slot change', submittedAt: '2026-11-26T11:00:00Z' },
      { type: 'EXTRA_HOURS', course: null, detail: '4 extra credit hours requested', submittedAt: null }
    );
    await page.goto(`${origin}/advising/students/${studentId}`);
    const picker = page.getByRole('combobox', { name: 'Student detail view', exact: true });
    await picker.click();
    await page.getByRole('option', { name: 'Pending requests', exact: true }).click();
    const table = page.getByRole('table', { name: 'Pending requests', exact: true });
    await table.getByText('MATH 401', { exact: true }).waitFor();
    assert.deepEqual(await table.locator('th').allTextContents(), ['Type', 'Course code', 'Submitted']);
    assert.equal(await table.getByRole('textbox').count(), 0);
    assert.equal(await table.getByText(student.pendingRequests[0].detail, { exact: true }).count(), 0);
    const row = table.getByRole('row', { name: 'View Mandatory-course removal for MATH 401', exact: true });
    const modal = page.getByRole('dialog', { name: 'Mandatory-course removal', exact: true });
    for (const width of [1440, 390, 375]) {
      await page.setViewportSize({ width, height: 900 });
      await row.click();
      await modal.getByText(student.pendingRequests[0].detail, { exact: true }).waitFor();
      const decision = modal.getByRole('combobox', { name: /^Decision/ });
      const note = modal.getByRole('textbox', { name: /^Response note/ });
      const save = modal.getByRole('button', { name: 'Save decision' });
      assert.equal(await save.getAttribute('aria-disabled'), 'true');
      if (width === 1440) {
        await save.click({ force: true });
        assert.equal(await decision.getAttribute('aria-invalid'), 'true');
        assert.equal(await note.getAttribute('aria-invalid'), 'true');
        assert.equal(await note.evaluate(el => getComputedStyle(el).borderTopColor), 'rgb(201, 54, 69)');
        assert(await note.evaluate(el => el.getAnimations().length > 0), 'Missing field shakes');
        const errorTitle = page.getByText('Decision cannot be saved', { exact: true });
        await errorTitle.waitFor();
        await errorTitle.hover();
        await page.getByText('Choose a decision and enter a response note before saving.', { exact: true }).waitFor();
        assert(await errorTitle.evaluate(el => {
          const host = el.closest('.app-toast-layer');
          const bounds = el.getBoundingClientRect();
          return host?.matches(':popover-open') && host.parentElement.matches('dialog:modal') && document.elementFromPoint(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2)?.closest('[data-sileo-toast]')?.contains(el);
        }), 'Validation error is visible above the modal backdrop');
        assert.equal(decisionCalls, 0, 'Missing fields never call the decision API');
      }
      await decision.click();
      const option = modal.getByRole('option', { name: 'Approve removal', exact: true });
      await option.waitFor();
      const decisionBox = await decision.boundingBox();
      const optionBox = await option.boundingBox();
      assert(optionBox.y >= decisionBox.y + decisionBox.height, `Decision dropdown opens below the field at ${width}px`);
      await screenshot({ path: `../../artifacts/coordinator-student-details/decision-dropdown-${width}.png`, fullPage: true });
      await option.click();
      assert.equal(await save.getAttribute('aria-disabled'), 'true');
      if (width === 1440) {
        await save.focus(); await save.press('Enter');
        assert.equal(await decision.getAttribute('aria-invalid'), null);
        assert.equal(await note.getAttribute('aria-invalid'), 'true');
        assert.equal(decisionCalls, 0);
      }
      await note.fill('Fixture decision note');
      assert.equal(await note.getAttribute('aria-invalid'), null);
      assert.equal(await save.getAttribute('aria-disabled'), null);
      assert(await note.evaluate(el => parseFloat(getComputedStyle(el).borderRadius) >= 12));
      const bounds = await modal.boundingBox();
      assert(bounds.x >= 0 && bounds.x + bounds.width <= width);
      await screenshot({ path: `../../artifacts/coordinator-student-details/pending-request-modal-${width}.png`, fullPage: true });
      await page.keyboard.press('Escape');
      await modal.waitFor({ state: 'hidden' });
      assert(await row.evaluate(el => el === document.activeElement));
      await row.press('Enter');
      assert.equal(await note.inputValue(), 'Fixture decision note');
      assert.equal(await decision.inputValue(), 'APPROVED');
      await modal.getByRole('button', { name: 'Close pending request details' }).click();
      // Reset only the fixture form before checking initial validation again.
      await row.press('Space');
      await decision.selectOption(''); await note.fill('');
      await page.mouse.click(0, 0);
      await modal.waitFor({ state: 'hidden' });
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await screenshot({ path: `../../artifacts/coordinator-student-details/pending-requests-table-${width}.png`, fullPage: true });
    }
    assert.equal(decisionCalls, 0);
    for (const [name, detail] of [['View Slot change for CSEN 501', 'Tutorial slot change'], ['View Extra hours', '4 extra credit hours requested']]) {
      await table.getByRole('row', { name, exact: true }).click();
      const detailsModal = page.getByRole('dialog');
      await detailsModal.getByText(detail, { exact: true }).waitFor();
      assert.equal(await detailsModal.getByRole('combobox').count(), 0);
      await page.keyboard.press('Escape');
    }
    await row.click();
    await modal.getByRole('combobox', { name: /^Decision/ }).selectOption('APPROVED');
    await modal.getByRole('textbox', { name: /^Response note/ }).fill('Fixture decision note');
    failDecision = true;
    await modal.getByRole('button', { name: 'Save decision' }).click();
    await modal.getByRole('alert').getByText('Decision service is temporarily unavailable.', { exact: true }).waitFor();
    assert.equal(await modal.getByRole('textbox', { name: /^Response note/ }).inputValue(), 'Fixture decision note');
    failDecision = false;
    await modal.getByRole('button', { name: 'Save decision' }).click();
    await modal.waitFor({ state: 'hidden' });
    assert.equal(decisionCalls, 2);
    assert.equal(await table.getByText('MATH 401', { exact: true }).count(), 0);
    student.pendingRequests.length = 0;
    await page.reload(); await picker.click(); await page.getByRole('option', { name: 'Pending requests', exact: true }).click();
    await page.getByText('This student has no pending requests.', { exact: true }).waitFor();
    assert.deepEqual(errors, []);
    console.log('PASS pending requests: compact table, three request types, modal keyboard/focus/mobile layout, persistent notes, validation, failed save and successful retry');
  } else if (process.argv.includes('--mandatory-only')) {
    await mkdir('../../artifacts/coordinator-student-details', { recursive: true });
    mandatoryCandidates.push({ courseId: 'mandatory1', code: 'MATH 401', name: 'Mathematics IV Probability and Statistics', creditHours: 4, reasons: ['FAILED'], requiredThisTerm: true, offeredThisTerm: true, removalPending: true, lastAttempt: { term, grade: 'F' } });
    approvedRemovals.push({ courseId: 'removed1', code: 'ELCT 401', name: 'Electric Circuits II', reasons: ['FAILED'], removalDecidedAt: '2026-11-26T10:00:00Z' });
    await page.goto(`${origin}/advising/students/${studentId}`);
    await page.locator('.schedule-history-table tbody td').first().waitFor();
    const tableAppearance = (table) => {
      const styles = element => {
        const css = getComputedStyle(element);
        return Object.fromEntries(['fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing', 'textTransform', 'color', 'backgroundColor', 'paddingTop', 'paddingRight', 'borderRightStyle', 'verticalAlign'].map(key => [key, css[key]]));
      };
      return { header: styles(table.querySelector('th')), cell: styles(table.querySelector('td')), borderCollapse: getComputedStyle(table).borderCollapse };
    };
    const historyAppearance = await page.locator('.schedule-history-table').evaluate(tableAppearance);
    const picker = page.getByRole('combobox', { name: 'Student detail view', exact: true });
    await picker.click();
    await page.getByRole('option', { name: 'Mandatory course candidates', exact: true }).click();
    const panel = page.locator('.mandatory-candidates-panel');
    await panel.getByText('Electric Circuits II', { exact: true }).waitFor();
    assert.deepEqual(await panel.locator('.mandatory-table').evaluate(tableAppearance), historyAppearance, 'Mandatory table matches the local schedule-history typography, spacing, colors and separators');
    assert.equal(await panel.getByRole('heading').count(), 0, 'Repeated heading is hidden');
    assert.equal(await panel.locator('.mandatory-table [title]').count(), 0, 'Table tooltips have moved into the details modal');
    assert.equal(await panel.locator('.cell-secondary').getByText('Removal requested, awaiting Coordinator decision', { exact: true }).count(), 0, 'Pending removal message is not inline');
    assert.equal(await panel.locator('.mandatory-badge').count(), 0, 'Mandatory label is in the details modal');
    assert.equal(await panel.getByRole('columnheader', { name: 'This term', exact: true }).count(), 0);
    assert.equal(await panel.getByRole('columnheader').count(), 4);
    const attempt = panel.locator('.mandatory-attempt');
    const grade = attempt.locator('.mandatory-attempt-grade');
    assert.equal(await grade.textContent(), 'F');
    assert(await grade.evaluate(el => getComputedStyle(el).borderRadius === '6px'));
    const dateBox = await attempt.locator('span').last().boundingBox();
    const gradeBox = await grade.boundingBox();
    assert(dateBox.x - gradeBox.x - gradeBox.width >= 11, 'Grade precedes the date with a clear gap');
    assert(Math.abs(dateBox.y + dateBox.height / 2 - gradeBox.y - gradeBox.height / 2) < 2, 'Grade circle is on the same line as the date');
    assert.equal(await panel.getByText(mandatoryCandidates[0].name, { exact: true }).count(), 0, 'Full name is in the modal rather than a second row');
    assert((await panel.locator('tbody tr').first().boundingBox()).height < 65, 'Mandatory course rows stay compact');
    assert.equal(await page.getByRole('link', { name: 'Manage schedule', exact: true }).count(), 0, 'Manage button is removed');
    assert.equal(await panel.getByRole('columnheader', { name: 'Reason', exact: true }).count(), 1);
    for (const width of [1440, 390, 375]) {
      await page.setViewportSize({ width, height: 1000 });
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      assert(await page.locator('#coordinator-student-history-heading').evaluate(el => {
        const text = document.createRange(); text.selectNodeContents(el);
        return text.getClientRects().length === 1;
      }), `Mandatory section title stays on one line at ${width}px`);
      const tableScroll = panel.getByRole('region', { name: 'Mandatory courses table' });
      const counts = panel.locator('.mandatory-candidate-counts');
      assert((await counts.boundingBox()).height <= 47, 'Larger labels preserve the summary box height');
      assert(await counts.locator(':scope > span > span').first().evaluate(el => Number(getComputedStyle(el).fontWeight) >= 700 && parseFloat(getComputedStyle(el).fontSize) >= 12));
      assert(await page.locator('.coordinator-student-advisor-form').evaluate(el => {
        const input = el.querySelector('input').getBoundingClientRect();
        const button = el.querySelector('button').getBoundingClientRect();
        const form = el.getBoundingClientRect();
        return Math.abs(input.bottom - button.bottom) < 2 && button.x > input.right && Math.abs(button.right - form.right) < 2 && Math.abs(input.x - form.x) < 2;
      }), 'Advisor email input fills the remaining row beside the button');
      assert(await counts.evaluate(el => {
        const [left, right] = el.children;
        return getComputedStyle(left).backgroundColor === getComputedStyle(right).backgroundColor && right.getBoundingClientRect().x - left.getBoundingClientRect().right >= 9;
      }), 'Both counts are highlighted with a clear gap');
      assert(await counts.evaluate(el => getComputedStyle(el).borderTopStyle === 'solid' && getComputedStyle(el).gridTemplateColumns.split(' ').length === 2));
      assert(await tableScroll.evaluate(el => parseFloat(getComputedStyle(el).borderRadius) >= 12 && getComputedStyle(el).overflowX === 'auto'));
      await screenshot({ path: `../../artifacts/coordinator-student-details/mandatory-candidates-${width}.png`, fullPage: true });
      const row = panel.getByRole('row', { name: 'View details for MATH 401', exact: true });
      await row.click();
      const modal = page.getByRole('dialog', { name: 'MATH 401', exact: true });
      await modal.getByText(mandatoryCandidates[0].name, { exact: true }).waitFor();
      await modal.getByText('Mandatory this term', { exact: true }).waitFor();
      await modal.getByText('Offered · mandatory this term', { exact: true }).waitFor();
      await modal.getByText('Removal requested, awaiting Coordinator decision', { exact: true }).waitFor();
      assert.equal(await modal.locator('dt').count(), 7);
      const modalBounds = await modal.boundingBox();
      assert(modalBounds.x >= 0 && modalBounds.x + modalBounds.width <= width);
      await screenshot({ path: `../../artifacts/coordinator-student-details/mandatory-course-modal-${width}.png`, fullPage: true });
      await page.keyboard.press('Escape');
      await modal.waitFor({ state: 'hidden' });
      assert(await row.evaluate(el => el === document.activeElement), 'Focus returns to the clicked row');
      await row.press('Enter');
      await modal.getByRole('button', { name: 'Close mandatory course details' }).click();
      await modal.waitFor({ state: 'hidden' });
      await row.press('Space');
      await modal.waitFor();
      await page.mouse.click(0, 0);
      await modal.waitFor({ state: 'hidden' });
    }
    for (const height of [1000, 900, 800]) {
      await page.setViewportSize({ width: 1440, height });
      const infoBody = page.locator('.coordinator-student-info-panel > .coordinator-student-grid-body');
      assert(await infoBody.evaluate(el => el.scrollHeight <= el.clientHeight + 1), `Student information fits without an internal scrollbar at ${height}px`);
      assert(await infoBody.evaluate(el => {
        const assignment = el.querySelector('.coordinator-student-advisor-assignment').getBoundingClientRect();
        return el.getBoundingClientRect().bottom - assignment.bottom < 22;
      }), 'Student fields use available space above the advisor form');
      await screenshot({ path: `../../artifacts/coordinator-student-details/student-info-spacing-${height}.png`, fullPage: true });
    }
    for (const width of [1440, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      const tableFit = await panel.getByRole('region', { name: 'Mandatory courses table' }).evaluate(el => ({ scroll: el.scrollWidth, client: el.clientWidth, cells: [...el.querySelectorAll('tbody tr:first-child td')].map(cell => ({ width: cell.getBoundingClientRect().width, min: getComputedStyle(cell).minWidth })) }));
      assert(tableFit.scroll <= tableFit.client + 1, `Mandatory table fits without horizontal scrolling at ${width}px: ${JSON.stringify(tableFit)}`);
    }
    for (let index = 2; index < 25; index++) mandatoryCandidates.push({ ...mandatoryCandidates[0], courseId: `mandatory${index}`, code: `MATH ${400 + index}` });
    await page.reload();
    await picker.click();
    await page.getByRole('option', { name: 'Mandatory course candidates', exact: true }).click();
    await panel.getByRole('cell', { name: /MATH 424/ }).waitFor();
    assert(await panel.getByRole('region', { name: 'Mandatory courses table' }).evaluate(el => el.scrollHeight > el.clientHeight), 'Many records scroll inside the rounded table');
    assert.deepEqual(errors, []);
    console.log('PASS mandatory candidates: single heading, counts, schedule link, approved removals, rounded scrolling table, desktop and mobile layout');
  } else {
  await page.goto(`${origin}/coordinator/pending-work?groupBy=none`);
  await page.getByRole("link", { name: student.fullName, exact: true }).click();
  await page.getByRole("region", { name: "Student profile" }).waitFor();
  assert.equal(await page.getByRole("heading", { name: "Courses to add", exact: true }).count(), 0);
  assert.equal(await page.getByRole("heading", { name: "Draft schedule", exact: true }).count(), 0);
  assert.equal(await page.getByRole("region", { name: /Scheduling preferences/ }).count(), 0);
  const back = page.getByRole("link", { name: "Back", exact: true });
  assert.equal(await back.getAttribute("href"), "/coordinator/pending-work?groupBy=none");
  if (!withoutNavbar) await mkdir("../../artifacts/coordinator-student-details", { recursive: true });
  await screenshot({ path: "../../artifacts/coordinator-student-details/desktop.png", fullPage: true });
  assert.equal(await page.getByRole("link", { name: "Manage schedule", exact: true }).count(), 0);
  const otherPages = page.getByRole("region", { name: "Other student pages", exact: true });
  await otherPages.getByRole("heading", { name: "Other student pages", level: 2, exact: true }).waitFor();
  const pageLinks = otherPages.getByRole("link");
  assert.equal(await pageLinks.count(), 4);
  for (const [label, path] of [
    ["Academic history", `/advising/students/${studentId}/academic-history`],
    ["Extra hours history", `/advising/students/${studentId}/extra-hours-requests/history`],
    ["Edit schedule draft", `/coordinator/students/${studentId}/draft-schedule`],
    ["View current schedule", `/coordinator/students/${studentId}/schedule`],
  ]) {
    const link = otherPages.getByRole("link", { name: label, exact: true });
    assert.equal(await link.getAttribute("href"), path);
    assert.equal(await link.locator('svg[aria-hidden="true"]').count(), 2);
  }
  const firstPageLink = pageLinks.first();
  await page.mouse.move(0, 0);
  const linkBackground = await firstPageLink.evaluate(el => getComputedStyle(el).backgroundColor);
  await firstPageLink.hover();
  await page.waitForTimeout(200);
  assert.notEqual(await firstPageLink.evaluate(el => getComputedStyle(el).backgroundColor), linkBackground);
  assert.notEqual(await firstPageLink.locator('.student-home-action-arrow').evaluate(el => getComputedStyle(el).transform), "none");
  await firstPageLink.focus();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Shift+Tab");
  assert.notEqual(await firstPageLink.evaluate(el => getComputedStyle(el).outlineStyle), "none");
  console.log("PASS Other student pages uses four student-specific routes, icons, animated arrows, hover and visible keyboard focus");
  assert.equal(await page.locator(".coordinator-student-header-action-container").count(), 0);
  assert.equal(await page.getByRole("combobox", { name: "Student detail view", exact: true }).locator("xpath=ancestor::div[contains(@class,'coordinator-student-header-actions')]").count(), 1);
  await otherPages.getByRole("link", { name: "Edit schedule draft", exact: true }).click();
  await page.waitForURL(`**/coordinator/students/${studentId}/draft-schedule`);
  await page.getByRole("heading", { name: "Schedule workspace", exact: true }).waitFor();
  await page.getByRole("region", { name: "Draft schedule", exact: true }).waitFor();
  assert.equal(await page.getByRole("heading", { name: "Draft schedule", exact: true }).count(), 0);
  assert.equal(await page.getByText(/Add the mandatory courses first:/).count(), 0);
  await page.getByRole("heading", { name: "Courses to add", exact: true }).waitFor();
  assert.equal(await page.getByRole("region", { name: /Scheduling preferences/ }).count(), 0);
  const preferencesButton = page.getByRole("button", { name: "Scheduling preferences", exact: true });
  await preferencesButton.click();
  const preferencesDialog = page.getByRole("dialog", { name: /Scheduling preferences/ });
  await preferencesDialog.waitFor();
  assert.equal(await preferencesDialog.getByText(/Preferences are satisfied only when feasible/).count(), 0);
  await screenshot({ path: "../../artifacts/coordinator-student-details/preferences-modal.png", fullPage: true });
  await page.keyboard.press("Escape");
  await preferencesDialog.waitFor({ state: "hidden" });
  assert.ok(await preferencesButton.evaluate((el) => el === document.activeElement));
  await page.getByText("Introduction to Databases", { exact: true }).waitFor();
  assert.equal(await page.getByRole("region", { name: "Student profile", exact: true }).count(), 0);
  assert.equal(await back.getAttribute("href"), `/advising/students/${studentId}`);
  await page.reload();
  await page.getByRole("heading", { name: "Courses to add", exact: true }).waitFor();
  console.log("PASS Manage schedule shows scheduling preferences in a modal with Escape and focus return");
  await page.getByRole("button", { name: "Create draft schedule", exact: true }).click();
  await page.getByRole("link", { name: "Open schedule", exact: true }).waitFor();
  assert.equal(createCalls, 1);
  console.log("PASS existing create-draft action updates the workspace");
  await screenshot({ path: "../../artifacts/coordinator-student-details/schedule-workspace-desktop.png", fullPage: true });
  const firstCourseCard = page.locator(".advising-course-card").first();
  const addToDraft = firstCourseCard.getByRole("button", { name: "Add Introduction to Databases to draft", exact: true });
  assert.ok(await addToDraft.isDisabled());
  assert.equal(await addToDraft.evaluate((button) => getComputedStyle(button).cursor), "not-allowed");
  await firstCourseCard.hover();
  assert.equal(await firstCourseCard.getByRole("tooltip").count(), 0);
  assert.equal(await firstCourseCard.getAttribute("title"), null);
  assert.equal(await firstCourseCard.getByRole("button", { name: "Choose course groups for Introduction to Databases", exact: true }).evaluate((el) => getComputedStyle(el).backgroundColor), "rgb(255, 255, 255)");
  await firstCourseCard.getByRole("button", { name: "Choose course groups for Introduction to Databases", exact: true }).hover();
  await page.waitForFunction(() => {
    const button = document.querySelector(".advising-course-card-actions .secondary-button:hover");
    return button && getComputedStyle(button).transform === "matrix(1, 0, 0, 1, 0, -2)";
  });
  await screenshot({ path: "../../artifacts/coordinator-student-details/course-actions-hover.png", fullPage: true, animations: "disabled" });
  let releaseSlots;
  slotsGate = new Promise(resolve => { releaseSlots = resolve; });
  await page.getByRole("button", { name: "Choose course groups for Introduction to Databases", exact: true }).click();
  const groupsDialog = page.getByRole("dialog", { name: "Introduction to Databases", exact: true });
  const slotHeaders = groupsDialog.locator(".eligible-courses-table th");
  await groupsDialog.locator(".eligible-courses-table .skeleton-block").first().waitFor();
  const loadingHeaders = await slotHeaders.allTextContents();
  assert.equal(loadingHeaders.length, 7);
  releaseSlots();
  await groupsDialog.getByRole("combobox", { name: "Lecture group", exact: true }).waitFor();
  await groupsDialog.locator(".eligible-courses-table .skeleton-block").first().waitFor({ state: "detached" });
  assert.deepEqual(await slotHeaders.allTextContents(), loadingHeaders);
  assert.ok(await groupsDialog.locator("thead th").evaluateAll((cells) => cells.every((cell) => cell.getBoundingClientRect().width >= 60 && cell.getBoundingClientRect().height < 70)));
  for (const label of ["Lecture group", "Tutorial group", "Lab group"]) await groupsDialog.getByRole("combobox", { name: label, exact: true }).selectOption("1");
  await screenshot({ path: "../../artifacts/coordinator-student-details/choose-groups-desktop.png", fullPage: true });
  await groupsDialog.getByRole("button", { name: "Done", exact: true }).click();
  await groupsDialog.waitFor({ state: "hidden" });
  assert.ok(await addToDraft.isEnabled());
  await addToDraft.hover();
  await page.waitForFunction(() => {
    const button = document.querySelector(".advising-course-card .primary-button:hover");
    if (!button) return false;
    const style = getComputedStyle(button);
    const probe = document.createElement("span");
    probe.style.color = style.getPropertyValue("--ui-accent");
    button.append(probe);
    const accent = getComputedStyle(probe).color;
    probe.remove();
    return style.backgroundColor === accent && style.color === "rgb(255, 255, 255)";
  });
  await page.setViewportSize({ width: 390, height: 900 });
  await page.getByRole("button", { name: "Choose course groups for Introduction to Databases", exact: true }).click();
  await groupsDialog.waitFor();
  assert.equal(await groupsDialog.getByRole("combobox", { name: "Lecture group", exact: true }).inputValue(), "1");
  const groupsBox = await groupsDialog.boundingBox();
  assert.ok(groupsBox.x >= 0 && groupsBox.x + groupsBox.width <= 390 && groupsBox.height <= 900);
  assert.ok(await groupsDialog.locator(".advising-course-slots-table-scroll").evaluate((el) => el.scrollWidth > el.clientWidth));
  await screenshot({ path: "../../artifacts/coordinator-student-details/choose-groups-mobile.png", fullPage: true });
  await page.keyboard.press("Escape");
  await groupsDialog.waitFor({ state: "hidden" });
  await page.setViewportSize({ width: 1440, height: 1000 });
  console.log("PASS Choose Groups keeps readable table columns, saved selections and mobile horizontal scrolling");
  selectedDraftCourses = courses.slice(0, 2);
  await page.reload();
  const draftCards = page.locator(".advising-draft-course");
  await draftCards.first().getByText("CSEN 501", { exact: true }).waitFor();
  assert.equal(await draftCards.first().locator(".advising-draft-course-name").innerText(), "Introduction to Databases");
  const draftCardBoxes = await draftCards.evaluateAll((cards) => cards.map((card) => { const box = card.getBoundingClientRect(); return { x: box.x, y: box.y, width: box.width }; }));
  assert.ok(draftCardBoxes[0].width < 250 && draftCardBoxes[0].x < draftCardBoxes[1].x && Math.abs(draftCardBoxes[0].y - draftCardBoxes[1].y) < 1);
  const changeGroupsButton = draftCards.first().getByRole("button", { name: "Change timetable groups for Introduction to Databases", exact: true });
  const deleteDraftButton = draftCards.first().getByRole("button", { name: "Remove Introduction to Databases from draft", exact: true });
  const changeGroupsBox = await changeGroupsButton.boundingBox();
  const deleteDraftBox = await deleteDraftButton.boundingBox();
  assert.ok(deleteDraftBox.x < changeGroupsBox.x && changeGroupsBox.height <= 30);
  await deleteDraftButton.hover();
  await page.waitForFunction(() => {
    const button = document.querySelector(".advising-draft-course .advising-draft-remove:hover");
    return button && getComputedStyle(button).color === "rgb(201, 54, 69)" && getComputedStyle(button).borderTopColor === "rgb(201, 54, 69)";
  });
  await screenshot({ path: "../../artifacts/coordinator-student-details/draft-delete-hover.png", fullPage: true });
  await page.mouse.move(0, 0);
  await screenshot({ path: "../../artifacts/coordinator-student-details/draft-cards-desktop.png", fullPage: true });
  await changeGroupsButton.click();
  await groupsDialog.waitFor();
  await page.keyboard.press("Escape");
  await groupsDialog.waitFor({ state: "hidden" });
  await page.setViewportSize({ width: 390, height: 900 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await screenshot({ path: "../../artifacts/coordinator-student-details/draft-cards-mobile.png", fullPage: true });
  await page.setViewportSize({ width: 1440, height: 1000 });
  selectedDraftCourses = [];
  console.log("PASS compact draft cards show course codes and subtitles with smaller right-aligned actions");
  await back.click();
  await page.getByRole("region", { name: "Student profile", exact: true }).waitFor();
  assert.equal(await back.getAttribute("href"), "/coordinator/pending-work?groupBy=none");
  console.log("PASS Back returns through Student Details to the original Pending Work selection");
  const information = page.locator(".coordinator-student-four-grid");
  await information.getByText("Active", { exact: true }).waitFor();
  await information.getByText("Advising", { exact: true }).waitFor();
  await information.getByText("Transfer from another major or university", { exact: true }).waitFor();
  await information.getByText("28 credit hours", { exact: true }).waitFor();
  await information.getByText("Standard for semester 5. Extra hours may be requested.", { exact: true }).waitFor();
  const historyPanel = page.getByRole("region", { name: "Schedule history", exact: true });
  const historyTable = historyPanel.locator(".student-schedule-history table");
  const reopenedRow = historyTable.getByRole("row", { name: "View Reopened schedule version 2 details", exact: true });
  await reopenedRow.waitFor();
  assert.equal(await historyTable.getByRole("columnheader", { name: "Reopening reason", exact: true }).count(), 0);
  assert.equal(await historyTable.getByText("administrator@guc.edu.eg", { exact: true }).count(), 0);
  assert.ok(!/\d+:\d+:\d+/.test(await historyTable.innerText()));
  const rowCell = reopenedRow.getByRole("cell").first();
  await page.mouse.move(0, 0);
  const normalRowColor = await rowCell.evaluate((el) => getComputedStyle(el).backgroundColor);
  await rowCell.hover();
  assert.notEqual(await rowCell.evaluate((el) => getComputedStyle(el).backgroundColor), normalRowColor);
  await rowCell.click();
  const historyDialog = page.getByRole("dialog", { name: "Schedule history details", exact: true });
  await historyDialog.waitFor();
  await historyDialog.getByText("administrator@guc.edu.eg", { exact: true }).waitFor();
  await historyDialog.getByText("Administrator", { exact: true }).waitFor();
  await historyDialog.getByText("Urgent timetable adjustment due to room reallocation.", { exact: true }).waitFor();
  assert.ok(/\d+:\d+:\d+/.test(await historyDialog.innerText()));
  await screenshot({ path: "../../artifacts/coordinator-student-details/history-modal.png", fullPage: true });
  await page.keyboard.press("Escape");
  await historyDialog.waitFor({ state: "hidden" });
  assert.equal(await reopenedRow.evaluate((el) => document.activeElement === el), true);
  await reopenedRow.press("Enter");
  await historyDialog.waitFor();
  await historyDialog.getByRole("button", { name: "Close schedule history details", exact: true }).click();
  await historyDialog.waitFor({ state: "hidden" });
  assert.equal(await historyPanel.getByRole("button", { name: "Export CSV", exact: true }).locator("xpath=ancestor::header").count(), 1);
  const viewPicker = page.getByRole("combobox", { name: "Student detail view", exact: true });
  assert.equal(await viewPicker.locator("xpath=ancestor::header").count(), 1);
  const chooseView = async (label) => {
    await viewPicker.click();
    await page.getByRole("option", { name: label, exact: true }).click();
  };
  console.log("PASS compact history rows highlight and open full details by mouse/keyboard, with Escape and focus return");
  assert.equal(await information.locator(":scope > section").count(), 3);
  const boxes = await information.locator(":scope > section").evaluateAll((els) => els.map((el) => ({x: el.getBoundingClientRect().x, y: el.getBoundingClientRect().y})));
  assert.ok(boxes[0].x < boxes[1].x && Math.abs(boxes[0].y - boxes[1].y) < 2);
  assert.ok(Math.abs(boxes[2].x - boxes[1].x) < 2 && boxes[2].y > boxes[1].y, "Other student pages occupies the lower-right cell");
  const studentInfo = information.getByRole("region", { name: `${student.fullName} ${student.studentId}`, exact: true });
  const advisingSummary = studentInfo.getByRole("region", { name: "Student profile", exact: true });
  assert.equal(await studentInfo.getByRole("heading", { name: "Advising summary", exact: true }).count(), 0);
  assert.equal(await studentInfo.locator(".coordinator-student-advising-summary").count(), 0);
  await studentInfo.getByRole("heading", { name: "Advisor assignment", level: 3, exact: true }).waitFor();
  await advisingSummary.locator('.status-badge').getByText("Draft", { exact: true }).waitFor();
  await advisingSummary.getByText("Blocking step", { exact: true }).waitFor();
  await advisingSummary.getByText("Waiting on Advisor", { exact: true }).waitFor();
  await advisingSummary.getByText("Advisor to complete the draft and send it for student review", { exact: true }).waitFor();
  await advisingSummary.getByText("Bachelor project", { exact: true }).waitFor();
  await advisingSummary.getByText("Not eligible", { exact: true }).waitFor();
  assert.ok(await advisingSummary.evaluate(el => Boolean(el.previousElementSibling?.matches(".advising-student-profile"))));
  await chooseView("Bachelor project");
  await page.getByRole("region", { name: "Bachelor project", exact: true }).getByText("Not eligible", { exact: true }).waitFor();
  assert.equal(await page.getByRole("button", { name: "Export CSV", exact: true }).count(), 0);
  await chooseView("Mandatory course candidates");
  await page.getByText("This student has no failed or unattended courses to repeat.", { exact: true }).waitFor();
  await chooseView("Pending requests");
  await page.getByText("This student has no pending requests.", { exact: true }).waitFor();
  mandatoryCandidates.push({ courseId: "mandatory1", code: "CSEN 201", name: "Mandatory fixture course", creditHours: 4, reasons: ["FAILED"], requiredThisTerm: true, offeredThisTerm: true, lastAttempt: { term, grade: "F" } });
  approvedRemovals.push({ courseId: 'removed1', code: 'ELCT 401', name: 'Electric Circuits II', reasons: ['FAILED'], removalDecidedAt: '2026-11-26T10:00:00Z' });
  student.pendingRequests.push({ requestId: "removal1", type: "MANDATORY_REMOVAL", course: { code: "CSEN 201", name: "Mandatory fixture course" }, detail: "Removal requested for fixture course", submittedAt: "2026-11-26T10:00:00Z" });
  await page.reload();
  await chooseView("Mandatory course candidates");
  await page.getByRole("cell", { name: 'CSEN 201', exact: true }).waitFor();
  assert.equal(await page.locator('.mandatory-candidates-panel').getByRole('heading').count(), 0, 'Only the container heading is visible');
  await page.getByText('Electric Circuits II', { exact: true }).waitFor();
  await screenshot({ path: '../../artifacts/coordinator-student-details/mandatory-candidates-1440.png', fullPage: true });
  await chooseView("Pending requests");
  await page.getByRole('row', { name: 'View Mandatory-course removal for CSEN 201', exact: true }).click();
  const responseNote = page.locator('#removal-removal1-note');
  await screenshot({ path: "../../artifacts/coordinator-student-details/pending-requests.png", fullPage: true });
  await responseNote.fill("Keep this unsaved decision note");
  await page.keyboard.press('Escape');
  await chooseView("Bachelor project");
  await chooseView("Pending requests");
  await page.getByRole('row', { name: 'View Mandatory-course removal for CSEN 201', exact: true }).click();
  assert.equal(await responseNote.inputValue(), "Keep this unsaved decision note");
  await page.keyboard.press('Escape');
  await viewPicker.focus();
  await viewPicker.press("Home"); await viewPicker.press("Enter");
  await historyTable.waitFor();
  assert.equal(await viewPicker.getAttribute("aria-expanded"), "false");
  for (const width of [390, 375]) {
    await page.setViewportSize({ width, height: 900 });
    await chooseView("Mandatory course candidates");
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `mandatory records overflow at ${width}`);
    await screenshot({ path: `../../artifacts/coordinator-student-details/mandatory-candidates-${width}.png`, fullPage: true });
    await chooseView("Pending requests");
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `pending records overflow at ${width}`);
    await viewPicker.click();
    const menuBounds = await page.getByRole("listbox", { name: "Student detail views", exact: true }).boundingBox();
    assert.ok(menuBounds.x >= 0 && menuBounds.x + menuBounds.width <= width, `view menu overflows at ${width}`);
    await screenshot({ path: `../../artifacts/coordinator-student-details/view-selector-${width}.png`, fullPage: true });
    await viewPicker.press("Escape");
    assert.equal(await responseNote.inputValue(), "Keep this unsaved decision note");
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  mandatoryCandidates.length = 0;
  approvedRemovals.length = 0;
  student.pendingRequests.length = 0;
  await page.reload();
  console.log("PASS four styled detail views, header selector, empty/populated tables, preserved decision notes and keyboard selection");
  const profile = page.getByRole("region", { name: "Student profile" });
  const assignmentInput = information.getByRole("textbox", { name: "Advisor GUC email", exact: true });
  assert.equal(await assignmentInput.locator("xpath=ancestor::section[contains(@class,'coordinator-student-grid-panel')]").getAttribute("aria-labelledby"), "coordinator-student-info-heading");
  const reassign = information.getByRole("button", { name: "Reassign advisor", exact: true });
  assert.equal(await reassign.getAttribute("aria-disabled"), "true");
  assert.equal(await reassign.evaluate((el) => getComputedStyle(el).cursor), "not-allowed");
  await reassign.scrollIntoViewIfNeeded();
  const emptyButton = await reassign.boundingBox();
  await page.mouse.click(emptyButton.x + emptyButton.width / 2, emptyButton.y + emptyButton.height / 2);
  await page.waitForFunction(() => document.querySelector("#coordinator-student-advisor-email").getAttribute("aria-invalid") === "true");
  assert.equal(await assignmentInput.evaluate((el) => getComputedStyle(el).borderTopColor), "rgb(201, 54, 69)");
  assert.ok(await assignmentInput.evaluate((el) => el.getAnimations().length > 0));
  assert.equal(assignmentCalls, 0);
  await assignmentInput.evaluate((el) => Promise.all(el.getAnimations().map((animation) => animation.finished)));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await assignmentInput.press("Enter");
  assert.equal(await assignmentInput.evaluate((el) => el.getAnimations().length), 0);
  assert.equal(assignmentCalls, 0);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  console.log("PASS empty reassignment uses a forbidden cursor, focuses/shakes the red field, blocks requests and respects reduced motion");
  await assignmentInput.fill("missing@guc.edu.eg");
  assert.equal(await assignmentInput.getAttribute("aria-invalid"), null);
  await information.getByRole("button", { name: "Reassign advisor", exact: true }).click();
  await information.getByRole("alert").getByText("Advisor not found.", { exact: true }).waitFor();
  assert.equal(await assignmentInput.inputValue(), "missing@guc.edu.eg");
  await profile.getByText("Dr. Sara Mahmoud", { exact: true }).waitFor();
  await assignmentInput.fill("new.advisor@guc.edu.eg");
  await information.getByRole("button", { name: "Reassign advisor", exact: true }).click();
  await profile.getByText("Dr. New Advisor", { exact: true }).waitFor();
  await information.getByRole("status").getByText(/Dr. New Advisor is assigned/).waitFor();
  assert.equal(assignmentCalls, 2);
  console.log("PASS advising fields share the Student info grid without a summary heading or divider, the right column switches content, and reassignment updates the profile");
  assert.equal(await information.getByRole("button", { name: "Clear filters", exact: true }).count(), 0);
  const searchBeforeFilters = await information.getByRole("button", { name: "Search history", exact: true }).boundingBox();
  await information.getByLabel("Filter schedule history", { exact: true }).click();
  await screenshot({ path: "../../artifacts/coordinator-student-details/history-filters.png", fullPage: true, animations: "disabled" });
  await information.getByRole("button", { name: "Open From date calendar", exact: true }).click();
  const filterCalendar = information.getByRole("dialog", { name: "From date calendar", exact: true });
  await filterCalendar.waitFor();
  await screenshot({ path: "../../artifacts/coordinator-student-details/history-calendar.png", fullPage: true });
  await filterCalendar.getByRole("button", { name: "Today", exact: true }).click();
  assert.ok(await information.getByLabel("From date", { exact: true }).inputValue());
  await information.getByRole("button", { name: "Open From date calendar", exact: true }).click();
  await filterCalendar.getByRole("button", { name: "Clear", exact: true }).click();
  assert.equal(await information.getByLabel("From date", { exact: true }).inputValue(), "");
  await information.getByRole("combobox", { name: "Action type", exact: true }).click();
  await screenshot({ path: "../../artifacts/coordinator-student-details/history-dropdown.png", fullPage: true });
  await page.keyboard.press("Escape");
  const filterIcon = information.getByRole("button", { name: "Filter schedule history", exact: true });
  const searchIcon = information.getByRole("button", { name: "Search history", exact: true });
  const filterPosition = await filterIcon.boundingBox();
  const searchPosition = await searchIcon.boundingBox();
  assert.ok(searchPosition.x < filterPosition.x);
  assert.ok(searchPosition.x < searchBeforeFilters.x - 35);
  const resetPosition = await information.getByRole("button", { name: "Clear filters", exact: true }).boundingBox();
  assert.ok(resetPosition.x < filterPosition.x && Math.abs(resetPosition.width - filterPosition.width) < 1);
  await searchIcon.click();
  await information.getByRole("searchbox", { name: "Search history", exact: true }).fill("administrator");
  await information.getByText("System Coordinator", { exact: true }).waitFor({ state: "hidden" });
  await information.getByRole("searchbox", { name: "Search history", exact: true }).fill("");
  await information.getByText("System Coordinator", { exact: true }).waitFor();
  await information.getByRole("button", { name: "Close search history", exact: true }).click();
  await information.getByRole("combobox", { name: "Action type", exact: true }).selectOption("REOPENED");
  assert.equal(await information.getByRole("button", { name: "Apply filters", exact: true }).count(), 0);
  await information.getByText("System Coordinator", { exact: true }).waitFor({ state: "hidden" });
  await information.getByText("System Administrator", { exact: true }).waitFor();
  const downloadPromise = page.waitForEvent("download");
  await information.getByRole("button", { name: "Export CSV", exact: true }).click();
  const download = await downloadPromise;
  const csv = await readFile(await download.path(), "utf8");
  assert.ok(csv.includes("REOPENED") && csv.includes("room reallocation") && !csv.includes("PROCESSED"));
  await information.getByRole("button", { name: "Clear filters", exact: true }).click();
  await information.getByText("System Coordinator", { exact: true }).waitFor();
  await information.getByLabel("Filter schedule history", { exact: true }).click();
  console.log("PASS existing history filter, clear and CSV export use the selected student's records");
  await page.setViewportSize({ width: 1440, height: 1000 });
  await information.scrollIntoViewIfNeeded();
  await screenshot({ path: "../../artifacts/coordinator-student-details/information-desktop.png", fullPage: true });
  await page.getByRole("navigation", { name: "Student pages", exact: true }).waitFor({ state: withoutNavbar ? "hidden" : "visible" });
  for (const width of [1024, 768, 390, 375]) {
    await page.setViewportSize({ width, height: 900 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `page overflow at ${width}`);
    const profile = page.getByRole("region", { name: "Student profile" });
    assert.ok(await profile.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), `profile overflow at ${width}`);
    await screenshot({ path: `../../artifacts/coordinator-student-details/${width}.png`, fullPage: true });
    await information.scrollIntoViewIfNeeded();
    assert.ok(await information.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), `information overflow at ${width}`);
    assert.equal(await otherPages.getByRole("link").count(), 4);
    assert.ok(await otherPages.evaluate(el => el.scrollWidth <= el.clientWidth + 1), `Other student pages overflows at ${width}`);
    if (width === 390) await screenshot({ path: "../../artifacts/coordinator-student-details/information-mobile.png", fullPage: true });
    if (width === 390) {
      await reopenedRow.press("Space");
      await historyDialog.waitFor();
      const modalBox = await historyDialog.boundingBox();
      assert.ok(modalBox.x >= 0 && modalBox.x + modalBox.width <= width && modalBox.height <= 900);
      await screenshot({ path: "../../artifacts/coordinator-student-details/history-modal-mobile.png", fullPage: true });
      await page.keyboard.press("Escape");
      await historyDialog.waitFor({ state: "hidden" });
    }
    const buttonBox = await manageDraft.boundingBox();
    assert.ok(buttonBox.x >= width / 2 && buttonBox.x + buttonBox.width <= width, `top-right action overflow at ${width}`);
    await manageDraft.click();
    await page.getByRole("heading", { name: "Courses to add", exact: true }).waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `workspace overflow at ${width}`);
    if (width === 390) {
      await preferencesButton.click();
      await preferencesDialog.waitFor();
      const preferencesBox = await preferencesDialog.boundingBox();
      assert.ok(preferencesBox.x >= 0 && preferencesBox.x + preferencesBox.width <= width && preferencesBox.height <= 900);
      await screenshot({ path: "../../artifacts/coordinator-student-details/preferences-modal-mobile.png", fullPage: true });
      await preferencesDialog.getByRole("button", { name: "Close scheduling preferences", exact: true }).click();
      await preferencesDialog.waitFor({ state: "hidden" });
    }
    if (width === 390) await screenshot({ path: "../../artifacts/coordinator-student-details/schedule-workspace-mobile.png", fullPage: true });
    await back.click();
    await page.getByRole("region", { name: "Student profile", exact: true }).waitFor();
  }
  console.log("PASS tablet/mobile layout and profile containment at 1024, 768, 390 and 375px");
  bachelorProject.eligible = true;
  bachelorProject.selected = { takenThisTerm: false, season: "SPRING", addedAt: "2026-11-20T10:00:00Z" };
  bachelorProject.canRemove = true;
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.reload();
  await chooseView("Bachelor project");
  await advisingSummary.getByText("Eligible", { exact: true }).waitFor();
  const bachelorPanel = page.getByRole("region", { name: "Bachelor project", exact: true });
  const planned = bachelorPanel.getByText("Spring · 2026/2027", { exact: true });
  await planned.waitFor();
  const titleBox = await bachelorPanel.getByRole("heading", { name: "Bachelor project", exact: true }).boundingBox();
  const badgeBox = await bachelorPanel.locator('.coordinator-student-heading-status').getByText('Eligible', { exact: true }).boundingBox();
  assert.ok(badgeBox.x >= titleBox.x + titleBox.width - 1 && badgeBox.y < titleBox.y + titleBox.height, "Bachelor status sits beside the title");
  assert.equal(await bachelorPanel.locator('.coordinator-student-bachelor-term').count(), 0);
  assert.equal(await planned.locator('xpath=ancestor::header').count(), 0);
  const unplanBox = await bachelorPanel.getByRole("button", { name: "Unplan bachelor project", exact: true }).boundingBox();
  const bachelorBodyBox = await bachelorPanel.locator(".coordinator-student-grid-body").boundingBox();
  assert.ok(Math.abs(bachelorBodyBox.x + bachelorBodyBox.width - unplanBox.x - unplanBox.width - 18) < 2);
  assert.ok(Math.abs(bachelorBodyBox.y + bachelorBodyBox.height - unplanBox.y - unplanBox.height - 18) < 2);
  const fieldPositions = await page.locator(".advising-student-profile .detail-label").evaluateAll((els) => Object.fromEntries(els.map((el) => [el.textContent, { x: el.getBoundingClientRect().x, y: el.getBoundingClientRect().y }])));
  assert.equal(fieldPositions["Schedule status"].x, fieldPositions["Email"].x);
  assert.equal(fieldPositions["Advising reasons"].x, fieldPositions["Current semester"].x);
  assert.ok(Math.abs(fieldPositions["Student type"].y - fieldPositions["Advising reasons"].y) < 2);
  assert.equal(fieldPositions["Credit-hour allowance"].x, fieldPositions["Email"].x);
  const summaryBody = page.locator(".coordinator-student-info-panel .coordinator-student-grid-body");
  for (const height of [900, 768, 720]) {
    await page.setViewportSize({ width: 1366, height });
    await reassign.scrollIntoViewIfNeeded();
    const bodyBounds = await summaryBody.boundingBox();
    const buttonBounds = await reassign.boundingBox();
    assert.ok(buttonBounds.y >= bodyBounds.y && buttonBounds.y + buttonBounds.height <= bodyBounds.y + bodyBounds.height + 1, `advisor action is reachable inside Student info at height ${height}`);
    assert.ok(await summaryBody.evaluate((el) => el.getBoundingClientRect().bottom <= el.parentElement.getBoundingClientRect().bottom + 1), `Student info extends beyond its panel at height ${height}`);
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await screenshot({ path: "../../artifacts/coordinator-student-details/planned-spring.png", fullPage: true });
  await page.setViewportSize({ width: 375, height: 900 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  console.log("PASS selected Bachelor view keeps its status and actions, and merged Student info remains usable on short screens");
  failAccount = true;
  await page.reload();
  await information.getByText("Student account information is unavailable.", { exact: true }).waitFor();
  await information.getByText("28 credit hours", { exact: true }).waitFor();
  failAccount = false;
  await information.getByRole("button", { name: "Retry student information", exact: true }).click();
  await information.getByText("Active", { exact: true }).waitFor();
  console.log("PASS account-information retry recovers without hiding the advising summary");
  const originalWorkflow = { ...student.workflow };
  Object.assign(creditHourAllowance, { allowedHours: 23, standardHours: 30, probation: true });
  student.academicStanding = "PROBATION";
  student.workflow = { ...student.workflow, waitingOn: "COORDINATOR", blockingStep: "Coordinator to review the request" };
  await page.reload();
  await advisingSummary.getByText("23 credit hours", { exact: true }).waitFor();
  await advisingSummary.getByText("Waiting on Coordinator", { exact: true }).waitFor();
  assert.equal(await advisingSummary.getByText(/Probation: 25% below/).count(), 0);
  assert.equal(await advisingSummary.getByText(/Standard for semester/).count(), 0);
  student.workflow = { ...student.workflow, blockingStep: null, waitingOn: null };
  bachelorProject.status = "DONE";
  await page.reload();
  await advisingSummary.getByText("Nothing blocking", { exact: true }).waitFor();
  await advisingSummary.getByText("Done", { exact: true }).waitFor();
  Object.assign(creditHourAllowance, { allowedHours: 28, standardHours: 28, probation: false });
  student.academicStanding = "GOOD_ACADEMIC_STANDING";
  student.workflow = originalWorkflow;
  delete bachelorProject.status;
  console.log("PASS live workflow/bachelor states, no-blocking fallback and probation allowance without the removed explanation");
  failDetails = true;
  await page.reload();
  await page.getByRole("alert").getByText("Student details are unavailable.").waitFor();
  await back.click();
  await page.waitForURL("**/coordinator/pending-work?groupBy=none");
  console.log("PASS failed read keeps Back navigation usable");
  failDetails = false;
  await page.evaluate(() => localStorage.setItem("gucUser", JSON.stringify({ id: "advisor", role: "ADVISOR", fullName: "Fixture Advisor" })));
  await page.goto(`${origin}/advising/students/${studentId}`);
  await page.getByRole("region", { name: "Student profile" }).waitFor();
  assert.equal(await page.locator(".advisor-student-board-page.coordinator-student-details-page").count(), 1);
  assert.equal(await page.locator("main.home-shell").count(), 0);
  assert.equal(await page.getByRole("region", { name: "Student information and management", exact: true }).count(), 0);
  const advisorNavigation = page.getByRole("navigation", { name: "Student pages", exact: true });
  await advisorNavigation.waitFor();
  await advisorNavigation.getByRole("link", { name: "Other student information", exact: true }).waitFor();
  await advisorNavigation.getByRole("button", { name: "Expand navigation", exact: true }).click();
  await advisorNavigation.getByRole("button", { name: "Collapse navigation", exact: true }).waitFor();
  await advisorNavigation.getByRole("button", { name: "Collapse navigation", exact: true }).click();
  assert.equal(await page.locator(".advisor-student-pages-menu").count(), 0);
  assert.equal(await page.getByText("Account status", { exact: true }).count(), 0);
  assert.equal(await page.getByRole("button", { name: "Reassign advisor", exact: true }).count(), 0);
  assert.equal(await page.getByRole("heading", { name: "Courses to add", exact: true }).count(), 0);
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 900 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `Advisor overview overflows at ${width}`);
    await screenshot({ path: `../../artifacts/coordinator-student-details/restored-advisor-${width}.png`, fullPage: true });
    await page.getByRole("link", { name: "Manage schedule", exact: true }).click();
    await page.waitForURL(`**/advising/students/${studentId}/draft-schedule`);
    await page.getByRole("heading", { name: "Courses to add", exact: true }).waitFor();
    await page.getByRole("button", { name: "Scheduling preferences", exact: true }).click();
    await page.getByRole("dialog", { name: /Scheduling preferences/ }).waitFor();
    await page.keyboard.press("Escape");
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `Advisor workspace overflows at ${width}`);
    await back.click();
    await page.getByRole("region", { name: "Student profile" }).waitFor();
  }
  console.log("PASS restored Advisor panel style, removed Student Pages dropdown, Advisor-only workspace, preferences modal and responsive Back navigation");
  await page.goto(`${origin}/coordinator/students/${studentId}/draft-schedule`);
  await page.waitForURL("**/home");
  assert.equal(await page.getByRole("heading", { name: "Schedule workspace", exact: true }).count(), 0);
  console.log("PASS the new Coordinator scheduling route rejects Advisor access");
  assert.deepEqual(errors, []);
  }
} finally {
  await browser?.close();
  await vite.close();
}
