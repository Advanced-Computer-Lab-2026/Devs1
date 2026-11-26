import assert from "node:assert/strict";
import { createServer } from "vite";
import { chromium } from "playwright";
import { openStudentPaymentsPage } from "./studentPaymentsNavigation.mjs";

const vite = await createServer({ logLevel: "error", server: { host: "127.0.0.1", port: 0 } });
await vite.listen();
const browser = await chromium.launch({ channel: "msedge", headless: true });
try {
  const page = await browser.newPage();
  const errors = [], calls = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.addInitScript(() => {
    localStorage.setItem("gucToken", "fixture");
    localStorage.setItem("gucUser", JSON.stringify({ id: "student1", role: "STUDENT", studentType: "ADVISING", fullName: "Test Student" }));
  });
  const term = { season: "WINTER", academicYear: "2026/2027" };
  const wallet = { student: { fullName: "Test Student", studentId: "61-00001", major: "CS", currentSemester: 5 }, walletBalance: 1000,
    totals: { totalCredits: 1500, totalDebits: 500, transactionCount: 2 },
    transactions: [
      { id: "debit", type: "PAYMENT_DEBIT", amount: 500, balanceAfterTransaction: 1000, transactionDate: "2026-11-22T10:00:00Z", reference: "PAY-001", description: "Extra-hours payment" },
      { id: "refund", type: "REFUND_CREDIT", amount: 1500, balanceAfterTransaction: 1500, transactionDate: "2026-11-21T10:00:00Z", reference: "REF-001", description: "Extra-hours refund" },
    ] };
  const record = (id, status, settlementOption, amount) => ({ id, status, settlementOption, amount, recordType: "CHARGE",
    date: "2026-11-22T10:00:00Z", reference: id, relatedRequest: { id: "request1", academicTerm: term } });
  const history = { payments: [record("PAY-001", "PAID", "WALLET", 500), { ...record("REF-001", "REFUNDED", "WALLET", 1500), recordType: "REFUND" }],
    deferredCharges: [record("INST-001", "OUTSTANDING", "DEFERRED", 1600), record("INST-002", "REMOVED", "DEFERRED", 800)] };
  let paymentError = false;
  await page.route("https://fonts.googleapis.com/**", route => route.fulfill({ contentType: "text/css", body: "" }));
  await page.route("http://localhost:5000/api/**", async route => {
    const req = route.request(), path = new URL(req.url()).pathname;
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    assert.equal(req.method(), "GET", "No real payment writes"); calls.push(path);
    if (path.endsWith("/payment-history") && paymentError) return route.fulfill({ status: 503, headers, json: { message: "Payment history unavailable" } });
    const json = path.endsWith("/wallet") ? wallet : path.endsWith("/payment-history") ? history
      : path.includes("extra-hours-requests") ? { requests: [] }
        : path.includes("/schedules/") ? { courses: [], weeklyActivities: [], status: "NOT_STARTED", registeredCreditHours: 0 }
          : path.includes("academic-terms") ? { term } : { notifications: [] };
    await route.fulfill({ headers, json });
  });
  const origin = `http://127.0.0.1:${vite.httpServer.address().port}`;
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    await page.setViewportSize({ width, height });
    await openStudentPaymentsPage(page, origin, "My Wallet", "/my/wallet");
    await page.getByRole("heading", { name: "Wallet transaction history", exact: true }).waitFor();
    await page.getByRole("region", { name: "Wallet summary", exact: true }).getByText("EGP 1,000.00", { exact: true }).waitFor();
    assert.equal(await page.getByRole("region", { name: "Wallet transactions", exact: true }).locator("tbody tr").count(), 2);
    await page.getByRole("cell", { name: "Refund credit", exact: true }).waitFor();
    await page.getByRole("cell", { name: "Payment debit", exact: true }).waitFor();
    await page.getByRole("button", { name: "Summary", exact: true }).click();
    assert.equal(await page.locator("#wallet-summary").getAttribute("aria-hidden"), "true");
    await page.getByRole("button", { name: "Summary", exact: true }).click();
    await page.getByRole("link", { name: "View payment history", exact: true }).click();
    await page.waitForURL(`${origin}/my/payment-history`);
    await page.getByRole("cell", { name: "PAY-001", exact: true }).waitFor();
    await openStudentPaymentsPage(page, origin, "Payments & Deferred Charges", "/my/payment-history");
    await page.getByRole("cell", { name: "Paid", exact: true }).waitFor();
    await page.getByRole("cell", { name: "Refunded", exact: true }).waitFor();
    await page.getByRole("tab", { name: /Deferred charges/ }).click();
    await page.getByRole("cell", { name: "Outstanding", exact: true }).waitFor();
    await page.getByRole("cell", { name: "Removed", exact: true }).waitFor();
    await page.getByRole("tab", { name: /Deferred charges/ }).focus(); await page.keyboard.press("ArrowLeft");
    await page.getByRole("cell", { name: "Paid", exact: true }).waitFor();
    await page.getByRole("link", { name: "My wallet", exact: true }).click();
    await page.waitForURL(`${origin}/my/wallet`);
    await page.getByRole("heading", { name: "Wallet transaction history", exact: true }).waitFor();
    await openStudentPaymentsPage(page, origin, "Extra-Hours Requests", "/my/extra-hours-requests");
    await page.getByText("No extra-hours requests have been submitted.", { exact: true }).waitFor();
    await page.getByRole("link", { name: "Payment history", exact: true }).click();
    await page.waitForURL(`${origin}/my/payment-history`);
    await page.getByRole("cell", { name: "Paid", exact: true }).waitFor();
    await page.getByRole("link", { name: "Request history", exact: true }).click();
    await page.waitForURL(`${origin}/my/extra-hours-requests/history`);
    await page.getByRole("heading", { name: "Requests", exact: true }).waitFor();
    assert.equal(await page.getByRole("alert").count(), 0);
    console.log(`PASS ${width}px navbar: wallet balances/transactions/summary, payment and deferred tabs/keyboard, cross-page history navigation`);
  }
  paymentError = true;
  await openStudentPaymentsPage(page, origin, "Payments & Deferred Charges", "/my/payment-history");
  await page.getByRole("alert").waitFor(); paymentError = false;
  await page.getByRole("button", { name: "Try again", exact: true }).click();
  await page.getByRole("cell", { name: "Paid", exact: true }).waitFor();
  for (const endpoint of ["/wallet", "/payment-history", "/extra-hours-requests/history", "/extra-hours-requests"]) assert(calls.some(path => path.endsWith(endpoint)), endpoint);
  assert.deepEqual(errors, []);
  console.log("PASS correct destination APIs, recoverable errors, no real writes or runtime errors");
} finally { await browser.close(); await vite.close(); }
