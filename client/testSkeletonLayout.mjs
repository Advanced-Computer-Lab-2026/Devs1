import assert from "node:assert/strict";
import { createServer } from "vite";
import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";

// Deterministic delayed responses; no real accounts or database writes.
const server = await createServer({ logLevel: "error", server: { host: "127.0.0.1", port: 0 } });
await server.listen();
const browser = await chromium.launch({ channel: "msedge", headless: true });
const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
const schedule = { scheduleId: "s1", status: "PROCESSED", type: "STANDARD", registeredCreditHours: 18,
  courses: Array.from({ length: 6 }, (_, i) => ({ courseId: `c${i}`, code: `CSEN ${101 + i}`, name: `Computing ${i}`, creditHours: 3 })),
  weeklyActivities: [{ dayName: "SUNDAY", startTime: "08:15", endTime: "09:45", courseCode: "CSEN 101", type: "LECTURE", room: "H1" }], daysOff: [] };
const request = { requestId: "r1", currentOptionLabel: "Lecture 1 · Tutorial 1", desiredOptionLabels: ["Lecture 2 · Tutorial 3", "Lecture 2 · Tutorial 4"], status: "OPEN", submittedAt: "2026-11-10T10:15:00Z", academicTerm: { season: "WINTER", academicYear: "2026/2027" } };
const bounds = (page, selector) => page.locator(selector).evaluateAll(elements => elements.map(el => {
  const { x, y, width, height } = el.getBoundingClientRect(); return { x, y, width, height };
}));
try {
  for (const [role, type, route, selector] of [
    ["STUDENT", "NORMAL", "/schedule/swap-requests", ".swap-request-table-scroll"],
    ["STUDENT", "NORMAL", "/home", ".student-home-table-scroll"],
    ["STUDENT", "ADVISING", "/home", ".student-home-table-scroll"],
    ["STUDENT", "NORMAL", "/my/schedule", ".student-home-table-scroll"],
    ["COORDINATOR", "NORMAL", "/home", ".coordinator-pending-chart"],
    ["ADMINISTRATOR", "NORMAL", "/admin/course-offerings", ".offering-directory-table thead"],
    ["STUDENT", "NORMAL", "/notifications", ".notifications-list"],
  ]) {
    if (process.argv[2] && route !== process.argv[2]) continue;
    for (const [width, height] of [[1440, 768], [1280, 600], [768, 600], [390, 844], [320, 568]]) {
      const context = await browser.newContext({ viewport: { width, height } });
      const page = await context.newPage();
      const errors = [];
      page.on("pageerror", error => errors.push(error.message));
      await page.addInitScript(({ role, type }) => {
        localStorage.setItem("gucToken", "fixture");
        localStorage.setItem("gucUser", JSON.stringify({ id: "a".repeat(24), role, studentType: type, fullName: "Test Student" }));
      }, { role, type });
      let release;
      const gate = new Promise(resolve => { release = resolve; });
      await page.route("https://fonts.googleapis.com/**", r => r.fulfill({ contentType: "text/css", body: "" }));
      await page.route("http://localhost:5000/api/**", async r => {
        const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
        if (r.request().method() === "OPTIONS") return r.fulfill({ status: 204, headers });
        await gate;
        const path = new URL(r.request().url()).pathname;
        const json = path.includes("swap-requests") ? { requests: path.endsWith("/open") ? [request, { ...request, requestId: "r2" }] : [{ ...request, requestId: "r3", submittedByMe: true, status: "EXPIRED" }] }
          : path.includes("course-offerings") ? { offerings: [{ id: "o1", publicationStatus: "PUBLISHED", instructors: [], eligibleGroups: [], groups: [], courseDetails: { code: "CSEN 101", name: "Computing" }, totalAssignedStudents: 0, totalCapacity: 30, totalRemainingCapacity: 30 }] }
            : path.includes("/courses") ? { courses: [] }
          : path.includes("/schedules/") ? schedule
            : path.includes("pending-work") ? { summary: { studentCount: 4, withPendingWork: 2, requestsAwaitingAction: 1, waitingOn: { ADVISOR: 1 } } }
              : path.includes("academic-terms") ? { terms: [{ _id: "t1", season: "WINTER", academicYear: "2026/2027" }], term: { season: "WINTER", academicYear: "2026/2027" } }
                : { notifications: [{ _id: "n1", title: "Schedule updated", message: "Your academic schedule is available.", isRead: false }] };
        await r.fulfill({ headers, json }).catch(() => {});
      });
      try {
        await page.goto(origin + route);
        if (role === "COORDINATOR") await page.locator(selector).scrollIntoViewIfNeeded();
        await page.locator(".skeleton-block").first().waitFor();
        await page.locator(selector).first().waitFor();
        const before = await bounds(page, selector);
        const homeNotices = route === "/home" && role === "STUDENT" ? await bounds(page, ".standard-student-notices") : [];
        if (route === "/home" && role === "STUDENT" && type === "ADVISING") {
          assert.equal(await page.locator(".content-skeleton-notifications .skeleton-card").count(), 6);
          if (width === 1440) {
            await mkdir("../docs/screenshots/advising-home", { recursive: true });
            await page.screenshot({ path: "../docs/screenshots/advising-home/loading.png" });
          }
        }
        const headerSelector = route.includes("swap-requests") ? ".swap-requests-table th" : route.includes("course-offerings") ? ".offering-directory-table th" : null;
        const headersBefore = headerSelector ? await bounds(page, headerSelector) : [];
        assert.equal(await page.locator(".content-skeleton .loading-indicator:visible").count(), 0);
        const spills = await page.locator(".student-home-table-scroll.is-skeleton .student-home-cell-cards").evaluateAll(elements => elements.filter(el => el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1).length);
        assert.equal(spills, 0, `${route}: skeleton cells fit`);
        for (const sel of [".content-skeleton-notifications", ".coordinator-pending-chart"]) {
          assert(await page.locator(sel).evaluateAll(elements => elements.every(el => el.getBoundingClientRect().bottom <= el.closest("section").getBoundingClientRect().bottom + 1)), `${sel}: stays inside its panel`);
        }
        if (route.includes("swap-requests") && width === 1440) {
          await mkdir("../docs/screenshots/skeleton-review", { recursive: true });
          await page.screenshot({ path: "../docs/screenshots/skeleton-review/swap-loading.png" });
        }
        release();
        await page.waitForFunction(() => !document.querySelector(".skeleton-block"));
        const after = await bounds(page, selector);
        if (homeNotices.length) {
          const loadedNotices = await bounds(page, ".standard-student-notices");
          for (const key of ["x", "y", "width", "height"]) assert(Math.abs(homeNotices[0][key] - loadedNotices[0][key]) <= 1, `${type} ${width}: notifications keep their ${key} after loading`);
        }
        if (headerSelector) {
          const headersAfter = await bounds(page, headerSelector);
          headersBefore.forEach((box, index) => {
            for (const key of ["x", "y", "width", "height"]) assert(Math.abs(box[key] - headersAfter[index][key]) <= 1, `${route}: header ${index} ${key} stays stable`);
          });
        }
        assert.equal(after.length, before.length);
        before.forEach((box, index) => {
          for (const key of route === "/notifications" ? ["x", "y", "width"] : ["x", "y", "width", "height"]) assert(Math.abs(box[key] - after[index][key]) <= 1, `${role}/${type} ${route} ${width}: ${key} changed: ${JSON.stringify({ before: box, after: after[index] })}`);
        });
        assert.deepEqual(errors, []);
        if (route.includes("swap-requests")) {
          assert.equal(await page.locator(".swap-request-row").count(), 3);
          if (width === 1440) await page.screenshot({ path: "../docs/screenshots/skeleton-review/swap-loaded.png" });
        }
        console.log(`PASS stable loading → data: ${role}/${type} ${route} ${width}×${height}`);
      } finally { release(); await context.close(); }
    }
  }
} finally { await browser.close(); await server.close(); }
