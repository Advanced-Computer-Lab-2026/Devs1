// Students Details regression against the actual routed application. API reads
// are isolated fixtures; no backend server or database is used.
import assert from "node:assert/strict";
import { createServer } from "vite";
import { chromium } from "playwright";
import { fileURLToPath } from "node:url";
import { writeFile } from "node:fs/promises";

const root = fileURLToPath(new URL(".", import.meta.url));
const vite = await createServer({ root, cacheDir: "node_modules/.vite-student-details", logLevel: "error", server: { host: "127.0.0.1", port: 0 } });
const students = ["Alex Hassan", "Rana Ahmed"].map((fullName, index) => ({
  id: `student-${index}`, userId: `user-${index}`, studentId: `70-${10001 + index}`, fullName, email: `${index}@student.guc.edu.eg`, studentType: "NORMAL", major: "CS", currentSemester: 7,
  academicStanding: "GOOD_ACADEMIC_STANDING", accountStatus: "ACTIVE", advisor: null, studyGroup: null, schedule: null,
  workflow: { status: "NOT_STARTED", label: "Not started", blockingStep: "" },
}));
let browser;
let context;
let passed = 0;
const results = [];
const errors = [];
const detailModes = new Map();
const pending = [];
const gate = () => {
  let release;
  const promise = new Promise(resolve => { release = resolve; });
  pending.push(release);
  return { promise, release };
};
const check = async (name, run) => { await run(); passed++; results.push({ name, status: "PASS" }); console.log(`PASS ${name}`); };
try {
  await vite.listen();
  const origin = `http://127.0.0.1:${vite.httpServer.address().port}`;
  browser = await chromium.launch({ channel: "msedge", headless: true });
  context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.route(/https:\/\/fonts\.(googleapis|gstatic)\.com\//, route => route.abort());
  const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET, OPTIONS" };
  await context.route("http://localhost:5000/**", async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === "OPTIONS") return route.fulfill({ headers, status: 204, body: "" });
    if (url.pathname === "/api/notifications") return route.fulfill({ headers, json: { notifications: [] } });
    if (url.pathname === "/api/standard-schedules") return route.fulfill({ headers, json: { templates: [] } });
    if (url.pathname === "/api/coordinator/students") {
      const search = url.searchParams.get("search")?.toLowerCase() || "";
      return route.fulfill({ headers, json: { students: students.filter(student => `${student.fullName} ${student.studentId}`.toLowerCase().includes(search)) } });
    }
    if (url.pathname.startsWith("/api/coordinator/students/")) {
      const id = url.pathname.split("/").at(-1);
      const mode = detailModes.get(id);
      if (mode?.promise) await mode.promise;
      if (mode === "error") return route.fulfill({ headers, status: 503, json: { message: "Student details temporarily unavailable." } });
      if (mode === "malformed") return route.fulfill({ headers, json: {} });
      return route.fulfill({ headers, json: students.find(student => student.studentId === id) });
    }
    if (url.pathname === "/api/advising-students") return route.fulfill({ headers, json: { students: [{ ...students[0], studentType: "ADVISING" }], total: 1, filterOptions: { advisors: [], advisingReasons: [], scheduleStatuses: [], pendingRequestTypes: [] } } });
    if (url.pathname.startsWith("/api/advising-students/")) return route.fulfill({ headers, status: 503, json: { message: "Advising detail fixture unavailable." } });
    throw new Error(`Unexpected fixture request: ${request.method()} ${url.pathname}`);
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  page.on("pageerror", error => errors.push(error.message));
  const enter = async (role, path) => {
    await page.goto(`${origin}/login`);
    await page.evaluate(role => {
      localStorage.setItem("gucToken", "isolated-details-test");
      localStorage.setItem("gucUser", JSON.stringify({ id: "staff-test", role, fullName: "Staff Tester", email: "staff@guc.edu.eg" }));
    }, role);
    await page.goto(`${origin}${path}`, { waitUntil: "domcontentloaded" });
    await page.locator(".coordinator-table tbody tr, .advising-table tbody tr").first().waitFor();
  };
  const details = name => page.getByRole("button", { name: `Details for ${name}`, exact: true });

  await check("Coordinator Details opens a loading dialog immediately and preserves the filtered directory", async () => {
    const held = gate(); detailModes.set(students[0].studentId, held);
    await enter("COORDINATOR", "/coordinator/students?search=Alex");
    await details(students[0].fullName).click();
    const dialog = page.getByRole("dialog", { name: students[0].fullName });
    await dialog.getByRole("status").filter({ hasText: "Loading student details" }).waitFor();
    assert.equal(await dialog.getAttribute("aria-busy"), "true");
    assert.equal(await dialog.locator(".student-detail-grid").count(), 0);
    assert.equal(await page.evaluate(() => document.body.style.overflow), "hidden");
    held.release(); detailModes.delete(students[0].studentId);
    await dialog.locator(".student-detail-grid").waitFor();
    assert.equal(await dialog.getAttribute("aria-busy"), "false");
    await dialog.getByRole("button", { name: "Close", exact: true }).click();
    assert.equal(await page.getByRole("dialog").count(), 0);
    assert.equal(await details(students[0].fullName).evaluate(element => element === document.activeElement), true);
    assert.equal(new URL(page.url()).searchParams.get("search"), "Alex");
  });
  await check("Details errors stay in the dialog and Retry loads the same student", async () => {
    detailModes.set(students[0].studentId, "error");
    await details(students[0].fullName).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("alert").filter({ hasText: "temporarily unavailable" }).waitFor();
    assert.equal(await dialog.locator(".student-detail-grid").count(), 0);
    detailModes.delete(students[0].studentId);
    await dialog.getByRole("button", { name: "Retry student details" }).click();
    await dialog.locator(".student-detail-grid").waitFor();
    await page.keyboard.press("Escape");
    assert.equal(await page.getByRole("dialog").count(), 0);
  });
  await check("Malformed detail data gives a recoverable error instead of crashing", async () => {
    detailModes.set(students[0].studentId, "malformed");
    await details(students[0].fullName).click();
    await page.getByRole("dialog").getByRole("alert").filter({ hasText: "Student details are unavailable" }).waitFor();
    await page.keyboard.press("Escape");
    detailModes.delete(students[0].studentId);
  });
  await check("A closed slow response cannot reopen Details or replace a later student's dialog", async () => {
    const held = gate(); detailModes.set(students[0].studentId, held);
    await details(students[0].fullName).click();
    await page.getByRole("dialog").getByRole("status").waitFor();
    await page.keyboard.press("Escape");
    await page.getByRole("searchbox", { name: "Search students" }).fill("Rana");
    await details(students[1].fullName).waitFor();
    await details(students[1].fullName).click();
    await page.getByRole("dialog", { name: students[1].fullName }).locator(".student-detail-grid").waitFor();
    held.release(); detailModes.delete(students[0].studentId);
    await page.waitForTimeout(100);
    assert.equal(await page.getByRole("dialog", { name: students[0].fullName }).count(), 0);
    assert.equal(await page.getByRole("dialog", { name: students[1].fullName }).count(), 1);
    await page.keyboard.press("Escape");
    assert.equal(new URL(page.url()).searchParams.get("search"), "Rana");
  });
  await check("Administrator Details works with keyboard activation and restores focus on Escape", async () => {
    await enter("ADMINISTRATOR", "/admin/students");
    await details(students[0].fullName).focus();
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog", { name: students[0].fullName });
    await dialog.locator(".student-detail-grid").waitFor();
    assert.equal(await dialog.getByRole("button", { name: "Deactivate account" }).count(), 1);
    await page.keyboard.press("Escape");
    assert.equal(await details(students[0].fullName).evaluate(element => element === document.activeElement), true);
  });
  await check("Advisor-directory Details follows its route and retains return-query context", async () => {
    await enter("ADVISOR", "/advising/students?search=Alex");
    const link = page.getByRole("link", { name: "Details", exact: true });
    assert.equal(await link.getAttribute("href"), `/advising/students/${students[0].studentId}`);
    await link.focus(); await page.keyboard.press("Enter");
    await page.getByRole("heading", { name: "Advising details", exact: true }).waitFor();
    assert.equal(new URL(page.url()).pathname, `/advising/students/${students[0].studentId}`);
    assert.equal(await page.locator(".page-back-button").getAttribute("href"), "/advising/students?search=Alex");
    await page.locator(".page-back-button").click();
    await page.locator(".advising-table tbody tr").waitFor();
    assert.equal(new URL(page.url()).searchParams.get("search"), "Alex");
  });
  await check("No unhandled browser errors", async () => assert.deepEqual(errors, []));
  await writeFile(new URL("../docs/integration-2026-11-09/student-details-ui.json", import.meta.url), JSON.stringify({ passed, results, errors, api: "isolated fixtures", database: "not used" }, null, 2));
  console.log(`${passed} student-details UI checks passed.`);
} finally {
  for (const release of pending) release();
  await context?.unrouteAll({ behavior: "wait" });
  await browser?.close();
  await vite.close();
}
