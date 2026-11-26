import assert from "node:assert/strict";
import { createServer } from "vite";
import { chromium } from "playwright";
import os from "node:os";
import path from "node:path";

const server = await createServer({ logLevel: "error", server: { host: "127.0.0.1", port: 0 } });
await server.listen();
let browser;
try {
  browser = await chromium.launch({ channel: "msedge", headless: true });
  const page = await browser.newPage();
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  let release;
  let pending;
  await page.route("https://fonts.googleapis.com/**", (route) => route.fulfill({ body: "" }));
  await page.route("http://localhost:5000/api/**", async (route) => {
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const pathname = new URL(route.request().url()).pathname;
    if (pathname === "/api/notifications") {
      await pending;
      return route.fulfill({ headers, json: { notifications: Array.from({ length: 40 }, (_, index) => ({
        _id: String(index), title: `Activity ${index}`, message: "A managed record was updated. Review its current details.", isRead: false,
      })) } });
    }
    return route.fulfill({ headers, json: { entries: [], count: 0 } });
  });
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  await page.goto(origin + "/login");
  await page.evaluate(() => {
    localStorage.setItem("gucToken", "fixture");
    localStorage.setItem("gucUser", JSON.stringify({ id: "admin", role: "ADMINISTRATOR", fullName: "System Administrator" }));
  });
  for (const width of [1440, 1024, 390]) {
    await page.setViewportSize({ width, height: 900 });
    pending = new Promise((resolve) => { release = resolve; });
    await page.goto(origin + "/home");
    const panel = page.locator(".admin-dashboard-notices");
    await panel.locator(".content-skeleton-notifications").waitFor();
    assert.equal(await panel.locator(".skeleton-card").count(), 6);
    assert.equal(await page.getByRole("heading", { name: "Scheduling", exact: true }).count(), 0);
    const navigation = page.getByRole("navigation", { name: "Admin pages" });
    assert.equal(await navigation.getByRole("link", { name: "Schedule History", exact: true }).getAttribute("href"), "/admin/schedule-history");
    const loadingBounds = await panel.boundingBox();
    const loadingFooter = await panel.getByRole("link", { name: "All notifications" }).boundingBox();
    if (width === 1440) {
      const management = await page.getByRole("region", { name: "Student Management", exact: true }).boundingBox();
      assert(Math.abs(loadingBounds.y + loadingBounds.height - management.y - management.height) < 2);
      await page.screenshot({ path: path.join(os.tmpdir(), "admin-notifications-loading.png") });
    }
    release();
    await panel.locator(".student-home-notification-list strong").first().waitFor();
    const loadedBounds = await panel.boundingBox();
    const loadedFooter = await panel.getByRole("link", { name: "All notifications" }).boundingBox();
    for (const key of ["x", "y", "width", "height"]) assert(Math.abs(loadingBounds[key] - loadedBounds[key]) < 1, `Panel shifted: ${width}px ${key}`);
    assert(Math.abs(loadingFooter.y - loadedFooter.y) < 1, `Footer shifted: ${width}px`);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
    if (width === 1440) await page.screenshot({ path: path.join(os.tmpdir(), "admin-notifications-loaded.png") });
  }
  await page.getByRole("navigation", { name: "Admin pages" }).getByRole("link", { name: "Schedule History", exact: true }).click();
  await page.waitForURL("**/admin/schedule-history");
  assert.deepEqual(errors, []);
  console.log("PASS: no Scheduling card, navbar history route reachable, full-height notifications, six skeleton rows, stable panel/footer during loading, desktop/tablet/mobile containment; API fixtures only.");
  console.log(`Screenshots: ${path.join(os.tmpdir(), "admin-notifications-{loading,loaded}.png")}`);
} finally { await browser?.close(); await server.close(); }
