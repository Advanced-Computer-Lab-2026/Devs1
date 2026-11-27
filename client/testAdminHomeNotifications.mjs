import assert from "node:assert/strict";
import { createServer } from "vite";
import { chromium } from "playwright";
import os from "node:os";
import path from "node:path";

const server = await createServer({ logLevel: "error", server: { host: "127.0.0.1", port: 0 } });
await server.listen();
let browser;
try {
  browser = await chromium.launch({ channel: "msedge", headless: true });
  const page = await browser.newPage();
  await page.emulateMedia({ reducedMotion: "reduce" });
  page.setDefaultTimeout(6000);
  page.setDefaultNavigationTimeout(30000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  let release;
  let pending;
  let overviewMode = "normal";
  const day = 24 * 60 * 60 * 1000;
  const dateOffset = (days) => new Date(Date.now() + day * days).toISOString();
  await page.route("https://fonts.googleapis.com/**", (route) => route.fulfill({ body: "" }));
  await page.route("http://localhost:5000/api/**", async (route) => {
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const pathname = new URL(route.request().url()).pathname;
    if (pathname === "/api/notifications") {
      await pending;
      return route.fulfill({ headers, json: { notifications: Array.from({ length: 40 }, (_, index) => ({
        _id: String(index), title: `Activity ${index}`, message: "A managed record was updated. Review its current details.", isRead: false,
      })) } });
    }
    if (["/api/academic-terms", "/api/financial-records/adjustment-counts"].includes(pathname) && overviewMode === "error") {
      return route.fulfill({ headers, status: 503, json: { message: "Temporarily unavailable" } });
    }
    if (pathname === "/api/academic-terms") return route.fulfill({ headers, json: { terms: overviewMode === "empty" ? [] : [
      { _id: "current", season: "WINTER", academicYear: "2026/2027", termStartDate: dateOffset(-10), termEndDate: dateOffset(10), advisingDeadline: dateOffset(3) },
      { _id: "upcoming", season: "SPRING", academicYear: "2026/2027", termStartDate: dateOffset(15), termEndDate: dateOffset(90), registrationStartDate: dateOffset(4), registrationEndDate: dateOffset(6), advisingStartDate: dateOffset(7), advisingDeadline: dateOffset(14) },
    ] } });
    if (pathname === "/api/catalogue/courses") return route.fulfill({ headers, json: { courses: [
      { id: "demo-course", code: "CSEN 500", name: "Sample course", offeringSeasons: ["SPRING"] },
    ] } });
    if (pathname === "/api/catalogue/terms") return route.fulfill({ headers, json: { terms: [
      { id: "upcoming", season: "SPRING", academicYear: "2026/2027" },
    ] } });
    if (pathname === "/api/course-offerings") return route.fulfill({ headers, json: {
      offerings: new URL(route.request().url()).searchParams.get("academicTerm") === "current" ? [{
        id: 3, courseDetails: { code: "CSEN 503", name: "Current term course" }, publicationStatus: "PUBLISHED",
        curriculumWarnings: ["Review current timetable slots"],
      }] : ["DRAFT", "UNPUBLISHED", "PUBLISHED"].map((publicationStatus, id) => ({
        id, publicationStatus, instructors: [], eligibleGroups: [], groups: [],
        courseDetails: { code: `CSEN 50${id}`, name: "Sample course" },
        curriculumWarnings: id === 0 ? ["Missing required lecture slots"] : [],
      })),
    } });
    if (pathname === "/api/course-offerings/0") return route.fulfill({ headers, json: { offering: {
      id: "0", course: "demo-course", academicTerm: "upcoming", publicationStatus: "DRAFT",
      courseDetails: { code: "CSEN 500", name: "Sample course" }, instructors: [], eligibleGroups: [], groups: [],
    } } });
    if (pathname === "/api/financial-records/adjustment-counts") return route.fulfill({ headers, json: {
      refunds: overviewMode === "empty" ? 0 : 3, deferredCancellations: overviewMode === "empty" ? 0 : 2,
    } });
    if (pathname === "/api/schedule-activities") return route.fulfill({ headers, json: { activities: [
      { action: "PROCESSED", occurredAt: dateOffset(-1) },
      { action: "REOPENED", occurredAt: dateOffset(-2) },
      { action: "PROCESSED", occurredAt: dateOffset(-8) },
      { action: "REOPENED", occurredAt: dateOffset(1) },
    ] } });
    return route.fulfill({ headers, json: { entries: [], count: 0 } });
  });
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  await page.goto(origin + "/login");
  await page.evaluate(() => {
    localStorage.setItem("gucToken", "fixture");
    localStorage.setItem("gucUser", JSON.stringify({ id: "admin", role: "ADMINISTRATOR", fullName: "System Administrator" }));
  });
  for (const width of [1440, 1024, 390]) {
    await page.setViewportSize({ width, height: 900 });
    pending = new Promise((resolve) => { release = resolve; });
    const offerings = page.waitForResponse((response) => {
      const url = new URL(response.url());
      return url.pathname === "/api/course-offerings" && url.searchParams.get("academicTerm") === "upcoming";
    });
    await page.goto(origin + "/home");
    const panel = page.locator(".admin-dashboard-notices");
    await panel.locator(".content-skeleton-notifications").waitFor();
    assert.equal(await panel.locator(".skeleton-card").count(), 6);
    assert.equal(await page.getByRole("heading", { name: "Scheduling", exact: true }).count(), 0);
    const navigation = page.getByRole("navigation", { name: "Admin pages" });
    assert.equal(await navigation.getByRole("link", { name: "Schedule History", exact: true }).getAttribute("href"), "/admin/schedule-history");
    const loadingBounds = await panel.boundingBox();
    const loadingFooter = await panel.getByRole("link", { name: "All notifications" }).boundingBox();
    if (width === 1440) {
      const management = await page.locator(".greeting-card").boundingBox();
      assert(Math.abs(loadingBounds.y + loadingBounds.height - management.y - management.height) < 2);
      await page.screenshot({ path: path.join(os.tmpdir(), "admin-notifications-loading.png") });
    }
    release();
    await panel.locator(".student-home-notification-list strong").first().waitFor();
    const loadedBounds = await panel.boundingBox();
    const loadedFooter = await panel.getByRole("link", { name: "All notifications" }).boundingBox();
    for (const key of ["x", "y", "width", "height"]) assert(Math.abs(loadingBounds[key] - loadedBounds[key]) < 1, `Panel shifted: ${width}px ${key}`);
    assert(Math.abs(loadingFooter.y - loadedFooter.y) < 1, `Footer shifted: ${width}px`);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
    await page.getByRole("region", { name: "Term overview" }).getByText("Winter 2026/2027", { exact: true }).waitFor();
    const termOverview = page.getByRole("region", { name: "Term overview" });
    const accountButton = await page.locator(".admin-account-actions").getByRole("button", { name: /Activate \/ deactivate user/i }).boundingBox();
    const accountFooter = await page.locator(".admin-account-actions").boundingBox();
    assert(Math.abs(accountButton.x + accountButton.width / 2 - accountFooter.x - accountFooter.width / 2) <= 1);
    const leftPanel = await page.locator(".greeting-card").boundingBox();
    assert(Math.abs(accountButton.x + accountButton.width / 2 - leftPanel.x - leftPanel.width / 2) <= 1);
    assert(Math.abs(leftPanel.y + leftPanel.height - accountButton.y - accountButton.height - 24) <= 1, JSON.stringify({ width, leftPanel, accountButton, accountFooter }));
    assert.equal(await page.locator('.greeting-body').evaluate(el => getComputedStyle(el).borderTopLeftRadius), '20px');
    const summary = page.getByRole("region", { name: "Needs attention" });
    await summary.getByText("Advising deadline · Winter 2026/2027", { exact: true }).first().waitFor();
    assert.match(await summary.locator("time").textContent(), /^\d{2}\/\d{2}\/\d{4}/);
    await offerings;
    const values = await summary.locator(":scope > dl dd").allTextContents();
    assert.deepEqual(values.slice(1), ["2Spring 2026/2027", "1Spring 2026/2027"]);
    const payments = page.getByRole("region", { name: "Payment records that need review" });
    await payments.getByText("3", { exact: true }).waitFor();
    assert.deepEqual(await payments.locator("dt").allTextContents(), ["Refunds", "Deferred-charge cancellations"]);
    const financialBars = await payments.locator(".admin-overview-bar").evaluateAll((tracks) =>
      tracks.map((track) => ({ track: track.clientWidth, fill: track.firstElementChild.getBoundingClientRect().width })));
    assert.equal(financialBars.length, 2);
    assert.equal(financialBars[0].track, financialBars[1].track);
    assert(Math.abs(financialBars[0].fill - financialBars[0].track) <= 1);
    assert(Math.abs(financialBars[1].fill - financialBars[1].track * (2 / 3)) <= 1);
    const readiness = page.getByRole("region", { name: "Term readiness" });
    assert.equal(await readiness.getByText(/^Opens \d{2}\/\d{2}\/\d{4}/).count(), 2);
    const activity = page.getByRole("region", { name: /Schedule activity · Last 7 days/i });
    assert.deepEqual(await activity.locator("dd").allTextContents(), ["1", "1"]);
    const activityBounds = await activity.boundingBox();
    const paymentsBounds = await payments.boundingBox();
    assert(paymentsBounds.y >= activityBounds.y + activityBounds.height);
    const activityBars = await activity.locator(".admin-overview-bar > div").evaluateAll((bars) =>
      bars.map((bar) => bar.getBoundingClientRect().width));
    assert(activityBars[0] > 0 && activityBars[0] === activityBars[1]);
    assert.equal(await summary.getByRole("link", { name: "Review slots for CSEN 500" }).getAttribute("href"), "/admin/course-offerings/0/edit");
    assert.equal(await summary.getByRole("link", { name: "Review publication for CSEN 501" }).getAttribute("href"), "/admin/course-offerings/1/edit");
    assert.equal(await summary.locator(".admin-work-list").getByText(/payment records need review/i).count(), 0);
    assert.equal(await summary.locator('a[href^="/financial-records/"]').count(), 0);
    assert.equal(await summary.getByRole("button").count(), 0);
    assert.equal(await page.getByRole("heading", { name: /^(Academic|Bachelor|Student) Management$/ }).count(), 0);
    if (width === 1440) await page.screenshot({ path: path.join(os.tmpdir(), "admin-notifications-loaded.png") });
  }
  const actions = page.getByRole("region", { name: "Needs attention" });
  await actions.getByRole("link", { name: "Review dates" }).click();
  await page.getByRole("dialog", { name: /Edit WINTER 2026\/2027/i }).waitFor();
  await page.goBack();
  const editOffering = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/course-offerings/0");
  await actions.getByRole("link", { name: "Review slots for CSEN 500" }).click();
  await page.waitForURL("**/admin/course-offerings/0/edit");
  assert.equal((await editOffering).status(), 200);
  await page.getByRole("heading", { name: "Edit course offering", exact: true }).waitFor();
  await page.goBack();
  const navigation = page.getByRole("navigation", { name: "Admin pages" });
  for (const [group, links] of [
    ["Academic", { "Academic Terms": "/admin/terms", "Course Catalogue": "/courses", "Course Offerings": "/admin/course-offerings" }],
    ["Bachelor", { "Bachelor Catalogue": "/admin/bachelor-projects", "Bachelor Offerings": "/admin/bachelor-offerings" }],
    ["Students", { "Student Directory": "/admin/students", "Financial Records": "/financial-records" }],
  ]) {
    await navigation.getByText(group, { exact: true }).click();
    for (const [label, href] of Object.entries(links)) assert.equal(await navigation.getByRole("link", { name: label, exact: true }).getAttribute("href"), href);
  }
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /Activate \/ deactivate user/i }).click();
  await page.getByRole("dialog").waitFor();
  overviewMode = "empty";
  await page.goto(origin + "/home");
  const summary = page.getByRole("region", { name: "Needs attention" });
  await summary.getByText("No current or upcoming term configured").waitFor();
  const payments = page.getByRole("region", { name: "Payment records that need review" });
  await payments.getByText("0", { exact: true }).last().waitFor();
  assert.equal(await payments.getByText("0", { exact: true }).count(), 2);
  assert.deepEqual(await payments.locator(".admin-overview-bar > div").evaluateAll((bars) =>
    bars.map((bar) => bar.getBoundingClientRect().width)), [0, 0]);
  await summary.getByRole("link", { name: "Create term" }).click();
  await page.getByRole("dialog", { name: "Create academic term" }).waitFor();
  overviewMode = "error";
  await page.goto(origin + "/home");
  await page.waitForFunction(() => document.querySelectorAll(".admin-attention-summary > dl dd").length === 3 &&
    [...document.querySelectorAll(".admin-attention-summary > dl dd")].every((item) => item.textContent === "Unavailable"));
  assert.equal(await payments.getByText("Unavailable", { exact: true }).count(), 2);
  await page.getByRole("navigation", { name: "Admin pages" }).getByRole("link", { name: "Schedule History", exact: true }).click();
  await page.waitForURL("**/admin/schedule-history");
  assert.deepEqual(errors, []);
  console.log("PASS: no Scheduling card, navbar history route reachable, full-height notifications, six skeleton rows, stable panel/footer during loading, desktop/tablet/mobile containment; API fixtures only.");
  console.log("PASS: Admin action list, direct term forms, offering editor, aggregate payment summary, empty/error states, navbar and account activation.");
  console.log(`Screenshots: ${path.join(os.tmpdir(), "admin-notifications-{loading,loaded}.png")}`);
} finally { await browser?.close(); await server.close(); }
