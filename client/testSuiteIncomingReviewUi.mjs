// Routed incoming swap/payment workflows. All APIs are isolated fixtures.
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { createServer } from "vite";

const root = fileURLToPath(new URL(".", import.meta.url));
const evidence = new URL("../docs/integration-2026-11-09/incoming-review-ui.json", import.meta.url);
const captures = new URL("../docs/screenshots/incoming-review/", import.meta.url);
const baseTime = new Date("2026-11-10T10:00:00Z").getTime();
const ids = { term: "a".repeat(24), firstTemplate: "b".repeat(24), secondTemplate: "c".repeat(24), swap: "d".repeat(24), wallet: "e".repeat(24), gateway: "f".repeat(24) };
const term = { id: ids.term, _id: ids.term, academicYear: "2026/2027", season: "WINTER" };
const normalState = { deadlineMode: "error", deadline: baseTime + 60000, activeRequest: null, expired: false, history: false, deadlineReads: 0, mineReads: 0, writes: [] };
const paymentState = { walletFail: true, walletGate: null, choiceGate: null, choiceReads: 0, historyReads: 0, walletWrites: [], gatewayBodies: [], choices: [] };
const errors = [];
const unexpected = [];
const results = [];
const releases = [];
const activity = (group, tutorial = group) => ({ courseCode: "CSEN 701", courseName: "Computer Systems", courseId: "course-ui", type: "LECTURE", dayName: "Sunday", startTime: "08:15", endTime: "09:45", room: `C${group}.201`, lectureGroupNumber: group, tutorialGroupNumber: tutorial, groupNumber: group });
const schedule = (group = 1, tutorial = group) => ({
  status: "PROCESSED", type: "STANDARD", studentName: "Normal Reviewer", studentGucId: "70-10001", registeredCreditHours: 3,
  courses: [{ courseId: "course-ui", code: "CSEN 701", name: "Computer Systems", creditHours: 3, lectureGroupNumber: group, tutorialGroupNumber: tutorial }],
  weeklyActivities: [activity(group, tutorial)], daysOff: ["Friday", "Saturday"],
});
const destination = (templateId, tutorial) => ({ templateId, groupNumber: 2, coursesCount: 1, registeredCreditHours: 3, selectedGroups: [{ courseCode: "CSEN 701", lectureGroupNumber: 2, tutorialGroupNumber: tutorial }], weeklyActivities: [activity(2, tutorial)] });
const requestItem = (code) => ({ courseId: `${code}-course`, code, name: code === "UIW 101" ? "Wallet Review Course" : "Gateway Review Course", requestedHours: 2, pricePerHour: 800, subtotal: 1600 });
const makePaymentRequest = (requestId, code) => ({ requestId, academicTerm: term, requestedItems: [requestItem(code)], totalRequestedHours: 2, totalCost: 1600,
  decidedAt: "2026-11-09T09:00:00Z", decisionNote: "Eligibility confirmed.", settlementIntent: null, settlementStatus: "AWAITING_PAYMENT_CHOICE", settlementOption: null,
});
const resetPayments = () => { paymentState.choices = [makePaymentRequest(ids.wallet, "UIW 101"), makePaymentRequest(ids.gateway, "UIG 102")]; };
resetPayments();
const paymentById = (id) => paymentState.choices.find((request) => request.requestId === id);
const historyData = () => ({ requests: paymentState.choices.map((request) => ({
  requestId: request.requestId, academicTerm: term, submittedAt: "2026-11-08T09:00:00Z", requestStatus: "OPEN", requestStatusLabel: "Open",
  requestedItems: request.requestedItems, totalRequestedHours: request.totalRequestedHours, totalCost: request.totalCost,
  decision: { status: "APPROVED", label: "Approved", actorRole: "COORDINATOR", actor: "Review Coordinator", date: "2026-11-09T09:00:00Z", note: "Eligibility confirmed." },
  settlement: { status: request.settlementStatus, label: request.settlementStatus === "PAID" ? "Paid" : "Awaiting Payment Choice", option: request.settlementOption },
  statusHistory: [{ type: "SUBMITTED", label: "Submitted to Coordinator", date: "2026-11-08T09:00:00Z" }, ...(request.settlementStatus === "PAID" ? [{ type: "PAYMENT_RECORD", label: "Payment confirmed", method: request.settlementOption, amount: 1600, date: "2026-11-10T10:00:00Z" }] : [])],
  receiptType: request.settlementStatus === "PAID" ? "PAYMENT_RECEIPT" : null,
})) });
const completedHistory = () => [
  { requestId: "completed-ui", status: "COMPLETED", submittedByMe: true, completedByMe: false, currentGroupNumber: 1, currentOptionLabel: "Lecture 1 · Tutorial 1",
    desiredGroupNumbers: [2, 3], desiredOptionLabels: ["Lecture 2 · Tutorial 2", "Lecture 3 · Tutorial 3"], completedOptionLabel: "Lecture 2 · Tutorial 2",
    myResultingGroupNumber: 2, myResultingOptionLabel: "Lecture 2 · Tutorial 2", academicTerm: term, submittedAt: "2026-11-09T09:00:00Z",
    displaySchedules: [{ templateId: ids.firstTemplate, groupNumber: 2, optionLabel: "Lecture 2 · Tutorial 2", description: "Schedule selected and received · Lecture 2 · Tutorial 2", resolutionNote: "You selected this schedule, and the swap was completed with it.", schedule: schedule(2, 2) }],
  },
  { requestId: "accepted-ui", status: "COMPLETED", submittedByMe: false, completedByMe: true, currentGroupNumber: 4, currentOptionLabel: "Lecture 4 · Tutorial 2",
    desiredGroupNumbers: [1], desiredOptionLabels: ["Lecture 1 · Tutorial 1"], completedOptionLabel: "Lecture 1 · Tutorial 1", myResultingGroupNumber: 4, myResultingOptionLabel: "Lecture 4 · Tutorial 2",
    academicTerm: term, submittedAt: "2026-11-08T09:00:00Z", displaySchedules: [{ groupNumber: 4, description: "Schedule you received", schedule: schedule(4, 2) }],
  },
  { requestId: "expired-ui", status: "EXPIRED", submittedByMe: true, completedByMe: false, currentGroupNumber: 1, desiredGroupNumbers: [2], academicTerm: term, submittedAt: "2026-11-07T09:00:00Z", displaySchedules: [] },
];
const gate = (key) => {
  let release;
  paymentState[key] = new Promise((resolve) => { release = resolve; });
  releases.push(release);
  return () => { release(); paymentState[key] = null; };
};
const settle = (page) => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
const noOverflow = async (page) => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `Horizontal page overflow at ${JSON.stringify(page.viewportSize())}`);
const focused = (element) => element.evaluate((node) => node === document.activeElement);
let activePage;
const check = async (name, run) => {
  try { await run(); }
  catch (error) { console.error(JSON.stringify({ name, errors, unexpected, url: activePage?.url(), body: (await activePage?.locator("body").innerText())?.slice(-5000) }, null, 2)); throw error; }
  results.push({ name, status: "PASS" }); console.log(`PASS ${name}`);
};
const vite = await createServer({ root, cacheDir: "node_modules/.vite-incoming-review", logLevel: "error", server: { host: "127.0.0.1", port: 0 } });
let browser;
try {
  await mkdir(captures, { recursive: true });
  await vite.listen();
  const origin = `http://127.0.0.1:${vite.httpServer.address().port}`;
  browser = await chromium.launch({ channel: "msedge", headless: true });
  const openContext = async (studentType) => {
    const context = await browser.newContext({ viewport: { width: 1366, height: 768 }, acceptDownloads: true });
    await context.addInitScript(({ type, appOrigin }) => {
      // A popup starts on about:blank, where storage is intentionally unavailable.
      if (location.origin !== appOrigin) return;
      localStorage.setItem("gucToken", `isolated-${type}`);
      localStorage.setItem("gucUser", JSON.stringify({ id: `${type}-reviewer`, role: "STUDENT", fullName: `${type === "NORMAL" ? "Normal" : "Advising"} Reviewer`, email: "reviewer@example.invalid", studentType: type }));
      localStorage.setItem("guc-theme", "light");
    }, { type: studentType, appOrigin: origin });
    await context.route("http://localhost:5000/**", async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const path = url.pathname;
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204, body: "" });
      if (path === "/api/notifications") return route.fulfill({ json: { notifications: [] } });
      if (path === "/api/profile/me") return route.fulfill({ json: { role: "STUDENT", fullName: "Student Reviewer", email: "reviewer@example.invalid", student: { studentId: "70-10001", fullName: "Student Reviewer", studentType, major: "CS", currentSemester: 7, scheduleStatus: "PROCESSED", advisor: null } } });
      if (path === "/api/schedules/me/current") return route.fulfill({ json: schedule() });
      if (path === "/api/academic-terms/active") {
        normalState.deadlineReads++;
        if (normalState.deadlineMode === "error") return route.fulfill({ status: 503, json: { message: "Swap deadline temporarily unavailable." } });
        return route.fulfill({ json: { term: normalState.deadlineMode === "missing" ? term : { ...term, wholeScheduleSwapDeadline: new Date(normalState.deadline).toISOString() } } });
      }
      if (path === "/api/schedules/me/swap-groups") return route.fulfill({ json: { academicTerm: { ...term, wholeScheduleSwapDeadline: new Date(normalState.deadline).toISOString() }, currentGroupNumber: 1, currentScheduleType: "STANDARD", studentCourseCodeSet: ["CSEN 701"], eligibleGroups: [destination(ids.firstTemplate, 2), destination(ids.secondTemplate, 3)] } });
      if (path === "/api/schedules/me/swap-requests/open") return route.fulfill({ json: { academicTerm: term, requests: [] } });
      if (path === "/api/schedules/me/swap-requests" && request.method() === "GET") {
        normalState.mineReads++;
        const requests = normalState.history ? completedHistory() : normalState.activeRequest ? [{ ...normalState.activeRequest, status: normalState.expired ? "EXPIRED" : "OPEN" }] : [];
        return route.fulfill({ json: { academicTerm: term, requests } });
      }
      if (path === "/api/schedules/me/swap-requests" && request.method() === "POST") {
        normalState.writes.push(request.postDataJSON());
        normalState.activeRequest = { requestId: ids.swap, status: "OPEN", desiredTemplateIds: [ids.firstTemplate, ids.secondTemplate], desiredGroupNumbers: [2], desiredOptionLabels: ["Lecture 2 · Tutorial 2", "Lecture 2 · Tutorial 3"], academicTerm: term };
        return route.fulfill({ status: 201, json: normalState.activeRequest });
      }
      if (path === "/api/advising-students/me/extra-hours-requests" && request.method() === "GET") {
        paymentState.choiceReads++;
        if (paymentState.choiceGate) await paymentState.choiceGate;
        return route.fulfill({ json: { requests: paymentState.choices.filter((item) => item.settlementStatus !== "PAID") } });
      }
      if (path === "/api/advising-students/me/extra-hours-requests/history") {
        paymentState.historyReads++;
        return route.fulfill({ json: historyData() });
      }
      const match = path.match(/^\/api\/advising-students\/me\/extra-hours-requests\/([a-f0-9]{24})\/(settlement-choice|payment|checkout|gateway-sandbox-attempts|receipt)$/);
      if (match) {
        const item = paymentById(match[1]);
        if (match[2] === "settlement-choice" && request.method() === "PATCH") {
          item.settlementIntent = request.postDataJSON().settlementIntent;
          return route.fulfill({ json: { request: item, message: "Settlement choice saved." } });
        }
        if (match[2] === "payment" && request.method() === "POST") {
          paymentState.walletWrites.push(request.postDataJSON());
          if (paymentState.walletGate) await paymentState.walletGate;
          if (paymentState.walletFail) return route.fulfill({ status: 402, json: { message: "Insufficient wallet balance." } });
          item.settlementStatus = "PAID"; item.settlementOption = "WALLET";
          return route.fulfill({ json: { message: "Wallet payment completed." } });
        }
        if (match[2] === "checkout") return route.fulfill({ json: { request: item } });
        if (match[2] === "gateway-sandbox-attempts" && request.method() === "POST") {
          paymentState.gatewayBodies.push(request.postDataJSON());
          item.settlementStatus = "PAID"; item.settlementOption = "GATEWAY";
          return route.fulfill({ json: { message: "Gateway payment completed.", payment: { status: "PAID", outcome: "SUCCESS", transactionReference: "GATEWAY-REVIEW-1" } } });
        }
        if (match[2] === "receipt") return route.fulfill({ json: { receipt: { documentType: "PAYMENT_RECEIPT", title: "Extra-Hours Payment Receipt", requestId: item.requestId, student: { fullName: "Advising Reviewer", studentId: "70-10001" }, academicTerm: term, amount: 1600, paymentMethod: item.settlementOption, transactionReference: "WALLET-REVIEW-1", paidAt: "2026-11-10T10:00:00Z", settlementStatus: "PAID" } } });
      }
      unexpected.push(`${request.method()} ${path}`);
      return route.fulfill({ status: 404, json: { message: "No incoming-review fixture for this request." } });
    });
    return context;
  };
  const normalContext = await openContext("NORMAL");
  const normal = await normalContext.newPage();
  normal.setDefaultTimeout(12000);
  normal.on("pageerror", (error) => errors.push(error.message));
  await normal.clock.install({ time: new Date(baseTime) });
  activePage = normal;

  await check("Normal schedule recovers a failed and missing deadline through Retry and keeps explicit return navigation", async () => {
    await normal.goto(`${origin}/my/schedule`);
    await normal.getByRole("button", { name: "Retry deadline", exact: true }).waitFor();
    await normal.getByRole("alert").filter({ hasText: "Swap deadline temporarily unavailable." }).waitFor();
    assert.equal(await normal.getByRole("button", { name: "Submit swap request" }).isDisabled(), true);
    normalState.deadlineMode = "missing";
    await normal.getByRole("button", { name: "Retry deadline", exact: true }).click();
    await normal.getByRole("alert").filter({ hasText: "The swap deadline is unavailable." }).waitFor();
    normalState.deadlineMode = "valid";
    await normal.getByRole("button", { name: "Retry deadline", exact: true }).click();
    const swap = normal.getByRole("link", { name: /^Submit swap request/ });
    await swap.waitFor();
    assert.equal(await swap.getAttribute("href"), "/schedule/swap-groups");
    assert.equal(await normal.locator(".page-back-button").getAttribute("href"), "/home");
    await swap.click();
    await normal.getByRole("heading", { name: "Submit a whole-schedule swap request", exact: true }).waitFor();
    const back = normal.getByRole("link", { name: "My schedule", exact: true });
    assert.equal(await back.getAttribute("href"), "/my/schedule");
    await back.click();
    await normal.getByRole("heading", { name: "My weekly schedule", exact: true }).waitFor();
  });

  await check("Swap submission explains an empty choice, focuses it, and sends distinct template IDs for same-lecture tutorials", async () => {
    await normal.goto(`${origin}/schedule/swap-groups`);
    const submit = normal.getByRole("button", { name: "Submit swap request", exact: true });
    await submit.waitFor();
    assert.equal(await submit.isEnabled(), true);
    await submit.click();
    await normal.getByRole("alert").filter({ hasText: "Select at least one destination lecture" }).waitFor();
    const first = normal.getByRole("checkbox", { name: /Lecture 2.*Tutorial 2/ });
    const second = normal.getByRole("checkbox", { name: /Lecture 2.*Tutorial 3/ });
    assert.equal(await focused(first), true);
    assert.equal(normalState.writes.length, 0);
    await first.check(); await second.check();
    await submit.click();
    await normal.getByRole("status").filter({ hasText: "You already have an open request" }).waitFor();
    assert.deepEqual(normalState.writes, [{ desiredTemplateIds: [ids.firstTemplate, ids.secondTemplate] }]);
    assert.match(await normal.getByRole("status").filter({ hasText: "You already have an open request" }).textContent(), /Tutorial 2.*Tutorial 3/);
  });

  await check("Runtime swap expiry refreshes the active request, removes stale Open guidance and prevents submission", async () => {
    normalState.expired = true;
    const readsBefore = normalState.mineReads;
    await normal.clock.fastForward(61000);
    await normal.getByRole("status").filter({ hasText: "swap deadline has passed" }).waitFor();
    assert.equal(await normal.getByRole("status").filter({ hasText: "You already have an open request" }).count(), 0);
    assert.equal(await normal.getByRole("button", { name: "Submit swap request", exact: true }).isDisabled(), true);
    assert.ok(normalState.mineReads > readsBefore);
    assert.equal(normalState.writes.length, 1);
  });

  await check("Completed swap history shows the accepted destination and each viewer's actual received schedule", async () => {
    normalState.history = true;
    await normal.goto(`${origin}/schedule/swap-requests`);
    const cards = normal.locator(".swap-request-history");
    await cards.first().waitFor();
    assert.equal(await cards.count(), 3);
    const submitted = cards.nth(0);
    assert.match(await submitted.locator("h3").textContent(), /Lecture 1.*Tutorial 1.*Lecture 2.*Tutorial 2/);
    assert.doesNotMatch(await submitted.locator("h3").textContent(), /Lecture 3/);
    await submitted.getByText("Your schedule after completion: Lecture 2 · Tutorial 2", { exact: true }).waitFor();
    await submitted.getByRole("heading", { name: "Schedule selected and received · Lecture 2 · Tutorial 2", exact: true }).waitFor();
    await submitted.getByText("You selected this schedule, and the swap was completed with it.", { exact: true }).waitFor();
    await submitted.getByText("Lecture group 2", { exact: true }).waitFor();
    const completed = cards.nth(1);
    await completed.getByText("You completed this request.", { exact: true }).waitFor();
    await completed.getByText("Your schedule after completion: Lecture 4 · Tutorial 2", { exact: true }).waitFor();
    await completed.getByRole("heading", { name: "Schedule you received", exact: true }).waitFor();
    await completed.getByText("Lecture group 4", { exact: true }).waitFor();
    await cards.nth(2).getByRole("status").filter({ hasText: "This request expired" }).waitFor();
    assert.equal(await normal.getByRole("button", { name: "Withdraw request", exact: true }).count(), 0);
  });

  await check("Swap results and options remain usable in light, dark and mobile layouts", async () => {
    await noOverflow(normal);
    await normal.getByRole("button", { name: "Switch to dark mode", exact: true }).click();
    assert.equal(await normal.locator("html").getAttribute("data-theme"), "dark");
    await noOverflow(normal);
    await normal.screenshot({ path: fileURLToPath(new URL("swap-history-dark.png", captures)), fullPage: true });
    await normal.setViewportSize({ width: 390, height: 844 });
    await noOverflow(normal);
    await normal.screenshot({ path: fileURLToPath(new URL("swap-history-mobile.png", captures)), fullPage: true });
    await normal.goto(`${origin}/schedule/swap-groups`);
    await normal.getByRole("heading", { name: "Available groups for Swap", exact: true }).waitFor();
    await normal.locator(".group-card-header").first().click();
    await normal.getByRole("heading", { name: "Weekly Schedule", exact: true }).waitFor();
    await noOverflow(normal);
  });

  const advisingContext = await openContext("ADVISING");
  const page = await advisingContext.newPage();
  page.setDefaultTimeout(12000);
  page.on("pageerror", (error) => errors.push(error.message));
  activePage = page;
  const choiceCard = (code) => page.locator(".extra-hours-choice-card").filter({ hasText: code });
  const historyCard = (code) => page.locator("details.extra-hours-history-card").filter({ has: page.getByText(code, { exact: true }) });
  let expandedWallet;

  await check("Wallet 402 focuses the failure action, traps focus, and Escape returns through the payment dialog to its trigger", async () => {
    await page.goto(`${origin}/my/extra-hours-requests`);
    await choiceCard("UIW 101").getByRole("button", { name: "Pay now", exact: true }).waitFor();
    await historyCard("UIW 101").locator("summary").click();
    expandedWallet = await historyCard("UIW 101").elementHandle();
    await choiceCard("UIW 101").getByRole("button", { name: "Pay now", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Pay now", exact: true });
    await dialog.getByRole("button", { name: /^Wallet/ }).click();
    const failure = page.getByRole("alertdialog", { name: "Payment failed due to insufficient balance", exact: true });
    await failure.waitFor();
    const closeFailure = failure.getByRole("button", { name: "Close", exact: true });
    assert.equal(await focused(closeFailure), true);
    const overlay = await page.locator(".extra-hours-pay-window-backdrop").boundingBox();
    const viewport = page.viewportSize();
    assert.equal(overlay.x, 0);
    assert.equal(overlay.y, 0);
    assert.equal(overlay.width, viewport.width);
    assert.equal(overlay.height, viewport.height);
    const skip = await page.locator(".skip-link").boundingBox();
    assert.ok(skip.y + skip.height <= 0, "Unfocused skip link stays outside the viewport");
    await page.keyboard.press("Tab");
    assert.equal(await focused(closeFailure), true);
    await page.keyboard.press("Shift+Tab");
    assert.equal(await focused(closeFailure), true);
    await noOverflow(page);
    await page.screenshot({ path: fileURLToPath(new URL("wallet-failure-light.png", captures)), fullPage: true });
    await page.keyboard.press("Escape");
    await failure.waitFor({ state: "detached" });
    assert.equal(await focused(dialog.getByRole("button", { name: /^Wallet/ })), true);
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
    await settle(page);
    assert.equal(await focused(choiceCard("UIW 101").getByRole("button", { name: "Pay now", exact: true })), true);
    assert.deepEqual(paymentState.walletWrites, [{ method: "WALLET" }]);
  });

  await check("Wallet retry retains busy guards, then updates paid history in place without collapsing it", async () => {
    paymentState.walletFail = false;
    const release = gate("walletGate");
    await choiceCard("UIW 101").getByRole("button", { name: "Pay now", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Pay now", exact: true });
    await dialog.getByRole("button", { name: /^Wallet/ }).click();
    assert.equal(await dialog.getByRole("button", { name: /^Wallet/ }).isDisabled(), true);
    assert.equal(await dialog.getByRole("button", { name: /^Credit\/Debit/ }).isDisabled(), true);
    assert.equal(await dialog.getByRole("button", { name: "Close", exact: true }).isDisabled(), true);
    await page.keyboard.press("Escape");
    assert.equal(await dialog.isVisible(), true);
    release();
    await dialog.waitFor({ state: "detached" });
    await page.getByRole("status").filter({ hasText: "Wallet payment completed." }).waitFor();
    await historyCard("UIW 101").getByText("Paid", { exact: true }).first().waitFor();
    assert.equal(await expandedWallet.evaluate((node) => node.isConnected && node.open), true);
    await historyCard("UIW 101").getByText("Payment confirmed · Wallet", { exact: true }).waitFor();
    assert.equal(await choiceCard("UIW 101").count(), 0);
    assert.equal(paymentState.walletWrites.length, 2);
    await historyCard("UIW 101").getByRole("link", { name: "View payment receipt", exact: true }).click();
    await page.getByRole("heading", { name: "Extra-Hours Payment Receipt", exact: true }).first().waitFor();
    await page.getByText("WALLET-REVIEW-1", { exact: true }).waitFor();
    assert.equal(await page.getByRole("link", { name: "Request history", exact: true }).getAttribute("href"), "/my/extra-hours-requests");
  });

  await check("Successful gateway popup returns through coalesced focus/visibility reads and refreshes expanded history", async () => {
    await page.getByRole("link", { name: "Request history", exact: true }).click();
    await choiceCard("UIG 102").getByRole("button", { name: "Pay now", exact: true }).waitFor();
    await historyCard("UIG 102").locator("summary").click();
    const expandedGateway = await historyCard("UIG 102").elementHandle();
    await choiceCard("UIG 102").getByRole("button", { name: "Pay now", exact: true }).click();
    const opened = advisingContext.waitForEvent("page");
    await page.getByRole("dialog", { name: "Pay now", exact: true }).getByRole("button", { name: /^Credit\/Debit/ }).click();
    const checkout = await opened;
    checkout.setDefaultTimeout(12000);
    checkout.on("pageerror", (error) => errors.push(error.message));
    await checkout.waitForURL(`${origin}/my/extra-hours-payment/${ids.gateway}`);
    await checkout.getByLabel("Name on card").fill("Sandbox Reviewer");
    await checkout.getByLabel("Card number").fill("4111 1111 1111 1111");
    await checkout.getByLabel("Expiration date").fill("12/30");
    await checkout.getByLabel("CVV").fill("123");
    await checkout.getByRole("button", { name: /^Simulate payment/ }).click();
    await checkout.getByRole("heading", { name: "Sandbox payment succeeded", exact: true }).waitFor();
    assert.deepEqual(paymentState.gatewayBodies, [{ outcome: "SUCCESS" }]);
    for (const label of ["Name on card", "Card number", "Expiration date", "CVV"]) assert.equal(await checkout.getByLabel(label).count(), 0);
    const choiceBefore = paymentState.choiceReads;
    const historyBefore = paymentState.historyReads;
    const release = gate("choiceGate");
    const refreshStarted = page.waitForRequest((request) => new URL(request.url()).pathname === "/api/advising-students/me/extra-hours-requests");
    await page.evaluate(() => {
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
      window.dispatchEvent(new Event("focus"));
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await refreshStarted;
    await checkout.close();
    await page.evaluate(() => { window.dispatchEvent(new Event("focus")); document.dispatchEvent(new Event("visibilitychange")); });
    assert.equal(paymentState.choiceReads, choiceBefore + 1);
    release();
    await page.getByRole("dialog", { name: "Pay now", exact: true }).waitFor({ state: "detached" });
    await historyCard("UIG 102").getByText("Payment confirmed · Payment gateway", { exact: true }).waitFor();
    assert.equal(await expandedGateway.evaluate((node) => node.isConnected && node.open), true);
    assert.equal(paymentState.historyReads, historyBefore + 1);
    assert.equal(await choiceCard("UIG 102").count(), 0);
    await historyCard("UIG 102").getByRole("link", { name: "View payment receipt", exact: true }).waitFor();
    assert.equal(await page.evaluate(() => location.pathname), "/my/extra-hours-requests");
  });

  await check("Payment failure and retry controls fit dark and mobile layouts", async () => {
    paymentById(ids.gateway).settlementStatus = "AWAITING_PAYMENT_CHOICE";
    paymentById(ids.gateway).settlementIntent = "PAY_NOW";
    await page.reload();
    await page.getByRole("button", { name: "Switch to dark mode", exact: true }).click();
    await choiceCard("UIG 102").getByRole("button", { name: "Pay now", exact: true }).click();
    await noOverflow(page);
    await page.screenshot({ path: fileURLToPath(new URL("payment-dialog-dark.png", captures)), fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    paymentState.walletFail = true;
    const dialog = page.getByRole("dialog", { name: "Pay now", exact: true });
    await dialog.getByRole("button", { name: /^Wallet/ }).click();
    const failure = page.getByRole("alertdialog", { name: "Payment failed due to insufficient balance", exact: true });
    await failure.waitFor();
    await noOverflow(page);
    const colors = await failure.locator("h3").evaluate((heading) => [getComputedStyle(heading).color, getComputedStyle(heading.parentElement).backgroundColor]);
    const luminance = (color) => color.match(/[\d.]+/g).slice(0, 3).map(Number).map((value) => {
      const channel = value / 255;
      return channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4;
    }).reduce((sum, value, index) => sum + value * [.2126, .7152, .0722][index], 0);
    const values = colors.map(luminance).sort((a, b) => b - a);
    assert.ok((values[0] + .05) / (values[1] + .05) >= 4.5, "Dark-mode payment error text meets normal-text contrast");
    const bounds = await failure.boundingBox();
    assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= 391);
    await page.screenshot({ path: fileURLToPath(new URL("wallet-failure-mobile-dark.png", captures)), fullPage: true });
    await failure.getByRole("button", { name: "Close", exact: true }).click();
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
  });

  await check("No unexpected API requests or unhandled browser errors", async () => {
    assert.deepEqual(unexpected, []);
    assert.deepEqual(errors, []);
  });
  await writeFile(evidence, JSON.stringify({ passed: results.length, results, normalWrites: normalState.writes, gatewayBodies: paymentState.gatewayBodies, api: "isolated fixtures", database: "not used", screenshots: fileURLToPath(captures) }, null, 2));
  console.log(`${results.length} incoming review UI checks passed.`);
  await Promise.all([normalContext.close(), advisingContext.close()]);
} finally {
  releases.forEach((release) => release());
  await browser?.close();
  await vite.close();
}
