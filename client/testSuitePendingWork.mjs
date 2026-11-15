// Requirement 122 UI. Uses an isolated API response shaped like the real backend
// and the actual routed React application; no database.
// Supply an installed Playwright entry point via PENDING_WORK_PLAYWRIGHT_MODULE if needed.
import assert from "node:assert/strict";
import { createServer } from "vite";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";

const moduleName = process.env.PENDING_WORK_PLAYWRIGHT_MODULE || "playwright";
const imported = await import(path.isAbsolute(moduleName) ? pathToFileURL(moduleName).href : moduleName);
const { chromium } = imported.default || imported;
const root = fileURLToPath(new URL(".", import.meta.url));
const vite = await createServer({ root, configFile: path.join(root, "vite.config.js"), logLevel: "error", server: { host: "127.0.0.1", port: 0 } });

const advisor = { id: "a1", fullName: "Sara Advisor", email: "sara.advisor@guc.edu.eg" };
const student = (id, studentId, fullName, studentType, workflow, extra = {}) => ({
  id, studentId, fullName, email: `${id}@student.guc.edu.eg`, studentType, major: "CS", accountStatus: "ACTIVE",
  advisor: null, workflow, lastUpdatedAt: "2026-11-01T09:00:00.000Z", requestsAwaitingAction: [], hasPendingWork: Boolean(workflow.blockingStep), ...extra,
});
const students = [
  student("s1", "61-00001", "Advising One", "ADVISING", { status: "CHANGE_REQUEST_PENDING", label: "Change Request Pending",
    blockingStep: "Advisor or Coordinator to resolve 1 pending slot-change request", waitingOn: "ADVISOR" },
  { advisor, hasPendingWork: true, requestsAwaitingAction: [{ type: "SLOT_CHANGE", label: "Slot-change requests", waitingOn: "ADVISOR", count: 1 }] }),
  student("s2", "61-00002", "Advising Two", "ADVISING", { status: "PROCESSED", label: "Processed", blockingStep: null, waitingOn: null }),
  student("n1", "61-00003", "Normal Three", "NORMAL", { status: "Swap Request Open", label: "Swap Request Open",
    blockingStep: "Student to complete or withdraw the swap request", waitingOn: "STUDENT" },
  { hasPendingWork: true, requestsAwaitingAction: [{ type: "GROUP_SWAP_OPEN", label: "Open group swaps", waitingOn: "STUDENT", count: 1 }] }),
  student("n2", "61-00004", "Normal Four", "NORMAL", { status: "Swap Completed", label: "Swap Completed", blockingStep: null, waitingOn: null }),
];
const summarize = (ids) => ({ studentCount: ids.length, withPendingWork: ids.filter((id) => students.find((s) => s.id === id).hasPendingWork).length,
  requestsAwaitingAction: ids.length ? 1 : 0, statusCounts: Object.fromEntries(ids.map((id) => [students.find((s) => s.id === id).workflow.label, 1])), studentIds: ids });
const requestGroup = (key, label, waitingOn, awaitingAction, requests) => ({ key, label, waitingOn, awaitingAction, studentType: null, count: requests.length, requests });
const dashboard = {
  academicTerm: { id: "t1", academicYear: "2026/2027", season: "WINTER" }, generatedAt: "2026-11-01T10:00:00.000Z",
  summary: { studentCount: 4, withPendingWork: 2, requestsAwaitingAction: 2, statusCounts: {}, studentIds: [], waitingOn: { ADVISOR: 1, STUDENT: 1 } },
  students,
  groups: {
    byStudentType: [{ key: "NORMAL", label: "Normal students", ...summarize(["n1", "n2"]) }, { key: "ADVISING", label: "Advising students", ...summarize(["s1", "s2"]) }],
    byRequestType: [
      requestGroup("GROUP_SWAP_OPEN", "Open group swaps", "STUDENT", true, [{ id: "r1", studentRowId: "n1", detail: "From group 1 to group 2 or 3", date: "2026-10-30T09:00:00.000Z" }]),
      requestGroup("GROUP_SWAP_COMPLETED", "Completed group swaps", null, false, [{ id: "r2", studentRowId: "n2", detail: "Group 1 swapped to group 2", date: "2026-10-31T09:00:00.000Z" }]),
      requestGroup("SLOT_CHANGE", "Slot-change requests", "ADVISOR", true, [{ id: "r3", studentRowId: "s1", detail: "CSEN 501 lecture group 1", date: "2026-10-31T10:00:00.000Z" }]),
      requestGroup("MANDATORY_REMOVAL", "Mandatory-course removal requests", "COORDINATOR", true, []),
    ],
    byAdvisor: [{ key: "a1", advisor, label: "Sara Advisor", ...summarize(["s1"]) }, { key: "UNASSIGNED", advisor: null, label: "No assigned Advisor", ...summarize(["s2"]) }],
  },
};

let mode = "ok";
let calls = 0;
let browser;
let passed = 0;
const check = async (name, fn) => { await fn(); passed += 1; console.log(`PASS ${name}`); };
try {
  await vite.listen();
  const url = `http://127.0.0.1:${vite.httpServer.address().port}`;
  browser = await chromium.launch({ headless: true });
  const page = await (await browser.newContext()).newPage();
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("https://fonts.googleapis.com/**", (route) => route.fulfill({ contentType: "text/css", body: "" }));
  const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET, OPTIONS" };
  await page.route("http://localhost:5000/api/**", async (route) => {
    const { pathname } = new URL(route.request().url());
    if (route.request().method() === "OPTIONS") return route.fulfill({ headers, status: 204, body: "" });
    if (pathname === "/api/coordinator/pending-work") {
      calls += 1;
      if (mode === "error") return route.fulfill({ headers, status: 500, json: { message: "Unable to load the pending-work dashboard." } });
      return route.fulfill({ headers, json: dashboard });
    }
    return route.fulfill({ headers, json: {} });
  });
  const enter = async (role, target = "/coordinator/pending-work") => {
    await page.goto(url);
    await page.evaluate((userRole) => {
      localStorage.setItem("gucToken", "isolated-ui-token");
      localStorage.setItem("gucUser", JSON.stringify({ id: "u1", role: userRole, fullName: "Test User" }));
    }, role);
    await page.goto(`${url}${target}`);
  };

  await check("Coordinator reaches the dashboard from the home page", async () => {
    await enter("COORDINATOR", "/home");
    await page.getByRole("link", { name: /View Dashboard/ }).click();
    await page.waitForURL("**/coordinator/pending-work");
    await page.getByRole("region", { name: "Pending work summary" }).waitFor();
  });

  await check("summary shows students, pending work and who it is waiting on", async () => {
    const summary = page.getByRole("region", { name: "Pending work summary" });
    for (const text of ["Students4", "With pending work2", "Requests awaiting action2", "Waiting on Advisor1", "Waiting on Student1", "Waiting on Coordinator0"]) {
      assert.ok((await summary.innerText()).replace(/\s+/g, "").toLowerCase().includes(text.replace(/\s+/g, "").toLowerCase()), text);
    }
  });

  await check("grouped by student type: status, blocking step and requests awaiting action per student", async () => {
    const normal = page.getByRole("region", { name: "Normal students" });
    const advising = page.getByRole("region", { name: "Advising students" });
    await normal.getByText("Swap Request Open", { exact: true }).waitFor();
    await normal.getByText("Student to complete or withdraw the swap request").waitFor();
    await normal.getByText("Swap Completed", { exact: true }).first().waitFor();
    await normal.getByText("Open group swaps × 1").waitFor();
    await advising.getByText("Change Request Pending", { exact: true }).first().waitFor();
    await advising.getByText("Slot-change requests × 1").waitFor();
    await advising.getByText("Waiting on Advisor").waitFor();
    await advising.getByRole("cell", { name: "Sara Advisor" }).waitFor();
    assert.equal(await advising.getByRole("link", { name: "Advising One" }).getAttribute("href"), "/advising/students/61-00001");
    assert.equal(await normal.getByRole("link", { name: "Normal Three" }).getAttribute("href"), "/coordinator/students/61-00003/schedule");
  });

  await check("grouped by request type: open and completed swaps, details and empty groups", async () => {
    await page.getByTitle("Grouping", { exact: true }).click();
    await page.getByRole("button", { name: "Request type" }).click();
    assert.match(page.url(), /groupBy=requestType/);
    const open = page.getByRole("region", { name: "Open group swaps" });
    await open.getByText("From group 1 to group 2 or 3").waitFor();
    await open.getByRole("button", { name: "Summary" }).click();
    await open.getByText("waiting on Student").waitFor();
    const completed = page.getByRole("region", { name: "Completed group swaps" });
    await completed.getByText("Group 1 swapped to group 2").waitFor();
    await completed.getByRole("button", { name: "Summary" }).click();
    await completed.getByText("completed, no action needed").waitFor();
    await page.getByRole("region", { name: "Slot-change requests" }).getByText("CSEN 501 lecture group 1").waitFor();
    await page.getByRole("region", { name: "Mandatory-course removal requests" }).getByText("None.").waitFor();
  });

  await check("grouped by Advisor, with unassigned advising students separate", async () => {
    await page.getByTitle("Grouping", { exact: true }).click();
    await page.getByRole("button", { name: "Advisor" }).click();
    await page.getByRole("region", { name: "Sara Advisor" }).getByText("Advising One").waitFor();
    await page.getByRole("region", { name: "No assigned Advisor" }).getByText("Advising Two").waitFor();
    assert.equal(await page.getByRole("region", { name: "Sara Advisor" }).getByText("Normal Three").count(), 0);
    await page.getByTitle("Grouping", { exact: true }).click();
    assert.equal(await page.getByRole("button", { name: "Advisor" }).getAttribute("aria-pressed"), "true");
    await page.getByTitle("Grouping", { exact: true }).click();
  });

  await check("the grouping survives a reload and the page has no edit controls", async () => {
    await page.reload();
    await page.getByRole("region", { name: "No assigned Advisor" }).waitFor();
    assert.equal(await page.locator("main select, main input, main textarea").count(), 0);
  });

  await check("refresh reloads the dashboard", async () => {
    const before = calls;
    await page.getByRole("button", { name: "Refresh" }).click();
    await page.waitForFunction(() => !document.querySelector("button[disabled]"));
    assert.ok(calls > before);
  });

  await check("a load failure is shown and retry recovers", async () => {
    mode = "error";
    await enter("COORDINATOR");
    await page.getByRole("alert").getByText("Unable to load the pending-work dashboard.").waitFor();
    mode = "ok";
    await page.getByRole("button", { name: "Retry" }).click();
    await page.getByRole("region", { name: "Pending work summary" }).waitFor();
  });

  await check("Advisors, Administrators and students are kept out", async () => {
    for (const role of ["ADVISOR", "ADMINISTRATOR", "STUDENT"]) {
      await enter(role);
      await page.waitForURL("**/home");
    }
  });

  await check("dashboard fits a phone-width screen", async () => {
    await page.setViewportSize({ width: 375, height: 812 });
    await enter("COORDINATOR");
    await page.getByRole("region", { name: "Normal students" }).waitFor();
    const widths = await page.evaluate(() => ({ page: document.documentElement.scrollWidth, viewport: window.innerWidth }));
    assert.ok(widths.page <= widths.viewport, JSON.stringify(widths));
  });

  assert.deepEqual(errors, []);
  console.log(`Requirement 122 UI: ${passed} checks passed.`);
} finally {
  if (browser) await browser.close();
  await vite.close();
}
