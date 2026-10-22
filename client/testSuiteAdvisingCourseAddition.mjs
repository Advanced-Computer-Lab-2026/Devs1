// Requirement 71: actual React and API interactions in an isolated test session.
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createServer } from "vite";

export async function runAdvisingCourseAdditionUi({
  baseUrl, coordinator, advisorUser, administrator, scenario, offeredCourse, token, term, otherTerm, check,
}) {
  const moduleName = process.env.REQ71_PLAYWRIGHT_MODULE || "playwright";
  const imported = await import(path.isAbsolute(moduleName) ? pathToFileURL(moduleName).href : moduleName);
  const { chromium } = imported.default || imported;
  const root = fileURLToPath(new URL(".", import.meta.url));
  const vite = await createServer({ root, configFile: path.join(root, "vite.config.js"), logLevel: "error",
    server: { host: "127.0.0.1", port: 0 } });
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
  const bounded = async (promise, label) => {
    let timeout;
    try {
      return await Promise.race([promise, new Promise((_, reject) => {
        timeout = setTimeout(() => reject(new Error(`Timed out ${label}.`)), 20000);
      })]);
    } finally { clearTimeout(timeout); }
  };
  let shuttingDown = false;
  const expectedClose = (error) => shuttingDown &&
    /Target (?:page, context or browser has been closed|closed)|Request context disposed|Browser has been closed|Fetch response has been disposed/i.test(error.message);
  let failure;
  let browser;
  try {
    await vite.listen();
    const webUrl = `http://127.0.0.1:${vite.httpServer.address().port}`;
    browser = await chromium.launch({ channel: process.env.REQ71_BROWSER_CHANNEL || "msedge", headless: true });
    const openPage = async (actor, intercept, viewport = { width: 1440, height: 1000 }) => {
      const context = await browser.newContext({ viewport });
      contexts.push(context);
      await context.route(/https:\/\/(?:fonts\.googleapis\.com|fonts\.gstatic\.com)\//, async (route) => {
        try { await route.abort(); } catch (error) { if (!expectedClose(error)) routeFailures.push(error); }
      });
      await context.addInitScript(({ sessionToken, sessionUser }) => {
        localStorage.setItem("gucToken", sessionToken);
        localStorage.setItem("gucUser", JSON.stringify(sessionUser));
      }, { sessionToken: token(actor), sessionUser: { role: actor.role, fullName: actor.fullName, email: actor.email } });
      await context.route("http://localhost:5000/**", (route) => {
        const task = (async () => {
          try {
            if (intercept && await intercept(route)) return;
            const url = new URL(route.request().url());
            const response = await route.fetch({ url: `${baseUrl}${url.pathname}${url.search}` });
            await route.fulfill({ response });
          } catch (error) {
            if (!expectedClose(error)) routeFailures.push(error);
            try { await route.abort("failed"); } catch { /* The route may already be handled. */ }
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
    const targetRow = (page, fixture) => panel(page).locator("tbody tr").filter({ hasText: fixture.target.course.code });
    const courseRow = (page, course) => panel(page).locator("tbody tr").filter({ hasText: course.code });
    const addButton = (page, fixture) => targetRow(page, fixture).getByRole("button", { name: `Add ${fixture.target.course.code} to draft`, exact: true });
    const removeButton = (page, course) => courseRow(page, course)
      .getByRole("button", { name: `Remove ${course.code} from draft`, exact: true });
    const assertEnabled = async (button) => {
      // A persisted row may render before the awaited details refresh finishes.
      // Wait for an actionable button across row refreshes, then assert it.
      await button.click({ trial: true });
      assert.equal(await button.isEnabled(), true);
    };
    const openDetails = (page, fixture) => page.goto(`${webUrl}/advising/students/${fixture.student.studentId}`);
    const navigateStudent = (page, fixture) => page.evaluate((studentId) => {
      window.history.pushState({}, "", `/advising/students/${studentId}`);
      window.dispatchEvent(new PopStateEvent("popstate"));
    }, fixture.student.studentId);
    const settleRendering = (page) => page.evaluate(() =>
      new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const isAddition = (request) => request.method() === "POST" && new URL(request.url()).pathname.endsWith("/draft-schedule/courses");
    const isRemoval = (request) => request.method() === "DELETE" &&
      /\/draft-schedule\/courses\/[0-9a-f]{24}$/i.test(new URL(request.url()).pathname);
    const savedDraft = async (fixture) => {
      const response = await fetch(`${baseUrl}/api/advising-students/${fixture.student.studentId}/eligible-courses?academicTerm=${term._id}`,
        { headers: { Authorization: `Bearer ${token(coordinator)}` }, signal: AbortSignal.timeout(15000) });
      assert.equal(response.status, 200);
      return (await response.json()).selection.draft;
    };

    await check("UI same-frame repeated additions submit only once while the request is pending", async () => {
      for (const actor of [advisorUser, coordinator]) {
        const fixture = await scenario();
        const held = gate();
        let submissions = 0;
        const { page, errors } = await openPage(actor, async (route) => {
          if (isAddition(route.request())) {
            submissions += 1;
            await held.promise;
          }
          return false;
        });
        await openDetails(page, fixture);
        await addButton(page, fixture).waitFor();
        await addButton(page, fixture).evaluate((button) => {
          for (let index = 0; index < 20; index += 1) button.click();
        });
        await targetRow(page, fixture).getByText("Adding course...", { exact: true }).waitFor();
        await settleRendering(page);
        assert.equal(submissions, 1);
        held.release();
        await removeButton(page, fixture.target.course).waitFor();
        assert.equal((await savedDraft(fixture)).version, 3);
        assert.deepEqual(errors, []);
      }
    });

    await check("UI serializes same-frame course additions and removals in either activation order", async () => {
      for (const addFirst of [true, false]) {
        const fixture = await scenario({ hours: 2 });
        const selected = fixture.selectedCourses[0].course;
        const held = gate();
        const submissions = [];
        const { page, errors } = await openPage(coordinator, async (route) => {
          if (isAddition(route.request()) || isRemoval(route.request())) {
            submissions.push(route.request().method());
            await held.promise;
          }
          return false;
        });
        await openDetails(page, fixture);
        await addButton(page, fixture).waitFor();
        await removeButton(page, selected).waitFor();
        await panel(page).evaluate((element, { addition, removal, addFirst }) => {
          const add = element.querySelector(`[aria-label="${addition}"]`);
          const remove = element.querySelector(`[aria-label="${removal}"]`);
          if (addFirst) { add.click(); remove.click(); } else { remove.click(); add.click(); }
        }, { addition: `Add ${fixture.target.course.code} to draft`, removal: `Remove ${selected.code} from draft`, addFirst });
        await panel(page).getByText(addFirst ? "Adding course..." : "Removing course...", { exact: true }).waitFor();
        await settleRendering(page);
        assert.deepEqual(submissions, [addFirst ? "POST" : "DELETE"]);
        held.release();
        await panel(page).getByRole("status").filter({ hasText: addFirst ? "Course added" : "Course removed" }).waitFor();
        const saved = await savedDraft(fixture);
        assert.equal(saved.version, 3);
        assert.equal(saved.courseIds.length, addFirst ? 2 : 0);
        assert.deepEqual(errors, []);
      }
    });
    await check("UI does not submit a second different course during same-frame activation", async () => {
      const fixture = await scenario();
      const second = await offeredCourse(fixture.student);
      const held = gate();
      const offerings = [];
      const { page, errors } = await openPage(advisorUser, async (route) => {
        if (isAddition(route.request())) {
          offerings.push(route.request().postDataJSON().courseOffering);
          await held.promise;
        }
        return false;
      });
      await openDetails(page, fixture);
      await addButton(page, fixture).waitFor();
      await panel(page).evaluate((element, labels) => {
        for (const label of labels) element.querySelector(`[aria-label="${label}"]`).click();
      }, [`Add ${fixture.target.course.code} to draft`, `Add ${second.course.code} to draft`]);
      await targetRow(page, fixture).getByText("Adding course...", { exact: true }).waitFor();
      await settleRendering(page);
      assert.deepEqual(offerings, [String(fixture.target.offering._id)]);
      held.release();
      await removeButton(page, fixture.target.course).waitFor();
      await panel(page).getByRole("status").filter({ hasText: "Course added to the draft schedule." }).waitFor();
      await assertEnabled(courseRow(page, second.course).getByRole("button", { name: `Add ${second.course.code} to draft`, exact: true }));
      assert.deepEqual((await savedDraft(fixture)).courseIds, [String(fixture.target.course._id)]);
      assert.deepEqual(errors, []);
    });

    await check("UI offers no additions while eligibility is loading, failed, empty or read-only", async () => {
      const fixture = await scenario();
      const initial = gate();
      let mode = "loading";
      let additions = 0;
      const { page, errors } = await openPage(coordinator, async (route) => {
        if (isAddition(route.request())) additions += 1;
        if (new URL(route.request().url()).pathname.endsWith("/eligible-courses")) {
          if (mode === "loading") {
            await initial.promise;
            await route.fulfill({ status: 503, json: { message: "Eligibility temporarily unavailable." } });
            return true;
          }
          const response = await route.fetch({ url: `${baseUrl}${new URL(route.request().url()).pathname}${new URL(route.request().url()).search}` });
          assert.equal(response.status(), 200);
          const data = await response.json();
          if (mode === "empty") {
            await route.fulfill({ status: 200, json: { ...data, courses: [], count: 0 } });
            return true;
          }
          if (mode === "read-only") {
            await route.fulfill({ status: 200, json: { ...data,
              selection: { ...data.selection, canAddCourses: false, message: "The advising period has closed." } } });
            return true;
          }
        }
        return false;
      });
      await openDetails(page, fixture);
      await panel(page).getByText("Loading eligible courses...", { exact: true }).waitFor();
      assert.equal(await addButton(page, fixture).count(), 0);
      initial.release();
      await panel(page).getByRole("alert").filter({ hasText: "Eligibility temporarily unavailable." }).waitFor();
      assert.equal(await addButton(page, fixture).count(), 0);
      mode = "empty";
      await panel(page).getByRole("button", { name: "Retry eligible courses", exact: true }).click();
      await panel(page).getByText("No other eligible courses are available for this student in the selected term.", { exact: true }).waitFor();
      assert.equal(await addButton(page, fixture).count(), 0);
      mode = "read-only";
      await page.reload();
      await panel(page).getByText("The advising period has closed.", { exact: true }).waitFor();
      assert.equal(await addButton(page, fixture).isDisabled(), true);
      await addButton(page, fixture).evaluate((button) => button.click());
      assert.equal(additions, 0);
      assert.equal((await savedDraft(fixture)).version, 2);
      assert.deepEqual(errors, []);
    });

    await check("UI Advisor adds a course once, shows saving feedback and retains the selection after reload", async () => {
      const fixture = await scenario();
      let release;
      const gate = new Promise((resolve) => { release = resolve; releases.push(resolve); });
      let submissions = 0;
      const { page, errors } = await openPage(advisorUser, async (route) => {
        if (isAddition(route.request())) {
          submissions += 1;
          assert.deepEqual(route.request().postDataJSON(), { academicTerm: String(term._id),
            courseOffering: String(fixture.target.offering._id), version: 2 });
          await gate;
        }
        return false;
      });
      await openDetails(page, fixture);
      await addButton(page, fixture).click();
      await targetRow(page, fixture).getByText("Adding course...", { exact: true }).waitFor();
      assert.equal(await addButton(page, fixture).isDisabled(), true);
      assert.equal(await panel(page).getByLabel("Academic term").isDisabled(), true);
      release();
      await panel(page).getByRole("status").filter({ hasText: "Course added to the draft schedule." }).waitFor();
      await removeButton(page, fixture.target.course).waitFor();
      assert.equal(await addButton(page, fixture).count(), 0);
      assert.equal(submissions, 1);
      assert.equal(await page.getByText(/(?:req|requirement)\s*71/i).count(), 0);
      if (process.env.REQ71_SCREENSHOT_PATH) await page.screenshot({ path: process.env.REQ71_SCREENSHOT_PATH, fullPage: true });
      await page.reload();
      await removeButton(page, fixture.target.course).waitFor();
      assert.equal((await savedDraft(fixture)).version, 3);
      assert.deepEqual(errors, []);
    });
    await check("UI Coordinator retries a failed addition without losing the displayed eligible courses", async () => {
      const fixture = await scenario();
      let fail = true;
      const { page, errors } = await openPage(coordinator, async (route) => {
        if (fail && isAddition(route.request())) {
          await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ message: "Addition temporarily unavailable." }) });
          return true;
        }
        return false;
      });
      await openDetails(page, fixture);
      await addButton(page, fixture).click();
      await panel(page).getByRole("alert").filter({ hasText: "Addition temporarily unavailable." }).waitFor();
      await assertEnabled(addButton(page, fixture));
      assert.equal((await savedDraft(fixture)).version, 2);
      fail = false;
      await addButton(page, fixture).click();
      await removeButton(page, fixture.target.course).waitFor();
      assert.equal(await panel(page).getByRole("alert").count(), 0);
      assert.deepEqual(errors, []);
    });
    await check("UI rejected additions preserve the draft and allow a deliberate retry for validation and authorization errors", async () => {
      for (const status of [400, 401, 403, 422, 503]) {
        const fixture = await scenario();
        let rejected = true;
        const message = `Addition rejected (${status}).`;
        const { page, errors } = await openPage(coordinator, async (route) => {
          if (rejected && isAddition(route.request())) {
            await route.fulfill({ status, json: { message } });
            return true;
          }
          return false;
        });
        await openDetails(page, fixture);
        await addButton(page, fixture).click();
        await panel(page).getByRole("alert").filter({ hasText: message }).waitFor();
        await assertEnabled(addButton(page, fixture));
        assert.equal((await savedDraft(fixture)).version, 2);
        assert.equal((await savedDraft(fixture)).courseIds.length, 0);
        rejected = false;
        await addButton(page, fixture).click();
        await removeButton(page, fixture.target.course).waitFor();
        assert.equal((await savedDraft(fixture)).version, 3);
        assert.deepEqual(errors, []);
      }
    });
    await check("UI uses its fallback error for an invalid server response without inventing a successful addition", async () => {
      const fixture = await scenario();
      const { page, errors } = await openPage(advisorUser, async (route) => {
        if (isAddition(route.request())) {
          await route.fulfill({ status: 502, contentType: "text/plain", body: "Upstream unavailable" });
          return true;
        }
        return false;
      });
      await openDetails(page, fixture);
      await addButton(page, fixture).click();
      await panel(page).getByRole("alert").filter({ hasText: "Unable to add the course to the draft schedule." }).waitFor();
      await assertEnabled(addButton(page, fixture));
      assert.equal((await savedDraft(fixture)).version, 2);
      assert.deepEqual(errors, []);
    });
    await check("UI recovers a lost successful response through conflict refresh without adding the course twice", async () => {
      const fixture = await scenario();
      let loseReply = true;
      let additions = 0;
      const { page, errors } = await openPage(advisorUser, async (route) => {
        if (isAddition(route.request())) {
          additions += 1;
          if (loseReply) {
            const response = await route.fetch({ url: `${baseUrl}${new URL(route.request().url()).pathname}` });
            assert.equal(response.status(), 201);
            loseReply = false;
            await route.abort("connectionreset");
            return true;
          }
        }
        return false;
      });
      await openDetails(page, fixture);
      await addButton(page, fixture).click();
      await panel(page).getByRole("alert").filter({ hasText: "Unable to connect to the server. Please try again." }).waitFor();
      assert.equal((await savedDraft(fixture)).version, 3);
      await addButton(page, fixture).click();
      await removeButton(page, fixture.target.course).waitFor();
      assert.equal(additions, 2);
      const saved = await savedDraft(fixture);
      assert.equal(saved.version, 3);
      assert.deepEqual(saved.courseIds, [String(fixture.target.course._id)]);
      await page.reload();
      await removeButton(page, fixture.target.course).waitFor();
      assert.deepEqual(errors, []);
    });
    await check("UI keeps a stale-version conflict retryable when the eligibility refresh also fails", async () => {
      const fixture = await scenario();
      let conflict = true;
      let failRefresh = false;
      const { page, errors } = await openPage(coordinator, async (route) => {
        if (conflict && isAddition(route.request())) {
          failRefresh = true;
          await route.fulfill({ status: 409, json: { message: "The draft has changed. Reload before continuing." } });
          return true;
        }
        if (failRefresh && new URL(route.request().url()).pathname.endsWith("/eligible-courses")) {
          await route.fulfill({ status: 503, json: { message: "Eligibility temporarily unavailable." } });
          return true;
        }
        return false;
      });
      await openDetails(page, fixture);
      await addButton(page, fixture).click();
      await panel(page).getByRole("alert").filter({ hasText: "The draft has changed." }).waitFor();
      await panel(page).getByRole("alert").filter({ hasText: "Eligibility temporarily unavailable." }).waitFor();
      assert.equal(await addButton(page, fixture).count(), 0);
      assert.equal((await savedDraft(fixture)).version, 2);
      conflict = false;
      failRefresh = false;
      await panel(page).getByRole("button", { name: "Retry eligible courses", exact: true }).click();
      await addButton(page, fixture).click();
      await removeButton(page, fixture.target.course).waitFor();
      assert.equal((await savedDraft(fixture)).version, 3);
      assert.deepEqual(errors, []);
    });
    await check("UI keeps a committed addition successful when refreshing the parent details fails", async () => {
      const fixture = await scenario();
      let added = false;
      const { page, errors } = await openPage(advisorUser, async (route) => {
        if (isAddition(route.request())) added = true;
        if (added && route.request().method() === "GET" &&
            new URL(route.request().url()).pathname === `/api/advising-students/${fixture.student.studentId}`) {
          await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ message: "Details temporarily unavailable." }) });
          return true;
        }
        return false;
      });
      await openDetails(page, fixture);
      await addButton(page, fixture).click();
      await panel(page).getByRole("status").filter({ hasText: /Course added.*Reload/ }).waitFor();
      await removeButton(page, fixture.target.course).waitFor();
      assert.equal(await addButton(page, fixture).count(), 0);
      assert.equal((await savedDraft(fixture)).version, 3);
      added = false;
      await page.reload();
      await removeButton(page, fixture.target.course).waitFor();
      assert.deepEqual(errors, []);
    });
    await check("UI holds the course controls until the post-save details refresh finishes", async () => {
      const fixture = await scenario();
      const second = await offeredCourse(fixture.student);
      const refresh = gate();
      let added = false;
      let refreshStarted;
      const refreshing = new Promise((resolve) => { refreshStarted = resolve; });
      let additions = 0;
      const { page, errors } = await openPage(advisorUser, async (route) => {
        if (isAddition(route.request())) { added = true; additions += 1; }
        if (added && route.request().method() === "GET" &&
            new URL(route.request().url()).pathname === `/api/advising-students/${fixture.student.studentId}`) {
          refreshStarted();
          await refresh.promise;
        }
        return false;
      });
      await openDetails(page, fixture);
      await addButton(page, fixture).click();
      await bounded(refreshing, "waiting for the post-save details refresh");
      assert.equal(await panel(page).getByLabel("Academic term").isDisabled(), true);
      const secondButton = courseRow(page, second.course).getByRole("button", { name: `Add ${second.course.code} to draft`, exact: true });
      assert.equal(await secondButton.isDisabled(), true);
      assert.equal(await removeButton(page, fixture.target.course).isDisabled(), true);
      await secondButton.evaluate((button) => { for (let index = 0; index < 20; index += 1) button.click(); });
      assert.equal(additions, 1);
      refresh.release();
      await panel(page).getByRole("status").filter({ hasText: "Course added to the draft schedule." }).waitFor();
      await assertEnabled(secondButton);
      await secondButton.click();
      await removeButton(page, second.course).waitFor();
      assert.equal((await savedDraft(fixture)).version, 4);
      assert.deepEqual(errors, []);
    });
    await check("UI ignores an old student's delayed successful addition after navigating to another student", async () => {
      for (const destinationFails of [false, true]) {
        const fixture = await scenario();
        const destination = await scenario();
        const reply = gate();
        let committed;
        const saved = new Promise((resolve) => { committed = resolve; });
        let handled;
        const delivered = new Promise((resolve) => { handled = resolve; });
        const { page, errors } = await openPage(advisorUser, async (route) => {
          if (isAddition(route.request())) {
            const response = await route.fetch({ url: `${baseUrl}${new URL(route.request().url()).pathname}` });
            assert.equal(response.status(), 201);
            committed();
            await reply.promise;
            await route.fulfill({ response });
            handled();
            return true;
          }
          if (destinationFails && new URL(route.request().url()).pathname ===
              `/api/advising-students/${destination.student.studentId}`) {
            await route.fulfill({ status: 503, json: { message: "Destination details unavailable." } });
            return true;
          }
          return false;
        });
        await openDetails(page, fixture);
        await addButton(page, fixture).click();
        await bounded(saved, "waiting for the old student's committed addition");
        await navigateStudent(page, destination);
        if (destinationFails) await page.getByText("Destination details unavailable.", { exact: true }).waitFor();
        else await addButton(page, destination).waitFor();
        reply.release();
        await bounded(delivered, "delivering the old student's addition response");
        await settleRendering(page);
        assert.equal(await page.getByText("Course added to the draft schedule.", { exact: true }).count(), 0);
        assert.equal((await savedDraft(fixture)).version, 3);
        assert.equal((await savedDraft(destination)).version, 2);
        if (destinationFails) assert.equal(await panel(page).count(), 0);
        else await assertEnabled(addButton(page, destination));
        assert.deepEqual(errors, []);
      }
    });
    await check("UI refreshes a stale draft version before retrying after another staff member's addition", async () => {
      const fixture = await scenario();
      const second = await offeredCourse(fixture.student);
      const { page, errors } = await openPage(advisorUser);
      await openDetails(page, fixture);
      await addButton(page, fixture).waitFor();
      const competing = await fetch(`${baseUrl}/api/advising-students/${fixture.student.studentId}/draft-schedule/courses`, {
        method: "POST", headers: { Authorization: `Bearer ${token(coordinator)}`, "Content-Type": "application/json" },
        body: JSON.stringify({ academicTerm: String(term._id), courseOffering: String(second.offering._id), version: 2 }),
      });
      assert.equal(competing.status, 201);
      await addButton(page, fixture).click();
      await panel(page).getByRole("alert").filter({ hasText: "The draft has changed." }).waitFor();
      await removeButton(page, second.course).waitFor();
      await addButton(page, fixture).click();
      await removeButton(page, fixture.target.course).waitFor();
      const saved = await savedDraft(fixture);
      assert.equal(saved.version, 4);
      assert.equal(saved.courseIds.length, 2);
      assert.deepEqual(errors, []);
    });
    await check("UI preserves a successful addition when a concurrent removal refresh fails", async () => {
      const fixture = await scenario({ pendingRemoval: true });
      let release;
      let saved;
      const gate = new Promise((resolve) => { release = resolve; releases.push(resolve); });
      const persisted = new Promise((resolve) => { saved = resolve; });
      let failEligibility = false;
      const { page, errors } = await openPage(coordinator, async (route) => {
        if (isAddition(route.request())) {
          const response = await route.fetch({ url: `${baseUrl}${new URL(route.request().url()).pathname}` });
          assert.equal(response.status(), 201);
          failEligibility = true;
          saved();
          await gate;
          await route.fulfill({ response });
          return true;
        }
        if (failEligibility && new URL(route.request().url()).pathname.endsWith("/eligible-courses")) {
          await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ message: "Eligibility refresh temporarily unavailable." }) });
          return true;
        }
        return false;
      });
      await openDetails(page, fixture);
      assert.equal(await panel(page).getByRole("button", {
        name: `Add ${fixture.mandatoryCourse.code} to draft`, exact: true,
      }).count(), 0);
      assert.equal(await panel(page).getByRole("button", {
        name: `Remove ${fixture.mandatoryCourse.code} from draft`, exact: true,
      }).count(), 0);
      await addButton(page, fixture).click();
      await persisted;
      const decision = page.getByRole("form", { name: `Removal decision for ${fixture.mandatoryCourse.code}` });
      await decision.getByLabel("Decision", { exact: true }).selectOption("APPROVED");
      await decision.getByLabel("Response note").fill("Makeup eligibility confirmed.");
      await decision.getByRole("button", { name: "Save decision", exact: true }).click();
      await panel(page).getByRole("alert").filter({ hasText: "Eligibility refresh temporarily unavailable." }).waitFor();
      release();
      await panel(page).getByRole("status").filter({ hasText: "Course added to the draft schedule." }).waitFor();
      failEligibility = false;
      await panel(page).getByRole("button", { name: "Retry eligible courses", exact: true }).click();
      await removeButton(page, fixture.target.course).waitFor();
      const draft = await savedDraft(fixture);
      assert.equal(draft.version, 4);
      assert.deepEqual(draft.courseIds, [String(fixture.target.course._id)]);
      assert.deepEqual(errors, []);
    });
    await check("UI starts selection after draft creation and prevents additions in another term or locked draft", async () => {
      const fixture = await scenario({ draft: false });
      const { page, errors } = await openPage(coordinator);
      await openDetails(page, fixture);
      await panel(page).getByText("Create a draft schedule for the selected term before adding courses.", { exact: true }).waitFor();
      assert.equal(await addButton(page, fixture).count(), 0);
      await page.getByRole("button", { name: "Create draft schedule", exact: true }).click();
      await addButton(page, fixture).waitFor();
      await panel(page).getByLabel("Academic term").selectOption(String(otherTerm._id));
      await panel(page).getByText("Create a draft schedule for the selected term before adding courses.", { exact: true }).waitFor();
      assert.equal(await panel(page).getByRole("button", { name: /Add .* to draft/ }).count(), 0);
      const locked = await scenario();
      locked.schedule.status = "READY_FOR_STUDENT_REVIEW";
      await locked.schedule.save();
      await openDetails(page, locked);
      await panel(page).getByText("Courses can only be added to an open advising draft.", { exact: true }).waitFor();
      assert.equal(await panel(page).getByRole("button", { name: /Add .* to draft/ }).count(), 0);
      assert.deepEqual(errors, []);
    });
    await check("UI preserves available-slot viewing and continuing a saved draft after a course addition", async () => {
      for (const actor of [advisorUser, coordinator]) {
        const fixture = await scenario();
        const { page, errors } = await openPage(actor);
        await openDetails(page, fixture);
        await targetRow(page, fixture).getByRole("button", {
          name: `View available slots for ${fixture.target.course.code}`, exact: true,
        }).click();
        const slots = panel(page).getByRole("table", {
          name: `Available lecture, tutorial and lab slots for ${fixture.target.course.code}`, exact: true,
        });
        await slots.getByText("30 remaining of 30", { exact: true }).waitFor();
        assert.equal(await slots.locator("tbody tr").count(), fixture.target.offering.groups.length);
        await addButton(page, fixture).click();
        await removeButton(page, fixture.target.course).waitFor();
        await slots.getByText("30 remaining of 30", { exact: true }).waitFor();
        assert.equal((await savedDraft(fixture)).version, 3);
        await page.getByRole("link", { name: "Schedule", exact: true }).click();
        await page.getByRole("link", { name: "Continue editing draft", exact: true }).waitFor();
        await page.getByText(fixture.target.course.name, { exact: true }).waitFor();
        await page.getByRole("link", { name: "Continue editing draft", exact: true }).click();
        await removeButton(page, fixture.target.course).waitFor();
        assert.equal((await savedDraft(fixture)).version, 3);
        assert.deepEqual(errors, []);
      }
    });
    await check("UI Coordinator removes a non-mandatory course and the removal persists after reload", async () => {
      const fixture = await scenario({ hours: 2 });
      const selected = fixture.selectedCourses[0].course;
      const { page, errors } = await openPage(coordinator);
      await openDetails(page, fixture);
      await removeButton(page, selected).click();
      await panel(page).getByRole("status")
        .filter({ hasText: "Course removed from the draft schedule." }).waitFor();
      await courseRow(page, selected).getByRole("button", {
        name: `Add ${selected.code} to draft`, exact: true,
      }).waitFor();
      assert.equal(await removeButton(page, selected).count(), 0);
      const saved = await savedDraft(fixture);
      assert.equal(saved.version, 3);
      assert.equal(saved.registeredCreditHours, 0);
      assert.deepEqual(saved.courseIds, []);
      await page.reload();
      await courseRow(page, selected).getByRole("button", {
        name: `Add ${selected.code} to draft`, exact: true,
      }).waitFor();
      assert.deepEqual(errors, []);
    });
    await check("UI does not show a remove action for a mandatory course even if the saved flag is false", async () => {
      const fixture = await scenario({ pendingRemoval: true });
      fixture.schedule.entries[0].isMandatory = false;
      await fixture.schedule.save();
      const { page, errors } = await openPage(coordinator);
      await openDetails(page, fixture);
      assert.equal(await removeButton(page, fixture.mandatoryCourse).count(), 0);
      assert.equal(await panel(page).getByRole("button", {
        name: `Add ${fixture.mandatoryCourse.code} to draft`, exact: true,
      }).count(), 0);
      assert.deepEqual(errors, []);
    });
    await check("UI keeps a failed removal retryable without changing the saved draft", async () => {
      const fixture = await scenario({ hours: 2 });
      const selected = fixture.selectedCourses[0].course;
      let fail = true;
      const { page, errors } = await openPage(coordinator, async (route) => {
        if (fail && isRemoval(route.request())) {
          await route.fulfill({ status: 503, contentType: "application/json",
            body: JSON.stringify({ message: "Removal temporarily unavailable." }) });
          return true;
        }
        return false;
      });
      await openDetails(page, fixture);
      await removeButton(page, selected).click();
      await panel(page).getByRole("alert").filter({ hasText: "Removal temporarily unavailable." }).waitFor();
      await assertEnabled(removeButton(page, selected));
      assert.equal((await savedDraft(fixture)).version, 2);
      fail = false;
      await removeButton(page, selected).click();
      await panel(page).getByRole("status")
        .filter({ hasText: "Course removed from the draft schedule." }).waitFor();
      assert.equal((await savedDraft(fixture)).courseIds.length, 0);
      assert.deepEqual(errors, []);
    });
    await check("UI supports course addition on a narrow screen and keeps disallowed roles outside the workflow", async () => {
      const fixture = await scenario();
      fixture.target.course.name = `${"LongCourse".repeat(400)} <img src=x onerror=window.courseInjected=true>`;
      await fixture.target.course.save();
      const { page, errors } = await openPage(coordinator, undefined, { width: 390, height: 844 });
      await openDetails(page, fixture);
      await targetRow(page, fixture).getByText(fixture.target.course.name, { exact: true }).waitFor();
      assert.equal(await page.evaluate(() => window.courseInjected), undefined);
      assert.equal(await targetRow(page, fixture).locator("img").count(), 0);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
      await addButton(page, fixture).focus();
      await addButton(page, fixture).press("Enter");
      await removeButton(page, fixture.target.course).waitFor();
      if (process.env.REQ71_SCREENSHOT_PATH) {
        const target = path.parse(process.env.REQ71_SCREENSHOT_PATH);
        await page.screenshot({ path: path.join(target.dir, `${target.name}-mobile${target.ext}`), fullPage: true });
      }
      assert.deepEqual(errors, []);
      for (const actor of [administrator, fixture.user]) {
        let submissions = 0;
        const denied = await openPage(actor, async (route) => {
          if (isAddition(route.request())) submissions += 1;
          return false;
        });
        await openDetails(denied.page, fixture);
        await denied.page.waitForURL((url) => !url.pathname.startsWith("/advising/students/"));
        assert.equal(await panel(denied.page).count(), 0);
        assert.equal(submissions, 0);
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
    shuttingDown = true;
    collect(await Promise.allSettled(contexts.map((context) => bounded(context.close(), "closing the test browser context"))));
    try { if (browser) await bounded(browser.close(), "closing the test browser"); } catch (error) { failures.push(error); }
    try { await bounded(Promise.allSettled([...routeTasks]).then(collect), "settling intercepted API requests"); } catch (error) { failures.push(error); }
    try { await bounded(vite.close(), "closing the test client server"); } catch (error) { failures.push(error); }
    failures.push(...routeFailures);
    if (failures.length === 1) throw failures[0];
    if (failures.length > 1) throw new AggregateError(failures, "Course-addition browser verification and cleanup failed.");
  }
}
