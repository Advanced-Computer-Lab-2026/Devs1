// Requirement 70: actual React interactions against the isolated API suite.
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createServer } from "vite";

export async function runEligibleAdvisingCoursesUi({
  baseUrl, term, otherTerm, advisorUser, coordinator, administrator, studentFixture, token, check,
}) {
  const moduleName = process.env.REQ70_PLAYWRIGHT_MODULE || "playwright";
  const imported = await import(path.isAbsolute(moduleName) ? pathToFileURL(moduleName).href : moduleName);
  const { chromium } = imported.default || imported;
  const root = fileURLToPath(new URL(".", import.meta.url));
  const vite = await createServer({
    root, configFile: path.join(root, "vite.config.js"), logLevel: "error",
    server: { host: "127.0.0.1", port: 0 },
  });
  const contexts = [];
  let browser;
  try {
    await vite.listen();
    const webUrl = `http://127.0.0.1:${vite.httpServer.address().port}`;
    browser = await chromium.launch({ channel: process.env.REQ70_BROWSER_CHANNEL || "msedge", headless: true });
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
    const panel = (page) => page.getByRole("region", { name: "Other eligible courses", exact: true });
    const coursesRequest = (url) => new URL(url).pathname.endsWith("/eligible-courses");
    const termRequest = (url) => new URL(url).pathname === "/api/academic-terms";
    const openDetails = (page, fixture) => page.goto(`${webUrl}/advising/students/${fixture.student.studentId}`);
    const expectedCourses = async (fixture, academicTerm = term) => {
      const response = await fetch(`${baseUrl}/api/advising-students/${fixture.student.studentId}/eligible-courses?academicTerm=${academicTerm._id}`, {
        headers: { Authorization: `Bearer ${token(advisorUser)}` },
      });
      assert.equal(response.status, 200);
      return response.json();
    };
    const assertCourses = async (page, expected) => {
      const table = panel(page).getByRole("table");
      await table.waitFor();
      assert.equal(await table.locator("tbody tr").count(), expected.courses.length);
      for (const course of expected.courses) {
        const row = table.locator("tbody tr").filter({ hasText: course.code });
        assert.equal(await row.count(), 1);
        assert.ok((await row.textContent()).includes(course.name));
      }
    };

    await check("UI Advisor sees eligible courses without altering draft creation or preferences", async () => {
      const fixture = await studentFixture();
      const expected = await expectedCourses(fixture);
      assert.ok(expected.courses.length > 0);
      const { page, errors } = await openPage(advisorUser);
      await openDetails(page, fixture);
      await assertCourses(page, expected);
      assert.equal(await panel(page).getByLabel("Academic term").inputValue(), String(term._id));
      assert.equal(await panel(page).getByRole("button").count(), 0);
      assert.equal(await page.getByText(/(?:requirement|req)\s*70/i).count(), 0);
      await page.getByRole("heading", { name: /^Scheduling preferences/ }).waitFor();
      assert.equal(await page.getByRole("button", { name: "Create draft schedule", exact: true }).isEnabled(), true);
      if (process.env.REQ70_SCREENSHOT_PATH) await page.screenshot({ path: process.env.REQ70_SCREENSHOT_PATH, fullPage: true });
      const refreshed = page.waitForResponse((response) => coursesRequest(response.url()));
      await page.getByRole("button", { name: "Create draft schedule", exact: true }).click();
      await page.getByRole("link", { name: "Open schedule", exact: true }).waitFor();
      await refreshed;
      await assertCourses(page, expected);
      assert.deepEqual(errors, []);
    });

    await check("UI Coordinator selects a term and sees loading instead of stale course rows", async () => {
      const fixture = await studentFixture();
      const expected = await expectedCourses(fixture);
      const otherExpected = await expectedCourses(fixture, otherTerm);
      assert.ok(otherExpected.courses.length > 0);
      let release;
      const gate = new Promise((resolve) => { release = resolve; });
      const { page, errors } = await openPage(coordinator, async (route) => {
        const url = new URL(route.request().url());
        if (coursesRequest(url.href) && url.searchParams.get("academicTerm") === String(otherTerm._id)) await gate;
        return false;
      });
      await openDetails(page, fixture);
      await assertCourses(page, expected);
      await panel(page).getByLabel("Academic term").selectOption(String(otherTerm._id));
      await panel(page).getByText("Loading eligible courses...", { exact: true }).waitFor();
      assert.equal(await panel(page).getByRole("table").count(), 0);
      release();
      await assertCourses(page, otherExpected);
      assert.deepEqual(errors, []);
    });

    await check("UI ignores a late response from the previously selected term", async () => {
      const fixture = await studentFixture();
      const otherExpected = await expectedCourses(fixture, otherTerm);
      let release;
      let started;
      const gate = new Promise((resolve) => { release = resolve; });
      const pending = new Promise((resolve) => { started = resolve; });
      const { page, errors } = await openPage(advisorUser, async (route) => {
        const url = new URL(route.request().url());
        if (coursesRequest(url.href) && url.searchParams.get("academicTerm") === String(term._id)) {
          started();
          await gate;
        }
        return false;
      });
      await openDetails(page, fixture);
      await pending;
      await panel(page).getByLabel("Academic term").selectOption(String(otherTerm._id));
      await assertCourses(page, otherExpected);
      const lateResponse = page.waitForResponse((response) => coursesRequest(response.url()) &&
        new URL(response.url()).searchParams.get("academicTerm") === String(term._id));
      release();
      await lateResponse;
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      await assertCourses(page, otherExpected);
      assert.equal(await panel(page).getByLabel("Academic term").inputValue(), String(otherTerm._id));
      assert.deepEqual(errors, []);
    });

    await check("UI isolates an eligibility error and retries without disabling existing details", async () => {
      const fixture = await studentFixture();
      const expected = await expectedCourses(fixture);
      let fail = true;
      const { page, errors } = await openPage(advisorUser, async (route) => {
        if (fail && coursesRequest(route.request().url())) {
          await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ message: "Unable to load eligible courses." }) });
          return true;
        }
        return false;
      });
      await openDetails(page, fixture);
      await panel(page).getByRole("alert").waitFor();
      assert.equal(await panel(page).getByRole("table").count(), 0);
      assert.equal(await page.getByRole("button", { name: "Create draft schedule", exact: true }).isEnabled(), true);
      await page.getByRole("heading", { name: /^Scheduling preferences/ }).waitFor();
      fail = false;
      await panel(page).getByRole("button", { name: "Retry eligible courses", exact: true }).click();
      await assertCourses(page, expected);
      assert.equal(await panel(page).getByRole("alert").count(), 0);
      assert.deepEqual(errors, []);
    });

    await check("UI retries a term-list failure and supports empty eligibility results", async () => {
      const fixture = await studentFixture({ empty: true });
      let fail = true;
      const { page, errors } = await openPage(coordinator, async (route) => {
        if (fail && termRequest(route.request().url())) {
          await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ message: "Academic terms are temporarily unavailable." }) });
          return true;
        }
        return false;
      });
      await openDetails(page, fixture);
      await panel(page).getByRole("alert").filter({ hasText: "Academic terms are temporarily unavailable." }).waitFor();
      assert.equal(await page.getByRole("button", { name: "Create draft schedule", exact: true }).isEnabled(), true);
      fail = false;
      await panel(page).getByRole("button", { name: "Retry academic terms", exact: true }).click();
      await panel(page).getByText("No other eligible courses are available for this student in the selected term.", { exact: true }).waitFor();
      assert.equal(await panel(page).getByRole("table").count(), 0);
      assert.deepEqual(errors, []);
    });

    await check("UI handles a missing active term and an empty term list without blocking details", async () => {
      const fixture = await studentFixture();
      const { page, errors } = await openPage(advisorUser, async (route) => {
        const url = new URL(route.request().url());
        if (url.pathname === `/api/advising-students/${fixture.student.studentId}`) {
          const response = await route.fetch({ url: `${baseUrl}${url.pathname}` });
          const details = await response.json();
          await route.fulfill({ response, json: { ...details, academicTerm: null } });
          return true;
        }
        return false;
      });
      await openDetails(page, fixture);
      await panel(page).getByLabel("Academic term").waitFor();
      assert.ok(await panel(page).getByLabel("Academic term").inputValue());
      // Without an active term the newest configured term may have no
      // offerings. Staff can still select a term with published courses.
      await panel(page).getByLabel("Academic term").selectOption(String(term._id));
      await assertCourses(page, await expectedCourses(fixture));
      assert.equal(await page.getByRole("button", { name: "Create draft schedule", exact: true }).isDisabled(), true);
      let eligibilityRequests = 0;
      const empty = await openPage(advisorUser, async (route) => {
        if (termRequest(route.request().url())) {
          await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ terms: [] }) });
          return true;
        }
        if (coursesRequest(route.request().url())) eligibilityRequests += 1;
        return false;
      });
      await openDetails(empty.page, fixture);
      await panel(empty.page).getByText("No academic terms are available to check course eligibility.", { exact: true }).waitFor();
      assert.equal(await panel(empty.page).getByRole("combobox").count(), 0);
      assert.equal(eligibilityRequests, 0);
      assert.deepEqual(errors, []);
      assert.deepEqual(empty.errors, []);
    });

    await check("UI refreshes eligible courses after a Coordinator approves mandatory removal", async () => {
      const fixture = await studentFixture({ pendingRemoval: true });
      const expected = await expectedCourses(fixture);
      assert.equal(expected.courses.some((course) => course.courseId === String(fixture.mandatoryCourse._id)), false);
      const { page, errors } = await openPage(coordinator);
      await openDetails(page, fixture);
      await assertCourses(page, expected);
      const controls = page.getByRole("form", { name: `Removal decision for ${fixture.mandatoryCourse.code}` });
      await controls.getByLabel("Decision", { exact: true }).selectOption("APPROVED");
      await controls.getByLabel("Response note").fill("Makeup eligibility confirmed.");
      await controls.getByRole("button", { name: "Save decision", exact: true }).click();
      await panel(page).getByRole("table").getByText(fixture.mandatoryCourse.code, { exact: true }).waitFor();
      assert.equal(await controls.count(), 0);
      assert.deepEqual(errors, []);
    });

    await check("UI eligibility remains readable on a narrow screen and hidden from disallowed roles", async () => {
      const fixture = await studentFixture();
      const expected = await expectedCourses(fixture);
      const { page, errors } = await openPage(coordinator, undefined, { width: 390, height: 844 });
      await openDetails(page, fixture);
      await assertCourses(page, expected);
      await panel(page).getByLabel("Academic term").selectOption(String(otherTerm._id));
      await assertCourses(page, await expectedCourses(fixture, otherTerm));
      assert.deepEqual(errors, []);
      for (const user of [administrator, fixture.user]) {
        let requests = 0;
        const denied = await openPage(user, async (route) => {
          if (coursesRequest(route.request().url())) requests += 1;
          return false;
        });
        await openDetails(denied.page, fixture);
        await denied.page.waitForURL((url) => !url.pathname.startsWith("/advising/students/"));
        assert.equal(await panel(denied.page).count(), 0);
        assert.equal(requests, 0);
        assert.deepEqual(denied.errors, []);
      }
    });
  } finally {
    await Promise.all(contexts.map((context) => context.unrouteAll({ behavior: "wait" })));
    await Promise.all(contexts.map((context) => context.close()));
    if (browser) await browser.close();
    await vite.close();
  }
}
