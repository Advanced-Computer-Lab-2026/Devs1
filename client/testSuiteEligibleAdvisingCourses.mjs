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
  const routeFailures = [];
  const routeTasks = new Set();
  const releases = [];
  const gate = () => {
    let release;
    const promise = new Promise((resolve) => { release = resolve; });
    releases.push(release);
    return { promise, release };
  };
  const waitForSignal = async (promise) => {
    let timeout;
    try {
      await Promise.race([promise, new Promise((_, reject) => {
        timeout = setTimeout(() => reject(new Error("Timed out waiting for the eligibility request.")), 15000);
      })]);
    } finally { clearTimeout(timeout); }
  };
  let shuttingDown = false;
  const expectedClose = (error) => shuttingDown &&
    /Target (?:page, context or browser has been closed|closed)|Request context disposed|Browser has been closed/i.test(error.message);
  const bounded = async (promise, label) => {
    let timeout;
    try {
      return await Promise.race([promise, new Promise((_, reject) => {
        timeout = setTimeout(() => reject(new Error(`Timed out ${label}.`)), 20000);
      })]);
    } finally { clearTimeout(timeout); }
  };
  let failure;
  let browser;
  try {
    await vite.listen();
    const webUrl = `http://127.0.0.1:${vite.httpServer.address().port}`;
    browser = await chromium.launch({ channel: process.env.REQ70_BROWSER_CHANNEL || "msedge", headless: true });
    const openPage = async (user, intercept, viewport = { width: 1440, height: 1000 }) => {
      const context = await browser.newContext({ viewport });
      contexts.push(context);
      await context.route(/https:\/\/(?:fonts\.googleapis\.com|fonts\.gstatic\.com)\//, async (route) => {
        try { await route.abort(); } catch (error) { if (!expectedClose(error)) routeFailures.push(error); }
      });
      await context.addInitScript(({ sessionToken, sessionUser }) => {
        localStorage.setItem("gucToken", sessionToken);
        localStorage.setItem("gucUser", JSON.stringify(sessionUser));
      }, { sessionToken: token(user), sessionUser: { role: user.role, fullName: user.fullName, email: user.email } });
      await context.route("http://localhost:5000/**", (route) => {
        const task = (async () => {
          try {
            if (intercept && await intercept(route)) return;
            const url = new URL(route.request().url());
            const response = await route.fetch({ url: `${baseUrl}${url.pathname}${url.search}` });
            await route.fulfill({ response });
          } catch (error) {
            // Keep asynchronous handler failures in the final result alongside
            // assertion and cleanup failures instead of losing the first error.
            if (!expectedClose(error)) routeFailures.push(error);
            try { await route.abort("failed"); } catch { /* A handled route cannot be aborted again. */ }
          }
        })();
        routeTasks.add(task);
        task.finally(() => routeTasks.delete(task));
        return task;
      });
      const page = await context.newPage();
      page.setDefaultTimeout(15000);
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      return { page, errors, context };
    };
    const panel = (page) => page.getByRole("region", { name: "Other eligible courses", exact: true });
    const coursesRequest = (url) => new URL(url).pathname.endsWith("/eligible-courses");
    const termRequest = (url) => new URL(url).pathname === "/api/academic-terms";
    const openDetails = (page, fixture) => page.goto(`${webUrl}/advising/students/${fixture.student.studentId}`);
    const navigateStudent = (page, fixture) => page.evaluate((studentId) => {
      window.history.pushState({}, "", `/advising/students/${studentId}`);
      window.dispatchEvent(new PopStateEvent("popstate"));
    }, fixture.student.studentId);
    const settleRendering = (page) => page.evaluate(() =>
      new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const expectedCourses = async (fixture, academicTerm = term) => {
      const response = await fetch(`${baseUrl}/api/advising-students/${fixture.student.studentId}/eligible-courses?academicTerm=${academicTerm._id}`, {
        headers: { Authorization: `Bearer ${token(advisorUser)}` },
        signal: AbortSignal.timeout(15000),
      });
      assert.equal(response.status, 200);
      return response.json();
    };
    const assertCourses = async (page, expected) => {
      const table = panel(page).getByRole("table", { name: /^Eligible courses and selected draft courses/ });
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
      assert.equal(await panel(page).getByRole("button", { name: /^Add .* to draft$/ }).count(), 0);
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

    await check("UI blocks draft addition until the course has enough activated extra hours", async () => {
      const fixture = await studentFixture();
      const expected = await expectedCourses(fixture);
      const course = expected.courses[0];
      const openPageWithGrant = async (settled) => openPage(advisorUser, async (route) => {
        if (!coursesRequest(route.request().url())) return false;
        const response = await route.fetch();
        const data = await response.json();
        const totalAllowed = settled ? 32 : 30;
        await route.fulfill({ response, json: {
          ...data,
          selection: { ...data.selection, canAddCourses: true, draft: {
            scheduleId: "000000000000000000000071", status: "DRAFT", version: 1, courseIds: [],
          } },
          creditHourSummary: { available: true, selected: 30, allowed: totalAllowed,
            standard: 30, standardForCourses: 30, extra: totalAllowed - 30, remaining: totalAllowed - 30,
            reservedForBachelor: 0, draftVersion: 1,
            activatedExtraHourGrants: settled ? [{ courseId: course.courseId, hours: 2, totalAllowed: 32 }] : [],
          },
          extraHours: { ...data.extraHours, canRequest: true, pendingCoordinatorDecision: false,
            standardCreditHourAllowance: 30, maximumCreditHours: 33, courseRequestStatuses: {},
            options: [{ ...course, pricingCategory: "NEW_COURSE" }] },
        } });
        return true;
      });

      const blocked = await openPageWithGrant(false);
      await openDetails(blocked.page, fixture);
      const blockedRow = panel(blocked.page).getByRole("table", { name: /^Eligible courses and selected draft courses/ })
        .locator("tbody tr").filter({ hasText: course.code });
      assert.equal(await blockedRow.getByRole("button", { name: `Add ${course.code} to draft` }).isDisabled(), true);
      await blockedRow.getByText(/Request extra hours for this course below/, { exact: false }).waitFor();
      assert.deepEqual(blocked.errors, []);

      const authorized = await openPageWithGrant(true);
      await openDetails(authorized.page, fixture);
      const authorizedRow = panel(authorized.page).getByRole("table", { name: /^Eligible courses and selected draft courses/ })
        .locator("tbody tr").filter({ hasText: course.code });
      assert.equal(await authorizedRow.getByRole("button", { name: `Add ${course.code} to draft` }).isEnabled(), true);
      await authorizedRow.getByText("Approved and settled extra hours authorize this course.", { exact: true }).waitFor();
      assert.deepEqual(authorized.errors, []);
    });

    await check("UI opens a selected course's lecture, tutorial and lab slots with remaining capacity", async () => {
      const fixture = await studentFixture();
      const expected = await expectedCourses(fixture);
      const course = expected.courses[0];
      let slotRequestCount = 0;
      const groups = [
        { id: "lecture-slot", type: "LECTURE", frequency: "WEEKLY", groupNumber: 1, lectureGroupNumber: null,
          day: "SUNDAY", startTime: "08:15", endTime: "09:45", room: "H1", maximumCapacity: 30, remainingCapacity: 12 },
        { id: "tutorial-slot", type: "TUTORIAL", frequency: "WEEKLY", groupNumber: 1, lectureGroupNumber: 1,
          day: "MONDAY", startTime: "10:00", endTime: "11:30", room: "c2.101", maximumCapacity: 20, remainingCapacity: 1 },
        { id: "lab-slot", type: "LAB", frequency: "WEEKLY", groupNumber: 1, lectureGroupNumber: null,
          day: "TUESDAY", startTime: "11:45", endTime: "13:15", room: "c2.102", maximumCapacity: 15, remainingCapacity: 0 },
      ];
      const { page, errors } = await openPage(advisorUser, async (route) => {
        const url = new URL(route.request().url());
        if (url.pathname.endsWith("/slots")) {
          slotRequestCount += 1;
          assert.equal(url.searchParams.get("academicTerm"), String(term._id));
          await route.fulfill({ status: 200, json: { courseOfferingId: course.courseOfferingId, groups } });
          return true;
        }
        return false;
      });
      await openDetails(page, fixture);
      await assertCourses(page, expected);
      const courseTable = panel(page).getByRole("table", { name: /^Eligible courses and selected draft courses/ });
      await courseTable.getByRole("button", { name: `View available slots for ${course.code}` }).click();
      const slots = panel(page).getByRole("table", { name: `Available lecture, tutorial and lab slots for ${course.code}` });
      await slots.waitFor();
      assert.equal(slotRequestCount, 1);
      assert.equal(await slots.getByRole("row").count(), 4);
      assert.ok((await slots.textContent()).includes("Lecture"));
      assert.ok((await slots.textContent()).includes("Tutorial"));
      assert.ok((await slots.textContent()).includes("Lab"));
      assert.ok((await slots.textContent()).includes("1 remaining of 20"));
      assert.ok((await slots.textContent()).includes("Full"));
      const hideButton = courseTable.getByRole("button", { name: `Hide available slots for ${course.code}` });
      await courseTable.locator("tbody > tr").filter({ has: hideButton }).getByRole("button").click();
      assert.equal(await panel(page).getByRole("table", { name: `Available lecture, tutorial and lab slots for ${course.code}` }).count(), 0);
      assert.deepEqual(errors, []);
    });

    await check("UI Coordinator selects a term and sees loading instead of stale course rows", async () => {
      const fixture = await studentFixture();
      const expected = await expectedCourses(fixture);
      const otherExpected = await expectedCourses(fixture, otherTerm);
      assert.ok(otherExpected.courses.length > 0);
      const pending = gate();
      const { page, errors } = await openPage(coordinator, async (route) => {
        const url = new URL(route.request().url());
        if (coursesRequest(url.href) && url.searchParams.get("academicTerm") === String(otherTerm._id)) await pending.promise;
        return false;
      });
      await openDetails(page, fixture);
      await assertCourses(page, expected);
      await panel(page).getByLabel("Academic term").selectOption(String(otherTerm._id));
      await panel(page).getByText("Loading eligible courses...", { exact: true }).waitFor();
      assert.equal(await panel(page).getByRole("table").count(), 0);
      pending.release();
      await assertCourses(page, otherExpected);
      assert.deepEqual(errors, []);
    });

    await check("UI ignores a late response from the previously selected term", async () => {
      const fixture = await studentFixture();
      const otherExpected = await expectedCourses(fixture, otherTerm);
      const blocked = gate();
      const started = gate();
      const { page, errors } = await openPage(advisorUser, async (route) => {
        const url = new URL(route.request().url());
        if (coursesRequest(url.href) && url.searchParams.get("academicTerm") === String(term._id)) {
          started.release();
          await blocked.promise;
        }
        return false;
      });
      await openDetails(page, fixture);
      await waitForSignal(started.promise);
      await panel(page).getByLabel("Academic term").selectOption(String(otherTerm._id));
      await assertCourses(page, otherExpected);
      const lateResponse = page.waitForResponse((response) => coursesRequest(response.url()) &&
        new URL(response.url()).searchParams.get("academicTerm") === String(term._id));
      blocked.release();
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
      await panel(page).getByRole("table", { name: /^Eligible courses and selected draft courses/ })
        .getByText(fixture.mandatoryCourse.code, { exact: true }).waitFor();
      assert.equal(await controls.count(), 0);
      assert.deepEqual(errors, []);
    });

    await check("UI ignores a late error from a previously selected term", async () => {
      const fixture = await studentFixture();
      const blocked = gate();
      const started = gate();
      const { page, errors } = await openPage(advisorUser, async (route) => {
        const url = new URL(route.request().url());
        if (coursesRequest(url.href) && url.searchParams.get("academicTerm") === String(term._id)) {
          started.release();
          await blocked.promise;
          await route.fulfill({ status: 500, json: { message: "Previous term failed." } });
          return true;
        }
        return false;
      });
      await openDetails(page, fixture);
      await waitForSignal(started.promise);
      await panel(page).getByLabel("Academic term").selectOption(String(otherTerm._id));
      const expected = await expectedCourses(fixture, otherTerm);
      await assertCourses(page, expected);
      const late = page.waitForResponse((response) => coursesRequest(response.url()) && response.status() === 500);
      blocked.release();
      await late;
      await settleRendering(page);
      await assertCourses(page, expected);
      assert.equal(await panel(page).getByRole("alert").count(), 0);
      assert.deepEqual(errors, []);
    });

    await check("UI rapid term changes show only the latest request even when an older same-term response arrives last", async () => {
      const fixture = await studentFixture();
      const blocked = gate();
      const started = gate();
      let first = true;
      const { page, errors } = await openPage(coordinator, async (route) => {
        const url = new URL(route.request().url());
        if (first && coursesRequest(url.href) && url.searchParams.get("academicTerm") === String(term._id)) {
          first = false;
          const response = await route.fetch({ url: `${baseUrl}${url.pathname}${url.search}` });
          const data = await response.json();
          started.release();
          await blocked.promise;
          await route.fulfill({ response, json: { ...data, courses: data.courses.map((course) => ({
            ...course, name: "Outdated same-term response",
          })) } });
          return true;
        }
        return false;
      });
      await openDetails(page, fixture);
      await waitForSignal(started.promise);
      const select = panel(page).getByLabel("Academic term");
      await select.selectOption(String(otherTerm._id));
      await assertCourses(page, await expectedCourses(fixture, otherTerm));
      await select.selectOption(String(term._id));
      const expected = await expectedCourses(fixture);
      await assertCourses(page, expected);
      const late = page.waitForResponse((response) => coursesRequest(response.url()) &&
        new URL(response.url()).searchParams.get("academicTerm") === String(term._id));
      blocked.release();
      await late;
      await settleRendering(page);
      await assertCourses(page, expected);
      assert.equal(await panel(page).getByText("Outdated same-term response", { exact: true }).count(), 0);
      assert.deepEqual(errors, []);
    });

    await check("UI student navigation discards an earlier student's pending eligibility response", async () => {
      const first = await studentFixture();
      const second = await studentFixture({ empty: true });
      const blocked = gate();
      const started = gate();
      const { page, errors } = await openPage(advisorUser, async (route) => {
        const url = new URL(route.request().url());
        if (url.pathname === `/api/advising-students/${first.student.studentId}/eligible-courses`) {
          const response = await route.fetch({ url: `${baseUrl}${url.pathname}${url.search}` });
          started.release();
          await blocked.promise;
          await route.fulfill({ response });
          return true;
        }
        return false;
      });
      await openDetails(page, first);
      await waitForSignal(started.promise);
      await navigateStudent(page, second);
      const empty = panel(page).getByText("No other eligible courses are available for this student in the selected term.", { exact: true });
      await empty.waitFor();
      const late = page.waitForResponse((response) => new URL(response.url()).pathname ===
        `/api/advising-students/${first.student.studentId}/eligible-courses`);
      blocked.release();
      await late;
      await settleRendering(page);
      assert.equal(await empty.count(), 1);
      assert.equal(await panel(page).getByRole("table").count(), 0);
      assert.equal(await page.getByRole("region", { name: "Student profile" })
        .getByText(second.student.studentId, { exact: true }).count(), 1);
      assert.deepEqual(errors, []);
    });

    await check("UI revisiting a term hides its cached rows until its fresh eligibility request completes", async () => {
      const fixture = await studentFixture();
      const expected = await expectedCourses(fixture);
      const blocked = gate();
      const springStarted = gate();
      const winterStarted = gate();
      let block = false;
      const { page, errors } = await openPage(advisorUser, async (route) => {
        if (block && coursesRequest(route.request().url())) {
          const url = new URL(route.request().url());
          if (url.searchParams.get("academicTerm") === String(otherTerm._id)) springStarted.release();
          else winterStarted.release();
          await blocked.promise;
          if (url.searchParams.get("academicTerm") === String(term._id)) {
            await route.fulfill({ status: 200, json: { ...expected, courses: [], count: 0 } });
            return true;
          }
        }
        return false;
      });
      await openDetails(page, fixture);
      await assertCourses(page, expected);
      block = true;
      const select = panel(page).getByLabel("Academic term");
      await select.selectOption(String(otherTerm._id));
      await waitForSignal(springStarted.promise);
      await select.selectOption(String(term._id));
      await waitForSignal(winterStarted.promise);
      assert.equal(await panel(page).getByRole("table").count(), 0);
      await panel(page).getByText("Loading eligible courses...", { exact: true }).waitFor();
      blocked.release();
      await panel(page).getByText("No other eligible courses are available for this student in the selected term.", { exact: true }).waitFor();
      assert.equal(await panel(page).getByRole("table").count(), 0);
      assert.deepEqual(errors, []);
    });

    await check("UI student navigation isolates a pending academic-term list from the next profile", async () => {
      const first = await studentFixture();
      const second = await studentFixture();
      const blocked = gate();
      const started = gate();
      let previousStudent = true;
      const { page, errors } = await openPage(coordinator, async (route) => {
        if (previousStudent && termRequest(route.request().url())) {
          started.release();
          await blocked.promise;
          await route.fulfill({ status: 200, json: { terms: [] } });
          return true;
        }
        return false;
      });
      await openDetails(page, first);
      await waitForSignal(started.promise);
      await panel(page).getByText("Loading academic terms...", { exact: true }).waitFor();
      previousStudent = false;
      await navigateStudent(page, second);
      const expected = await expectedCourses(second);
      await assertCourses(page, expected);
      const late = page.waitForResponse((response) => termRequest(response.url()));
      blocked.release();
      await late;
      await settleRendering(page);
      await assertCourses(page, expected);
      assert.equal(await panel(page).getByLabel("Academic term").inputValue(), String(term._id));
      assert.deepEqual(errors, []);
    });

    await check("UI a details refresh invalidates an older eligibility snapshot after a removal decision", async () => {
      const fixture = await studentFixture({ pendingRemoval: true });
      const blocked = gate();
      const started = gate();
      let firstCourses = true;
      const { page, errors } = await openPage(coordinator, async (route) => {
        if (firstCourses && coursesRequest(route.request().url())) {
          firstCourses = false;
          const url = new URL(route.request().url());
          const response = await route.fetch({ url: `${baseUrl}${url.pathname}${url.search}` });
          started.release();
          await blocked.promise;
          await route.fulfill({ response });
          return true;
        }
        return false;
      });
      await openDetails(page, fixture);
      await waitForSignal(started.promise);
      const controls = page.getByRole("form", { name: `Removal decision for ${fixture.mandatoryCourse.code}` });
      await controls.getByLabel("Decision", { exact: true }).selectOption("APPROVED");
      await controls.getByLabel("Response note").fill("Makeup eligibility confirmed.");
      await controls.getByRole("button", { name: "Save decision", exact: true }).click();
      const row = panel(page).getByRole("table", { name: /^Eligible courses and selected draft courses/ })
        .getByText(fixture.mandatoryCourse.code, { exact: true });
      await row.waitFor();
      const expected = await expectedCourses(fixture);
      assert.ok(expected.courses.some((course) => course.courseId === String(fixture.mandatoryCourse._id)));
      const late = page.waitForResponse((response) => coursesRequest(response.url()));
      blocked.release();
      await late;
      await settleRendering(page);
      await assertCourses(page, expected);
      assert.equal(await row.count(), 1);
      assert.deepEqual(errors, []);
    });

    await check("UI authorization, service and transport errors preserve details and recover through Retry", async () => {
      const fixture = await studentFixture();
      const expected = await expectedCourses(fixture);
      for (const status of [401, 403, 503, "network"]) {
        let fail = true;
        const { page, errors, context } = await openPage(advisorUser, async (route) => {
          if (fail && coursesRequest(route.request().url())) {
            if (status === "network") await route.abort("failed");
            else await route.fulfill({ status, json: { message: `Eligibility unavailable (${status}).` } });
            return true;
          }
          return false;
        });
        await openDetails(page, fixture);
        const alert = panel(page).getByRole("alert");
        await alert.waitFor();
        assert.ok((await alert.textContent()).includes(status === "network"
          ? "Unable to connect to the server. Please try again." : `Eligibility unavailable (${status}).`));
        assert.equal(await panel(page).getByRole("table").count(), 0);
        assert.equal(await page.getByRole("button", { name: "Create draft schedule", exact: true }).isEnabled(), true);
        fail = false;
        await panel(page).getByRole("button", { name: "Retry eligible courses", exact: true }).click();
        await assertCourses(page, expected);
        assert.equal(await alert.count(), 0);
        assert.deepEqual(errors, []);
        await context.close();
        contexts.splice(contexts.indexOf(context), 1);
      }
    });

    await check("UI long and HTML-like course names remain literal and contained on desktop and mobile", async () => {
      const fixture = await studentFixture();
      const expected = await expectedCourses(fixture);
      const unusual = `<img src=x onerror="window.courseMarkupExecuted=true">العربية & <script>alert(1)</script>${"x".repeat(4096)}`;
      const altered = { ...expected, courses: expected.courses.map((course, index) => index === 0 ? { ...course, name: unusual } : course) };
      const { page, errors } = await openPage(coordinator, async (route) => {
        if (coursesRequest(route.request().url())) {
          await route.fulfill({ status: 200, json: altered });
          return true;
        }
        return false;
      });
      await openDetails(page, fixture);
      await assertCourses(page, altered);
      assert.equal(await panel(page).locator("img, script").count(), 0);
      assert.equal(await page.evaluate(() => window.courseMarkupExecuted), undefined);
      for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }]) {
        await page.setViewportSize(viewport);
        const dimensions = await page.evaluate(() => ({ width: document.documentElement.clientWidth,
          scrollWidth: document.documentElement.scrollWidth }));
        assert.ok(dimensions.scrollWidth <= dimensions.width + 1, `Course text overflow at ${viewport.width}px: ${JSON.stringify(dimensions)}`);
        const bounds = await panel(page).boundingBox();
        assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= viewport.width + 1);
      }
      const select = panel(page).getByLabel("Academic term");
      await select.focus();
      assert.equal(await select.evaluate((element) => element === document.activeElement), true);
      assert.deepEqual(errors, []);
    });

    await check("UI selected draft rows remain identifiable without inflating the eligible-course count", async () => {
      const fixture = await studentFixture();
      const expected = await expectedCourses(fixture);
      const selected = { courseId: "000000000000000000000070", code: "SAVED 070", name: "Previously selected draft course",
        courseType: "CORE", creditHours: 2, isMandatory: false };
      const { page, errors } = await openPage(coordinator, async (route) => {
        if (coursesRequest(route.request().url())) {
          await route.fulfill({ status: 200, json: { ...expected, selectedCourses: [selected],
            selection: { canAddCourses: false, message: "Read-only draft.", draft: {
              scheduleId: "000000000000000000000071", status: "DRAFT", version: 1, courseIds: [selected.courseId],
            } } } });
          return true;
        }
        return false;
      });
      await openDetails(page, fixture);
      const table = panel(page).getByRole("table", { name: /^Eligible courses and selected draft courses/ });
      await table.getByText(selected.name, { exact: true }).waitFor();
      assert.equal(await table.locator("tbody tr").count(), expected.courses.length + 1);
      assert.ok((await panel(page).locator(".eligible-courses-summary").textContent()).includes(`${expected.count} eligible course`));
      assert.equal(await table.getByRole("button", { name: `Remove ${selected.code} from draft`, exact: true }).isDisabled(), true);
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
  } catch (error) {
    failure = error;
  } finally {
    for (const release of releases) release();
    const failures = failure ? [failure] : [];
    const collect = (results) => {
      for (const result of results) if (result.status === "rejected") failures.push(result.reason);
    };
    // Closing contexts cancels outstanding requests before waiting for their
    // handlers, including a gate released by a failing assertion above.
    shuttingDown = true;
    collect(await Promise.allSettled(contexts.map((context) => bounded(context.close(), "closing the test browser context"))));
    try { if (browser) await bounded(browser.close(), "closing the test browser"); } catch (error) { failures.push(error); }
    try { await bounded(Promise.allSettled([...routeTasks]).then(collect), "settling intercepted API requests"); } catch (error) { failures.push(error); }
    try { await bounded(vite.close(), "closing the test client server"); } catch (error) { failures.push(error); }
    failures.push(...routeFailures);
    if (failures.length === 1) throw failures[0];
    if (failures.length > 1) throw new AggregateError(failures, "Eligible-course browser verification and cleanup failed.");
  }
}
