// Requirement 69: actual React interactions against the requirement suite's API.
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createServer } from "vite";

export async function runRemovalDecisionUi({ baseUrl, coordinator, advisorUser, scenario, token, check }) {
  const moduleName = process.env.REQ69_PLAYWRIGHT_MODULE || "playwright";
  const imported = await import(path.isAbsolute(moduleName) ? pathToFileURL(moduleName).href : moduleName);
  const { chromium } = imported.default || imported;
  const root = fileURLToPath(new URL(".", import.meta.url));
  const vite = await createServer({
    root, configFile: path.join(root, "vite.config.js"), logLevel: "error",
    server: { host: "127.0.0.1", port: 0 },
  });
  let browser;
  const contexts = [];
  try {
    await vite.listen();
    const webUrl = `http://127.0.0.1:${vite.httpServer.address().port}`;
    browser = await chromium.launch({ channel: process.env.REQ69_BROWSER_CHANNEL || "msedge", headless: true });
    const openPage = async (user, intercept, viewport = { width: 1440, height: 1000 }) => {
      const context = await browser.newContext({ viewport });
      contexts.push(context);
      await context.addInitScript(({ sessionToken, sessionUser }) => {
        localStorage.setItem("gucToken", sessionToken);
        localStorage.setItem("gucUser", JSON.stringify(sessionUser));
      }, { sessionToken: token(user), sessionUser: { role: user.role, fullName: user.fullName, email: user.email } });
      await context.route("http://localhost:5000/**", async (route) => {
        if (intercept && await intercept(route)) return;
        const url = new URL(route.request().url());
        const response = await route.fetch({ url: `${baseUrl}${url.pathname}${url.search}` });
        await route.fulfill({ response });
      });
      const page = await context.newPage();
      page.setDefaultTimeout(15000);
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      return { page, errors };
    };
    const openDetails = (page, fixture) => page.goto(`${webUrl}/advising/students/${fixture.student.studentId}`);
    const form = (page) => page.getByRole("form", { name: "Removal decision for TEST 101" });

    await check("UI Coordinator must select a decision and enter a response before approving", async () => {
      const fixture = await scenario();
      let release;
      const gate = new Promise((resolve) => { release = resolve; });
      const { page, errors } = await openPage(coordinator, async (route) => {
        if (route.request().method() === "PATCH" && route.request().url().endsWith("/decision")) {
          assert.deepEqual(route.request().postDataJSON(), { status: "APPROVED", responseNote: "Makeup eligibility confirmed." });
          await gate;
        }
        return false;
      });
      await openDetails(page, fixture);
      const controls = form(page);
      await controls.waitFor();
      assert.equal(await controls.getByRole("button", { name: "Save decision" }).isDisabled(), true);
      await controls.getByLabel("Decision", { exact: true }).selectOption("APPROVED");
      assert.equal(await controls.getByRole("button", { name: "Save decision" }).isDisabled(), true);
      await controls.getByLabel("Response note").fill("Makeup eligibility confirmed.");
      assert.equal(await page.getByText(/(?:requirement|req)\s*69/i).count(), 0);
      if (process.env.REQ69_SCREENSHOT_PATH) await page.screenshot({ path: process.env.REQ69_SCREENSHOT_PATH, fullPage: true });
      await controls.getByRole("button", { name: "Save decision" }).click();
      const saving = controls.getByRole("button", { name: "Saving decision..." });
      await saving.waitFor();
      assert.equal(await saving.isDisabled(), true);
      release();
      await page.getByRole("status").filter({ hasText: "Mandatory-course removal approved." }).waitFor();
      await controls.waitFor({ state: "detached" });
      await page.getByText("No longer mandatory (removal approved)", { exact: true }).waitFor();
      await page.reload();
      await page.getByText("No longer mandatory (removal approved)", { exact: true }).waitFor();
      assert.equal(await form(page).count(), 0);
      assert.deepEqual(errors, []);
    });
    await check("UI preserves the response on a server error and supports rejecting the request", async () => {
      const fixture = await scenario();
      let fail = true;
      const { page, errors } = await openPage(coordinator, async (route) => {
        if (fail && route.request().method() === "PATCH") {
          await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ message: "Unable to save the removal decision." }) });
          return true;
        }
        return false;
      });
      await openDetails(page, fixture);
      const controls = form(page);
      await controls.getByLabel("Decision", { exact: true }).selectOption("REJECTED");
      await controls.getByLabel("Response note").fill("The course must be repeated.");
      await controls.getByRole("button", { name: "Save decision" }).click();
      await page.getByRole("alert").filter({ hasText: "Unable to save the removal decision." }).waitFor();
      assert.equal(await controls.getByLabel("Response note").inputValue(), "The course must be repeated.");
      fail = false;
      await controls.getByRole("button", { name: "Save decision" }).click();
      await page.getByRole("status").filter({ hasText: "The course remains mandatory." }).waitFor();
      await controls.waitFor({ state: "detached" });
      assert.equal(await page.locator(".mandatory-table tbody tr").count(), 1);
      assert.deepEqual(errors, []);
    });
    await check("UI Advisor can view the request but cannot see Coordinator decision controls", async () => {
      const fixture = await scenario();
      const { page, errors } = await openPage(advisorUser);
      await openDetails(page, fixture);
      await page.locator(".requests-table").waitFor();
      assert.equal(await form(page).count(), 0);
      assert.equal(await page.getByRole("button", { name: "Save decision" }).count(), 0);
      assert.deepEqual(errors, []);
    });
    await check("UI decision controls remain usable on a narrow screen", async () => {
      const fixture = await scenario();
      const { page, errors } = await openPage(coordinator, undefined, { width: 390, height: 844 });
      await openDetails(page, fixture);
      const controls = form(page);
      await controls.getByLabel("Decision", { exact: true }).selectOption("REJECTED");
      await controls.getByLabel("Response note").fill("Mandatory designation is correct.");
      await controls.getByRole("button", { name: "Save decision" }).click();
      await page.getByRole("status").filter({ hasText: "The course remains mandatory." }).waitFor();
      assert.deepEqual(errors, []);
    });
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
    if (browser) await browser.close();
    await vite.close();
  }
}
