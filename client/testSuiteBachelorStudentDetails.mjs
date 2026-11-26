// Routed React UI against the real isolated API provided by the server suite.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";

export async function runBachelorDetailsUi({ baseUrl, fixture, normal, blocked, earlyAdvising, published, springPublished, spring, seasonal, completed, bearer, check }) {
  const root = fileURLToPath(new URL(".", import.meta.url));
  const output = path.resolve(root, "../.cache/bachelor-student-details");
  await mkdir(output, { recursive: true });
  const vite = await createServer({ root, configFile: path.join(root, "vite.config.js"),
    logLevel: "error", server: { host: "127.0.0.1", port: 0 } });
  let browser;
  const contexts = [];
  try {
    await vite.listen();
    const web = `http://127.0.0.1:${vite.httpServer.address().port}`;
    browser = await chromium.launch({ channel: process.env.BACHELOR_BROWSER_CHANNEL || "msedge", headless: true });
    const open = async (viewer, intercept, viewport = { width: 1440, height: 1000 }) => {
      const context = await browser.newContext({ viewport });
      contexts.push(context);
      await context.addInitScript(({ token, user }) => {
        localStorage.setItem("gucToken", token);
        localStorage.setItem("gucUser", JSON.stringify(user));
      }, { token: bearer(viewer).slice(7), user: viewer });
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
    const openDetails = async (page, candidate) => {
      await page.goto(`${web}/coordinator/students`);
      await page.getByRole("button", { name: "Search students", exact: true }).click();
      await page.getByRole("searchbox", { name: "Search students", exact: true }).fill(candidate.student.studentId);
      await page.getByRole("button", { name: `View details for ${candidate.user.fullName}`, exact: true }).click();
      return page.getByRole("dialog");
    };
    const settleDialog = async (dialog) => dialog.evaluate(async (element) => {
      const animations = element.parentElement.getAnimations({ subtree: true });
      await Promise.all(animations.filter((animation) =>
        Number.isFinite(animation.effect.getComputedTiming().iterations))
        .map((animation) => animation.finished.catch(() => {})));
    });
    await check("UI shows Done for semester 9 normal students without project assignment controls", async () => {
      const { page, errors } = await open(fixture.viewers.coordinator);
      const dialog = await openDetails(page, completed);
      const panel = dialog.getByRole("region", { name: "Bachelor project", exact: true });
      await panel.getByText("Done", { exact: true }).waitFor();
      await panel.getByText("Completed in semester 8.", { exact: true }).waitFor();
      assert.equal(await panel.getByRole("radio").count(), 0);
      assert.equal(await panel.getByRole("button").count(), 0);
      await settleDialog(dialog);
      await page.screenshot({ path: path.join(output, "normal-bachelor-done.png"), fullPage: true, animations: "disabled" });
      assert.deepEqual(errors, []);
    });
    await check("UI coordinator sees eligibility, selects a project and meetings, assigns, reloads and removes it", async () => {
      const { page, errors } = await open(fixture.viewers.coordinator);
      let dialog = await openDetails(page, normal);
      await dialog.getByText("Eligible", { exact: true }).waitFor();
      const button = dialog.getByRole("button", { name: "Assign bachelor project", exact: true });
      assert.equal(await button.isDisabled(), true);
      await dialog.getByLabel("Published project").selectOption(String(published._id));
      await dialog.getByText("Supervisor: Dr Project Supervisor", { exact: true }).waitFor();
      assert.match(await dialog.locator("[aria-label='Weekly project meetings']").innerText(), /Monday.*C2.101/);
      await settleDialog(dialog);
      await page.screenshot({ path: path.join(output, "coordinator-before-assignment.png"), fullPage: true, animations: "disabled" });
      await button.click();
      await dialog.getByText("Project assigned", { exact: true }).waitFor();
      await page.reload();
      dialog = await openDetails(page, normal);
      await dialog.getByText("Project assigned", { exact: true }).waitFor();
      await dialog.getByRole("button", { name: "Remove bachelor project", exact: true }).click();
      await dialog.getByRole("button", { name: "Assign bachelor project", exact: true }).waitFor();
      assert.deepEqual(errors, []);
    });
    await check("UI coordinator chooses Spring, reserves its project, reloads the selection and removes it", async () => {
      const { page, errors } = await open(fixture.viewers.coordinator);
      let dialog = await openDetails(page, seasonal);
      const panel = dialog.getByRole("region", { name: "Bachelor project", exact: true });
      assert.equal(await panel.getByRole("radio", { name: /Winter/ }).isChecked(), true);
      assert.equal(await panel.getByRole("button", { name: "Assign bachelor project", exact: true }).isDisabled(), true);
      await panel.getByRole("radio", { name: /Spring/ }).check();
      const select = panel.getByLabel("Published project");
      assert.equal(await select.locator(`option[value='${published._id}']`).count(), 0);
      await select.selectOption(String(springPublished._id));
      const sent = page.waitForRequest((request) => request.method() === "POST" && request.url().endsWith("/bachelor-project"));
      await panel.getByRole("button", { name: "Assign bachelor project", exact: true }).click();
      assert.equal((await sent).postDataJSON().academicTerm, String(spring._id));
      await panel.getByText("Project assigned", { exact: true }).waitFor();
      await page.reload();
      dialog = await openDetails(page, seasonal);
      assert.equal(await dialog.getByRole("radio", { name: /Spring/ }).isChecked(), true);
      await dialog.getByText("Project assigned", { exact: true }).waitFor();
      await settleDialog(dialog);
      await page.screenshot({ path: path.join(output, "normal-spring-assigned.png"), fullPage: true, animations: "disabled" });
      await dialog.getByRole("radio", { name: /Winter/ }).check();
      assert.equal(await dialog.getByRole("button", { name: "Assign bachelor project", exact: true }).isDisabled(), true);
      await dialog.getByText(/already assigned for Spring/).waitFor();
      await dialog.getByRole("radio", { name: /Spring/ }).check();
      await dialog.getByRole("button", { name: "Remove bachelor project", exact: true }).click();
      await dialog.getByRole("button", { name: "Assign bachelor project", exact: true }).waitFor();
      assert.deepEqual(errors, []);
    });
    await check("UI shows server errors, preserves selection and prevents duplicate submissions while saving", async () => {
      let mode = "error";
      let requests = 0;
      let release;
      const gate = new Promise((resolve) => { release = resolve; });
      const { page, errors } = await open(fixture.viewers.coordinator, async (route) => {
        if (route.request().method() !== "POST" || !route.request().url().endsWith("/bachelor-project")) return false;
        requests += 1;
        if (mode === "error") {
          await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ message: "Project assignment unavailable. Try again." }) });
          return true;
        }
        await gate;
        return false;
      });
      const dialog = await openDetails(page, normal);
      const select = dialog.getByLabel("Published project");
      await select.selectOption(String(published._id));
      await dialog.getByRole("button", { name: "Assign bachelor project", exact: true }).click();
      await dialog.getByRole("alert").filter({ hasText: "Project assignment unavailable" }).waitFor();
      assert.equal(await select.inputValue(), String(published._id));
      mode = "pending";
      await dialog.getByRole("button", { name: "Assign bachelor project", exact: true }).click();
      try {
        await dialog.getByRole("button", { name: "Assigning...", exact: true }).waitFor();
        assert.equal(await select.isDisabled(), true);
        assert.equal(await dialog.getByRole("button", { name: "Assigning...", exact: true }).isDisabled(), true);
        assert.equal(requests, 2);
      } finally { release(); }
      await dialog.getByText("Project assigned", { exact: true }).waitFor();
      await dialog.getByRole("button", { name: "Remove bachelor project", exact: true }).click();
      await dialog.getByRole("button", { name: "Assign bachelor project", exact: true }).waitFor();
      assert.deepEqual(errors, []);
    });
    await check("UI administrator can read eligibility but has no assignment controls", async () => {
      const { page, errors } = await open(fixture.viewers.admin);
      const dialog = await openDetails(page, normal);
      await dialog.getByText("Eligible", { exact: true }).waitFor();
      assert.equal(await dialog.getByLabel("Published project").count(), 0);
      assert.equal(await dialog.getByRole("button", { name: /bachelor project/ }).count(), 0);
      assert.deepEqual(errors, []);
    });
    await check("UI ineligible normal student shows a concise reason with no project-selection section", async () => {
      const { page, errors } = await open(fixture.viewers.coordinator);
      const dialog = await openDetails(page, blocked);
      await dialog.getByText("Not eligible", { exact: true }).waitFor();
      const panel = dialog.locator(".normal-bachelor-project");
      assert.equal(await panel.getByRole("button", { name: "Assign bachelor project", exact: true }).count(), 0);
      assert.equal(await panel.getByRole("radio").count(), 0);
      assert.equal(await panel.getByLabel("Published project").count(), 0);
      assert.equal(await panel.locator(".bachelor-reasons li").count(), 1);
      assert.match(await panel.locator(".bachelor-reasons").innerText(), /available after semester 6/);
      assert.doesNotMatch(await panel.innerText(), /Selected term:|assigned course schedule must be empty|Courses in other terms/);
      await settleDialog(dialog);
      await page.screenshot({ path: path.join(output, "normal-ineligible-concise.png"), fullPage: true, animations: "disabled" });
      await page.setViewportSize({ width: 390, height: 844 });
      assert.equal(await panel.getByRole("combobox").count(), 0);
      assert.deepEqual(errors, []);
    });
    await check("UI early advising student shows only the availability reason without the removed paragraph", async () => {
      const { page, errors } = await open(fixture.viewers.advisor);
      await page.goto(`${web}/advising/students/${earlyAdvising.student.studentId}`);
      const panel = page.getByRole("region", { name: /^Bachelor project ·/ });
      await panel.getByText("Not eligible", { exact: true }).waitFor();
      assert.equal(await panel.locator(".bachelor-reasons li").count(), 1);
      assert.match(await panel.locator(".bachelor-reasons").innerText(), /available after semester 6/);
      assert.doesNotMatch(await panel.innerText(), /Requires every semester|One or two failed semester/);
      assert.equal(await panel.getByRole("radio").count(), 0);
      await page.screenshot({ path: path.join(output, "advising-ineligible-concise.png"), fullPage: true, animations: "disabled" });
      assert.deepEqual(errors, []);
    });
    await check("UI mobile normal details retain readable controls, labels, keyboard access and an exit", async () => {
      const { page, errors } = await open(fixture.viewers.coordinator);
      const dialog = await openDetails(page, normal);
      await page.setViewportSize({ width: 390, height: 844 });
      const close = dialog.getByRole("button", { name: "Close", exact: true });
      await close.focus();
      const closeBounds = await close.boundingBox();
      assert.ok(closeBounds.x >= 0 && closeBounds.x + closeBounds.width <= 390);
      await page.keyboard.press("Shift+Tab");
      assert.equal(await dialog.evaluate((element) => element.contains(document.activeElement)), true);
      await page.keyboard.press("Tab");
      assert.equal(await close.evaluate((element) => element === document.activeElement), true);
      const select = dialog.getByLabel("Published project");
      await select.scrollIntoViewIfNeeded();
      await select.focus();
      assert.equal(await select.evaluate((element) => element === document.activeElement), true);
      const bounds = await select.boundingBox();
      assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= 390);
      await page.screenshot({ path: path.join(output, "normal-mobile.png"), fullPage: true, animations: "disabled" });
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "hidden" });
      assert.deepEqual(errors, []);
    });
    await check("UI advising main details expose Winter/Spring planning and adding a specific current-term project", async () => {
      const { page, errors } = await open(fixture.viewers.advisor);
      await page.goto(`${web}/advising/students/${fixture.students.s1.studentId}`);
      await page.locator(".advising-scheduling-preferences").waitFor();
      const panel = page.getByRole("region", { name: /^Bachelor project ·/ });
      await panel.getByText("Eligible", { exact: true }).waitFor();
      assert.doesNotMatch(await panel.innerText(), /Requires every semester|One or two failed semester/);
      await panel.getByRole("radio", { name: /Spring/ }).check();
      await panel.getByRole("button", { name: "Plan bachelor project for Spring", exact: true }).click();
      await panel.getByRole("button", { name: "Unplan bachelor project", exact: true }).waitFor();
      await panel.getByRole("button", { name: "Unplan bachelor project", exact: true }).click();
      await panel.getByRole("radio", { name: /Winter/ }).check();
      await panel.getByRole("button", { name: "Add bachelor project to this term", exact: true }).click();
      await panel.getByRole("button", { name: "Remove bachelor project", exact: true }).waitFor();
      const project = page.locator(".bachelor-choices");
      await project.getByRole("button", { name: "Add BP-001 to draft", exact: true }).click();
      await project.getByRole("button", { name: "Remove BP-001 from draft", exact: true }).waitFor();
      await page.screenshot({ path: path.join(output, "advising-project-assigned.png"), fullPage: true, animations: "disabled" });
      await page.reload();
      await page.locator(".bachelor-choices").getByRole("button", { name: "Remove BP-001 from draft", exact: true }).waitFor();
      await page.setViewportSize({ width: 390, height: 844 });
      await panel.scrollIntoViewIfNeeded();
      const bounds = await panel.boundingBox();
      assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= 390);
      await page.screenshot({ path: path.join(output, "advising-mobile.png"), fullPage: true, animations: "disabled" });
      assert.deepEqual(errors, []);
    });
    await check("UI student profile displays eligibility as read-only information", async () => {
      for (const viewer of [normal.viewer, fixture.viewers.student1]) {
        const { page, errors } = await open(viewer);
        await page.goto(`${web}/my/profile`);
        await page.getByRole("heading", { name: "Bachelor project eligibility", exact: true }).waitFor();
        await page.getByText("Eligible", { exact: true }).waitFor();
        assert.equal(await page.getByRole("button", { name: /Assign bachelor project|Add bachelor project/ }).count(), 0);
        assert.deepEqual(errors, []);
      }
    });
    console.log(`UI screenshots: ${output}`);
  } finally {
    for (const context of contexts) await context.close();
    if (browser) await browser.close();
    await vite.close();
  }
}
