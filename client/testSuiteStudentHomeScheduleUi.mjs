// Real Home UI with isolated, contract-shaped profile/timetable responses.
import assert from "node:assert/strict";
import { createServer } from "vite";
import { chromium } from "playwright";
import { fileURLToPath } from "node:url";
import { mkdir, writeFile } from "node:fs/promises";

const root = fileURLToPath(new URL(".", import.meta.url));
const captures = new URL("../docs/screenshots/student-home-schedule/", import.meta.url);
const evidence = new URL("../docs/review-2026-11-10/student-home-schedule-ui.json", import.meta.url);
const state = { type: "ADVISING", status: "READY_FOR_STUDENT_REVIEW", mode: "ok", gate: null };
const profile = () => ({ role: "STUDENT", fullName: "Mariam Hassan", email: "mariam@student.guc.edu.eg", student: {
  studentId: "70-10001", fullName: "Mariam Hassan", major: "CS", currentSemester: 7, studentType: state.type,
  academicStanding: "GOOD_ACADEMIC_STANDING", scheduleStatus: state.status, advisor: state.type === "ADVISING" ? { fullName: "Dr. Sara Hassan" } : null,
} });
const activity = (dayName, startTime, code, type = "LECTURE") => ({ dayName, startTime, endTime: ({ "08:15": "09:45", "09:45": "11:15", "11:45": "13:15", "12:00": "13:30" })[startTime], courseCode: code, courseName: `Full name of ${code}`, type, room: "C5.201", frequency: "WEEKLY" });
const activities = [activity("Wednesday", "11:45", "CSEN 303", "LAB"), activity("Monday", "12:00", "CSEN 202", "TUTORIAL"), activity("Sunday", "09:45", "CSEN 101"), activity("Sunday", "08:15", "HUMA 101"), activity("Thursday", "08:15", "CSEN 404")];
const requests = [];
const results = [];
const errors = [];
const unexpected = [];
const releases = [];
const check = async (name, run) => { await run(); results.push({ name, status: "PASS" }); console.log(`PASS ${name}`); };
const readCount = () => requests.filter(request => request === "/api/schedules/me/current").length;
const vite = await createServer({ root, cacheDir: "node_modules/.vite-student-home-schedule", logLevel: "error", server: { host: "127.0.0.1", port: 0 } });
let browser;
let context;
try {
  await mkdir(captures, { recursive: true });
  await vite.listen();
  const origin = `http://127.0.0.1:${vite.httpServer.address().port}`;
  browser = await chromium.launch({ channel: "msedge", headless: true });
  const setup = async options => {
    const active = await browser.newContext({ viewport: { width: 1366, height: 768 }, ...options });
    await active.addInitScript(appOrigin => {
      if (location.origin !== appOrigin) return;
      localStorage.setItem("gucToken", "isolated-student-home");
      localStorage.setItem("gucUser", JSON.stringify({ id: "student-home", role: "STUDENT", studentType: "ADVISING", fullName: "Mariam Hassan" }));
      localStorage.setItem("guc-theme", "light");
    }, origin);
    await active.route("http://localhost:5000/**", async route => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204, body: "" });
      requests.push(path);
      if (request.method() !== "GET") {
        unexpected.push(`${request.method()} ${path}`);
        return route.fulfill({ status: 405, json: { message: "No writes are allowed." } });
      }
      if (path === "/api/notifications") return route.fulfill({ json: { notifications: [] } });
      if (path === "/api/profile/me") return route.fulfill({ json: profile() });
      if (path === "/api/schedules/me/current") {
        if (state.gate) await state.gate;
        if (state.mode === "error") return route.fulfill({ status: 503, json: { message: "Your timetable is temporarily unavailable." } });
        return route.fulfill({ json: { status: state.status === "PROCESSED" ? "PROCESSED" : "READY_FOR_STUDENT_REVIEW", type: state.type === "NORMAL" ? "STANDARD" : "ADVISING", weeklyActivities: state.mode === "malformed" ? [{}] : state.mode === "empty" ? [] : activities } });
      }
      unexpected.push(`${request.method()} ${path}`);
      return route.fulfill({ status: 404, json: { message: "No fixture for this endpoint." } });
    });
    await active.route(/https:\/\/fonts\.(googleapis|gstatic)\.com\//, route => route.abort());
    return active;
  };
  context = await setup();
  const page = await context.newPage(); page.setDefaultTimeout(12000);
  page.on("pageerror", error => errors.push(error.message));
  const open = async (type, status) => {
    state.type = type; state.status = status;
    await page.goto(`${origin}/home`);
    await page.locator(".student-workflow").waitFor();
  };
  const preview = target => target.getByRole("region", { name: "Weekly classes", exact: true });
  const noOverflow = async (target, desktop = false) => {
    const size = await target.evaluate(() => ({ width: document.documentElement.scrollWidth, height: document.documentElement.scrollHeight, viewportWidth: innerWidth, viewportHeight: innerHeight,
      sections: Object.fromEntries([".workspace-welcome", ".student-home-workspace", ".student-home-utilities", ".student-home-schedule", ".student-home-utilities .role-task-section", ".workspace-footer"].map(selector => { const rect = document.querySelector(selector)?.getBoundingClientRect(); return [selector, rect ? { top: rect.top, height: rect.height, bottom: rect.bottom } : null]; }))
    }));
    assert.ok(size.width <= size.viewportWidth, JSON.stringify(size));
    if (desktop) assert.ok(size.height <= size.viewportHeight + 1, JSON.stringify(size));
  };
  await check("Private/preparation states never request or expose a Home timetable", async () => {
    for (const [type, status] of [["ADVISING", "NOT_STARTED"], ["ADVISING", "DRAFT"], ["ADVISING", "REOPENED"], ["ADVISING", "AWAITING_PAYMENT_CHOICE"], ["ADVISING", "READY_TO_PROCESS"], ["NORMAL", "NOT_STARTED"], ["NORMAL", "READY_FOR_STUDENT_REVIEW"]]) {
      const before = readCount();
      await open(type, status);
      assert.equal(await preview(page).count(), 0, `${type}/${status}`);
      assert.equal(readCount(), before, `${type}/${status} started a timetable read`);
    }
  });
  await check("Visible advising timetable has honest loading and one coalesced read, then three real sessions in week/time order", async () => {
    let release; state.gate = new Promise(resolve => { release = resolve; }); releases.push(release);
    const before = readCount();
    await open("ADVISING", "READY_FOR_STUDENT_REVIEW");
    await preview(page).getByRole("status").filter({ hasText: "Loading classes" }).waitFor();
    assert.equal(await preview(page).locator("li").count(), 0);
    release(); state.gate = null;
    await preview(page).getByText("HUMA 101", { exact: true }).waitFor();
    assert.equal(readCount(), before + 1, "StrictMode replay shares the in-flight read");
    assert.deepEqual(await preview(page).locator(".student-home-class-code strong").allTextContents(), ["HUMA 101", "CSEN 101", "CSEN 202"]);
    assert.match(await preview(page).locator("li").first().textContent(), /Sunday.*08:15.*09:45.*Lecture.*C5.201/);
    assert.equal(await preview(page).getByLabel("First 3 of 5 scheduled sessions", { exact: true }).textContent(), "3/5");
    assert.equal(await preview(page).getByRole("link", { name: "Full timetable", exact: true }).getAttribute("href"), "/my/schedule");
    assert.equal(await page.getByRole("link", { name: "Extra-hours settlement" }).count(), 1);
  });
  await check("Advising and Normal Home fit a desktop with their useful timetable and original shortcuts", async () => {
    for (const type of ["ADVISING", "NORMAL"]) {
      await open(type, "PROCESSED");
      await preview(page).getByText("HUMA 101", { exact: true }).waitFor();
      await noOverflow(page, true);
      assert.ok((await preview(page).boundingBox()).height <= 180, "Three-session preview stays proportionate to the Home tools");
      assert.ok((await page.locator(".student-home-utilities").boundingBox()).height <= 430, "Utility stack fits the desktop workspace");
      if (type === "NORMAL") {
        assert.equal(await page.locator('.student-home-workspace .role-task-section a[href="/schedule/swap-groups"]').count(), 1);
        assert.equal(await page.locator('.student-home-workspace a[href="/my/wallet"]').count(), 0);
      } else assert.equal(await page.locator('.student-home-workspace a[href="/my/payment-history"]').count(), 1);
      await page.screenshot({ path: fileURLToPath(new URL(`${type.toLowerCase()}-home-light.png`, captures)), fullPage: true });
    }
  });
  await check("Visible derived change-request status still shows the existing authorized schedule preview", async () => {
    await open("ADVISING", "CHANGE_REQUEST_PENDING");
    await preview(page).getByText("HUMA 101", { exact: true }).waitFor();
    assert.equal(await page.locator('.student-workflow a[href="/my/slot-change-requests"]').count(), 1);
  });
  await check("Failed reads explain the error and Retry requests fresh data without an empty/success state", async () => {
    state.mode = "error"; await open("ADVISING", "PROCESSED");
    await preview(page).getByRole("alert").filter({ hasText: "temporarily unavailable" }).waitFor();
    assert.equal(await preview(page).locator("li").count(), 0);
    assert.equal(await preview(page).getByText("No weekly classes have been added", { exact: false }).count(), 0);
    state.mode = "ok"; const before = readCount();
    await preview(page).getByRole("button", { name: "Retry classes", exact: true }).click();
    await preview(page).getByText("HUMA 101", { exact: true }).waitFor();
    assert.equal(readCount(), before + 1);
  });
  await check("Malformed and empty responses are distinguished and recover through the same Retry", async () => {
    state.mode = "malformed"; await open("NORMAL", "PROCESSED");
    await preview(page).getByRole("alert").filter({ hasText: "Unable to load" }).waitFor();
    assert.equal(await preview(page).locator("li").count(), 0);
    state.mode = "empty";
    await preview(page).getByRole("button", { name: "Retry classes", exact: true }).click();
    await preview(page).getByText("No weekly classes have been added to your timetable.", { exact: true }).waitFor();
    assert.equal(await preview(page).getByRole("alert").count(), 0);
    state.mode = "ok";
  });
  await check("Long real room/course fields, biweekly labels and dark mode retain readable, compact desktop geometry", async () => {
    activities[3].room = "A deliberately long room designation that remains available in the full timetable";
    activities[3].courseName = "A long academic course title from the existing schedule response";
    activities[3].frequency = "BIWEEKLY";
    await open("ADVISING", "PROCESSED");
    await preview(page).getByText("Biweekly", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Switch to dark mode", exact: true }).click();
    await noOverflow(page, true);
    assert.equal(await page.locator("html").getAttribute("data-theme"), "dark");
    await page.screenshot({ path: fileURLToPath(new URL("advising-home-dark.png", captures)), fullPage: true });
  });
  await check("The preview and existing guidance remain usable with touch on a phone", async () => {
    const mobile = await setup({ hasTouch: true, viewport: { width: 390, height: 844 } });
    try {
      const touchPage = await mobile.newPage(); touchPage.setDefaultTimeout(12000); touchPage.on("pageerror", error => errors.push(error.message));
      await touchPage.goto(`${origin}/home`);
      await preview(touchPage).getByText("HUMA 101", { exact: true }).waitFor();
      await noOverflow(touchPage);
      await touchPage.locator(".student-workflow-explainer summary").tap();
      assert.equal(await touchPage.locator(".student-workflow-explainer").evaluate(element => element.open), true);
      assert.equal(await preview(touchPage).getByRole("link", { name: "Full timetable", exact: true }).getAttribute("href"), "/my/schedule");
      await touchPage.screenshot({ path: fileURLToPath(new URL("advising-home-mobile.png", captures)), fullPage: true });
    } finally { await mobile.close(); }
  });
  await check("No additional API families, writes or unhandled browser errors", async () => { assert.deepEqual(unexpected, []); assert.deepEqual(errors, []); });
  await writeFile(evidence, JSON.stringify({ passed: results.length, results, errors, unexpected, scheduleReads: readCount(), api: "isolated profile/timetable fixtures", database: "not used", screenshots: fileURLToPath(captures) }, null, 2));
  console.log(`${results.length} student Home schedule checks passed.`);
} finally {
  releases.forEach(release => release());
  await context?.unrouteAll({ behavior: "wait" });
  await browser?.close(); await vite.close();
}
