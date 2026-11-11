// Course offering reads with deliberately held API responses. No backend/DB.
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";

const root = fileURLToPath(new URL(".", import.meta.url));
const evidence = new URL("../docs/review-2026-11-10/offering-loading-ui.json", import.meta.url);
const captures = new URL("../docs/screenshots/offering-loading/", import.meta.url);
const term = { _id: "a".repeat(24), academicYear: "2026/2027", season: "WINTER" };
const createdTerm = { _id: "b".repeat(24), academicYear: "2026/2027", season: "SPRING" };
const makeOffering = (id, code, academicTerm = term) => ({ id, courseDetails: { code, name: code === "CSEN 701" ? "Computer Systems Architecture" : "Digital Systems" },
  academicTerm: academicTerm._id, academicTermDetails: academicTerm, publicationStatus: "PUBLISHED", curriculum: { isComplete: true },
  curriculumWarnings: [], conflictFlags: [], totalRemainingCapacity: 20, totalCapacity: 40, totalAssignedStudents: 20 });
const offerings = [makeOffering("course-one", "CSEN 701"), makeOffering("course-two", "CSEN 703")];
const errors = [];
const unexpected = [];
const results = [];
const contexts = [];
const fixtures = [];
const releases = [];
const gate = () => { let release; const promise = new Promise(resolve => { release = resolve; }); releases.push(release); return { promise, release }; };
const check = async (name, run) => { await run(); results.push({ name, status: "PASS" }); console.log(`PASS ${name}`); };
const settle = (page) => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
const vite = await createServer({ root, cacheDir: "node_modules/.vite-offering-loading", logLevel: "error", server: { host: "127.0.0.1", port: 0, hmr: false } });
let browser;
try {
  await mkdir(captures, { recursive: true }); await vite.listen();
  const origin = `http://127.0.0.1:${vite.httpServer.address().port}`;
  browser = await chromium.launch({ channel: "msedge", headless: true });
  const setup = async ({ state: navigationState = null, holdTerms = false, failTerms = false } = {}) => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } }); contexts.push(context);
    const fixture = { termsGate: holdTerms ? gate() : null, termsReleased: !holdTerms, failTerms, termReads: 0, reads: [], oldFilterGate: null, oldFilterReads: 0 };
    fixtures.push(fixture);
    await context.addInitScript(({ appOrigin, navigationState }) => {
      if (location.origin !== appOrigin) return;
      localStorage.setItem("gucToken", "isolated-offering-loading");
      localStorage.setItem("gucUser", JSON.stringify({ id: "offering-reviewer", role: "ADMINISTRATOR", fullName: "Offering Reviewer" }));
      localStorage.setItem("guc-theme", "light");
      if (navigationState) history.replaceState({ usr: navigationState, key: "offering-return-fixture", idx: 0 }, "", location.href);
    }, { appOrigin: origin, navigationState });
    await context.route(/https:\/\/fonts\.(googleapis|gstatic)\.com\//, route => route.abort());
    await context.route("http://localhost:5000/**", async route => {
      const request = route.request(); const url = new URL(request.url());
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204, body: "" });
      const reply = async (json, status = 200) => {
        try { await route.fulfill({ status, json }); }
        catch (error) { if (!request.failure()?.errorText?.includes("ABORTED")) throw error; }
      };
      if (request.method() !== "GET") { unexpected.push(`${request.method()} ${url.pathname}`); return reply({ message: "Writes forbidden in this read test." }, 405); }
      if (url.pathname === "/api/notifications") return reply({ notifications: [] });
      if (url.pathname === "/api/academic-terms") {
        fixture.termReads++;
        if (fixture.termsGate) await fixture.termsGate.promise;
        if (fixture.failTerms) return reply({ message: "Academic term options temporarily unavailable." }, 503);
        return reply({ terms: [term, createdTerm] });
      }
      if (url.pathname === "/api/course-offerings") {
        fixture.reads.push({ query: Object.fromEntries(url.searchParams), whileTermsUnresolved: !fixture.termsReleased });
        if (url.searchParams.get("major") === "CS" && fixture.oldFilterGate) {
          fixture.oldFilterReads++;
          await fixture.oldFilterGate.promise;
          return reply({ offerings: [makeOffering("stale-course", "OLD 901")] });
        }
        if (url.searchParams.get("major") === "DMET") return reply({ offerings: [makeOffering("latest-course", "NEW 702")] });
        if (url.searchParams.get("academicTerm") === createdTerm._id) return reply({ offerings: [makeOffering("created-course", "CREATED 701", createdTerm)] });
        return reply({ offerings });
      }
      unexpected.push(`${request.method()} ${url.pathname}`); return reply({ message: "No isolated offering fixture." }, 404);
    });
    const page = await context.newPage(); page.setDefaultTimeout(12000); page.on("pageerror", error => errors.push(error.message));
    return { page, fixture, releaseTerms: () => { fixture.termsReleased = true; fixture.termsGate?.release(); } };
  };

  const ordinary = await setup({ holdTerms: true });
  const page = ordinary.page;
  await check("Ordinary offering records render while academic-term options are still unresolved", async () => {
    await page.goto(`${origin}/admin/course-offerings`);
    await page.getByRole("button", { name: "Details for CSEN 701", exact: true }).waitFor();
    assert.equal(ordinary.fixture.termsReleased, false);
    assert.equal(ordinary.fixture.termReads, 1);
    assert.deepEqual(ordinary.fixture.reads, [{ query: {}, whileTermsUnresolved: true }]);
    assert.equal(await page.locator('select[name="academicTerm"] option').count(), 1);
    assert.equal(await page.getByRole("status").filter({ hasText: "Loading course offerings" }).count(), 0);
    ordinary.releaseTerms();
    await page.locator(`select[name="academicTerm"] option[value="${createdTerm._id}"]`).waitFor({ state: "attached" });
    assert.equal(ordinary.fixture.reads.length, 1, "Term completion does not refetch an ordinary result");
  });
  await check("Default results use the full width and search/Details close retains context and focus", async () => {
    const geometry = await page.evaluate(() => ({ work: document.querySelector(".offering-workbench").getBoundingClientRect().width,
      results: document.querySelector(".offering-results-surface").getBoundingClientRect().width,
      preview: getComputedStyle(document.querySelector(".offering-preview")).display }));
    assert.ok(Math.abs(geometry.work - geometry.results) < 2, JSON.stringify(geometry));
    assert.equal(geometry.preview, "none");
    const reads = ordinary.fixture.reads.length;
    await page.getByLabel("Find a course offering", { exact: true }).fill("701");
    assert.equal(await page.locator(".offerings-table tbody tr").count(), 1);
    const details = page.getByRole("button", { name: "Details for CSEN 701", exact: true });
    await details.click();
    await page.getByRole("heading", { name: "CSEN 701", exact: true }).waitFor();
    assert.equal(await page.locator(".offering-workbench").evaluate(node => node.classList.contains("has-preview")), true);
    await page.getByRole("button", { name: "Close offering preview", exact: true }).click();
    assert.equal(await details.evaluate(node => node === document.activeElement), true);
    assert.equal(await page.getByLabel("Find a course offering", { exact: true }).inputValue(), "701");
    assert.equal(await page.locator(".offering-workbench").evaluate(node => node.classList.contains("has-preview")), false);
    assert.equal(ordinary.fixture.reads.length, reads, "Local search and preview do not read records again");
    await page.screenshot({ path: fileURLToPath(new URL("full-width-light.png", captures)) });
  });
  await check("A superseded filter request is aborted and cannot overwrite the latest filtered records", async () => {
    await page.getByRole("button", { name: "Clear course search", exact: true }).click();
    ordinary.fixture.oldFilterGate = gate();
    await page.locator(".filter-trigger").click();
    const major = page.locator('select[name="major"]');
    const oldStarted = page.waitForRequest(request => new URL(request.url()).pathname === "/api/course-offerings" && new URL(request.url()).searchParams.get("major") === "CS");
    await major.selectOption("CS"); await oldStarted;
    const aborted = page.waitForEvent("requestfailed", { predicate: request => new URL(request.url()).pathname === "/api/course-offerings" && new URL(request.url()).searchParams.get("major") === "CS" });
    await major.selectOption("DMET");
    await page.getByRole("button", { name: "Details for NEW 702", exact: true }).waitFor();
    const failed = await aborted;
    assert.match(failed.failure().errorText, /ABORTED/);
    ordinary.fixture.oldFilterGate.release(); await settle(page);
    assert.equal(await page.getByRole("button", { name: "Details for OLD 901", exact: true }).count(), 0);
    assert.equal(await major.inputValue(), "DMET");
    assert.equal(await page.getByRole("alert").count(), 0);
    await page.locator(".filter-popover-footer button").click();
  });
  await check("Filtered Details and search remain usable on a dark phone layout", async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: "Switch to dark mode", exact: true }).click();
    await page.getByLabel("Find a course offering", { exact: true }).fill("NEW");
    await page.getByRole("button", { name: "Details for NEW 702", exact: true }).click();
    await page.getByRole("heading", { name: "NEW 702", exact: true }).waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.getByRole("button", { name: "Close offering preview", exact: true }).click();
    assert.equal(await page.getByLabel("Find a course offering", { exact: true }).inputValue(), "NEW");
    assert.equal(await page.locator(".offering-preview").isVisible(), false);
    await page.evaluate(() => scrollTo(0, 0));
    await page.screenshot({ path: fileURLToPath(new URL("filtered-mobile-dark.png", captures)), fullPage: true });
  });

  const created = await setup({ holdTerms: true, state: { academicTerm: createdTerm._id, publicationStatus: "PUBLISHED", message: "Offering created." } });
  await check("A create/duplicate return waits for its term and makes only the correctly scoped list read", async () => {
    await created.page.goto(`${origin}/admin/course-offerings`);
    await created.page.getByRole("status").filter({ hasText: "Loading course offerings" }).waitFor();
    await settle(created.page);
    assert.equal(created.fixture.termReads, 1);
    assert.deepEqual(created.fixture.reads, [], "No unfiltered read is sent during term resolution");
    created.releaseTerms();
    await created.page.getByRole("button", { name: "Details for CREATED 701", exact: true }).waitFor();
    assert.deepEqual(created.fixture.reads, [{ query: { academicTerm: createdTerm._id, publicationStatus: "PUBLISHED" }, whileTermsUnresolved: false }]);
    assert.equal(await created.page.locator('select[name="academicTerm"]').inputValue(), createdTerm._id);
    assert.equal(await created.page.locator('select[name="publicationStatus"]').inputValue(), "PUBLISHED");
  });
  const unavailable = await setup({ failTerms: true });
  await check("Academic-term options can fail and retry without blocking or reloading ordinary offering records", async () => {
    await unavailable.page.goto(`${origin}/admin/course-offerings`);
    await unavailable.page.getByRole("button", { name: "Details for CSEN 701", exact: true }).waitFor();
    await unavailable.page.getByRole("alert").filter({ hasText: "Academic term options temporarily unavailable" }).waitFor();
    unavailable.fixture.failTerms = false;
    await unavailable.page.getByRole("button", { name: "Retry academic terms", exact: true }).click();
    await unavailable.page.locator(`select[name="academicTerm"] option[value="${createdTerm._id}"]`).waitFor({ state: "attached" });
    assert.equal(unavailable.fixture.termReads, 2);
    assert.equal(unavailable.fixture.reads.length, 1);
    assert.equal(await unavailable.page.getByRole("alert").count(), 0);
  });
  await check("No unexpected API calls or unhandled browser errors", async () => { assert.deepEqual(unexpected, []); assert.deepEqual(errors, []); });
  await writeFile(evidence, JSON.stringify({ passed: results.length, results, reads: fixtures.map(fixture => ({ termReads: fixture.termReads, listReads: fixture.reads })), errors, unexpected,
    performanceClaim: "Controlled request ordering and cancellation only; no deployed latency benchmark", api: "isolated fixtures", database: "not used" }, null, 2));
  console.log(`${results.length} offering loading UI checks passed.`);
} finally {
  releases.forEach(release => release());
  await Promise.all(contexts.map(context => context.unrouteAll({ behavior: "wait" })));
  await browser?.close(); await vite.close();
}
