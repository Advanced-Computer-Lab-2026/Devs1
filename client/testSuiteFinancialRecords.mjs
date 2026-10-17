import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createServer } from "vite";

export async function runFinancialRecordsUi({ baseUrl, coordinator, administrator, advisorUser, studentUser, token, requestId, check }) {
  const moduleName = process.env.FINANCIAL_RECORDS_PLAYWRIGHT_MODULE || "playwright";
  const imported = await import(path.isAbsolute(moduleName) ? pathToFileURL(moduleName).href : moduleName);
  const { chromium } = imported.default || imported;
  const root = fileURLToPath(new URL(".", import.meta.url));
  const vite = await createServer({ root, configFile: path.join(root, "vite.config.js"), logLevel: "error", server: { host: "127.0.0.1", port: 0 } });
  let browser;
  const errors = [];
  let writes = 0;
  try {
    await vite.listen();
    const webUrl = `http://127.0.0.1:${vite.httpServer.address().port}`;
    browser = await chromium.launch({ channel: process.env.FINANCIAL_RECORDS_BROWSER_CHANNEL || "msedge", headless: true });
    const open = async (user) => {
      const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
      if (user) await context.addInitScript(({ user, token }) => {
        localStorage.setItem("gucToken", token); localStorage.setItem("gucUser", JSON.stringify(user));
      }, { user: { id: String(user._id), role: user.role, fullName: user.fullName, email: user.email, studentType: "ADVISING" }, token: token(user) });
      const state = { mode: "normal", release: null };
      await context.route("http://localhost:5000/**", async (route) => {
        const request = route.request(); if (request.method() !== "GET") writes++;
        const url = new URL(request.url());
        if (url.pathname.startsWith("/api/financial-records")) {
          if (state.mode === "loading") await new Promise((resolve) => { state.release = resolve; });
          if (state.mode === "error") return route.fulfill({ status: 500, json: { message: "Unable to load financial records." } });
          const response = await route.fetch({ url: `${baseUrl}${url.pathname}${url.search}` });
          return route.fulfill({ response });
        }
        return route.fulfill({ json: { notifications: [], unreadCount: 0, count: 0 } });
      });
      const page = await context.newPage(); page.setDefaultTimeout(15000);
      page.on("pageerror", (error) => errors.push(error.message));
      return { context, page, state };
    };
    const { page, state } = await open(coordinator);
    const waitRows = async (count) => {
      if (count === 0) await page.getByText("No financial records match your search and filters.", { exact: true }).waitFor();
      else {
        await page.getByRole("table").waitFor();
        await page.waitForFunction((count) => document.querySelectorAll("tbody tr").length === count, count);
      }
    };
    const apply = async (count) => {
      const response = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/financial-records");
      await page.getByRole("button", { name: "Search & filter", exact: true }).click(); await response; await waitRows(count);
    };
    await check("UI Coordinator and Administrator can discover the financial records page", async () => {
      await page.goto(`${webUrl}/home`);
      await page.getByRole("link", { name: "View Financial Records" }).click(); await waitRows(12);
      const admin = await open(administrator);
      await admin.page.goto(`${webUrl}/home`);
      await admin.page.getByRole("link", { name: /Financial records/ }).click();
      await admin.page.getByRole("table").waitFor();
      assert.equal(await admin.page.locator("tbody tr").count(), 12);
      await admin.page.getByRole("link", { name: /^View details/ }).first().click();
      await admin.page.getByRole("heading", { name: "Student and extra-hours request" }).waitFor();
      await admin.context.close();
    });
    await check("UI searches all four identifiers and combines filters", async () => {
      for (const [search, count] of [["64-12345", 11], [requestId, 11], ["TX.[literal]+", 1], ["INST-SEARCH-2026", 1]]) {
        await page.getByLabel("Search financial records", { exact: true }).fill(search); await apply(count);
      }
      await page.getByLabel("Settlement option", { exact: true }).selectOption("DEFERRED");
      await page.getByLabel("Status", { exact: true }).selectOption("OUTSTANDING"); await apply(1);
      await page.getByRole("cell", { name: "INST-SEARCH-2026", exact: true }).waitFor();
    });
    await check("UI selected record details, refresh, and return preserve search filters", async () => {
      const before = new URL(page.url()).search;
      await page.getByRole("link", { name: "View details for INST-SEARCH-2026" }).click();
      await page.getByRole("heading", { name: "Student and extra-hours request" }).waitFor();
      await page.getByText("CSEN 199 · Financial test course", { exact: true }).waitFor();
      assert.equal(await page.locator("dt").filter({ hasText: /^Deferred-charge reference$/ }).locator("..").locator("dd").textContent(), "INST-SEARCH-2026");
      await page.reload(); await page.getByRole("heading", { name: "Student and extra-hours request" }).waitFor();
      await page.getByRole("link", { name: "Back to results", exact: true }).click(); await waitRows(1);
      assert.equal(new URL(page.url()).search, before);
      assert.equal(await page.getByLabel("Settlement option", { exact: true }).inputValue(), "DEFERRED");
    });
    await check("UI date filters include full day; reset, invalid range and empty results", async () => {
      await page.getByRole("button", { name: "Reset", exact: true }).click(); await waitRows(12);
      await page.getByLabel("Search financial records", { exact: true }).fill("unsubmitted draft");
      await page.getByRole("button", { name: "Reset", exact: true }).click(); await waitRows(12);
      assert.equal(await page.getByLabel("Search financial records", { exact: true }).inputValue(), "");
      await page.getByLabel("From date (Cairo)", { exact: true }).fill("2026-10-01");
      await page.getByLabel("To date (Cairo)", { exact: true }).fill("2026-10-01"); await apply(2);
      await page.getByRole("cell", { name: "BOUNDARY-1", exact: true }).waitFor();
      await page.getByRole("cell", { name: "BOUNDARY-2", exact: true }).waitFor();
      await page.getByLabel("From date (Cairo)", { exact: true }).fill("2026-10-02");
      await page.getByRole("button", { name: "Search & filter", exact: true }).click();
      await page.getByRole("alert").filter({ hasText: "The start date must not be after the end date." }).waitFor();
      await page.getByLabel("From date (Cairo)", { exact: true }).fill("2026-10-01"); await apply(2);
      assert.equal(await page.getByRole("alert").count(), 0);
      await page.getByRole("button", { name: "Reset", exact: true }).click(); await waitRows(12);
      await page.getByLabel("Search financial records", { exact: true }).fill("DOES-NOT-EXIST"); await apply(0);
    });
    await check("UI pagination and direct links preserve page selection", async () => {
      await page.goto(`${webUrl}/financial-records?pageSize=2`); await waitRows(2);
      await page.getByRole("button", { name: "Next", exact: true }).click();
      await page.getByText("Page 2 of 6", { exact: true }).waitFor();
      await page.getByRole("link", { name: /^View details/ }).first().click();
      await page.getByRole("heading", { name: "Student and extra-hours request" }).waitFor();
      await page.getByRole("link", { name: "Back to results", exact: true }).click();
      await page.getByText("Page 2 of 6", { exact: true }).waitFor();
      await page.goto(`${webUrl}/financial-records?page=100`);
      await page.getByText("No financial records on this page.", { exact: true }).waitFor();
      await page.getByRole("button", { name: "First page", exact: true }).click(); await waitRows(12);
    });
    await check("UI loading, error retry, and missing-record detail states", async () => {
      state.mode = "loading"; await page.goto(`${webUrl}/financial-records`);
      await page.getByRole("status").filter({ hasText: "Loading financial records" }).waitFor();
      state.mode = "normal"; state.release(); await waitRows(12);
      state.mode = "error"; await page.reload(); await page.getByRole("alert").waitFor();
      state.mode = "normal"; await page.getByRole("button", { name: "Try again", exact: true }).click(); await waitRows(12);
      await page.goto(`${webUrl}/financial-records/aaaaaaaaaaaaaaaaaaaaaaaa`);
      await page.getByRole("alert").filter({ hasText: "Financial record not found." }).waitFor();
    });
    await check("UI restricts staff pages for students, advisors and unauthenticated visitors", async () => {
      for (const user of [studentUser, advisorUser, null]) {
        const blocked = await open(user);
        for (const route of ["/financial-records", "/financial-records/aaaaaaaaaaaaaaaaaaaaaaaa"]) {
          await blocked.page.goto(`${webUrl}${route}`);
          await blocked.page.waitForURL(`${webUrl}${user ? "/home" : "/login"}`);
        }
        await blocked.context.close();
      }
    });
    await check("UI light/dark themes, mobile containment, read-only behavior and runtime errors", async () => {
      await page.goto(`${webUrl}/financial-records`); await waitRows(12);
      const outputDir = process.env.FINANCIAL_RECORDS_SCREENSHOT_DIR;
      if (outputDir) await page.screenshot({ path: path.join(outputDir, "financial-records-desktop.png"), fullPage: true });
      await page.setViewportSize({ width: 390, height: 844 });
      for (const theme of ["light", "dark"]) {
        await page.evaluate((theme) => { document.documentElement.dataset.theme = theme; }, theme);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
      }
      if (outputDir) await page.screenshot({ path: path.join(outputDir, "financial-records-mobile.png"), fullPage: true });
      await page.getByRole("link", { name: /^View details/ }).first().click();
      await page.getByRole("heading", { name: "Student and extra-hours request" }).waitFor();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
      if (outputDir) await page.screenshot({ path: path.join(outputDir, "financial-record-details-mobile.png"), fullPage: true });
      assert.equal(writes, 0); assert.deepEqual(errors, []);
    });
  } finally { if (browser) await browser.close(); await vite.close(); }
}
