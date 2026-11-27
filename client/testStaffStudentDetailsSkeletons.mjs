import assert from "node:assert/strict";
import { createServer } from "vite";
import { chromium } from "playwright";

const studentId = "61-00001";
const detailPath = `/advising/students/${studentId}`;
const term = { id: "term", _id: "term", season: "WINTER", academicYear: "2026/2027", creditHourLimit: 28, availableCourseIds: ["course"] };
const course = { courseId: "course", code: "CSEN 501", name: "Database Systems", creditHours: 3, offeringSeasons: ["WINTER"], prerequisites: [] };
const workflow = { status: "DRAFT", label: "Draft", blockingStep: "Complete draft" };
const student = {
  studentId, fullName: "Fixture Student", email: "fixture@student.guc.edu.eg", studentType: "ADVISING",
  accountStatus: "ACTIVE", enrollmentStatus: "ACTIVE", major: "CS", faculty: "MET", currentSemester: 8, gpa: 2,
  advisingReasons: [], pendingRequests: [], completedHours: 120, workflow,
};
const summary = {
  advisingReasons: [], workflow, creditHourAllowance: { allowedHours: 28, currentSemester: 8 },
  bachelorProject: { eligible: false, reasons: [], failedCourses: [] },
};
const schedule = {
  academicTerm: term, status: "PROCESSED", type: "ADVISING", studentGucId: studentId, studentName: student.fullName,
  scheduleId: "a".repeat(24), registeredCreditHours: 3, courses: [course], daysOff: [],
  weeklyActivities: [{ courseId: course.courseId, courseCode: course.code, dayName: "MONDAY", startTime: "08:15", endTime: "09:45", type: "LECTURE", room: "H1" }],
};
const history = {
  student, totals: { completedCourses: 0, completedHours: 0, currentCourses: 1, currentHours: 3, remainingCourses: 0, remainingHours: 0 },
  completedTerms: [], currentCourses: [{ ...course, recordId: "record", term, courseType: "CORE" }], remainingCourses: [],
};
function fixture(path) {
  if (path === `/api/advising-students/${studentId}`) return { student, advisingSummary: summary, labels: {}, mandatoryCourses: { candidates: [], removedByApproval: [] } };
  if (path === `/api/coordinator/students/${studentId}`) return student;
  if (path.endsWith("/advising-summary")) return summary;
  if (path.endsWith("/academic-history")) return history;
  if (path.endsWith("/extra-hours-requests")) return { requests: [] };
  if (path.endsWith("/schedule-history")) return { entries: [] };
  if (path.endsWith("/current")) return schedule;
  if (path.endsWith("/processing")) return { schedule: { id: schedule.scheduleId, academicTerm: "b".repeat(24), version: 1, status: "PROCESSED" }, blockers: [], validationIssues: [] };
  if (path.endsWith("/scheduling-preferences")) return { academicTerm: term, studentName: student.fullName, studentGucId: studentId, preferences: [], note: "Prefer mornings", isDeadlineOpen: true };
  if (path.endsWith("/graduation-plan")) return { student, terms: [term], remainingCourses: [course], exitExamRequests: [] };
  if (path === "/api/academic-terms") return { terms: [] };
  return null;
}

const vite = await createServer({ logLevel: "error", server: { host: "127.0.0.1", port: 0 } });
let browser;
try {
  await vite.listen();
  const origin = `http://127.0.0.1:${vite.httpServer.address().port}`;
  browser = await chromium.launch({ channel: "msedge" });
  for (const role of ["ADVISOR", "COORDINATOR"]) {
    for (const width of [1440, 390]) {
      const context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce" });
      const page = await context.newPage();
      page.setDefaultTimeout(7000);
      page.setDefaultNavigationTimeout(30000);
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.addInitScript((role) => {
        localStorage.setItem("gucToken", "fixture");
        localStorage.setItem("gucUser", JSON.stringify({ id: "fixture", role, fullName: "Fixture Staff" }));
      }, role);
      await page.route("https://fonts.googleapis.com/**", (route) => route.fulfill({ body: "", contentType: "text/css" }));
      let gate;
      await page.route((url) => url.pathname.startsWith("/api/"), async (route) => {
        await gate;
        const data = fixture(new URL(route.request().url()).pathname);
        await route.fulfill(data ? { json: data } : { status: 404, json: { message: "Fixture unavailable" } }).catch(() => {});
      });
      const draft = role === "ADVISOR" ? detailPath : `/coordinator/students/${studentId}`;
      const checks = [
        [detailPath, ".coordinator-student-information", ".coordinator-student-pages-panel", "Fixture Student"],
        [`${detailPath}/other-details`, ".advising-overview", ".mandatory-table", "Complete draft"],
        [`${detailPath}/academic-history?view=current`, ".academic-history-content", ".current-table", "Database Systems"],
        [`${detailPath}/extra-hours-requests/history`, ".extra-hours-history", ".extra-hours-history-card", "No extra-hours requests are available to show yet."],
        [`${detailPath}/schedule`, ".schedule-timetable-panel", ".schedule-course-card", "Database Systems"],
        [`${draft}/draft-schedule`, ".advising-draft-workspace", ".advising-draft-course-main", "No academic terms are available to check course eligibility."],
        [`${detailPath}/scheduling-preferences`, ".preferences-workspace-panel", ".preferences-form", "Fixture Student"],
        ...(role === "ADVISOR" ? [[`${detailPath}/graduation-plan`, ".graduation-editor-plan", ".graduation-editor-table", "Database Systems"]] : []),
      ];

      for (const [path, shell, placeholder, finalText] of checks) {
        let release;
        gate = new Promise((resolve) => { release = resolve; });
        try {
          await page.goto(origin + path);
          await page.locator(placeholder).filter({ visible: true }).first().waitFor();
          const before = await page.locator(shell).first().boundingBox();
          assert(before, `${role} ${path} preserves its shell during loading`);
          assert.equal(await page.locator(".loading-indicator:visible").count(), 0, path);
          if (path === detailPath) {
            const picker = page.getByRole("combobox", { name: "Student detail view" });
            for (const [label, columns] of [
              ["Mandatory course candidates", ["Course", "Reason", "Last attempt", "Hours"]],
              ["Pending requests", ["Type", "Course code", "Submitted"]],
              ["Bachelor project", []],
            ]) {
              await picker.click();
              await page.getByRole("option", { name: label, exact: true }).click();
              if (columns.length) assert.deepEqual(await page.locator(".coordinator-detail-view:visible th").allTextContents(), columns);
            }
          }
          if (path.endsWith("/graduation-plan")) assert.equal(await page.locator(".graduation-editor-remaining .graduation-course-card").count(), 3);
          const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
          assert(overflow <= 1, `${path} has ${overflow}px of page overflow at ${width}px`);
          release();
          await page.getByText(finalText, { exact: false }).filter({ visible: true }).first().waitFor();
          const after = await page.locator(shell).first().boundingBox();
          assert(after && Math.abs(before.x - after.x) <= 1 && Math.abs(before.width - after.width) <= 1, `${path} keeps the shell width and alignment`);
          assert.deepEqual(errors, [], path);
        } finally {
          release();
        }
      }
      console.log(`PASS ${role} ${width}px: ${checks.length} routes show destination-specific skeletons and loaded content`);
      await context.close();
    }
  }
} finally {
  await browser?.close();
  await vite.close();
}
