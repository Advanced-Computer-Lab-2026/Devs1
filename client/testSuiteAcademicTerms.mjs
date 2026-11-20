// Browser and API verification for Requirements 16 and 17. startWeek1 uses a
// disposable MongoDB replica set and never connects to the configured DB.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright";

const require = createRequire(import.meta.url);
const { startWeek1 } = require("../server/scripts/tests/helpers/week1Environment.js");
const AcademicTerm = require("../server/src/models/AcademicTerm.js");
const environment = await startWeek1({ ui: true });
let browser;
let passed = 0;
const check = async (description, action) => {
  await action();
  passed += 1;
  console.log(`PASS ${description}`);
};

try {
  browser = await chromium.launch({ headless: true });
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 850 } })).newPage();
  page.setDefaultTimeout(12000);
  await page.goto(`${environment.ui}/login`);
  await page.getByLabel("GUC email").fill(environment.fixtures.accounts.admin.email);
  await page.getByLabel("Password").fill("Test1234!");
  await page.getByRole("button", { name: /Log in/ }).click();
  await page.waitForURL("**/home");
  await page.goto(`${environment.ui}/admin/terms`);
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
    for (const [name, value] of Object.entries(values)) {
      if (!value.includes("T")) {
        await dialog.locator(`[name="${name}"]`).fill(value);
        continue;
      }
      const [date, time] = value.split("T");
      const [hour, minute] = time.split(":").map(Number);
      const field = dialog.locator(`[name="${name}-date"]`);
      await field.fill(date);
      const controls = field.locator("..").locator("select");
      await controls.nth(0).selectOption(String(hour % 12 || 12));
      await controls.nth(1).selectOption(String(minute));
      await controls.nth(2).selectOption(hour >= 12 ? "PM" : "AM");
    }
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
    for (const [name, value] of Object.entries(values)) {
      if (!value.includes("T")) {
        await dialog.locator(`[name="${name}"]`).fill(value);
        continue;
      }
      const [date, time] = value.split("T");
      const [hour, minute] = time.split(":").map(Number);
      const field = dialog.locator(`[name="${name}-date"]`);
      await field.fill(date);
      const controls = field.locator("..").locator("select");
      await controls.nth(0).selectOption(String(hour % 12 || 12));
      await controls.nth(1).selectOption(String(minute));
      await controls.nth(2).selectOption(hour >= 12 ? "PM" : "AM");
    }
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
    const original = environment.fixtures.term;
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
  if (browser) await browser.close();
  await environment.close();
}
