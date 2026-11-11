// Actual routed filter controls with isolated HTTP fixtures; no database or writes.
import assert from "node:assert/strict";
import { createServer } from "vite";
import { chromium } from "playwright";
import { fileURLToPath } from "node:url";
import { mkdir, writeFile } from "node:fs/promises";

const root = fileURLToPath(new URL(".", import.meta.url));
const evidence = new URL("../docs/review-2026-11-10/compact-filters-ui.json", import.meta.url);
const captures = new URL("../docs/screenshots/compact-filters/", import.meta.url);
const term = { _id: "a".repeat(24), academicYear: "2026/2027", season: "WINTER", status: "ACTIVE" };
const previousTerm = { _id: "b".repeat(24), academicYear: "2025/2026", season: "WINTER", status: "INACTIVE" };
const project = { id: "c".repeat(24), code: "BACH 701", title: "Accessible Campus Tools", description: "A planning system", majors: ["CS"], supervisor: { fullName: "Dr. Sara Hassan", email: "sara@guc.edu.eg" } };
const offering = { id: "d".repeat(24), project, meetings: [{ day: "SUNDAY", startTime: "08:15", endTime: "09:45", location: "C3.101" }], publicationStatus: "DRAFT", assignedStudent: null };
const requests = [];
const unexpected = [];
const errors = [];
const results = [];
const check = async (name, run) => { await run(); results.push({ name, status: "PASS" }); console.log(`PASS ${name}`); };
const vite = await createServer({ root, cacheDir: "node_modules/.vite-compact-filters", logLevel: "error", server: { host: "127.0.0.1", port: 0 } });
let browser;
let context;
try {
  await mkdir(captures, { recursive: true });
  await vite.listen();
  const origin = `http://127.0.0.1:${vite.httpServer.address().port}`;
  browser = await chromium.launch({ channel: "msedge", headless: true });
  const setup = async (options = {}) => {
    const active = await browser.newContext({ viewport: { width: 1440, height: 900 }, ...options });
    await active.addInitScript(({ appOrigin }) => {
      if (location.origin !== appOrigin) return;
      localStorage.setItem("gucToken", "isolated-compact-filters");
      localStorage.setItem("gucUser", JSON.stringify({ id: "filter-reviewer", role: "ADMINISTRATOR", fullName: "Filter Reviewer" }));
      localStorage.setItem("guc-theme", "light");
    }, { appOrigin: origin });
    await active.route("http://localhost:5000/**", async route => {
      const request = route.request();
      const url = new URL(request.url());
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204, body: "" });
      requests.push({ method: request.method(), path: url.pathname, query: Object.fromEntries(url.searchParams) });
      if (request.method() !== "GET") {
        unexpected.push(`${request.method()} ${url.pathname}`);
        return route.fulfill({ status: 405, json: { message: "Writes are forbidden in this UI test." } });
      }
      if (url.pathname === "/api/notifications") return route.fulfill({ json: { notifications: [] } });
      if (url.pathname === "/api/academic-terms") return route.fulfill({ json: { terms: [term, previousTerm] } });
      if (url.pathname === "/api/academic-terms/active") return route.fulfill({ json: { term } });
      if (url.pathname === "/api/bachelor-projects") return route.fulfill({ json: { projects: [project] } });
      if (url.pathname === "/api/bachelor-offerings") return route.fulfill({ json: { offerings: url.searchParams.get("academicTerm") === previousTerm._id ? [offering] : [] } });
      unexpected.push(`${request.method()} ${url.pathname}`);
      return route.fulfill({ status: 404, json: { message: "No isolated fixture." } });
    });
    await active.route(/https:\/\/fonts\.(googleapis|gstatic)\.com\//, route => route.abort());
    return active;
  };
  context = await setup();
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  page.on("pageerror", error => errors.push(error.message));
  const trigger = () => page.locator(".filter-trigger");
  const noOverflow = async (target) => assert.equal(await target.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);

  await check("Bachelor offerings integrates the circular filter into its results header without an empty strip", async () => {
    await page.goto(`${origin}/admin/bachelor-offerings`);
    await page.getByText("No bachelor projects are offered in this term yet.", { exact: true }).waitFor();
    assert.equal(await page.locator(".directory-toolbar").count(), 0);
    assert.equal(await page.locator(".bachelor-offerings-heading .filter-trigger").count(), 1);
    const geometry = await page.evaluate(() => {
      const heading = document.querySelector(".page-heading-frame").getBoundingClientRect();
      const results = document.querySelector(".bachelor-offerings-results").getBoundingClientRect();
      const trigger = document.querySelector(".filter-trigger");
      const button = trigger.getBoundingClientRect();
      return { gap: results.top - heading.bottom, width: button.width, height: button.height, radius: getComputedStyle(trigger).borderRadius };
    });
    assert.ok(geometry.gap >= 0 && geometry.gap <= 30, JSON.stringify(geometry));
    assert.equal(geometry.width, 44); assert.equal(geometry.height, 44); assert.equal(geometry.radius, "50%");
    assert.equal(await trigger().getAttribute("aria-label"), "Filters, 1 active filter");
    await noOverflow(page);
    await page.screenshot({ path: fileURLToPath(new URL("bachelor-offerings-light.png", captures)), fullPage: true });
  });
  await check("Circular trigger explains itself on hover and keyboard, Escape and Done restore focus", async () => {
    await trigger().hover();
    await page.locator(".filter-trigger-tooltip").waitFor({ state: "visible" });
    await trigger().focus(); await page.keyboard.press("Space");
    assert.equal(await page.locator(".filter-panel").evaluate(details => details.open), true);
    await page.getByLabel("Academic term").focus();
    await page.keyboard.press("Escape");
    assert.equal(await page.locator(".filter-panel").evaluate(details => details.open), false);
    assert.equal(await trigger().evaluate(element => element === document.activeElement), true);
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: "Done", exact: true }).click();
    assert.equal(await page.locator(".filter-panel").evaluate(details => details.open), false);
    assert.equal(await trigger().evaluate(element => element === document.activeElement), true);
  });
  await check("Term filtering preserves query contract, selected term, count and offering actions", async () => {
    await trigger().click();
    await page.getByLabel("Academic term").selectOption(previousTerm._id);
    await page.getByRole("button", { name: "Done", exact: true }).click();
    await page.getByText(project.title, { exact: true }).waitFor();
    assert.equal(await page.locator(".bachelor-offerings-heading .panel-title").textContent(), "Winter 2025/2026");
    assert.match(await page.locator(".bachelor-offerings-controls").textContent(), /1 offering/);
    assert.ok(requests.some(request => request.path === "/api/bachelor-offerings" && request.query.academicTerm === previousTerm._id));
    assert.equal(await page.getByRole("button", { name: "Edit meetings", exact: true }).isEnabled(), true);
    assert.equal(await page.getByRole("button", { name: "Publish", exact: true }).isEnabled(), true);
    await trigger().click();
    assert.equal(await page.getByLabel("Academic term").inputValue(), previousTerm._id);
    await page.getByRole("heading", { name: "Bachelor offerings.", exact: true }).click();
    assert.equal(await page.locator(".filter-panel").evaluate(details => details.open), false);
  });
  await check("The same compact control preserves catalogue search/reset behavior", async () => {
    await page.goto(`${origin}/admin/bachelor-projects`);
    await page.getByText(project.title, { exact: true }).waitFor();
    await page.getByLabel("Search", { exact: true }).fill("Campus");
    await trigger().click();
    await page.getByRole("combobox", { name: /^Major/ }).selectOption("CS");
    await page.waitForRequest(request => new URL(request.url()).pathname === "/api/bachelor-projects" && new URL(request.url()).searchParams.get("major") === "CS");
    assert.equal(await trigger().getAttribute("aria-label"), "Filters, 1 active filter");
    await page.getByRole("button", { name: "Reset filters", exact: true }).click();
    assert.equal(await page.getByRole("combobox", { name: /^Major/ }).inputValue(), "");
    assert.equal(await page.getByLabel("Search", { exact: true }).inputValue(), "Campus");
    assert.equal(await trigger().getAttribute("aria-label"), "Filters");
    await page.getByRole("button", { name: "Done", exact: true }).click();
  });
  await check("Light and dark filters fit inside the desktop viewport and remain readable", async () => {
    await page.goto(`${origin}/admin/bachelor-offerings`);
    await page.getByText("No bachelor projects are offered in this term yet.", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Switch to dark mode", exact: true }).click();
    await trigger().click();
    const popover = await page.locator(".filter-popover").boundingBox();
    assert.ok(popover.x >= 0 && popover.x + popover.width <= 1440 && popover.y + popover.height <= 900);
    assert.equal(await page.locator("html").getAttribute("data-theme"), "dark");
    assert.ok(popover.width <= 341, "Single-field filters use a proportionate panel");
    await noOverflow(page);
    await page.locator(".filter-popover").evaluate(async element => { await Promise.all(element.getAnimations().map(animation => animation.finished)); });
    await page.screenshot({ path: fileURLToPath(new URL("bachelor-filters-dark.png", captures)), fullPage: true });
  });
  await check("Touch opens the same filter on phones without clipping controls or introducing page overflow", async () => {
    const mobile = await setup({ hasTouch: true, viewport: { width: 390, height: 844 } });
    try {
      const touchPage = await mobile.newPage(); touchPage.setDefaultTimeout(12000);
      touchPage.on("pageerror", error => errors.push(error.message));
      await touchPage.goto(`${origin}/admin/bachelor-offerings`);
      await touchPage.getByText("No bachelor projects are offered in this term yet.", { exact: true }).waitFor();
      await noOverflow(touchPage);
      await touchPage.locator(".filter-trigger").tap();
      const bounds = await touchPage.locator(".filter-popover").boundingBox();
      assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= 390 && bounds.y + bounds.height <= 844);
      await touchPage.getByLabel("Academic term").selectOption(previousTerm._id);
      await touchPage.getByRole("button", { name: "Done", exact: true }).tap();
      await touchPage.getByText(project.title, { exact: true }).waitFor();
      assert.equal(await touchPage.locator(".filter-panel").evaluate(details => details.open), false);
      await noOverflow(touchPage);
      await touchPage.screenshot({ path: fileURLToPath(new URL("bachelor-offerings-mobile.png", captures)), fullPage: true });
    } finally { await mobile.close(); }
  });
  await check("No unexpected API calls, writes or unhandled browser errors", async () => {
    assert.deepEqual(unexpected, []); assert.deepEqual(errors, []);
  });
  await writeFile(evidence, JSON.stringify({ passed: results.length, results, errors, unexpected, api: "isolated fixtures", database: "not used", screenshots: fileURLToPath(captures) }, null, 2));
  console.log(`${results.length} compact-filter UI checks passed.`);
} finally {
  await context?.unrouteAll({ behavior: "wait" });
  await browser?.close(); await vite.close();
}
