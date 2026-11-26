import assert from "node:assert/strict";
import { createServer } from "vite";
import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";

// UI-only fixtures: no database access and no mutations.
const term = { _id: "t1", season: "WINTER", academicYear: "2026/2027", status: "ACTIVE" };
const empty = { students: [], advisors: [], plans: [], requests: [], offerings: [], templates: [], courses: [], projects: [], notifications: [], entries: [], activities: [], records: [], total: 0, terms: [term], term,
  pagination: { page: 1, limit: 10, total: 0, totalPages: 0 } };
const cases = [
  ["ADMINISTRATOR", "/courses", "Search courses"],
  ["ADMINISTRATOR", "/admin/students", "Search students", "search"],
  ["COORDINATOR", "/coordinator/students", "Search students", "search"],
  ["ADVISOR", "/advising/students", "Search students", "search"],
  ["COORDINATOR", "/advising/students", "Search students", "search"],
  ["ADMINISTRATOR", "/admin/bachelor-projects", "Search bachelor projects", "search"],
  ["COORDINATOR", "/coordinator/graduation-plans", "Search submitted plans", "search"],
  ["COORDINATOR", "/coordinator/mandatory-course-removal-requests", "Search removal requests", "search"],
  ["ADVISOR", "/advising/slot-change-requests", "Search slot-change requests", "search", true],
  ["ADMINISTRATOR", "/admin/schedule-history", "Search history", "search", true],
  ["COORDINATOR", "/financial-records", "Search financial records", "search"],
  ["STUDENT", "/notifications", "Search notifications"],
  ["COORDINATOR", "/coordinator/standard-schedules/new", "Search available courses"],
];
const vite = await createServer({ logLevel: "error", server: { host: "127.0.0.1", port: 0 } });
await vite.listen();
const browser = await chromium.launch({ channel: "msedge", headless: true });
try {
  const origin = `http://127.0.0.1:${vite.httpServer.address().port}`;
  for (const width of process.argv.includes("--local-only") ? [] : [1440, 390]) for (const [role, path, label, searchParam, submitted] of cases) {
    const page = await browser.newPage({ viewport: { width, height: 900 }, reducedMotion: "reduce" });
    const errors = [], calls = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.addInitScript(role => { localStorage.setItem("gucToken", "fixture"); localStorage.setItem("gucUser", JSON.stringify({ id: "u1", fullName: "Test User", role, studentType: "ADVISING" })); }, role);
    await page.route("https://fonts.googleapis.com/**", r => r.fulfill({ body: "", contentType: "text/css" }));
    await page.route("http://localhost:5000/api/**", async r => {
      const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
      if (r.request().method() === "OPTIONS") return r.fulfill({ status: 204, headers });
      assert.equal(r.request().method(), "GET");
      calls.push(new URL(r.request().url()));
      return r.fulfill({ headers, json: empty });
    });
    try {
      await page.goto(origin + path);
      const toggle = page.getByRole("button", { name: label, exact: true });
      await toggle.waitFor();
      const search = page.locator(".table-header-search").first();
      const input = search.locator("input");
      assert.equal(await search.locator(".table-header-search-field").getAttribute("inert"), "");
      assert.equal(await toggle.evaluate(e => e.getBoundingClientRect().height), 30);
      await toggle.click();
      await input.waitFor({ state: "visible" });
      assert((await search.boundingBox()).width >= Math.min(250, width - 80), `${path}: search expands to a usable width`);
      await input.fill("Test");
      assert.equal(await search.locator("button").count(), 1, `${path}: only the magnifier button; no duplicate clear or Enter button`);
      assert.equal(await input.getAttribute("type"), "search", "Uses the single native search clear control");
      if (submitted) await input.press("Enter");
      await page.waitForTimeout(650);
      if (searchParam) assert(calls.some(url => url.searchParams.get(searchParam) === "Test"), `${path}: existing query parameter retained`);
      assert.equal(await input.inputValue(), "Test");
      await input.press("Escape");
      assert.equal(await toggle.getAttribute("aria-expanded"), "false");
      assert.equal(await toggle.evaluate(e => e === document.activeElement), true);
      await toggle.click();
      assert.equal(await input.inputValue(), "Test", "Collapsing search preserves the query");
      const openFilters = page.getByRole("button", { name: "Open filters", exact: true });
      if (await openFilters.count()) {
        await openFilters.click();
        const panel = page.locator(".coordinator-filters-card:visible");
        await panel.waitFor();
        assert.equal(await panel.locator(".table-header-search").count(), 0, "General search is outside filters");
        const selects = panel.locator("select");
        if (await selects.count()) {
          const style = await selects.first().evaluate(e => ({ height: e.getBoundingClientRect().height, radius: getComputedStyle(e).borderRadius }));
          assert(style.height >= 44);
          assert.equal(style.radius, "14px");
        }
        if (width === 1440) assert.equal(Math.round((await panel.boundingBox()).width), 320, `${path}: catalogue filter width`);
        if (process.argv.includes("--screenshots") && ["/courses", "/advising/students", "/coordinator/mandatory-course-removal-requests"].includes(path)) {
          await mkdir("../docs/screenshots/table-search", { recursive: true });
          await page.screenshot({ path: `../docs/screenshots/table-search/${role}-${path.replace(/\W/g, "-")}-${width}-filters.png` });
        }
        await page.getByRole("button", { name: "Close filters", exact: true }).click();
      }
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${path} ${width}: no page overflow`);
      assert.deepEqual(errors, [], path);
      if (process.argv.includes("--screenshots") && ["/courses", "/advising/students", "/coordinator/mandatory-course-removal-requests"].includes(path)) {
        await mkdir("../docs/screenshots/table-search", { recursive: true });
        await page.screenshot({ path: `../docs/screenshots/table-search/${role}-${path.replace(/\W/g, "-")}-${width}.png` });
      }
      console.log(`PASS ${role} ${path} ${width}px: separate search, catalogue styling, retained handlers/query, keyboard and responsive layout`);
    } finally { await page.close(); }
  }
  for (const [role, path] of (process.argv.includes("--local-only") ? [] : [["ADMINISTRATOR", "/admin/course-offerings"], ["COORDINATOR", "/coordinator/standard-schedules"], ["COORDINATOR", "/coordinator/extra-hours-requests"], ["ADMINISTRATOR", "/admin/bachelor-offerings"]])) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.addInitScript(role => { localStorage.setItem("gucToken", "fixture"); localStorage.setItem("gucUser", JSON.stringify({ id: "u1", fullName: "Test User", role })); }, role);
    await page.route("https://fonts.googleapis.com/**", r => r.fulfill({ body: "", contentType: "text/css" }));
    await page.route("http://localhost:5000/api/**", r => {
      const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
      if (r.request().method() === "OPTIONS") return r.fulfill({ status: 204, headers });
      assert.equal(r.request().method(), "GET");
      return r.fulfill({ json: empty, headers });
    });
    await page.goto(origin + path);
    await page.getByRole("button", { name: "Open filters", exact: true }).click();
    const panel = page.locator(".coordinator-filters-card:visible");
    await page.waitForFunction(() => document.querySelector(".coordinator-filters-card:not([hidden])")?.getBoundingClientRect().width >= 319);
    assert.equal(Math.round((await panel.boundingBox()).width), 320);
    for (const control of await panel.locator("select, input:not([type=checkbox])").all()) {
      assert(await control.evaluate(e => e.getBoundingClientRect().height >= 44 && getComputedStyle(e).borderRadius === "14px"));
    }
    console.log(`PASS filter-only page ${path}: catalogue panel and field styling; no new search logic`);
    await page.close();
  }
  const local = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await local.addInitScript(() => localStorage.setItem("gucUser", JSON.stringify({ role: "ADVISOR" })));
  await local.route("https://fonts.googleapis.com/**", r => r.fulfill({ body: "", contentType: "text/css" }));
  await local.goto(origin + "/login");
  await local.evaluate(async () => {
    const [React, ReactDOM, { AuthProvider }, { default: HistoryFilters }] = await Promise.all([
      import("/node_modules/.vite/deps/react.js"), import("/node_modules/.vite/deps/react-dom_client.js"),
      import("/src/context/AuthContext.jsx"), import("/src/pages/ScheduleHistoryFilters.jsx"),
    ]);
    const node = document.createElement("div"); node.style.cssText = "width:340px;max-width:100%;margin:20px";
    document.body.replaceChildren(node);
    const createRoot = ReactDOM.createRoot || ReactDOM.default.createRoot;
    const createElement = React.createElement || React.default.createElement;
    createRoot(node).render(createElement(AuthProvider, null, createElement(HistoryFilters, { onApply: values => { window.appliedHistoryFilters = values; } })));
  });
  await local.getByRole("button", { name: "Search history", exact: true }).click();
  await local.getByRole("searchbox", { name: "Search history", exact: true }).fill(" Sara ");
  await local.getByLabel("Filters", { exact: true }).click();
  await local.getByLabel("Action type", { exact: true }).selectOption("PROCESSED");
  await local.getByRole("button", { name: "Apply filters", exact: true }).click();
  assert.deepEqual(await local.evaluate(() => window.appliedHistoryFilters), { search: "Sara", action: "PROCESSED" });
  await local.getByRole("button", { name: "Clear filters", exact: true }).click();
  assert.deepEqual(await local.evaluate(() => window.appliedHistoryFilters), {});
  assert.equal(await local.locator(".coordinator-filters-card .table-header-search").count(), 0);
  console.log("PASS local student schedule history: separate controls preserve staged search/filter apply and clear behavior");
  await local.close();
} finally { await browser.close(); await vite.close(); }
