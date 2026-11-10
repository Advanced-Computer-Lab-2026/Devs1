// Actual React form interactions in installed Edge. Every API is intercepted;
// this never starts the configured backend or writes to any database.
import assert from "node:assert/strict";
import { createServer } from "vite";
import { chromium } from "playwright";
import { fileURLToPath } from "node:url";
import { writeFile } from "node:fs/promises";

const harness = `
import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import RemovalRequest from '/src/pages/MandatoryCourseRemovalRequestForm.jsx';
import RemovalDecision from '/src/pages/MandatoryCourseRemovalDecision.jsx';
import SlotRequest from '/src/pages/SlotChangeRequestForm.jsx';
import SlotDecision from '/src/pages/SlotChangeDecisionForm.jsx';
import { AdvisingCourseSlotsPanel, ExtraHoursRequestControls } from '/src/pages/EligibleAdvisingCourses.jsx';
const h = React.createElement;
window.formEvents = [];
const course = { courseId: 'c'.repeat(24), code: 'TEST 101' };
const request = { id: 'r'.repeat(24), requestId: 'r'.repeat(24), course, componentType: 'LECTURE', currentSlot: { courseOffering: 'o'.repeat(24) } };
const schedule = { courses: [{ ...course, courseOfferingId: 'o'.repeat(24), lectureGroupNumber: 1 }], weeklyActivities: [{ courseId: course.courseId, type: 'LECTURE', day: 'MONDAY', startTime: '08:15', endTime: '09:45', room: 'H1' }] };
function Harness() {
  const [state, setState] = useState({ kind: new URLSearchParams(location.search).get('kind') || 'removal-request', busy: false, disabled: false });
  const [extraFeedback, setExtraFeedback] = useState(null);
  const [requestingExtraHours, setRequestingExtraHours] = useState(false);
  useEffect(() => { window.updateHarness = changes => setState(current => ({ ...current, ...changes })); }, []);
  const props = { course, request, busy: state.busy, disabled: state.disabled, onSubmit: (...values) => window.formEvents.push(values), onDecision: (...values) => window.formEvents.push(values), onCancel: () => window.formEvents.push('cancel') };
  const slotView = { data: { course: { lectureHours: 2, tutorialHours: 0, labHours: 0 }, groups: [{ id: 'group-one', type: 'LECTURE', groupNumber: 1, remainingCapacity: 5, maximumCapacity: 5, day: 'MONDAY', startTime: '08:15', endTime: '09:45', room: 'H1' }], assignment: {} } };
  return h(MemoryRouter, null, state.kind === 'removal-request' ? h(RemovalRequest, props) : state.kind === 'removal-decision' ? h(RemovalDecision, props) : state.kind === 'slot-request' ? h(SlotRequest, { schedule }) : state.kind === 'course-slots' ? h(AdvisingCourseSlotsPanel, { course, view: slotView, canEdit: true, isInDraft: true, draftVersion: 1, onSave: (...values) => window.formEvents.push(values) }) : state.kind === 'extra-hours' ? h(React.Fragment, null, extraFeedback && h('p', { role: extraFeedback.type === 'error' ? 'alert' : 'status' }, extraFeedback.text), h(ExtraHoursRequestControls, { studentId: '70-10001', selectedTermId: 'a'.repeat(24), extraHours: { canRequest: true, options: [{ ...course, name: 'Test course', creditHours: 3 }], currentCreditHours: 18, standardCreditHourAllowance: 18, maximumCreditHours: 21 }, selection: { draft: { version: 1 } }, onCourseAdded: () => {}, requestingExtraHours, setRequestingExtraHours, setExtraHoursFeedback: setExtraFeedback, setCoursesRetry: () => {} })) : h(SlotDecision, props));
}
createRoot(document.getElementById('root')).render(h(Harness));
`;
const root = fileURLToPath(new URL(".", import.meta.url));
const vite = await createServer({ root, cacheDir: "node_modules/.vite-form-validation", logLevel: "error", server: { host: "127.0.0.1", port: 0 }, plugins: [{
  name: "isolated-form-validation-harness",
  resolveId(id) { if (id === "/form-validation-harness.js") return id; },
  load(id) { if (id === "/form-validation-harness.js") return harness; },
  configureServer(server) { server.middlewares.use("/form-validation.html", async (_req, res, next) => {
    try {
      const html = await server.transformIndexHtml("/form-validation.html", '<!doctype html><html><body><div id="root"></div><script type="module" src="/form-validation-harness.js"></script></body></html>');
      res.setHeader("Content-Type", "text/html"); res.end(html);
    } catch (error) { next(error); }
  }); },
}] });
let browser;
let passed = 0;
const results = [];
const errors = [];
const apiCalls = [];
let failSlotSubmission = false;
const check = async (name, run) => { await run(); passed++; results.push({ name, status: "PASS" }); console.log(`PASS ${name}`); };
try {
  await vite.listen();
  const origin = `http://127.0.0.1:${vite.httpServer.address().port}`;
  browser = await chromium.launch({ channel: "msedge", headless: true });
  const page = await browser.newPage();
  page.setDefaultTimeout(10000);
  page.on("pageerror", error => errors.push(error.message));
  await page.route("http://localhost:5000/**", route => {
    const request = route.request();
    const pathname = new URL(request.url()).pathname;
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET, POST, OPTIONS" };
    if (request.method() === "OPTIONS") return route.fulfill({ headers, status: 204, body: "" });
    if (pathname.endsWith("/me")) return route.fulfill({ headers, json: { requests: [] } });
    if (pathname.endsWith("/comparison")) return route.fulfill({ headers, json: { alternatives: [{ groupNumber: 2, available: true, remainingSeats: 1, clashes: [], restrictions: [], slots: [{ day: "TUESDAY", startTime: "10:00", endTime: "11:30", room: "H2" }] }] } });
    if (pathname.endsWith("/extra-hours-requests") && request.method() === "POST") {
      apiCalls.push(request.postDataJSON());
      return route.fulfill({ headers, json: { message: "Extra-hours request submitted." } });
    }
    if (pathname === "/api/slot-change-requests" && request.method() === "POST") {
      apiCalls.push(request.postDataJSON());
      return route.fulfill({ headers, status: failSlotSubmission ? 500 : 200, json: { message: failSlotSubmission ? "Unable to save the request. Try again." : "Slot-change request submitted successfully." } });
    }
    throw new Error(`Unexpected API request: ${request.method()} ${pathname}`);
  });
  const open = async kind => {
    await page.goto(`${origin}/form-validation.html?kind=${kind}`, { waitUntil: "domcontentloaded" });
    await page.locator(kind === "extra-hours" ? ".extra-hours-course-list" : "form").waitFor();
  };
  const events = () => page.evaluate(() => window.formEvents);
  const focused = locator => locator.evaluate(element => element === document.activeElement);

  await check("Missing removal reason is actionable and preserves the filled explanation without a reload", async () => {
    await open("removal-request");
    const before = await page.evaluate(() => performance.timeOrigin);
    const explanation = page.getByLabel("Explanation for the Coordinator");
    await explanation.fill("This course is eligible for a makeup.");
    const send = page.getByRole("button", { name: "Send request" });
    assert.equal(await send.isEnabled(), true);
    await send.click();
    assert.equal(await focused(page.getByLabel("Reason", { exact: true })), true);
    assert.equal(await page.getByLabel("Reason", { exact: true }).getAttribute("aria-invalid"), "true");
    assert.equal(await explanation.inputValue(), "This course is eligible for a makeup.");
    assert.deepEqual(await events(), []);
    assert.equal(await page.evaluate(() => performance.timeOrigin), before);
    await page.getByLabel("Reason", { exact: true }).selectOption("MAKEUP_ELIGIBILITY");
    await send.click();
    assert.deepEqual(await events(), [["c".repeat(24), "MAKEUP_ELIGIBILITY", "This course is eligible for a makeup."]]);
  });
  await check("Both missing removal fields report errors, focus in order and reject whitespace", async () => {
    await open("removal-request");
    await page.getByRole("button", { name: "Send request" }).click();
    assert.equal(await page.getByRole("alert").count(), 2);
    assert.equal(await focused(page.getByLabel("Reason", { exact: true })), true);
    await page.getByLabel("Reason", { exact: true }).selectOption("MAKEUP_ELIGIBILITY");
    await page.getByLabel("Explanation for the Coordinator").fill("   ");
    await page.getByRole("button", { name: "Send request" }).click();
    assert.equal(await focused(page.getByLabel("Explanation for the Coordinator")), true);
    assert.deepEqual(await events(), []);
  });
  await check("Removal request busy and permission-disabled states still block submissions", async () => {
    await open("removal-request");
    await page.evaluate(() => window.updateHarness({ busy: true }));
    assert.equal(await page.getByRole("button", { name: "Sending request..." }).isDisabled(), true);
    await page.evaluate(() => window.updateHarness({ busy: false, disabled: true }));
    assert.equal(await page.getByRole("button", { name: "Send request" }).isDisabled(), true);
    await page.locator("form").evaluate(form => form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
    assert.deepEqual(await events(), []);
  });
  await check("Removal decision validates both required fields and submits trimmed valid data", async () => {
    await open("removal-decision");
    await page.getByRole("button", { name: "Save decision" }).click();
    assert.equal(await page.getByRole("alert").count(), 2);
    assert.equal(await focused(page.getByLabel("Decision", { exact: true })), true);
    await page.getByLabel("Decision", { exact: true }).selectOption("REJECTED");
    await page.getByRole("button", { name: "Save decision" }).click();
    assert.equal(await focused(page.getByLabel("Response note", { exact: true })), true);
    await page.getByLabel("Response note", { exact: true }).fill("  The course must be repeated.  ");
    await page.getByRole("button", { name: "Save decision" }).click();
    assert.deepEqual(await events(), [["r".repeat(24), "REJECTED", "The course must be repeated."]]);
  });
  await check("Slot-change request validates empty selection and overlong note before any API write", async () => {
    await open("slot-request");
    const submit = page.getByRole("button", { name: "Submit request" });
    await submit.waitFor({ state: "visible" });
    await page.waitForFunction(() => !document.querySelector('button[type="submit"]').disabled);
    const before = apiCalls.length;
    await submit.click();
    assert.equal(await focused(page.getByLabel("Slot to change")), true);
    assert.equal(apiCalls.length, before);
    await page.getByLabel("Slot to change").selectOption(`${"c".repeat(24)}:LECTURE`);
    await page.getByLabel("Preference note (optional)").fill("x".repeat(1001));
    await submit.click();
    assert.equal(await focused(page.getByLabel("Preference note (optional)")), true);
    assert.equal(apiCalls.length, before);
    assert.equal(await page.getByLabel("Preference note (optional)").inputValue(), "x".repeat(1001));
  });
  await check("A failed slot submission preserves input for a successful retry", async () => {
    await open("slot-request");
    await page.getByLabel("Slot to change").selectOption(`${"c".repeat(24)}:LECTURE`);
    await page.getByLabel("Preference note (optional)").fill("  Please move this lecture.  ");
    failSlotSubmission = true;
    await page.getByRole("button", { name: "Submit request" }).click();
    await page.getByRole("alert").filter({ hasText: "Unable to save" }).waitFor();
    assert.equal(await page.getByLabel("Preference note (optional)").inputValue(), "  Please move this lecture.  ");
    failSlotSubmission = false;
    await page.getByRole("button", { name: "Submit request" }).click();
    await page.getByRole("status").waitFor();
    assert.equal(apiCalls.at(-1).preferenceNote, "Please move this lecture.");
    assert.equal(await page.getByLabel("Preference note (optional)").inputValue(), "");
  });
  await check("Slot-change decisions validate missing decision, replacement and note length", async () => {
    await open("slot-decision");
    await page.getByRole("button", { name: "Choose a decision" }).click();
    assert.equal(await focused(page.getByRole("radio", { name: /Approve and choose/ })), true);
    assert.deepEqual(await events(), []);
    await page.getByRole("radio", { name: /Approve and choose/ }).check();
    await page.getByText("1 seat remaining").waitFor();
    await page.getByRole("button", { name: "Choose a replacement group" }).click();
    assert.equal(await focused(page.locator('input[name="slot-change-replacement"]')), true);
    await page.locator('input[name="slot-change-replacement"]').check();
    await page.getByLabel("Response note (optional)").fill("x".repeat(501));
    await page.getByRole("button", { name: /Approve.*move to group 2/ }).click();
    assert.equal(await focused(page.getByLabel("Response note (optional)")), true);
    assert.deepEqual(await events(), []);
    await page.getByLabel("Response note (optional)").fill("  Capacity checked.  ");
    await page.getByRole("button", { name: /Approve.*move to group 2/ }).click();
    assert.equal((await events())[0][0].replacementSlot.groupNumber, 2);
    assert.equal((await events())[0][0].responseNote, "Capacity checked.");
  });
  await check("Draft slot assignment validates a missing group and sends the selected group only after correction", async () => {
    await open("course-slots");
    const assign = page.getByRole("button", { name: "Assign selected slots" });
    assert.equal(await assign.isEnabled(), true);
    await assign.click();
    assert.match(await page.getByRole("alert").textContent(), /Choose a group/);
    assert.equal(await focused(page.getByLabel("Lecture group")), true);
    assert.deepEqual(await events(), []);
    await page.getByLabel("Lecture group").selectOption("1");
    await assign.click();
    assert.deepEqual((await events())[0][1], { lectureGroupNumber: 1, tutorialGroupNumber: null, labGroupNumber: null });
  });
  await check("Extra-hours selection validates an empty request with focus and submits after choosing a course", async () => {
    await open("extra-hours");
    const before = apiCalls.length;
    const submit = page.getByRole("button", { name: "Submit extra-hours request" });
    assert.equal(await submit.isEnabled(), true);
    await submit.click();
    assert.match(await page.getByRole("alert").textContent(), /Select at least one course/);
    assert.equal(await focused(page.getByRole("checkbox")), true);
    assert.equal(apiCalls.length, before);
    await page.getByRole("checkbox").check();
    await submit.click();
    await page.getByRole("status").waitFor();
    assert.equal(apiCalls.length, before + 1);
    assert.deepEqual(apiCalls.at(-1), { academicTerm: "a".repeat(24), version: 1, items: [{ course: "c".repeat(24), requestedHours: 3 }] });
  });
  await check("No unhandled browser errors", async () => assert.deepEqual(errors, []));
  await writeFile(new URL("../docs/integration-2026-11-09/form-validation-ui.json", import.meta.url), JSON.stringify({ passed, results, errors, database: "not used", api: "isolated fixtures" }, null, 2));
  console.log(`${passed} form-validation checks passed.`);
} finally {
  await browser?.close();
  await vite.close();
}
