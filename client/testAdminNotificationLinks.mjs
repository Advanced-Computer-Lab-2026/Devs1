import assert from "node:assert/strict";
import { createServer } from "vite";
import { chromium } from "playwright";

const server = await createServer({ logLevel: "error", server: { host: "127.0.0.1", port: 0 } });
await server.listen();
let browser;
try {
  browser = await chromium.launch({ channel: "msedge", headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const examples = [
    ["CourseOffering", "ADMIN_COURSE_OFFERING_CHANGED", "/admin/course-offerings/fixture"],
    ["CourseOffering", "ADMIN_COURSE_OFFERING_DELETED", "/admin/course-offerings"],
    ["Course", "ADMIN_COURSE_CHANGED", "/courses"],
    ["AcademicTerm", "ADMIN_ACADEMIC_TERM_CHANGED", "/admin/terms"],
    ["BachelorProject", "ADMIN_BACHELOR_PROJECT_CHANGED", "/admin/bachelor-projects"],
    ["BachelorOffering", "ADMIN_BACHELOR_OFFERING_CHANGED", "/admin/bachelor-offerings"],
    ["Student", "ADMIN_STUDENT_CHANGED", "/admin/students"],
    ["User", "ADMIN_USER_CHANGED", "/home"],
    ["AdvisorAssignment", "ADMIN_ADVISOR_ASSIGNMENT_CHANGED", "/admin/students"],
    ["Schedule", "ADMIN_SCHEDULE_CHANGED", "/admin/schedule-history"],
    ["ScheduleActivity", "ADMIN_SCHEDULE_ACTIVITY_HISTORY", "/admin/schedule-history"],
    ["FinancialRecord", "ADMIN_FINANCIAL_RECORD_CHANGED", "/financial-records/fixture"],
  ];
  let reads = 0;
  await page.route("https://fonts.googleapis.com/**", (route) => route.fulfill({ body: "" }));
  await page.route("http://localhost:5000/api/**", (route) => {
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (route.request().method() === "PATCH") { reads++; return route.fulfill({ headers, json: { notification: { isRead: true } } }); }
    return route.fulfill({ headers, json: { notifications: examples.map(([entityType, type], index) => ({
      _id: String(index), title: `Activity ${index}`, type, message: "Genuine historical record summary or committed activity.",
      createdAt: "2026-11-01T10:00:00Z", isRead: false, relatedEntity: { entityType, entityId: "fixture" },
    })) } });
  });
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  await page.goto(origin + "/login");
  await page.evaluate(() => {
    localStorage.setItem("gucToken", "fixture");
    localStorage.setItem("gucUser", JSON.stringify({ id: "admin", role: "ADMINISTRATOR", fullName: "Fixture Admin" }));
  });
  await page.goto(origin + "/notifications");
  await page.getByRole("heading", { name: "Activity 0", exact: true }).waitFor();
  assert.equal(await page.locator(".notification-card a").count(), 0);
  assert.equal(await page.getByRole("button", { name: "Mark all notifications as read" }).count(), 0);
  assert.equal(await page.locator(".notification-card button").count(), examples.length);
  await page.getByRole("button", { name: "Mark as read", exact: true }).first().click();
  assert.equal(reads, 1);
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  }
  assert.deepEqual(errors, []);
  console.log("PASS: administrator activity cards, only mark-as-read actions, no destination links/bulk action and responsive layout; API fixtures only.");
} finally { await browser?.close(); await server.close(); }
