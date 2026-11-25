import assert from "node:assert/strict";
import { createServer } from "vite";
import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";

// Delay every API response, then fail it: skeletons/spinners must animate and
// stop on failure. All requests are intercepted; no database or emails are used.
const server = await createServer({ cacheDir: "node_modules/.vite-loading-states", logLevel: "error", server: { host: "127.0.0.1", port: 0 } });
await server.listen();
let browser;
try {
  browser = await chromium.launch({ channel: "msedge", headless: true });
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  const cases = [
    ["ADMINISTRATOR", "/admin/terms"],
    ["ADMINISTRATOR", "/courses"],
    ["ADMINISTRATOR", "/admin/course-offerings"],
    ["ADMINISTRATOR", "/admin/course-offerings/new"],
    ["ADMINISTRATOR", "/admin/course-offerings/aaaaaaaaaaaaaaaaaaaaaaaa/edit"],
    ["ADMINISTRATOR", "/admin/course-offerings/aaaaaaaaaaaaaaaaaaaaaaaa"],
    ["ADMINISTRATOR", "/admin/bachelor-projects"],
    ["ADMINISTRATOR", "/admin/bachelor-offerings"],
    ["ADMINISTRATOR", "/admin/students"],
    ["ADVISOR", "/home"],
    ["ADVISOR", "/advising/students"],
    ["ADVISOR", "/advising/students/61-00001"],
    ["ADVISOR", "/advising/students/61-00001/extra-hours-requests/history"],
    ["ADVISOR", "/advising/students/61-00001/graduation-plan"],
    ["ADVISOR", "/advising/graduation-plans"],
    ["COORDINATOR", "/home"],
    ["COORDINATOR", "/coordinator/graduation-plans"],
    ["COORDINATOR", "/coordinator/graduation-plans/aaaaaaaaaaaaaaaaaaaaaaaa"],
    ["COORDINATOR", "/coordinator/extra-hours-requests"],
    ["COORDINATOR", "/coordinator/mandatory-course-removal-requests"],
    ["COORDINATOR", "/coordinator/standard-schedules"],
    ["COORDINATOR", "/coordinator/standard-schedules/new"],
    ["COORDINATOR", "/coordinator/pending-work"],
    ["COORDINATOR", "/coordinator/schedule-history"],
    ["COORDINATOR", "/schedule-history"],
    ["COORDINATOR", "/advising/slot-change-requests"],
    ["COORDINATOR", "/financial-records"],
    ["COORDINATOR", "/financial-records/aaaaaaaaaaaaaaaaaaaaaaaa"],
    ["STUDENT", "/home", "NORMAL"],
    ["STUDENT", "/home", "ADVISING"],
    ["STUDENT", "/notifications"],
    ["STUDENT", "/my/profile"],
    ["STUDENT", "/my/academic-history"],
    ["STUDENT", "/my/wallet"],
    ["STUDENT", "/my/payment-history"],
    ["STUDENT", "/my/graduation-plans-and-exit-exams"],
    ["STUDENT", "/my/extra-hours-requests"],
    ["STUDENT", "/my/extra-hours-requests/history"],
    ["STUDENT", "/my/extra-hours-requests/aaaaaaaaaaaaaaaaaaaaaaaa/receipt"],
    ["STUDENT", "/my/scheduling-preferences"],
    ["STUDENT", "/my/schedule"],
    ["STUDENT", "/my/slot-change-requests"],
    ["STUDENT", "/schedule/swap-groups", "NORMAL"],
    ["STUDENT", "/schedule/swap-requests", "NORMAL"],
    ["ADMINISTRATOR", "/admin/course-offerings", "ADVISING", 390],
    ["ADMINISTRATOR", "/admin/students", "ADVISING", 390],
    ["STUDENT", "/my/profile", "ADVISING", 390],
    ["STUDENT", "/my/schedule", "ADVISING", 390],
    ["STUDENT", "/courses", "ADVISING", 390],
    ["STUDENT", "/my/graduation-plans-and-exit-exams", "ADVISING", 390],
  ];
  for (const [role, route, studentType = "ADVISING", width = 1440] of cases) {
    const context = await browser.newContext({ viewport: { width, height: 900 } });
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.addInitScript(({ role, studentType }) => {
      localStorage.setItem("gucToken", "fixture");
      localStorage.setItem("gucUser", JSON.stringify({ id: "a".repeat(24), role, studentType, fullName: "Test User" }));
    }, { role, studentType });
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    await page.route("https://fonts.googleapis.com/**", r => r.fulfill({ contentType: "text/css", body: "" }));
    await page.route("http://localhost:5000/api/**", async r => {
      const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
      if (r.request().method() === "OPTIONS") return r.fulfill({ status: 204, headers });
      await gate;
      await r.fulfill({ status: 503, headers, json: { message: "Test data unavailable." } }).catch(() => {});
    });
    try {
      await page.goto(origin + route);
      const indicator = page.locator(".skeleton-block:visible, .loading-indicator:visible").first();
      await indicator.waitFor();
      const style = await indicator.evaluate(el => ({ skeleton: el.classList.contains("skeleton-block"), animation: getComputedStyle(el, el.classList.contains("skeleton-block") ? null : "::before").animationName }));
      assert.equal(style.animation, style.skeleton ? "skeleton-pulse" : "loading-spin", route);
      assert(await page.getByRole("status").filter({ hasText: /loading|fetch|wait|refresh/i }).count() > 0, route);
      const spinner = page.locator(".loading-indicator:visible").first();
      await spinner.waitFor();
      assert.equal(await spinner.evaluate(el => getComputedStyle(el, "::before").animationName), "loading-spin", route);
      assert(await page.locator(".skeleton-block:visible").count() > 0, `${route} shows skeletons and the spinner together`);
      if (route === "/my/profile") {
        assert.equal(await page.locator(".content-skeleton-profile .profile-field").count(), 11);
        assert.equal(await page.getByRole("button", { name: "Close profile" }).isEnabled(), true);
      }
      if (route === "/admin/course-offerings") {
        assert.deepEqual(await page.locator(".skeleton-table th").allTextContents(), ["Course", "Academic term", "Status", "Instructors", "Eligible groups", "Capacity", "Available slots", "Actions"]);
        assert.equal(await page.locator(".skeleton-table-row").count(), 5);
        const widths = await page.locator(".skeleton-table th").evaluateAll(headers => headers.map(header => header.getBoundingClientRect().width));
        assert(widths.every(value => value >= 70), "Table skeleton columns must not collapse");
      }
      if (route === "/my/schedule") {
        assert.equal(await page.locator(".content-skeleton-timetable .student-home-timetable tbody tr").count(), 5);
        assert.equal(await page.locator(".content-skeleton-timetable button").count(), 0);
      }
      if (["/admin/course-offerings", "/my/profile", "/my/schedule", "/home"].includes(route)) {
        await mkdir("../docs/screenshots/skeletons", { recursive: true });
        await page.screenshot({ path: `../docs/screenshots/skeletons/${role.toLowerCase()}-${route.replaceAll("/", "-")}-${studentType.toLowerCase()}-${width}.png`, fullPage: true });
      }
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${route} contains its loading layout at ${width}px`);
      release();
      await page.waitForFunction(() => ![...document.querySelectorAll(".loading-indicator, .skeleton-block")].some(el => el.getClientRects().length));
      assert.deepEqual(errors, [], route);
      console.log(`PASS ${role} ${route}: skeleton + spinning circle + message, then stops on error`);
    } catch (error) {
      console.error(role, route, errors, await page.locator("body").innerText());
      throw error;
    } finally {
      release();
      await context.close();
    }
  }
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
  const page = await context.newPage();
  await page.addInitScript(() => {
    localStorage.setItem("gucToken", "fixture");
    localStorage.setItem("gucUser", JSON.stringify({ id: "a".repeat(24), role: "STUDENT", studentType: "ADVISING" }));
  });
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route("https://fonts.googleapis.com/**", r => r.fulfill({ contentType: "text/css", body: "" }));
  await page.route("http://localhost:5000/api/**", async r => {
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
    if (r.request().method() === "OPTIONS") return r.fulfill({ status: 204, headers });
    await gate;
    return r.fulfill({ headers, json: { notifications: [] } });
  });
  await page.goto(origin + "/notifications");
  const indicator = page.locator(".skeleton-block:visible").first();
  await indicator.waitFor();
  assert.equal(await indicator.evaluate(el => getComputedStyle(el).animationName), "none");
  assert.equal(await page.locator(".loading-indicator:visible").evaluate(el => getComputedStyle(el, "::before").animationName), "none");
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  release();
  await page.getByText("You have no notifications yet.", { exact: true }).waitFor();
  assert.equal(await page.locator(".loading-indicator:visible, .skeleton-block:visible").count(), 0);
  console.log("PASS mobile + reduced motion + successful empty response: loading ends and empty state appears");
  await context.close();
} finally {
  await browser?.close();
  await server.close();
}
