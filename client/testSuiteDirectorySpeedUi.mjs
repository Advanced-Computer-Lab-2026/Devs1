// Deterministic browser timers prove request scheduling, not database latency.
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";

const root = fileURLToPath(new URL(".", import.meta.url));
const vite = await createServer({ root, cacheDir: "node_modules/.vite-directory-speed", logLevel: "error", server: { host: "127.0.0.1", port: 0, hmr: false } });
const records = ["Alex Hassan", "Rana Ahmed"].map((fullName, index) => ({ id: `student-${index}`, userId: `user-${index}`, studentId: `70-${10001 + index}`,
  fullName, email: `${index}@student.guc.edu.eg`, studentType: "NORMAL", major: index ? "DMET" : "CS", currentSemester: 7,
  academicStanding: "GOOD_ACADEMIC_STANDING", accountStatus: "ACTIVE", advisor: null, schedule: null,
  workflow: { status: "NOT_STARTED", label: "Not started", blockingStep: "" } }));
const queries = [];
const errors = [];
const unexpected = [];
const results = [];
let hold = null;
let browser;
const check = async (name, run) => { await run(); results.push({ name, status: "PASS" }); console.log(`PASS ${name}`); };
try {
  await vite.listen();
  const origin = `http://127.0.0.1:${vite.httpServer.address().port}`;
  browser = await chromium.launch({ channel: "msedge", headless: true });
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  await context.addInitScript(({ origin }) => {
    if (location.origin !== origin) return;
    localStorage.setItem("gucToken", "isolated-speed-test");
    localStorage.setItem("gucUser", JSON.stringify({ id: "coordinator-test", role: "COORDINATOR", fullName: "Speed Reviewer" }));
    window.directoryDebounces = new Map();
    let serial = 0;
    const schedule = window.setTimeout;
    const clear = window.clearTimeout;
    window.setTimeout = (callback, delay, ...args) => {
      if (delay === 250) {
        const id = --serial;
        window.directoryDebounces.set(id, { callback, args, remaining: delay });
        return id;
      }
      return schedule(callback, delay, ...args);
    };
    window.clearTimeout = id => { if (window.directoryDebounces.has(id)) window.directoryDebounces.delete(id); else clear(id); };
    window.advanceDirectoryDebounce = amount => {
      for (const [id, timer] of window.directoryDebounces) {
        timer.remaining -= amount;
        if (timer.remaining <= 0) { window.directoryDebounces.delete(id); timer.callback(...timer.args); }
      }
    };
  }, { origin });
  await context.route("http://localhost:5000/**", async route => {
    const request = route.request(); const url = new URL(request.url());
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, body: "" });
    if (url.pathname === "/api/notifications") return route.fulfill({ json: { notifications: [] } });
    if (url.pathname === "/api/coordinator/students") {
      const query = Object.fromEntries(url.searchParams); queries.push(query);
      if (hold && query.search === "Alex" && !query.major) await hold.promise;
      const search = (query.search || "").toLowerCase();
      return route.fulfill({ json: { students: records.filter(student => `${student.fullName} ${student.studentId}`.toLowerCase().includes(search) && (!query.major || query.major === student.major)) } });
    }
    unexpected.push(`${request.method()} ${url.pathname}`);
    return route.fulfill({ status: 404, json: { message: "No directory speed fixture." } });
  });
  const page = await context.newPage(); page.setDefaultTimeout(8000);
  page.on("pageerror", error => errors.push(error.message));
  const advance = amount => page.evaluate(amount => window.advanceDirectoryDebounce(amount), amount);
  const debounceReady = () => page.waitForFunction(() => window.directoryDebounces.size === 1);
  const search = page.getByRole("searchbox", { name: "Search students", exact: true });
  const requestFor = predicate => page.waitForRequest(request => {
    const url = new URL(request.url()); return url.pathname === "/api/coordinator/students" && predicate(url.searchParams);
  });

  await check("Initial directory read has no250ms timer and uses one in-flight request", async () => {
    const started = requestFor(query => query.size === 0);
    await page.goto(`${origin}/coordinator/students`); await started;
    await page.getByRole("button", { name: "Details for Alex Hassan", exact: true }).waitFor();
    assert.deepEqual(queries, [{}]);
    assert.equal(await page.evaluate(() => window.directoryDebounces.size), 0);
  });
  await check("Rapid typing waits250ms and submits only the latest search", async () => {
    await search.fill("Alex"); await debounceReady(); await advance(249);
    assert.equal(queries.length, 1);
    await search.fill("Rana"); await debounceReady(); await advance(249);
    assert.equal(queries.length, 1);
    const started = requestFor(query => query.get("search") === "Rana");
    await advance(1); await started;
    await page.getByRole("button", { name: "Details for Rana Ahmed", exact: true }).waitFor();
    assert.deepEqual(queries.at(-1), { search: "Rana" });
  });
  await check("A dropdown filter starts immediately and does not wait for search debounce", async () => {
    await page.locator(".filter-trigger").click();
    const started = requestFor(query => query.get("major") === "DMET");
    await page.locator('select[name="major"]').selectOption("DMET"); await started;
    await page.getByRole("button", { name: "Details for Rana Ahmed", exact: true }).waitFor();
    assert.deepEqual(queries.at(-1), { search: "Rana", major: "DMET" });
  });
  await check("Clearing filters and search starts fresh reads without advancing timers", async () => {
    let started = requestFor(query => !query.has("major") && query.get("search") === "Rana");
    await page.getByRole("button", { name: "Reset filters", exact: true }).click(); await started;
    await page.locator(".filter-popover-footer button").click();
    started = requestFor(query => query.size === 0);
    await search.fill(""); await started;
    await page.getByRole("button", { name: "Details for Alex Hassan", exact: true }).waitFor();
    assert.deepEqual(queries.at(-1), {});
  });
  await check("A superseded slow search cannot replace the latest filtered result", async () => {
    let release; hold = { promise: new Promise(resolve => { release = resolve; }), release: () => release() };
    const started = requestFor(query => query.get("search") === "Alex" && !query.has("major"));
    await search.fill("Alex"); await debounceReady(); await advance(250); await started;
    await page.locator(".filter-trigger").click();
    const latest = requestFor(query => query.get("search") === "Alex" && query.get("major") === "DMET");
    await page.locator('select[name="major"]').selectOption("DMET"); await latest;
    await page.getByText("No students match these search and filter values.", { exact: true }).waitFor();
    const previousDone = page.waitForResponse(response => {
      const url = new URL(response.url()); return url.pathname === "/api/coordinator/students" && url.searchParams.get("search") === "Alex" && !url.searchParams.has("major");
    });
    hold.release(); hold = null;
    await previousDone;
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal(await page.getByRole("button", { name: "Details for Alex Hassan", exact: true }).count(), 0);
    assert.equal(await search.inputValue(), "Alex");
  });
  await check("Browser query navigation is immediate and retains its own search value", async () => {
    const started = requestFor(query => query.get("search") === "Rana" && !query.has("major"));
    await page.evaluate(() => { history.pushState(null, "", "/coordinator/students?search=Rana"); window.dispatchEvent(new PopStateEvent("popstate")); });
    await started;
    await page.getByRole("button", { name: "Details for Rana Ahmed", exact: true }).waitFor();
    assert.equal(await search.inputValue(), "Rana");
  });
  await check("Choosing a filter while typing cancels the pending search and sends the combined query once", async () => {
    await search.fill("Alex"); await debounceReady();
    const before = queries.length;
    const started = requestFor(query => query.get("search") === "Alex" && query.get("major") === "CS");
    if (!await page.locator(".filter-panel").evaluate(element => element.open)) await page.locator(".filter-trigger").click();
    await page.locator('select[name="major"]').selectOption("CS"); await started;
    await page.getByRole("button", { name: "Details for Alex Hassan", exact: true }).waitFor();
    await advance(250);
    assert.equal(queries.length, before + 1);
    assert.deepEqual(queries.at(-1), { search: "Alex", major: "CS" });
  });
  await check("No unexpected APIs or unhandled browser errors", async () => { assert.deepEqual(unexpected, []); assert.deepEqual(errors, []); });
  await writeFile(new URL("../docs/review-2026-11-10/directory-speed-ui.json", import.meta.url), JSON.stringify({ passed: results.length, results, queries, errors, unexpected,
    timerEvidence: "Only250ms debounce timers are controlled: initial/filter/reset/navigation requests start without advancing them; rapid typing resets the timer and only the latest search executes at250ms. Other browser timers run normally.", api: "isolated fixtures", database: "not used" }, null, 2));
  console.log(`${results.length} directory speed UI checks passed.`);
  await context.close();
} finally { hold?.release(); await browser?.close(); await vite.close(); }
