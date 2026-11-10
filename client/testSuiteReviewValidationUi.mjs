// Routed React review forms with isolated APIs; no backend or database is used.
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";

const recordId = "a".repeat(24);
const requestId = "b".repeat(24);
const planId = "c".repeat(24);
const student = { fullName: "Review Student", studentId: "70-10001", major: "CS" };
const term = { season: "WINTER", academicYear: "2026/2027" };
const state = { financeActions: ["REFUND"], financeFail: true, holdFinance: null, extraFail: true, extraStatus: "PENDING", planFail: true, planStatus: "SUBMITTED", completion: false };
const writes = [];
const unexpected = [];
const errors = [];
const results = [];
const check = async (name, run) => { await run(); results.push({ name, status: "PASS" }); console.log(`PASS ${name}`); };
const focused = (field) => field.evaluate((element) => element === document.activeElement);
const root = fileURLToPath(new URL(".", import.meta.url));
const vite = await createServer({ root, cacheDir: "node_modules/.vite-review-validation", logLevel: "error", server: { host: "127.0.0.1", port: 0 } });
let browser;
try {
  await vite.listen();
  const origin = `http://127.0.0.1:${vite.httpServer.address().port}`;
  browser = await chromium.launch({ channel: "msedge", headless: true });
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  await context.addInitScript(() => {
    localStorage.setItem("gucToken", "isolated-review-token");
    localStorage.setItem("gucUser", JSON.stringify({ id: "review-coordinator", role: "COORDINATOR", fullName: "Review Coordinator", email: "review@example.invalid" }));
  });
  await context.route("http://localhost:5000/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, body: "" });
    if (path === "/api/notifications") return route.fulfill({ json: { notifications: [] } });
    if (path === `/api/financial-records/${recordId}` && request.method() === "GET") return route.fulfill({ json: {
      id: recordId, student, academicTerm: term, recordType: "CHARGE", amount: 1600, settlementOption: "WALLET", status: "PAID",
      availableActions: state.financeActions, relevantDate: "2026-11-01T10:00:00Z", adjustments: [], request: { items: [] },
    } });
    if (path === `/api/financial-records/${recordId}/refund` && request.method() === "POST") {
      writes.push({ kind: "finance", body: request.postDataJSON() });
      if (state.holdFinance) await state.holdFinance;
      if (state.financeFail) return route.fulfill({ status: 500, json: { message: "Adjustment service unavailable. Please retry." } });
      state.financeActions = [];
      return route.fulfill({ json: { message: "Refund recorded." } });
    }
    if (path === "/api/coordinator/extra-hours-requests" && request.method() === "GET") return route.fulfill({ json: { requests: [{
      id: requestId, student, requestingAdvisor: { fullName: "Test Advisor" }, academicTerm: term,
      requestedItems: [], totalRequestedHours: 2, totalCost: 1600, decisionStatus: state.extraStatus,
      settlementStatus: "NONE", settlementOption: null, submittedAt: "2026-11-01T10:00:00Z",
      eligibility: { eligible: true, currentCreditHours: 18, resultingCreditHours: 20, maximumCreditHours: 24, reasons: [] },
    }] } });
    if (path === `/api/coordinator/extra-hours-requests/${requestId}/decision` && request.method() === "PATCH") {
      const body = request.postDataJSON();
      writes.push({ kind: "extra", body });
      if (state.extraFail) return route.fulfill({ status: 500, json: { message: "Decision service unavailable. Please retry." } });
      state.extraStatus = body.status;
      return route.fulfill({ json: { message: "Request decision saved." } });
    }
    if (path === `/api/coordinator/graduation-plans/${planId}` && request.method() === "GET") return route.fulfill({ json: {
      id: planId, student, status: state.planStatus, submittedAt: "2026-11-01T10:00:00Z", terms: [],
      detailsAvailable: true, completionWithinOneYear: state.completion,
    } });
    if (path === `/api/coordinator/graduation-plans/${planId}/decision` && request.method() === "PATCH") {
      const body = request.postDataJSON();
      writes.push({ kind: "plan", body });
      if (state.planFail) return route.fulfill({ status: 500, json: { message: "Plan service unavailable. Please retry." } });
      state.planStatus = body.status;
      return route.fulfill({ json: { status: body.status, message: "Plan decision saved." } });
    }
    if (path === "/api/coordinator/graduation-plans") return route.fulfill({ json: { plans: [], advisors: [] } });
    unexpected.push(`${request.method()} ${path}`);
    return route.fulfill({ status: 404, json: { message: "No isolated fixture for this request." } });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  page.on("pageerror", (error) => errors.push(error.message));

  await check("Financial adjustment remains clickable and validates empty or whitespace reason without a write", async () => {
    await page.goto(`${origin}/financial-records/${recordId}`);
    const submit = page.getByRole("button", { name: "Refund to wallet", exact: true });
    await submit.waitFor();
    assert.equal(await submit.isEnabled(), true);
    const reason = page.getByLabel("Reason (required)", { exact: true });
    for (const value of ["", "   "]) {
      await reason.fill(value);
      await submit.click();
      await page.getByRole("alert").filter({ hasText: "Enter a reason before submitting this adjustment." }).waitFor();
      assert.equal(await focused(reason), true);
      assert.equal(await reason.inputValue(), value);
      assert.equal(await reason.getAttribute("aria-invalid"), "true");
    }
    assert.equal(writes.length, 0);
  });

  await check("Financial reason is preserved on server failure, trims on submission, and busy state blocks another submit", async () => {
    const reason = page.getByLabel("Reason (required)", { exact: true });
    await reason.fill("  Student cancellation  ");
    await page.getByRole("button", { name: "Refund to wallet", exact: true }).click();
    await page.getByRole("alert").filter({ hasText: "Adjustment service unavailable." }).waitFor();
    assert.equal(await reason.inputValue(), "  Student cancellation  ");
    assert.deepEqual(writes.at(-1), { kind: "finance", body: { reason: "Student cancellation" } });
    state.financeFail = false;
    let release;
    state.holdFinance = new Promise((resolve) => { release = resolve; });
    try {
      await page.getByRole("button", { name: "Refund to wallet", exact: true }).click();
      const processing = page.getByRole("button", { name: "Processing...", exact: true });
      await processing.waitFor();
      assert.equal(await processing.isDisabled(), true);
      assert.equal(await reason.isDisabled(), true);
    } finally { release(); state.holdFinance = null; }
    await page.getByRole("status").filter({ hasText: "Refund recorded." }).waitFor();
    await page.getByRole("button", { name: "Refund to wallet", exact: true }).waitFor({ state: "detached" });
    assert.equal(writes.filter((entry) => entry.kind === "finance").length, 2);
  });

  await check("Both extra-hours decision buttons validate a missing note and focus it without an API write", async () => {
    await page.goto(`${origin}/coordinator/extra-hours-requests`);
    await page.getByRole("button", { name: "Review", exact: true }).click();
    const note = page.getByLabel("Response note (required)", { exact: true });
    for (const name of ["Approve request", "Reject request"]) {
      const submit = page.getByRole("button", { name, exact: true });
      assert.equal(await submit.isEnabled(), true);
      await note.fill("   ");
      await submit.click();
      await page.getByRole("alert").filter({ hasText: "Enter a response note before approving or rejecting this request." }).waitFor();
      assert.equal(await focused(note), true);
      assert.equal(await note.inputValue(), "   ");
    }
    assert.equal(writes.filter((entry) => entry.kind === "extra").length, 0);
  });

  await check("Extra-hours valid note retains server errors and retries the unchanged approved decision", async () => {
    const note = page.getByLabel("Response note (required)", { exact: true });
    await note.fill("  Eligibility confirmed  ");
    await page.getByRole("button", { name: "Approve request", exact: true }).click();
    await page.getByRole("dialog").getByRole("alert").filter({ hasText: "Decision service unavailable." }).waitFor();
    assert.equal(await note.inputValue(), "  Eligibility confirmed  ");
    assert.deepEqual(writes.at(-1), { kind: "extra", body: { status: "APPROVED", responseNote: "Eligibility confirmed" } });
    state.extraFail = false;
    await page.getByRole("button", { name: "Approve request", exact: true }).click();
    await page.getByRole("dialog").waitFor({ state: "detached" });
    await page.getByRole("status").filter({ hasText: "Request decision saved." }).waitFor();
    assert.equal(writes.filter((entry) => entry.kind === "extra").length, 2);
  });

  await check("Graduation decisions validate a missing note and explain the one-year acceptance rule without writing", async () => {
    await page.goto(`${origin}/coordinator/graduation-plans/${planId}`);
    const note = page.getByLabel("Response note", { exact: false });
    await note.waitFor();
    for (const name of ["Accept plan", "Reject and return as draft"]) {
      const submit = page.getByRole("button", { name, exact: true });
      assert.equal(await submit.isEnabled(), true);
      await submit.click();
      await page.getByRole("alert").filter({ hasText: "Enter a response note before deciding this plan." }).waitFor();
      assert.equal(await focused(note), true);
    }
    await note.fill("  Revise the completion window  ");
    await page.getByRole("button", { name: "Accept plan", exact: true }).click();
    await page.getByRole("alert").filter({ hasText: "This plan must show completion within one year" }).waitFor();
    assert.equal(await page.locator(".coordinator-plan-decision-hint").evaluate((element) => element === document.activeElement), true);
    assert.equal(await note.inputValue(), "  Revise the completion window  ");
    assert.equal(writes.filter((entry) => entry.kind === "plan").length, 0);
  });

  await check("Graduation rejection preserves note on failure and submits the same trimmed decision on retry", async () => {
    const note = page.getByLabel("Response note", { exact: false });
    await page.getByRole("button", { name: "Reject and return as draft", exact: true }).click();
    await page.getByRole("alert").filter({ hasText: "Plan service unavailable." }).waitFor();
    assert.equal(await note.inputValue(), "  Revise the completion window  ");
    assert.deepEqual(writes.at(-1), { kind: "plan", body: { status: "REJECTED", responseNote: "Revise the completion window" } });
    state.planFail = false;
    await page.getByRole("button", { name: "Reject and return as draft", exact: true }).click();
    await page.getByRole("status").filter({ hasText: "Plan decision saved." }).waitFor();
    await page.getByRole("button", { name: "Accept plan", exact: true }).waitFor({ state: "detached" });
    await page.waitForURL(`${origin}/coordinator/graduation-plans`);
    assert.equal(writes.filter((entry) => entry.kind === "plan").length, 2);
  });

  await check("A submitted plan within one year can still be accepted with its response note", async () => {
    state.planStatus = "SUBMITTED";
    state.completion = true;
    await page.goto(`${origin}/coordinator/graduation-plans/${planId}`);
    await page.getByLabel("Response note", { exact: false }).fill("  Plan checked  ");
    await page.getByRole("button", { name: "Accept plan", exact: true }).click();
    await page.getByRole("status").filter({ hasText: "Plan decision saved." }).waitFor();
    assert.deepEqual(writes.at(-1), { kind: "plan", body: { status: "ACCEPTED", responseNote: "Plan checked" } });
    await page.getByRole("button", { name: "Accept plan", exact: true }).waitFor({ state: "detached" });
  });
  await check("No unexpected requests or unhandled browser errors", async () => {
    assert.deepEqual(unexpected, []);
    assert.deepEqual(errors, []);
  });
  await writeFile(new URL("../docs/integration-2026-11-09/review-validation-ui.json", import.meta.url), JSON.stringify({ passed: results.length, results, database: "not used", api: "isolated fixtures" }, null, 2));
  console.log(`${results.length} review-validation checks passed.`);
  await context.close();
} finally {
  await browser?.close();
  await vite.close();
}
