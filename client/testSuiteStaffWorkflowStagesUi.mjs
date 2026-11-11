// Useful Home stage counts and navigation, using existing directory API fixtures only.
import assert from "node:assert/strict";
import { createServer } from "vite";
import { chromium } from "playwright";
import { fileURLToPath } from "node:url";
import { writeFile } from "node:fs/promises";

const root = fileURLToPath(new URL(".", import.meta.url));
const statuses = ["DRAFT", "PENDING_APPROVAL", "READY_FOR_STUDENT_REVIEW", "PROCESSED"];
const make = (status, label, count, waitingOn) => Array.from({ length: count }, (_, index) => ({
  id: `${status}-${index}`, studentId: `70-${String(10000 + serial++).padStart(5, "0")}`, fullName: `${label} student ${index + 1}`,
  email: "student@student.guc.edu.eg", studentType: "ADVISING", major: "CS", currentSemester: 7, accountStatus: "ACTIVE",
  advisor: { id: "advisor-profile", fullName: "Dr. Sara Hassan", email: "sara@guc.edu.eg" },
  workflow: { status, label, waitingOn, blockingStep: waitingOn ? `${waitingOn} to continue this workflow` : null },
}));
let serial = 0;
const students = [...make("DRAFT", "Draft", 4, "ADVISOR"), ...make("PENDING_APPROVAL", "Pending approval", 2, "COORDINATOR"),
  ...make("READY_FOR_STUDENT_REVIEW", "Ready for student review", 3, "STUDENT"), ...make("PROCESSED", "Processed", 2, null),
  ...make("Schedule Assigned", "Schedule assigned", 1, null)];
const extra = make("UNSUPPORTED_STAGE", "Additional recorded stage", 8, null);
const filterOptions = { advisors: [{ id: "advisor-profile", fullName: "Dr. Sara Hassan", email: "sara@guc.edu.eg", isMe: true }], advisingReasons: [], pendingRequestTypes: [], scheduleStatuses: statuses.map(value => ({ value, label: value })) };
const state = { extra: false, fail: false };
const reads = [];
const unexpected = [];
const errors = [];
const results = [];
const check = async (name, run) => { await run(); results.push({ name, status: "PASS" }); console.log(`PASS ${name}`); };
const vite = await createServer({ root, cacheDir: "node_modules/.vite-workflow-stages", logLevel: "error", server: { host: "127.0.0.1", port: 0, hmr: false } });
let browser;
try {
  await vite.listen();
  const origin = `http://127.0.0.1:${vite.httpServer.address().port}`;
  browser = await chromium.launch({ channel: "msedge", headless: true });
  const setup = async role => {
    const context = await browser.newContext({ hasTouch: true, viewport: { width: 1366, height: 768 } });
    await context.addInitScript(({ role, origin }) => {
      if (location.origin !== origin) return;
      localStorage.setItem("gucToken", "isolated-workflow-stages");
      localStorage.setItem("gucUser", JSON.stringify({ id: role, role, fullName: "Staff Reviewer" }));
      localStorage.setItem("guc-theme", "light");
    }, { role, origin });
    await context.route("http://localhost:5000/**", async route => {
      const request = route.request();
      const url = new URL(request.url());
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204, body: "" });
      if (url.pathname === "/api/notifications") return route.fulfill({ json: { notifications: [] } });
      if (request.method() === "GET" && ["/api/coordinator/students", "/api/advising-students"].includes(url.pathname)) {
        reads.push({ role, path: url.pathname, query: Object.fromEntries(url.searchParams) });
        if (state.fail) return route.fulfill({ status: 503, json: { message: "Students temporarily unavailable." } });
        const status = url.searchParams.get(role === "COORDINATOR" ? "workflowStatus" : "scheduleStatus");
        const rows = [...students, ...(state.extra ? extra : [])].filter(student => !status || student.workflow.status === status);
        return route.fulfill({ json: { students: rows, total: rows.length, filterOptions, academicTerm: null, summary: { assignedToMe: rows.length, waitingOnStep: rows.filter(student => student.workflow.waitingOn === role).length } } });
      }
      unexpected.push(`${request.method()} ${url.pathname}`);
      return route.fulfill({ status: 404, json: { message: "No isolated fixture." } });
    });
    await context.route(/https:\/\/fonts\.(googleapis|gstatic)\.com\//, route => route.abort());
    const page = await context.newPage(); page.setDefaultTimeout(12000); page.on("pageerror", error => errors.push(error.message));
    return { context, page };
  };
  const coordinator = await setup("COORDINATOR");
  const advisor = await setup("ADVISOR");
  const stages = page => page.locator(".staff-workflow-stages");
  await check("Coordinator stages use actual counts, prioritize their action and summarize other records", async () => {
    const page = coordinator.page;
    await page.goto(`${origin}/home`);
    await stages(page).getByRole("link", { name: "Pending approval: 2 students", exact: true }).waitFor();
    assert.deepEqual(await stages(page).locator("li a > span").allTextContents(), ["Pending approval", "Draft", "Ready for student review"]);
    assert.deepEqual(await stages(page).locator("li strong").allTextContents(), ["2", "4", "3"]);
    assert.equal(await stages(page).getByLabel("3 students in other stages", { exact: true }).textContent(), "3 other");
    assert.equal(await stages(page).locator("a").first().getAttribute("href"), "/coordinator/students?workflowStatus=PENDING_APPROVAL");
    assert.match(await page.locator(".staff-home-table tbody tr").first().textContent(), /Pending approval/);
    const geometry = await page.evaluate(() => ({ height: document.documentElement.scrollHeight, viewport: innerHeight, summaryHeight: document.querySelector(".staff-workflow-stages").getBoundingClientRect().height, supportHeight: document.querySelector(".staff-home-support").getBoundingClientRect().height }));
    assert.ok(geometry.height <= geometry.viewport + 1, JSON.stringify(geometry));
  });
  await check("Coordinator stage links open the existing directory with the correct workflow filter", async () => {
    const page = coordinator.page;
    await stages(page).getByRole("link", { name: "Draft: 4 students", exact: true }).click();
    await page.waitForURL(`${origin}/coordinator/students?workflowStatus=DRAFT`);
    await page.locator(".coordinator-table tbody tr").first().waitFor();
    assert.ok(reads.some(read => read.role === "COORDINATOR" && read.query.workflowStatus === "DRAFT"));
  });
  await check("Advisor stages retain assigned-student scope and use supported derived workflow values", async () => {
    const page = advisor.page;
    await page.goto(`${origin}/home`);
    await stages(page).getByRole("link", { name: "Draft: 4 students", exact: true }).waitFor();
    assert.deepEqual(await stages(page).locator("li a > span").allTextContents(), ["Draft", "Ready for student review", "Pending approval"]);
    assert.equal(await stages(page).locator("a").first().getAttribute("href"), "/advising/students?advisor=me&scheduleStatus=DRAFT");
    await stages(page).getByRole("link", { name: "Pending approval: 2 students", exact: true }).click();
    await page.waitForURL(`${origin}/advising/students?advisor=me&scheduleStatus=PENDING_APPROVAL`);
    await page.locator(".advising-table tbody tr").first().waitFor();
    assert.ok(reads.some(read => read.role === "ADVISOR" && read.query.advisor === "me" && read.query.scheduleStatus === "PENDING_APPROVAL"));
  });
  await check("Unsupported Advisor stages fall back to the assigned directory without an invalid query", async () => {
    state.extra = true;
    const page = advisor.page;
    await page.goto(`${origin}/home`);
    const fallback = stages(page).getByRole("link", { name: "Additional recorded stage: 8 students", exact: true });
    await fallback.waitFor();
    assert.equal(await fallback.getAttribute("href"), "/advising/students?advisor=me");
    state.extra = false;
  });
  await check("Short screens and phones start collapsed; native keyboard/touch reveal counts without a new read", async () => {
    const page = coordinator.page;
    await page.goto(`${origin}/home`);
    await stages(page).locator("summary").waitFor();
    const before = reads.length;
    await page.setViewportSize({ width: 1366, height: 600 });
    await page.waitForFunction(() => !document.querySelector(".staff-workflow-stages").open);
    await stages(page).locator("summary").focus(); await page.keyboard.press("Enter");
    assert.equal(await stages(page).evaluate(element => element.open), true);
    await stages(page).locator("summary").click();
    await page.setViewportSize({ width: 390, height: 844 });
    await stages(page).locator("summary").tap();
    assert.equal(await stages(page).evaluate(element => element.open), true);
    assert.equal(await stages(page).getByRole("link", { name: "Draft: 4 students", exact: true }).isVisible(), true);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    assert.equal(reads.length, before);
  });
  await check("A failed Home read does not show fabricated or stale stage totals", async () => {
    state.fail = true;
    await coordinator.page.goto(`${origin}/home`);
    await coordinator.page.getByRole("alert").filter({ hasText: "Students temporarily unavailable" }).waitFor();
    assert.equal(await stages(coordinator.page).count(), 0);
    state.fail = false;
  });
  await check("Stage summaries use no additional API families, writes or cross-assignment reads", async () => {
    assert.ok(reads.filter(read => read.role === "ADVISOR").every(read => read.query.advisor === "me"));
    assert.deepEqual(unexpected, []); assert.deepEqual(errors, []);
  });
  await writeFile(new URL("../docs/review-2026-11-10/staff-workflow-stages-ui.json", import.meta.url), JSON.stringify({ passed: results.length, results, reads, errors, unexpected, api: "isolated directory fixtures", database: "not used" }, null, 2));
  console.log(`${results.length} staff workflow-stage checks passed.`);
  await Promise.all([coordinator.context.close(), advisor.context.close()]);
} finally { await browser?.close(); await vite.close(); }
