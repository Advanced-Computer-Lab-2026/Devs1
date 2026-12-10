// Actual routed React app with isolated APIs. Run with `node testSuiteExtraHoursHistory.mjs` from client/.
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createServer } from "vite";

const moduleName = process.env.EXTRA_HOURS_HISTORY_PLAYWRIGHT_MODULE || "playwright";
const imported = await import(path.isAbsolute(moduleName) ? pathToFileURL(moduleName).href : moduleName);
const { chromium } = imported.default || imported;
const root = fileURLToPath(new URL(".", import.meta.url));
const vite = await createServer({ root, configFile: path.join(root, "vite.config.js"), logLevel: "error", server: { host: "127.0.0.1", port: 0 } });
const studentId = "64-10001";
const ids = { pending: "64a000000000000000000001", paid: "64a000000000000000000002", deferred: "64a000000000000000000003" };
const historyCase = (requestId, decisionStatus, settlementStatus, settlementLabel, events = []) => ({
  requestId, academicTerm: { academicYear: "2026/2027", season: "WINTER" }, requestedItems: [],
  totalRequestedHours: 2, totalCost: 1600, requestStatus: "OPEN", requestStatusLabel: "Open",
  submittedAt: "2026-10-01T08:00:00.000Z",
  decision: {
    status: decisionStatus, label: decisionStatus === "REJECTED" ? "Rejected" : "Approved",
    actorRole: "COORDINATOR", actor: "Test Coordinator", coordinator: "Test Coordinator",
    date: "2026-10-02T09:00:00.000Z", note: "Reviewed by the Coordinator.",
  },
  settlement: { status: settlementStatus, label: settlementLabel, option: null },
  statusHistory: [
    { type: "COORDINATOR_DECISION", label: "Coordinator decision", statusLabel: decisionStatus === "REJECTED" ? "Rejected" : "Approved", coordinator: "Test Coordinator", date: "2026-10-02T09:00:00.000Z" },
    ...events,
  ],
  receiptType: null, canWithdraw: false,
});
const makeHistory = (withdrawn = false) => ({
  count: 8,
  requests: [
    {
      requestId: ids.pending, academicTerm: { academicYear: "2026/2027", season: "WINTER" },
      requestedItems: [{ code: "CSEN 901", name: "History Course", requestedHours: 2, subtotal: 1600 }],
      totalRequestedHours: 2, totalCost: 1600,
      requestStatus: withdrawn ? "WITHDRAWN" : "OPEN", requestStatusLabel: withdrawn ? "Withdrawn" : "Open",
      submittedAt: "2026-10-01T08:00:00.000Z", withdrawnAt: withdrawn ? "2026-10-02T08:00:00.000Z" : null,
      decision: { status: "PENDING", label: withdrawn ? "Withdrawn before Coordinator decision" : "Awaiting Coordinator Decision", coordinator: null, date: null, note: "" },
      settlement: { status: "NONE", label: withdrawn ? "No settlement recorded" : "Awaiting Coordinator Decision", option: null },
      statusHistory: [{ type: "SUBMITTED", label: "Submitted to Coordinator", date: "2026-10-01T08:00:00.000Z" },
        ...(withdrawn ? [{ type: "WITHDRAWN", label: "Withdrawn by the submitting Advisor", date: "2026-10-02T08:00:00.000Z" }] : [])],
      receiptType: null, canWithdraw: !withdrawn,
    },
    {
      requestId: "64a000000000000000000004", academicTerm: { academicYear: "2026/2027", season: "WINTER" },
      requestedItems: [], totalRequestedHours: 2, totalCost: 1600,
      requestStatus: "OPEN", requestStatusLabel: "Open", submittedAt: "2026-10-01T08:00:00.000Z",
      decision: { status: "APPROVED", label: "Approved", actorRole: "COORDINATOR", actor: "Test Coordinator", coordinator: "Test Coordinator", date: "2026-10-02T09:00:00.000Z", note: "Approved." },
      settlement: { status: "AWAITING_PAYMENT_CHOICE", label: "Awaiting Payment Choice", option: null },
      statusHistory: [
        { type: "SUBMITTED", label: "Submitted to Coordinator", date: "2026-10-01T08:00:00.000Z" },
        { type: "COORDINATOR_DECISION", label: "Coordinator decision", statusLabel: "Approved", coordinator: "Test Coordinator", date: "2026-10-02T09:00:00.000Z", note: "Approved." },
      ],
      receiptType: null, canWithdraw: false,
    },
    {
      requestId: ids.paid, academicTerm: { academicYear: "2026/2027", season: "WINTER" },
      requestedItems: [], totalRequestedHours: 2, totalCost: 1600,
      requestStatus: "OPEN", requestStatusLabel: "Open", submittedAt: "2026-10-01T08:00:00.000Z",
      decision: { status: "APPROVED", label: "Approved", actorRole: "COORDINATOR", actor: "Test Coordinator", coordinator: "Test Coordinator", date: "2026-10-02T09:00:00.000Z", note: "Approved." },
      settlement: { status: "PAID", label: "Paid", option: "WALLET" },
      statusHistory: [
        { type: "SUBMITTED", label: "Submitted to Coordinator", date: "2026-10-01T08:00:00.000Z" },
        { type: "COORDINATOR_DECISION", label: "Coordinator decision", statusLabel: "Approved", coordinator: "Test Coordinator", date: "2026-10-02T09:00:00.000Z", note: "Approved." },
        { type: "PAYMENT_ATTEMPT", label: "Payment confirmed", status: "SUCCESS", method: "WALLET", date: "2026-10-03T10:00:00.000Z" },
      ],
      receiptType: "PAYMENT_RECEIPT", canWithdraw: false,
    },
    {
      requestId: ids.deferred, academicTerm: { academicYear: "2026/2027", season: "WINTER" },
      requestedItems: [], totalRequestedHours: 2, totalCost: 1600,
      requestStatus: "OPEN", requestStatusLabel: "Open", submittedAt: "2026-10-01T08:00:00.000Z",
      decision: { status: "APPROVED", label: "Approved", actorRole: "COORDINATOR", actor: "Test Coordinator", coordinator: "Test Coordinator", date: "2026-10-02T09:00:00.000Z", note: "Approved." },
      settlement: { status: "DEFERRED_TO_NEXT_INSTALLMENT", label: "Deferred to Next Installment", option: "DEFERRED" },
      statusHistory: [{ type: "DEFERRED_CONFIRMATION", label: "Deferred to Next Installment", status: "OUTSTANDING", amount: 1600, date: "2026-10-04T12:00:00.000Z" }],
      receiptType: "DEFERRED_PAYMENT_CONFIRMATION", canWithdraw: false,
    },
    historyCase("64a000000000000000000005", "APPROVED", "FAILED", "Failed", [
      { type: "PAYMENT_ATTEMPT", label: "Payment failed", status: "FAILED", method: "GATEWAY", date: "2026-10-05T12:00:00.000Z" },
    ]),
    historyCase("64a000000000000000000006", "APPROVED", "CANCELLED", "Cancelled", [
      { type: "PAYMENT_ATTEMPT", label: "Payment cancelled", status: "CANCELLED", method: "GATEWAY", date: "2026-10-06T12:00:00.000Z" },
    ]),
    historyCase("64a000000000000000000007", "APPROVED", "REFUNDED", "Refunded", [
      { type: "FINANCIAL_ADJUSTMENT", label: "Refund recorded", status: "REFUNDED", amount: 1600, date: "2026-10-07T12:00:00.000Z" },
    ]),
    historyCase("64a000000000000000000008", "REJECTED", "NONE", "No settlement recorded"),
  ],
});

const details = {
  academicTerm: null,
  student: {
    studentId, fullName: "History Student", email: "history@student.guc.edu.eg", faculty: "MET", major: "CS",
    currentSemester: 5, gpa: 2.4, academicStanding: "GOOD_ACADEMIC_STANDING", enrollmentStatus: "ACTIVE",
    advisingReasons: [], advisor: { fullName: "Test Advisor", email: "advisor@guc.edu.eg" }, isMyStudent: true,
    lastUpdatedAt: null, workflow: { status: "NOT_STARTED", label: "Not started", blockingStep: null, waitingOn: null },
    schedule: null, pendingRequests: [],
  },
  preferences: { items: [], note: "", updatedAt: null, submittedAt: null },
  mandatoryCourses: { candidates: [], removedByApproval: [] },
  advisingSummary: null,
  bachelorProject: null,
  labels: { advisingReasons: {}, pendingRequestTypes: {} },
};

let browser;
let checks = 0;
const check = async (name, run) => { await run(); checks += 1; console.log(`PASS ${name}`); };
const paymentReceipt = {
  documentType: "PAYMENT_RECEIPT", title: "Extra-Hours Payment Receipt", requestId: ids.paid,
  student: { fullName: "History Owner", studentId }, academicTerm: { academicYear: "2026/2027", season: "WINTER" },
  amount: 1600, paymentMethod: "WALLET", transactionReference: "WALLET-TX-UI-1", paidAt: "2026-10-03T10:00:00.000Z", settlementStatus: "PAID",
};
const deferredConfirmation = {
  documentType: "DEFERRED_PAYMENT_CONFIRMATION", title: "Deferred-Payment Confirmation", requestId: ids.deferred,
  student: { fullName: "History Owner", studentId }, academicTerm: { academicYear: "2026/2027", season: "WINTER" },
  amount: 1600, amountDue: 1600, installment: { reference: "INST-UI-1", dueDate: "2026-11-01T00:00:00.000Z" },
  confirmedAt: "2026-10-04T12:00:00.000Z", deferredChargeStatus: "OUTSTANDING", settlementStatus: "DEFERRED_TO_NEXT_INSTALLMENT",
};

try {
  await vite.listen();
  const webUrl = `http://127.0.0.1:${vite.httpServer.address().port}`;
  browser = await chromium.launch({ channel: process.env.EXTRA_HOURS_HISTORY_BROWSER_CHANNEL || "msedge", headless: true });

  const studentContext = await browser.newContext({ acceptDownloads: true });
  await studentContext.route("https://fonts.googleapis.com/**", route => route.fulfill({ contentType: "text/css", body: "" }));
  await studentContext.addInitScript(() => {
    localStorage.setItem("gucToken", "student-test-token");
    localStorage.setItem("gucUser", JSON.stringify({ id: "student-user", role: "STUDENT", fullName: "History Owner", email: "owner@student.guc.edu.eg", studentType: "ADVISING" }));
  });
  await studentContext.route("http://localhost:5000/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/me/extra-hours-requests") && route.request().method() === "GET") {
      return route.fulfill({ json: { count: 0, requests: [] } });
    }
    if (url.pathname.endsWith("/me/extra-hours-requests/history")) {
      return route.fulfill({ json: makeHistory() });
    }
    if (url.pathname.endsWith(`/me/extra-hours-requests/${ids.paid}/receipt`)) {
      return route.fulfill({ json: { receipt: paymentReceipt } });
    }
    if (url.pathname.endsWith(`/me/extra-hours-requests/${ids.deferred}/receipt`)) {
      return route.fulfill({ json: { receipt: deferredConfirmation } });
    }
    if (url.pathname.endsWith("/receipt/pdf")) {
      return route.fulfill({ status: 200, contentType: "application/pdf", body: Buffer.from("%PDF-demo") });
    }
    if (url.pathname.endsWith("/checkout")) {
      return route.fulfill({ json: { request: {
        requestId: ids.pending, academicTerm: paymentReceipt.academicTerm, totalRequestedHours: 2, totalCost: 1600,
        requestedItems: [{ code: "CSEN 501", name: "Fixture Course", requestedHours: 2, subtotal: 1600 }],
      } } });
    }
    if (url.pathname.endsWith("/stripe-checkout-session")) {
      return route.fulfill({ status: 503, json: { message: "Fixture checkout unavailable" } });
    }
    return route.fulfill({ status: 404, json: { message: `Unexpected request ${url.pathname}` } });
  });
  const studentPage = await studentContext.newPage();
  studentPage.setDefaultTimeout(12000);
  const studentErrors = [];
  studentPage.on("pageerror", (error) => studentErrors.push(error.message));

  await check("student history displays decision and settlement events, with distinct receipt links", async () => {
    await studentPage.goto(`${webUrl}/my/extra-hours-requests`);
    await studentPage.getByRole("heading", { name: "Extra-hours requests", exact: true }).waitFor();
    await studentPage.getByText("Awaiting Payment Choice", { exact: true }).first().waitFor();
    await studentPage.locator('tr[data-request-id="64a000000000000000000004"]').click();
    await studentPage.getByText("Coordinator decision: Approved by Test Coordinator").first().waitFor();
    await studentPage.getByRole("button", { name: "Close details" }).click();
    await studentPage.locator(`tr[data-request-id="${ids.paid}"]`).click();
    await studentPage.getByRole("link", { name: "View payment receipt" }).waitFor();
    await studentPage.getByRole("button", { name: "Close details" }).click();
    await studentPage.locator(`tr[data-request-id="${ids.deferred}"]`).click();
    await studentPage.getByRole("link", { name: "View deferred-payment confirmation" }).waitFor();
    await studentPage.getByRole("button", { name: "Close details" }).click();
  });

  await check("student history renders failed, cancelled, refunded and rejected outcomes", async () => {
    for (const status of ["Failed", "Cancelled", "Refunded", "Rejected"]) {
      await studentPage.getByText(status, { exact: true }).first().waitFor();
    }
  });

  await check("paid receipt displays payment method and reference and downloads its PDF", async () => {
    await studentPage.locator(`tr[data-request-id="${ids.paid}"]`).getByRole("link", { name: "Payment receipt", exact: true }).click();
    await studentPage.getByRole("heading", { name: "Extra-Hours Payment Receipt" }).first().waitFor();
    await studentPage.getByText("Wallet", { exact: true }).waitFor();
    await studentPage.getByText("WALLET-TX-UI-1", { exact: true }).waitFor();
    const [download] = await Promise.all([
      studentPage.waitForEvent("download"),
      studentPage.getByRole("button", { name: "Download PDF" }).click(),
    ]);
    assert.equal(download.suggestedFilename(), "payment-receipt.pdf");
    await studentPage.getByRole("link", { name: "Back", exact: true }).click();
    await studentPage.waitForURL(`${webUrl}/my/extra-hours-requests`);
  });

  await check("deferred confirmation names the installment and explicitly says it is not paid", async () => {
    await studentPage.goto(`${webUrl}/my/extra-hours-requests`);
    await studentPage.locator(`tr[data-request-id="${ids.deferred}"]`).getByRole("link", { name: "Confirmation", exact: true }).click();
    await studentPage.getByRole("heading", { name: "Deferred-Payment Confirmation" }).first().waitFor();
    await studentPage.getByText("INST-UI-1", { exact: true }).waitFor();
    await studentPage.getByText("This confirms that an amount was added to the related installment. It is not a paid receipt.", { exact: true }).waitFor();
    assert.equal(await studentPage.getByText("Paid", { exact: true }).count(), 0);
    await studentPage.setViewportSize({ width: 390, height: 844 });
    const header = studentPage.getByRole("heading", { name: "Extra-hours settlement document.", exact: true });
    await header.waitFor();
    assert.equal(await studentPage.locator(".advisor-plans-workspace").count(), 1);
    assert(await studentPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await studentPage.emulateMedia({ media: "print" });
    assert.equal(await header.isVisible(), false, "Print the document without the workspace navigation");
    assert.equal(await studentPage.getByRole("heading", { name: "Deferred-Payment Confirmation" }).isVisible(), true);
    await studentPage.emulateMedia({ media: "screen" });
  });

  await check("Stripe checkout uses the directory layout and preserves retry and Back", async () => {
    await studentPage.goto(`${webUrl}/my/extra-hours-payment/${ids.pending}`);
    await studentPage.getByRole("heading", { name: "Extra-hours payment.", exact: true }).waitFor();
    await studentPage.getByText("Fixture checkout unavailable").waitFor();
    await studentPage.getByText("CSEN 501", { exact: true }).waitFor();
    assert.equal(await studentPage.locator(".advisor-plans-workspace").count(), 1);
    await studentPage.getByRole("button", { name: "Try Stripe checkout again" }).click();
    await studentPage.getByText("Fixture checkout unavailable").waitFor();
    await studentPage.getByRole("link", { name: "Back", exact: true }).click();
    await studentPage.waitForURL(`${webUrl}/my/extra-hours-requests`);
  });

  const advisorContext = await browser.newContext();
  await advisorContext.route("https://fonts.googleapis.com/**", route => route.fulfill({ contentType: "text/css", body: "" }));
  await advisorContext.addInitScript(() => {
    localStorage.setItem("gucToken", "advisor-test-token");
    localStorage.setItem("gucUser", JSON.stringify({ id: "advisor-user", role: "ADVISOR", fullName: "Test Advisor", email: "advisor@guc.edu.eg" }));
  });
  let withdrawn = false;
  let withdrawalWrites = 0;
  let releaseHistoryRefresh;
  const historyRefreshGate = new Promise((resolve) => { releaseHistoryRefresh = resolve; });
  await advisorContext.route("http://localhost:5000/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === `/api/advising-students/${studentId}`) return route.fulfill({ json: details });
    if (url.pathname === "/api/academic-terms") return route.fulfill({ json: { terms: [] } });
    if (url.pathname.endsWith(`/students/${studentId}/extra-hours-requests`) && request.method() === "GET") {
      if (withdrawn) await historyRefreshGate;
      const history = makeHistory(withdrawn);
      return route.fulfill({ json: history });
    }
    if (url.pathname.endsWith(`/students/${studentId}/extra-hours-requests/${ids.pending}/withdraw`) && request.method() === "POST") {
      withdrawalWrites += 1;
      withdrawn = true;
      return route.fulfill({ status: 200, json: { message: "The pending extra-hours request was withdrawn.", request: { requestStatus: "WITHDRAWN" } } });
    }
    return route.fulfill({ status: 404, json: { message: `Unexpected request ${url.pathname}` } });
  });
  const advisorPage = await advisorContext.newPage();
  advisorPage.setDefaultTimeout(12000);
  const advisorErrors = [];
  advisorPage.on("pageerror", (error) => advisorErrors.push(error.message));

  const historySkin = el => {
    const styles = getComputedStyle(el);
    return { padding: styles.padding, radius: styles.borderRadius, background: styles.backgroundColor, font: styles.font };
  };
  const advisorSkins = new Map();
  await check("Advisor history matches the directory layout with internal scrolling on desktop and mobile", async () => {
    for (const width of [1440, 390, 320]) {
      await advisorPage.setViewportSize({ width, height: 800 });
      await advisorPage.goto(`${webUrl}/advising/students/${studentId}/extra-hours-requests/history`);
      await advisorPage.getByRole("button", { name: "Withdraw request" }).waitFor();
      assert.equal(await advisorPage.locator(".directory-body-scroll .advisor-plans-workspace").count(), 1);
      assert.equal(await advisorPage.getByRole("link", { name: "Back", exact: true }).getAttribute("href"), `/advising/students/${studentId}`);
      const heading = advisorPage.getByRole("heading", { name: "Extra-hours request history", exact: true });
      const before = await heading.boundingBox();
      const body = advisorPage.locator(".advisor-plan-block-body.coordinator-plan-list");
      await body.evaluate(el => { el.scrollTop = el.scrollHeight; });
      assert(await body.evaluate(el => el.scrollTop > 0));
      assert.deepEqual(await heading.boundingBox(), before);
      assert(await advisorPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight + 1));
      advisorSkins.set(width, await advisorPage.locator(".extra-hours-history-card").first().evaluate(historySkin));
    }
  });

  await check("requesting Advisor can withdraw pending request and sees the saved withdrawn state", async () => {
    await advisorPage.goto(`${webUrl}/advising/students/${studentId}/extra-hours-requests/history`);
    await advisorPage.getByRole("heading", { name: /extra-hours request history/i }).waitFor();
    await advisorPage.getByRole("button", { name: "Withdraw request" }).waitFor();
    const firstCard = await advisorPage.locator(".extra-hours-history-card").first().elementHandle();
    const cardCount = await advisorPage.locator(".extra-hours-history-card").count();
    await advisorPage.getByRole("button", { name: "Withdraw request" }).click();
    await advisorPage.getByRole("status", { name: "Loading request history..." }).locator(".skeleton-block").waitFor();
    assert.equal(await advisorPage.locator(".extra-hours-history-card").count(), cardCount, "Existing history remains visible during refresh");
    assert.equal(await firstCard.evaluate((card) => card.isConnected), true, "Refresh preserves existing card elements");
    assert.equal(await advisorPage.getByRole("button", { name: "Withdrawing..." }).isDisabled(), true);
    releaseHistoryRefresh();
    await advisorPage.getByText("The pending request was withdrawn.", { exact: true }).waitFor();
    await advisorPage.getByText("Withdrawn", { exact: true }).first().waitFor();
    assert.equal(await advisorPage.locator(".extra-hours-history .loading-indicator:visible").count(), 0);
    assert.equal(await advisorPage.getByRole("button", { name: "Withdraw request" }).count(), 0);
    assert.equal(withdrawalWrites, 1);
  });

  const coordinatorContext = await browser.newContext();
  await coordinatorContext.route("https://fonts.googleapis.com/**", route => route.fulfill({ contentType: "text/css", body: "" }));
  let historyGate;
  await coordinatorContext.addInitScript(() => {
    localStorage.setItem("gucToken", "coordinator-test-token");
    localStorage.setItem("gucUser", JSON.stringify({ id: "coordinator-user", role: "COORDINATOR", fullName: "Test Coordinator", email: "coordinator@guc.edu.eg" }));
  });
  await coordinatorContext.route("http://localhost:5000/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === `/api/advising-students/${studentId}`) return route.fulfill({ json: details });
    if (url.pathname === "/api/academic-terms") return route.fulfill({ json: { terms: [] } });
    if (url.pathname.endsWith(`/students/${studentId}/extra-hours-requests`)) {
      if (historyGate) await historyGate;
      return route.fulfill({ json: makeHistory() });
    }
    if (url.pathname === "/api/coordinator/extra-hours-requests") return route.fulfill({ json: { requests: [{
      id: ids.paid, student: { studentId, fullName: "History Student" },
      requestingAdvisor: { fullName: "Test Advisor", email: "advisor@guc.edu.eg" },
      academicTerm: { academicYear: "2026/2027", season: "WINTER" }, requestedItems: [],
      totalRequestedHours: 2, totalCost: 1600, bachelorProjectCompanion: false,
      eligibility: { eligible: true, currentCreditHours: 20, resultingCreditHours: 22, maximumCreditHours: 34, probationStudent: false, graduatingWithinOneYear: false, reasons: [] },
      decisionStatus: "APPROVED", decisionNote: "Approved.", settlementOption: "WALLET", settlementStatus: "PAID",
      submittedAt: "2026-10-01T08:00:00.000Z",
    }] } });
    return route.fulfill({ status: 404, json: { message: `Unexpected request ${url.pathname}` } });
  });
  const coordinatorPage = await coordinatorContext.newPage();
  coordinatorPage.setDefaultTimeout(12000);
  await check("Coordinator can review request history but has no Advisor withdrawal action", async () => {
    for (const width of [1440, 390, 320]) {
      await coordinatorPage.setViewportSize({ width, height: 800 });
      let release;
      historyGate = new Promise(resolve => { release = resolve; });
      try {
        await coordinatorPage.goto(`${webUrl}/advising/students/${studentId}/extra-hours-requests/history`);
        const heading = coordinatorPage.getByRole("heading", { name: "Extra-hours request history", exact: true });
        await heading.waitFor();
        const card = coordinatorPage.locator(".extra-hours-history-card").first();
        await card.waitFor();
        const loadingBox = await card.boundingBox();
        release();
        await coordinatorPage.getByText("Coordinator decision: Approved by Test Coordinator").first().waitFor();
        const loadedBox = await card.boundingBox();
        for (const key of ["x", "y", "width"]) assert(Math.abs(loadingBox[key] - loadedBox[key]) <= 1, `${width}px: card ${key} shifted`);
        assert(await coordinatorPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        assert.equal(await coordinatorPage.locator(".advisor-plans-workspace").count(), 1);
        assert.equal(await coordinatorPage.getByRole("link", { name: "Back", exact: true }).getAttribute("href"), `/advising/students/${studentId}`);
        assert.equal(await coordinatorPage.getByRole("button", { name: "Withdraw request" }).count(), 0);
        assert.deepEqual(await card.evaluate(historySkin), advisorSkins.get(width), "Advisor and Coordinator history cards share the same styling");
      } finally { release(); }
    }
  });

  await check("Coordinator's extra-hours details modal includes the saved decision and settlement timeline", async () => {
    await coordinatorPage.goto(`${webUrl}/coordinator/extra-hours-requests`);
    await coordinatorPage.getByRole("button", { name: /View request details for History Student/ }).click();
    const dialog = coordinatorPage.getByRole("dialog", { name: "Extra-hours request details" });
    await dialog.getByRole("heading", { name: "Decision and settlement history" }).waitFor();
    await dialog.getByText("Coordinator decision: Approved by Test Coordinator").waitFor();
    await dialog.getByText("Payment confirmed · Wallet").waitFor();
  });

  assert.deepEqual(studentErrors, []);
  assert.deepEqual(advisorErrors, []);
  console.log(`${checks} Requirement 94-96 UI checks passed.`);
  await Promise.all([studentContext.close(), advisorContext.close(), coordinatorContext.close()]);
} finally {
  if (browser) await browser.close();
  await vite.close();
}
