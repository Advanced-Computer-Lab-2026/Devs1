// Native disclosure behavior in the actual routed app, with isolated API fixtures.
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { createServer } from "vite";

const studentId = "70-10001";
const termId = "a".repeat(24);
const otherTermId = "b".repeat(24);
const terms = [
  { _id: termId, academicYear: "2026/2027", season: "WINTER" },
  { _id: otherTermId, academicYear: "2026/2027", season: "SPRING" },
];
const state = { scheduleStatus: null };
const reads = { transcript: [], terms: [], eligibility: [] };
const unexpected = [];
const errors = [];
const results = [];
const student = () => ({
  studentId, fullName: "Disclosure Student", email: "student@example.invalid", faculty: "MET", major: "CS",
  currentSemester: 7, completedHours: 0, gpa: 2.4, academicStanding: "GOOD_ACADEMIC_STANDING", enrollmentStatus: "ACTIVE",
  advisingReasons: [], advisor: { fullName: "Review Advisor", email: "advisor@example.invalid" }, isMyStudent: true,
  lastUpdatedAt: null, workflow: { status: state.scheduleStatus || "NOT_STARTED", label: state.scheduleStatus ? "Draft" : "Not started", blockingStep: null, waitingOn: null },
  schedule: state.scheduleStatus ? { scheduleId: "c".repeat(24), scheduleType: "ADVISING", status: state.scheduleStatus, registeredCreditHours: 0 } : null,
  pendingRequests: [],
});
const details = () => ({
  academicTerm: { id: termId, academicYear: "2026/2027", season: "WINTER" }, student: student(),
  preferences: { items: [], note: "", updatedAt: null, submittedAt: null },
  mandatoryCourses: { candidates: [], removedByApproval: [] }, advisingSummary: null, bachelorProject: null,
  labels: { advisingReasons: {}, pendingRequestTypes: {} },
});
const root = fileURLToPath(new URL(".", import.meta.url));
const vite = await createServer({ root, cacheDir: "node_modules/.vite-deferred-disclosure", logLevel: "error", server: { host: "127.0.0.1", port: 0 } });
let activePage;
const check = async (name, run) => {
  try { await run(); }
  catch (error) {
    console.error(JSON.stringify({ name, reads, errors, unexpected, disclosures: await activePage?.locator("details.workspace-disclosure").evaluateAll((sections) => sections.map((section) => ({ open: section.open, text: section.textContent.slice(0, 350) }))) }, null, 2));
    throw error;
  }
  results.push({ name, status: "PASS" }); console.log(`PASS ${name}`);
};
const settle = (page) => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
const disclosure = (page, text) => page.locator("details.workspace-disclosure").filter({ has: page.locator("summary").filter({ hasText: text }) }).first();
let browser;
try {
  await vite.listen();
  const origin = `http://127.0.0.1:${vite.httpServer.address().port}`;
  browser = await chromium.launch({ channel: "msedge", headless: true });
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  await context.addInitScript(() => {
    localStorage.setItem("gucToken", "isolated-disclosure-token");
    localStorage.setItem("gucUser", JSON.stringify({ id: "disclosure-advisor", role: "ADVISOR", fullName: "Review Advisor", email: "advisor@example.invalid" }));
  });
  const routeApi = async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, body: "" });
    if (url.pathname === "/api/notifications") return route.fulfill({ json: { notifications: [] } });
    if (url.pathname === `/api/advising-students/${studentId}/academic-history`) return route.fulfill({ json: {
      student: student(), totals: { completedCourses: 0, completedHours: 0, currentCourses: 0, currentHours: 0, remainingCourses: 0, remainingHours: 0 },
      completedTerms: [], currentCourses: [], remainingCourses: [],
    } });
    if (url.pathname === `/api/advising-students/${studentId}/transcript`) {
      reads.transcript.push(url.searchParams.get("academicYear") || "default");
      return route.fulfill({ json: { attendedYears: ["2026/2027", "2025/2026"], academicYear: url.searchParams.get("academicYear") || "2026/2027", totals: { results: 0, creditHoursPassed: 0 }, sections: [] } });
    }
    if (url.pathname === `/api/advising-students/${studentId}`) return route.fulfill({ json: details() });
    if (url.pathname === `/api/advising-students/students/${studentId}/extra-hours-requests`) return route.fulfill({ json: { requests: [] } });
    if (url.pathname === "/api/academic-terms") {
      reads.terms.push(url.pathname);
      return route.fulfill({ json: { terms } });
    }
    if (url.pathname === `/api/advising-students/${studentId}/eligible-courses`) {
      reads.eligibility.push(url.searchParams.get("academicTerm"));
      const draft = state.scheduleStatus === "DRAFT" ? { id: "c".repeat(24), status: "DRAFT", version: 1, courseIds: [] } : null;
      return route.fulfill({ json: {
        academicTerm: terms.find((term) => term._id === url.searchParams.get("academicTerm")),
        courses: [], mandatoryCourses: [], selectedCourses: [],
        selection: { draft, canAddCourses: Boolean(draft), message: "No courses selected." },
        creditHourSummary: { draftVersion: draft?.version ?? null, available: true, selected: 0, allowed: 18, extra: 0, remaining: 18, reservedForBachelor: 0 },
      } });
    }
    if (url.pathname === `/api/advising-students/${studentId}/draft-schedule` && request.method() === "POST") {
      assert.deepEqual(request.postDataJSON(), { academicTerm: termId });
      state.scheduleStatus = "DRAFT";
      return route.fulfill({ json: { ...details(), message: "Draft schedule created." } });
    }
    unexpected.push(`${request.method()} ${url.pathname}`);
    return route.fulfill({ status: 404, json: { message: "No disclosure fixture for this request." } });
  };
  await context.route("http://localhost:5000/**", routeApi);
  const page = await context.newPage();
  activePage = page;
  page.setDefaultTimeout(12000);
  page.on("pageerror", (error) => errors.push(error.message));

  await check("Closed academic transcript defers its API read", async () => {
    await page.goto(`${origin}/advising/students/${studentId}/academic-history`);
    const section = disclosure(page, "Transcript by academic year");
    await section.locator("summary").waitFor();
    await settle(page);
    assert.equal(await section.evaluate((element) => element.open), false);
    assert.equal(await section.locator("#transcript-year-heading").count(), 0);
    assert.equal(reads.transcript.length, 0);
  });

  await check("Keyboard opening loads a transcript once and closing/reopening preserves the selected year and mounted state", async () => {
    const section = disclosure(page, "Transcript by academic year");
    const summary = section.locator("summary");
    await summary.focus();
    await page.keyboard.press("Enter");
    const year = section.getByRole("combobox", { name: /^Academic year/ });
    await year.waitFor();
    assert.ok(reads.transcript.length > 0);
    await year.selectOption("2025/2026");
    await page.waitForFunction(() => document.querySelector('.year-select select')?.value === '2025/2026' && !document.querySelector('.year-select select')?.disabled);
    assert.equal(reads.transcript.at(-1), "2025/2026");
    const mountedSelect = await year.elementHandle();
    const count = reads.transcript.length;
    await summary.focus();
    await page.keyboard.press("Space");
    assert.equal(await section.evaluate((element) => element.open), false);
    assert.equal(await mountedSelect.evaluate((element) => element.isConnected), true);
    await page.keyboard.press("Enter");
    await year.waitFor();
    await settle(page);
    assert.equal(await year.inputValue(), "2025/2026");
    assert.equal(reads.transcript.length, count);
  });

  await check("A transcript year in the page address starts open and loads immediately", async () => {
    const count = reads.transcript.length;
    await page.goto(`${origin}/advising/students/${studentId}/academic-history?year=2025%2F2026`);
    const section = disclosure(page, "Transcript by academic year");
    await section.getByRole("combobox", { name: /^Academic year/ }).waitFor();
    assert.equal(await section.evaluate((element) => element.open), true);
    assert.ok(reads.transcript.length > count);
    assert.equal(reads.transcript.at(-1), "2025/2026");
  });

  await check("Closed course selection defers both academic-term and eligibility reads", async () => {
    const termsBefore = reads.terms.length;
    const eligibilityBefore = reads.eligibility.length;
    await page.goto(`${origin}/advising/students/${studentId}`);
    const section = disclosure(page, "Course selection");
    await section.locator("summary").waitFor();
    await settle(page);
    assert.equal(await section.evaluate((element) => element.open), false);
    assert.equal(await section.locator("#eligible-courses-heading").count(), 0);
    assert.equal(reads.terms.length, termsBefore);
    assert.equal(reads.eligibility.length, eligibilityBefore);
  });

  await check("Keyboard course selection keeps the chosen term across closing and preserves explicit refresh", async () => {
    const section = disclosure(page, "Course selection");
    const summary = section.locator("summary");
    await summary.focus();
    await page.keyboard.press("Enter");
    const term = section.getByRole("combobox", { name: /^Academic term/ });
    await term.waitFor();
    await section.getByRole("button", { name: "Refresh credit hours", exact: true }).waitFor();
    await term.selectOption(otherTermId);
    await section.getByRole("button", { name: "Refresh credit hours", exact: true }).waitFor();
    assert.equal(reads.eligibility.at(-1), otherTermId);
    const mountedSelect = await term.elementHandle();
    const count = reads.eligibility.length;
    const termsCount = reads.terms.length;
    await summary.click();
    assert.equal(await section.evaluate((element) => element.open), false);
    assert.equal(await mountedSelect.evaluate((element) => element.isConnected), true);
    await summary.click();
    await settle(page);
    assert.equal(await term.inputValue(), otherTermId);
    assert.equal(reads.eligibility.length, count);
    assert.equal(reads.terms.length, termsCount);
    await section.getByRole("button", { name: "Refresh credit hours", exact: true }).click();
    await section.getByRole("button", { name: "Refresh credit hours", exact: true }).waitFor();
    assert.equal(reads.eligibility.length, count + 1);
    assert.equal(reads.eligibility.at(-1), otherTermId);
  });

  await check("An existing draft starts course selection open and loads without a toggle", async () => {
    state.scheduleStatus = "DRAFT";
    const count = reads.eligibility.length;
    await page.goto(`${origin}/advising/students/${studentId}`);
    const section = disclosure(page, "Course selection");
    await section.getByRole("button", { name: "Refresh credit hours", exact: true }).waitFor();
    assert.equal(await section.evaluate((element) => element.open), true);
    assert.ok(reads.eligibility.length > count);
  });

  await check("Creating a draft opens the deferred section and keeps the original course-loading callback flow", async () => {
    state.scheduleStatus = null;
    await page.goto(`${origin}/advising/students/${studentId}`);
    const section = disclosure(page, "Course selection");
    await section.locator("summary").waitFor();
    assert.equal(await section.evaluate((element) => element.open), false);
    const count = reads.eligibility.length;
    await page.getByRole("button", { name: "Create draft schedule", exact: true }).click();
    await section.getByRole("button", { name: "Refresh credit hours", exact: true }).waitFor();
    assert.equal(await section.evaluate((element) => element.open), true);
    assert.ok(reads.eligibility.length > count);
  });

  await check("Touch opens both deferred sections and retains course and transcript choices", async () => {
    state.scheduleStatus = null;
    const touch = await browser.newContext({ hasTouch: true, viewport: { width: 390, height: 844 }, storageState: await context.storageState() });
    try {
      await touch.route("http://localhost:5000/**", routeApi);
      const touchPage = await touch.newPage();
      touchPage.setDefaultTimeout(12000);
      touchPage.on("pageerror", (error) => errors.push(error.message));
      await touchPage.goto(`${origin}/advising/students/${studentId}`);
      const section = disclosure(touchPage, "Course selection");
      const summary = section.locator("summary");
      await summary.waitFor();
      const count = reads.eligibility.length;
      await summary.tap();
      const term = section.getByRole("combobox", { name: /^Academic term/ });
      await section.getByRole("button", { name: "Refresh credit hours", exact: true }).waitFor();
      assert.ok(reads.eligibility.length > count);
      await term.selectOption(otherTermId);
      await section.getByRole("button", { name: "Refresh credit hours", exact: true }).waitFor();
      const loadedCount = reads.eligibility.length;
      await summary.tap();
      await summary.tap();
      await term.waitFor();
      await settle(touchPage);
      assert.equal(await term.inputValue(), otherTermId);
      assert.equal(reads.eligibility.length, loadedCount);
      const transcriptCount = reads.transcript.length;
      await touchPage.goto(`${origin}/advising/students/${studentId}/academic-history`);
      const transcriptSection = disclosure(touchPage, "Transcript by academic year");
      const transcriptSummary = transcriptSection.locator("summary");
      await transcriptSummary.waitFor();
      await settle(touchPage);
      assert.equal(reads.transcript.length, transcriptCount);
      await transcriptSummary.tap();
      const year = transcriptSection.getByRole("combobox", { name: /^Academic year/ });
      await year.waitFor();
      assert.ok(reads.transcript.length > transcriptCount);
      await year.selectOption("2025/2026");
      await touchPage.waitForFunction(() => document.querySelector('.year-select select')?.value === '2025/2026' && !document.querySelector('.year-select select')?.disabled);
      const loadedTranscriptCount = reads.transcript.length;
      await transcriptSummary.tap();
      await transcriptSummary.tap();
      await year.waitFor();
      await settle(touchPage);
      assert.equal(await year.inputValue(), "2025/2026");
      assert.equal(reads.transcript.length, loadedTranscriptCount);
    } finally { await touch.close(); }
  });

  await check("No unexpected API calls or unhandled browser errors", async () => {
    assert.deepEqual(unexpected, []);
    assert.deepEqual(errors, []);
  });
  await writeFile(new URL("../docs/integration-2026-11-09/deferred-disclosure-ui.json", import.meta.url), JSON.stringify({ passed: results.length, results, reads, database: "not used", api: "isolated fixtures" }, null, 2));
  console.log(`${results.length} deferred-disclosure UI checks passed.`);
  await context.close();
} finally {
  await browser?.close();
  await vite.close();
}
