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
    await search(student);
    await student.getByRole("cell", { name: "B2.202", exact: true }).waitFor();
    assert.equal(await student.getByRole("link", { name: "Manage rooms" }).count(), 0);
    await student.screenshot({ path: path.join(screenshots, "search-desktop.png"), fullPage: true });
    console.log("PASS UI: real student availability search and location filters");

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
    await admin.getByRole("button", { name: "Load room seed" }).click();
    await admin.getByText("0 rooms imported; 247 already existed.", { exact: true }).waitFor();
    assert.equal(await admin.getByRole("checkbox", { name: "Visible to students B2.101", exact: true }).isChecked(), false);
    console.log("PASS UI: admin visibility persists after reload and reimport");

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

    await student.setViewportSize({ width: 390, height: 844 });
    await student.screenshot({ path: path.join(screenshots, "search-mobile.png"), fullPage: true });
    assert(await student.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await admin.setViewportSize({ width: 390, height: 844 });
    await admin.screenshot({ path: path.join(screenshots, "management-mobile.png"), fullPage: true });
    assert(await admin.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await student.getByRole("button", { name: "Find free rooms" }).focus();
    await student.keyboard.press("Enter");
    await student.getByRole("cell", { name: "B2.102", exact: true }).waitFor();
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
