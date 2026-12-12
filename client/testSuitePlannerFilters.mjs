import assert from "node:assert/strict";
import { createServer } from "vite";
import { chromium } from "playwright";

assert(process.env.PLANNER_FILTERS_API && process.env.PLANNER_FILTERS_TOKEN, "Run through server/scripts/tests/testPlannerFilters.js --ui for a disposable backend");
const server = await createServer({ server: { host: "127.0.0.1", port: 0 }, logLevel: "error" });
await server.listen();
let browser, page;
const errors = [], requests = [];
let failNextList = false;
try {
  browser = await chromium.launch({ channel: "msedge", headless: true });
  page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(12000);
  page.on("pageerror", error => errors.push(error.message));
  await page.clock.setFixedTime(new Date("2026-12-09T10:00:00Z"));
  await page.addInitScript(() => {
    localStorage.setItem("gucToken", "planner-filter-test");
    localStorage.setItem("gucUser", JSON.stringify({ id: "filter-test", role: "STUDENT", studentType: "NORMAL", fullName: "Planner Student" }));
  });
  await page.route("**/api/**", async route => {
    const req = route.request(), url = new URL(req.url());
    if (!url.pathname.startsWith("/api/")) return route.continue();
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PATCH,DELETE,OPTIONS" };
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (url.pathname.startsWith("/api/planner")) {
      if (url.pathname === "/api/planner/tasks") {
        requests.push(url);
        if (failNextList) { failNextList = false; return route.fulfill({ status: 500, headers, json: { message: "Tasks temporarily unavailable" } }); }
      }
      const response = await route.fetch({ url: `${process.env.PLANNER_FILTERS_API}${url.pathname}${url.search}`, headers: { ...req.headers(), authorization: process.env.PLANNER_FILTERS_TOKEN } });
      if (url.pathname === "/api/planner/events" && response.ok()) {
        const body = await response.json();
        body.events.push({ id: "read-only-filter-class", title: "Read-only class", start: "2026-12-09T08:00:00+02:00", end: "2026-12-09T09:00:00+02:00", editable: false, extendedProps: { kind: "class", location: "Test room" } });
        return route.fulfill({ headers, json: body });
      }
      return route.fulfill({ response, headers: { ...response.headers(), ...headers } });
    }
    return route.fulfill({ headers, json: { notifications: [], unreadCount: 0, student: { studentType: "NORMAL" }, status: "PROCESSED", courses: [], weeklyActivities: [] } });
  });
  const waitList = () => page.waitForFunction(() => document.querySelector("#planner-task-list")?.getAttribute("aria-busy") === "false");
  const titles = () => page.locator(".planner-task-list .planner-task-title").allTextContents();
  const expectTitles = async expected => {
    await page.waitForFunction(expected => JSON.stringify([...document.querySelectorAll(".planner-task-list .planner-task-title")].map(el => el.textContent)) === JSON.stringify(expected), expected);
    assert.deepEqual(await titles(), expected);
  };
  const select = async (name, value, parameter) => {
    const response = page.waitForResponse(res => {
      const url = new URL(res.url());
      return url.pathname === "/api/planner/tasks" && url.searchParams.get(parameter) === value;
    });
    await page.getByRole("combobox", { name, exact: true }).selectOption(value);
    await response; await waitList();
  };
  const reset = async () => {
    if (!await page.locator("#planner-filters").isVisible()) await page.getByRole("button", { name: /Filter tasks/ }).click();
    await page.getByRole("button", { name: "Reset filters", exact: true }).click();
    await expectTitles(["B", "A", "C", "E", "F", "D"]);
  };
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/my/planner`);
  await expectTitles(["B", "A", "C", "E", "F", "D"]);
  const desktopTrigger = page.getByRole("button", { name: /Filter tasks/ });
  assert.equal(await desktopTrigger.getAttribute("aria-expanded"), "false", "Desktop filters start closed");
  assert.equal(await page.locator("#planner-filters").isVisible(), false);
  await desktopTrigger.click();
  const floating = page.getByRole("region", { name: "Task filters", exact: true });
  await floating.waitFor();
  const floatingBox = await floating.boundingBox(), tasksBox = await page.getByRole("complementary", { name: "Task workspace" }).boundingBox();
  assert(floatingBox.x >= 0 && floatingBox.x + floatingBox.width < tasksBox.x, "Filters float to the left without covering task cards");
  assert.equal(await page.getByRole("searchbox", { name: "Search tasks", exact: true }).evaluate(el => el === document.activeElement), true);
  await page.keyboard.press("Escape");
  assert.equal(await floating.isVisible(), false);
  assert.equal(await desktopTrigger.evaluate(el => el === document.activeElement), true, "Escape restores trigger focus");
  await desktopTrigger.click();
  await page.locator(".planner-calendar-title").click();
  assert.equal(await floating.isVisible(), false, "Clicking outside closes the desktop panel");
  await desktopTrigger.click();
  await page.getByRole("button", { name: "Close filters", exact: true }).click();
  assert.equal(await floating.isVisible(), false);
  await desktopTrigger.click();
  await select("Scheduled date", "today", "dateFilter");
  await expectTitles(["A"]);
  assert.equal(await page.locator(".planner-filter-active").textContent(), "1");
  for (const [name, text] of [[/Pending/, "Pending1"], [/To do/, "To do1"], [/Done/, "Done1"]]) assert.equal(await page.getByRole("tab", { name }).textContent(), text);
  await page.getByRole("tab", { name: /To do/ }).click(); await expectTitles(["G"]);
  await page.getByRole("tab", { name: /Done/ }).click(); await expectTitles(["H"]);
  await page.getByRole("tab", { name: /Pending/ }).click(); await expectTitles(["A"]);
  if (!await page.locator("#planner-filters").isVisible()) await desktopTrigger.click();
  await reset();
  for (const [value, expected] of [["none", ["F"]], ["tomorrow", ["B"]], ["week", ["B", "A", "C", "D"]]]) {
    await select("Scheduled date", value, "dateFilter"); await expectTitles(expected);
  }
  await reset();
  for (const [value, expected] of [["overdue", ["B"]], ["today", ["A"]], ["week", ["B", "A", "C"]], ["none", ["F", "D"]]]) {
    await select("Due date", value, "dueFilter"); await expectTitles(expected);
  }
  await select("Duration", "medium", "durationFilter"); await expectTitles(["D"]);
  await reset();
  for (const [value, expected] of [["none", ["F"]], ["short", ["B", "A"]], ["medium", ["C", "D"]], ["long", ["E"]]]) {
    await select("Duration", value, "durationFilter"); await expectTitles(expected);
  }
  const calendarTask = () => page.locator('.planner-calendar-scroll [data-planner-event-id="' + calendarTaskId + '"]');
  const calendarTaskId = await page.locator(".fc-timegrid-event").filter({ hasText: /^G/ }).getAttribute("data-planner-event-id");
  assert(calendarTaskId);
  const classEvent = page.locator(".fc-timegrid-event").filter({ hasText: "Read-only class" });
  await classEvent.waitFor();
  assert(await calendarTask().isVisible(), "Calendar filtering starts off");
  const calendarToggle = page.getByRole("switch", { name: "Apply to calendar", exact: true });
  await calendarToggle.check();
  await calendarTask().waitFor({ state: "hidden" });
  assert.equal(await page.getByText("Task filters applied to calendar", { exact: true }).count(), 0);
  assert(await classEvent.isVisible(), "University classes stay visible");
  await select("Duration", "medium", "durationFilter"); await expectTitles(["C", "D"]);
  await calendarTask().waitFor();
  assert(await calendarToggle.isChecked(), "Calendar follows filter changes while the toggle stays on");
  await page.getByRole("searchbox", { name: "Search tasks", exact: true }).fill("A");
  await calendarTask().waitFor({ state: "hidden" });
  await calendarToggle.focus(); await page.keyboard.press("Space");
  await calendarTask().waitFor();
  assert.equal(await calendarToggle.isChecked(), false);
  await page.keyboard.press("Space");
  await calendarTask().waitFor({ state: "hidden" });
  assert(await classEvent.isVisible());
  await page.getByRole("button", { name: "Close filters", exact: true }).click();
  await page.getByRole("button", { name: "Month", exact: true }).click();
  await page.locator(".fc-dayGridMonth-view").waitFor();
  assert.equal(await page.locator('.planner-calendar-scroll [data-planner-event-id="' + calendarTaskId + '"]').isVisible(), false, "Applied filters persist across calendar views");
  await page.getByRole("button", { name: "Week", exact: true }).click();
  await desktopTrigger.click();
  await calendarToggle.uncheck();
  await calendarTask().waitFor();
  assert.equal(await page.getByRole("status").filter({ hasText: "Task filters applied to calendar" }).count(), 0);
  if (!await page.locator("#planner-filters").isVisible()) await desktopTrigger.click();
  assert.equal(await page.getByRole("searchbox", { name: "Search tasks", exact: true }).inputValue(), "A", "Clearing calendar filters preserves list filters");
  await reset();
  for (const [value, expected] of [["date", ["C", "A", "B", "D", "E", "F"]], ["duration", ["A", "B", "C", "D", "E", "F"]], ["newest", ["F", "E", "D", "C", "B", "A"]]]) {
    await select("Sort by", value, "sort"); await expectTitles(expected);
  }
  await reset();
  await select("Scheduled date", "custom", "dateFilter"); await expectTitles(["A"]);
  await page.getByRole("button", { name: "Open Filter start date calendar", exact: true }).click();
  await page.locator("#planner-filters .rounded-calendar:popover-open").waitFor();
  await page.keyboard.press("Escape");
  assert.equal(await page.locator("#planner-filters").isVisible(), true, "Escape closes the date picker before the filter panel");
  await calendarToggle.check();
  await page.getByRole("textbox", { name: "Filter start date", exact: true }).fill("10/12/2026");
  await page.getByRole("alert").filter({ hasText: "end date must be" }).waitFor();
  assert.equal(await calendarToggle.isDisabled(), false, "Calendar filtering can always be switched off while correcting a range");
  await calendarToggle.uncheck();
  assert.equal(await calendarToggle.isDisabled(), true);
  assert.equal((await titles()).length, 0);
  await page.getByRole("textbox", { name: "Filter end date", exact: true }).fill("10/12/2026");
  await expectTitles(["B"]);
  await page.getByRole("textbox", { name: "Filter start date", exact: true }).fill("");
  await page.getByRole("alert").filter({ hasText: "Choose both" }).waitFor();
  await page.getByRole("textbox", { name: "Filter start date", exact: true }).fill("10/12/2026"); await expectTitles(["B"]);
  await select("Duration", "long", "durationFilter");
  await page.getByRole("heading", { name: "No matching tasks", exact: true }).waitFor();
  await reset();
  const search = page.getByRole("searchbox", { name: "Search tasks", exact: true });
  await search.fill("A"); await expectTitles(["A"]);
  await page.getByRole("checkbox", { name: "Uncategorized", exact: true }).check(); await expectTitles(["A"]);
  const filterButton = page.getByRole("button", { name: /Filter tasks/ });
  await filterButton.click(); assert.equal(await search.isVisible(), false);
  await filterButton.click(); assert.equal(await search.inputValue(), "A");
  assert.equal(await page.getByRole("checkbox", { name: "Uncategorized", exact: true }).isChecked(), true);
  await reset();
  failNextList = true;
  await select("Duration", "long", "durationFilter");
  await page.getByRole("alert").filter({ hasText: "Tasks temporarily unavailable" }).waitFor();
  await page.getByRole("button", { name: "Retry tasks", exact: true }).click(); await expectTitles(["E"]);
  await reset();
  const panel = page.getByRole("complementary", { name: "Task workspace" });
  for (const [width, height] of [[1440, 900], [1024, 768], [390, 844], [320, 568]]) {
    await page.setViewportSize({ width, height });
    await panel.scrollIntoViewIfNeeded();
    const geometry = await panel.evaluate(el => {
      const list = el.querySelector(".planner-task-list").getBoundingClientRect(), add = el.querySelector(".planner-add-button").getBoundingClientRect();
      return { overflow: el.scrollWidth > el.clientWidth, listHeight: list.height, listBottom: list.bottom, addTop: add.top };
    });
    assert.equal(geometry.overflow, false); assert(geometry.listHeight > 40); assert(geometry.listBottom <= geometry.addTop);
    const mode = await page.locator("#planner-filters").evaluate(el => getComputedStyle(el).position);
    assert.equal(mode, width > 850 ? "absolute" : "static", "Only desktop uses the floating filter layout");
    await page.getByRole("combobox", { name: "Sort by", exact: true }).scrollIntoViewIfNeeded();
    assert(await page.getByRole("combobox", { name: "Sort by", exact: true }).isVisible());
    await page.locator("#planner-filters").evaluate(el => { el.scrollTop = 0; });
    if ([1440, 390].includes(width)) await page.screenshot({ path: `../artifacts/planner-filters-${width}.png`, fullPage: true });
  }
  await page.setViewportSize({ width: 1440, height: 600 });
  assert.equal(await desktopTrigger.getAttribute("aria-expanded"), "false", "Returning to desktop closes the mobile inline filters");
  await desktopTrigger.click();
  await select("Scheduled date", "custom", "dateFilter");
  const compactBox = await page.locator("#planner-filters").boundingBox();
  assert(compactBox.y >= 0 && compactBox.y + compactBox.height <= 600, "Custom-range panel fits short desktop viewports");
  await page.getByRole("combobox", { name: "Sort by", exact: true }).scrollIntoViewIfNeeded();
  assert(requests.some(url => url.searchParams.get("dateFrom") === "2026-12-10" && url.searchParams.get("dateTo") === "2026-12-10"));
  assert.deepEqual(errors, []);
  console.log("PASS real API filter controls, presets, sorting, custom-range validation, tab counts, combined search/category, reset, retry, filter toggle and desktop/mobile layout");
} catch (error) {
  console.error("Browser errors:", errors);
  await page?.screenshot({ path: "../artifacts/planner-filters-failure.png", fullPage: true });
  throw error;
} finally { await browser?.close(); await server.close(); }
