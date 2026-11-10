// Requirement 69: actual React interactions against the requirement suite's API.
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createServer } from "vite";

export async function runRemovalDecisionUi({ baseUrl, coordinator, advisorUser, administrator, scenario, token, check }) {
  const moduleName = process.env.REQ69_PLAYWRIGHT_MODULE || "playwright";
  const imported = await import(path.isAbsolute(moduleName) ? pathToFileURL(moduleName).href : moduleName);
  const { chromium } = imported.default || imported;
  const root = fileURLToPath(new URL(".", import.meta.url));
  const vite = await createServer({
    root, configFile: path.join(root, "vite.config.js"), logLevel: "error",
    server: { host: "127.0.0.1", port: 0 },
  });
  let browser;
  let failure;
  const contexts = [];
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
        timeout = setTimeout(() => reject(new Error("Decision request did not start.")), 15000);
      })]);
    } finally { clearTimeout(timeout); }
  };
  try {
    await vite.listen();
    const webUrl = `http://127.0.0.1:${vite.httpServer.address().port}`;
    browser = await chromium.launch({ channel: process.env.REQ69_BROWSER_CHANNEL || "msedge", headless: true });
    const openPage = async (user, intercept, viewport = { width: 1440, height: 1000 }) => {
      const context = await browser.newContext({ viewport });
      contexts.push(context);
      // Font downloads are unrelated to the workflow and should not make
      // local browser verification depend on external network availability.
      await context.route(/https:\/\/fonts\.(googleapis|gstatic)\.com\//, (route) => route.abort());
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
      return { page, errors, context };
    };
    const openDetails = (page, fixture) => page.goto(`${webUrl}/advising/students/${fixture.student.studentId}`, { waitUntil: "domcontentloaded" });
    const form = (page) => page.getByRole("form", { name: "Removal decision for TEST 101" });
    const api = async (pathname, body) => {
      const response = await fetch(`${baseUrl}${pathname}`, {
        method: body ? "PATCH" : "GET", signal: AbortSignal.timeout(15000),
        headers: { Authorization: `Bearer ${token(coordinator)}`, "Content-Type": "application/json" },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      return { status: response.status, data: await response.json() };
    };
    const decisionPath = (fixture) => `/api/coordinator/mandatory-course-removal-requests/${fixture.removal._id}/decision`;
    const detailsPath = (fixture) => `/api/advising-students/${fixture.student.studentId}`;
    const selectDecision = async (controls, status = "APPROVED", note = "Makeup eligibility confirmed.") => {
      await controls.getByLabel("Decision", { exact: true }).selectOption(status);
      await controls.getByLabel("Response note").fill(note);
    };
    const openDialog = async (page, fixture) => {
      await page.goto(`${webUrl}/coordinator/mandatory-course-removal-requests`, { waitUntil: "domcontentloaded" });
      const searched = page.waitForResponse((response) => {
        const url = new URL(response.url());
        return url.pathname === "/api/coordinator/mandatory-course-removal-requests" && url.searchParams.get("search") === fixture.student.studentId;
      });
      await page.getByRole("searchbox", { name: "Search" }).fill(fixture.student.studentId);
      assert.equal((await searched).status(), 200);
      await page.getByRole("button", { name: `View details of the TEST 101 removal request for ${fixture.student.studentId}`, exact: true }).click();
      const dialog = page.getByRole("dialog");
      await dialog.getByText("The course is currently mandatory for this student.", { exact: true }).waitFor();
      return dialog;
    };

    await check("UI Coordinator must select a decision and enter a response before approving", async () => {
      const fixture = await scenario();
      const pending = gate();
      const { page, errors } = await openPage(coordinator, async (route) => {
        if (route.request().method() === "PATCH" && route.request().url().endsWith("/decision")) {
          assert.deepEqual(route.request().postDataJSON(), { status: "APPROVED", responseNote: "Makeup eligibility confirmed." });
          await pending.promise;
        }
        return false;
      });
      await openDetails(page, fixture);
      const controls = form(page);
      await controls.waitFor();
      assert.equal(await controls.getByRole("button", { name: "Save decision" }).isDisabled(), false);
      await controls.getByRole("button", { name: "Save decision" }).click();
      assert.equal(await controls.getByLabel("Decision", { exact: true }).getAttribute("aria-invalid"), "true");
      assert.equal(await controls.getByLabel("Response note").getAttribute("aria-invalid"), "true");
      await controls.getByLabel("Decision", { exact: true }).selectOption("APPROVED");
      assert.equal(await controls.getByRole("button", { name: "Save decision" }).isDisabled(), false);
      await controls.getByRole("button", { name: "Save decision" }).click();
      assert.equal(await controls.getByLabel("Response note").getAttribute("aria-invalid"), "true");
      await controls.getByLabel("Response note").fill("Makeup eligibility confirmed.");
      assert.equal(await page.getByText(/(?:requirement|req)\s*69/i).count(), 0);
      if (process.env.REQ69_SCREENSHOT_PATH) await page.screenshot({ path: process.env.REQ69_SCREENSHOT_PATH, fullPage: true });
      await controls.getByRole("button", { name: "Save decision" }).click();
      const saving = controls.getByRole("button", { name: "Saving decision..." });
      await saving.waitFor();
      assert.equal(await saving.isDisabled(), true);
      pending.release();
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

    await check("UI profile refreshes a remotely decided request on conflict", async () => {
      const fixture = await scenario();
      const { page, errors } = await openPage(coordinator);
      await openDetails(page, fixture);
      await selectDecision(form(page), "REJECTED", "My later decision must not overwrite the winner.");
      assert.equal((await api(decisionPath(fixture), { status: "APPROVED", responseNote: "Another Coordinator approved this request." })).status, 200);
      await form(page).getByRole("button", { name: "Save decision", exact: true }).click();
      await page.getByRole("alert").filter({ hasText: "already been decided" }).waitFor();
      await form(page).waitFor({ state: "detached" });
      await page.getByText("No longer mandatory (removal approved)", { exact: true }).waitFor();
      assert.deepEqual(errors, []);
    });

    await check("UI request-details dialog sends one decision for simultaneous submits and blocks closing during save", async () => {
      const fixture = await scenario();
      const pending = gate();
      let submissions = 0;
      const { page, errors } = await openPage(coordinator, async (route) => {
        if (new URL(route.request().url()).pathname === decisionPath(fixture)) {
          submissions += 1;
          await pending.promise;
        }
        return false;
      });
      const dialog = await openDialog(page, fixture);
      const controls = form(dialog);
      await selectDecision(controls);
      await controls.evaluate((element) => {
        for (let index = 0; index < 8; index += 1) element.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      });
      await controls.getByRole("button", { name: "Saving decision...", exact: true }).waitFor();
      assert.equal(await dialog.getByRole("button", { name: "Close", exact: true }).isDisabled(), true);
      await page.keyboard.press("Escape");
      assert.equal(await dialog.count(), 1);
      pending.release();
      await dialog.getByText("Approved", { exact: true }).waitFor();
      assert.equal(submissions, 1);
      assert.deepEqual(errors, []);
    });

    await check("UI request change owns separate decision fields and a separate save lifecycle", async () => {
      const first = await scenario();
      const second = await scenario();
      const pending = gate();
      const { page, errors } = await openPage(coordinator, async (route) => {
        if (new URL(route.request().url()).pathname === decisionPath(first)) await pending.promise;
        return false;
      });
      const dialog = await openDialog(page, first);
      await selectDecision(form(dialog), "REJECTED", "This note only belongs to the first request.");
      await form(dialog).getByRole("button", { name: "Save decision", exact: true }).click();
      await form(dialog).getByRole("button", { name: "Saving decision...", exact: true }).waitFor();
      await page.getByRole("searchbox", { name: "Search" }).evaluate((element) => {
        const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
        setValue.call(element, "");
        element.dispatchEvent(new Event("input", { bubbles: true }));
      });
      const secondButton = page.getByRole("button", { name: `View details of the TEST 101 removal request for ${second.student.studentId}`, exact: true });
      await secondButton.waitFor({ state: "attached" });
      // The list remains mounted beneath the dialog, so a changed selection
      // must own an independent form even if initiated programmatically.
      await secondButton.evaluate((element) => element.click());
      await dialog.getByRole("link", { name: second.user.fullName, exact: true }).waitFor();
      assert.equal(await form(dialog).getByRole("button", { name: "Saving decision...", exact: true }).count(), 0);
      assert.equal(await form(dialog).getByLabel("Decision", { exact: true }).inputValue(), "");
      assert.equal(await form(dialog).getByLabel("Response note").inputValue(), "");
      const finished = page.waitForResponse((response) => new URL(response.url()).pathname === decisionPath(first));
      pending.release();
      assert.equal((await finished).status(), 200);
      await selectDecision(form(dialog), "APPROVED", "Second request's independent response.");
      assert.equal(await form(dialog).getByRole("button", { name: "Save decision", exact: true }).isEnabled(), true);
      assert.equal(await dialog.getByRole("status").count(), 0);
      assert.deepEqual(errors, []);
    });

    await check("UI saved maximum-length response remains literal and fits the narrow request dialog", async () => {
      const fixture = await scenario();
      const marker = '<img src=x onerror="window.__req69Injected=true">';
      const note = marker + "X".repeat(2000 - marker.length);
      const { page, errors } = await openPage(coordinator, undefined, { width: 390, height: 844 });
      const dialog = await openDialog(page, fixture);
      await selectDecision(form(dialog), "REJECTED", note);
      await form(dialog).getByRole("button", { name: "Save decision", exact: true }).click();
      const saved = dialog.locator(".removal-details-text").filter({ hasText: marker });
      await saved.waitFor();
      assert.equal(await saved.textContent(), note);
      assert.equal(await page.evaluate(() => window.__req69Injected), undefined);
      assert.equal(await dialog.locator("img").count(), 0);
      const dimensions = await dialog.evaluate((element) => ({ client: element.clientWidth, scroll: element.scrollWidth }));
      assert.ok(dimensions.scroll <= dimensions.client + 1, `Response note overflows the dialog: ${JSON.stringify(dimensions)}`);
      assert.deepEqual(errors, []);
    });

    await check("UI profile requires non-whitespace note and sends one trimmed note for simultaneous submissions", async () => {
      const fixture = await scenario();
      const pending = gate();
      let submissions = 0;
      const { page, errors } = await openPage(coordinator, async (route) => {
        if (new URL(route.request().url()).pathname === decisionPath(fixture)) {
          submissions += 1;
          assert.deepEqual(route.request().postDataJSON(), { status: "REJECTED", responseNote: "No" });
          await pending.promise;
        }
        return false;
      });
      await openDetails(page, fixture);
      const controls = form(page);
      const save = controls.getByRole("button", { name: "Save decision", exact: true });
      await selectDecision(controls, "REJECTED", " \n\t ");
      assert.equal(await save.isDisabled(), true);
      assert.equal(await controls.getByLabel("Response note").getAttribute("maxlength"), "2000");
      await controls.getByLabel("Response note").fill("  No  ");
      await controls.evaluate((element) => {
        for (let index = 0; index < 8; index += 1) element.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      });
      await controls.getByRole("button", { name: "Saving decision...", exact: true }).waitFor();
      pending.release();
      await controls.waitFor({ state: "detached" });
      assert.equal(submissions, 1);
      const persisted = await api(`/api/coordinator/mandatory-course-removal-requests/${fixture.removal._id}`);
      assert.equal(persisted.data.request.decision.responseNote, "No");
      assert.deepEqual(errors, []);
    });

    await check("UI profile preserves a committed decision when refreshing details fails", async () => {
      const fixture = await scenario();
      let failRefresh = false;
      const { page, errors } = await openPage(coordinator, async (route) => {
        if (route.request().method() === "PATCH") failRefresh = true;
        if (failRefresh && new URL(route.request().url()).pathname === detailsPath(fixture)) {
          await route.fulfill({ status: 500, json: { message: "Details temporarily unavailable." } });
          return true;
        }
        return false;
      });
      await openDetails(page, fixture);
      await selectDecision(form(page));
      await form(page).getByRole("button", { name: "Save decision", exact: true }).click();
      await page.getByRole("status").filter({ hasText: /Mandatory-course removal approved\..*Reload the student's details/ }).waitFor();
      assert.equal((await api(`/api/coordinator/mandatory-course-removal-requests/${fixture.removal._id}`)).data.request.status, "APPROVED");
      failRefresh = false;
      await page.reload();
      await page.getByText("No longer mandatory (removal approved)", { exact: true }).waitFor();
      assert.equal(await form(page).count(), 0);
      assert.deepEqual(errors, []);
    });

    await check("UI profile conflict explains a failed refresh and safely reconciles on retry", async () => {
      const fixture = await scenario();
      let failRefresh = false;
      const { page, errors } = await openPage(coordinator, async (route) => {
        if (failRefresh && new URL(route.request().url()).pathname === detailsPath(fixture)) {
          await route.fulfill({ status: 500, json: { message: "Details temporarily unavailable." } });
          return true;
        }
        return false;
      });
      await openDetails(page, fixture);
      await selectDecision(form(page), "REJECTED", "My later attempt.");
      assert.equal((await api(decisionPath(fixture), { status: "APPROVED", responseNote: "The first decision wins." })).status, 200);
      failRefresh = true;
      await form(page).getByRole("button", { name: "Save decision", exact: true }).click();
      await page.getByRole("alert").filter({ hasText: "Reload the student's details to see the latest state." }).waitFor();
      assert.equal(await form(page).getByLabel("Response note").inputValue(), "My later attempt.");
      failRefresh = false;
      await form(page).getByRole("button", { name: "Save decision", exact: true }).click();
      await form(page).waitFor({ state: "detached" });
      await page.getByText("No longer mandatory (removal approved)", { exact: true }).waitFor();
      assert.deepEqual(errors, []);
    });

    await check("UI profile recovers a committed decision whose success response was lost", async () => {
      const fixture = await scenario();
      let loseReply = true;
      const { page, errors } = await openPage(coordinator, async (route) => {
        if (loseReply && new URL(route.request().url()).pathname === decisionPath(fixture)) {
          loseReply = false;
          const response = await route.fetch({ url: `${baseUrl}${decisionPath(fixture)}` });
          assert.equal(response.status(), 200);
          await route.abort("failed");
          return true;
        }
        return false;
      });
      await openDetails(page, fixture);
      await selectDecision(form(page));
      await form(page).getByRole("button", { name: "Save decision", exact: true }).click();
      await page.getByRole("alert").filter({ hasText: "Unable to connect to the server. Please try again." }).waitFor();
      await form(page).getByRole("button", { name: "Save decision", exact: true }).click();
      await page.getByRole("alert").filter({ hasText: "already been decided" }).waitFor();
      await form(page).waitFor({ state: "detached" });
      assert.deepEqual(errors, []);
    });

    await check("UI profile keeps the note and state after unauthorized or forbidden server responses", async () => {
      for (const status of [401, 403]) {
        const fixture = await scenario();
        let submissions = 0;
        const { page, errors } = await openPage(coordinator, async (route) => {
          if (new URL(route.request().url()).pathname === decisionPath(fixture)) {
            submissions += 1;
            await route.fulfill({ status, json: { message: `Decision denied (${status}).` } });
            return true;
          }
          return false;
        });
        await openDetails(page, fixture);
        await selectDecision(form(page), "REJECTED", `Preserve my response ${status}.`);
        await form(page).getByRole("button", { name: "Save decision", exact: true }).click();
        await page.getByRole("alert").filter({ hasText: `Decision denied (${status}).` }).waitFor();
        assert.equal(await form(page).getByLabel("Response note").inputValue(), `Preserve my response ${status}.`);
        assert.equal(await form(page).getByRole("button", { name: "Save decision", exact: true }).isEnabled(), true);
        assert.equal((await api(`/api/coordinator/mandatory-course-removal-requests/${fixture.removal._id}`)).data.request.status, "PENDING");
        assert.equal(submissions, 1);
        assert.deepEqual(errors, []);
      }
    });

    await check("UI request-details approval refreshes the list while preserving the search filter", async () => {
      const fixture = await scenario();
      const { page, errors } = await openPage(coordinator);
      const dialog = await openDialog(page, fixture);
      await selectDecision(form(dialog));
      await form(dialog).getByRole("button", { name: "Save decision", exact: true }).click();
      await dialog.getByText("Approved", { exact: true }).waitFor();
      await dialog.getByText("The course is not currently mandatory for this student.", { exact: true }).waitFor();
      await dialog.getByText("Makeup eligibility confirmed.", { exact: true }).waitFor();
      assert.equal(await form(dialog).count(), 0);
      await dialog.getByRole("button", { name: "Close", exact: true }).click();
      assert.equal(await page.getByRole("searchbox", { name: "Search" }).inputValue(), fixture.student.studentId);
      await page.locator(".removal-request-table tbody tr").filter({ hasText: fixture.student.studentId }).getByText("Approved", { exact: true }).waitFor();
      await page.reload();
      await page.getByRole("searchbox", { name: "Search" }).fill(fixture.student.studentId);
      await page.getByRole("button", { name: `View details of the TEST 101 removal request for ${fixture.student.studentId}`, exact: true }).click();
      await page.getByRole("dialog").getByText("Approved", { exact: true }).waitFor();
      assert.equal(await form(page.getByRole("dialog")).count(), 0);
      assert.deepEqual(errors, []);
    });

    await check("UI request-details server error preserves the response and permits rejection retry", async () => {
      const fixture = await scenario();
      let fail = true;
      const { page, errors } = await openPage(coordinator, async (route) => {
        if (fail && new URL(route.request().url()).pathname === decisionPath(fixture)) {
          await route.fulfill({ status: 500, json: { message: "Temporary decision failure." } });
          return true;
        }
        return false;
      });
      const dialog = await openDialog(page, fixture);
      await selectDecision(form(dialog), "REJECTED", "The course must remain mandatory.");
      await form(dialog).getByRole("button", { name: "Save decision", exact: true }).click();
      await dialog.getByRole("alert").filter({ hasText: "Temporary decision failure." }).waitFor();
      assert.equal(await form(dialog).getByLabel("Response note").inputValue(), "The course must remain mandatory.");
      fail = false;
      await form(dialog).getByRole("button", { name: "Save decision", exact: true }).click();
      await dialog.getByText("Rejected", { exact: true }).waitFor();
      await dialog.getByText("The course is currently mandatory for this student.", { exact: true }).waitFor();
      await dialog.getByText("The course must remain mandatory.", { exact: true }).waitFor();
      assert.deepEqual(errors, []);
    });

    await check("UI request-details conflict shows the winning saved decision", async () => {
      const fixture = await scenario();
      const { page, errors } = await openPage(coordinator);
      const dialog = await openDialog(page, fixture);
      await selectDecision(form(dialog), "REJECTED", "This later response must not be saved.");
      assert.equal((await api(decisionPath(fixture), { status: "APPROVED", responseNote: "The winner approved this request." })).status, 200);
      await form(dialog).getByRole("button", { name: "Save decision", exact: true }).click();
      await dialog.getByRole("alert").filter({ hasText: "already been decided" }).waitFor();
      await dialog.getByText("Approved", { exact: true }).waitFor();
      await dialog.getByText("The winner approved this request.", { exact: true }).waitFor();
      assert.equal(await form(dialog).count(), 0);
      assert.deepEqual(errors, []);
    });

    await check("UI request-details keeps a saved success when its refreshed details fail", async () => {
      const fixture = await scenario();
      let failRefresh = false;
      const path = `/api/coordinator/mandatory-course-removal-requests/${fixture.removal._id}`;
      const { page, errors } = await openPage(coordinator, async (route) => {
        if (route.request().method() === "PATCH") failRefresh = true;
        if (failRefresh && new URL(route.request().url()).pathname === path) {
          await route.fulfill({ status: 500, json: { message: "Details temporarily unavailable." } });
          return true;
        }
        return false;
      });
      const dialog = await openDialog(page, fixture);
      await selectDecision(form(dialog));
      await form(dialog).getByRole("button", { name: "Save decision", exact: true }).click();
      await dialog.getByRole("status").filter({ hasText: "Mandatory-course removal approved." }).waitFor();
      await dialog.getByRole("alert").filter({ hasText: "Details temporarily unavailable." }).waitFor();
      assert.equal(await form(dialog).count(), 0);
      failRefresh = false;
      await dialog.getByRole("button", { name: "Close", exact: true }).click();
      await page.getByRole("button", { name: `View details of the TEST 101 removal request for ${fixture.student.studentId}`, exact: true }).click();
      await page.getByRole("dialog").getByText("Approved", { exact: true }).waitFor();
      assert.deepEqual(errors, []);
    });

    await check("UI profile decision cannot replace another student's details after navigation", async () => {
      const first = await scenario();
      const second = await scenario();
      const pending = gate();
      const started = gate();
      const { page, errors } = await openPage(coordinator, async (route) => {
        if (new URL(route.request().url()).pathname === decisionPath(first)) {
          started.release();
          await pending.promise;
        }
        return false;
      });
      await openDetails(page, first);
      await selectDecision(form(page));
      await form(page).getByRole("button", { name: "Save decision", exact: true }).click();
      await waitForSignal(started.promise);
      await page.evaluate((studentId) => {
        window.history.pushState({}, "", `/advising/students/${studentId}`);
        window.dispatchEvent(new PopStateEvent("popstate"));
      }, second.student.studentId);
      await page.getByRole("region", { name: "Student profile" }).getByText(second.student.studentId, { exact: true }).waitFor();
      const refreshed = page.waitForResponse((response) => new URL(response.url()).pathname === detailsPath(first));
      pending.release();
      assert.equal((await refreshed).status(), 200);
      assert.equal(await page.getByRole("region", { name: "Student profile" }).getByText(second.student.studentId, { exact: true }).count(), 1);
      assert.equal(await page.getByRole("status").filter({ hasText: "Mandatory-course removal approved." }).count(), 0);
      assert.equal(await form(page).getByLabel("Response note").inputValue(), "");
      assert.deepEqual(errors, []);
    });

    await check("UI only Coordinators can open the removal decision directory", async () => {
      for (const actor of [advisorUser, administrator].filter(Boolean)) {
        let directoryRequests = 0;
        const { page, errors } = await openPage(actor, async (route) => {
          if (new URL(route.request().url()).pathname.startsWith("/api/coordinator/mandatory-course-removal-requests")) directoryRequests += 1;
          return false;
        });
        await page.goto(`${webUrl}/coordinator/mandatory-course-removal-requests`);
        await page.waitForURL("**/home");
        assert.equal(await page.getByRole("dialog").count(), 0);
        assert.equal(await form(page).count(), 0);
        assert.equal(directoryRequests, 0);
        assert.deepEqual(errors, []);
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
    collect(await Promise.allSettled(contexts.map((context) => context.unrouteAll({ behavior: "wait" }))));
    collect(await Promise.allSettled(contexts.map((context) => context.close())));
    try { if (browser) await browser.close(); } catch (error) { failures.push(error); }
    try { await vite.close(); } catch (error) { failures.push(error); }
    if (failures.length === 1) throw failures[0];
    if (failures.length > 1) throw new AggregateError(failures, "Removal-decision browser verification and cleanup failed.");
  }
}
