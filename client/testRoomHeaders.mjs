import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright";
import { createServer } from "vite";

const server = await createServer({ server: { host: "127.0.0.1", port: 0 } });
await server.listen();
const browser = await chromium.launch({ channel: "msedge", headless: true });
const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
let checks = 0;
try {
  for (const role of (process.env.ROOM_TEST_ROLES?.split(",") || ["NORMAL", "ADVISING", "ADVISOR", "COORDINATOR", "ADMINISTRATOR"])) {
    const context = await browser.newContext({ reducedMotion: "reduce" });
    await context.addInitScript((role) => {
      localStorage.setItem("gucToken", "fixture");
      localStorage.setItem("gucUser", JSON.stringify({ id: "fixture", fullName: "Test User", role: ["NORMAL", "ADVISING"].includes(role) ? "STUDENT" : role, studentType: role }));
    }, role);
    await context.route(/fonts\.(googleapis|gstatic)\.com/, (route) => route.fulfill({ body: "" }));
    await context.route("http://localhost:5000/**", (route) => {
      const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
      if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
      const metadata = { buildings: [], floors: [], sections: [], slots: [{ number: 1, startTime: "08:15", endTime: "09:45" }], today: "2026-12-10", defaultSearch: { date: "2026-12-10", firstSlot: 1, lastSlot: 1 } };
      return route.fulfill({ headers, json: route.request().url().includes("/metadata") ? metadata : { rooms: [], reservations: [], closures: [], total: 0, page: 1, limit: 25, notifications: [], unreadCount: 0 } });
    });
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const routes = [...(role === "ADMINISTRATOR" ? ["/admin/rooms"] : ["/my/room-reservations", "/rooms"]), ...(["COORDINATOR", "ADMINISTRATOR"].includes(role) ? ["/room-reservations", "/room-closures"] : [])];
    for (const route of routes) {
      for (const width of [1920, 1440, 1024, 768, 390, 320]) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto(origin + route);
        await page.locator(".coordinator-plans-card[aria-busy=false]").waitFor();
        for (const open of [false, true]) {
          if (open) await page.getByRole("button", { name: "Open filters", exact: true }).click();
          const label = `${role} ${route} ${width} filters=${open}`;
          try {
            assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${label}: page overflow`);
            const heading = page.locator("#advisor-directory-heading");
            assert(await heading.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), `${label}: title clipped`);
            const box = await heading.boundingBox();
            assert(box.x >= 0 && box.x + box.width <= width + 1, `${label}: off-screen title`);
            const controls = page.locator(".coordinator-plans-card > header .advisor-island-links a, .coordinator-plans-card > header .admin-nav-item, .coordinator-plans-card > header .coordinator-filter-cutout > .page-back-button, .coordinator-plans-card > header .room-header-links > a");
            const boxes = [];
            for (const control of await controls.all()) {
              if (!await control.isVisible()) continue;
              assert(await control.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), `${label}: clipped navigation ${await control.innerText()}`);
              const b = await control.boundingBox();
              assert(b.x >= 0 && b.x + b.width <= width + 1, `${label}: off-screen control`);
              boxes.push(b);
            }
            const overlap = (a, b) => Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > 1 && Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) > 1;
            for (let i = 0; i < boxes.length; i++) {
              assert(!overlap(boxes[i], box), `${label}: control overlaps title`);
              for (let j = i + 1; j < boxes.length; j++) assert(!overlap(boxes[i], boxes[j]), `${label}: controls overlap`);
            }
            if (role === "ADMINISTRATOR") {
              assert.equal(await page.locator('a[href="/rooms"]').count(), 0, "Admin search links hidden");
              assert.equal(await page.locator('a[href="/my/room-reservations"]').count(), 0, "Admin personal reservation links hidden");
            }
            checks++;
          } catch (error) {
            const screenshot = path.join(os.tmpdir(), "room-header-failure.png");
            await page.screenshot({ path: screenshot, fullPage: true });
            console.log(screenshot);
            throw error;
          }
        }
        if (width === 390 || width === 1920) await page.screenshot({ path: path.join(os.tmpdir(), `room-header-${role}-${route.replaceAll("/", "_")}-${width}.png`), fullPage: true });
      }
    }
    assert.deepEqual(errors, []);
    await context.close();
    console.log(`PASS ${role}: room headers and filters`);
  }
  console.log(`PASS ${checks} role/route/viewport/filter checks; mocked APIs only.`);
} finally {
  await browser.close();
  await server.close();
}
