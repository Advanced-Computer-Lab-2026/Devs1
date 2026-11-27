import assert from "node:assert/strict";
import { readFile, mkdir } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";

// Actual React -> Express/Joi/auth -> disposable MongoDB, invoked by server test --ui.
export async function runUnifiedHistoryUi({ baseUrl, viewers, bearer }) {
  const root = fileURLToPath(new URL(".", import.meta.url));
  const server = await createServer({ root, cacheDir: "node_modules/.vite-unified-history", logLevel: "error", server: { host: "127.0.0.1", port: 0 } });
  await server.listen();
  let browser;
  try {
    browser = await chromium.launch({ channel: "msedge", headless: true });
    const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
    const open = async role => {
      const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
      await context.addInitScript(({ user, token }) => { localStorage.setItem("gucToken", token); localStorage.setItem("gucUser", JSON.stringify(user)); }, { user: viewers[role], token: bearer(viewers[role]).slice(7) });
      return context;
    };
    const context = await open("COORDINATOR");
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    let mode = "normal", release, held, writes = 0;
    await context.route("https://fonts.googleapis.com/**", route => route.fulfill({ contentType: "text/css", body: "" }));
    await context.route("http://localhost:5000/api/**", async route => {
      const request = route.request();
      const url = new URL(request.url());
      const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
      if (request.method() !== "GET") writes++;
      if (url.pathname === "/api/schedule-activities" && mode === "loading") await held;
      if (url.pathname === "/api/schedule-activities" && mode === "error") return route.fulfill({ status: 503, headers, json: { message: "History temporarily unavailable." } });
      if (!url.pathname.includes("schedule-activities")) return route.fulfill({ headers, json: { notifications: [], summary: { studentCount: 0, withPendingWork: 0, requestsAwaitingAction: 0, waitingOn: {} } } });
      const response = await route.fetch({ url: `${baseUrl}${url.pathname}${url.search}` });
      return route.fulfill({ response, headers: { ...response.headers(), ...headers } });
    });
    const table = page.getByRole("table", { name: "Schedule activity history", exact: true });
    const rows = table.locator("tbody tr:not([aria-hidden])");
    const settle = async count => {
      await page.waitForFunction(() => !document.querySelector(".content-skeleton"));
      await table.waitFor();
      // Filter changes update the URL before the new request settles; wait for it.
      await page.waitForFunction((expected) => document.querySelectorAll(
        'table[aria-label="Schedule activity history"] tbody tr:not([aria-hidden])').length === expected,
      count, { timeout: 10000 }).catch(() => {});
      assert.equal(await rows.count(), count);
    };
    const downloadCsv = async () => {
      const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Export CSV", exact: true }).click()]);
      return readFile(await download.path(), "utf8");
    };
    await page.goto(origin + "/schedule-history?search=Sara&occurredFrom=2026-11-16&occurredTo=2026-11-16");
    await page.waitForURL(/\/coordinator\/schedule-history\?/);
    await settle(10);
    const params = new URL(page.url()).searchParams;
    assert.equal(params.get("from"), "2026-11-16");
    assert.equal(params.get("to"), "2026-11-16");
    assert.equal(params.has("occurredFrom"), false);
    await page.getByRole("button", { name: "Open filters" }).click();
    const from = page.getByRole("textbox", { name: "From date", exact: true });
    assert.equal(await from.inputValue(), "16/11/2026");
    await from.fill("15/11/2026");
    await page.waitForURL((url) => url.searchParams.get("from") === "2026-11-15");
    await from.fill("16/11/2026");
    await page.waitForURL((url) => url.searchParams.get("from") === "2026-11-16");
    await page.getByLabel("Action type", { exact: true }).selectOption("REOPENED");
    await settle(5);
    assert.match(await rows.first().locator("td").nth(5).textContent(), /^16\/11\/2026, /);
    for (const text of ["Winter 2026/2027", "Dr. Sara Advisor", "history-advisor@guc.edu.eg", "Advisor"]) assert((await table.innerText()).includes(text));
    assert.equal(await table.getByRole("columnheader").count(), 7);
    const filteredCsv = await downloadCsv();
    assert.equal((filteredCsv.match(/,REOPENED,/g) || []).length, 5);
    assert.match(filteredCsv, /Academic Term/);
    await page.getByRole("button", { name: "Clear filters", exact: true }).click();
    await settle(10);
    await page.getByRole("button", { name: "Close filters" }).click();
    await page.getByRole("button", { name: "Next", exact: true }).click(); await settle(10);
    await page.getByRole("button", { name: "Next", exact: true }).click(); await settle(7);
    assert(await page.getByRole("button", { name: "Next", exact: true }).isDisabled());
    const allCsv = await downloadCsv();
    assert.equal((allCsv.match(/,(?:PROCESSED|REOPENED),/g) || []).length, 27, "Export includes all filtered pages");
    console.log("PASS legacy redirect, complete fields, combined filters, paging and real filtered/all-pages CSV downloads");
    await page.goto(origin + "/coordinator/schedule-history?search=missing");
    await page.getByText("No schedule activity records match your search and filters.", { exact: true }).waitFor();
    await page.goto(origin + "/coordinator/schedule-history?from=2026-11-18&to=2026-11-16");
    await page.getByRole("alert").waitFor();
    assert(await page.getByRole("button", { name: "Export CSV", exact: true }).isDisabled());
    mode = "error";
    await page.goto(origin + "/coordinator/schedule-history");
    await page.getByText("History temporarily unavailable.").waitFor();
    mode = "normal";
    await page.getByRole("button", { name: "Retry history" }).click(); await settle(10);
    mode = "loading"; held = new Promise(resolve => { release = resolve; });
    assert.equal(await page.getByRole("button", { name: /refresh/i }).count(), 0, "the page has no Refresh button");
    await page.reload();
    await table.locator(".skeleton-block").first().waitFor();
    assert(await table.locator(".skeleton-block:visible").count() > 0);
    assert.equal(await table.locator(".loading-indicator").count(), 0);
    assert.match(await page.locator(".skeleton-status").innerText(), /Loading schedule activity history/);
    mode = "normal"; release(); await settle(10);
    console.log("PASS empty/invalid-date/error/retry/reload and skeleton-only feedback");
    const output = path.join(os.tmpdir(), "devs1-unified-history-date-verification");
    await mkdir(output, { recursive: true });
    await page.screenshot({ path: path.join(output, "desktop.png"), fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.getByRole("button", { name: "Open filters" }).click();
    assert(await page.getByRole("searchbox", { name: "Search history" }).isVisible());
    await page.screenshot({ path: path.join(output, "mobile.png"), fullPage: true });
    await page.getByRole("button", { name: "Close filters" }).click();
    await page.goto(origin + "/home");
    assert.equal(await page.locator('a[href="/schedule-history"]').count(), 0);
    assert(await page.locator('a[href="/coordinator/schedule-history"]').count() > 0);
    const admin = await open("ADMINISTRATOR");
    await admin.route("http://localhost:5000/api/**", route => route.fulfill({ json: { activities: [], notifications: [] }, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" } }));
    const adminPage = await admin.newPage();
    await adminPage.goto(origin + "/schedule-history?action=PROCESSED");
    await adminPage.waitForURL(/\/admin\/schedule-history\?action=PROCESSED/);
    await adminPage.goto(origin + "/home");
    assert.equal(await adminPage.locator('a[href="/schedule-history"]').count(), 0);
    assert(await adminPage.locator('a[href="/admin/schedule-history"]').count() > 0);
    assert.equal(writes, 0); assert.deepEqual(errors, []);
    await admin.close(); await context.close();
    console.log("PASS mobile containment, single navigation destination per role, admin alias and no mutations/runtime errors");
  } finally { await browser?.close(); await server.close(); }
}
