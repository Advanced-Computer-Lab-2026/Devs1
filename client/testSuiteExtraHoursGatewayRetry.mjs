import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createServer } from "vite";

export async function runExtraHoursGatewayRetryUi({ baseUrl, user, token, requestId, check }) {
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
    await context.addInitScript(({ user: storedUser, token: storedToken }) => {
      localStorage.setItem("gucToken", storedToken);
      localStorage.setItem("gucUser", JSON.stringify({ ...storedUser, studentType: "ADVISING" }));
    }, { user: { id: String(user._id), role: user.role, fullName: user.fullName, email: user.email }, token });

    const gatewayBodies = [];
    const pageErrors = [];
    await context.route("http://localhost:5000/**", async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (request.method() === "POST" && url.pathname.endsWith("/gateway-sandbox-attempts")) {
        gatewayBodies.push(request.postDataJSON());
      }
      const response = await route.fetch({ url: `${baseUrl}${url.pathname}${url.search}` });
      await route.fulfill({ response });
    });

    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    const captureAppErrors = (target) => target.on("pageerror", (error) => {
      // New tabs can briefly run the app shell against about:blank before navigation.
      if (target.url() !== "about:blank") pageErrors.push(`${target.url()}: ${error.message}`);
    });
    captureAppErrors(page);
    await check("UI retries a failed gateway payment and the request history exposes its paid receipt", async () => {
      await page.goto(`${webUrl}/my/extra-hours-requests`);
      await page.locator(`tr[data-request-id="${requestId}"]`).click();
      const retryButton = page.getByRole("button", { name: "Retry gateway payment", exact: true });
      await retryButton.waitFor();
      const checkoutOpened = context.waitForEvent("page");
      await retryButton.click();
      const checkout = await checkoutOpened;
      checkout.setDefaultTimeout(15000);
      await checkout.goto(`${webUrl}/my/extra-hours-payment/${encodeURIComponent(requestId)}`);
      await checkout.getByLabel("Simulated gateway result").waitFor();
      assert.match(await checkout.locator("body").textContent(), /Gateway payment failed/i);
      await checkout.getByLabel("Simulated gateway result").selectOption("SUCCESS");
      await checkout.getByLabel("Name on card").fill("Demo Student");
      await checkout.getByLabel("Card number").fill("4111 1111 1111 1111");
      await checkout.getByLabel("Expiration date").fill("12/30");
      await checkout.getByLabel("CVV").fill("123");
      await checkout.getByRole("button", { name: /Simulate payment/ }).click();
      await checkout.getByRole("heading", { name: "Sandbox payment succeeded" }).waitFor();
      assert.deepEqual(Object.keys(gatewayBodies.at(-1)).sort(), ["outcome", "previousAttemptReference"]);
      assert.equal(gatewayBodies.at(-1).outcome, "SUCCESS");
      for (const label of ["Name on card", "Card number", "Expiration date", "CVV"]) {
        assert.equal(await checkout.getByLabel(label).count(), 0, `${label} fields are cleared after submission`);
      }

      await checkout.close();
      await page.bringToFront();
      await page.reload();
      await page.locator(`tr[data-request-id="${requestId}"]`).click();
      const receiptSelector = `a[href="/my/extra-hours-requests/${requestId}/receipt"]`;
      const receiptLink = page.locator(`.extra-hours-history-card ${receiptSelector}`);
      await receiptLink.waitFor();
      const historyCard = page.locator(".extra-hours-history-card").filter({ has: page.locator(receiptSelector) });
      await historyCard.getByText(/Payment confirmed.*Payment gateway/).waitFor();
      assert.deepEqual(pageErrors, []);
    });
    await context.close();
  } finally {
    if (browser) await browser.close();
    await vite.close();
  }
}
