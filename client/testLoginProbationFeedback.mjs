import assert from "node:assert/strict";
import { createServer } from "vite";
import { chromium } from "playwright";

const server = await createServer({ logLevel: "error", server: { host: "127.0.0.1", port: 0 } });
await server.listen();
let browser;
try {
  browser = await chromium.launch({ channel: "msedge", headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const message = "A warning email regarding your academic standing has been sent to your GUC email address. Please check your inbox and contact your academic advisor for guidance.";
  let sent = true;
  let read = false;
  await page.route("https://fonts.googleapis.com/**", route => route.fulfill({ contentType: "text/css", body: "" }));
  await page.route("http://localhost:5000/api/**", route => {
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PATCH,OPTIONS" };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const path = new URL(route.request().url()).pathname;
    let json = {};
    if (path === "/api/auth/login") json = {
      token: "fixture-token", user: { id: "student", role: "STUDENT", studentType: "ADVISING", fullName: "Test Student", email: "student@student.guc.edu.eg" },
      ...(sent ? { probationWarning: { id: "notice", title: "Academic standing warning", message } } : {}),
    };
    const notification = { _id: "notice", title: "Academic standing warning", message, isRead: read, createdAt: "2026-11-25T10:00:00Z" };
    if (path === "/api/notifications") json = { notifications: sent ? [notification] : [] };
    if (path === "/api/notifications/notice/read") { read = true; json = { notification: { ...notification, isRead: true } }; }
    if (path === "/api/schedules/me/current") json = { status: "DRAFT", courses: [], weeklyActivities: [], registeredCreditHours: 0 };
    if (path === "/api/academic-terms/active") json = { term: { academicYear: "2026/2027", season: "WINTER" } };
    return route.fulfill({ headers, json });
  });
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  const login = async () => {
    await page.goto(origin + "/login");
    await page.getByLabel("GUC email", { exact: false }).fill("student@student.guc.edu.eg");
    await page.locator("#password").fill("TestPassword123!");
    await page.getByRole("button", { name: "Log in", exact: false }).click();
    await page.waitForURL("**/home");
  };
  await login();
  const toast = page.locator('[data-sileo-toast][data-state="warning"]');
  await toast.waitFor();
  await toast.getByText("Academic standing warning", { exact: true }).hover();
  await toast.locator("[data-sileo-description]").filter({ hasText: message }).waitFor();
  assert.equal(await toast.count(), 1);
  await toast.getByRole("link", { name: "View notification" }).focus();
  await page.keyboard.press("Enter");
  await page.waitForURL("**/notifications");
  await page.locator(".notification-card").getByText(message, { exact: true }).waitFor();
  await page.getByRole("button", { name: "Mark as read", exact: true }).click();
  await page.locator(".notification-card.is-unread").waitFor({ state: "detached" });
  await page.reload();
  await page.locator(".notification-card").getByText(message, { exact: true }).waitFor();
  assert.equal(await page.locator(".notification-card.is-unread").count(), 0);
  assert.equal(await page.locator('[data-sileo-toast][data-state="warning"]').count(), 0);
  console.log("PASS login Sileo warning, keyboard navigation to saved notification, persistence after reading/reload, no repeat toast on reload");
  await page.setViewportSize({ width: 390, height: 844 });
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  await page.evaluate(() => localStorage.clear());
  sent = false;
  await login();
  await page.locator(".advising-student-dashboard").waitFor();
  assert.equal(await page.locator("[data-sileo-toast]").count(), 0);
  assert.deepEqual(errors, []);
  console.log("PASS phone layout and login without email confirmation does not claim email was sent");
} finally {
  await browser?.close();
  await server.close();
}
