import assert from "node:assert/strict";
import { checkPaginationLayout } from "./paginationLayoutChecks.mjs";
import { createServer } from "vite";
import { chromium } from "playwright";
import { openStudentPaymentsPage } from "./studentPaymentsNavigation.mjs";

const server = await createServer({ server: { host: "127.0.0.1", port: 0 }, logLevel: "error" });
await server.listen();
let browser;
const id = (index) => `64a${String(index).padStart(21, "0")}`;
const records = Array.from({ length: 32 }, (_, index) => ({
  requestId: id(index), academicTerm: { season: "WINTER", academicYear: "2026/2027" },
  submittedAt: "2026-10-01T08:00:00.000Z", requestStatus: "OPEN", requestStatusLabel: "Open",
  requestedItems: [{ courseId: "course1", code: `CSEN ${901 + index}`, name: "Distributed Systems", requestedHours: 2, pricePerHour: 800, subtotal: 1600 }],
  totalRequestedHours: 2, totalCost: 1600,
  decision: { status: index < 5 ? "APPROVED" : "PENDING", label: index < 5 ? "Approved" : "Awaiting Coordinator Decision", actorRole: "COORDINATOR", actor: "Test Coordinator", note: "Reviewed and recorded.", date: "2026-10-02T09:00:00.000Z" },
  settlement: { status: index < 2 ? "AWAITING_PAYMENT_CHOICE" : index === 2 ? "FAILED" : index === 3 ? "PAID" : index === 4 ? "DEFERRED_TO_NEXT_INSTALLMENT" : "NONE", label: index < 2 ? "Awaiting Payment Choice" : index === 2 ? "Failed" : index === 3 ? "Paid" : index === 4 ? "Deferred to Next Installment" : "Awaiting Coordinator Decision" },
  statusHistory: [{ type: "SUBMITTED", label: "Submitted to Coordinator", date: "2026-10-01T08:00:00.000Z" }],
  receiptType: index === 3 ? "PAYMENT_RECEIPT" : index === 4 ? "DEFERRED_PAYMENT_CONFIRMATION" : null,
}));
const choice = (record) => ({
  ...record, decidedAt: record.decision.date, decisionNote: record.decision.note,
  settlementStatus: record.settlement.status, settlementIntent: record.intent || (record.requestId === id(2) ? "PAY_NOW" : null),
  settlementOption: record.requestId === id(2) ? "GATEWAY" : null,
  lastPaymentAttempt: record.lastPaymentAttempt || (record.requestId === id(2) ? { method: "GATEWAY", status: "FAILED" } : null),
});
let mode = "success";
let paymentFailure = false;
const writes = [];
try {
  browser = await chromium.launch({ channel: "msedge", headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => {
    localStorage.setItem("gucToken", "isolated-test");
    localStorage.setItem("gucUser", JSON.stringify({ id: "student1", role: "STUDENT", studentType: "ADVISING", fullName: "Test Student" }));
  });
  await page.route("http://localhost:5000/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PATCH,OPTIONS" };
    const reply = (json, status = 200) => route.fulfill({ status, headers, json });
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (path === "/api/notifications") return reply({ notifications: [] });
    if (path === "/api/academic-terms/active") return reply({ term: { season: "WINTER", academicYear: "2026/2027" } });
    if (path === "/api/schedules/me/current") return reply({ status: "NOT_STARTED", courses: [], weeklyActivities: [], registeredCreditHours: 0 });
    if (path.endsWith("/history")) return mode === "error" || mode === "fallback" ? reply({ message: "History unavailable" }, 500) : reply({ requests: mode === "empty" ? [] : records });
    if (path.endsWith("/me/extra-hours-requests")) return reply({ requests: ["empty", "error"].includes(mode) ? [] : records.slice(0, 3).filter((record) => ["AWAITING_PAYMENT_CHOICE", "FAILED"].includes(record.settlement.status)).map(choice) });
    const record = records.find((item) => path.includes(item.requestId));
    if (record && request.method() !== "GET") {
      const body = request.postData() ? request.postDataJSON() : null;
      writes.push({ path, body });
      if (path.endsWith("/settlement-choice")) { record.intent = body.settlementIntent; return reply({ request: choice(record), message: "Choice saved" }); }
      if (path.endsWith("/payment")) {
        if (paymentFailure) return reply({ message: "Insufficient balance" }, 402);
        record.settlement = { status: "PAID", label: "Paid" }; record.receiptType = "PAYMENT_RECEIPT";
        return reply({ message: "Payment completed" });
      }
      if (path.endsWith("/deferred-charge/confirm")) {
        record.settlement = { status: "DEFERRED_TO_NEXT_INSTALLMENT", label: "Deferred to Next Installment" }; record.receiptType = "DEFERRED_PAYMENT_CONFIRMATION";
        return reply({ deferredCharge: { amount: 1600, installment: { reference: "INST-1", dueDate: "2026-12-01" } } });
      }
    }
    return reply({ message: "Unexpected test endpoint" }, 404);
  });
  const url = `http://127.0.0.1:${server.httpServer.address().port}/my/extra-hours-requests`;
  const row = (index) => page.locator(`tr[data-request-id="${id(index)}"]`);
  const open = async (index) => { await row(index).click(); await page.getByRole("dialog", { name: "Extra-hours request details", exact: true }).waitFor(); };
  const close = () => page.getByRole("button", { name: "Close details", exact: true }).click();
  await openStudentPaymentsPage(page, `http://127.0.0.1:${server.httpServer.address().port}`, "Extra-Hours Requests", "/my/extra-hours-requests");
  await row(0).waitFor();
  assert.equal(await page.locator("tr[data-request-id]").count(), 10);
  assert.equal(await page.locator(".extra-hours-history-card").count(), 0);
  assert.deepEqual(await page.getByRole("columnheader").allTextContents(), ["Academic term", "Submitted", "Courses", "Hours", "Total cost", "Decision", "Settlement", "Receipt"]);
  assert.equal(await page.getByRole('button', { name: 'View details', exact: true }).count(), 0);
  assert.equal(await row(0).getByRole('link').count(), 0);
  assert.equal(await row(3).getByRole('link', { name: 'Payment receipt', exact: true }).getAttribute('href'), `/my/extra-hours-requests/${id(3)}/receipt`);
  assert.equal(await row(4).getByRole('link', { name: 'Confirmation', exact: true }).getAttribute('href'), `/my/extra-hours-requests/${id(4)}/receipt`);
  const receipt = row(3).getByRole('link', { name: 'Payment receipt', exact: true });
  const receiptStyle = await receipt.evaluate((element) => {
    const style = getComputedStyle(element);
    return { background: style.backgroundColor, border: style.borderRightColor, color: style.color, transition: style.transitionProperty };
  });
  assert.equal(receiptStyle.background, 'rgb(255, 255, 255)');
  assert.equal(receiptStyle.border, 'rgb(8, 127, 140)');
  assert.equal(receiptStyle.color, 'rgb(8, 127, 140)');
  assert(receiptStyle.transition.includes('background-color'));
  assert.equal(await page.getByRole('link', { name: 'Payment history', exact: true }).evaluate((element) => getComputedStyle(element).backgroundColor), 'rgb(8, 127, 140)');
  const receiptBounds = await receipt.boundingBox();
  await page.mouse.move(receiptBounds.x + receiptBounds.width / 2, receiptBounds.y + receiptBounds.height / 2);
  await page.waitForTimeout(250);
  assert.equal(await receipt.evaluate((element) => getComputedStyle(element).backgroundColor), 'rgb(8, 127, 140)');
  assert.equal(await receipt.evaluate((element) => getComputedStyle(element).color), 'rgb(255, 255, 255)');
  await page.mouse.move(0, 0);
  await page.waitForTimeout(250);
  assert.equal(await receipt.evaluate((element) => getComputedStyle(element).backgroundColor), 'rgb(255, 255, 255)');
  console.log('PASS payment receipt label, white/teal outline and animated teal hover state');
  await row(0).focus(); await page.keyboard.press("Enter");
  const scrollbarStyles = await page.evaluate(() => {
    const read = (element) => ({
      width: getComputedStyle(element, "::-webkit-scrollbar").width,
      height: getComputedStyle(element, "::-webkit-scrollbar").height,
      thumb: getComputedStyle(element, "::-webkit-scrollbar-thumb").backgroundColor,
      radius: getComputedStyle(element, "::-webkit-scrollbar-thumb").borderRadius,
      buttons: getComputedStyle(element, "::-webkit-scrollbar-button").display,
      track: getComputedStyle(element, "::-webkit-scrollbar-track").margin,
      nativeWidth: getComputedStyle(element).scrollbarWidth,
    });
    return [read(document.querySelector('.advisor-plans-table-wrap')), read(document.querySelector('dialog'))];
  });
  const [{ width: tableWidth, height: tableHeight, ...tableSkin }, { width: modalWidth, height: modalHeight, ...modalSkin }] = scrollbarStyles;
  assert.deepEqual(tableSkin, modalSkin);
  assert.equal(tableWidth, "14px");
  assert.equal(tableHeight, "14px");
  assert.equal(modalWidth, "6px");
  assert.equal(modalHeight, "6px");
  assert.equal(await page.locator('.advisor-plans-table-wrap').evaluate((element) => getComputedStyle(element, '::-webkit-scrollbar-thumb').borderRightWidth), "4px");
  assert.equal(scrollbarStyles[0].radius, "999px");
  assert.equal(scrollbarStyles[0].buttons, "none");
  assert.equal(scrollbarStyles[0].nativeWidth, "auto");
  console.log("PASS shared course-offerings scrollbar skin on the request table and details modal");
  await page.getByRole("heading", { name: "Decision and status history" }).waitFor();
  await page.getByText("Price Per Hour: EGP 800", { exact: true }).waitFor();
  await page.keyboard.press("Escape");
  assert(await row(0).evaluate((element) => element === document.activeElement));
  console.log("PASS summary columns, keyboard row opening, complete details, Escape and focus restoration");

  await page.getByRole("button", { name: "Next", exact: true }).click();
  assert.equal(await row(10).count(), 1);
  await page.getByLabel("Rows per page").selectOption("50");
  assert.equal(await page.locator("tr[data-request-id]").count(), 32);
  const scroll = page.getByRole("group", { name: "Extra-hours requests table" });
  const headerTop = await page.getByRole("columnheader").first().evaluate((element) => element.getBoundingClientRect().top);
  await scroll.evaluate((element) => { element.scrollTop = 400; });
  assert(Math.abs(await page.getByRole("columnheader").first().evaluate((element) => element.getBoundingClientRect().top) - headerTop) < 2);
  assert(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight));
  await scroll.evaluate((element) => { element.scrollTop = 0; });
  console.log("PASS pagination, row counts, table-only scrolling and sticky header");
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await checkPaginationLayout(page, page.locator(".offering-pagination"));
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  if (process.argv.includes("--screenshots")) await page.screenshot({ path: "../.tmp-extra-hours-table.png" });

  await open(0);
  if (process.argv.includes("--screenshots")) await page.screenshot({ path: "../.tmp-extra-hours-modal.png" });
  await page.getByRole("button", { name: "Pay now", exact: true }).click();
  await page.getByRole("dialog", { name: "Pay now", exact: true }).waitFor();
  paymentFailure = true;
  await page.getByRole("button", { name: /^Wallet/ }).click();
  await page.getByRole("heading", { name: "Payment failed due to insufficient balance" }).waitFor();
  await page.getByRole("alertdialog").getByRole("button", { name: "Close", exact: true }).click();
  paymentFailure = false;
  await page.getByRole("button", { name: /^Wallet/ }).click();
  await page.getByRole("link", { name: "View payment receipt", exact: true }).waitFor();
  assert.deepEqual(writes.find((write) => write.path.endsWith("/payment")).body, { method: "WALLET" });
  await close();
  await row(0).getByText("Paid", { exact: true }).waitFor();
  console.log("PASS payment choice, wallet failure and retry, refreshed paid status and receipt link");

  await open(1);
  await page.getByRole("button", { name: "Add to next university installment", exact: true }).click();
  await page.getByRole("button", { name: "Confirm EGP 1,600 on next installment", exact: true }).click();
  await page.getByRole("link", { name: "View deferred-payment confirmation", exact: true }).waitFor();
  await close();
  await row(1).getByText("Deferred to Next Installment", { exact: true }).waitFor();
  console.log("PASS installment preference, explicit confirmation, refreshed deferred status and confirmation link");

  await open(2);
  await page.getByRole("button", { name: "Retry Stripe test payment", exact: true }).click();
  await page.waitForURL(`**/my/extra-hours-payment/${id(2)}`);
  records[2].settlement = { status: "AWAITING_PAYMENT_CHOICE", label: "Awaiting Payment Choice" };
  records[2].lastPaymentAttempt = { method: "GATEWAY", status: "PENDING" };
  await page.goto(url);
  await open(2);
  await page.getByRole("button", { name: "Continue Stripe test payment", exact: true }).click();
  await page.waitForURL(`**/my/extra-hours-payment/${id(2)}`);
  records[2].settlement = { status: "FAILED", label: "Failed" };
  delete records[2].lastPaymentAttempt;
  await page.goto(url);
  await row(2).waitFor();
  console.log("PASS failed and pending Stripe payments navigate to the request's checkout in the same tab");

  for (const [width, height] of [[1280, 600], [768, 600], [390, 844]]) {
    await page.setViewportSize({ width, height });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await open(3);
    const bounds = await page.locator("dialog").boundingBox(); assert(bounds.width <= width && bounds.height <= height);
    await page.getByRole("link", { name: "View payment receipt", exact: true }).waitFor();
    await close();
  }
  console.log("PASS desktop/tablet/mobile table containment and scrollable detail dialog");

  mode = "fallback"; await page.goto(url);
  await page.getByText("History unavailable", { exact: false }).waitFor();
  await open(2); await page.getByRole("button", { name: "Retry Stripe test payment", exact: true }).waitFor(); await close();
  mode = "success"; await page.getByRole("button", { name: "Retry", exact: true }).click(); await row(3).waitFor();
  mode = "empty"; await page.reload(); await page.getByText("No extra-hours requests have been submitted.", { exact: true }).waitFor();
  assert.equal(await page.getByRole("table").count(), 0);
  mode = "error"; await page.reload(); await page.getByRole("alert").waitFor();
  mode = "success"; await page.getByRole("button", { name: "Retry", exact: true }).click(); await row(3).waitFor();
  assert.deepEqual(errors, []);
  console.log("PASS empty state, history failure, actionable fallback, retry and no runtime errors");
} finally { await browser?.close(); await server.close(); }
