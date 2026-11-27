import assert from "node:assert/strict";
import { createServer } from "vite";
import { chromium } from "playwright";

const server = await createServer({ logLevel: "error", server: { host: "127.0.0.1", port: 0 } });
await server.listen();
let browser;
try {
  browser = await chromium.launch({ channel: "msedge", headless: true });
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  const email = "fixture@student.guc.edu.eg";
  const password = "FixturePassword123!";
  for (const width of [1440, 390, 320]) {
    const page = await browser.newPage({ viewport: { width, height: 800 }, reducedMotion: "reduce" });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    let codeRequests = 0;
    let resetAttempts = 0;
    let releaseCode;
    const codeGate = new Promise(resolve => { releaseCode = resolve; });
    let releaseResend;
    const resendGate = new Promise(resolve => { releaseResend = resolve; });
    await page.route("https://fonts.googleapis.com/**", route => route.fulfill({ contentType: "text/css", body: "" }));
    await page.route("http://localhost:5000/api/auth/**", async route => {
      const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
      if (route.request().method() === "OPTIONS") return route.fulfill({ headers, status: 204 });
      const pathname = new URL(route.request().url()).pathname;
      if (pathname.endsWith("/forgot-password")) {
        assert.deepEqual(route.request().postDataJSON(), { email });
        codeRequests += 1;
        await codeGate;
        if (codeRequests === 3) await resendGate;
        const status = codeRequests === 1 || codeRequests === 3 ? 503 : 200;
        return route.fulfill({ headers, status, json: { message: status === 503 ? "Code service unavailable." : "Code requested." } });
      }
      assert.equal(pathname, "/api/auth/reset-password");
      const payload = route.request().postDataJSON();
      assert.equal(payload.email, email);
      assert.equal(payload.newPassword, password);
      resetAttempts += 1;
      const valid = payload.otp === "123456";
      return route.fulfill({ headers, status: valid ? 200 : 400, json: { message: valid ? "Password updated." : "Invalid or expired code." } });
    });

    try {
      await page.goto(`${origin}/login`);
      const fieldStyle = () => page.locator(".auth-form input").first().evaluate(input => {
        const { borderRadius, backgroundColor, height } = getComputedStyle(input);
        return { borderRadius, backgroundColor, height };
      });
      const loginField = await fieldStyle();
      const assertLayout = async () => {
        assert.equal(await page.locator("main.auth-shell.login-shell").count(), 1);
        assert.equal(await page.locator(".login-visual").isVisible(), width > 760);
        assert.equal(await page.locator(".mobile-brand").isVisible(), width <= 760);
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      };

      await page.getByRole("link", { name: "Forgot password?" }).click();
      await page.getByRole("heading", { name: "Forgot password?" }).waitFor();
      await assertLayout();
      assert.deepEqual(await fieldStyle(), loginField);
      await page.getByRole("button", { name: "Send code", exact: true }).click();
      assert.equal(codeRequests, 0);
      await page.getByLabel("GUC email").fill(email);
      await page.getByRole("button", { name: "Send code", exact: true }).click();
      assert(await page.getByRole("button", { name: "Sending code..." }).isDisabled());
      releaseCode();
      await page.getByRole("alert").getByText("Code service unavailable.").waitFor();
      assert.equal(await page.getByLabel("GUC email").inputValue(), email);
      await page.getByRole("button", { name: "Send code", exact: true }).click();

      await page.getByRole("heading", { name: "Reset password", exact: true }).waitFor();
      await assertLayout();
      assert.deepEqual(await fieldStyle(), loginField);
      await page.getByText(email, { exact: true }).waitFor();
      const code = page.getByLabel("One-time code");
      assert.equal(await code.getAttribute("autocomplete"), "one-time-code");
      await code.fill("111111");
      const newPassword = page.locator("#new-password");
      const confirmation = page.getByLabel("Confirm password");
      const resendButton = page.getByRole("button", { name: "Request a new code", exact: true });
      const resetButton = page.getByRole("button", { name: "Reset password", exact: true });
      await newPassword.fill("short");
      await confirmation.fill("short");
      await resetButton.click();
      await page.getByRole("alert").getByText("Your new password must be at least 8 characters long.").waitFor();
      assert.equal(await newPassword.getAttribute("aria-invalid"), "true");
      assert(await newPassword.evaluate(input => input === document.activeElement));
      assert.equal(resetAttempts, 0);
      await newPassword.fill(password);
      assert.equal(await newPassword.getAttribute("aria-invalid"), null);

      await resendButton.click();
      assert(await page.getByRole("button", { name: "Requesting a new code..." }).isDisabled());
      assert(await resetButton.isDisabled());
      releaseResend();
      await page.getByRole("alert").getByText("Code service unavailable.").waitFor();
      assert.equal(await code.inputValue(), "111111");
      await resendButton.click();
      await page.getByRole("status").getByText("New code requested. Check your GUC email and use the latest code.").waitFor();
      assert.equal(new URL(page.url()).pathname, "/reset-password");
      assert.equal(await code.inputValue(), "");
      assert.equal(await newPassword.inputValue(), password);

      await code.fill("111111");
      await page.getByLabel("Confirm password").fill("OtherPassword123!");
      await resetButton.click();
      await page.getByRole("alert").getByText("Passwords do not match.").waitFor();
      assert.equal(resetAttempts, 0);
      await page.getByLabel("Confirm password").fill(password);
      await resetButton.click();
      await page.getByRole("alert").getByText("Invalid or expired code.").waitFor();
      await code.fill("123456");
      await resetButton.click();
      await page.getByRole("heading", { name: "Password updated." }).waitFor();
      await assertLayout();
      await page.getByRole("button", { name: "Return to login" }).click();
      await page.getByRole("status").getByText("Password reset successful. You can now log in.").waitFor();
      assert.equal(codeRequests, 4);
      assert.equal(resetAttempts, 2);

      await page.goto(`${origin}/reset-password`);
      await resendButton.click();
      assert.equal(codeRequests, 4);
      await page.getByLabel("GUC email").fill(email);
      await resendButton.click();
      await page.getByRole("status").getByText("New code requested.", { exact: false }).waitFor();
      assert.equal(codeRequests, 5);
      assert.equal(new URL(page.url()).pathname, "/reset-password");
      assert.deepEqual(errors, []);
      console.log(`PASS ${width}px: resend stays on reset, retry preserves input, short passwords show an inline error, OTP errors and reset success, direct access`);
    } finally {
      releaseCode();
      releaseResend();
      await page.close();
    }
  }
} finally {
  await browser?.close();
  await server.close();
}
