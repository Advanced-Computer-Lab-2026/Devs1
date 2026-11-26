import assert from "node:assert/strict";
import { createServer } from "vite";
import { chromium } from "playwright";

const vite = await createServer({ logLevel: "error", server: { host: "127.0.0.1", port: 0 } });
await vite.listen();
const browser = await chromium.launch({ channel: "msedge", headless: true });
try {
  const origin = `http://127.0.0.1:${vite.httpServer.address().port}`;
  for (const status of ["READY_FOR_STUDENT_REVIEW", "PROCESSED", "DRAFT", "NOT_STARTED", "CHANGE_REQUEST_PENDING", "PENDING_APPROVAL", "AWAITING_PAYMENT_CHOICE", "DEFERRED_TO_NEXT_INSTALLMENT", "READY_TO_PROCESS", "REOPENED", null, "error"]) {
    const page = await browser.newPage({ viewport: { width: status === "PROCESSED" ? 390 : 1440, height: 900 } });
    const errors = []; page.on("pageerror", error => errors.push(error.message));
    await page.addInitScript(() => {
      localStorage.setItem("gucToken", "fixture");
      localStorage.setItem("gucUser", JSON.stringify({ id: "u1", role: "STUDENT", studentType: "ADVISING", fullName: "Test Student" }));
    });
    let release; const gate = new Promise(resolve => { release = resolve; });
    await page.route("https://fonts.googleapis.com/**", r => r.fulfill({ body: "", contentType: "text/css" }));
    await page.route("http://localhost:5000/api/**", async route => {
      const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
      if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
      assert.equal(route.request().method(), "GET");
      if (route.request().url().includes("/schedules/")) {
        await gate;
        return route.fulfill({ headers, status: status === "error" ? 503 : status === null ? 404 : 200, json: { status, type: "ADVISING" } });
      }
      return route.fulfill({ headers, json: { requests: [{ id: "r1", course: { code: "CSEN 501", name: "Database Systems" }, componentType: "LECTURE", status: "PENDING", submittedAt: "2026-11-20T10:00:00Z", currentSlot: { groupNumber: 1, day: "SUNDAY", startTime: "08:15", endTime: "09:45", room: "H1" } }] } });
    });
    try {
      await page.goto(origin + "/my/slot-change-requests");
      await page.getByRole("heading", { name: "CSEN 501", exact: true }).waitFor();
      const action = page.getByRole("link", { name: "Request a slot change from my schedule", exact: true });
      assert.equal(await action.count(), 0, "No premature action while schedule status is unknown");
      release();
      if (status === "READY_FOR_STUDENT_REVIEW") {
        await action.waitFor();
        assert.equal(await action.getAttribute("href"), "/my/schedule");
      } else {
        await page.getByText(status === "error" ? "Unable to check your schedule status. Reload this page to try again." : "Your schedule must be ready for student review before you can submit a new slot-change request.", { exact: true }).waitFor();
        assert.equal(await action.count(), 0);
      }
      assert(await page.getByRole("button", { name: "Withdraw request", exact: true }).isEnabled(), "Existing requests and withdrawal stay available");
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      assert.deepEqual(errors, []);
      console.log(`PASS ${status ?? "no current schedule"}: correct navigation/message; existing request retained`);
    } finally { release(); await page.close(); }
  }
} finally { await browser.close(); await vite.close(); }
