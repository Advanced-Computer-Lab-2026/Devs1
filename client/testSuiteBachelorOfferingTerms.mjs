import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";

export async function runBachelorOfferingTermsUi({ baseUrl, fixture, terms, projects, bearer, check }) {
  const root = fileURLToPath(new URL(".", import.meta.url));
  const output = path.resolve(root, "../.cache/bachelor-offering-terms");
  await mkdir(output, { recursive: true });
  const vite = await createServer({ root, configFile: path.join(root, "vite.config.js"),
    logLevel: "error", server: { host: "127.0.0.1", port: 0 } });
  let browser;
  try {
    await vite.listen();
    browser = await chromium.launch({ channel: process.env.BACHELOR_BROWSER_CHANNEL || "msedge", headless: true });
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: "reduce" });
    const viewer = fixture.viewers.admin;
    await context.addInitScript(({ token, user }) => {
      localStorage.setItem("gucToken", token);
      localStorage.setItem("gucUser", JSON.stringify(user));
    }, { token: bearer(viewer).slice(7), user: viewer });
    let intercept;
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
    const web = `http://127.0.0.1:${vite.httpServer.address().port}/admin/bachelor-offerings`;
    const dialog = page.getByRole("dialog");
    const picker = dialog.getByLabel("Bachelor project");
    const termPicker = dialog.getByLabel("Academic term");
    const createButton = dialog.getByRole("button", { name: "Create offering", exact: true });
    const ready = () => page.waitForFunction(() => {
      const select = document.querySelector("dialog[open] select");
      const project = document.querySelectorAll("dialog[open] select")[1];
      return select && project && !project.disabled;
    });
    await page.goto(web);
    await page.getByRole("button", { name: "New offering", exact: true }).click();
    await ready();
    await check("Form defaults to the page term and exposes other years and Spring, excluding Summer", async () => {
      assert.equal(await termPicker.inputValue(), String(terms.winter._id));
      assert.equal(await termPicker.locator("option").count(), 3);
      assert.equal(await termPicker.locator(`option[value='${terms.summer._id}']`).count(), 0);
      assert.equal(await picker.locator(`option[value='${projects[0].id}']`).count(), 0);
      await picker.selectOption(projects[1].id);
      await termPicker.selectOption(String(terms.spring._id));
      await ready();
      assert.equal(await picker.inputValue(), "");
      assert.equal(await picker.locator(`option[value='${projects[1].id}']`).count(), 0);
      assert.equal(await picker.locator(`option[value='${projects[0].id}']`).count(), 1);
      await dialog.getByRole("heading", { name: "New offering · Spring 2026/2027" }).waitFor();
    });
    await check("Missing project is focused and no invalid offering is submitted", async () => {
      let posts = 0;
      const listener = (request) => { if (request.method() === "POST") posts += 1; };
      page.on("request", listener);
      // The existing form uses aria-disabled while allowing a click to reveal required fields.
      await createButton.click({ force: true });
      assert.equal(await picker.getAttribute("aria-invalid"), "true");
      assert.equal(await picker.evaluate((element) => element === document.activeElement), true);
      assert.equal(posts, 0);
      page.off("request", listener);
    });
    await check("Rapid term changes ignore late responses and block submission while loading", async () => {
      let release;
      let arrived;
      let fulfilled;
      const gate = new Promise((resolve) => { release = resolve; });
      const started = new Promise((resolve) => { arrived = resolve; });
      const finished = new Promise((resolve) => { fulfilled = resolve; });
      intercept = async (route) => {
        if (!route.request().url().includes(`/bachelor-offerings?academicTerm=${terms.nextWinter._id}`)) return false;
        arrived();
        await gate;
        await route.fulfill({ json: { offerings: [] } });
        fulfilled();
        return true;
      };
      try {
        await termPicker.selectOption(String(terms.nextWinter._id));
        await started;
        assert.equal(await createButton.isDisabled(), true);
        assert.equal(await picker.isDisabled(), true);
        await termPicker.selectOption(String(terms.winter._id));
        await ready();
      } finally { release(); }
      await finished;
      assert.equal(await picker.locator(`option[value='${projects[0].id}']`).count(), 0);
      assert.equal(await picker.locator(`option[value='${projects[1].id}']`).count(), 1);
      intercept = null;
      await termPicker.selectOption(String(terms.spring._id));
      await ready();
    });
    await check("Failed term loading blocks creation, allows retry, and preserves meeting input", async () => {
      await dialog.getByPlaceholder("Office, room or online").fill("Chosen session room");
      intercept = async (route) => {
        if (route.request().method() === "GET" && route.request().url().includes(`/bachelor-offerings?academicTerm=${terms.nextWinter._id}`)) {
          await route.fulfill({ status: 503, json: { message: "Term projects unavailable. Try again." } });
          return true;
        }
        return false;
      };
      await termPicker.selectOption(String(terms.nextWinter._id));
      await dialog.getByRole("alert").filter({ hasText: "Term projects unavailable" }).waitFor();
      assert.equal(await createButton.isDisabled(), true);
      assert.equal(await picker.isDisabled(), true);
      intercept = null;
      await dialog.getByRole("button", { name: "Retry loading projects" }).click();
      await ready();
      assert.equal(await dialog.getByPlaceholder("Office, room or online").inputValue(), "Chosen session room");
      await termPicker.selectOption(String(terms.spring._id));
      await ready();
    });
    await check("Server save errors preserve selected term and project for recovery", async () => {
      await picker.selectOption(projects[0].id);
      intercept = async (route) => {
        if (route.request().method() === "POST" && route.request().url().endsWith("/bachelor-offerings")) {
          await route.fulfill({ status: 409, json: { message: "Offering changed. Try again." } });
          return true;
        }
        return false;
      };
      await createButton.click();
      await dialog.getByRole("alert").filter({ hasText: "Offering changed" }).waitFor();
      assert.equal(await termPicker.inputValue(), String(terms.spring._id));
      assert.equal(await picker.inputValue(), projects[0].id);
      intercept = null;
    });
    await check("Desktop creation sends the chosen Spring term, blocks duplicate saves and shows the result", async () => {
      let release;
      const gate = new Promise((resolve) => { release = resolve; });
      let sent = 0;
      intercept = async (route) => {
        if (route.request().method() !== "POST" || !route.request().url().endsWith("/bachelor-offerings")) return false;
        sent += 1;
        assert.equal(route.request().postDataJSON().academicTerm, String(terms.spring._id));
        await gate;
        return false;
      };
      await page.screenshot({ path: path.join(output, "desktop-spring-selection.png"), fullPage: true, animations: "disabled" });
      await createButton.click();
      try {
        await dialog.getByRole("button", { name: "Saving...", exact: true }).waitFor();
        assert.equal(await termPicker.isDisabled(), true);
        assert.equal(await picker.isDisabled(), true);
        assert.equal(await dialog.getByRole("button", { name: "Saving...", exact: true }).isDisabled(), true);
        assert.equal(sent, 1);
      } finally { release(); }
      await dialog.waitFor({ state: "hidden" });
      intercept = null;
      assert.equal(await page.getByLabel("Academic term").inputValue(), String(terms.spring._id));
      await page.getByRole("button", { name: projects[0].title, exact: true }).waitFor();
    });
    await check("Meetings remain editable and the existing offering term stays fixed", async () => {
      const row = page.getByRole("row").filter({ hasText: projects[0].title });
      await row.getByRole("button", { name: "Edit meetings", exact: true }).click();
      assert.equal(await termPicker.count(), 0);
      await dialog.getByRole("button", { name: "Save meetings", exact: true }).click();
      await dialog.waitFor({ state: "hidden" });
    });
    await check("Mobile selection and keyboard navigation support a different academic year", async () => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.getByRole("button", { name: "New offering", exact: true }).click();
      await ready();
      await dialog.getByRole("status").filter({ hasText: "No projects are available" }).waitFor();
      await termPicker.selectOption(String(terms.nextWinter._id));
      await ready();
      await termPicker.focus();
      await page.keyboard.press("Tab");
      assert.equal(await picker.evaluate((element) => element === document.activeElement), true);
      await picker.selectOption(projects[0].id);
      await dialog.getByPlaceholder("Office, room or online").fill("Chosen session room");
      await createButton.scrollIntoViewIfNeeded();
      assert.equal(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth), true);
      await dialog.evaluate((element) => { element.scrollTop = 0; });
      await page.screenshot({ path: path.join(output, "mobile-year-selection.png"), fullPage: true, animations: "disabled" });
      await createButton.click();
      await dialog.waitFor({ state: "hidden" });
      await page.getByRole("button", { name: projects[0].title, exact: true }).waitFor();
      await page.reload();
      await page.getByRole("button", { name: "Open filters", exact: true }).click();
      await page.getByLabel("Academic term").selectOption(String(terms.nextWinter._id));
      await page.getByRole("button", { name: projects[0].title, exact: true }).waitFor();
      assert.deepEqual(errors, []);
    });
    await check("No eligible academic terms disables new offerings and explains the empty state", async () => {
      intercept = async (route) => {
        if (new URL(route.request().url()).pathname !== "/api/academic-terms") return false;
        await route.fulfill({ json: { terms: [] } });
        return true;
      };
      await page.reload();
      await page.getByText("No Winter or Spring academic terms exist yet.").waitFor();
      assert.equal(await page.getByRole("button", { name: "New offering", exact: true }).isDisabled(), true);
      assert.deepEqual(errors, []);
    });
  } finally {
    if (browser) await browser.close();
    await vite.close();
  }
}
