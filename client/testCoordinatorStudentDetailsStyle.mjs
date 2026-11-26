import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { createServer } from "vite";
import { chromium } from "playwright";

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
const details = () => ({ student, academicTerm: term, bachelorProject, preferences: null,
  labels: { advisingReasons: { TRANSFER_STUDENT: "Transfer student" }, pendingRequestTypes: {} },
  mandatoryCourses: { candidates: [], removedByApproval: [] },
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
try {
  await vite.listen();
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  await context.addInitScript(() => {
    localStorage.setItem("gucToken", "fixture");
    if (!localStorage.getItem("gucUser")) localStorage.setItem("gucUser", JSON.stringify({ id: "staff", role: "COORDINATOR", fullName: "Main Coordinator" }));
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => { if (message.type() === "error" && !message.text().startsWith("Failed to load resource")) errors.push(message.text()); });
  await page.route("https://fonts.googleapis.com/**", (route) => route.fulfill({ body: "", contentType: "text/css" }));
  await page.route("http://localhost:5000/api/**", async (route) => {
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PUT,OPTIONS" };
    if (route.request().method() === "OPTIONS") return route.fulfill({ headers, status: 204 });
    const requestUrl = new URL(route.request().url());
    const pathname = requestUrl.pathname;
    let json = {};
    if (pathname === `/api/advising-students/${studentId}`) {
      if (failDetails) return route.fulfill({ headers, status: 503, json: { message: "Student details are unavailable." } });
      json = details();
    } else if (pathname === `/api/coordinator/students/${studentId}`) {
      if (failAccount) return route.fulfill({ headers, status: 503, json: { message: "Student account information is unavailable." } });
      json = student;
    } else if (pathname.endsWith("/advising-summary")) json = {
      advisingReasons: [{ value: "TRANSFER_STUDENT", label: "Transfer from another major or university" }],
      creditHourAllowance: { allowedHours: 28, standardHours: 28, currentSemester: 5, probation: false },
      workflow: student.workflow, bachelorProject,
    };
    else if (pathname.endsWith("/schedule-history")) json = { entries: history.filter((entry) => !requestUrl.searchParams.get("action") || entry.action === requestUrl.searchParams.get("action")) };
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
      academicTerm: term, count: courses.length, currentSemester: 5, courses, selectedCourses: [], mandatoryCourses: [],
      selection: { canAddCourses: Boolean(student.schedule), draft: student.schedule },
      creditHourSummary: { available: true, draftVersion: student.schedule?.version ?? null, selected: 0, allowed: 28, standardForCourses: 28, extra: 0, remaining: 28, reservedForBachelor: 0 },
    };
    else if (pathname === `/api/schedules/${studentId}/current`) json = { academicTermId: term.id, scheduleId: student.schedule?.id, status: student.schedule?.status, courses: [], weeklyActivities: [], daysOff: [] };
    else if (pathname.endsWith("/slots")) json = { groups: [], assignment: {}, course: courses[0] };
    else if (pathname === "/api/coordinator/pending-work") json = {
      generatedAt: "2026-11-26T10:00:00Z", students: [{ ...student, requestsAwaitingAction: [] }],
      summary: { studentCount: 1, withPendingWork: 1, requestsAwaitingAction: 0, waitingOn: { ADVISOR: 1 } },
      groups: { byAdvisor: [], byRequestType: [] },
    };
    return route.fulfill({ headers, json });
  });
  const origin = `http://127.0.0.1:${vite.httpServer.address().port}`;
  await page.goto(`${origin}/coordinator/pending-work?groupBy=none`);
  await page.getByRole("link", { name: student.fullName, exact: true }).click();
  await page.getByRole("region", { name: "Student profile" }).waitFor();
  await page.getByRole("heading", { name: "Courses to add", exact: true }).waitFor();
  await page.getByText("Introduction to Databases", { exact: true }).waitFor();
  const back = page.getByRole("link", { name: "Back", exact: true });
  assert.equal(await back.getAttribute("href"), "/coordinator/pending-work?groupBy=none");
  await mkdir("../../artifacts/coordinator-student-details", { recursive: true });
  await page.screenshot({ path: "../../artifacts/coordinator-student-details/desktop.png", fullPage: true });
  console.log("PASS coordinator frame, complete profile, course cards and Pending Work return destination");
  await page.getByRole("button", { name: "Create draft schedule", exact: true }).click();
  await page.getByRole("link", { name: "Open schedule", exact: true }).waitFor();
  assert.equal(createCalls, 1);
  console.log("PASS existing create-draft action updates the workspace");
  const information = page.getByRole("region", { name: "Student information and management", exact: true });
  await information.getByText("Active", { exact: true }).waitFor();
  await information.getByText("Advising", { exact: true }).waitFor();
  await information.getByText("Transfer from another major or university", { exact: true }).waitFor();
  await information.getByText("28 credit hours", { exact: true }).waitFor();
  await information.getByText("Standard for semester 5. Extra hours may be requested.", { exact: true }).waitFor();
  await information.getByText("Urgent timetable adjustment due to room reallocation.", { exact: true }).waitFor();
  assert.equal(await information.evaluate((el) => el.parentElement.lastElementChild === el), true);
  const profile = page.getByRole("region", { name: "Student profile" });
  const assignmentInput = information.getByRole("textbox", { name: "Advisor GUC email", exact: true });
  await assignmentInput.fill("missing@guc.edu.eg");
  await information.getByRole("button", { name: "Reassign advisor", exact: true }).click();
  await information.getByRole("alert").getByText("Advisor not found.", { exact: true }).waitFor();
  assert.equal(await assignmentInput.inputValue(), "missing@guc.edu.eg");
  await profile.getByText("Dr. Sara Mahmoud", { exact: true }).waitFor();
  await assignmentInput.fill("new.advisor@guc.edu.eg");
  await information.getByRole("button", { name: "Reassign advisor", exact: true }).click();
  await profile.getByText("Dr. New Advisor", { exact: true }).waitFor();
  await information.getByRole("status").getByText(/Dr. New Advisor is assigned/).waitFor();
  assert.equal(assignmentCalls, 2);
  console.log("PASS single bottom container contains missing fields and advisor reassignment handles failure and updates the profile");
  await information.getByText("Search and filters", { exact: true }).click();
  await information.getByRole("combobox", { name: "Action type", exact: true }).selectOption("REOPENED");
  await information.getByRole("button", { name: "Apply filters", exact: true }).click();
  await information.getByText("System Coordinator", { exact: true }).waitFor({ state: "hidden" });
  await information.getByText("System Administrator", { exact: true }).waitFor();
  const downloadPromise = page.waitForEvent("download");
  await information.getByRole("button", { name: "Export CSV", exact: true }).click();
  const download = await downloadPromise;
  const csv = await readFile(await download.path(), "utf8");
  assert.ok(csv.includes("REOPENED") && csv.includes("room reallocation") && !csv.includes("PROCESSED"));
  await information.getByRole("button", { name: "Clear filters", exact: true }).click();
  await information.getByText("System Coordinator", { exact: true }).waitFor();
  await information.getByText("Search and filters", { exact: true }).click();
  console.log("PASS existing history filter, clear and CSV export use the selected student's records");
  await page.setViewportSize({ width: 1440, height: 1000 });
  await information.scrollIntoViewIfNeeded();
  await page.screenshot({ path: "../../artifacts/coordinator-student-details/information-desktop.png", fullPage: true });
  assert.equal(await page.getByRole("navigation", { name: "Student pages", exact: true }).count(), 0);
  for (const width of [1024, 768, 390, 375]) {
    await page.setViewportSize({ width, height: 900 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `page overflow at ${width}`);
    const profile = page.getByRole("region", { name: "Student profile" });
    assert.ok(await profile.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), `profile overflow at ${width}`);
    await page.screenshot({ path: `../../artifacts/coordinator-student-details/${width}.png`, fullPage: true });
    await information.scrollIntoViewIfNeeded();
    assert.ok(await information.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), `information overflow at ${width}`);
    if (width === 390) await page.screenshot({ path: "../../artifacts/coordinator-student-details/information-mobile.png", fullPage: true });
  }
  console.log("PASS tablet/mobile layout and profile containment at 1024, 768, 390 and 375px");
  failAccount = true;
  await page.reload();
  await information.getByText("Student account information is unavailable.", { exact: true }).waitFor();
  await information.getByText("28 credit hours", { exact: true }).waitFor();
  failAccount = false;
  await information.getByRole("button", { name: "Retry student information", exact: true }).click();
  await information.getByText("Active", { exact: true }).waitFor();
  console.log("PASS account-information retry recovers without hiding the advising summary");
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
  assert.equal(await page.locator(".coordinator-student-details-page").count(), 0);
  assert.equal(await page.locator("main.home-shell").count(), 1);
  assert.equal(await page.getByRole("region", { name: "Student information and management", exact: true }).count(), 0);
  assert.equal(await page.getByRole("navigation", { name: "Student pages", exact: true }).count(), 1);
  console.log("PASS Advisor retains the existing page frame and navigation");
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  await vite.close();
}
