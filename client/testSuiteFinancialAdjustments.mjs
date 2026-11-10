import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createServer } from "vite";

export async function runFinancialAdjustmentUi({ baseUrl, coordinator, administrator, token, makeFixture, check }) {
  const moduleName = process.env.FINANCIAL_RECORDS_PLAYWRIGHT_MODULE || "playwright";
  const imported = await import(path.isAbsolute(moduleName) ? pathToFileURL(moduleName).href : moduleName);
  const { chromium } = imported.default || imported;
  const root = fileURLToPath(new URL(".", import.meta.url));
  const vite = await createServer({ root, configFile: path.join(root, "vite.config.js"), logLevel: "error", server: { host: "127.0.0.1", port: 0 } });
  let browser;
  const errors = [];
  try {
    await vite.listen();
    const webUrl = `http://127.0.0.1:${vite.httpServer.address().port}`;
    browser = await chromium.launch({ channel: "msedge", headless: true });
    const open = async (user) => {
      const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
      await context.addInitScript(({ user, token }) => {
        localStorage.setItem("gucToken", token); localStorage.setItem("gucUser", JSON.stringify(user));
      }, { user: { id: String(user._id), role: user.role, fullName: user.fullName, email: user.email, studentType: "ADVISING" }, token: token(user) });
      const state = { fail: false, submissions: 0 };
      await context.route("http://localhost:5000/**", async (route) => {
        const request = route.request(); const url = new URL(request.url());
        if (request.method() === "POST") {
          state.submissions++;
          if (state.fail) return route.fulfill({ status: 500, json: { message: "Unable to complete this action." } });
        }
        if (url.pathname.startsWith("/api/financial-records") || url.pathname.startsWith("/api/advising-students")) {
          const response = await route.fetch({ url: `${baseUrl}${url.pathname}${url.search}` });
          return route.fulfill({ response });
        }
        return route.fulfill({ json: { notifications: [], unreadCount: 0 } });
      });
      const page = await context.newPage(); page.setDefaultTimeout(20000);
      page.on("pageerror", (error) => errors.push(error.message));
      return { page, context, state };
    };
    await check("UI Coordinator refunds a wallet charge once, opens audit history, and student sees refund credit", async () => {
      const fixture = await makeFixture({ scheduleStatus: "DRAFT" });
      const { page, state, context } = await open(coordinator);
      await page.goto(`${webUrl}/financial-records/${fixture.record._id}?status=PAID`);
      const button = page.getByRole("button", { name: "Refund to wallet", exact: true });
      await button.waitFor(); assert.equal(await button.isEnabled(), true);
      await button.click();
      await page.getByRole("alert").filter({ hasText: "Enter a reason before submitting this adjustment." }).waitFor();
      assert.equal(await page.getByLabel("Reason (required)", { exact: true }).evaluate((element) => element === document.activeElement), true);
      assert.equal(state.submissions, 0);
      await page.getByLabel("Reason (required)", { exact: true }).fill("Cancelled by the student");
      // Two immediate DOM clicks verify the in-flight guard, without a delayed second interaction after navigation.
      await button.evaluate((element) => { element.click(); element.click(); });
      await page.getByRole("heading", { name: "Adjustment history", exact: true }).waitFor();
      assert.equal(state.submissions, 1);
      assert.equal(await page.getByRole("button", { name: "Refund to wallet", exact: true }).count(), 0);
      await page.getByText("Cancelled by the student", { exact: true }).waitFor();
      await page.getByRole("link", { name: /Refund · EGP/ }).click();
      await page.locator("dt").filter({ hasText: /^Original financial record$/ }).waitFor();
      assert.equal(await page.locator("dt").filter({ hasText: /^Reversal reason$/ }).locator("..").locator("dd").textContent(), "Cancelled by the student");
      const student = await open(fixture.user);
      await student.page.goto(`${webUrl}/my/wallet`);
      await student.page.getByRole("cell", { name: /Refund credit/i }).waitFor();
      await student.page.getByText("EGP 2,100.00", { exact: true }).first().waitFor();
      await student.context.close(); await context.close();
    });
    await check("UI Administrator refunds gateway payments to wallet and preserves input on errors", async () => {
      const fixture = await makeFixture({ method: "GATEWAY" });
      const { page, state, context } = await open(administrator);
      await page.goto(`${webUrl}/financial-records/${fixture.record._id}`);
      await page.getByLabel("Reason (required)", { exact: true }).fill("Gateway charge cancelled");
      state.fail = true;
      await page.getByRole("button", { name: "Refund to wallet", exact: true }).click();
      await page.getByRole("alert").filter({ hasText: "Unable to complete this action." }).waitFor();
      assert.equal(await page.getByLabel("Reason (required)", { exact: true }).inputValue(), "Gateway charge cancelled");
      state.fail = false;
      await page.getByRole("button", { name: "Refund to wallet", exact: true }).click();
      await page.getByRole("heading", { name: "Adjustment history", exact: true }).waitFor();
      await page.reload(); await page.getByRole("heading", { name: "Adjustment history", exact: true }).waitFor();
      assert.equal(await page.getByRole("button", { name: "Refund to wallet", exact: true }).count(), 0);
      await context.close();
    });
    await check("UI deferred cancellation retains history and shows Removed to the student", async () => {
      const fixture = await makeFixture({ method: "DEFERRED", scheduleStatus: "DRAFT" });
      const { page, context } = await open(administrator);
      await page.goto(`${webUrl}/financial-records/${fixture.record._id}`);
      await page.getByLabel("Reason (required)", { exact: true }).fill("Remove next-installment charge");
      await page.setViewportSize({ width: 390, height: 844 });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      const output = process.env.FINANCIAL_RECORDS_SCREENSHOT_DIR;
      if (output) await page.screenshot({ path: path.join(output, "cancel-deferred-mobile.png"), fullPage: true });
      await page.getByRole("button", { name: "Cancel deferred charge", exact: true }).click();
      await page.getByRole("heading", { name: "Adjustment history", exact: true }).waitFor();
      assert.equal(await page.getByRole("button", { name: "Cancel deferred charge", exact: true }).count(), 0);
      const student = await open(fixture.user);
      await student.page.goto(`${webUrl}/my/payment-history`);
      await student.page.getByRole("tab", { name: "Deferred charges" }).click();
      await student.page.getByRole("cell", { name: "Removed", exact: true }).waitFor();
      await student.page.goto(`${webUrl}/my/wallet`);
      await student.page.getByText("EGP 500.00", { exact: true }).first().waitFor();
      await student.page.getByText("No wallet transactions have been recorded for your account yet.", { exact: true }).waitFor();
      assert.deepEqual(errors, []);
      await student.context.close(); await context.close();
    });
  } finally { if (browser) await browser.close(); await vite.close(); }
}
