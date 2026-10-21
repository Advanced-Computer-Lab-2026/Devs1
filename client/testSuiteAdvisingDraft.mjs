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
  const gates = [];
  const newGate = () => {
    let release;
    const promise = new Promise((resolve) => { release = resolve; });
    gates.push(release);
    return { promise, release };
  };
  const waitForSignal = async (promise) => {
    let timeout;
    try {
      await Promise.race([promise, new Promise((_, reject) => {
        timeout = setTimeout(() => reject(new Error("Timed out waiting for the intercepted API request.")), 15000);
      })]);
    } finally { clearTimeout(timeout); }
  };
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
        errors,
        context
      };
    };
    const detailsPath = student => `/advising/students/${student.studentId}`;
    await check("UI Advisor creates without preferences, sees saving feedback and persisted draft after reload", async () => {
      const fixture = await studentFixture();
      const gate = newGate();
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
          await gate.promise;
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
      // Exercise rapid activations before React has rendered a disabled button.
      await button.evaluate((element) => { element.click(); element.click(); element.click(); });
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
      gate.release();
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
    await check("UI renders mixed preference JSON safely and keeps narrow-screen creation keyboard accessible", async () => {
      const fixture = await studentFixture();
      let nested = { answer: false };
      for (let depth = 0; depth < 40; depth += 1) nested = { nested };
      const unsafeText = '<img src=x onerror="window.__req62Injected=true">';
      const values = [false, 0, true,
        { start: "09:00", end: "10:00", day: ["MONDAY"] },
        { courseCode: "CS101", componentType: ["LECTURE"], groupNumber: 0 },
        { days: ["TUESDAY", { allowed: false, rank: 0 }], empty: [] },
        nested, unsafeText, "x".repeat(2000)];
      await savePreferences(fixture.student, {
        note: "N".repeat(2000),
        preferences: values.map((value, index) => ({ type: "PREFERRED_TIME_RANGE", value, priority: index + 1 })),
      });
      const { page, errors } = await openPage(coordinator);
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(`${webUrl}${detailsPath(fixture.student)}`);
      await page.locator(".preference-list li").last().waitFor();
      const text = await page.locator(".preference-value").allTextContents();
      assert.deepEqual(text.slice(0, 3), ["false", "0", "true"]);
      assert.match(text[3], /Monday 09:00.*10:00/);
      assert.match(text[4], /CS101.*Lecture.*group 0/);
      assert.match(text[5], /Tuesday.*allowed: false.*rank: 0.*empty: \[\]/);
      assert.match(text[6], /answer.*false/);
      assert.equal(text[7], unsafeText);
      assert.equal(text[8], "x".repeat(2000));
      assert.equal(await page.locator(".preference-list img").count(), 0);
      assert.equal(await page.evaluate(() => window.__req62Injected), undefined);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
      await page.getByRole("button", { name: "Create draft schedule", exact: true }).focus();
      await page.keyboard.press("Enter");
      await page.getByRole("link", { name: "Open schedule", exact: true }).waitFor();
      assert.deepEqual(await page.locator(".preference-value").allTextContents(), text);
      assert.equal(await page.locator(".preference-note").textContent(), `“${"N".repeat(2000)}”`);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
      assert.deepEqual(errors, []);
    });
    const navigateWithinApp = async (page, student) => {
      await page.evaluate((pathname) => {
        history.pushState({}, "", pathname);
        dispatchEvent(new PopStateEvent("popstate"));
      }, detailsPath(student));
    };
    await check("UI discards a pending previous-student read and clears profile after navigation errors", async () => {
      const first = await studentFixture();
      const second = await studentFixture();
      const gate = newGate();
      const started = newGate();
      const firstPath = `/api/advising-students/${first.student.studentId}`;
      const { page, errors } = await openPage(advisorUser, async (route) => {
        const pathname = new URL(route.request().url()).pathname;
        if (pathname === firstPath && route.request().method() === "GET") {
          started.release();
          await gate.promise;
        }
        if (pathname === "/api/advising-students/99-99999") {
          await route.fulfill({ status: 404, json: { message: "No advising student was found." } });
          return true;
        }
        return false;
      });
      await page.goto(`${webUrl}${detailsPath(first.student)}`);
      await waitForSignal(started.promise);
      await page.getByText("Loading advising details...", { exact: true }).waitFor();
      await navigateWithinApp(page, second.student);
      await page.getByRole("region", { name: "Student profile" }).getByText(second.student.studentId, { exact: true }).waitFor();
      const oldResponse = page.waitForResponse((response) => new URL(response.url()).pathname === firstPath);
      gate.release();
      await oldResponse;
      await page.waitForTimeout(100);
      assert.equal(await page.getByRole("region", { name: "Student profile" }).getByText(second.student.studentId, { exact: true }).count(), 1);
      await navigateWithinApp(page, { studentId: "99-99999" });
      await page.getByRole("alert").filter({ hasText: "No advising student was found." }).waitFor();
      assert.equal(await page.getByRole("region", { name: "Student profile" }).count(), 0);
      assert.equal(await page.getByRole("button", { name: "Create draft schedule", exact: true }).count(), 0);
      await navigateWithinApp(page, second.student);
      await page.getByRole("button", { name: "Create draft schedule", exact: true }).waitFor();
      assert.equal(await page.getByRole("alert").filter({ hasText: "No advising student was found." }).count(), 0);
      assert.deepEqual(errors, []);
    });
    await check("UI hides the previous student's create button while the next profile is loading", async () => {
      const first = await studentFixture();
      const second = await studentFixture();
      const gate = newGate();
      const started = newGate();
      const { page, errors } = await openPage(advisorUser, async (route) => {
        if (new URL(route.request().url()).pathname === `/api/advising-students/${second.student.studentId}`) {
          started.release();
          await gate.promise;
        }
        return false;
      });
      await page.goto(`${webUrl}${detailsPath(first.student)}`);
      await page.getByRole("button", { name: "Create draft schedule", exact: true }).waitFor();
      await navigateWithinApp(page, second.student);
      await waitForSignal(started.promise);
      await page.getByText("Loading advising details...", { exact: true }).waitFor();
      assert.equal(await page.getByRole("region", { name: "Student profile" }).count(), 0);
      assert.equal(await page.getByRole("button", { name: "Create draft schedule", exact: true }).count(), 0);
      gate.release();
      await page.getByRole("region", { name: "Student profile" }).getByText(second.student.studentId, { exact: true }).waitFor();
      assert.deepEqual(errors, []);
    });
    await check("UI finishes a previous-student save without replacing the current profile or creation feedback", async () => {
      const first = await studentFixture();
      const second = await studentFixture();
      const gate = newGate();
      const started = newGate();
      const firstPath = `/api/advising-students/${first.student.studentId}/draft-schedule`;
      const { page, errors } = await openPage(advisorUser, async (route) => {
        if (route.request().method() === "POST" && new URL(route.request().url()).pathname === firstPath) {
          started.release();
          await gate.promise;
        }
        return false;
      });
      await page.goto(`${webUrl}${detailsPath(first.student)}`);
      await page.getByRole("button", { name: "Create draft schedule", exact: true }).click();
      await waitForSignal(started.promise);
      await navigateWithinApp(page, second.student);
      await page.getByRole("region", { name: "Student profile" }).getByText(second.student.studentId, { exact: true }).waitFor();
      assert.equal(await page.getByRole("button", { name: "Create draft schedule", exact: true }).isEnabled(), true);
      const saved = page.waitForResponse((response) => new URL(response.url()).pathname === firstPath);
      gate.release();
      assert.equal((await saved).status(), 201);
      await page.waitForTimeout(100);
      assert.equal(await page.getByRole("region", { name: "Student profile" }).getByText(second.student.studentId, { exact: true }).count(), 1);
      assert.equal(await page.getByRole("button", { name: "Create draft schedule", exact: true }).isEnabled(), true);
      assert.equal(await page.getByRole("status").filter({ hasText: "Draft schedule created successfully." }).count(), 0);
      await page.goto(`${webUrl}${detailsPath(first.student)}`);
      await page.getByRole("link", { name: "Open schedule", exact: true }).waitFor();
      assert.deepEqual(errors, []);
    });
    await check("UI refreshes a duplicate conflict instead of repeatedly offering to create the saved draft", async () => {
      const fixture = await studentFixture();
      const { page, errors } = await openPage(advisorUser);
      await page.goto(`${webUrl}${detailsPath(fixture.student)}`);
      const button = page.getByRole("button", { name: "Create draft schedule", exact: true });
      await button.waitFor();
      assert.equal((await create(fixture.student)).status, 201);
      await button.click();
      await page.getByRole("alert").filter({ hasText: /already exists/i }).waitFor();
      await page.getByRole("link", { name: "Open schedule", exact: true }).waitFor();
      assert.equal(await button.count(), 0);
      assert.deepEqual(errors, []);
    });
    await check("UI recovers a committed draft after its success response is lost", async () => {
      const fixture = await studentFixture();
      let submissions = 0;
      const { page, errors } = await openPage(advisorUser, async (route) => {
        if (route.request().method() !== "POST" || !route.request().url().endsWith("/draft-schedule")) return false;
        submissions += 1;
        if (submissions !== 1) return false;
        const response = await route.fetch({ url: `${baseUrl}${new URL(route.request().url()).pathname}` });
        assert.equal(response.status(), 201);
        await route.abort("connectionreset");
        return true;
      });
      await page.goto(`${webUrl}${detailsPath(fixture.student)}`);
      const button = page.getByRole("button", { name: "Create draft schedule", exact: true });
      await button.click();
      await page.getByRole("alert").filter({ hasText: "Unable to connect to the server. Please try again." }).waitFor();
      assert.equal(await button.isEnabled(), true);
      await button.click();
      await page.getByRole("link", { name: "Open schedule", exact: true }).waitFor();
      assert.equal(await button.count(), 0);
      assert.equal(submissions, 2);
      await page.reload();
      await page.getByRole("link", { name: "Open schedule", exact: true }).waitFor();
      assert.deepEqual(errors, []);
    });
    await check("UI preserves preferences through expired-session, forbidden and unavailable responses and supports retry", async () => {
      const fixture = await studentFixture();
      await savePreferences(fixture.student, { preferences: [], note: "Preserve this note while retrying." });
      let failure = null;
      const { page, errors } = await openPage(coordinator, async (route) => {
        if (!failure || route.request().method() !== "POST" || !route.request().url().endsWith("/draft-schedule")) return false;
        await route.fulfill({ status: failure.status, json: { message: failure.message } });
        return true;
      });
      await page.goto(`${webUrl}${detailsPath(fixture.student)}`);
      const button = page.getByRole("button", { name: "Create draft schedule", exact: true });
      for (const error of [
        { status: 401, message: "Authentication is required." },
        { status: 403, message: "You do not have permission to create a draft schedule." },
        { status: 503, message: "No active academic term is currently set." },
      ]) {
        failure = error;
        await button.click();
        await page.getByRole("alert").filter({ hasText: error.message }).waitFor();
        assert.equal(await button.isEnabled(), true);
        assert.match(await page.locator(".preference-note").textContent(), /Preserve this note while retrying/);
      }
      failure = null;
      await button.click();
      await page.getByRole("link", { name: "Open schedule", exact: true }).waitFor();
      assert.deepEqual(errors, []);
    });
    await check("UI preserves a conflict error when refreshing fails, then retries with the current details", async () => {
      const fixture = await studentFixture();
      let conflict = true;
      let denyRefresh = false;
      const { page, errors } = await openPage(advisorUser, async (route) => {
        const pathname = new URL(route.request().url()).pathname;
        if (conflict && route.request().method() === "POST" && pathname.endsWith("/draft-schedule")) {
          denyRefresh = true;
          await route.fulfill({ status: 409, json: { message: "The academic term has changed. Refresh the student details." } });
          return true;
        }
        if (denyRefresh && pathname === `/api/advising-students/${fixture.student.studentId}`) {
          await route.fulfill({ status: 503, json: { message: "Details are temporarily unavailable." } });
          return true;
        }
        return false;
      });
      await page.goto(`${webUrl}${detailsPath(fixture.student)}`);
      const button = page.getByRole("button", { name: "Create draft schedule", exact: true });
      await button.click();
      await page.getByRole("alert").filter({ hasText: /academic term has changed.*Reload the student's details/ }).waitFor();
      assert.equal(await button.isEnabled(), true);
      conflict = false;
      denyRefresh = false;
      await page.reload();
      await button.click();
      await page.getByRole("link", { name: "Open schedule", exact: true }).waitFor();
      assert.deepEqual(errors, []);
    });
    for (const otherOperation of ["decision", "removal request"]) {
      await check(`UI serializes draft creation with a ${otherOperation}, including same-frame activation`, async () => {
        // Isolate the other workflow's API; draft creation and profile refresh
        // still use the real API, with persisted state supplied by the suite.
        for (const firstOperation of ["draft", "other"]) {
          const fixture = await studentFixture();
          const gate = newGate();
          const started = newGate();
          const isDecision = otherOperation === "decision";
          let pending = isDecision;
          let submissions = 0;
          let otherSubmissions = 0;
          const studentPath = `/api/advising-students/${fixture.student.studentId}`;
          const course = {
            courseId: "000000000000000000000064", code: "RACE101", name: "Concurrent removal fixture",
            reasons: ["FAILED"], creditHours: 3, offeredThisTerm: true, inCurrentRegistration: false,
            lastAttempt: { term: { academicYear: "2025-2026", season: "WINTER" }, grade: "F" },
          };
          const request = {
            requestId: "000000000000000000000069", type: "MANDATORY_REMOVAL",
            course: { code: course.code, name: course.name }, detail: "A decision is pending.", submittedAt: null,
          };
          const overlay = (details) => {
            if (pending) details.student.pendingRequests.push(request);
            if (!isDecision) details.mandatoryCourses.candidates.push({ ...course, removalPending: pending });
            return details;
          };
          const { page, errors } = await openPage(isDecision ? coordinator : advisorUser, async (route) => {
            const pathname = new URL(route.request().url()).pathname;
            if (route.request().method() === "GET" && pathname === studentPath) {
              const response = await route.fetch({ url: `${baseUrl}${pathname}` });
              await route.fulfill({ status: response.status(), json: overlay(await response.json()) });
              return true;
            }
            if ((isDecision && route.request().method() === "PATCH" && pathname.endsWith("/decision")) ||
                (!isDecision && route.request().method() === "POST" && pathname.endsWith("/mandatory-course-removal-requests"))) {
              otherSubmissions += 1;
              if (firstOperation === "other") { started.release(); await gate.promise; }
              pending = !isDecision;
              await route.fulfill({ status: isDecision ? 200 : 201, json: {
                message: isDecision ? "The course remains mandatory." : "Removal request submitted successfully.",
              } });
              return true;
            }
            if (route.request().method() === "POST" && pathname.endsWith("/draft-schedule")) {
              submissions += 1;
              if (firstOperation === "draft") { started.release(); await gate.promise; }
              const response = await route.fetch({ url: `${baseUrl}${pathname}` });
              const details = await response.json();
              await route.fulfill({ status: response.status(), json: details.student ? overlay(details) : details });
              return true;
            }
            return false;
          });
          await page.goto(`${webUrl}${detailsPath(fixture.student)}`);
          if (!isDecision) await page.getByRole("button", { name: "Request removal of RACE101", exact: true }).click();
          const formName = isDecision ? "Removal decision for RACE101" : "Removal request for RACE101";
          const controls = page.getByRole("form", { name: formName });
          const fieldLabel = isDecision ? "Decision" : "Reason";
          const noteLabel = isDecision ? "Response note" : "Explanation for the Coordinator";
          const saveLabel = isDecision ? "Save decision" : "Send request";
          const busyLabel = isDecision ? "Saving decision..." : "Sending request...";
          await controls.getByLabel(fieldLabel, { exact: true }).selectOption(isDecision ? "REJECTED" : "MAKEUP_ELIGIBILITY");
          await controls.getByLabel(noteLabel).fill("The mandatory classification needs review.");
          const createButton = page.getByRole("button", { name: "Create draft schedule", exact: true });
          await page.evaluate(({ first, name }) => {
            const create = document.querySelector('[aria-labelledby="draft-heading"] button');
            const form = document.querySelector(`[aria-label="${name}"]`);
            if (first === "draft") { create.click(); form.requestSubmit(); }
            else { form.requestSubmit(); create.click(); }
          }, { first: firstOperation, name: formName });
          await waitForSignal(started.promise);
          if (firstOperation === "draft") {
            await page.getByRole("button", { name: "Creating draft...", exact: true }).waitFor();
            assert.equal(await controls.getByRole("button", { name: saveLabel, exact: true }).isDisabled(), true);
            assert.equal(await controls.getByLabel(fieldLabel, { exact: true }).isDisabled(), true);
            assert.equal(await controls.getByLabel(noteLabel).isDisabled(), true);
            assert.equal(otherSubmissions, 0);
            gate.release();
            await page.getByRole("link", { name: "Open schedule", exact: true }).waitFor();
            assert.equal(await controls.getByRole("button", { name: saveLabel, exact: true }).isEnabled(), true);
            assert.equal(await controls.getByLabel(noteLabel).inputValue(), "The mandatory classification needs review.");
            await controls.getByRole("button", { name: saveLabel, exact: true }).click();
            await controls.waitFor({ state: "detached" });
            await page.getByRole("link", { name: "Open schedule", exact: true }).waitFor();
          } else {
            await controls.getByRole("button", { name: busyLabel, exact: true }).waitFor();
            assert.equal(await createButton.isDisabled(), true);
            assert.equal(submissions, 0);
            gate.release();
            await controls.waitFor({ state: "detached" });
            // The refresh also owns the lock, so wait for its completion.
            await page.waitForFunction(() => document.querySelector('[aria-labelledby="draft-heading"] button')?.disabled === false);
            await createButton.click();
            await page.getByRole("link", { name: "Open schedule", exact: true }).waitFor();
          }
          assert.equal(submissions, 1);
          assert.equal(otherSubmissions, 1);
          assert.equal(await createButton.count(), 0);
          assert.deepEqual(errors, []);
        }
      });
    }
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
    // A failed assertion must release every intercepted read and write before
    // teardown waits for forwarding handlers to finish.
    for (const release of gates) release();
    // Requirement 70 adds independent reads; finish their API forwarding before
    // closing contexts so teardown cannot dispose an in-flight response.
    await Promise.all(contexts.map(context => context.unrouteAll({ behavior: "wait" })));
    await Promise.all(contexts.map(context => context.close()));
    if (browser) await browser.close();
    await vite.close();
  }
}
