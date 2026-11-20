// Invoked by testSuiteReq125.js --ui against the actual API and isolated MongoDB.
import assert from "node:assert/strict";
import { createServer } from "vite";
import { chromium } from "playwright";
import { fileURLToPath } from "node:url";
import path from "node:path";

export async function runScheduleHistorySearchUi({ baseUrl, viewers, bearer, test }) {
  const root = fileURLToPath(new URL(".", import.meta.url));
  const vite = await createServer({ root, configFile: path.join(root, "vite.config.js"), logLevel: "error", server: { host: "127.0.0.1", port: 0 } });
  let browser;
  const pending = [];
  try {
    await vite.listen();
    browser = await chromium.launch({ channel: process.env.HISTORY_BROWSER_CHANNEL, headless: true });
    const page = await (await browser.newContext()).newPage();
    page.setDefaultTimeout(15000);
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.route("https://fonts.googleapis.com/**", (route) => route.fulfill({ contentType: "text/css", body: "" }));
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET, OPTIONS" };
    let mode = "normal";
    let lastQuery = {};
    await page.route("http://localhost:5000/api/**", async (route) => {
      const url = new URL(route.request().url());
      if (route.request().method() === "OPTIONS") return route.fulfill({ headers, status: 204, body: "" });
      if (url.pathname.endsWith("/schedule-history")) {
        assert.equal(route.request().method(), "GET");
        lastQuery = Object.fromEntries(url.searchParams);
        if (mode === "delay") await new Promise((resolve) => pending.push(resolve));
        if (mode === "error") return route.fulfill({ headers, status: 500, json: { message: "Unable to load the schedule history." } });
      }
      const response = await route.fetch({ url: `${baseUrl}${url.pathname}${url.search}` });
      await route.fulfill({ response, headers: { ...response.headers(), ...headers } });
    });
    const webUrl = `http://127.0.0.1:${vite.httpServer.address().port}`;
    const enter = async (viewer, target = "/schedule-history") => {
      await page.goto(webUrl);
      await page.evaluate(({ user, token }) => {
        localStorage.setItem("gucUser", JSON.stringify({ ...user, fullName: "History Staff" }));
        localStorage.setItem("gucToken", token);
      }, { user: viewer, token: bearer(viewer).slice(7) });
      await page.goto(`${webUrl}${target}`);
      if (target === "/schedule-history") await page.getByRole("button", { name: "Open filters" }).click();
    };
    const form = () => page.getByRole("form", { name: "Schedule history filters" });
    const history = () => page.getByRole("region", { name: "Schedule history" });
    const historyRows = () => history().locator("tbody tr:not([aria-hidden])");
    const count = async (number) => {
      await history().getByText(`${number} recorded action${number === 1 ? "" : "s"}`, { exact: true }).waitFor();
      assert.equal(await historyRows().count(), number);
    };
    const search = async (text) => {
      await form().getByRole("searchbox", { name: "Search history" }).fill(text);
      await form().getByRole("button", { name: "Apply filters" }).click();
    };
    await test("UI: Coordinator searches a student ID with Enter and sees matching records only", async () => {
      await enter(viewers.coordinator);
      await count(6);
      await form().getByRole("searchbox", { name: "Search history" }).fill("61-00001");
      await form().getByRole("searchbox", { name: "Search history" }).press("Enter");
      await count(4);
      assert.ok((await historyRows().allTextContents()).every((row) => row.includes("61-00001")));
    });
    await test("UI: staff name and GUC email searches use case-insensitive recorded details", async () => {
      await search(" sArA ");
      await count(2);
      assert.equal(lastQuery.search, "sArA");
      assert.ok((await historyRows().allTextContents()).every((row) => row.includes("Sara Advisor")));
      await search("HISTORY.STAFF@GUC.EDU.EG");
      await count(1);
      await history().getByText("Dr. A+B (History)", { exact: true }).waitFor();
      await search("[Reviewer].*");
      await history().getByText("Special [Reviewer].*", { exact: true }).waitFor();
    });
    await test("UI: search intersects action/date filters, refresh retains search, clear resets everything", async () => {
      await form().getByLabel("Action type").selectOption("REOPENED");
      await form().getByLabel("From date").fill("2026-11-08");
      await form().getByLabel("To date").fill("2026-11-08");
      await search("61-00001");
      await count(1);
      await history().getByText("Dr. A+B (History)", { exact: true }).waitFor();
      await page.getByRole("button", { name: "Refresh", exact: true }).click();
      await count(1);
      assert.deepEqual(lastQuery, { search: "61-00001", action: "REOPENED", occurredFrom: "2026-11-08", occurredTo: "2026-11-08" });
      await search("sara");
      await history().getByText("No schedule activity matches these filters.").waitFor();
      await form().getByRole("button", { name: "Clear filters" }).click();
      await count(6);
      assert.equal(await form().getByRole("searchbox").inputValue(), "");
      assert.deepEqual(lastQuery, {});
      assert.equal(await form().getByRole("searchbox").getAttribute("maxlength"), "100");
    });
    await test("UI: overlapping searches retain the newest selection and hide stale rows", async () => {
      mode = "delay";
      await search("sara");
      await page.getByText("Loading schedule history...", { exact: true }).waitFor();
      assert.equal(await historyRows().count(), 0);
      const deadline = Date.now() + 10000;
      while (!pending.length) {
        if (Date.now() > deadline) throw new Error("Delayed search did not begin");
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      mode = "normal";
      await search("61-00001");
      await count(4);
      pending.splice(0).forEach((resolve) => resolve());
      await page.waitForLoadState("networkidle");
      await count(4);
    });
    await test("UI: failed search hides stale results and retry preserves the search", async () => {
      mode = "error";
      await search("sara");
      await page.getByRole("alert").getByText("Unable to load the schedule history.").waitFor();
      assert.equal(await historyRows().count(), 0);
      mode = "normal";
      await page.getByRole("button", { name: "Retry", exact: true }).click();
      await count(2);
      assert.equal(lastQuery.search, "sara");
    });
    await test("UI: Administrator searches global history and selected-student history remains scoped", async () => {
      await enter(viewers.admin);
      await count(6);
      await search("coordinator@guc.edu.eg");
      await count(2);
      await enter(viewers.admin, "/admin/students");
      await page.getByRole("button", { name: "View details for Advising One" }).click();
      const panel = page.getByRole("dialog").getByRole("region", { name: "Schedule history" });
      await panel.locator("tbody tr").first().waitFor();
      await panel.getByRole("searchbox", { name: "Search history" }).fill("61-00002");
      await panel.getByRole("button", { name: "Apply filters" }).click();
      await panel.getByText("No schedule activity matches these filters.").waitFor();
      await panel.getByRole("searchbox").fill("Sara");
      await panel.getByRole("button", { name: "Apply filters" }).click();
      await panel.getByText("Sara Advisor", { exact: true }).waitFor();
      assert.equal(await panel.locator("tbody tr").count(), 1);
    });
    await test("UI: search and results fit a phone-width screen without page overflow", async () => {
      await page.setViewportSize({ width: 390, height: 844 });
      await enter(viewers.admin);
      await count(6);
      await search("61-00002");
      await count(2);
      const widths = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
      assert.ok(widths[0] <= widths[1], JSON.stringify(widths));
      assert.deepEqual(errors, []);
    });
  } finally {
    pending.splice(0).forEach((resolve) => resolve());
    if (browser) await browser.close();
    await vite.close();
  }
}
