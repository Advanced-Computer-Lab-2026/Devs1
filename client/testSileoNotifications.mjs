import assert from "node:assert/strict";
import { chromium } from "playwright";

const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  await page.addInitScript(() => {
    localStorage.setItem("gucToken", "notification-smoke-token");
    localStorage.setItem("gucUser", JSON.stringify({ role: "COORDINATOR", fullName: "Test Coordinator" }));
  });
  await page.route("http://localhost:5000/api/financial-records", (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({ records: [], total: 0, page: 1, totalPages: 1 }),
  }));
  let exportAttempts = 0;
  await page.route("http://localhost:5000/api/financial-records/export.csv", async (route) => {
    exportAttempts += 1;
    if (exportAttempts === 1) {
      await new Promise((resolve) => setTimeout(resolve, 300));
      return route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ message: "Unavailable" }) });
    }
    return route.fulfill({ status: 200, contentType: "text/csv", body: "id,amount\n1,10\n" });
  });
  await page.goto("http://127.0.0.1:5178/financial-records");
  await page.getByRole("button", { name: "Export CSV" }).click();
  await page.getByText("Exporting financial records", { exact: true }).waitFor();
  await page.getByText("Export failed", { exact: true }).waitFor();
  const toastBox = await page.locator('[data-sileo-toast="true"]').first().boundingBox();
  await page.mouse.move(toastBox.x + toastBox.width / 2, toastBox.y + toastBox.height / 2);
  await page.locator('[data-sileo-toast="true"][data-expanded="true"]').waitFor();
  await page.getByRole("link", { name: "Retry" }).focus();
  await page.keyboard.press("Enter");
  await page.getByText("Financial records exported", { exact: true }).waitFor();
  await page.waitForTimeout(700);
  await page.screenshot({ path: "../docs/unslop-review/sileo-financial-export-desktop.png" });
  await page.getByText("Export failed", { exact: true }).waitFor({ state: "detached" });
  assert.equal(exportAttempts, 2, "Retry should repeat the failed safe GET exactly once");
  assert.equal(await page.getByText("Export failed", { exact: true }).count(), 0, "Successful retry should dismiss the prior error");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Export CSV" }).click();
  await page.getByText("Financial records exported", { exact: true }).waitFor();
  assert.equal(exportAttempts, 3);
  await page.waitForTimeout(700);
  await page.screenshot({ path: "../docs/unslop-review/sileo-financial-export-narrow.png" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route("http://localhost:5000/api/schedule-activities", (route) => route.fulfill({
    status: 200, contentType: "application/json", body: JSON.stringify({ activities: [] }),
  }));
  let activityExportAttempts = 0;
  await page.route("http://localhost:5000/api/schedule-activities/export", (route) => {
    activityExportAttempts += 1;
    return route.fulfill(activityExportAttempts === 1
      ? { status: 503, contentType: "application/json", body: JSON.stringify({ message: "Export temporarily unavailable." }) }
      : { status: 200, contentType: "text/csv", body: "student,action\n1,PROCESSED\n" });
  });
  await page.goto("http://127.0.0.1:5178/coordinator/schedule-history");
  await page.getByRole("button", { name: "Export CSV" }).click();
  await page.getByText("Export failed", { exact: true }).waitFor();
  const activityToastBox = await page.locator('[data-sileo-toast="true"][data-state="error"]').boundingBox();
  await page.mouse.move(activityToastBox.x + activityToastBox.width / 2, activityToastBox.y + activityToastBox.height / 2);
  await page.locator('[data-sileo-toast="true"][data-expanded="true"]').waitFor();
  await page.getByRole("link", { name: "Retry" }).focus();
  await page.keyboard.press("Enter");
  await page.getByText("Schedule activity exported", { exact: true }).waitFor();
  assert.equal(activityExportAttempts, 2, "Schedule-activity Retry should repeat the same GET exactly once");
  const studentPage = await browser.newPage({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  await studentPage.addInitScript(() => {
    localStorage.setItem("gucToken", "notification-smoke-token");
    localStorage.setItem("gucUser", JSON.stringify({ role: "STUDENT", studentType: "ADVISING", fullName: "Test Student" }));
  });
  await studentPage.route("http://localhost:5000/api/advising-students/me/extra-hours-requests/request-1/receipt", (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({ receipt: { requestId: "request-1", title: "Payment receipt", documentType: "PAYMENT_RECEIPT", amount: 100 } }),
  }));
  let receiptAttempts = 0;
  await studentPage.route("http://localhost:5000/api/advising-students/me/extra-hours-requests/request-1/receipt/pdf", (route) => {
    receiptAttempts += 1;
    return route.fulfill(receiptAttempts === 1
      ? { status: 503, contentType: "application/json", body: JSON.stringify({ message: "Receipt temporarily unavailable." }) }
      : { status: 200, contentType: "application/pdf", body: "%PDF-1.4\n%%EOF" });
  });
  await studentPage.goto("http://127.0.0.1:5178/my/extra-hours-requests/request-1/receipt");
  await studentPage.getByRole("button", { name: "Download PDF" }).click();
  await studentPage.getByText("Document download failed", { exact: true }).waitFor();
  const receiptToastBox = await studentPage.locator('[data-sileo-toast="true"][data-state="error"]').boundingBox();
  await studentPage.mouse.move(receiptToastBox.x + receiptToastBox.width / 2, receiptToastBox.y + receiptToastBox.height / 2);
  await studentPage.locator('[data-sileo-toast="true"][data-expanded="true"]').waitFor();
  await studentPage.getByRole("link", { name: "Retry" }).focus();
  await studentPage.keyboard.press("Enter");
  await studentPage.getByText("Settlement PDF downloaded", { exact: true }).waitFor();
  assert.equal(receiptAttempts, 2, "Receipt Retry should repeat the same GET exactly once");
  await studentPage.route("http://localhost:5000/api/schedules/me/current", (route) => route.fulfill({
    status: 200, contentType: "application/json",
    body: JSON.stringify({ status: "PROCESSED", type: "ADVISING", studentName: "Test Student", studentGucId: "12345", registeredCreditHours: 0, weeklyActivities: [], courses: [] }),
  }));
  let scheduleAttempts = 0;
  await studentPage.route("http://localhost:5000/api/schedules/me/current/pdf", (route) => {
    scheduleAttempts += 1;
    return route.fulfill(scheduleAttempts === 1
      ? { status: 503, contentType: "application/json", body: JSON.stringify({ message: "Schedule PDF temporarily unavailable." }) }
      : { status: 200, contentType: "application/pdf", body: "%PDF-1.4\n%%EOF" });
  });
  await studentPage.goto("http://127.0.0.1:5178/my/schedule");
  await studentPage.getByRole("button", { name: "Download PDF" }).click();
  await studentPage.getByText("Schedule download failed", { exact: true }).waitFor();
  const scheduleToastBox = await studentPage.locator('[data-sileo-toast="true"][data-state="error"]').boundingBox();
  await studentPage.mouse.move(scheduleToastBox.x + scheduleToastBox.width / 2, scheduleToastBox.y + scheduleToastBox.height / 2);
  await studentPage.locator('[data-sileo-toast="true"][data-expanded="true"]').waitFor();
  await studentPage.getByRole("link", { name: "Retry" }).focus();
  await studentPage.keyboard.press("Enter");
  await studentPage.getByText("Schedule downloaded", { exact: true }).waitFor();
  assert.equal(scheduleAttempts, 2, "Schedule Retry should repeat the same GET exactly once");

  await studentPage.route("http://localhost:5000/api/advising-students/me/academic-history", (route) => route.fulfill({
    status: 200, contentType: "application/json",
    body: JSON.stringify({
      student: { studentId: "12345", fullName: "Test Student", major: "CS", faculty: "MET", gpa: 3.2, academicStanding: "GOOD", completedHours: 0, currentSemester: 1 },
      totals: { completedCourses: 0, completedHours: 0, currentCourses: 0, currentHours: 0, remainingCourses: 0, remainingHours: 0 },
      completedTerms: [], currentCourses: [], remainingCourses: [],
    }),
  }));
  let transcriptAttempts = 0;
  await studentPage.route("http://localhost:5000/api/advising-students/me/academic-history/pdf", (route) => {
    transcriptAttempts += 1;
    return route.fulfill(transcriptAttempts === 1
      ? { status: 503, contentType: "application/json", body: JSON.stringify({ message: "Transcript temporarily unavailable." }) }
      : { status: 200, contentType: "application/pdf", body: "%PDF-1.4\n%%EOF" });
  });
  await studentPage.goto("http://127.0.0.1:5178/my/academic-history");
  await studentPage.getByRole("button", { name: "Download as PDF" }).click();
  await studentPage.getByText("Transcript download failed", { exact: true }).waitFor();
  const transcriptToastBox = await studentPage.locator('[data-sileo-toast="true"][data-state="error"]').boundingBox();
  await studentPage.mouse.move(transcriptToastBox.x + transcriptToastBox.width / 2, transcriptToastBox.y + transcriptToastBox.height / 2);
  await studentPage.locator('[data-sileo-toast="true"][data-expanded="true"]').waitFor();
  await studentPage.getByRole("link", { name: "Retry" }).focus();
  await studentPage.keyboard.press("Enter");
  await studentPage.getByText("Transcript downloaded", { exact: true }).waitFor();
  assert.equal(transcriptAttempts, 2, "Transcript Retry should repeat the same GET exactly once");
  await studentPage.route("http://localhost:5000/api/schedules/me/current", (route) => route.fulfill({
    status: 200, contentType: "application/json",
    body: JSON.stringify({
      status: "READY_FOR_STUDENT_REVIEW", type: "ADVISING", studentName: "Test Student", studentGucId: "12345", registeredCreditHours: 3,
      courses: [{ courseId: "course-1", courseOfferingId: "offering-1", code: "CSEN 101", name: "Intro", kind: "COURSE", lectureGroupNumber: 1, creditHours: 3 }],
      weeklyActivities: [{ courseId: "course-1", type: "LECTURE", day: "MONDAY", dayName: "Monday", startTime: "10:00", endTime: "12:00", room: "C7.101", courseCode: "CSEN 101", courseName: "Intro" }],
    }),
  }));
  await studentPage.route("http://localhost:5000/api/slot-change-requests/me", (route) => route.fulfill({
    status: 200, contentType: "application/json", body: JSON.stringify({ requests: [] }),
  }));
  let slotSubmissions = 0;
  await studentPage.route("http://localhost:5000/api/slot-change-requests", (route) => {
    slotSubmissions += 1;
    return route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ message: "Request submitted." }) });
  });
  await studentPage.goto("http://127.0.0.1:5178/my/schedule");
  await studentPage.locator("#slot-change-slot").selectOption("course-1:LECTURE");
  await studentPage.getByRole("button", { name: "Submit request" }).click();
  await studentPage.getByText("Slot-change request submitted", { exact: true }).waitFor();
  const slotToastBox = await studentPage.locator('[data-sileo-toast="true"][data-state="success"]').boundingBox();
  await studentPage.mouse.move(slotToastBox.x + slotToastBox.width / 2, slotToastBox.y + slotToastBox.height / 2);
  await studentPage.locator('[data-sileo-toast="true"][data-expanded="true"]').waitFor();
  await studentPage.getByRole("link", { name: "View requests" }).focus();
  await studentPage.keyboard.press("Enter");
  await studentPage.waitForURL("**/my/slot-change-requests");
  assert.equal(slotSubmissions, 1);

  const normalPage = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await normalPage.addInitScript(() => {
    localStorage.setItem("gucToken", "notification-smoke-token");
    localStorage.setItem("gucUser", JSON.stringify({ role: "STUDENT", studentType: "NORMAL", fullName: "Normal Student" }));
  });
  await normalPage.route("http://localhost:5000/api/schedules/me/swap-requests/open", (route) => route.fulfill({
    status: 200, contentType: "application/json",
    body: JSON.stringify({ requests: [{ requestId: "swap-1", currentGroupNumber: 2, desiredGroupNumbers: [3], schedule: { weeklyActivities: [] } }] }),
  }));
  await normalPage.route("http://localhost:5000/api/schedules/me/swap-requests", (route) => route.fulfill({
    status: 200, contentType: "application/json", body: JSON.stringify({ requests: [], academicTerm: { id: "term-1" } }),
  }));
  let swapCompletions = 0;
  await normalPage.route("http://localhost:5000/api/schedules/me/swap-requests/swap-1/complete", (route) => {
    swapCompletions += 1;
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ yourPreviousGroupNumber: 1, yourNewGroupNumber: 2 }) });
  });
  await normalPage.route("http://localhost:5000/api/schedules/me/current", (route) => route.fulfill({
    status: 200, contentType: "application/json",
    body: JSON.stringify({ status: "PROCESSED", type: "NORMAL", studentName: "Normal Student", studentGucId: "54321", registeredCreditHours: 0, weeklyActivities: [], courses: [] }),
  }));
  await normalPage.route("http://localhost:5000/api/academic-terms/active", (route) => route.fulfill({
    status: 200, contentType: "application/json", body: JSON.stringify({ term: { wholeScheduleSwapDeadline: "2099-01-01T00:00:00.000Z" } }),
  }));
  await normalPage.goto("http://127.0.0.1:5178/schedule/swap-requests");
  await normalPage.getByRole("button", { name: "Complete swap into Lecture 2" }).click();
  await normalPage.getByText("Swap completed", { exact: true }).waitFor();
  const swapToastBox = await normalPage.locator('[data-sileo-toast="true"][data-state="success"]').boundingBox();
  await normalPage.mouse.move(swapToastBox.x + swapToastBox.width / 2, swapToastBox.y + swapToastBox.height / 2);
  await normalPage.locator('[data-sileo-toast="true"][data-expanded="true"]').waitFor();
  await normalPage.getByRole("link", { name: "View schedule" }).focus();
  await normalPage.keyboard.press("Enter");
  await normalPage.waitForURL("**/my/schedule");
  assert.equal(swapCompletions, 1);
  await normalPage.route("http://localhost:5000/api/schedules/me/swap-requests/swap-1/complete", (route) => route.fulfill({
    status: 409, contentType: "application/json", body: JSON.stringify({ message: "This swap is no longer available." }),
  }));
  await normalPage.goto("http://127.0.0.1:5178/schedule/swap-requests");
  await normalPage.getByRole("button", { name: "Complete swap into Lecture 2" }).click();
  await normalPage.getByText("Swap no longer available", { exact: true }).waitFor();
  assert.equal(await normalPage.locator('[data-sileo-toast="true"][data-state="warning"]').count(), 1);
  console.log("PASS Sileo loading, success, error, warning, five Retry actions and two navigation actions");
} finally {
  await browser.close();
}
