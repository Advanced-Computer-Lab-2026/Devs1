// Actual schedule UI and OAuth redirects -> Express -> isolated MongoDB.
// Google consent/token/calendar endpoints are simulated by the backend test suite.
import assert from "node:assert/strict";
import { createServer } from "vite";
import { chromium } from "playwright";
import { fileURLToPath } from "node:url";
import path from "node:path";

export async function runCalendarUi({ baseUrl, viewers, bearer, test, google }) {
  const root = fileURLToPath(new URL(".", import.meta.url));
  const vite = await createServer({ root, configFile: path.join(root, "vite.config.js"), logLevel: "error", server: { host: "127.0.0.1", port: 0 } });
  const originalOrigin = process.env.CLIENT_ORIGIN;
  let browser;
  let release;
  try {
    await vite.listen();
    // Match the API's localhost site so browser SameSite cookies behave as in local development.
    const webUrl = `http://localhost:${vite.httpServer.address().port}`;
    process.env.CLIENT_ORIGIN = webUrl;
    browser = await chromium.launch({ channel: process.env.CALENDAR_BROWSER_CHANNEL || process.env.HISTORY_BROWSER_CHANNEL, headless: true });
    const context = await browser.newContext();
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    const errors = [];
    const payloads = [];
    let denied = false;
    let consentVisits = 0;
    page.on("pageerror", (error) => errors.push(error.message));
    await page.route("https://fonts.googleapis.com/**", (route) => route.fulfill({ contentType: "text/css", body: "" }));
    await page.route("http://localhost:5000/api/**", async (route) => {
      const url = new URL(route.request().url());
      const headers = { "access-control-allow-origin": webUrl, "access-control-allow-headers": "Authorization, Content-Type", "access-control-allow-methods": "GET, POST, DELETE, OPTIONS", "access-control-allow-credentials": "true" };
      if (route.request().method() === "OPTIONS") return route.fulfill({ headers, status: 204, body: "" });
      if (url.pathname.startsWith("/api/calendar") && route.request().method() === "POST") payloads.push(route.request().postDataJSON());
      const response = await route.fetch({ url: `${baseUrl}${url.pathname}${url.search}`, maxRedirects: 0 });
      await route.fulfill({ response, headers: { ...response.headers(), ...headers } });
    });
    await page.route("https://accounts.google.com/o/oauth2/v2/auth**", async (route) => {
      consentVisits++;
      const url = new URL(route.request().url());
      assert.equal(url.searchParams.get("response_type"), "code");
      assert.equal(url.searchParams.has("access_token"), false);
      assert.equal(url.searchParams.has("client_secret"), false);
      const callback = new URL(url.searchParams.get("redirect_uri"));
      callback.searchParams.set("state", url.searchParams.get("state"));
      callback.searchParams.set(denied ? "error" : "code", denied ? "access_denied" : "test-code");
      // A fresh navigation keeps the test proxy in the loop; redirect chains can
      // bypass Playwright's routing and accidentally reach an unrelated local API.
      await route.fulfill({ contentType: "text/html", body: `<script>location.replace(${JSON.stringify(callback.toString())})</script>` });
    });
    await page.route("https://calendar.google.com/**", (route) =>
      route.fulfill({ contentType: "text/html", body: "<main>Google Calendar opened.</main>" }));
    const enter = async (viewer, destination = "/my/schedule") => {
      await page.goto(webUrl);
      await page.evaluate(({ user, token }) => {
        localStorage.setItem("gucUser", JSON.stringify({ ...user, fullName: "Calendar User" }));
        localStorage.setItem("gucToken", token);
      }, { user: viewer, token: bearer(viewer).slice(7) });
      await page.goto(`${webUrl}${destination}`);
    };
    const panel = () => page.getByRole("region", { name: "Calendar connection" });
    const sync = () => panel().getByRole("button", { name: "Synchronize processed schedule" });
    const synced = () => panel().getByRole("status").filter({ hasText: "recurring meeting series" }).waitFor();
    await test("UI: advising student sees a private calendar connection and synchronizes processed meetings", async () => {
      await enter(viewers.student1);
      await sync().waitFor();
      await panel().getByText("Connected", { exact: true }).waitFor();
      await sync().click();
      await synced();
      await panel().getByText(/Last synchronized:/).waitFor();
      assert.equal(await panel().locator('input[type="password"]').count(), 0);
    });
    await test("UI: synchronization shows progress, prevents duplicate submissions and reports provider errors", async () => {
      let started;
      const ready = new Promise((resolve) => { started = resolve; });
      google.state.pause = async () => { started(); await new Promise((resolve) => { release = resolve; }); };
      await sync().click();
      await ready;
      await panel().getByText("Updating calendar connection...", { exact: true }).waitFor();
      assert.equal(await sync().isDisabled(), true);
      release(); release = null;
      await synced();
      google.state.fail = true;
      try {
        await sync().click();
        await panel().getByRole("alert").waitFor();
      } finally { google.state.fail = false; }
      await sync().click();
      await synced();
    });
    await test("UI: disconnect then OAuth consent reconnects through the real browser-bound callback", async () => {
      await panel().getByRole("button", { name: "Disconnect Google Calendar", exact: true }).click();
      await panel().getByText("Not connected", { exact: true }).waitFor();
      const before = consentVisits;
      await panel().getByRole("button", { name: "Connect Google Calendar", exact: true }).click();
      await page.waitForURL("https://calendar.google.com/**").catch(async (error) => {
        console.error({ url: page.url(), body: await page.locator("body").innerText(), errors,
          cookies: (await context.cookies()).map((cookie) => ({ name: cookie.name, domain: cookie.domain, path: cookie.path })) });
        throw error;
      });
      assert.equal(new URL(page.url()).origin, "https://calendar.google.com");
      assert.equal(await page.getByText("Google Calendar opened.").count(), 1);
      await enter(viewers.student1);
      await panel().getByText("Connected", { exact: true }).waitFor();
      assert.equal(consentVisits, before + 1);
      assert.ok(payloads.every((body) => Object.keys(body).length === 0), "No passwords, tokens or client-selected schedule data sent");
      assert.equal((await context.cookies()).some((cookie) => cookie.name === "devs1_calendar_oauth"), false);
    });
    await test("UI: Google consent cancellation returns a clear message and preserves an existing connection", async () => {
      denied = true;
      await panel().getByRole("button", { name: "Reconnect Google Calendar", exact: true }).click();
      await page.waitForURL("**/my/schedule?calendar=denied");
      await panel().getByText("Google Calendar access was not granted. You can try connecting again.").waitFor();
      await panel().getByText("Connected", { exact: true }).waitFor();
      denied = false;
    });
    await test("UI: missing server configuration is explicit and disables OAuth/sync", async () => {
      const value = process.env.GOOGLE_CALENDAR_CLIENT_SECRET;
      delete process.env.GOOGLE_CALENDAR_CLIENT_SECRET;
      try {
        await page.reload();
        await panel().getByText("Google Calendar is not configured. Please contact administration.").waitFor();
        assert.equal(await panel().getByRole("button", { name: "Reconnect Google Calendar" }).isDisabled(), true);
        assert.equal(await sync().isDisabled(), true);
      } finally { process.env.GOOGLE_CALENDAR_CLIENT_SECRET = value; }
    });
    await test("UI: Normal Students can synchronize at phone width; calendar controls are schedule-only", async () => {
      await page.setViewportSize({ width: 390, height: 844 });
      await enter(viewers.normal);
      await page.getByRole("heading", { name: "My schedule", exact: true }).waitFor();
      await sync().click();
      await synced();
      const widths = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
      assert.ok(widths[0] <= widths[1], JSON.stringify(widths));
      await enter(viewers.normal, "/my/profile");
      await page.getByRole("heading", { name: "Account details", exact: true }).waitFor();
      assert.equal(await panel().count(), 0);
      await enter(viewers.admin, "/my/profile");
      await page.getByRole("heading", { name: "Account details", exact: true }).waitFor();
      assert.equal(await panel().count(), 0);
      assert.deepEqual(errors, []);
    });
  } finally {
    if (release) release();
    google.state.fail = false; google.state.pause = null;
    process.env.CLIENT_ORIGIN = originalOrigin;
    if (browser) await browser.close();
    await vite.close();
  }
}
