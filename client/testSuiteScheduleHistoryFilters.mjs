// Called by testSuiteReq124.js --ui: actual UI -> Express -> isolated MongoDB.
import assert from "node:assert/strict";
import { createServer } from "vite";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { chromium } from "playwright";

export async function runScheduleHistoryFiltersUi({ baseUrl, viewers, bearer, test }) {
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
    let calls = 0;
    await page.route("http://localhost:5000/api/**", async (route) => {
      const url = new URL(route.request().url());
      if (route.request().method() === "OPTIONS") return route.fulfill({ headers, status: 204, body: "" });
      if (url.pathname.endsWith("/schedule-history")) {
        assert.equal(route.request().method(), "GET");
        calls++;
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
    const filters = () => page.getByRole("form", { name: "Schedule history filters" });
    const history = () => page.getByRole("region", { name: "Schedule history" });
    const historyRows = () => history().locator("tbody tr:not([aria-hidden])");
    const count = async (number) => {
      await history().getByText(`${number} recorded action${number === 1 ? "" : "s"}`, { exact: true }).waitFor();
      assert.equal(await historyRows().count(), number);
    };
    await test("UI: Coordinator applies action and date filters through the real API and MongoDB", async () => {
      await enter(viewers.coordinator);
      await count(6);
      await filters().getByLabel("Action type").selectOption("REOPENED");
      await filters().getByRole("button", { name: "Apply filters" }).click();
      await count(2);
      assert.ok((await historyRows().allTextContents()).every((text) => text.includes("Reopened")));
      await filters().getByLabel("From date").fill("08/11/2026");
      await filters().getByLabel("To date").fill("08/11/2026");
      await filters().getByLabel("Action type").selectOption("PROCESSED");
      await filters().getByRole("button", { name: "Apply filters" }).click();
      await count(1);
      await history().getByText("61-00001", { exact: true }).waitFor();
    });
    await test("UI: invalid ranges stay local, unmatched filters explain empty results, clear restores history", async () => {
      const before = calls;
      await filters().getByLabel("From date").fill("10/11/2026");
      await filters().getByRole("button", { name: "Apply filters" }).click();
      await filters().getByRole("alert").getByText("The end date must be on or after the start date.").waitFor();
      assert.equal(calls, before);
      await filters().getByLabel("To date").fill("10/11/2026");
      await filters().getByLabel("Action type").selectOption("REOPENED");
      await filters().getByRole("button", { name: "Apply filters" }).click();
      await history().getByText("No schedule activity matches these filters.").waitFor();
      await filters().getByRole("button", { name: "Clear filters" }).click();
      await count(6);
      assert.equal(await filters().getByLabel("From date").inputValue(), "");
      assert.equal(await filters().getByLabel("Action type").inputValue(), "");
    });
    await test("UI: slow previous filters cannot replace the latest result", async () => {
      mode = "delay";
      await filters().getByLabel("Action type").selectOption("REOPENED");
      await filters().getByRole("button", { name: "Apply filters" }).click();
      await page.getByText("Loading schedule history...", { exact: true }).waitFor();
      assert.equal(await historyRows().count(), 0, "previous rows are hidden while loading");
      const deadline = Date.now() + 10000;
      while (!pending.length) {
        if (Date.now() > deadline) throw new Error("Delayed request did not start");
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      mode = "normal";
      await filters().getByLabel("Action type").selectOption("PROCESSED");
      await filters().getByRole("button", { name: "Apply filters" }).click();
      await count(4);
      pending.splice(0).forEach((resolve) => resolve());
      await page.waitForLoadState("networkidle");
      await count(4);
    });
    await test("UI: retry and refresh retain selected filters after an API failure", async () => {
      mode = "error";
      await filters().getByRole("button", { name: "Apply filters" }).click();
      await page.getByRole("alert").getByText("Unable to load the schedule history.").waitFor();
      assert.equal(await historyRows().count(), 0);
      mode = "normal";
      await page.getByRole("button", { name: "Retry", exact: true }).click();
      await count(4);
      await page.getByRole("button", { name: "Refresh", exact: true }).click();
      await count(4);
      assert.equal(await filters().getByLabel("Action type").inputValue(), "PROCESSED");
    });
    await test("UI: Administrator filters a selected student's history without other student rows", async () => {
      await enter(viewers.admin, "/admin/students");
      await page.getByRole("button", { name: "View details for Advising One" }).click();
      const panel = page.getByRole("dialog").getByRole("region", { name: "Schedule history" });
      await panel.locator("tbody tr").first().waitFor();
      await panel.getByLabel("Action type").selectOption("REOPENED");
      await panel.getByRole("button", { name: "Apply filters" }).click();
      await panel.getByText("Makeup result", { exact: true }).waitFor();
      assert.equal(await panel.locator("tbody tr").count(), 1);
      assert.equal(await panel.getByText("61-00002").count(), 0);
    });
    await test("UI: Administrator global filters work at phone width", async () => {
      await page.setViewportSize({ width: 390, height: 844 });
      await enter(viewers.admin);
      await count(6);
      await filters().getByLabel("Action type").selectOption("REOPENED");
      await filters().getByRole("button", { name: "Apply filters" }).click();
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
