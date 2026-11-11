// Audit-log read/export isolation and full-reason accessibility. Actual routed
// React UI in installed Edge; API/download fixtures only, no database writes.
import assert from "node:assert/strict";
import { createServer } from "vite";
import { chromium } from "playwright";
import { fileURLToPath } from "node:url";
import { writeFile } from "node:fs/promises";

const longReason = `The student requested a timetable correction after processing.\n${"A detailed explanation with retained context. ".repeat(12)}${"LongUnbrokenReference".repeat(14)}`;
const base = { student: { studentId: "70-10001", fullName: "Earlier reopened result", major: "CS", currentSemester: 7 }, staff: { fullName: "Dr. Sara Advisor", email: "sara@guc.edu.eg", role: "ADVISOR" }, scheduleVersion: 2, occurredAt: "2026-11-10T10:00:00Z" };
const reopened = { ...base, id: "audit-reopened", action: "REOPENED", reopeningReason: longReason };
const processed = { ...base, id: "audit-processed", action: "PROCESSED", student: { ...base.student, fullName: "Correct current result" }, reopeningReason: "" };
const state = { listMode: "ok", holdList: null, exportError: false, holdExport: null };
const listQueries = [];
const exportQueries = [];
const downloads = [];
const results = [];
const errors = [];
const unexpected = [];
const releases = [];
const gate = () => { let release; const promise = new Promise(resolve => { release = resolve; }); releases.push(release); return { promise, release }; };
const check = async (name, run) => { await run(); results.push({ name, status: "PASS" }); console.log(`PASS ${name}`); };
const root = fileURLToPath(new URL(".", import.meta.url));
const vite = await createServer({ root, cacheDir: "node_modules/.vite-audit-history", logLevel: "error", server: { host: "127.0.0.1", port: 0 } });
let browser;
let context;
try {
  await vite.listen();
  const origin = `http://127.0.0.1:${vite.httpServer.address().port}`;
  browser = await chromium.launch({ channel: "msedge", headless: true });
  context = await browser.newContext({ viewport: { width: 1440, height: 950 }, acceptDownloads: true });
  const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET, OPTIONS" };
  const apiFixture = async route => {
    const request = route.request();
    const url = new URL(request.url());
    const reply = (json, status = 200) => route.fulfill({ headers, status, json });
    if (request.method() === "OPTIONS") return route.fulfill({ headers, status: 204, body: "" });
    if (url.pathname === "/api/notifications") return reply({ notifications: [] });
    if (url.pathname === "/api/schedule-activities") {
      listQueries.push(url.searchParams);
      if (state.holdList) await state.holdList;
      if (state.listMode === "error") return reply({ message: "Audit records temporarily unavailable." }, 503);
      if (state.listMode === "malformed") return reply({ activities: { invalid: true } });
      if (state.listMode === "malformed-row") return reply({ activities: [{}] });
      return reply({ activities: url.searchParams.get("action") === "PROCESSED" ? [processed] : [reopened] });
    }
    if (url.pathname === "/api/schedule-activities/export") {
      exportQueries.push(url.searchParams);
      if (state.holdExport) await state.holdExport;
      if (state.exportError) return reply({ message: "CSV export temporarily unavailable. Please retry." }, 503);
      return route.fulfill({ headers, contentType: "text/csv", body: "Student ID,Action\n70-10001,PROCESSED\n" });
    }
    unexpected.push(`${request.method()} ${url.pathname}`); return reply({ message: "No isolated fixture." }, 404);
  };
  const initSession = () => {
    localStorage.setItem("gucToken", "isolated-audit-token");
    localStorage.setItem("gucUser", JSON.stringify({ id: "audit-admin", role: "ADMINISTRATOR", fullName: "Audit Administrator" }));
    localStorage.setItem("guc-theme", "light");
  };
  await context.addInitScript(initSession);
  await context.route("http://localhost:5000/**", apiFixture);
  await context.route(/https:\/\/fonts\.(googleapis|gstatic)\.com\//, route => route.abort());
  const page = await context.newPage(); page.setDefaultTimeout(12000);
  page.on("pageerror", error => errors.push(error.message)); page.on("download", download => downloads.push(download));
  const initialQuery = "search=70-10001&studentId=70-10001&from=2026-11-01&to=2026-11-30";
  const exportButton = () => page.getByRole("button", { name: "Export CSV", exact: true });
  const setAction = async value => {
    if (!(await page.locator(".filter-panel").evaluate(details => details.open))) await page.locator(".filter-trigger").click();
    await page.getByLabel("Action type").selectOption(value);
    await page.locator(".filter-popover-footer button").click();
  };
  await check("A successful query shows current audit rows and enables export", async () => {
    await page.goto(`${origin}/admin/schedule-history?${initialQuery}`);
    await page.getByText("Earlier reopened result", { exact: true }).waitFor();
    assert.equal(await exportButton().isEnabled(), true);
    assert.equal(await page.getByText("Ready for export", { exact: true }).count(), 1);
  });
  await check("Long reopening reasons expand by keyboard and preserve all text with wrapping", async () => {
    const disclosure = page.locator(".audit-full-reason");
    assert.equal(await disclosure.locator("p").isVisible(), false);
    await disclosure.locator("summary").focus(); await page.keyboard.press("Enter");
    assert.equal(await disclosure.locator("p").isVisible(), true);
    assert.equal(await disclosure.locator("p").textContent(), longReason);
    assert.equal(await disclosure.locator("p").evaluate(element => element.scrollWidth <= element.clientWidth + 1), true);
    await page.keyboard.press("Space"); assert.equal(await disclosure.locator("p").isVisible(), false);
  });
  await check("A failed changed-filter query hides previous rows, false empty states and export readiness", async () => {
    state.listMode = "error";
    await setAction("PROCESSED");
    await page.getByRole("alert").filter({ hasText: "Audit records temporarily unavailable" }).waitFor();
    assert.equal(await page.getByText("Earlier reopened result", { exact: true }).count(), 0);
    assert.equal(await page.locator("table tbody tr").count(), 0);
    assert.equal(await page.getByText("Ready for export", { exact: true }).count(), 0);
    assert.equal(await page.locator(".empty-state").count(), 0);
    assert.equal(await exportButton().isDisabled(), true);
    assert.equal(exportQueries.length, 0);
    assert.equal(await page.locator("#activity-search").inputValue(), "70-10001");
  });
  await check("Retry keeps every current filter and exports only after the correct new result loads", async () => {
    state.listMode = "ok";
    const held = gate(); state.holdList = held.promise;
    await page.getByRole("button", { name: "Retry history", exact: true }).click();
    await page.getByRole("status").filter({ hasText: "Loading schedule activity history" }).waitFor();
    assert.equal(await exportButton().isDisabled(), true);
    held.release(); state.holdList = null;
    await page.getByText("Correct current result", { exact: true }).waitFor();
    assert.equal(await exportButton().isEnabled(), true);
    for (const [key, value] of new URLSearchParams(initialQuery)) assert.equal(listQueries.at(-1).get(key), value);
    assert.equal(listQueries.at(-1).get("action"), "PROCESSED");
  });
  await check("Export failure preserves current records and allows retry without reloading the list", async () => {
    state.exportError = true; const before = listQueries.length;
    await exportButton().click();
    await page.getByRole("alert").filter({ hasText: "CSV export temporarily unavailable" }).waitFor();
    assert.equal(await page.getByText("Correct current result", { exact: true }).count(), 1);
    assert.equal(await exportButton().isEnabled(), true);
    assert.equal(listQueries.length, before);
    state.exportError = false;
    const downloaded = page.waitForEvent("download"); await exportButton().click();
    assert.equal(await (await downloaded).failure(), null);
    await page.getByRole("status").filter({ hasText: "Successfully exported 1 activity record" }).waitFor();
    assert.equal(exportQueries.at(-1).get("action"), "PROCESSED");
    for (const [key, value] of new URLSearchParams(initialQuery)) assert.equal(exportQueries.at(-1).get(key), value);
  });
  await check("An export from an abandoned query cannot download old results after filters change", async () => {
    const held = gate(); state.holdExport = held.promise; const before = downloads.length;
    const requestStarted = page.waitForRequest(request => new URL(request.url()).pathname.endsWith("/export"));
    await exportButton().click(); await requestStarted;
    assert.equal(await page.getByRole("button", { name: "Exporting CSV...", exact: true }).isDisabled(), true);
    await setAction("REOPENED"); await page.getByText("Earlier reopened result", { exact: true }).waitFor();
    held.release(); state.holdExport = null;
    await page.waitForTimeout(100);
    assert.equal(downloads.length, before);
    assert.equal(await exportButton().isEnabled(), true);
  });
  await check("Malformed activity collections and rows are recoverable load failures", async () => {
    for (const mode of ["malformed", "malformed-row"]) {
      state.listMode = mode;
      await setAction(mode === "malformed" ? "PROCESSED" : "REOPENED");
      await page.getByRole("alert").filter({ hasText: "Schedule activity history is unavailable" }).waitFor();
      assert.equal(await page.locator("table tbody tr").count(), 0);
      assert.equal(await exportButton().isDisabled(), true);
      assert.equal(await page.locator(".empty-state").count(), 0);
    }
    state.listMode = "ok"; await page.getByRole("button", { name: "Retry history", exact: true }).click();
    await page.getByText("Earlier reopened result", { exact: true }).waitFor();
  });
  await check("Full reopening reason is available by touch at phone width", async () => {
    const mobile = await browser.newContext({ hasTouch: true, viewport: { width: 390, height: 844 } });
    try {
      await mobile.addInitScript(initSession); await mobile.route("http://localhost:5000/**", apiFixture);
      await mobile.route(/https:\/\/fonts\.(googleapis|gstatic)\.com\//, route => route.abort());
      const touch = await mobile.newPage(); touch.on("pageerror", error => errors.push(error.message));
      await touch.goto(`${origin}/admin/schedule-history?action=REOPENED`);
      await touch.locator(".audit-full-reason summary").tap();
      assert.equal(await touch.locator(".audit-full-reason p").isVisible(), true);
      assert.equal(await touch.locator(".audit-full-reason p").textContent(), longReason);
      assert.equal(await touch.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    } finally { await mobile.close(); }
  });
  await check("No unhandled errors or non-fixture API requests", async () => { assert.deepEqual(errors, []); assert.deepEqual(unexpected, []); });
  await writeFile(new URL("../docs/integration-2026-11-09/audit-history-ui.json", import.meta.url), JSON.stringify({ passed: results.length, results, errors, unexpected, database: "not used", api: "isolated read/export fixtures" }, null, 2));
  console.log(`${results.length} audit-history UI checks passed.`);
} finally {
  for (const release of releases) release();
  await context?.unrouteAll({ behavior: "wait" });
  await browser?.close(); await vite.close();
}
