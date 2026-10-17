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
  const releases = [];
  let browser;
  try {
    await vite.listen();
    const webUrl = `http://127.0.0.1:${vite.httpServer.address().port}`;
    browser = await chromium.launch({ channel: process.env.REQ71_BROWSER_CHANNEL || "msedge", headless: true });
    const openPage = async (actor, intercept, viewport = { width: 1440, height: 1000 }) => {
      const context = await browser.newContext({ viewport });
      contexts.push(context);
      await context.addInitScript(({ sessionToken, sessionUser }) => {
        localStorage.setItem("gucToken", sessionToken);
        localStorage.setItem("gucUser", JSON.stringify(sessionUser));
      }, { sessionToken: token(actor), sessionUser: { role: actor.role, fullName: actor.fullName, email: actor.email } });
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
    const targetRow = (page, fixture) => panel(page).locator("tbody tr").filter({ hasText: fixture.target.course.code });
    const courseRow = (page, course) => panel(page).locator("tbody tr").filter({ hasText: course.code });
    const addButton = (page, fixture) => targetRow(page, fixture).getByRole("button", { name: `Add ${fixture.target.course.code} to draft`, exact: true });
    const removeButton = (page, course) => courseRow(page, course)
      .getByRole("button", { name: `Remove ${course.code} from draft`, exact: true });
    const openDetails = (page, fixture) => page.goto(`${webUrl}/advising/students/${fixture.student.studentId}`);
    const isAddition = (request) => request.method() === "POST" && new URL(request.url()).pathname.endsWith("/draft-schedule/courses");
    const isRemoval = (request) => request.method() === "DELETE" &&
      /\/draft-schedule\/courses\/[0-9a-f]{24}$/i.test(new URL(request.url()).pathname);
    const savedDraft = async (fixture) => {
      const response = await fetch(`${baseUrl}/api/advising-students/${fixture.student.studentId}/eligible-courses?academicTerm=${term._id}`,
        { headers: { Authorization: `Bearer ${token(coordinator)}` } });
      assert.equal(response.status, 200);
      return (await response.json()).selection.draft;
    };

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
      assert.equal(await addButton(page, fixture).isEnabled(), true);
      assert.equal((await savedDraft(fixture)).version, 2);
      fail = false;
      await addButton(page, fixture).click();
      await removeButton(page, fixture.target.course).waitFor();
      assert.equal(await panel(page).getByRole("alert").count(), 0);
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
      assert.equal(await removeButton(page, selected).isEnabled(), true);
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
      const { page, errors } = await openPage(coordinator, undefined, { width: 390, height: 844 });
      await openDetails(page, fixture);
      await addButton(page, fixture).click();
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
  } finally {
    for (const release of releases) release();
    await Promise.all(contexts.map((context) => context.unrouteAll({ behavior: "wait" })));
    await Promise.all(contexts.map((context) => context.close()));
    if (browser) await browser.close();
    await vite.close();
  }
}
