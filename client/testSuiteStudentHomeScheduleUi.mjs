// Real Home UI with isolated, contract-shaped profile/timetable responses.
import assert from "node:assert/strict";
import { createServer } from "vite";
import { chromium } from "playwright";
import { fileURLToPath } from "node:url";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = fileURLToPath(new URL(".", import.meta.url));
const artifacts = await mkdtemp(join(tmpdir(), "student-home-review-"));
const captures = join(artifacts, "screenshots");
const evidence = join(artifacts, "results.json");
console.log(`Artifacts: ${artifacts}`);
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
    await page.locator(type === "ADVISING" ? ".student-workflow.is-focus" : ".student-home-normal-focus").waitFor();
  };
  const preview = target => target.getByRole("region", { name: "Weekly classes", exact: true });
  const revealPreview = async target => {
    const disclosure = target.locator("details.student-home-preview");
    if (await disclosure.count() && !await disclosure.evaluate(element => element.open)) await disclosure.locator(":scope > summary").click();
    await preview(target).waitFor();
  };
  const noOverflow = async (target, desktop = false) => {
    const size = await target.evaluate(() => ({ width: document.documentElement.scrollWidth, height: document.documentElement.scrollHeight, viewportWidth: innerWidth, viewportHeight: innerHeight,
      sections: Object.fromEntries([".workspace-welcome", ".student-home-workspace", ".student-home-utilities", ".student-home-schedule", ".student-home-utilities .role-task-section", ".workspace-footer"].map(selector => { const rect = document.querySelector(selector)?.getBoundingClientRect(); return [selector, rect ? { top: rect.top, height: rect.height, bottom: rect.bottom } : null]; }))
    }));
    if (size.width > size.viewportWidth || desktop && size.height > size.viewportHeight + 1) {
      await target.screenshot({ path: join(captures, `overflow-${Date.now()}.png`), fullPage: true });
    }
    assert.ok(size.width <= size.viewportWidth, JSON.stringify(size));
    if (desktop) assert.ok(size.height <= size.viewportHeight + 1, JSON.stringify(size));
  };
  await check("Private/preparation states never request or expose a Home timetable", async () => {
    for (const [type, status] of [["ADVISING", "NOT_STARTED"], ["ADVISING", "DRAFT"], ["ADVISING", "REOPENED"], ["ADVISING", "AWAITING_PAYMENT_CHOICE"], ["ADVISING", "READY_TO_PROCESS"], ["NORMAL", "NOT_STARTED"], ["NORMAL", "READY_FOR_STUDENT_REVIEW"]]) {
      const before = readCount();
      await open(type, status);
      assert.equal(await preview(page).count(), 0, `${type}/${status}`);
      assert.equal(await page.locator("details.student-home-preview").count(), 0, `${type}/${status} offered a private preview`);
      assert.equal(readCount(), before, `${type}/${status} started a timetable read`);
    }
  });
  await check("Advising Home gives scheduling the broad focal area and keeps secondary tools quiet", async () => {
    await open("ADVISING", "READY_FOR_STUDENT_REVIEW");
    const focus = page.locator(".student-workflow.is-focus");
    assert.equal(await focus.locator('[aria-current="step"]').count(), 1);
    assert.equal(await focus.locator(".student-step-list > li").count(), 4);
    assert.equal(await focus.locator(".primary-button").count(), 1);
    assert.equal(await focus.locator(".primary-button").getAttribute("href"), "/my/schedule");
    assert.equal(await page.locator(".workspace-welcome .primary-button").count(), 0, "No duplicate primary action in the welcome");
    assert.equal(await page.locator(".student-home-workspace .role-task-link:visible").count(), 3);
    assert.equal(await page.locator(".student-home-workspace .role-task-link").count(), 9);
    assert.equal(await page.locator(".student-home-more").evaluate(element => element.open), false);
    const mainBox = await focus.boundingBox();
    const sideBox = await page.locator(".student-home-utilities").boundingBox();
    assert.ok(mainBox.width >= sideBox.width * 1.5, JSON.stringify({ mainBox, sideBox }));
    await noOverflow(page, true);
    await page.screenshot({ path: join(captures, "advising-focus-light.png"), fullPage: true });
  });
  await check("Authorized advising previews stay closed and issue no timetable read until requested", async () => {
    for (const status of ["READY_FOR_STUDENT_REVIEW", "CHANGE_REQUEST_PENDING", "PROCESSED"]) {
      const before = readCount();
      await open("ADVISING", status);
      const disclosure = page.locator("details.student-home-preview");
      await disclosure.waitFor();
      assert.equal(await disclosure.evaluate(element => element.open), false);
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      assert.equal(await preview(page).count(), 0);
      assert.equal(readCount(), before, `${status} fetched unopened preview`);
    }
  });
  await check("The focal action follows the student's real next step across review, payment and request states", async () => {
    for (const [status, destination] of [
      ["NOT_STARTED", "/my/scheduling-preferences"],
      ["READY_FOR_STUDENT_REVIEW", "/my/schedule"],
      ["CHANGE_REQUEST_PENDING", "/my/slot-change-requests"],
      ["AWAITING_PAYMENT_CHOICE", "/my/extra-hours-requests"],
      ["PROCESSED", "/my/schedule"],
    ]) {
      const before = readCount();
      await open("ADVISING", status);
      const focus = page.locator(".student-workflow.is-focus");
      assert.equal(await focus.locator('[aria-current="step"]').count(), 1, status);
      assert.equal(await focus.locator(".primary-button").count(), 1, status);
      assert.equal(await focus.locator(".primary-button").getAttribute("href"), destination, status);
      assert.equal(readCount(), before, `${status} fetched schedule to display guidance`);
    }
    for (const status of ["DRAFT", "REOPENED", "PENDING_APPROVAL", "READY_TO_PROCESS", "NO_CURRENT_TERM"]) {
      await open("ADVISING", status);
      assert.equal(await page.locator('.student-workflow.is-focus .primary-button[href="/my/schedule"]').count(), 0, `${status} promoted a premature schedule`);
      assert.equal(await page.locator("details.student-home-preview").count(), 0, status);
    }
  });
  await check("All study and payment destinations remain reachable through a keyboard-operated native disclosure", async () => {
    await open("ADVISING", "READY_FOR_STUDENT_REVIEW");
    const more = page.locator(".student-home-more");
    const summary = more.locator(":scope > summary");
    await summary.focus(); await page.keyboard.press("Enter");
    await page.waitForFunction(() => document.querySelector(".student-home-more").open);
    assert.equal(await page.locator(".student-home-workspace .role-task-link:visible").count(), 9);
    for (const href of ["/my/schedule", "/my/academic-history", "/my/scheduling-preferences", "/my/slot-change-requests", "/my/graduation-plans", "/my/exit-exam-requests", "/my/extra-hours-requests", "/my/wallet", "/my/payment-history"]) {
      assert.equal(await page.locator(`.student-home-workspace .role-task-link[href="${href}"]`).isVisible(), true, href);
    }
    await summary.focus(); await page.keyboard.press("Space");
    await page.waitForFunction(() => !document.querySelector(".student-home-more").open);
    assert.equal(await page.locator(".student-home-workspace .role-task-link:visible").count(), 3);
    assert.equal(await summary.evaluate(element => element === document.activeElement), true);
  });
  await check("Visible advising timetable has honest loading and one coalesced read, then three real sessions in week/time order", async () => {
    let release; state.gate = new Promise(resolve => { release = resolve; }); releases.push(release);
    const before = readCount();
    await open("ADVISING", "READY_FOR_STUDENT_REVIEW");
    await revealPreview(page);
    await preview(page).getByRole("status").filter({ hasText: "Loading classes" }).waitFor();
    assert.equal(await preview(page).locator("li").count(), 0);
    release(); state.gate = null;
    await preview(page).getByText("HUMA 101", { exact: true }).waitFor();
    assert.equal(readCount(), before + 1, "StrictMode replay shares the in-flight read");
    assert.deepEqual(await preview(page).locator(".student-home-class-code strong").allTextContents(), ["HUMA 101", "CSEN 101", "CSEN 202"]);
    assert.match(await preview(page).locator("li").first().textContent(), /Sunday.*08:15.*09:45.*Lecture.*C5.201/);
    assert.equal(await preview(page).getByLabel("First 3 of 5 scheduled sessions", { exact: true }).textContent(), "3/5");
    assert.equal(await preview(page).getByRole("link", { name: "Full timetable", exact: true }).getAttribute("href"), "/my/schedule");
    assert.equal(await page.locator('.role-task-link[href="/my/extra-hours-requests"]').count(), 1);
  });
  await check("Closing and reopening a timetable preserves its mounted data and does not fetch it again", async () => {
    const disclosure = page.locator("details.student-home-preview");
    const summary = disclosure.locator(":scope > summary");
    const before = readCount();
    await summary.focus(); await page.keyboard.press("Enter");
    await page.waitForFunction(() => !document.querySelector("details.student-home-preview").open);
    assert.equal(await page.locator(".student-home-class-code strong").count(), 3, "Mounted preview is retained when closed");
    assert.equal(await preview(page).count(), 0, "Closed classes are not exposed in the accessibility tree");
    await page.keyboard.press("Enter");
    await preview(page).getByText("HUMA 101", { exact: true }).waitFor();
    assert.equal(readCount(), before);
    assert.equal(await summary.evaluate(element => element === document.activeElement), true);
  });
  await check("Advising and Normal Home fit a desktop with their useful timetable and original shortcuts", async () => {
    for (const type of ["ADVISING", "NORMAL"]) {
      await open(type, "PROCESSED");
      await noOverflow(page, true);
      await revealPreview(page);
      await preview(page).getByText("HUMA 101", { exact: true }).waitFor();
      await noOverflow(page, type === "NORMAL");
      assert.ok((await preview(page).boundingBox()).height <= (type === "NORMAL" ? 300 : 180), "Three sessions stay bounded inside their intended focal or optional preview");
      for (const row of await preview(page).locator("li").all()) assert.ok((await row.boundingBox()).height >= 44, "Class rows retain readable spacing");
      assert.ok((await page.locator(".student-home-utilities").boundingBox()).height <= 430, "Utility stack fits the desktop workspace");
      if (type === "NORMAL") {
        assert.equal(await page.locator('.student-home-workspace .role-task-section a[href="/schedule/swap-groups"]').count(), 1);
        assert.equal(await page.locator('.student-home-workspace a[href="/my/wallet"]').count(), 0);
      } else assert.equal(await page.locator('.student-home-workspace a[href="/my/payment-history"]').count(), 1);
      await page.screenshot({ path: join(captures, `${type.toLowerCase()}-home-light.png`), fullPage: true });
    }
  });
  await check("Visible derived change-request status still shows the existing authorized schedule preview", async () => {
    await open("ADVISING", "CHANGE_REQUEST_PENDING");
    await revealPreview(page);
    await preview(page).getByText("HUMA 101", { exact: true }).waitFor();
    assert.equal(await page.locator('.student-workflow a[href="/my/slot-change-requests"]').count(), 1);
  });
  await check("Failed reads explain the error and Retry requests fresh data without an empty/success state", async () => {
    state.mode = "error"; await open("ADVISING", "PROCESSED");
    await revealPreview(page);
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
    await revealPreview(page);
    await preview(page).getByText("Biweekly", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Switch to dark mode", exact: true }).click();
    await noOverflow(page);
    assert.equal(await page.locator("html").getAttribute("data-theme"), "dark");
    await page.screenshot({ path: join(captures, "advising-home-dark.png"), fullPage: true });
  });
  await check("The preview and existing guidance remain usable with touch on a phone", async () => {
    const mobile = await setup({ hasTouch: true, viewport: { width: 390, height: 844 } });
    try {
      const touchPage = await mobile.newPage(); touchPage.setDefaultTimeout(12000); touchPage.on("pageerror", error => errors.push(error.message));
      await touchPage.goto(`${origin}/home`);
      await touchPage.locator("details.student-home-preview").waitFor();
      assert.equal(await touchPage.locator("details.student-home-preview").evaluate(element => element.open), false);
      await touchPage.locator("details.student-home-preview > summary").tap();
      await preview(touchPage).getByText("HUMA 101", { exact: true }).waitFor();
      await noOverflow(touchPage);
      await touchPage.locator(".student-workflow-explainer summary").tap();
      assert.equal(await touchPage.locator(".student-workflow-explainer").evaluate(element => element.open), true);
      assert.equal(await preview(touchPage).getByRole("link", { name: "Full timetable", exact: true }).getAttribute("href"), "/my/schedule");
      await touchPage.locator(".student-home-more > summary").tap();
      assert.equal(await touchPage.locator('.student-home-more a[href="/my/wallet"]').isVisible(), true);
      await noOverflow(touchPage);
      await touchPage.screenshot({ path: join(captures, "advising-home-mobile.png"), fullPage: true });
    } finally { await mobile.close(); }
  });
  await check("No additional API families, writes or unhandled browser errors", async () => { assert.deepEqual(unexpected, []); assert.deepEqual(errors, []); });
  await writeFile(evidence, JSON.stringify({ passed: results.length, results, errors, unexpected, scheduleReads: readCount(), api: "isolated profile/timetable fixtures", database: "not used", screenshots: captures }, null, 2));
  console.log(`${results.length} student Home schedule checks passed.`);
  console.log(`Artifacts: ${artifacts}`);
} finally {
  releases.forEach(release => release());
  await context?.unrouteAll({ behavior: "wait" });
  await browser?.close(); await vite.close();
}
