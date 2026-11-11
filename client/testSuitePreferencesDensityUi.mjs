// Actual preferences routes with controlled APIs; no backend/database is used.
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";

const root = fileURLToPath(new URL(".", import.meta.url));
const captures = new URL("../docs/screenshots/preferences-density/", import.meta.url);
const evidence = new URL("../docs/review-2026-11-10/preferences-density-ui.json", import.meta.url);
const term = { id: "a".repeat(24), season: "WINTER", academicYear: "2026/2027" };
const state = { preferences: [], note: "", submitted: null, open: true, loadFail: false, saveFail: false, saveGate: null };
const writes = [];
const unexpected = [];
const errors = [];
const results = [];
let desktopLayout;
let releaseSave;
const check = async (name, run) => { await run(); results.push({ name, status: "PASS" }); console.log(`PASS ${name}`); };
const focused = (element) => element.evaluate(node => node === document.activeElement);
const preferencesData = () => ({ studentGucId: "70-10001", studentName: "Mariam Ahmed", academicTerm: term,
  advisingDeadline: "2027-01-07T08:00:00Z", isDeadlineOpen: state.open, preferences: state.preferences, note: state.note,
  lastSubmittedAt: state.submitted, lastUpdatedAt: state.submitted });
const vite = await createServer({ root, cacheDir: "node_modules/.vite-preferences-density", logLevel: "error", server: { host: "127.0.0.1", port: 0, hmr: false } });
let browser;
try {
  await mkdir(captures, { recursive: true });
  await vite.listen();
  const origin = `http://127.0.0.1:${vite.httpServer.address().port}`;
  browser = await chromium.launch({ channel: "msedge", headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.route("http://localhost:5000/**", async route => {
    const request = route.request(); const pathname = new URL(request.url()).pathname;
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, body: "" });
    if (pathname === "/api/notifications") return route.fulfill({ json: { notifications: [] } });
    if (pathname === "/api/profile/me") return route.fulfill({ json: { role: "STUDENT", fullName: "Mariam Ahmed", student: { studentId: "70-10001", studentType: "ADVISING", major: "CS", currentSemester: 7, scheduleStatus: "DRAFT" } } });
    if (pathname === "/api/advising-students/me/scheduling-preferences" || pathname === "/api/advising-students/70-10001/scheduling-preferences") {
      if (request.method() === "GET") return state.loadFail ? route.fulfill({ status: 503, json: { message: "Preferences temporarily unavailable." } }) : route.fulfill({ json: preferencesData() });
      writes.push(request.postDataJSON());
      if (state.saveGate) await state.saveGate;
      if (state.saveFail) return route.fulfill({ status: 503, json: { message: "Preferences save failed. Please retry." } });
      state.preferences = writes.at(-1).preferences; state.note = writes.at(-1).note; state.submitted = "2026-11-11T08:00:00Z";
      return route.fulfill({ json: preferencesData() });
    }
    unexpected.push(`${request.method()} ${pathname}`);
    return route.fulfill({ status: 404, json: { message: "Unexpected preference density fixture." } });
  });
  const page = await context.newPage(); page.setDefaultTimeout(12000); page.on("pageerror", error => errors.push(error.message));
  const openNote = async () => {
    const note = page.getByLabel("Optional note to your advisor", { exact: true });
    if (!await note.isVisible()) await page.locator(".preference-note-disclosure > summary").click();
    return note;
  };
  const enter = async (role = "STUDENT") => {
    if (!page.url().startsWith(`${origin}/`)) await page.goto(`${origin}/login`);
    await page.evaluate((role) => {
      localStorage.setItem("gucToken", "isolated-preference-test");
      localStorage.setItem("gucUser", JSON.stringify({ id: `${role}-fixture`, role, fullName: "Mariam Ahmed", studentType: "ADVISING" }));
      localStorage.setItem("guc-theme", "light");
    }, role);
    await page.goto(`${origin}${role === "STUDENT" ? "/my/scheduling-preferences" : "/advising/students/70-10001/scheduling-preferences"}`);
  };
  await check("Empty desktop preferences shows primary controls before the fold with compact context and steps", async () => {
    await enter();
    const add = page.getByRole("button", { name: "+ Add preference", exact: true }); await add.waitFor();
    const metrics = await page.evaluate(() => ({
      addTop: document.querySelector("#preferences-list .secondary-button").getBoundingClientRect().top,
      context: document.querySelector(".preferences-context").getBoundingClientRect().height,
      steps: document.querySelector(".student-workflow.is-inline").getBoundingClientRect().height,
      saveBottom: document.querySelector(".preference-submit-button").getBoundingClientRect().bottom,
      height: innerHeight,
      width: document.documentElement.scrollWidth, viewport: innerWidth,
    }));
    desktopLayout = metrics;
    assert.ok(metrics.addTop < 560, JSON.stringify(metrics));
    assert.ok(metrics.context < 100, JSON.stringify(metrics));
    assert.ok(metrics.steps < 130, JSON.stringify(metrics));
    assert.ok(metrics.saveBottom <= metrics.height, JSON.stringify(metrics));
    assert.ok(metrics.width <= metrics.viewport, JSON.stringify(metrics));
    assert.equal(await page.locator('[aria-current="step"]').count(), 1);
    assert.equal(await page.locator(".preferences-workspace > .workspace-disclosure").count(), 0);
    assert.equal(await page.getByLabel("Optional note to your advisor", { exact: true }).isVisible(), false);
    await page.setViewportSize({ width: 1366, height: 768 });
    const compactSave = await page.getByRole("button", { name: /^Save scheduling preferences/ }).boundingBox();
    assert.ok(compactSave.y + compactSave.height <= 768, JSON.stringify(compactSave));
    desktopLayout.compactSaveBottom = compactSave.y + compactSave.height;
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.screenshot({ path: fileURLToPath(new URL("empty-light.png", captures)) });
  });
  await check("Optional note opens by keyboard, retains unsaved text when collapsed, and does not block Save", async () => {
    const summary = page.locator(".preference-note-disclosure > summary");
    await summary.focus(); await page.keyboard.press("Enter");
    const note = page.getByLabel("Optional note to your advisor", { exact: true });
    await note.fill("Preserve this optional draft.");
    assert.equal(await note.getAttribute("maxlength"), "1000");
    await summary.click(); assert.equal(await note.isVisible(), false);
    assert.equal(await page.getByRole("button", { name: /^Save scheduling preferences/ }).isEnabled(), true);
    await summary.focus(); await page.keyboard.press("Enter");
    assert.equal(await note.inputValue(), "Preserve this optional draft.");
    await summary.click(); assert.equal(await note.isVisible(), false);
  });
  await check("Inline steps retain native anchors and complete guidance through one keyboard-accessible help disclosure", async () => {
    const choose = page.getByRole("link", { name: "Choose preferences", exact: true });
    assert.equal(await choose.getAttribute("href"), "#preferences-list");
    await choose.click(); assert.equal(new URL(page.url()).hash, "#preferences-list");
    const help = page.locator(".student-workflow-explainer summary"); await help.focus(); await page.keyboard.press("Enter");
    await page.getByText("Preferences are not guaranteed", { exact: true }).waitFor();
    assert.match(await page.locator(".student-workflow-explainer").textContent(), /mandatory courses, prerequisites/);
    assert.match(await page.locator(".student-workflow-explainer").textContent(), /Use the arrows/);
    await help.click(); assert.equal(await page.locator(".student-workflow-explainer").getAttribute("open"), null);
    assert.equal(await focused(help), true);
  });
  await check("Add, reorder and edit still submit the established priority payload", async () => {
    const add = page.getByRole("button", { name: "+ Add preference", exact: true });
    await add.click(); await add.click();
    await page.locator("#pref-type-0").selectOption("DESIRED_DAY_OFF");
    await page.locator("#pref-val-0").selectOption("THURSDAY");
    await page.locator("#pref-val-1").selectOption("MONDAY");
    await page.getByRole("button", { name: "Move preference 2 up", exact: true }).click();
    await (await openNote()).fill("Keep this note while saving.");
    state.saveGate = new Promise(resolve => { releaseSave = resolve; });
    await page.getByRole("button", { name: /^Save scheduling preferences/ }).click();
    await page.getByRole("button", { name: /^Saving preferences/ }).waitFor();
    assert.equal(await add.isDisabled(), true);
    assert.equal(await page.locator("#pref-type-0").isDisabled(), true);
    releaseSave(); state.saveGate = null;
    await page.getByRole("status").filter({ hasText: "Scheduling preferences saved successfully." }).waitFor();
    assert.deepEqual(writes.at(-1), { preferences: [
      { type: "PREFERRED_DAY", value: "MONDAY", priority: 1 },
      { type: "DESIRED_DAY_OFF", value: "THURSDAY", priority: 2 },
    ], note: "Keep this note while saving." });
    assert.match(await page.locator(".preferences-context").textContent(), /SubmittedUpdated/);
    assert.equal(await page.locator('.student-step-list [aria-current="step"]').textContent(), "3Save for your advisor");
  });
  await check("Failed save preserves values and note, then retries without a page reload", async () => {
    state.saveFail = true;
    const before = await page.evaluate(() => performance.timeOrigin);
    await (await openNote()).fill("Preserve this failed-save note.");
    await page.getByRole("button", { name: /^Save scheduling preferences/ }).click();
    await page.getByRole("alert").filter({ hasText: "Preferences save failed" }).waitFor();
    assert.equal(await page.getByLabel("Optional note to your advisor", { exact: true }).inputValue(), "Preserve this failed-save note.");
    assert.equal(await page.locator("#pref-val-0").inputValue(), "MONDAY");
    state.saveFail = false;
    await page.getByRole("button", { name: /^Save scheduling preferences/ }).click();
    await page.getByRole("status").filter({ hasText: "Scheduling preferences saved successfully." }).waitFor();
    assert.equal(await page.evaluate(() => performance.timeOrigin), before);
  });
  await check("Time ranges and course-group controls retain their values and save contract at all widths", async () => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.locator("#pref-type-0").selectOption("PREFERRED_TIME_RANGE");
    await page.locator(".time-picker").nth(0).fill("09:00");
    await page.locator(".time-picker").nth(1).fill("10:30");
    await page.locator("#pref-type-1").selectOption("PREFERRED_GROUP");
    await page.getByPlaceholder("Course (e.g. CSEN 701)", { exact: true }).fill("CSEN 701");
    await page.locator(".group-type-select").selectOption("TUTORIAL");
    await page.locator(".group-num-input").fill("3");
    for (const width of [1440, 1024, 390]) {
      await page.setViewportSize({ width, height: 900 });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
    await page.getByRole("button", { name: /^Save scheduling preferences/ }).click();
    await page.getByRole("status").filter({ hasText: "Scheduling preferences saved successfully." }).waitFor();
    assert.deepEqual(writes.at(-1), { preferences: [
      { type: "PREFERRED_TIME_RANGE", value: { start: "09:00", end: "10:30" }, priority: 1 },
      { type: "PREFERRED_GROUP", value: { courseCode: "CSEN 701", componentType: "TUTORIAL", groupNumber: 3 }, priority: 2 },
    ], note: "Preserve this failed-save note." });
  });
  await check("Populated preferences, context and actions fit dark, tablet and mobile widths", async () => {
    await page.getByRole("button", { name: "Switch to dark mode", exact: true }).click();
    const rowColor = await page.locator(".pref-card-row").first().evaluate(row => getComputedStyle(row).backgroundColor);
    assert.ok(rowColor.match(/\d+/g).slice(0, 3).map(Number).every(channel => channel < 70), `Dark rows must change immediately with the theme: ${rowColor}`);
    await page.evaluate(() => scrollTo(0, 0));
    await page.screenshot({ path: fileURLToPath(new URL("populated-dark.png", captures)) });
    for (const width of [1024, 390]) {
      await page.setViewportSize({ width, height: 844 });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      const action = page.getByRole("button", { name: "Move preference 2 up", exact: true });
      const bounds = await action.boundingBox(); assert.ok(bounds.width >= 44 && bounds.height >= 44);
      await action.click();
      await page.evaluate(() => scrollTo(0, 0));
      await page.screenshot({ path: fileURLToPath(new URL(`populated-${width}-dark.png`, captures)), fullPage: true });
    }
  });
  await check("Closed deadline stays read-only with accessible context and help", async () => {
    state.open = false; await enter();
    await page.getByText("Advising deadline has passed.", { exact: true }).waitFor();
    assert.equal(await page.getByRole("button", { name: "+ Add preference", exact: true }).count(), 0);
    assert.equal(await page.locator("#pref-type-0").isDisabled(), true);
    assert.equal(await page.getByLabel("Optional note to your advisor", { exact: true }).isVisible(), true);
    assert.equal(await page.getByLabel("Optional note to your advisor", { exact: true }).inputValue(), "Preserve this failed-save note.");
    assert.match(await page.locator(".preferences-context").textContent(), /Closed/);
    assert.equal(await page.getByRole("button", { name: /^Save scheduling preferences/ }).count(), 0);
  });
  await check("Advisor and Coordinator preference views retain parent return and full policy help", async () => {
    state.open = true; await page.setViewportSize({ width: 1440, height: 900 });
    for (const role of ["ADVISOR", "COORDINATOR"]) {
      await enter(role); await page.locator(".pref-card-row").first().waitFor();
      assert.equal(await page.locator(".page-back-button").getAttribute("href"), "/advising/students/70-10001");
      assert.equal(await page.locator(".student-workflow").count(), 0);
      await page.locator(".preferences-staff-help summary").click();
      await page.getByText("Preferences are not guaranteed", { exact: true }).waitFor();
    }
  });
  await check("Read failure hides the editor and Retry recovers populated preferences", async () => {
    state.loadFail = true; await enter();
    await page.getByRole("alert").filter({ hasText: "Preferences temporarily unavailable" }).waitFor();
    assert.equal(await page.locator(".preferences-form").count(), 0);
    state.loadFail = false; await page.getByRole("button", { name: "Try again", exact: true }).click();
    await page.locator(".pref-card-row").first().waitFor();
  });
  await check("No unexpected APIs or unhandled browser errors", async () => { assert.deepEqual(unexpected, []); assert.deepEqual(errors, []); });
  await writeFile(evidence, JSON.stringify({ passed: results.length, results, desktopLayout, writes, unexpected, errors, api: "isolated fixtures", database: "not used" }, null, 2));
  console.log(`${results.length} preferences density UI checks passed.`);
  await context.close();
} finally { releaseSave?.(); await browser?.close(); await vite.close(); }
