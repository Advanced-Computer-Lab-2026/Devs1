// Browser and API verification using a disposable MongoDB replica set.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";

const require = createRequire(import.meta.url);
const { startDb, stopDb, seed, buildApp, bearer } = require("../server/scripts/tests/helpers/bachelorStudentDetailsFixtures.js");
const AcademicTerm = require("../server/src/models/AcademicTerm.js");
let browser, api, vite;
let closing = false;
let passed = 0;
const check = async (description, action) => {
  await action();
  passed += 1;
  console.log(`PASS ${description}`);
};
const displayDate = (iso) => iso.split("-").reverse().join("/");
const fillDates = async (dialog, values) => {
  for (const [name, value] of Object.entries(values)) {
    const [date, time] = value.split("T");
    const field = dialog.locator(`[name="${time ? `${name}-date` : name}"]`);
    await field.fill(displayDate(date));
    if (!time) continue;
    const [hour, minute] = time.split(":").map(Number);
    const controls = field.locator("xpath=../../..").locator(".editable-time-input");
    for (const [unit, number] of [["hour", hour % 12 || 12], ["minute", minute]]) {
      const wheel = controls.getByRole("spinbutton", { name: new RegExp(` ${unit}$`) });
      await wheel.press("Enter");
      const editor = controls.getByRole("textbox", { name: new RegExp(`^Type .* ${unit}$`) });
      await editor.fill(String(number));
      await editor.press("Enter");
    }
    const period = controls.getByRole("button", { name: /switch to/ });
    if (await period.textContent() !== (hour >= 12 ? "PM" : "AM")) await period.click();
  }
};

try {
  await startDb();
  const { term, viewers, courses } = await seed();
  courses.cA.offeringSeasons = ["WINTER"];
  await courses.cA.save();
  api = buildApp().listen(0, "127.0.0.1");
  await new Promise((resolve) => api.once("listening", resolve));
  vite = await createServer({ root: fileURLToPath(new URL(".", import.meta.url)), logLevel: "error",
    server: { host: "127.0.0.1", port: 0 } });
  await vite.listen();
  browser = await chromium.launch({ headless: true });
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 850 } })).newPage();
  page.setDefaultTimeout(12000);
  await page.addInitScript(({ user, token }) => {
    localStorage.setItem("gucUser", JSON.stringify(user));
    localStorage.setItem("gucToken", token);
  }, { user: viewers.admin, token: bearer(viewers.admin).slice(7) });
  await page.route("http://localhost:5000/api/**", async (route) => {
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*",
      "access-control-allow-methods": "GET, POST, PUT, OPTIONS" };
    if (route.request().method() === "OPTIONS") return route.fulfill({ headers, status: 204 });
    const { pathname, search } = new URL(route.request().url());
    try {
      const response = await route.fetch({ url: `http://127.0.0.1:${api.address().port}${pathname}${search}` });
      return await route.fulfill({ response, headers: { ...response.headers(), ...headers } });
    } catch (error) {
      if (!closing) throw error;
    }
  });
  await page.goto(`http://127.0.0.1:${vite.httpServer.address().port}/admin/terms`);
  await page.getByRole("heading", { name: "Academic Terms" }).waitFor();

  await check("create form exposes all 11 required term fields", async () => {
    await page.getByRole("button", { name: "Add Term" }).click();
    const dialog = page.getByRole("dialog", { name: "Create academic term" });
    await dialog.waitFor();
    assert.equal(await dialog.locator("form input").count(), 10);
    await dialog.getByLabel("Academic Year").fill("2034-2035");
    assert.equal(await dialog.getByLabel("Academic Year").evaluate((input) => input.validity.patternMismatch), true);
    await dialog.getByLabel("Academic Year").fill("2034/2035");
    await dialog.getByLabel("Season").selectOption("WINTER");
    const values = {
      termStartDate: "2034-09-01", termEndDate: "2035-02-28",
      teachingStartDate: "2034-09-15", teachingEndDate: "2035-02-15",
      registrationStartDate: "2034-08-01T09:00", registrationEndDate: "2034-09-01T09:00",
      advisingStartDate: "2034-08-15T09:00", advisingDeadline: "2034-09-30T17:00",
      wholeScheduleSwapDeadline: "2034-10-01T17:00",
    };
    await fillDates(dialog, values);
  });

  let createdId;
  await check("Administrator creates a term through the UI and MongoDB persists it", async () => {
    const response = page.waitForResponse((candidate) => candidate.url().endsWith("/api/academic-terms") &&
      candidate.request().method() === "POST");
    await page.getByRole("button", { name: "Create Academic Term" }).click();
    const result = await response;
    assert.equal(result.status(), 201, await result.text());
    createdId = (await result.json()).term._id;
    await page.getByRole("dialog", { name: "Create academic term" }).waitFor({ state: "hidden" });
    await page.getByRole("row").filter({ hasText: "2034/2035" }).getByText("WINTER").waitFor();
    await page.getByRole("row").filter({ hasText: "2034/2035" }).getByText("01/09/2034", { exact: false }).waitFor();
    assert.equal((await AcademicTerm.findById(createdId).lean()).season, "WINTER");
  });

  await check("edit form exposes the same 11 fields and saves identity and dates", async () => {
    await page.getByRole("row").filter({ hasText: "2034/2035" })
      .getByRole("button", { name: "Edit WINTER 2034/2035" }).click();
    const dialog = page.getByRole("dialog", { name: /^Edit / });
    await dialog.waitFor();
    assert.equal(await dialog.locator("form input").count(), 10);
    assert.equal(await dialog.getByLabel("Academic Year").inputValue(), "2034/2035");
    assert.equal(await dialog.getByLabel("Season").inputValue(), "WINTER");
    assert.equal(await dialog.locator('[name="termStartDate"]').inputValue(), "01/09/2034");
    await dialog.evaluate(async (element) => {
      await Promise.all(element.getAnimations().map((animation) => animation.finished));
    });
    await page.screenshot({ path: path.join(os.tmpdir(), "devs1-academic-term-edit-desktop.png") });
    await dialog.getByLabel("Academic Year").fill("2035/2036");
    await dialog.getByLabel("Season").selectOption("SPRING");
    const values = {
      termStartDate: "2036-02-01", termEndDate: "2036-06-30",
      teachingStartDate: "2036-02-15", teachingEndDate: "2036-06-15",
      registrationStartDate: "2036-01-01T09:00", registrationEndDate: "2036-02-01T09:00",
      advisingStartDate: "2036-01-15T09:00", advisingDeadline: "2036-03-01T17:00",
      wholeScheduleSwapDeadline: "2036-03-02T17:00",
    };
    await fillDates(dialog, values);
    const response = page.waitForResponse((candidate) => candidate.url().endsWith(`/api/academic-terms/${createdId}`) &&
      candidate.request().method() === "PUT");
    await dialog.getByRole("button", { name: "Save Updates" }).click();
    const result = await response;
    assert.equal(result.status(), 200, await result.text());
    await dialog.waitFor({ state: "hidden" });
    await page.getByRole("row").filter({ hasText: "2035/2036" }).getByText("SPRING").waitFor();
    const persisted = await AcademicTerm.findById(createdId).lean();
    assert.equal(persisted.academicYear, "2035/2036");
    assert.equal(persisted.season, "SPRING");
    assert.equal(persisted.termStartDate.toISOString().slice(0, 10), "2036-02-01");
    assert.equal(persisted.advisingDeadline.toISOString(), new Date("2036-03-01T17:00").toISOString());
    assert.equal(persisted.registrationStartDate.toISOString(), new Date("2036-01-01T09:00").toISOString());
  });

  await check("duplicate identity is rejected without losing the edited values", async () => {
    await page.getByRole("row").filter({ hasText: "2035/2036" })
      .getByRole("button", { name: "Edit SPRING 2035/2036" }).click();
    const dialog = page.getByRole("dialog", { name: /^Edit / });
    await dialog.getByLabel("Academic Year").fill("2026/2027");
    await dialog.getByLabel("Season").selectOption("WINTER");
    const response = page.waitForResponse((candidate) => candidate.url().endsWith(`/api/academic-terms/${createdId}`) &&
      candidate.request().method() === "PUT");
    await dialog.getByRole("button", { name: "Save Updates" }).click();
    assert.equal((await response).status(), 409);
    await page.getByRole("alertdialog").getByText(/Another academic term/).waitFor();
    await page.getByRole("button", { name: "Understood" }).click();
    assert.equal(await dialog.getByLabel("Academic Year").inputValue(), "2026/2027");
    assert.equal(await dialog.getByLabel("Season").inputValue(), "WINTER");
    assert.equal((await AcademicTerm.findById(createdId).lean()).academicYear, "2035/2036");
    await dialog.getByRole("button", { name: "Cancel" }).click();
  });

  await check("linked offerings block an incompatible season change in the UI", async () => {
    const original = term;
    await page.getByRole("row").filter({ hasText: original.academicYear })
      .filter({ hasText: original.season }).getByRole("button", { name: `Edit ${original.season} ${original.academicYear}` }).click();
    const dialog = page.getByRole("dialog", { name: /^Edit / });
    await dialog.getByLabel("Season").selectOption("SPRING");
    const response = page.waitForResponse((candidate) => candidate.url().endsWith(`/api/academic-terms/${original._id}`) &&
      candidate.request().method() === "PUT");
    await dialog.getByRole("button", { name: "Save Updates" }).click();
    assert.equal((await response).status(), 409);
    await page.getByRole("alertdialog").getByText(/has an offering in this term/).waitFor();
    assert.equal((await AcademicTerm.findById(original._id).lean()).season, "WINTER");
    await page.getByRole("button", { name: "Understood" }).click();
    await dialog.getByRole("button", { name: "Cancel" }).click();
  });

  await check("edit controls remain accessible at phone width", async () => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.getByRole("row").filter({ hasText: "2035/2036" })
      .getByRole("button", { name: "Edit SPRING 2035/2036" }).click();
    const dialog = page.getByRole("dialog", { name: /^Edit / });
    await dialog.getByLabel("Academic Year").waitFor();
    await dialog.getByLabel("Season").waitFor();
    await dialog.getByRole("button", { name: "Save Updates" }).waitFor();
    const geometry = await dialog.boundingBox();
    assert.ok(geometry && geometry.x >= 0 && geometry.x + geometry.width <= 375, JSON.stringify(geometry));
    await dialog.evaluate(async (element) => {
      await Promise.all(element.getAnimations().map((animation) => animation.finished));
    });
    await page.screenshot({ path: path.join(os.tmpdir(), "devs1-academic-term-edit-mobile.png") });
    await dialog.getByRole("button", { name: "Cancel" }).click();
  });

  console.log(`Academic terms UI: ${passed} checks passed (isolated MongoDB).`);
} finally {
  closing = true;
  if (browser) await browser.close();
  if (vite) await vite.close();
  if (api) await new Promise((resolve) => api.close(resolve));
  await stopDb();
}
