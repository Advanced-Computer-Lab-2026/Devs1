import assert from "node:assert/strict";
import { checkPaginationLayout } from "./paginationLayoutChecks.mjs";
import { createServer } from "vite";
import { chromium } from "playwright";

const server = await createServer({ server: { host: "127.0.0.1", port: 0 }, logLevel: "error" });
await server.listen();
let browser;
let planMode = "success", exitMode = "success";
const calls = [];
const courses = [
  { courseId: "course1", code: "CSEN 301", name: "Algorithms", creditHours: 1.5, viaExitExam: false },
  { courseId: "course2", code: "DMET 904", name: "Advanced Media Lab", creditHours: 0, viaExitExam: true },
];
const plans = Array.from({ length: 12 }, (_, index) => ({
  id: `plan${index}`, acceptedAt: "2026-11-21T09:00:00.000Z", detailsAvailable: index !== 1,
  message: index === 1 ? "This accepted plan's details are unavailable." : "", coordinatorNote: index === 0 ? "Exit exam accepted." : "",
  totalCreditHours: index === 1 ? null : 1.5,
  terms: index === 1 ? [] : ["SPRING", "SUMMER", "WINTER"].map((season, termIndex) => ({
    academicTerm: { id: `term${termIndex}`, season, academicYear: termIndex === 2 ? "2027/2028" : "2026/2027" },
    totalCreditHours: termIndex === 0 ? 1.5 : 0, courses: termIndex === 0 ? courses : [],
  })),
}));
const requests = Array.from({ length: 25 }, (_, index) => ({
  id: `exit${index}`, status: ["PENDING", "APPROVED", "REJECTED", null][index % 4],
  course: index === 2 ? null : { id: `course${index}`, code: `DMET ${904 + index}`, name: `Advanced Media Lab ${index + 1}` },
  responseNote: index === 1 ? "Coordinator note.\n" + "Detailed response. ".repeat(80) : "",
  submittedAt: "2026-11-20T09:00:00.000Z", decidedAt: index % 4 === 0 ? null : "2026-11-21T10:00:00.000Z",
}));
try {
  browser = await chromium.launch({ channel: "msedge", headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = []; page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => {
    localStorage.setItem("gucToken", "isolated-student-test");
    localStorage.setItem("gucUser", JSON.stringify({ id: "student1", role: "STUDENT", studentType: "ADVISING", fullName: "Test Student" }));
  });
  await page.route("http://localhost:5000/**", async (route) => {
    const request = route.request(), url = new URL(request.url());
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    assert.equal(request.method(), "GET");
    const isPlan = url.pathname.endsWith("/me/graduation-plans");
    if (!isPlan && !url.pathname.endsWith("/me/exit-exam-requests")) return route.fulfill({ status: 404, headers, json: { message: "Unexpected endpoint" } });
    const mode = isPlan ? planMode : exitMode;
    const requestedPage = Number(url.searchParams.get("page")), limit = Number(url.searchParams.get("limit"));
    calls.push({ source: isPlan ? "plans" : "exams", page: requestedPage, limit });
    if (mode === "error" || mode === "forbidden") return route.fulfill({ status: mode === "error" ? 500 : 403, headers,
      json: { message: isPlan ? "Plans unavailable" : "Exit-exam requests unavailable" } });
    if (mode === "loading") await new Promise((resolve) => setTimeout(resolve, 1200));
    const items = mode === "empty" ? [] : mode === "shrunk" ? (isPlan ? plans : requests).slice(0, 7) : isPlan ? plans : requests;
    let rows = items.slice((requestedPage - 1) * limit, requestedPage * limit);
    if (mode === "invalid") rows = rows.map((item) => isPlan ? { ...item, totalCreditHours: -1 } : { ...item, status: "UNKNOWN" });
    if (mode === "duplicate") rows = rows.map(() => rows[0]);
    return route.fulfill({ headers, json: { [isPlan ? "plans" : "requests"]: rows,
      pagination: { page: requestedPage, limit, total: items.length, totalPages: Math.ceil(items.length / limit) } } });
  });
  const base = `http://127.0.0.1:${server.httpServer.address().port}`;
  await page.goto(`${base}/my/academic-history`);
  const referenceHome = page.getByRole('link', { name: 'Home', exact: true });
  await referenceHome.waitFor();
  const controlSkin = (element) => {
    const style = getComputedStyle(element);
    return { radius: style.borderRadius, padding: style.padding, font: style.fontSize, weight: style.fontWeight, transition: style.transitionDuration };
  };
  const referenceSkin = await referenceHome.evaluate(controlSkin);
  const referenceCurve = await page.locator('.advisor-plans-home-cutout').first().evaluate(element=>getComputedStyle(element,'::after').width);
  await referenceHome.hover(); await page.waitForTimeout(180);
  const referenceHover = await referenceHome.evaluate(element=>({transform:getComputedStyle(element).transform,color:getComputedStyle(element).color}));
  await page.mouse.move(0,0);
  const left = page.locator(".student-graduation-column"), right = page.locator(".student-exit-exam-column");
  const planCards = left.locator(".student-graduation-plan-card"), examCards = right.locator(".student-exit-exam-card");
  const refreshBoth = page.getByRole("button", { name: "Refresh both", exact: true });
  const planNav = left.getByRole("navigation", { name: "Graduation plan pages" });
  const examNav = right.getByRole("navigation", { name: "Exit-exam request pages" });
  await page.goto(`${base}/my/graduation-plans-and-exit-exams`);
  await planCards.first().waitFor(); await examCards.first().waitFor();
  assert.equal(await refreshBoth.count(), 1);
  assert.equal(await page.getByRole("heading", { name: "Graduation plan & exit exam", exact: true }).count(), 0);
  assert.equal(await refreshBoth.evaluate((element) => getComputedStyle(element).backgroundColor), "rgb(8, 127, 140)");
  assert.equal(await page.locator('.student-academic-header-slot.is-home a').getAttribute('href'), '/home');
  assert.equal(await page.locator('.student-academic-header-slot.is-refresh button').count(), 1);
  assert.equal(await page.locator('.student-academic-shared-header').count(), 0);
  assert.equal(await left.locator('.student-academic-header-slot.is-home').count(), 1);
  assert.equal(await right.locator('.student-academic-header-slot.is-refresh').count(), 1);
  const homeBounds = await page.getByRole('link', { name: 'Home', exact: true }).boundingBox();
  const refreshBounds = await refreshBoth.boundingBox();
  assert(Math.abs(homeBounds.y - refreshBounds.y) < 1, 'Controls should align at the top of their separate containers');
  assert(homeBounds.height <= 38 && refreshBounds.height <= 38);
  const homeLink = page.getByRole('link', { name: 'Home', exact: true });
  await homeLink.hover();
  await page.waitForTimeout(180);
  assert.deepEqual(await homeLink.evaluate(controlSkin), referenceSkin);
  assert.deepEqual(await homeLink.evaluate(element=>({transform:getComputedStyle(element).transform,color:getComputedStyle(element).color})), referenceHover);
  assert.equal(await left.locator('.student-academic-header-cutout').evaluate(element=>getComputedStyle(element,'::after').width), referenceCurve);
  assert(await homeLink.evaluate((element) => {
    const bounds = element.getBoundingClientRect();
    return document.elementFromPoint(bounds.left + 2, bounds.top + bounds.height / 2)?.closest('a') === element;
  }), 'The left edge of Home must remain visible and clickable');
  await page.mouse.move(0, 0);

  const beforeRefresh = calls.length;
  const refreshed = Promise.all([
    page.waitForResponse((response) => response.url().includes('/me/graduation-plans') && response.request().method() === 'GET'),
    page.waitForResponse((response) => response.url().includes('/me/exit-exam-requests') && response.request().method() === 'GET'),
  ]);
  await refreshBoth.click(); await refreshed;
  await planCards.first().waitFor(); await examCards.first().waitFor();
  assert.equal(calls.length, beforeRefresh + 2);
  console.log('PASS one teal Refresh control reloads both columns and controls sit in header cutouts');
  assert.equal(await page.getByRole("table").count(), 0);
  assert.equal(await planCards.count(), 10); assert.equal(await examCards.count(), 10);
  const firstPlan = planCards.first();
  assert.equal(await firstPlan.locator(".graduation-builder-term").count(), 3);
  assert.deepEqual(await firstPlan.locator(".graduation-course-card strong").allTextContents(), ["CSEN 301", "DMET 904"]);
  await firstPlan.getByText("1.5 planned credit hours", { exact: true }).waitFor();
  await firstPlan.getByText("Exit exam", { exact: true }).waitFor();
  const methodBadge = await firstPlan.locator('.student-plan-exit-method').boundingBox();
  assert(methodBadge.width > 45 && methodBadge.height < 30, 'Completion method must fit on one line');
  await firstPlan.getByText("Exit exam accepted.", { exact: true }).waitFor();
  await planCards.nth(1).getByRole("alert").waitFor();
  assert.equal(await examCards.nth(1).locator(".student-exit-exam-response p").textContent(), requests[1].responseNote);
  await examCards.nth(2).getByText("Course unavailable", { exact: true }).waitFor();
  await examCards.nth(3).getByText("Status unavailable", { exact: true }).waitFor();
  console.log("PASS shared card view, season grid, precise credits, completion method, coordinator notes and full exit-exam details");

  for (const [width, height] of [[1440, 900], [1280, 600], [768, 600], [390, 844]]) {
    await page.setViewportSize({ width, height });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    const a = await left.boundingBox(), b = await right.boundingBox();
    if (width > 850) {
      assert(a.x < b.x && a.width > b.width && Math.abs(a.y - b.y) < 1);
      assert(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight));
    } else assert(b.y >= a.y + a.height);
    await checkPaginationLayout(page, planNav, { viewportBottom: width > 850 });
    await checkPaginationLayout(page, examNav, { viewportBottom: width > 850 });
    if (process.argv.includes("--screenshots") && width === 1440) await page.screenshot({ path: "../.tmp-academic-plans-desktop.png" });
    if (process.argv.includes("--screenshots") && width === 390) await page.screenshot({ path: "../.tmp-academic-plans-mobile.png", fullPage: true });
  }
  console.log("PASS wider graduation column, right-side exam cards, independent scrolling and stacked mobile layout");
  for (const size of [25, 50, 10]) {
    await planNav.getByRole("combobox", { name: "Rows per page" }).selectOption(String(size));
    await page.waitForFunction(count => document.querySelectorAll('.student-graduation-plan-card').length === count, Math.min(size, plans.length));
    await examNav.getByRole("combobox", { name: "Rows per page" }).selectOption(String(size));
    await page.waitForFunction(count => document.querySelectorAll('.student-exit-exam-card').length === count, Math.min(size, requests.length));
  }

  await examNav.getByRole("button", { name: "Next", exact: true }).click();
  await right.locator('[data-request-id="exit10"]').waitFor();
  assert.equal(await planCards.first().getByRole("heading").textContent(), "Accepted plan 1");
  await planNav.getByRole("button", { name: "Next", exact: true }).click();
  await planCards.first().getByRole("heading", { name: "Accepted plan 11", exact: true }).waitFor();
  assert.equal(await planCards.count(), 2);
  await examNav.getByRole("button", { name: "Next", exact: true }).click(); await right.locator('[data-request-id="exit20"]').waitFor();
  assert.equal(await examCards.count(), 5);
  exitMode = "shrunk"; await refreshBoth.click();
  await right.locator('[data-request-id="exit0"]').waitFor(); assert.equal(await examCards.count(), 7);
  planMode = "shrunk"; await refreshBoth.click();
  await planCards.first().getByRole("heading", { name: "Accepted plan 1", exact: true }).waitFor(); assert.equal(await planCards.count(), 7);
  console.log("PASS independent server pagination, final-page counts and concurrent last-page recovery in both columns");

  for (const mode of ["error", "invalid", "duplicate", "forbidden"]) {
    planMode = mode; exitMode = "success"; await page.goto(`${base}/my/graduation-plans-and-exit-exams`);
    await left.getByRole("alert").waitFor(); await examCards.first().waitFor();
    assert.equal(await planCards.count(), 0);
    planMode = "success"; await left.getByRole("button", { name: "Try again", exact: true }).click(); await planCards.first().waitFor();
    exitMode = mode; await refreshBoth.click();
    await right.getByRole("alert").waitFor(); assert.equal(await examCards.count(), 0); await planCards.first().waitFor(); assert.equal(await planCards.count(), 10);
    exitMode = "success"; await right.getByRole("button", { name: "Try again", exact: true }).click(); await examCards.first().waitFor();
  }
  planMode = "empty"; exitMode = "empty"; await page.reload();
  await left.getByText("No accepted graduation plan is available yet. Your plan will appear here after Coordinator acceptance.", { exact: true }).waitFor();
  await right.getByText("No exit-exam requests have been submitted for you yet.", { exact: true }).waitFor();
  planMode = "loading"; exitMode = "loading";
  await refreshBoth.click();
  await left.getByRole("status").waitFor(); await right.getByRole("status").waitFor();
  await planCards.first().waitFor(); await examCards.first().waitFor();
  assert(calls.every((call) => [10, 25, 50].includes(call.limit) && call.page >= 1));
  for (const source of ["plans", "exams"]) {
    const sizes = new Set(calls.filter(call => call.source === source).map(call => call.limit));
    // Each independent column sends the selected page size to the existing API.
    assert.deepEqual([...sizes].sort((a, b) => a - b), [10, 25, 50]);
  }
  const anonymousPage = await browser.newPage();
  for (const oldPath of ["/my/graduation-plans", "/my/exit-exam-requests"]) {
    await anonymousPage.goto(`${base}${oldPath}`);
    await anonymousPage.waitForURL(`${base}/login`);
    assert.equal(await anonymousPage.locator(".student-academic-page").count(), 0);
  }
  await anonymousPage.close();
  assert.deepEqual(errors, []);
  console.log("PASS independent error recovery, invalid/duplicate response rejection, forbidden/empty/loading states at the combined page URL");
} finally { await browser?.close(); await server.close(); }
