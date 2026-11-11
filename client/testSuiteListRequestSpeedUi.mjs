// Real pages with isolated APIs. Control only the explicit250ms search timers;
// initial/filter/reset requests must work without running those timers.
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";

const root = fileURLToPath(new URL(".", import.meta.url));
const vite = await createServer({ root, cacheDir: "node_modules/.vite-list-speed", logLevel: "error", server: { host: "127.0.0.1", port: 0, hmr: false } });
const cases = [
  { name: "Bachelor catalogue", role: "ADMINISTRATOR", route: "/admin/bachelor-projects", api: "/api/bachelor-projects", input: '.directory-search input', searchKey: "search", select: '.filter-popover select', filterKey: "major", value: "CS", payload: { projects: [] } },
  { name: "Graduation plans", role: "COORDINATOR", route: "/coordinator/graduation-plans?search=Seed", api: "/api/coordinator/graduation-plans", input: 'input[name="search"]', searchKey: "search", select: 'select[name="status"]', filterKey: "status", value: "ACCEPTED", payload: { plans: [], advisors: [], total: 0 } },
  { name: "Extra-hours requests", role: "COORDINATOR", route: "/coordinator/extra-hours-requests", api: "/api/coordinator/extra-hours-requests", input: 'input[name="requestingAdvisor"]', searchKey: "requestingAdvisor", select: 'select[name="decisionStatus"]', filterKey: "decisionStatus", value: "APPROVED", payload: { requests: [] } },
  { name: "Mandatory removals", role: "COORDINATOR", route: "/coordinator/mandatory-course-removal-requests", api: "/api/coordinator/mandatory-course-removal-requests", input: 'input[name="search"]', searchKey: "search", select: 'select[name="status"]', filterKey: "status", value: "APPROVED", payload: { requests: [], total: 0, filterOptions: { advisors: [] } } },
];
const results = [];
const errors = [];
const unexpected = [];
const observed = [];
const check = async (name, run) => { await run(); results.push({ name, status: "PASS" }); console.log(`PASS ${name}`); };
let browser;
let activeHold;
try {
  await vite.listen(); const origin = `http://127.0.0.1:${vite.httpServer.address().port}`;
  browser = await chromium.launch({ channel: "msedge", headless: true });
  for (const scenario of cases) {
    const queries = [];
    const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    await context.addInitScript(({ origin, role }) => {
      if (location.origin !== origin) return;
      localStorage.setItem("gucToken", "isolated-list-speed");
      localStorage.setItem("gucUser", JSON.stringify({ id: role, role, fullName: "Request Reviewer" }));
      window.listDebounces = new Map(); window.listTimerSerial = 0;
      const schedule = window.setTimeout; const clear = window.clearTimeout;
      window.setTimeout = (callback, delay, ...args) => {
        if (delay !== 250) return schedule(callback, delay, ...args);
        const id = --window.listTimerSerial; window.listDebounces.set(id, { callback, args, remaining: delay }); return id;
      };
      window.clearTimeout = id => { if (window.listDebounces.has(id)) window.listDebounces.delete(id); else clear(id); };
      window.advanceListDebounce = amount => {
        for (const [id, timer] of window.listDebounces) {
          timer.remaining -= amount;
          if (timer.remaining <= 0) { window.listDebounces.delete(id); timer.callback(...timer.args); }
        }
      };
    }, { origin, role: scenario.role });
    await context.route("http://localhost:5000/**", async route => {
      const request = route.request(); const url = new URL(request.url());
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204, body: "" });
      if (url.pathname === "/api/notifications") return route.fulfill({ json: { notifications: [] } });
      if (url.pathname === scenario.api && request.method() === "GET") {
        const query = Object.fromEntries(url.searchParams); queries.push(query);
        if (activeHold && query[scenario.searchKey] === "Slow" && !query[scenario.filterKey]) {
          await activeHold.promise;
          return route.fulfill({ status: 503, json: { message: "Stale query must not appear." } });
        }
        return route.fulfill({ json: scenario.payload });
      }
      unexpected.push(`${request.method()} ${url.pathname}`);
      return route.fulfill({ status: 404, json: { message: "No list-speed fixture." } });
    });
    const page = await context.newPage(); page.setDefaultTimeout(8000);
    page.on("pageerror", error => errors.push(error.message));
    const matching = (url, predicate) => url.pathname === scenario.api && predicate(url.searchParams);
    const requestFor = predicate => page.waitForRequest(request => matching(new URL(request.url()), predicate));
    const responseFor = predicate => page.waitForResponse(response => matching(new URL(response.url()), predicate));
    const settle = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const advance = amount => page.evaluate(amount => window.advanceListDebounce(amount), amount);
    const type = async value => {
      const serial = await page.evaluate(() => window.listTimerSerial);
      await page.locator(scenario.input).fill(value);
      await page.waitForFunction(previous => window.listTimerSerial < previous && window.listDebounces.size === 1, serial);
    };
    await check(`${scenario.name}: initial read has no250ms delay${scenario.name === "Graduation plans" ? ", including a saved search URL" : ""}`, async () => {
      const response = responseFor(() => true); await page.goto(`${origin}${scenario.route}`); await response; await settle();
      assert.equal(queries.length, 1); assert.equal(await page.evaluate(() => window.listDebounces.size), 0);
      assert.deepEqual(queries[0], scenario.name === "Graduation plans" ? { search: "Seed" } : {});
    });
    await check(`${scenario.name}: only typed search waits250ms and rapid typing sends the latest value`, async () => {
      const before = queries.length;
      await type("First"); await advance(249); assert.equal(queries.length, before);
      await type("Final"); await advance(249); assert.equal(queries.length, before);
      const response = responseFor(query => query.get(scenario.searchKey) === "Final");
      await advance(1); await response; await settle();
      assert.equal(queries.length, before + 1); assert.equal(queries.at(-1)[scenario.searchKey], "Final");
    });
    await check(`${scenario.name}: dropdowns and reset are immediate while retaining the typed search`, async () => {
      await page.locator(".filter-trigger").click();
      let response = responseFor(query => query.get(scenario.filterKey) === scenario.value);
      await page.locator(scenario.select).selectOption(scenario.value); await response; await settle();
      assert.deepEqual(queries.at(-1), { [scenario.searchKey]: "Final", [scenario.filterKey]: scenario.value });
      assert.equal(await page.evaluate(() => window.listDebounces.size), 0);
      response = responseFor(query => !query.has(scenario.filterKey) && query.get(scenario.searchKey) === "Final");
      await page.getByRole("button", { name: "Reset filters", exact: true }).click(); await response; await settle();
      assert.deepEqual(queries.at(-1), { [scenario.searchKey]: "Final" });
      await page.locator(".filter-popover-footer button").click();
    });
    await check(`${scenario.name}: a late failed search cannot overwrite a newer successful filter`, async () => {
      let release; activeHold = { promise: new Promise(resolve => { release = resolve; }), release: () => release() };
      const started = requestFor(query => query.get(scenario.searchKey) === "Slow" && !query.has(scenario.filterKey));
      await type("Slow"); await advance(250); await started;
      await page.locator(".filter-trigger").click();
      const latest = responseFor(query => query.get(scenario.searchKey) === "Slow" && query.get(scenario.filterKey) === scenario.value);
      await page.locator(scenario.select).selectOption(scenario.value); await latest; await settle();
      const previous = responseFor(query => query.get(scenario.searchKey) === "Slow" && !query.has(scenario.filterKey));
      activeHold.release(); activeHold = null; await previous; await settle();
      assert.equal(await page.getByText("Stale query must not appear.", { exact: true }).count(), 0);
      assert.equal(await page.locator(scenario.input).inputValue(), "Slow");
    });
    observed.push({ page: scenario.name, queries });
    await context.close();
  }
  await check("No unexpected APIs, writes or unhandled browser errors", async () => { assert.deepEqual(unexpected, []); assert.deepEqual(errors, []); });
  await writeFile(new URL("../docs/review-2026-11-10/list-request-speed-ui.json", import.meta.url), JSON.stringify({ passed: results.length, results, observed, errors, unexpected,
    timerEvidence: "Explicit250ms debounce timers controlled; other timers run normally. Initial, dropdown and Reset reads finish without advancing debounce timers.", api: "isolated fixtures", database: "not used" }, null, 2));
  console.log(`${results.length} list request speed UI checks passed.`);
} finally { activeHold?.release(); await browser?.close(); await vite.close(); }
