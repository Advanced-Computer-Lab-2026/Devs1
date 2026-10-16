// Requirement 62: exercise the actual React page against the isolated API.
// The server suite supplies controlled models or an isolated MongoDB database.
// Run its --ui-offline option, or --integration --ui for database-backed checks.
import assert from "node:assert/strict";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import { createServer } from "vite";
export async function runAdvisingDraftUi({
  baseUrl,
  term,
  advisorUser,
  coordinator,
  administrator,
  studentFixture,
  token,
  check,
  create,
  savePreferences
}) {
  // An installed Playwright module may be supplied without changing project dependencies.
  const moduleName = process.env.REQ62_PLAYWRIGHT_MODULE || "playwright";
  const imported = await import(path.isAbsolute(moduleName) ? pathToFileURL(moduleName).href : moduleName);
  const {
    chromium
  } = imported.default || imported;
  const root = fileURLToPath(new URL(".", import.meta.url));
  const vite = await createServer({
    root,
    configFile: path.join(root, "vite.config.js"),
    logLevel: "error",
    server: {
      host: "127.0.0.1",
      port: 0
    }
  });
  let browser;
  const contexts = [];
  try {
    await vite.listen();
    const webUrl = `http://127.0.0.1:${vite.httpServer.address().port}`;
    browser = await chromium.launch({
      channel: process.env.REQ62_BROWSER_CHANNEL || "msedge",
      headless: true
    });
    const openPage = async (user, intercept) => {
      const context = await browser.newContext({
        viewport: {
          width: 1440,
          height: 1000
        }
      });
      contexts.push(context);
      await context.addInitScript(({
        sessionToken,
        sessionUser
      }) => {
        localStorage.setItem("gucToken", sessionToken);
        localStorage.setItem("gucUser", JSON.stringify(sessionUser));
      }, {
        sessionToken: token(user),
        sessionUser: {
          id: String(user._id),
          role: user.role,
          fullName: user.fullName,
          email: user.email
        }
      });
      // Keep the production Axios URL unchanged and forward requests to this test's API.
      await context.route("http://localhost:5000/**", async route => {
        if (intercept && (await intercept(route))) return;
        const url = new URL(route.request().url());
        const response = await route.fetch({
          url: `${baseUrl}${url.pathname}${url.search}`
        });
        await route.fulfill({
          response
        });
      });
      const page = await context.newPage();
      page.setDefaultTimeout(15000);
      const errors = [];
      page.on("pageerror", error => errors.push(error.message));
      return {
        page,
        errors
      };
    };
    const detailsPath = student => `/advising/students/${student.studentId}`;
    await check("UI Advisor creates without preferences, sees saving feedback and persisted draft after reload", async () => {
      const fixture = await studentFixture();
      let release;
      const gate = new Promise(resolve => {
        release = resolve;
      });
      let submissions = 0;
      const {
        page,
        errors
      } = await openPage(advisorUser, async route => {
        if (route.request().method() === "POST" && route.request().url().endsWith("/draft-schedule")) {
          submissions += 1;
          assert.deepEqual(route.request().postDataJSON(), {
            academicTerm: String(term._id)
          });
          await gate;
        }
        return false;
      });
      await page.goto(`${webUrl}${detailsPath(fixture.student)}`);
      const button = page.getByRole("button", {
        name: "Create draft schedule",
        exact: true
      });
      await button.waitFor({
        state: "visible"
      });
      assert.equal(await page.getByText(/(?:requirement|req)\s*62/i).count(), 0);
      assert.equal(await button.isEnabled(), true);
      await page.getByText("No preferences submitted for this term. The draft schedule can still be created without them.", {
        exact: true
      }).waitFor();
      await button.click();
      const saving = page.getByRole("button", {
        name: "Creating draft...",
        exact: true
      });
      await saving.waitFor();
      assert.equal(await saving.isDisabled(), true);
      assert.equal(submissions, 1);
      await page.getByRole("heading", {
        name: /^Scheduling preferences/
      }).waitFor();
      release();
      await page.getByRole("status").filter({
        hasText: "Draft schedule created successfully."
      }).waitFor();
      assert.equal(await button.count(), 0);
      await page.getByRole("link", {
        name: "Open schedule",
        exact: true
      }).waitFor();
      if (process.env.REQ62_SCREENSHOT_PATH) await page.screenshot({
        path: process.env.REQ62_SCREENSHOT_PATH,
        fullPage: true
      });
      await page.reload();
      await page.getByRole("link", {
        name: "Open schedule",
        exact: true
      }).waitFor();
      assert.equal(await button.count(), 0);
      assert.deepEqual(errors, []);
    });
    await check("UI Coordinator sees ranked preferences, note and update time before and after creation", async () => {
      const fixture = await studentFixture();
      await savePreferences(fixture.student, {
        lastSubmittedAt: new Date(),
        lastUpdatedAt: new Date(),
        note: "Keep Thursday free.",
        preferences: [{
          type: "AVOIDED_DAY",
          value: "SATURDAY",
          priority: 2
        }, {
          type: "DESIRED_DAY_OFF",
          value: "THURSDAY",
          priority: 1
        }]
      });
      const {
        page,
        errors
      } = await openPage(coordinator);
      await page.goto(`${webUrl}${detailsPath(fixture.student)}`);
      await page.locator(".preference-list li").first().waitFor();
      for (let stage = 0; stage < 2; stage += 1) {
        const text = await page.locator(".preference-list li").allTextContents();
        assert.match(text[0], /Thursday/);
        assert.match(text[1], /Saturday/);
        assert.match(await page.locator(".preference-note").textContent(), /Keep Thursday free/);
        assert.match(await page.locator("#preferences-heading").locator("..").textContent(), /Last updated/);
        if (stage === 0) {
          await page.getByRole("button", {
            name: "Create draft schedule",
            exact: true
          }).click();
          await page.getByRole("status").filter({
            hasText: "Draft schedule created successfully."
          }).waitFor();
        }
      }
      assert.deepEqual(errors, []);
    });
    await check("UI displays note-only preferences and preserves recoverable server errors", async () => {
      const fixture = await studentFixture();
      await savePreferences(fixture.student, {
        preferences: [],
        note: "Morning classes, please."
      });
      let fail = true;
      const {
        page,
        errors
      } = await openPage(advisorUser, async route => {
        if (fail && route.request().method() === "POST" && route.request().url().endsWith("/draft-schedule")) {
          await route.fulfill({
            status: 500,
            contentType: "application/json",
            body: JSON.stringify({
              message: "Draft creation temporarily unavailable."
            })
          });
          return true;
        }
        return false;
      });
      await page.goto(`${webUrl}${detailsPath(fixture.student)}`);
      await page.getByText("“Morning classes, please.”", {
        exact: true
      }).waitFor();
      await page.getByText("No ranked preferences submitted for this term. The draft schedule can still be created.", {
        exact: true
      }).waitFor();
      const button = page.getByRole("button", {
        name: "Create draft schedule",
        exact: true
      });
      await button.click();
      await page.getByRole("alert").filter({
        hasText: "Draft creation temporarily unavailable."
      }).waitFor();
      assert.equal(await button.isEnabled(), true);
      fail = false;
      await button.click();
      await page.getByRole("status").filter({
        hasText: "Draft schedule created successfully."
      }).waitFor();
      await page.getByText("“Morning classes, please.”", {
        exact: true
      }).waitFor();
      assert.deepEqual(errors, []);
    });
    await check("UI preserves preferences and prevents duplicate creation after a saved-draft refresh failure", async () => {
      const fixture = await studentFixture();
      await savePreferences(fixture.student, {
        preferences: [],
        note: "Keep the submitted preferences visible."
      });
      let submissions = 0;
      const { page, errors } = await openPage(advisorUser, async route => {
        if (route.request().method() !== "POST" || !route.request().url().endsWith("/draft-schedule")) return false;
        submissions += 1;
        const response = await route.fetch({ url: `${baseUrl}${new URL(route.request().url()).pathname}` });
        assert.equal(response.status(), 201);
        const saved = await response.json();
        // Exercise the controller's fallback contract after the real save.
        await route.fulfill({
          status: 201,
          contentType: "application/json",
          body: JSON.stringify({
            message: "Draft schedule created successfully. Reload the student's details to see the latest state.",
            schedule: saved.student.schedule
          })
        });
        return true;
      });
      await page.goto(`${webUrl}${detailsPath(fixture.student)}`);
      await page.getByRole("button", { name: "Create draft schedule", exact: true }).click();
      await page.getByRole("status").filter({ hasText: /created successfully.*Reload/ }).waitFor();
      await page.getByRole("link", { name: "Open schedule", exact: true }).waitFor();
      assert.equal(await page.getByRole("button", { name: "Create draft schedule", exact: true }).count(), 0);
      assert.match(await page.locator(".preference-note").textContent(), /Keep the submitted preferences visible/);
      assert.equal(submissions, 1);
      await page.reload();
      await page.getByRole("link", { name: "Open schedule", exact: true }).waitFor();
      assert.equal(submissions, 1);
      assert.deepEqual(errors, []);
    });
    await check("UI blocks inactive-student creation and hides creation for existing schedules", async () => {
      const fixture = await studentFixture({
        enrollmentStatus: "INACTIVE"
      });
      const {
        page,
        errors
      } = await openPage(advisorUser);
      await page.goto(`${webUrl}${detailsPath(fixture.student)}`);
      const button = page.getByRole("button", {
        name: "Create draft schedule",
        exact: true
      });
      await button.waitFor();
      assert.equal(await button.isDisabled(), true);
      const existing = await studentFixture();
      assert.equal((await create(existing.student)).status, 201);
      await page.goto(`${webUrl}${detailsPath(existing.student)}`);
      await page.getByRole("link", {
        name: "Open schedule",
        exact: true
      }).waitFor();
      assert.equal(await button.count(), 0);
      assert.deepEqual(errors, []);
    });
    await check("UI role guard prevents student and administrator access to draft creation", async () => {
      const fixture = await studentFixture();
      for (const user of [fixture.user, administrator]) {
        const {
          page
        } = await openPage(user);
        await page.goto(`${webUrl}${detailsPath(fixture.student)}`);
        await page.waitForURL("**/home");
        assert.equal(await page.getByRole("button", {
          name: "Create draft schedule",
          exact: true
        }).count(), 0);
      }
    });
  } finally {
    // Requirement 70 adds independent reads; finish their API forwarding before
    // closing contexts so teardown cannot dispose an in-flight response.
    await Promise.all(contexts.map(context => context.unrouteAll({ behavior: "wait" })));
    await Promise.all(contexts.map(context => context.close()));
    if (browser) await browser.close();
    await vite.close();
  }
}
