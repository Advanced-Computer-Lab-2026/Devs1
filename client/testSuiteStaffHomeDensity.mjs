// Actual administrator/staff Home layout with isolated APIs. No database is used.
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { createServer } from "vite";

const root = fileURLToPath(new URL(".", import.meta.url));
const output = new URL("../docs/screenshots/staff-home-density/", import.meta.url);
const evidence = new URL("../docs/review-2026-11-10/staff-home-density.json", import.meta.url);
const students = Array.from({ length: 40 }, (_, index) => ({
  id: `density-student-${index}`, studentId: `70-${10001 + index}`,
  fullName: index ? `Student ${index + 1}` : "Nadeen Amr with a long family name",
  major: "CS", currentSemester: 7, studentType: "ADVISING", accountStatus: "ACTIVE",
  workflow: { status: index < 2 ? "PENDING_APPROVAL" : "DRAFT", label: index < 2 ? "Pending approval" : "Draft",
    waitingOn: index < 2 ? "COORDINATOR" : "ADVISOR", blockingStep: index < 2 ? "Coordinator to decide on the extra-hours request" : "Advisor to complete the draft and send it for student review" },
}));
const term = { _id: "density-term", season: "WINTER", academicYear: "2026/2027", teachingStartDate: "2026-09-20", teachingEndDate: "2027-01-15", advisingDeadline: "2026-11-05" };
const offerings = students.map((student, index) => ({ id: student.id, updatedAt: new Date(2026, 10, 10, 0, 40 - index).toISOString(),
  courseDetails: { code: `CSEN ${101 + index}`, name: "A real course title with a long descriptive name for readability checks" },
  academicTermDetails: term, publicationStatus: index < 11 ? "PUBLISHED" : "DRAFT", totalRemainingCapacity: 12, totalCapacity: 20 }));
const unexpected = [];
const errors = [];
const reads = [];
const results = [];
const layouts = [];
const vite = await createServer({ root, cacheDir: "node_modules/.vite-staff-density", logLevel: "error", server: { host: "127.0.0.1", port: 0, hmr: false } });
let browser;
const check = async (name, run) => { await run(); results.push({ name, status: "PASS" }); console.log(`PASS ${name}`); };
const settle = (page) => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve)))));
const measure = (page) => page.evaluate(() => {
  const table = document.querySelector(".admin-overview-table");
  const main = document.querySelector(".admin-overview");
  return { count: table.tBodies[0].rows.length, rowHeight: table.tBodies[0].rows[0].getBoundingClientRect().height,
    headingHeight: document.querySelector(".admin-overview-heading").getBoundingClientRect().height,
    gap: document.querySelector(".workspace-footer").getBoundingClientRect().top - table.getBoundingClientRect().bottom,
    bottomPadding: parseFloat(getComputedStyle(main).paddingBottom),
    tableNoteHeight: document.querySelector(".admin-overview-table-note")?.getBoundingClientRect().height || 0,
    bodyTop: table.tBodies[0].getBoundingClientRect().top + scrollY,
    footerHeight: document.querySelector(".workspace-footer").getBoundingClientRect().height,
    outerPadding: parseFloat(getComputedStyle(document.querySelector(".app-root")).paddingBottom),
    scrollbarHeight: table.parentElement.offsetHeight - table.parentElement.clientHeight,
    viewport: innerHeight, height: document.documentElement.scrollHeight, width: document.documentElement.scrollWidth,
    innerWidth, caption: document.querySelector(".admin-overview-counts").textContent };
});
try {
  await mkdir(output, { recursive: true });
  await vite.listen();
  const origin = `http://127.0.0.1:${vite.httpServer.address().port}`;
  browser = await chromium.launch({ channel: "msedge", headless: true });
  for (const role of ["COORDINATOR", "ADVISOR", "ADMINISTRATOR"]) {
    const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    await context.addInitScript(({ role, origin }) => {
      if (location.origin !== origin) return;
      localStorage.setItem("gucToken", "isolated-density-test");
      localStorage.setItem("gucUser", JSON.stringify({ id: role, role, fullName: role === "COORDINATOR" ? "System Coordinator" : "Dr. Salma Hassan" }));
      localStorage.setItem("guc-theme", "light");
    }, { role, origin });
    await context.route("http://localhost:5000/**", async route => {
      const url = new URL(route.request().url());
      if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, body: "" });
      if (url.pathname === "/api/notifications") return route.fulfill({ json: { notifications: [] } });
      if (url.pathname === "/api/course-offerings") {
        reads.push({ role, path: url.pathname });
        return route.fulfill({ json: { offerings } });
      }
      if (url.pathname === "/api/academic-terms") {
        reads.push({ role, path: url.pathname });
        return route.fulfill({ json: { terms: [term] } });
      }
      if (url.pathname === "/api/coordinator/students" || url.pathname === "/api/advising-students") {
        reads.push({ role, path: url.pathname, advisor: url.searchParams.get("advisor") });
        return route.fulfill({ json: { students } });
      }
      unexpected.push(url.pathname);
      return route.fulfill({ status: 404, json: { message: "Unexpected density-test request." } });
    });
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(`${origin}/home`);
    await page.locator(".admin-overview-table tbody tr").first().waitFor();
    await settle(page);
    const initialReadCount = reads.filter(read => read.role === role).length;
    const metrics = [];
    for (const [width, height] of [[1366, 768], [1536, 864], [1920, 1080], [1920, 1600], [1366, 600], [1024, 768]]) {
      if (role === "ADMINISTRATOR" && height === 600) continue;
      await check(`${role}: ${width}x${height} uses available rows without desktop scrolling`, async () => {
        await page.setViewportSize({ width, height }); await settle(page);
        const current = await measure(page); metrics.push(current);
        layouts.push({ role, width, ...current });
        assert.ok(current.headingHeight <= 105, JSON.stringify(current));
        assert.ok(current.height <= height + 1, JSON.stringify(current));
        assert.ok(current.width <= width, JSON.stringify(current));
        assert.ok(current.rowHeight >= 64, JSON.stringify(current));
        assert.ok(current.gap < current.rowHeight + current.bottomPadding + current.tableNoteHeight + 6, JSON.stringify(current));
        const caption = role === "ADMINISTRATOR" ? await page.locator(".admin-overview-table-note").textContent() : current.caption;
        assert.match(caption, new RegExp(`Showing ${current.count} of 40`));
        if (height === 768 && width === 1366) assert.ok(current.count >= (role === "ADMINISTRATOR" ? 4 : 5), JSON.stringify(current));
        if (height === 1600) assert.ok(current.count > 12, JSON.stringify(current));
        if (role !== "ADVISOR" && [768, 1080].includes(height) && width !== 1024) await page.screenshot({ path: fileURLToPath(new URL(`${role.toLowerCase()}-${width}x${height}-light.png`, output)) });
      });
    }
    await check(`${role}: compact shortcuts and records remain accessible in dark and mobile layouts`, async () => {
      await page.setViewportSize({ width: 1366, height: 768 }); await settle(page);
      await page.getByRole("button", { name: "Switch to dark mode", exact: true }).click();
      assert.equal(await page.locator("html").getAttribute("data-theme"), "dark");
      const first = page.locator(".admin-overview-table tbody a").first();
      await first.focus();
      assert.equal(await first.evaluate(node => node === document.activeElement), true);
      assert.match(await first.getAttribute("href"), role === "ADMINISTRATOR" ? /^\/admin\/course-offerings\// : /^\/advising\/students\/70-/);
      if (role !== "ADMINISTRATOR") assert.equal(await page.locator(".role-workspace-quick-access a").count(), role === "COORDINATOR" ? 5 : 3);
      await page.screenshot({ path: fileURLToPath(new URL(`${role.toLowerCase()}-dark.png`, output)) });
      await page.setViewportSize({ width: 390, height: 844 }); await settle(page);
      assert.ok((await measure(page)).width <= 390);
      assert.ok(await page.locator(".admin-overview-section-link").first().isVisible());
      await page.screenshot({ path: fileURLToPath(new URL(`${role.toLowerCase()}-mobile.png`, output)), fullPage: true });
    });
    assert.ok(metrics[2].count > metrics[0].count);
    assert.equal(reads.filter(read => read.role === role).length, initialReadCount);
    await context.close();
  }
  await check("Resizing, theme changes and density adjustments do not issue extra data requests", async () => {
    // Development StrictMode may repeat the initial effect. Viewport/theme
    // changes must not add to that initial count, and Advisor scope stays me.
    for (const read of reads.filter(read => read.role !== "ADMINISTRATOR")) assert.deepEqual(read, read.role === "COORDINATOR"
      ? { role: "COORDINATOR", path: "/api/coordinator/students", advisor: null }
      : { role: "ADVISOR", path: "/api/advising-students", advisor: "me" });
    assert.ok(reads.filter(read => read.role === "ADMINISTRATOR").every(read => ["/api/course-offerings", "/api/academic-terms"].includes(read.path)));
    assert.deepEqual(unexpected, []); assert.deepEqual(errors, []);
  });
  await writeFile(evidence, JSON.stringify({ passed: results.length, results, layouts, reads, errors, unexpected, api: "isolated fixtures", database: "not used" }, null, 2));
  console.log(`${results.length} staff Home density checks passed.`);
} finally { await browser?.close(); await vite.close(); }
