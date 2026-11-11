import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createServer } from "vite";

export async function runDeferredSettlementUi({ baseUrl, user, token, requestId, pendingInstallmentAssignment = false, check }) {
  const moduleName = process.env.REQ9496_PLAYWRIGHT_MODULE || "playwright";
  const imported = await import(path.isAbsolute(moduleName) ? pathToFileURL(moduleName).href : moduleName);
  const { chromium } = imported.default || imported;
  const root = fileURLToPath(new URL(".", import.meta.url));
  const vite = await createServer({
    root,
    configFile: path.join(root, "vite.config.js"),
    logLevel: "error",
    server: { host: "127.0.0.1", port: 0 },
  });
  let browser;
  try {
    await vite.listen();
    const webUrl = `http://127.0.0.1:${vite.httpServer.address().port}`;
    browser = await chromium.launch({ channel: process.env.REQ9496_BROWSER_CHANNEL || "msedge", headless: true });
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    await context.addInitScript(({ storedUser, storedToken }) => {
      localStorage.setItem("gucToken", storedToken);
      localStorage.setItem("gucUser", JSON.stringify({ ...storedUser, studentType: "ADVISING" }));
    }, { storedUser: { id: String(user._id), role: user.role, fullName: user.fullName, email: user.email }, storedToken: token });
    await context.route("http://localhost:5000/**", async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const response = await route.fetch({ url: `${baseUrl}${url.pathname}${url.search}` });
      await route.fulfill({ response });
    });

    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    const pageErrors = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));
    await check("student confirms a deferred charge in the UI and sees its confirmation in history", async () => {
      await page.goto(`${webUrl}/my/extra-hours-requests`);
      const card = page.locator(".extra-hours-choice-card").filter({ hasText: "CSEN 930" });
      await card.getByRole("button", { name: "Add to next university installment", exact: true }).click();
      const confirm = card.getByRole("button", { name: /Confirm EGP 1,600 on next installment/ });
      await confirm.waitFor();
      await confirm.click();
      const confirmation = pendingInstallmentAssignment
        ? /was recorded and will be added to your next installment when it is created/
        : /was added to installment INST-/;
      await page.getByRole("status").filter({ hasText: confirmation }).waitFor();
      const receiptSelector = `a[href="/my/extra-hours-requests/${requestId}/receipt"]`;
      const historyCard = page.locator(".extra-hours-history-card").filter({ has: page.locator(receiptSelector) });
      await historyCard.locator("summary").waitFor();
      if (!await historyCard.evaluate((element) => element.open)) await historyCard.locator("summary").click();
      const receiptLink = historyCard.locator(receiptSelector);
      await receiptLink.waitFor();
      await assert.doesNotReject(() => receiptLink.getByText("View deferred-payment confirmation", { exact: true }).waitFor());
      assert.deepEqual(pageErrors, []);
    });
    await context.close();
  } finally {
    if (browser) await browser.close();
    await vite.close();
  }
}
