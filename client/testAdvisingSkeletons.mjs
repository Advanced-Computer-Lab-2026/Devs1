import assert from "node:assert/strict";
import { createServer } from "vite";
import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";

// All API calls are intercepted. No real database, payment or email operations.
const term = { id: "t1", season: "WINTER", academicYear: "2026/2027" };
const student = { fullName: "Test Student", studentId: "61-00001", major: "CS", faculty: "MET", currentSemester: 5, gpa: 2.5, completedHours: 30, academicStanding: "GOOD_ACADEMIC_STANDING" };
const course = { courseId: "c1", code: "CSEN 501", name: "Database Systems", creditHours: 6, courseType: "CORE", attemptType: "REGULAR", recordId: "r1", status: "COMPLETED", grade: "B", term };
const request = { requestId: "r1", academicTerm: term, submittedAt: "2026-11-20T10:00:00Z", requestStatus: "OPEN", requestStatusLabel: "Open", totalRequestedHours: 3, totalCost: 300,
  decision: { status: "APPROVED", label: "Approved", actorRole: "COORDINATOR" }, settlement: { status: "PAID", label: "Paid" }, requestedItems: [{ courseId: "c1", code: course.code, name: course.name, requestedHours: 3, subtotal: 300 }], statusHistory: [{ type: "SUBMITTED", label: "Submitted", date: "2026-11-20T10:00:00Z" }] };
const schedule = { scheduleId: "s1", type: "ADVISING", status: "PROCESSED", registeredCreditHours: 6, courses: [course], daysOff: [], weeklyActivities: [{ courseId: "c1", courseCode: course.code, dayName: "SUNDAY", startTime: "08:15", endTime: "09:45", type: "LECTURE", room: "H1" }] };
const history = { student, totals: { completedCourses: 1, completedHours: 6, currentCourses: 1, currentHours: 6, remainingCourses: 1, remainingHours: 6 }, completedTerms: [{ term, creditHours: 6, attemptedHours: 6, courses: [course] }], currentCourses: [course], remainingCourses: [{ ...course, prerequisites: [], offeringSeasons: ["WINTER"], status: "NOT_TAKEN" }] };
const receipt = { documentType: "PAYMENT_RECEIPT", title: "Extra-hours payment receipt", student, requestId: "r1", academicTerm: term, amount: 300, paymentMethod: "WALLET", transactionReference: "PAY-1", paidAt: "2026-11-20T10:00:00Z" };
const record = { id: "p1", date: "2026-11-20T10:00:00Z", reference: "PAY-1", relatedRequest: { id: "r1", academicTerm: term }, recordType: "CHARGE", amount: 300, settlementOption: "WALLET", status: "PAID" };
function response(path, query, mode) {
  const empty = mode === "empty";
  if (path.endsWith("/profile/me")) return { ...student, role: "STUDENT", email: "test@student.guc.edu.eg", student: { ...student, studentType: "ADVISING", scheduleStatus: "PROCESSED" } };
  if (path.endsWith("/wallet")) return { student, walletBalance: 1000, totals: { totalCredits: 1000, totalDebits: 0, transactionCount: empty ? 0 : 1 }, transactions: empty ? [] : [{ id: "tx1", type: "REFUND_CREDIT", transactionDate: record.date, amount: 1000, balanceAfterTransaction: 1000, description: "Refund" }] };
  if (path.endsWith("/payment-history")) return { payments: empty ? [] : [record], deferredCharges: [] };
  if (path.endsWith("/scheduling-preferences")) return { academicTerm: term, isDeadlineOpen: true, preferences: empty ? [] : [{ type: "PREFERRED_DAY", value: "SUNDAY", priority: 1 }], note: "Prefer mornings." };
  if (path.endsWith("/academic-history")) return empty ? { ...history, completedTerms: [], currentCourses: [], remainingCourses: [] } : history;
  if (path.endsWith("/transcript")) return { attendedYears: ["2026/2027"], academicYear: "2026/2027", totals: { results: 1, creditHoursPassed: 6 }, sections: [{ key: "winter", label: "Winter", creditHoursPassed: 6, courses: [{ ...course, season: "WINTER" }] }] };
  if (path.endsWith("/stripe-payment-status")) return { payment: { attemptStatus: "SUCCESS" } };
  if (path.endsWith("/receipt")) return { receipt };
  if (path.includes("/extra-hours-requests")) return { requests: empty || !path.endsWith("/history") ? [] : [request] };
  if (path.includes("/slot-change-requests")) return { requests: empty ? [] : [{ id: "slot1", course, componentType: "LECTURE", status: "PENDING", submittedAt: record.date, preferenceNote: "Morning please", currentSlot: { groupNumber: 1, day: "SUNDAY", startTime: "08:15", endTime: "09:45", room: "H1" } }] };
  if (path.endsWith("/graduation-plans") || path.endsWith("/exit-exam-requests")) {
    const plans = path.endsWith("/graduation-plans"), rows = empty ? [] : plans ? [{ id: "plan1", acceptedAt: record.date, detailsAvailable: true, message: "", coordinatorNote: "", totalCreditHours: 6, terms: [{ academicTerm: term, totalCreditHours: 6, courses: [{ ...course, viaExitExam: false }] }] }] : [{ id: "exit1", status: "PENDING", responseNote: "", submittedAt: record.date, decidedAt: null, course: { id: "c1", code: course.code, name: course.name } }];
    return { [plans ? "plans" : "requests"]: rows, pagination: { page: Number(query.get("page")), limit: Number(query.get("limit")), total: rows.length, totalPages: rows.length } };
  }
  if (path.includes("/schedules/me/courses/")) return { ...course, lectureHours: 2, tutorialHours: 0, labHours: 0, lectures: [{ groupNumber: 1, day: "SUNDAY", startTime: "08:15", endTime: "09:45", room: "H1" }], tutorials: [], labs: [] };
  if (path.includes("/schedules/")) return { ...schedule, status: mode === "review" ? "READY_FOR_STUDENT_REVIEW" : "PROCESSED" };
  if (path.endsWith("/notifications")) return { notifications: empty ? [] : [{ _id: "n1", title: "Schedule updated", message: "Your schedule is available.", createdAt: record.date, isRead: false }] };
  if (path.includes("academic-terms")) return { term, terms: [term] };
  if (path.endsWith("/courses")) return { courses: empty ? [] : [{ ...course, _id: "c1", faculty: "MET", majors: ["CS"], prerequisites: [], recommendedSemester: 5, offeringSeasons: ["WINTER"] }] };
  if (path.includes("google-calendar")) return { connected: false };
  return {};
}

const cases = [
  ["/my/wallet", ".wallet-content > .admin-panel, .wallet-content .content-skeleton-wallet > .skeleton-content > .admin-panel", ".wallet-table-scroll"],
  ["/my/payment-history", "#history-panel", ".payment-history-table-scroll"],
  ["/my/scheduling-preferences", ".preferences-form", ".preferences-form > .admin-panel"],
  ["/my/academic-history", ".academic-history-content .admin-panel:not([hidden])", ".history-table-scroll"],
  ["/my/academic-history?view=current", ".academic-history-content .admin-panel:not([hidden])", ".history-table-scroll"],
  ["/my/academic-history?view=remaining", ".academic-history-content .admin-panel:not([hidden])", ".history-table-scroll"],
  ["/my/academic-history?transcript=year", ".academic-history-content .admin-panel:not([hidden])", ".history-table-scroll"],
  ["/my/graduation-plans-and-exit-exams", ".student-academic-column-body", ".student-graduation-plan-card, .student-exit-exam-card"],
  ["/my/slot-change-requests", ".request-card", ".request-meta-grid"],
  ["/my/extra-hours-requests/history", ".extra-hours-history-card", ".extra-hours-history-summary"],
  ["/my/extra-hours-requests/r1/receipt", ".extra-hours-receipt-card", ".extra-hours-receipt-fields"],
  ["/my/extra-hours-requests", ".extra-hours-request-table", ".extra-hours-request-table thead"],
  ["/notifications", ".notifications-list", ".notification-card"],
  ["/courses", ".courses-grid", ".course-card"],
  ["/my/profile", ".profile-panel", ".profile-grid"],
  ["/my/schedule", ".student-home-table-scroll", ".student-home-table-scroll thead"],
];
const box = (page, selector) => page.locator(selector).filter({ visible: true }).first().boundingBox();
const vite = await createServer({ logLevel: "error", server: { host: "127.0.0.1", port: 0 } });
await vite.listen();
const browser = await chromium.launch({ channel: "msedge", headless: true });
try {
  const origin = `http://127.0.0.1:${vite.httpServer.address().port}`;
  for (const width of [1440, 390, 320].filter(width => process.argv.includes("--narrow") ? width === 320 : !process.argv.includes("--mobile") || width < 500)) for (const [url, shell, detail] of cases) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce" });
    const page = await context.newPage(), errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.addInitScript(() => { localStorage.setItem("gucToken", "fixture"); localStorage.setItem("gucUser", JSON.stringify({ id: "student1", role: "STUDENT", studentType: "ADVISING", fullName: "Test Student" })); });
    let release, releaseCourse; const gate = new Promise(resolve => { release = resolve; });
    const courseGate = new Promise(resolve => { releaseCourse = resolve; });
    await page.route("https://fonts.googleapis.com/**", r => r.fulfill({ body: "", contentType: "text/css" }));
    await page.route("http://localhost:5000/api/**", async route => {
      const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
      if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
      assert.equal(route.request().method(), "GET");
      await gate;
      const parsed = new URL(route.request().url());
      if (parsed.pathname.includes("/schedules/me/courses/")) await courseGate;
      await route.fulfill({ headers, json: response(parsed.pathname, parsed.searchParams, "review") }).catch(() => {});
    });
    try {
      await page.goto(origin + url);
      await page.locator(".skeleton-block").first().waitFor();
      await page.locator(detail).first().waitFor();
      const before = await box(page, shell);
      const tableHeaders = await page.locator(".history-table:visible th, .wallet-table-scroll th, .payment-history-table-scroll th, .extra-hours-request-table th").evaluateAll(es => es.map(e => ({ x: e.getBoundingClientRect().x, y: e.getBoundingClientRect().y, width: e.getBoundingClientRect().width })));
      assert(before, `${url}: destination shell exists during loading`);
      assert.equal(await page.locator(".content-skeleton .loading-indicator:visible").count(), 0);
      assert(await page.locator(url === "/my/extra-hours-requests" ? ".skeleton-status[role=status]" : ".content-skeleton [role=status]").count() > 0);
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${url}: loading overflow at ${width}`);
      if (width === 1440 && process.argv.includes("--screenshots")) { await mkdir("../docs/screenshots/advising-skeletons", { recursive: true }); await page.screenshot({ path: `../docs/screenshots/advising-skeletons/${url.replace(/\W/g, "-")}-loading.png` }); }
      release();
      await page.waitForFunction(() => !document.querySelector(".skeleton-block"));
      assert.deepEqual(errors, [], url);
      const after = await box(page, shell);
      const loadedHeaders = await page.locator(".history-table:visible th, .wallet-table-scroll th, .payment-history-table-scroll th, .extra-hours-request-table th").evaluateAll(es => es.map(e => ({ x: e.getBoundingClientRect().x, y: e.getBoundingClientRect().y, width: e.getBoundingClientRect().width })));
      tableHeaders.forEach((header, index) => {
        for (const key of ["x", "y", "width"]) assert(Math.abs(header[key] - loadedHeaders[index][key]) <= 1, `${url}: header ${index} keeps ${key}: ${header[key]} -> ${loadedHeaders[index][key]}`);
      });
      for (const key of ["x", "y", "width"]) assert(Math.abs(before[key] - after[key]) <= 1, `${url} ${width} ${key}: ${before[key]} → ${after[key]}`);
      assert(await page.locator(detail).filter({ visible: true }).count() > 0, `${url}: populated structure preserved`);
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${url}: loaded overflow`);
      if (width === 1440 && process.argv.includes("--screenshots")) await page.screenshot({ path: `../docs/screenshots/advising-skeletons/${url.replace(/\W/g, "-")}-loaded.png` });
      if (url === "/my/schedule") {
        await page.locator(".schedule-course-card").first().click();
        await page.locator(".content-skeleton-student-course-details").waitFor();
        const detailBefore = await box(page, ".course-details-summary");
        releaseCourse();
        await page.locator(".content-skeleton-student-course-details").waitFor({ state: "detached" });
        const detailAfter = await box(page, ".course-details-summary");
        for (const key of ["x", "y", "width"]) assert(Math.abs(detailBefore[key] - detailAfter[key]) <= 1, `course details ${width}: stable ${key}`);
        assert.equal(await page.locator(".group-detail").count(), 1);
      }
      console.log(`PASS ${width}px ${url}: matched structure, stable shell, accessible skeleton, populated data`);
    } finally { release(); releaseCourse(); await context.close(); }
  }
  for (const [url, message] of [
    ["/my/wallet", "No wallet transactions have been recorded"],
    ["/my/payment-history", "No extra-hours payment records"],
    ["/my/academic-history", "No completed semesters"],
    ["/my/graduation-plans-and-exit-exams", "No accepted graduation plan"],
    ["/my/slot-change-requests", "You have not submitted any slot-change requests"],
    ["/my/extra-hours-requests", "No extra-hours requests have been submitted"],
    ["/my/extra-hours-requests/history", "No extra-hours requests are available"],
    ["/notifications", "You have no notifications yet"],
    ["/courses", "No courses match"],
  ]) {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.route("https://fonts.googleapis.com/**", r => r.fulfill({ body: "", contentType: "text/css" }));
    await page.addInitScript(() => { localStorage.setItem("gucToken", "fixture"); localStorage.setItem("gucUser", JSON.stringify({ id: "student1", role: "STUDENT", studentType: "ADVISING", fullName: "Test Student" })); });
    await page.route("http://localhost:5000/api/**", async route => {
      const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
      if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
      const parsed = new URL(route.request().url());
      await route.fulfill({ headers, json: response(parsed.pathname, parsed.searchParams, "empty") });
    });
    await page.goto(origin + url);
    await page.getByText(message, { exact: false }).first().waitFor();
    assert.equal(await page.locator(".skeleton-block").count(), 0);
    console.log(`PASS mobile empty state: ${url}`);
    await page.close();
  }
  const checkout = await browser.newPage();
  await checkout.route("https://fonts.googleapis.com/**", r => r.fulfill({ body: "", contentType: "text/css" }));
  await checkout.addInitScript(() => { localStorage.setItem("gucToken", "fixture"); localStorage.setItem("gucUser", JSON.stringify({ id: "student1", role: "STUDENT", studentType: "ADVISING", fullName: "Test Student" })); });
  let releaseCheckout; const checkoutGate = new Promise(resolve => { releaseCheckout = resolve; });
  await checkout.route("http://localhost:5000/api/**", async route => {
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    assert.equal(route.request().method(), "GET");
    await checkoutGate;
    await route.fulfill({ headers, json: { payment: { attemptStatus: "SUCCESS" } } });
  });
  await checkout.goto(origin + "/my/extra-hours-payment/r1?stripe=success&session_id=fixture");
  await checkout.getByText("Confirming payment with Stripe…", { exact: true }).waitFor();
  releaseCheckout();
  await checkout.getByRole("heading", { name: "Test payment confirmed" }).waitFor();
  assert.equal(await checkout.locator(".loading-indicator").count(), 0);
  console.log("PASS checkout: action spinner stops after confirmation; no external payment or database writes");
  await checkout.close();
} finally { await browser.close(); await vite.close(); }
