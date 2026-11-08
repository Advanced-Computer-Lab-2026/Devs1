// Actual routed React application with isolated list API responses; no database.
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createServer } from "vite";

const moduleName = process.env.REQ85_PLAYWRIGHT_MODULE || "playwright";
const imported = await import(path.isAbsolute(moduleName) ? pathToFileURL(moduleName).href : moduleName);
const { chromium } = imported.default || imported;
const root = fileURLToPath(new URL(".", import.meta.url));
const vite = await createServer({ root, configFile: path.join(root, "vite.config.js"), logLevel: "error", server: { host: "127.0.0.1", port: 0 } });
const makeRequest = (id, studentId, decisionStatus) => ({
  id, student: { studentId, fullName: `Student ${studentId}` }, requestingAdvisor: { fullName: "Test Advisor", email: "test@guc.edu.eg" },
  requestedItems: [], totalRequestedHours: 2, totalCost: 1600, decisionStatus, settlementStatus: "NONE",
});
const requests = [makeRequest("first", "01-00001", "PENDING"), makeRequest("second", "01-00001", "APPROVED"), makeRequest("third", "01-00002", "PENDING")];
let browser;
let passed = 0;
const pending = [];
try {
  await vite.listen();
  browser = await chromium.launch({ headless: true, channel: process.env.REQ85_BROWSER_CHANNEL || undefined });
  const context = await browser.newContext();
  await context.addInitScript(() => {
    localStorage.setItem("gucToken", "isolated-ui-token");
    localStorage.setItem("gucUser", JSON.stringify({ id: "coordinator", role: "COORDINATOR", fullName: "Test Coordinator" }));
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  const errors = [];
  const queries = [];
  let mode = "normal";
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("https://fonts.googleapis.com/**", (route) => route.fulfill({ contentType: "text/css", body: "" }));
  await page.route("http://localhost:5000/api/coordinator/extra-hours-requests**", async (route) => {
    assert.equal(route.request().method(), "GET");
    const params = Object.fromEntries(new URL(route.request().url()).searchParams);
    queries.push(params);
    if (mode === "delayed") await new Promise((resolve) => pending.push(resolve));
    if (mode === "error") return route.fulfill({ status: 500, json: { message: "Unable to load extra-hours requests." } });
    const result = requests.filter((request) => (!params.studentId || request.student.studentId.includes(params.studentId)) &&
      (!params.decisionStatus || params.decisionStatus === request.decisionStatus));
    return route.fulfill({ json: { requests: result } });
  });
  const webUrl = `http://127.0.0.1:${vite.httpServer.address().port}`;
  await page.goto(`${webUrl}/coordinator/extra-hours-requests`);
  const results = page.getByRole("region", { name: "Extra-hours requests", exact: true });
  const rows = results.locator(".extra-hours-request-card");
  const studentInput = page.getByRole("searchbox", { name: "Student ID" });
  const search = page.getByRole("button", { name: "Search", exact: true });
  const waitCount = async (number) => {
    await results.getByText(`${number} requests`, { exact: true }).waitFor();
    assert.equal(await rows.count(), number);
  };
  await waitCount(3);
  await studentInput.fill("01-00001");
  await search.click();
  await waitCount(2);
  assert.ok((await rows.allTextContents()).every((text) => text.includes("01-00001")));
  assert.equal(queries.at(-1).studentId, "01-00001");
  console.log("PASS coordinator searches full student ID and sees all matching requests only"); passed++;

  for (const [fragment, count] of [["01-", 3], ["1-000", 3], ["00002", 1]]) {
    await studentInput.fill(fragment);
    await search.click();
    await waitCount(count);
    assert.ok((await rows.allTextContents()).every((text) => text.includes(fragment)));
    assert.equal(queries.at(-1).studentId, fragment);
  }
  await studentInput.fill("01-00001");
  await search.click();
  await waitCount(2);
  console.log("PASS prefix, middle and suffix searches return all matching students' requests"); passed++;

  await page.getByRole("button", { name: "More filters", exact: true }).click();
  await page.getByLabel("Coordinator decision").selectOption("APPROVED");
  await waitCount(1);
  await page.getByRole("button", { name: "Close more filters" }).click();
  assert.equal(queries.at(-1).studentId, "01-00001");
  assert.equal(queries.at(-1).decisionStatus, "APPROVED");
  await studentInput.fill("01-");
  await search.click();
  await waitCount(1);
  assert.equal(queries.at(-1).studentId, "01-");
  assert.equal(queries.at(-1).decisionStatus, "APPROVED");
  await studentInput.fill("01-00002");
  await search.click();
  await results.getByText("No extra-hours requests match these filters.").waitFor();
  assert.equal(await rows.count(), 0);
  await page.getByRole("button", { name: "Clear filters" }).click();
  await waitCount(3);
  assert.equal(await studentInput.inputValue(), "");
  assert.equal(queries.at(-1).studentId, undefined);
  console.log("PASS search intersects decision filter and clear resets both search and filters"); passed++;

  await studentInput.fill("99-99999");
  await studentInput.press("Enter");
  await results.getByText("No extra-hours requests match these filters.").waitFor();
  assert.equal(await rows.count(), 0);
  const before = queries.length;
  await studentInput.fill(".*");
  await search.click();
  assert.equal(await studentInput.evaluate((element) => element.checkValidity()), false);
  assert.equal(queries.length, before);
  console.log("PASS nonexistent ID displays empty state; regex input does not reach API"); passed++;

  mode = "delayed";
  await studentInput.fill("01-00001");
  await search.click();
  await results.getByText("Loading requests…", { exact: true }).waitFor();
  // Wait for the delayed request to enter the handler before changing search.
  await new Promise((resolve, reject) => {
    const deadline = Date.now() + 10000;
    const check = () => pending.length ? resolve() : Date.now() > deadline ? reject(new Error("No delayed request")) : setTimeout(check, 10);
    check();
  });
  mode = "normal";
  await studentInput.fill("01-00002");
  await search.click();
  await waitCount(1);
  pending.splice(0).forEach((resolve) => resolve());
  await page.waitForLoadState("networkidle");
  assert.ok((await rows.allTextContents())[0].includes("01-00002"));
  console.log("PASS loading state and overlapping searches preserve the latest selection"); passed++;

  mode = "error";
  await studentInput.fill("01-00001");
  await search.click();
  await page.getByRole("alert").filter({ hasText: "Unable to load extra-hours requests." }).waitFor();
  await results.getByText("Unable to display requests. Try searching again or clearing filters.").waitFor();
  assert.equal(await rows.count(), 0);
  mode = "normal";
  await search.click();
  await waitCount(2);
  await page.route("http://localhost:5000/api/advising-students/**", (route) => route.fulfill({ json: { requests: [] } }));
  await rows.first().click();
  await page.getByRole("dialog", { name: "Extra-hours request details" }).waitFor();
  await page.getByRole("dialog").getByRole("button", { name: "Close", exact: true }).click();
  console.log("PASS failed search hides stale results, retry succeeds and existing details dialog opens"); passed++;

  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await studentInput.isVisible(), true);
  await studentInput.fill("01-00002");
  await search.click();
  await waitCount(1);
  assert.deepEqual(errors, []);
  console.log("PASS student search remains usable at mobile width; no uncaught browser errors"); passed++;
  console.log(`Requirement 85 UI: ${passed} checks passed.`);
} finally {
  pending.splice(0).forEach((resolve) => resolve());
  if (browser) await browser.close();
  await vite.close();
}
