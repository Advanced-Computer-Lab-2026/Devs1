import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { createServer } from "vite";
import { chromium } from "playwright";

const vite = await createServer({ logLevel: "error", server: { host: "127.0.0.1", port: 0 } });
await vite.listen();
const browser = await chromium.launch({ channel: "msedge", headless: true });
try {
  const page = await browser.newPage();
  const errors = [], calls = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.addInitScript(() => {
    localStorage.setItem("gucToken", "fixture");
    localStorage.setItem("gucUser", JSON.stringify({ id: "admin", role: "ADMINISTRATOR", fullName: "System Administrator" }));
  });
  await page.route("https://fonts.googleapis.com/**", route => route.fulfill({ contentType: "text/css", body: "" }));
  await page.route("http://localhost:5000/api/**", route => {
    const request = route.request(), headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    assert.equal(request.method(), "GET"); calls.push(new URL(request.url()).pathname);
    return route.fulfill({ headers, json: { notifications: [], activities: [] } });
  });
  const origin = `http://127.0.0.1:${vite.httpServer.address().port}`;
  await mkdir("../docs/screenshots/admin-history-navigation", { recursive: true });
  for (const width of [1905, 1440, 1280, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`${origin}/home`);
    const nav = page.getByRole("navigation", { name: "Admin pages", exact: true });
    const history = nav.getByRole("link", { name: "Schedule History", exact: true });
    await history.waitFor();
    assert.equal(await page.locator('a[href="/coordinator/standard-schedules"]').count(), 0);
    assert.equal(await nav.locator("summary").filter({ hasText: "Scheduling" }).count(), 0);
    assert.equal(await nav.locator("details").count(), 3);
    assert(await nav.locator(".admin-nav-item").evaluateAll(elements => elements.every(el => el.scrollWidth <= el.clientWidth + 1)));
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    const box = await nav.boundingBox();
    assert(box.x >= 0 && box.x + box.width <= width + 1);
    await nav.getByText("Academic", { exact: true }).click();
    await nav.getByRole("link", { name: "Academic Terms", exact: true }).waitFor();
    await page.keyboard.press("Escape");
    assert.equal(await nav.locator("details[open]").count(), 0);
    if ([1440, 390].includes(width)) await page.screenshot({ path: `../docs/screenshots/admin-history-navigation/${width}.png` });
    await history.click();
    await page.waitForURL(`${origin}/admin/schedule-history`);
    await page.getByRole("heading", { name: "Schedule Activity History", exact: true }).waitFor();
    await page.getByText("No schedule activity records match your search and filters.", { exact: true }).waitFor();
    console.log(`PASS ${width}px: direct history navigation opens the correct page, no template link, legible navbar, menus preserved`);
  }
  assert(calls.includes("/api/schedule-activities")); assert.deepEqual(errors, []);
} finally { await browser.close(); await vite.close(); }
