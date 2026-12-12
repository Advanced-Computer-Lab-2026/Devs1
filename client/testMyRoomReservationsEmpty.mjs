import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright";
import { createServer } from "vite";

const server = await createServer({ server: { host: "127.0.0.1", port: 0 } });
await server.listen();
let browser;
try {
  browser = await chromium.launch({ channel: "msedge", headless: true });
  const page = await browser.newPage();
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => {
    localStorage.setItem("gucToken", "fixture");
    localStorage.setItem("gucUser", JSON.stringify({ id: "fixture", role: "STUDENT", studentType: "ADVISING", fullName: "Test Student" }));
  });
  let fail = false;
  let populated = false;
  let release;
  let gate = Promise.resolve();
  await page.route(/fonts\.(googleapis|gstatic)\.com/, (route) => route.fulfill({ body: "" }));
  await page.route("http://localhost:5000/**", async (route) => {
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (route.request().url().includes("/room-reservations/my")) {
      await gate;
      return route.fulfill({ headers, status: fail ? 503 : 200, json: fail ? { message: "Unable to load reservations." } : {
        total: populated ? 1 : 0, page: 1, limit: 25,
        reservations: populated ? [{ _id: "reservation", room: { code: "B2.101", roomType: "CLASSROOM" }, date: "2026-12-10", firstSlot: 1, lastSlot: 2, attendeeCount: 4, purpose: "Study session", status: "PENDING" }] : [],
      } });
    }
    return route.fulfill({ headers, json: { notifications: [], unreadCount: 0 } });
  });
  const url = `http://127.0.0.1:${server.httpServer.address().port}/my/room-reservations`;
  for (const studentType of ["ADVISING", "NORMAL"]) {
  await page.addInitScript((type) => {
    const user = JSON.parse(localStorage.getItem("gucUser"));
    localStorage.setItem("gucUser", JSON.stringify({ ...user, studentType: type }));
  }, studentType);
  for (const width of [1920, 1440, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(url);
    await page.getByRole("heading", { name: "No room reservations yet" }).waitFor();
    assert.equal(await page.getByRole("columnheader").count(), 7);
    const action = page.locator(".room-reservations-empty").getByRole("link", { name: "Find a Room" });
    assert.equal(await action.getAttribute("href"), "/rooms");
    await action.focus();
    assert(await action.evaluate((element) => element === document.activeElement));
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    const box = await action.boundingBox();
    assert(box.x >= 0 && box.x + box.width <= width);
    assert(await page.locator(".room-reservations-empty p").evaluate((element) => element.scrollWidth <= element.clientWidth + 1));
    const heading = await page.locator("#advisor-directory-heading").boundingBox();
    assert(heading.x >= 0 && heading.x + heading.width <= width, `${studentType} ${width}: title fits`);
    if (studentType === "NORMAL") {
      const links = await page.getByRole("navigation", { name: "Student pages" }).getByRole("link").all();
      assert.equal(links.length, 3);
      for (const link of links) {
        assert(await link.evaluate((element) => element.scrollWidth <= element.clientWidth + 1), `${width}: navigation label fits`);
      }
    }
    await page.screenshot({ path: path.join(os.tmpdir(), `room-reservations-empty-${studentType}-${width}.png`), fullPage: true });
  }
  }
  await page.getByRole("button", { name: "Open filters" }).click();
  await page.getByLabel("Status", { exact: true }).selectOption("APPROVED");
  await page.getByRole("button", { name: "Apply filters" }).click();
  await page.getByRole("heading", { name: "No reservations match your filters" }).waitFor();
  await page.locator(".room-reservations-empty").getByRole("button", { name: "Reset filters" }).click();
  await page.getByRole("heading", { name: "No room reservations yet" }).waitFor();
  assert.equal(await page.getByLabel("Status", { exact: true }).inputValue(), "");
  fail = true;
  await page.reload();
  await page.getByRole("alert").waitFor();
  assert.equal(await page.locator(".room-reservations-empty").count(), 0);
  fail = false;
  await page.getByRole("button", { name: "Retry", exact: true }).click();
  await page.getByRole("heading", { name: "No room reservations yet" }).waitFor();
  gate = new Promise((resolve) => { release = resolve; });
  await page.reload();
  await page.getByText("Loading reservations...", { exact: true }).waitFor();
  assert.equal(await page.locator(".room-reservations-empty").count(), 0);
  populated = true;
  release();
  await page.getByRole("cell", { name: "Study session" }).waitFor();
  await page.getByRole("button", { name: "Cancel reservation for B2.101" }).click();
  await page.getByRole("dialog").waitFor();
  await page.getByRole("button", { name: "Keep request" }).click();
  assert.deepEqual(errors, []);
  console.log("PASS: desktop/mobile empty layout, table headings, keyboard action, filtered state/reset, error/retry, loading, populated table and cancellation dialog (mocked APIs).");
} finally {
  await browser?.close();
  await server.close();
}
