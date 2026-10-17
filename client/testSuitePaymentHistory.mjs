import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createServer } from "vite";

export async function runPaymentHistoryUi({ baseUrl, user, token, check }) {
  const moduleName = process.env.PAYMENT_HISTORY_PLAYWRIGHT_MODULE || "playwright";
  const imported = await import(path.isAbsolute(moduleName) ? pathToFileURL(moduleName).href : moduleName);
  const { chromium } = imported.default || imported;
  const root = fileURLToPath(new URL(".", import.meta.url));
  const vite = await createServer({ root, configFile: path.join(root, "vite.config.js"), logLevel: "error",
    server: { host: "127.0.0.1", port: 0 } });
  let browser;
  try {
    await vite.listen();
    const webUrl = `http://127.0.0.1:${vite.httpServer.address().port}`;
    browser = await chromium.launch({ channel: process.env.PAYMENT_HISTORY_BROWSER_CHANNEL || "msedge", headless: true });
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    await context.addInitScript(({ user, token }) => {
      localStorage.setItem("gucToken", token);
      localStorage.setItem("gucUser", JSON.stringify({ ...user, studentType: "ADVISING" }));
    }, { user: { id: String(user._id), role: user.role, fullName: user.fullName, email: user.email }, token });
    let mode = "normal";
    let release;
    let writes = 0;
    await context.route("http://localhost:5000/**", async (route) => {
      const request = route.request();
      if (request.method() !== "GET") writes++;
      const url = new URL(request.url());
      if (url.pathname.endsWith("/payment-history")) {
        if (mode === "loading") await new Promise((resolve) => { release = resolve; });
        if (mode === "empty") return route.fulfill({ json: { payments: [], deferredCharges: [] } });
        if (mode === "error") return route.fulfill({ status: 500, json: { message: "Unable to load your payment and deferred-charge history." } });
      }
      const response = await route.fetch({ url: `${baseUrl}${url.pathname}${url.search}` });
      await route.fulfill({ response });
    });
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await check("UI Home card opens history and payment rows display exact statuses", async () => {
      await page.goto(`${webUrl}/home`);
      await page.getByRole("heading", { name: "Payments & Deferred Charges", exact: true }).waitFor();
      await page.locator('.admin-action-card').filter({ has: page.getByRole("heading", { name: "Payments & Deferred Charges", exact: true }) })
        .getByRole("link", { name: "View History" }).click();
      await page.getByRole("table").waitFor();
      assert.equal(await page.locator("tbody tr").count(), 7);
      for (const status of ["Pending", "Paid", "Failed", "Cancelled", "Refunded", "Reversed", "Outstanding"]) {
        await page.getByRole("cell", { name: status, exact: true }).waitFor();
      }
      await page.getByRole("cell", { name: "Gateway", exact: true }).first().waitFor();
      await page.getByRole("cell", { name: "Wallet", exact: true }).first().waitFor();
      await page.getByRole("cell", { name: "Winter 2026/2027", exact: true }).first().waitFor();
    });
    await check("UI deferred tab shows all statuses and retained removed charges", async () => {
      await page.getByRole("tab", { name: "Deferred charges" }).click();
      assert.equal(await page.locator("tbody tr").count(), 4);
      await page.getByRole("cell", { name: "Removed", exact: true }).waitFor();
      await page.getByRole("cell", { name: "Settled", exact: true }).waitFor();
      assert.equal(await page.getByRole("cell", { name: "Deferred", exact: true }).count(), 4);
      await page.getByRole("cell", { name: "INST-2", exact: true }).waitFor();
      await page.getByRole("tab", { name: "Deferred charges" }).focus();
      await page.keyboard.press("ArrowLeft");
      assert.equal(await page.getByRole("tab", { name: "Extra-hours payments" }).getAttribute("aria-selected"), "true");
    });
    await check("UI wallet and extra-hours pages link back to history", async () => {
      for (const route of ["/my/wallet", "/my/extra-hours-requests"]) {
        await page.goto(`${webUrl}${route}`);
        await page.getByRole("link", { name: "View payment history" }).click();
        await page.getByRole("table").waitFor();
      }
    });
    await check("UI loading, error retry, and empty states", async () => {
      mode = "loading";
      await page.goto(`${webUrl}/my/payment-history`);
      await page.getByRole("status").filter({ hasText: "Loading history" }).waitFor();
      mode = "normal"; release();
      await page.getByRole("table").waitFor();
      mode = "error";
      await page.reload();
      await page.getByRole("alert").waitFor();
      mode = "normal";
      await page.getByRole("button", { name: "Try again" }).click();
      await page.getByRole("table").waitFor();
      mode = "empty";
      await page.reload();
      await page.getByText("No extra-hours payment records have been recorded yet.", { exact: true }).waitFor();
      await page.getByRole("tab", { name: "Deferred charges" }).click();
      await page.getByText("No deferred charges have been recorded yet.", { exact: true }).waitFor();
    });
    await check("UI mobile table stays contained, light/dark themes, no writes or runtime errors", async () => {
      mode = "normal";
      await page.reload();
      await page.getByRole("table").waitFor();
      for (const theme of ["light", "dark"]) {
        await page.evaluate((theme) => { document.documentElement.dataset.theme = theme; }, theme);
        await page.setViewportSize({ width: 390, height: 844 });
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
        await page.getByRole("tab", { name: "Deferred charges" }).click();
        await page.getByRole("cell", { name: "Removed", exact: true }).waitFor();
      }
      if (process.env.PAYMENT_HISTORY_SCREENSHOT) await page.screenshot({ path: process.env.PAYMENT_HISTORY_SCREENSHOT, fullPage: true });
      assert.equal(writes, 0);
      assert.deepEqual(errors, []);
    });
    await context.close();
  } finally {
    if (browser) await browser.close();
    await vite.close();
  }
}
