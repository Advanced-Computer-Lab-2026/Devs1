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
  let sent = false;
  let additional = [];
  let releaseSchedule;
  let blockSchedule = true;
  const scheduleGate = new Promise(resolve => { releaseSchedule = resolve; });
  let read = false;
  await page.route("https://fonts.googleapis.com/**", route => route.fulfill({ contentType: "text/css", body: "" }));
  await page.route("http://localhost:5000/api/**", async route => {
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PATCH,OPTIONS" };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const path = new URL(route.request().url()).pathname;
    let json = {};
    if (path === "/api/auth/login") json = {
      token: "fixture-token", user: { id: "student", role: "STUDENT", studentType: "ADVISING", fullName: "Test Student", email: "student@student.guc.edu.eg" },
      ...(sent ? { probationWarning: { id: "notice", title: "Academic standing warning", message } } : {}),
    };
    const notification = { _id: "notice", title: "Academic standing warning", message, isRead: read, createdAt: "2026-11-25T10:00:00Z" };
    if (path === "/api/notifications") json = { notifications: sent ? [notification, ...additional] : additional };
    if (path === "/api/notifications/notice/read") { read = true; json = { notification: { ...notification, isRead: true } }; }
    if (path === "/api/schedules/me/current" && blockSchedule) await scheduleGate;
    if (path === "/api/schedules/me/current") json = { status: "DRAFT", courses: [], weeklyActivities: [], registeredCreditHours: 0 };
    if (path === "/api/academic-terms/active") json = { term: { academicYear: "2026/2027", season: "WINTER" } };
    return route.fulfill({ headers, json });
  });
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  const login = async ({ visit = true } = {}) => {
    if (visit) await page.goto(origin + "/login");
    await page.getByLabel("GUC email", { exact: false }).fill("student@student.guc.edu.eg");
    await page.locator("#password").fill("TestPassword123!");
    await page.getByRole("button", { name: "Log in", exact: false }).click();
    await page.waitForURL("**/home");
  };

  blockSchedule = false;releaseSchedule();await page.clock.install();
  const firstFetch=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/notifications');await login();await firstFetch;await page.clock.runFor(350);
  await page.getByLabel('Open profile menu',{exact:true}).click();await page.getByRole('button',{name:'Log out',exact:true}).click();await page.waitForURL('**/login');
  sent=true;const nextFetch=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/notifications');await login({visit:false});await nextFetch;await page.clock.runFor(350);
  assert.equal(await page.locator('.advisor-island-message.is-notification').count(),0,'The saved login warning must not also trigger the generic alert');
  await page.clock.fastForward(1300);await page.locator('.advisor-island-message.is-academic-warning').waitFor();
  await page.getByRole('button',{name:'Dismiss message and restore navigation'}).click();await page.clock.fastForward(30010);assert.equal(await page.locator('.advisor-island-message').count(),0,'Polling does not repeat the same warning');
  additional=[{_id:'unrelated',title:'Unrelated update',message:'A different event',isRead:false,createdAt:'2026-11-29T12:00:00Z'}];
  await page.clock.fastForward(30010);await page.locator('.advisor-island-message.is-notification').getByText('New notification',{exact:true}).waitFor();
  await page.getByRole('button',{name:'View notification',exact:true}).click();await page.waitForURL('**/notifications');
  assert.deepEqual(errors,[]);console.log('PASS same-session re-login: academic warning appears once, polling does not duplicate it, unrelated new notifications still alert');
}finally{await browser?.close();await server.close();}
