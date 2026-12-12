import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { chromium } from "playwright";
import { createServer } from "vite";

export async function runRoomUiTests({ origin, users, date }) {
  const root = path.dirname(fileURLToPath(import.meta.url));
  const screenshots = path.resolve(root, "../docs/testing/rooms-screenshots");
  await mkdir(screenshots, { recursive: true });
  const vite = await createServer({ root, server: { port: 0, host: "127.0.0.1" } });
  await vite.listen();
  const base = `http://127.0.0.1:${vite.httpServer.address().port}`;
  let browser;
  try {
    browser = await chromium.launch({ channel: "msedge", headless: true });
    const pageErrors = [];
    const makePage = async (role) => {
      const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
      await context.addInitScript((user) => {
        localStorage.setItem("gucUser", JSON.stringify(user));
        localStorage.setItem("gucToken", user.token);
      }, { ...users[role], fullName: "Room Test User", studentType: role === "normal" ? "NORMAL" : "ADVISING" });
      await context.route("http://localhost:5000/**", async (route) => {
        const cors = { "access-control-allow-origin": base, "access-control-allow-methods": "GET,POST,PATCH,OPTIONS", "access-control-allow-headers": "Content-Type,Authorization" };
        if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
        const url = new URL(route.request().url());
        const response = await route.fetch({ url: `${origin}${url.pathname}${url.search}` });
        await route.fulfill({ response, headers: { ...response.headers(), ...cors } });
      });
      await context.route(/fonts\.(googleapis|gstatic)\.com/, (route) => route.fulfill({ status: 200, body: "" }));
      const page = await context.newPage();
      page.on("pageerror", (error) => pageErrors.push(error.message));
      return page;
    };
    const search = async (page) => {
      await page.goto(`${base}/rooms`);
      await page.getByRole("button", { name: "Open filters" }).click();
      await page.getByRole("textbox", { name: "Date", exact: true }).fill(date.split("-").reverse().join("/"));
      await page.getByLabel("Building", { exact: true }).selectOption("B");
      await page.getByLabel("Section", { exact: true }).selectOption("2");
      await page.getByLabel("Floor", { exact: true }).selectOption("2");
      await page.getByRole("button", { name: "Find free rooms" }).click();
      await page.getByRole("region", { name: "Available rooms" }).waitFor();
    };
    const student = await makePage("student1");
    await student.goto(`${base}/my/room-reservations`);
    const emptyBox = student.locator(".room-reservations-empty");
    await emptyBox.getByRole("heading", { name: "No room reservations yet" }).waitFor();
    const centering = await student.evaluate(() => {
      const cell = document.querySelector(".room-reservations-empty-cell").getBoundingClientRect();
      const box = document.querySelector(".room-reservations-empty").getBoundingClientRect();
      return Math.abs((cell.left + cell.width / 2) - (box.left + box.width / 2));
    });
    assert(centering <= 2, `Expected centered empty state, horizontal offset was ${centering}px`);
    await student.screenshot({ path: path.join(screenshots, "my-reservations-empty-desktop.png"), fullPage: true });
    await emptyBox.getByRole("link", { name: "Find a Room" }).click();
    await student.getByRole("cell", { name: "B2.101", exact: true }).waitFor();
    await student.getByRole("button", { name: "Open filters" }).click();
    await student.getByRole("textbox", { name: "Date", exact: true }).fill(date.split("-").reverse().join("/"));
    await student.getByLabel("Building", { exact: true }).selectOption("B");
    await student.getByLabel("Section", { exact: true }).selectOption("2");
    await student.getByLabel("Floor", { exact: true }).selectOption("2");
    await student.getByRole("button", { name: "Find free rooms" }).click();
    await student.getByRole("cell", { name: "B2.202", exact: true }).waitFor();
    assert.equal(await student.getByRole("link", { name: "Manage rooms" }).count(), 0);
    await student.screenshot({ path: path.join(screenshots, "search-desktop.png"), fullPage: true });
    await student.getByRole("button", { name: "Search by room name", exact: true }).click();
    const roomSearchInput = student.getByRole("searchbox", { name: "Search by room name" });
    await roomSearchInput.fill("B2.202");
    await roomSearchInput.press("Enter");
    await student.getByText("1 rooms available").waitFor();
    await student.getByRole("cell", { name: "B2.202", exact: true }).waitFor();
    await roomSearchInput.fill("");
    await student.getByRole("cell", { name: "B2.201", exact: true }).waitFor();
    await student.getByRole("button", { name: "Close search by room name", exact: true }).click();
    console.log("PASS UI: initial auto-load, room-name search, plus real student availability search and location filters");

    const admin = await makePage("admin");
    await admin.goto(`${base}/admin/rooms`);
    // The first page includes B2.101 from the supplied catalogue.
    const visibility = admin.getByRole("checkbox", { name: "Visible to students B2.101", exact: true });
    await visibility.waitFor();
    await visibility.click();
    await admin.getByText("B2.101: hidden from students.", { exact: true }).waitFor();
    await admin.reload();
    await admin.getByRole("checkbox", { name: "Visible to students B2.101", exact: true }).waitFor();
    assert.equal(await admin.getByRole("checkbox", { name: "Visible to students B2.101", exact: true }).isChecked(), false);
    console.log("PASS UI: admin visibility persists after reload");

    await student.getByLabel("Floor", { exact: true }).selectOption("1");
    await student.getByRole("button", { name: "Find free rooms" }).click();
    await student.getByRole("cell", { name: "B2.102", exact: true }).waitFor();
    assert.equal(await student.getByRole("cell", { name: "B2.101", exact: true }).count(), 0);
    const staff = await makePage("coordinator");
    await search(staff);
    await staff.getByLabel("Floor", { exact: true }).selectOption("1");
    await staff.getByRole("button", { name: "Find free rooms" }).click();
    await staff.getByRole("cell", { name: "B2.101", exact: true }).waitFor();
    console.log("PASS UI: student cannot see hidden room; coordinator still can");

    await student.getByLabel("Building", { exact: true }).selectOption("A");
    await student.getByLabel("Section", { exact: true }).selectOption("7");
    await student.getByRole("button", { name: "Find free rooms" }).click();
    await student.getByText("No rooms match this search. Try another date, slot or building.").waitFor();
    console.log("PASS UI: valid empty-result state");

    await student.route("**/api/rooms/available?**", (route) => route.fulfill({ status: 503, contentType: "application/json", headers: { "access-control-allow-origin": base }, body: JSON.stringify({ message: "Temporary test outage. Please try again." }) }));
    await student.getByRole("button", { name: "Find free rooms" }).click();
    await student.getByRole("alert").filter({ hasText: "Temporary test outage" }).waitFor();
    await student.unroute("**/api/rooms/available?**");
    await student.getByLabel("Building", { exact: true }).selectOption("B");
    await student.getByLabel("Section", { exact: true }).selectOption("2");
    await student.getByRole("button", { name: "Find free rooms" }).click();
    await student.getByRole("cell", { name: "B2.102", exact: true }).waitFor();
    console.log("PASS UI: API error preserves input and search recovers");

    // Part 2 E2E: student submits a reservation request -> coordinator approves -> room excluded -> coordinator cancels -> closure created & cancelled -> admin edits settings
    await student.getByRole("button", { name: "Request B2.102", exact: true }).click();
    const requestDialog = student.getByRole("dialog", { name: /Request room B2\.102/i });
    await requestDialog.waitFor();
    await requestDialog.getByLabel("Attendees", { exact: true }).fill("8");
    await requestDialog.getByLabel("Purpose", { exact: true }).fill("Senior project demo rehearsal");
    await requestDialog.getByRole("button", { name: "Submit request", exact: true }).click();
    await student.getByText(/Pending approval — room not reserved/i).first().waitFor();

    await student.goto(`${base}/my/room-reservations`);
    await student.getByRole("cell", { name: /Senior project demo rehearsal/i }).waitFor();
    await student.screenshot({ path: path.join(screenshots, "my-reservations-desktop.png"), fullPage: true });

    await staff.goto(`${base}/room-reservations`);
    await staff.getByRole("cell", { name: /Senior project demo rehearsal/i }).waitFor();
    await staff.getByRole("button", { name: /Approve B2\.102/i }).first().click();
    const approveDialog = staff.getByRole("dialog", { name: /Approve reservation · B2\.102/i });
    await approveDialog.waitFor();
    await approveDialog.getByRole("button", { name: "Confirm approval", exact: true }).click();
    await staff.getByText("Reservation approved", { exact: true }).first().waitFor();
    await staff.screenshot({ path: path.join(screenshots, "reservation-requests-desktop.png"), fullPage: true });

    // Student sees Approved on My Reservations & sees notification link
    await student.goto(`${base}/notifications`);
    await student.getByRole("link", { name: "View reservation" }).first().waitFor();

    // Staff cancels approved reservation with required reason
    await staff.getByRole("button", { name: "Cancel approved reservation for B2.102" }).first().click();
    const cancelDialog = staff.getByRole("dialog", { name: /Cancel approved reservation · B2\.102/i });
    await cancelDialog.waitFor();
    await cancelDialog.getByLabel("Cancellation reason", { exact: true }).fill("Maintenance override");
    await cancelDialog.getByRole("button", { name: "Confirm cancellation", exact: true }).click();
    await staff.getByText("Reservation cancelled", { exact: true }).first().waitFor();

    // Staff creates and cancels a room closure
    await staff.goto(`${base}/room-closures`);
    await staff.locator(".room-reservations-empty").getByRole("heading", { name: "No room closures scheduled" }).waitFor();
    await staff.screenshot({ path: path.join(screenshots, "room-closures-empty-desktop.png"), fullPage: true });
    await staff.getByRole("button", { name: "Add closure", exact: true }).click();
    const closureDialog = staff.getByRole("dialog", { name: /Add room closure/i });
    await closureDialog.waitFor();
    await staff.screenshot({ path: path.join(screenshots, "room-closure-modal-desktop.png"), fullPage: true });
    await closureDialog.getByLabel("Reason", { exact: true }).fill("Midterm exam setup");
    await closureDialog.getByRole("button", { name: "Save closure", exact: true }).click();
    await staff.getByRole("cell", { name: "Midterm exam setup", exact: true }).waitFor();
    await staff.screenshot({ path: path.join(screenshots, "room-closures-desktop.png"), fullPage: true });
    await staff.getByRole("button", { name: /Cancel closure for/i }).first().click();
    await staff.getByText("Room closure cancelled", { exact: true }).first().waitFor();

    // Admin edits room settings modal on Manage Rooms
    await admin.getByRole("button", { name: "Edit settings for B2.101", exact: true }).click();
    const settingsDialog = admin.getByRole("dialog", { name: /Room settings · B2\.101/i });
    await settingsDialog.waitFor();
    await settingsDialog.getByLabel("Physical capacity", { exact: true }).fill("42");
    await settingsDialog.getByRole("button", { name: "Save settings", exact: true }).click();
    await admin.getByText("B2.101: settings updated.", { exact: true }).first().waitFor();
    console.log("PASS UI: Part 2 reservation request, approval, notification link, cancellation, closure, and room settings");

    await student.goto(`${base}/rooms`);
    await student.getByRole("button", { name: "Open filters" }).click();
    await student.setViewportSize({ width: 390, height: 844 });
    await student.screenshot({ path: path.join(screenshots, "search-mobile.png"), fullPage: true });
    assert(await student.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await admin.setViewportSize({ width: 390, height: 844 });
    await admin.screenshot({ path: path.join(screenshots, "management-mobile.png"), fullPage: true });
    assert(await admin.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await staff.setViewportSize({ width: 390, height: 844 });
    assert(await staff.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await student.getByRole("button", { name: "Find free rooms" }).focus();
    await student.keyboard.press("Enter");
    await student.getByRole("region", { name: "Available rooms" }).waitFor();
    assert.deepEqual(pageErrors, []);
    console.log("PASS UI: mobile containment, keyboard submit and no uncaught React errors");
  } catch (error) {
    for (const [i, context] of (browser?.contexts() || []).entries()) {
      const page = context.pages()[0];
      if (page) await page.screenshot({ path: path.join(screenshots, `failure-${i}.png`), fullPage: true }).catch(() => {});
    }
    throw error;
  } finally {
    for (const context of browser?.contexts() || []) await context.unrouteAll({ behavior: "ignoreErrors" });
    await browser?.close(); await vite.close();
  }
}
