import assert from "node:assert/strict";
import { createServer } from "vite";
import { chromium } from "playwright";
import os from "node:os";
import { checkPaginationLayout } from "./paginationLayoutChecks.mjs";

// Routed UI verification with isolated API fixtures. No shared database writes.
const server = await createServer({ logLevel: "error", server: { host: "127.0.0.1", port: 0 } });
await server.listen();
let browser;
try {
  browser = await chromium.launch({ channel: "msedge", headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  let role = "COORDINATOR", mode = "normal";
  const staff = { fullName: "Advisor", email: "advisor@guc.edu.eg", role: "ADVISOR" };
  const students = Array.from({ length: 27 }, (_, i) => ({ id: `s${i}`, studentId: `61-${String(i + 1).padStart(5, "0")}`, fullName: `Student ${i + 1}`, email: `s${i}@student.guc.edu.eg`, studentType: "ADVISING", major: "CS", currentSemester: 5, academicStanding: "GOOD_ACADEMIC_STANDING", accountStatus: "ACTIVE", advisor: staff, workflow: { status: "DRAFT", label: "Draft", blockingStep: "Complete draft", waitingOn: "ADVISOR" }, schedule: { status: "DRAFT" } }));
  const courses = students.map((s, i) => ({ id: s.id, _id: s.id, code: `CSEN ${100 + i}`, name: `Course ${i + 1}`, courseType: "CORE", creditHours: 4, majors: ["CS"], prerequisites: [], recommendedSemester: 5, offeringSeasons: ["WINTER"] }));
  const entries = students.map((s, i) => ({ id: s.id, studentId: s.studentId, studentName: s.fullName, action: "PROCESSED", scheduleVersion: i + 1, staff, occurredAt: "2026-11-01T10:00:00Z" }));
  const activities = entries.map((e, i) => ({ ...e, student: students[i] }));
  const requests = students.map(s => ({ id: s.id, student: s, assignedAdvisor: staff, course: { code: "CSEN 501", name: "Databases" }, componentType: "LECTURE", currentSlot: { groupNumber: 1, day: "MONDAY", startTime: "08:15", endTime: "09:45", room: "H1" }, status: "PENDING", submittedAt: "2026-11-01T10:00:00Z" }));
  const offerings = students.map((s, i) => ({ id: s.id, publicationStatus: "PUBLISHED", courseDetails: { code: `CSEN ${100 + i}`, name: `Course ${i + 1}` }, instructors: [], eligibleGroups: [], groups: [], totalAssignedStudents: 0, totalCapacity: 30, totalRemainingCapacity: 30 }));
  await page.route("https://fonts.googleapis.com/**", r => r.fulfill({ contentType: "text/css", body: "" }));
  await page.route("http://localhost:5000/api/**", r => {
    const url = new URL(r.request().url());
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
    if (r.request().method() === "OPTIONS") return r.fulfill({ status: 204, headers });
    const pick = rows => mode === "empty" ? [] : mode === "shrunk" ? rows.slice(0, 3) : url.searchParams.get("search") ? rows.slice(-1) : rows;
    let json = {};
    if (url.pathname === "/api/coordinator/students") json = { students: pick(students) };
    if (url.pathname === "/api/advising-students") json = { students: pick(students), total: 27, filterOptions: { advisors: [], advisingReasons: [], scheduleStatuses: [], pendingRequestTypes: [] } };
    if (["/api/courses", "/api/catalogue/courses"].includes(url.pathname)) json = { courses: mode === "empty" ? [] : courses };
    if (url.pathname === "/api/academic-terms") json = { terms: [{ _id: "t1", season: "WINTER", academicYear: "2026/2027" }] };
    if (url.pathname === "/api/course-offerings") json = { offerings: pick(offerings) };
    if (url.pathname === "/api/financial-records") {
      const all = pick(students), pageSize = Number(url.searchParams.get("pageSize") || 10), page = Number(url.searchParams.get("page") || 1);
      json = { records: all.slice((page - 1) * pageSize, page * pageSize).map(s => ({ id: s.id, student: s, requestId: s.id, recordType: "PAYMENT", amount: 100, settlementOption: "WALLET", status: "PAID", relevantDate: "2026-11-01T10:00:00Z" })), total: all.length, page, pageSize, totalPages: Math.ceil(all.length / pageSize) };
    }
    if (url.pathname === "/api/coordinator/schedule-history") json = { entries: pick(entries), count: pick(entries).length };
    if (url.pathname === "/api/schedule-activities") json = { activities: pick(activities) };
    if (url.pathname === "/api/slot-change-requests") json = { requests: pick(requests) };
    return r.fulfill({ headers, json });
  });
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  const enter = async path => {
    if (page.url() === "about:blank") await page.goto(origin + "/login");
    await page.evaluate(role => {
      localStorage.setItem("gucToken", "fixture");
      localStorage.setItem("gucUser", JSON.stringify({ id: "staff", role, fullName: "Staff User" }));
    }, role);
    await page.goto(origin + path);
  };
  const scenarios = [
    ["/coordinator/students", "Student directory pages", "Student 27"],
    ["/financial-records", "Results pagination", "Student 27"],
    ["/advising/students", "Advising student pages", "Student 27"],
    ["/courses", "Course catalogue pages", "Course 27"],
    ["/admin/course-offerings", "Course offering pages", "Course 27"],
    ["/schedule-history", "Schedule activity history pages", "Student 27"],
    ["/coordinator/schedule-history", "Schedule activity history pages", "Student 27"],
    ["/advising/slot-change-requests", "Slot-change request pages", "Student 27"],
  ];
  for (const [path, label, last] of scenarios) {
    if (process.argv.includes("--offerings-only") && path !== "/admin/course-offerings") continue;
    role = path === "/admin/course-offerings" ? "ADMINISTRATOR" : "COORDINATOR";
    mode = "normal";
    await enter(path);
    const nav = page.getByRole("navigation", { name: label });
    await nav.getByText("Page 1 of 3", { exact: true }).waitFor();
    assert(await nav.getByRole("button", { name: "Previous", exact: true }).isDisabled());
    const rows = page.locator("tbody tr:not([aria-hidden]):not(.advisor-plans-grid-fill), .courses-grid > .course-card");
    assert.equal(await rows.count(), 10, path);
    await nav.getByRole("button", { name: "Next", exact: true }).focus();
    await page.keyboard.press("Enter");
    await nav.getByText("Page 2 of 3", { exact: true }).waitFor();
    if (path === "/financial-records") {
      for (const width of [1440, 390]) {
        await page.setViewportSize({ width, height: 1000 });
        await checkPaginationLayout(page, nav);
      }
      await page.setViewportSize({ width: 1440, height: 1000 });
    }
    await nav.getByRole("button", { name: "Next", exact: true }).click();
    await nav.getByText("Page 3 of 3", { exact: true }).waitFor();
    assert.equal(await rows.count(), 7);
    assert(await page.getByText(last, { exact: true }).isVisible());
    assert(await nav.getByRole("button", { name: "Next", exact: true }).isDisabled());
    await nav.getByRole("combobox", { name: "Rows per page" }).selectOption("25");
    await nav.getByText("Page 1 of 2", { exact: true }).waitFor();
    assert.equal(await rows.count(), 25);
    await nav.getByRole("combobox", { name: "Rows per page" }).selectOption("50");
    await nav.getByText("Page 1 of 1", { exact: true }).waitFor();
    assert.equal(await rows.count(), 27);
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 1000 });
      assert(await nav.isVisible());
      await checkPaginationLayout(page, nav);
      const bounds = await nav.boundingBox();
      assert(bounds.x >= -1 && bounds.x + bounds.width <= width + 1, `${path} pagination exceeds ${width}px`);
      if (process.argv.includes("--screenshots") && label === "Student directory pages") {
        await page.screenshot({ path: `${os.tmpdir()}/directory-pagination-${width}.png` });
      }
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
    await nav.getByRole("combobox", { name: "Rows per page" }).selectOption("10");
    await nav.getByRole("button", { name: "Next", exact: true }).click();
    if (path === "/courses") {
      await page.getByRole("button", { name: "Search courses", exact: true }).click();
      await page.getByRole("searchbox", { name: "Search courses by code or title", exact: true }).fill("Course 27");
    } else if (path === "/admin/course-offerings") {
      await page.getByRole("button", { name: "Search course offerings", exact: true }).click();
      await page.getByRole("searchbox", { name: "Search offerings by course code or title", exact: true }).fill("Course 27");
    } else if (path === "/financial-records") {
      await page.getByRole("button", { name: "Search financial records", exact: true }).click();
      await page.getByRole("searchbox", { name: "Search financial records", exact: true }).fill("Student 27");
    } else {
      await page.locator(".table-search-toggle").first().click();
      const input = page.locator('input[type="search"], input[name="search"]').first();
      await input.fill("Student 27");
      if (["/schedule-history", "/coordinator/schedule-history", "/advising/slot-change-requests"].includes(path)) {
        await input.press("Enter");
      }
    }
    await nav.getByText("Page 1 of 1", { exact: true }).waitFor();
    assert.equal(await rows.count(), 1, `${path} filters apply before pagination`);
    if (path === "/admin/course-offerings") {
      const search = page.getByRole("searchbox", { name: "Search offerings by course code or title", exact: true });
      await search.fill("  csen 126  ");
      await page.getByRole("link", { name: "CSEN 126", exact: true }).waitFor();
      assert.equal(await rows.count(), 1, "Code search ignores case and surrounding spaces");
      await search.fill("no matching offering");
      await page.getByText("No course offerings match your search. Try a different course code or title.").waitFor();
      assert.equal(await nav.count(), 0);
      await search.fill("");
      await nav.getByText("Page 1 of 3", { exact: true }).waitFor();
      assert.equal(await rows.count(), 10, "Clearing restores all offerings on the first page");
    }
    console.log(`PASS ${path}: 10/25/50 rows, final page, boundaries, filter reset, desktop/mobile controls`);
    mode = "empty"; await page.reload();
    await page.waitForLoadState("networkidle");
    assert.equal(await nav.count(), 0, `${path} hides pagination for zero results`);
  }
  mode = "normal";
  role = "COORDINATOR";
  await enter("/schedule-history");
  const historyNav = page.getByRole("navigation", { name: "Schedule activity history pages" });
  await historyNav.getByText("Page 1 of 3", { exact: true }).waitFor();
  await historyNav.getByRole("button", { name: "Next", exact: true }).click();
  await historyNav.getByRole("button", { name: "Next", exact: true }).click();
  mode = "shrunk";
  await page.reload();
  await historyNav.getByText("Page 1 of 1", { exact: true }).waitFor();
  assert.equal(await page.locator("tbody tr:not([aria-hidden]):not(.advisor-plans-grid-fill)").count(), 3);
  console.log("PASS reloading with fewer results shows a valid page");
  role = "ADMINISTRATOR"; mode = "normal";
  for (const path of ["/courses", "/admin/students", "/admin/course-offerings"]) {
    await enter(path);
    await page.getByRole("navigation").getByText("Page 1 of 3", { exact: true }).waitFor();
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 1000 });
      await checkPaginationLayout(page, page.locator(".offering-pagination"));
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
    assert.equal(await page.locator("tbody tr:not([aria-hidden]):not(.advisor-plans-grid-fill)").count(), 10);
    const pager = page.locator(".offering-pagination");
    await pager.getByRole("button", { name: "Next", exact: true }).click();
    await pager.getByText("Page 2 of 3", { exact: true }).waitFor();
    await pager.getByRole("combobox", { name: "Rows per page" }).selectOption("25");
    await pager.getByText("Page 1 of 2", { exact: true }).waitFor();
    assert.equal(await page.locator("tbody tr:not([aria-hidden]):not(.advisor-plans-grid-fill)").count(), 25);
    console.log(`PASS administrator ${path} table layout`);
  }
  for (const [nextRole, path] of [["ADVISOR", "/advising/students"], ["STUDENT", "/courses"]]) {
    role = nextRole;
    await enter(path);
    const nav = page.locator(".offering-pagination");
    await nav.getByText("Page 1 of 3", { exact: true }).waitFor();
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 1000 });
      await checkPaginationLayout(page, nav);
    }
    console.log(`PASS ${role} ${path}: shared footer layout`);
  }
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  await server.close();
}
