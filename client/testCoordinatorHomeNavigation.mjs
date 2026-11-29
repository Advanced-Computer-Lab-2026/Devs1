import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { createServer } from "vite";
import { chromium } from "playwright";

const vite = await createServer({ logLevel: "error", server: { host: "127.0.0.1", port: 0 } });
let browser;
try {
  await vite.listen();
  browser = await chromium.launch({ channel: "msedge", headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => {
    localStorage.setItem("gucToken", "fixture");
    if (!localStorage.getItem("gucUser")) localStorage.setItem("gucUser", JSON.stringify({ id: "coordinator", role: "COORDINATOR", fullName: "System Coordinator" }));
  });
  await page.route("https://fonts.googleapis.com/**", (route) => route.fulfill({ contentType: "text/css", body: "" }));
  await page.route("http://localhost:5000/api/**", (route) => {
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
    if (route.request().method() === "OPTIONS") return route.fulfill({ headers, status: 204 });
    const path = new URL(route.request().url()).pathname;
    const json = path.includes("pending-work") ? {
      summary: { studentCount: 12, withPendingWork: 8, requestsAwaitingAction: 4, waitingOn: { ADVISOR: 3, COORDINATOR: 2, STUDENT: 3 } },
      students: [], groups: { byAdvisor: [], byRequestType: [] },
    } : path.includes("academic-terms") ? { term: { season: "WINTER", academicYear: "2026/2027" } }
      : path.includes("/schedules/") ? { scheduleId: null, courses: [], weeklyActivities: [], daysOff: [] }
        : { notifications: [], unreadCount: 0 };
    return route.fulfill({ headers, json });
  });
  const origin = `http://127.0.0.1:${vite.httpServer.address().port}`;
  await page.goto(`${origin}/home`);
  const nav = page.getByRole("navigation", { name: "Coordinator pages", exact: true });
  await nav.waitFor();
  assert.equal(await page.locator(".coordinator-rail").count(), 0);
  assert.equal(await page.locator(".coordinator-panel").count(), 2);
  assert.equal(await nav.getByRole("link", { name: "Home", exact: true }).getAttribute("aria-current"), "page");
  const destinations = [];
  for (const title of ["Action Required", "Students", "Schedules", "Extra Hours"]) {
    const group = nav.locator("details").filter({ has: page.locator("summary", { hasText: title }) });
    await group.locator("summary").click();
    assert.equal(await nav.locator("details[open]").count(), 1);
    for (const link of await group.locator("a").all()) destinations.push(await link.getAttribute("href"));
    await page.keyboard.press("Escape");
    assert.equal(await group.getAttribute("open"), null);
    assert.ok(await group.locator("summary").evaluate((el) => el === document.activeElement));
  }
  assert.equal(new Set(destinations).size, 9);
  assert.ok(destinations.includes("/coordinator/pending-work") && destinations.includes("/financial-records"));
  await nav.locator("summary").first().click();
  await nav.locator("summary").nth(1).click();
  assert.equal(await nav.locator("details[open]").count(), 1);
  await page.getByRole("heading", { name: "Workflow overview", exact: true }).click();
  assert.equal(await nav.locator("details[open]").count(), 0);
  console.log("PASS all Coordinator destinations remain in grouped menus with exclusive opening, outside dismissal, Escape and focus return");

  const appearance = async (navigation) => navigation.evaluate((el) => {
    const item = el.querySelector(".admin-nav-item");
    const style = getComputedStyle(item);
    return { height: el.getBoundingClientRect().height, itemHeight: item.getBoundingClientRect().height, fontSize: style.fontSize, fontFamily: style.fontFamily, fontWeight: style.fontWeight };
  });
  const coordinatorAppearance = await appearance(nav);
  const hoverAppearance = async (navigation) => {
    const summary = navigation.locator("summary").first();
    await summary.hover();
    return summary.evaluate((el) => { const style = getComputedStyle(el); return { color: style.color, background: style.backgroundColor }; });
  };
  const coordinatorHover = await hoverAppearance(nav);
  await page.evaluate(() => localStorage.setItem("gucUser", JSON.stringify({ id: "student", role: "STUDENT", studentType: "ADVISING", fullName: "Test Student" })));
  await page.reload();
  const studentNav = page.getByRole("navigation", { name: "Student pages", exact: true });
  await studentNav.waitFor();
  assert.equal(coordinatorAppearance.fontSize, "13px");
  const studentAppearance = await appearance(studentNav);
  for (const key of ["height", "itemHeight", "fontFamily", "fontWeight"]) assert.equal(coordinatorAppearance[key], studentAppearance[key]);
  assert.deepEqual(coordinatorHover, await hoverAppearance(studentNav));
  console.log("PASS Coordinator navigation matches advising student height, item size, font family and hover colors; coordinator retains Home font size");
  await page.evaluate(() => localStorage.setItem("gucUser", JSON.stringify({ id: "coordinator", role: "COORDINATOR", fullName: "System Coordinator" })));
  await page.reload();
  await nav.waitFor();
  const artifacts = "../../artifacts/coordinator-home-navigation";
  await mkdir(artifacts, { recursive: true });
  for (const [width, height] of [[1440, 900], [1440, 768], [1280, 600], [1024, 768], [768, 900], [390, 844], [320, 568]]) {
    await page.setViewportSize({ width, height });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `page overflows at ${width}`);
    const navBox = await nav.boundingBox();
    const firstPanel = await page.locator(".coordinator-panel").first().boundingBox();
    assert.ok(navBox.y < firstPanel.y, `navigation is not above the panels at ${width}`);
    if (width > 760) assert.ok(Math.abs(firstPanel.y - navBox.y - navBox.height - 8) < 1, `navigation gap differs from advising student at ${width}`);
    assert.ok(navBox.x >= 0 && navBox.x + navBox.width <= width, `navigation overflows at ${width}`);
    assert.ok(Math.abs(navBox.x - firstPanel.x) < 1, `navigation is not left aligned with the first panel at ${width}`);
    await nav.locator("summary").last().click();
    const menu = nav.locator("details[open] ul");
    const menuBox = await menu.boundingBox();
    assert.ok(menuBox.x >= 0 && menuBox.x + menuBox.width <= width, `dropdown overflows at ${width}`);
    await page.screenshot({ path: `${artifacts}/${width}-${height}.png`, fullPage: true });
    await page.keyboard.press("Escape");
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.screenshot({ path: `${artifacts}/desktop.png`, fullPage: true });
  assert.deepEqual(errors, []);
  console.log("PASS desktop, tablet and mobile navigation stays left aligned with contained dropdowns and no runtime errors");
} finally {
  await browser?.close();
  await vite.close();
}
