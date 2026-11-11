// Routed density checks with contract-shaped API fixtures only. No database,
// configured backend, OAuth, payments or mutation endpoints are exercised.
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";

const root = fileURLToPath(new URL(".", import.meta.url));
const evidence = new URL("../docs/review-2026-11-10/workspace-density-ui.json", import.meta.url);
const captures = new URL("../docs/screenshots/workspace-density/", import.meta.url);
const planId = "a".repeat(24);
const recordId = "b".repeat(24);
const requestId = "c".repeat(24);
const term = { id: "d".repeat(24), academicYear: "2026/2027", season: "WINTER" };
const student = { studentId: "70-10001", fullName: "Mariam Density", major: "CS", currentSemester: 7, studentType: "ADVISING", academicStanding: "GOOD_ACADEMIC_STANDING", scheduleStatus: "PROCESSED", advisor: { fullName: "Dr. Sara", email: "sara@guc.edu.eg" } };
const plan = (id) => ({ id, acceptedAt: "2026-11-10T10:00:00Z", detailsAvailable: true, message: "", coordinatorNote: "Complete the listed courses.", totalCreditHours: 3,
  terms: [{ academicTerm: term, totalCreditHours: 3, courses: [{ courseId: "course-density", code: "CSEN 701", name: "Computer Systems", creditHours: 3, viaExitExam: false }] }] });
const exitRequest = (id) => ({ id, status: "APPROVED", responseNote: "Eligibility confirmed.", submittedAt: "2026-11-09T10:00:00Z", decidedAt: "2026-11-10T10:00:00Z", course: { id: "course-density", code: "CSEN 701", name: "Computer Systems" } });
const contexts = [];
const results = [];
const errors = [];
const consoleErrors = [];
const unexpected = [];
const measuredLayouts = [];
const state = { plansEmpty: false, exitsEmpty: false };
let activePage;
const check = async (name, run) => {
  try { await run(); }
  catch (error) { console.error(JSON.stringify({ name, url: activePage?.url(), errors, unexpected })); throw error; }
  results.push({ name, status: "PASS" }); console.log(`PASS ${name}`);
};
const gap = async (before, after) => {
  const [a, b] = await Promise.all([before.boundingBox(), after.boundingBox()]);
  assert.ok(a && b, "Both content sections are visible");
  return b.y - (a.y + a.height);
};
const noOverflow = async (page) => assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, "Only local tables may scroll horizontally");
const oneGutter = async (page) => {
  const box = await page.locator(".admin-content").evaluate((content) => {
    const rect = content.getBoundingClientRect(); const parent = content.parentElement.getBoundingClientRect();
    const heading = content.querySelector(".page-heading-frame").getBoundingClientRect();
    return { width: rect.width, parent: parent.width, left: rect.x, heading: heading.x, padding: parseFloat(getComputedStyle(content).paddingLeft) };
  });
  assert.ok(Math.abs(box.width - box.parent) <= 1, JSON.stringify(box));
  assert.ok(Math.abs(box.heading - box.left - box.padding) <= 1, JSON.stringify(box));
  await noOverflow(page);
};
const sharedCanvas = async (page, selector = ".admin-content") => {
  const geometry = await page.locator(selector).first().evaluate((canvas) => {
    const box = canvas.getBoundingClientRect();
    const workspace = document.querySelector(".workspace-content").getBoundingClientRect();
    const frame = document.querySelector(".workspace-frame").getBoundingClientRect();
    const heading = canvas.querySelector(".page-heading-frame,.admin-overview-heading").getBoundingClientRect();
    const footer = document.querySelector(".workspace-footer").getBoundingClientRect();
    const brand = document.querySelector(".workspace-brand").getBoundingClientRect();
    const style = getComputedStyle(canvas);
    return { path: location.pathname, viewport: innerWidth, theme: document.documentElement.dataset.theme,
      canvasWidth: box.width, workspaceWidth: workspace.width, frameWidth: frame.width,
      availableFrame: document.documentElement.clientWidth - 2 * parseFloat(getComputedStyle(document.querySelector(".app-root")).paddingLeft),
      left: heading.x - workspace.x, right: workspace.right - heading.right,
      paddingLeft: parseFloat(style.paddingLeft), paddingRight: parseFloat(style.paddingRight),
      footerLeft: footer.x - workspace.x, brandLeft: brand.x - workspace.x };
  });
  const expected = geometry.viewport <= 780 ? 16 : 24;
  assert.ok(Math.abs(geometry.canvasWidth - geometry.workspaceWidth) <= 1, JSON.stringify(geometry));
  assert.ok(Math.abs(geometry.frameWidth - geometry.availableFrame) <= 1, JSON.stringify(geometry));
  for (const value of [geometry.paddingLeft, geometry.paddingRight, geometry.left, geometry.right, geometry.footerLeft, geometry.brandLeft]) {
    assert.ok(Math.abs(value - expected) <= 1, JSON.stringify(geometry));
  }
  measuredLayouts.push(geometry);
  await noOverflow(page);
};
const vite = await createServer({ root, cacheDir: "node_modules/.vite-workspace-density", logLevel: "error", server: { host: "127.0.0.1", port: 0, hmr: false } });
let browser;
try {
  await mkdir(captures, { recursive: true });
  await vite.listen();
  const origin = `http://127.0.0.1:${vite.httpServer.address().port}`;
  browser = await chromium.launch({ channel: "msedge", headless: true });
  const actor = async (role, options = {}) => {
    const context = await browser.newContext({ viewport: options.viewport || { width: 1920, height: 1080 } });
    contexts.push(context);
    await context.addInitScript(({ appOrigin, role, type, theme }) => {
      if (location.origin !== appOrigin) return;
      localStorage.setItem("gucToken", "isolated-density-token");
      localStorage.setItem("gucUser", JSON.stringify({ id: `density-${role}`, role, fullName: "Density Reviewer", email: "reviewer@example.invalid", studentType: type }));
      localStorage.setItem("guc-theme", theme);
    }, { appOrigin: origin, role, type: options.studentType || "ADVISING", theme: options.theme || "light" });
    await context.route(/https:\/\/fonts\.(googleapis|gstatic)\.com\//, route => route.abort());
    await context.route("http://localhost:5000/**", async (route) => {
      const request = route.request(); const url = new URL(request.url()); const path = url.pathname;
      const reply = (json) => route.fulfill({ json });
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204, body: "" });
      if (request.method() !== "GET") { unexpected.push(`${request.method()} ${path}`); return route.fulfill({ status: 405, json: { message: "No mutations in density review." } }); }
      if (path === "/api/profile/me") return options.profileError
        ? route.fulfill({ status: 503, json: { message: "Profile temporarily unavailable." } })
        : reply({ role, fullName: "Density Reviewer", email: "reviewer@example.invalid", student: role === "STUDENT" ? { ...student, studentType: options.studentType || "ADVISING" } : null });
      if (path === "/api/notifications") return reply({ notifications: [] });
      if (path === "/api/calendar") return reply({ status: "DISCONNECTED", configured: false, lastSynchronizedAt: null });
      if (path === "/api/academic-terms") return reply({ terms: [] });
      if (path === "/api/courses") return reply({ courses: [] });
      if (path === "/api/course-offerings") return reply({ offerings: [{ id: "offering-density", courseDetails: { code: "CSEN 701", name: "Computer Systems" }, academicTermDetails: term, publicationStatus: "PUBLISHED", totalAssignedStudents: 20, totalCapacity: 30, totalRemainingCapacity: 10, updatedAt: "2026-11-10T10:00:00Z" }] });
      if (path === "/api/coordinator/students" || path === "/api/advising-students") return reply({ students: [{ ...student, id: "student-density", workflow: { status: "DRAFT", label: "Draft", waitingOn: "ADVISOR", blockingStep: "Advisor to prepare the schedule" } }] });
      if (path === "/api/schedules/me/current") return reply({ status: "PROCESSED", courses: [], weeklyActivities: [], academicTerm: term });
      if (path === "/api/advising-students/graduation-plans") return reply({ students: [{ id: "student-density", studentId: student.studentId, studentName: student.fullName, draft: { id: planId, updatedAt: "2026-11-10T10:00:00Z" } }], submitted: [{ id: planId, studentId: student.studentId, studentName: student.fullName, status: "SUBMITTED", submittedAt: "2026-11-10T10:00:00Z" }] });
      if (path === "/api/coordinator/graduation-plans") return reply({ plans: [{ id: planId, studentId: student.studentId, studentName: student.fullName, advisor: { id: "advisor-density", name: "Dr. Sara", email: "sara@guc.edu.eg" }, submittedAt: "2026-11-10T10:00:00Z" }], advisors: [{ id: "advisor-density", name: "Dr. Sara", email: "sara@guc.edu.eg" }], total: 1 });
      if (path === "/api/advising-students/me/graduation-plans") return reply({ plans: state.plansEmpty ? [] : [plan(planId), plan("e".repeat(24))], pagination: { page: 1, limit: 10, total: state.plansEmpty ? 0 : 2, totalPages: state.plansEmpty ? 0 : 1 } });
      if (path === "/api/advising-students/me/exit-exam-requests") return reply({ requests: state.exitsEmpty ? [] : [exitRequest(requestId), exitRequest("f".repeat(24))], pagination: { page: 1, limit: 10, total: state.exitsEmpty ? 0 : 2, totalPages: state.exitsEmpty ? 0 : 1 } });
      if (path === "/api/advising-students/me/payment-history") return reply({ payments: [{ id: recordId, date: "2026-11-10T10:00:00Z", amount: 1600, status: "PAID", settlementOption: "WALLET", reference: "DENSITY-PAY-1", recordType: "CHARGE", relatedRequest: { id: requestId, academicTerm: term } }], deferredCharges: [{ id: "deferred-density", date: "2026-11-09T10:00:00Z", amount: 800, status: "OUTSTANDING", settlementOption: "DEFERRED", reference: null, relatedRequest: { id: requestId, academicTerm: term } }] });
      if (path === "/api/financial-records") return reply({ records: [{ id: recordId, student, recordType: "CHARGE", settlementOption: "WALLET", amount: 1600, transactionReference: "DENSITY-PAY-1", relevantDate: "2026-11-10T10:00:00Z", status: "PAID" }], total: 1, page: 1, totalPages: 1 });
      if (path === `/api/advising-students/me/extra-hours-requests/${requestId}/receipt`) return reply({ receipt: { title: "Extra-Hours Payment Receipt", documentType: "PAYMENT_RECEIPT", requestId, student, academicTerm: term, amount: 1600, paymentMethod: "WALLET", transactionReference: "DENSITY-PAY-1", paidAt: "2026-11-10T10:00:00Z", settlementStatus: "PAID" } });
      unexpected.push(`${request.method()} ${path}`);
      return route.fulfill({ status: 404, json: { message: "No density fixture for this endpoint." } });
    });
    const page = await context.newPage(); page.setDefaultTimeout(12000);
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", message => {
      if (message.type() === "error" && !/^Failed to load resource:/.test(message.text())) consoleErrors.push(message.text());
    });
    activePage = page;
    return page;
  };
  const visit = async (page, path, selector) => { activePage = page; await page.goto(`${origin}${path}`); await page.locator(selector).first().waitFor(); };

  for (const [role, type] of [["ADMINISTRATOR"], ["COORDINATOR"], ["ADVISOR"], ["STUDENT", "NORMAL"], ["STUDENT", "ADVISING"]]) await check(`${role}${type ? ` ${type}` : ""} Profile starts close to its heading and retains readable fields`, async () => {
    const page = await actor(role, { studentType: type });
    await visit(page, "/my/profile", ".profile-panel");
    const spacing = await gap(page.locator(".page-heading-frame"), page.locator(".profile-panel").first());
    assert.ok(spacing >= 12 && spacing <= 20, `Heading/profile gap ${spacing}px`);
    assert.equal(await page.locator(".profile-field").getByText("Density Reviewer", { exact: true }).count(), 1);
    const actions = page.getByRole("navigation", { name: "Account and workspace actions" });
    assert.equal(await actions.locator('a[href="/notifications"]').count(), 1);
    assert.equal(await actions.locator('a[href="/forgot-password"]').count(), 1);
    const roleTarget = { ADMINISTRATOR: "/admin/students", COORDINATOR: "/coordinator/students", ADVISOR: "/advising/students?advisor=me", STUDENT: "/my/schedule" }[role];
    assert.equal(await actions.locator(`a[href="${roleTarget}"]`).count(), 1);
    if (role === "STUDENT") {
      await page.getByRole("region", { name: "Calendar connection" }).waitFor();
      const panels = page.locator(".profile-panel");
      assert.equal(await panels.count(), 3);
      const [account, actions, details] = await Promise.all([panels.nth(0).boundingBox(), page.locator(".profile-actions-panel").boundingBox(), panels.nth(1).boundingBox()]);
      const between = details.y - Math.max(account.y + account.height, actions.y + actions.height);
      assert.ok(between >= 12 && between <= 20, `Profile section gap ${between}px`);
    }
    await noOverflow(page);
    await sharedCanvas(page);
    if (role === "ADMINISTRATOR") await page.screenshot({ path: fileURLToPath(new URL("profile-administrator-light.png", captures)) });
  });

  await check("Profile has an intentional compact desktop layout, readable mobile/dark details and a working password recovery link", async () => {
    const desktop = await actor("ADMINISTRATOR", { theme: "dark" });
    await visit(desktop, "/my/profile", ".profile-workspace");
    const account = await desktop.locator(".profile-account-panel").boundingBox();
    const content = await desktop.locator(".profile-workspace").boundingBox();
    assert.ok(account.width < content.width * .7, "Three account fields do not stretch across the full workspace");
    await desktop.getByRole("navigation", { name: "Account and workspace actions" }).locator('a[href="/forgot-password"]').click();
    await desktop.getByRole("button", { name: "Send reset code", exact: true }).waitFor();
    assert.equal(new URL(desktop.url()).pathname, "/forgot-password");
    const mobile = await actor("STUDENT", { studentType: "ADVISING", theme: "dark", viewport: { width: 390, height: 844 } });
    await visit(mobile, "/my/profile", ".profile-student-panel");
    await mobile.getByRole("region", { name: "Calendar connection" }).waitFor();
    assert.equal(await mobile.locator(".profile-account-actions a").count(), 3);
    assert.equal(await mobile.locator(".profile-student-panel .profile-field").count(), 8);
    await noOverflow(mobile);
    await mobile.screenshot({ path: fileURLToPath(new URL("profile-student-mobile-dark.png", captures)), fullPage: true });
  });
  await check("Profile read failure keeps its existing Retry and restores account details without invented fallback data", async () => {
    const options = { profileError: true };
    const page = await actor("ADMINISTRATOR", options);
    await visit(page, "/my/profile", '[role="alert"]');
    await page.getByRole("alert").filter({ hasText: "Profile temporarily unavailable." }).waitFor();
    assert.equal(await page.locator(".profile-workspace").count(), 0);
    options.profileError = false;
    await page.getByRole("button", { name: "Try again", exact: true }).click();
    await page.locator(".profile-account-panel").waitFor();
    assert.equal(await page.locator(".profile-field").getByText("Density Reviewer", { exact: true }).count(), 1);
  });

  const advisor = await actor("ADVISOR");
  await check("Advisor plan columns share a compact start without nested legacy panel margins", async () => {
    await visit(advisor, "/advising/graduation-plans", ".advisor-plans-table tbody tr");
    const panels = advisor.locator(".advisor-plans-grid > .admin-panel");
    const [a, b] = await Promise.all([panels.nth(0).boundingBox(), panels.nth(1).boundingBox()]);
    assert.ok(Math.abs(a.y - b.y) < 1, "Both columns align");
    const spacing = await gap(advisor.locator(".page-heading-frame"), panels.first());
    assert.ok(spacing >= 12 && spacing <= 20, `Heading/columns gap ${spacing}px`);
    await advisor.getByRole("button", { name: `Delete draft for ${student.fullName}` }).click();
    const dialog = advisor.getByRole("alertdialog"); await dialog.waitFor();
    assert.ok(await dialog.getByRole("button", { name: "Delete draft", exact: true }).isVisible());
    await advisor.keyboard.press("Escape"); await dialog.waitFor({ state: "detached" });
    await noOverflow(advisor);
  });
  const coordinator = await actor("COORDINATOR");
  await check("Coordinator submitted plans retain one toolbar-to-results gap and usable filters", async () => {
    await visit(coordinator, "/coordinator/graduation-plans", ".coordinator-graduation-table tbody tr");
    const spacing = await gap(coordinator.locator(".directory-search-toolbar"), coordinator.locator(".coordinator-submitted-panel"));
    assert.ok(spacing >= 12 && spacing <= 20, `Toolbar/results gap ${spacing}px`);
    await coordinator.locator(".filter-trigger").click();
    await coordinator.getByLabel("Submitted from", { exact: true }).fill("2026-11-01");
    await coordinator.getByRole("button", { name: "Done", exact: true }).click();
    await coordinator.getByRole("link", { name: "Details", exact: true }).waitFor();
    assert.equal(new URL(coordinator.url()).searchParams.get("submittedFrom"), "2026-11-01");
    await noOverflow(coordinator);
    await coordinator.screenshot({ path: fileURLToPath(new URL("coordinator-plans-light.png", captures)) });
  });

  const studentPage = await actor("STUDENT");
  await check("Accepted plan and exit-exam records use compact gaps without hiding real details", async () => {
    for (const [path, list, article] of [["/my/graduation-plans", ".graduation-plans-list", ".graduation-plan"], ["/my/exit-exam-requests", ".exit-exam-requests-list", ".exit-exam-request"]]) {
      await visit(studentPage, path, article);
      const spacing = await gap(studentPage.locator(".page-heading-frame"), studentPage.locator(list));
      assert.ok(spacing >= 12 && spacing <= 20, `Heading/list gap ${spacing}px`);
      const records = studentPage.locator(article); assert.equal(await records.count(), 2);
      const between = await gap(records.nth(0), records.nth(1));
      assert.ok(between >= 12 && between <= 20, `Record gap ${between}px`);
      await studentPage.getByText("CSEN 701", { exact: true }).first().waitFor();
      await noOverflow(studentPage);
    }
  });
  await check("Student plan and exit-exam pages use one mobile gutter in light and dark", async () => {
    await studentPage.setViewportSize({ width: 390, height: 844 });
    for (const path of ["/my/graduation-plans", "/my/exit-exam-requests"]) {
      await visit(studentPage, path, path.includes("graduation") ? ".graduation-plan" : ".exit-exam-request");
      await oneGutter(studentPage);
    }
    await studentPage.getByRole("button", { name: "Switch to dark mode", exact: true }).click();
    await oneGutter(studentPage);
    await studentPage.screenshot({ path: fileURLToPath(new URL("student-exit-exams-mobile-dark.png", captures)), fullPage: true });
  });
  await check("Empty accepted-plan and exit-exam states remain explicit and compact", async () => {
    state.plansEmpty = true; state.exitsEmpty = true;
    await visit(studentPage, "/my/graduation-plans", ".graduation-plans-list .admin-panel");
    await studentPage.getByText("No accepted graduation plan is available yet.", { exact: false }).waitFor();
    await visit(studentPage, "/my/exit-exam-requests", ".exit-exam-requests-list .admin-panel");
    await studentPage.getByText("No exit-exam requests have been submitted for you yet.", { exact: true }).waitFor();
    await noOverflow(studentPage);
    state.plansEmpty = false; state.exitsEmpty = false;
  });

  for (const role of ["ADMINISTRATOR", "COORDINATOR"]) await check(`${role} financial table uses full mobile content width and keeps local table scrolling`, async () => {
    const page = await actor(role, { viewport: { width: 390, height: 844 } });
    await visit(page, "/financial-records", ".financial-records-table tbody tr");
    await oneGutter(page);
    const localScroll = await page.locator(".financial-table-scroll").evaluate(element => element.scrollWidth > element.clientWidth);
    assert.ok(localScroll, "Narrow viewport retains every table column through local scrolling");
    assert.equal(await page.getByRole("link", { name: "Details for DENSITY-PAY-1", exact: true }).getAttribute("href"), `/financial-records/${recordId}`);
    const spacing = await gap(page.locator(".financial-search-panel"), page.locator(".admin-content > section.admin-panel"));
    assert.ok(spacing >= 12 && spacing <= 20, `Search/table gap ${spacing}px`);
  });
  await check("Student payments use one mobile gutter and keyboard tabs still expose deferred charges", async () => {
    await visit(studentPage, "/my/payment-history", ".payment-history-table-scroll tbody tr");
    await oneGutter(studentPage);
    await studentPage.getByRole("tab", { name: /^Extra-hours payments/ }).focus();
    await studentPage.keyboard.press("ArrowRight");
    await studentPage.getByText("Pending installment creation", { exact: true }).waitFor();
    assert.equal(await studentPage.getByRole("tab", { name: /^Deferred charges/ }).getAttribute("aria-selected"), "true");
    await oneGutter(studentPage);
    await studentPage.screenshot({ path: fileURLToPath(new URL("student-payments-mobile-light.png", captures)), fullPage: true });
  });
  await check("Receipt retains readable document width and a compact explicit-return heading gap", async () => {
    await studentPage.setViewportSize({ width: 1366, height: 900 });
    await visit(studentPage, `/my/extra-hours-requests/${requestId}/receipt`, ".extra-hours-receipt-card");
    const spacing = await gap(studentPage.locator(".page-heading-frame"), studentPage.locator(".extra-hours-receipt-card"));
    assert.ok(spacing >= 12 && spacing <= 20, `Heading/receipt gap ${spacing}px`);
    assert.ok((await studentPage.locator(".extra-hours-receipt-card").boundingBox()).width <= 901);
    assert.equal(await studentPage.locator(".page-back-button").getAttribute("href"), "/my/extra-hours-requests");
    await studentPage.setViewportSize({ width: 390, height: 844 });
    await noOverflow(studentPage);
    await studentPage.getByText("DENSITY-PAY-1", { exact: true }).waitFor();
  });
  await check("Administrator empty catalogue and terms states avoid fixed oversized empty cards", async () => {
    const page = await actor("ADMINISTRATOR");
    for (const path of ["/admin/terms", "/courses"]) {
      await visit(page, path, ".empty-state");
      const box = await page.locator(".empty-state").boundingBox();
      assert.ok(box.height >= 100 && box.height < 170, `Empty state height ${box.height}px`);
      await noOverflow(page);
    }
  });
  for (const theme of ["light", "dark"]) await check(`Full-HD ${theme} default, wide, catalogue, terms and Home share one full working canvas`, async () => {
    const page = await actor("ADMINISTRATOR", { theme });
    for (const [path, ready, canvas] of [
      ["/my/profile", ".profile-account-panel", ".admin-content"],
      ["/financial-records", ".financial-records-table tbody tr", ".admin-content"],
      ["/admin/terms", ".academic-terms-page .empty-state", ".academic-terms-page"],
      ["/courses", ".course-catalogue-page .empty-state", ".course-catalogue-page"],
      ["/home", ".admin-overview-table tbody tr", ".admin-overview"],
    ]) {
      await visit(page, path, ready); await sharedCanvas(page, canvas);
      if (path === "/financial-records") await page.screenshot({ path: fileURLToPath(new URL(`full-width-finance-1920-${theme}.png`, captures)) });
    }
  });
  await check("Mobile default, wide, catalogue, terms and Home retain matching16px gutters", async () => {
    const page = await actor("ADMINISTRATOR", { viewport: { width: 390, height: 844 } });
    for (const [path, ready, canvas] of [
      ["/my/profile", ".profile-account-panel", ".admin-content"],
      ["/financial-records", ".financial-records-table tbody tr", ".admin-content"],
      ["/admin/terms", ".academic-terms-page .empty-state", ".academic-terms-page"],
      ["/courses", ".course-catalogue-page .empty-state", ".course-catalogue-page"],
      ["/home", ".admin-overview-table tbody tr", ".admin-overview"],
    ]) { await visit(page, path, ready); await sharedCanvas(page, canvas); }
  });
  await check("Coordinator, Advisor and Student Home use the same full-HD canvas and gutter", async () => {
    for (const role of ["COORDINATOR", "ADVISOR", "STUDENT"]) {
      const page = await actor(role);
      const staff = role !== "STUDENT";
      await visit(page, "/home", staff ? ".staff-home-table tbody tr" : ".student-home-workspace");
      await sharedCanvas(page, staff ? ".role-home-overview" : ".admin-content");
    }
  });
  await check("Density routes produce no unhandled exceptions, API mutations or invented endpoints", async () => {
    assert.deepEqual(errors, []); assert.deepEqual(consoleErrors, []); assert.deepEqual(unexpected, []);
  });
  await writeFile(evidence, JSON.stringify({ passed: results.length, results, measuredLayouts, errors, consoleErrors, unexpected, api: "isolated contract-shaped fixtures only", database: "not used", scope: "representative density browser checks, not every route visually verified" }, null, 2));
  console.log(`${results.length} workspace density UI checks passed.`);
} finally {
  await Promise.all(contexts.map(context => context.close()));
  await browser?.close(); await vite.close();
}
