// Browser journey using the real Express routes and a disposable MongoDB
// replica set. Only the API origin is proxied; responses are never mocked.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { createServer } from "vite";
import { chromium } from "playwright";
import { fileURLToPath } from "node:url";
import path from "node:path";
import os from "node:os";

const require = createRequire(import.meta.url);
const { startDb, stopDb, buildApp, bearer, seed, counts, models } = require("../server/scripts/tests/helpers/slotChangeTestDb.js");
const root = fileURLToPath(new URL(".", import.meta.url));
let vite;
let backend;
let browser;

try {
  await startDb();
  const fixture = await seed();
  backend = await new Promise((resolve) => {
    const listener = buildApp().listen(0, "127.0.0.1", () => resolve(listener));
  });
  vite = await createServer({ root, configFile: path.join(root, "vite.config.js"), logLevel: "error",
    server: { host: "127.0.0.1", port: 0 } });
  await vite.listen();
  browser = await chromium.launch({ headless: true });
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 850 } })).newPage();
  page.setDefaultTimeout(12000);
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.route("https://fonts.googleapis.com/**", (route) => route.fulfill({ contentType: "text/css", body: "" }));
  await page.route("http://localhost:5000/api/**", async (route) => {
    if (route.request().method() === "OPTIONS") {
      return route.fulfill({ status: 204, headers: { "access-control-allow-origin": "*",
        "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PATCH,OPTIONS" }, body: "" });
    }
    const url = new URL(route.request().url());
    const response = await route.fetch({ url: `http://127.0.0.1:${backend.address().port}${url.pathname}${url.search}` });
    return route.fulfill({ response, headers: { ...response.headers(), "access-control-allow-origin": "*" } });
  });
  const webUrl = `http://127.0.0.1:${vite.httpServer.address().port}`;
  const enter = async (viewer, target) => {
    await page.goto(webUrl);
    await page.evaluate(({ token, user }) => {
      localStorage.setItem("gucToken", token);
      localStorage.setItem("gucUser", JSON.stringify(user));
    }, { token: bearer(viewer).slice(7), user: { ...viewer, fullName: viewer.role === "STUDENT" ? "Advising One" : "Assigned Advisor",
      studentType: viewer.role === "STUDENT" ? "ADVISING" : undefined } });
    await page.goto(`${webUrl}${target}`);
  };

  await enter(fixture.viewers.student1, "/my/schedule");
  const select = page.locator("#slot-change-slot");
  await select.waitFor();
  const tutorialOption = (await select.locator("option").allTextContents())
    .find((label) => label.includes("CSEN 503") && label.includes("Tutorial group 1"));
  assert.ok(tutorialOption);
  await select.selectOption({ label: tutorialOption });
  await page.getByRole("button", { name: "Submit request" }).click();
  await page.getByText(/is awaiting a decision/).waitFor();
  const pending = await models.SlotChangeRequest.findOne({ student: fixture.students.s1._id }).lean();
  assert.equal(pending.status, "PENDING");
  console.log("PASS student browser submission persisted through Express and MongoDB");

  await enter(fixture.viewers.advisor, "/advising/slot-change-requests");
  await page.getByRole("button", { name: /Open details for 61-00001 CSEN 503 TUTORIAL/ }).click();
  await page.getByLabel("Approve and choose the replacement tutorial group").check();
  const replacement = page.locator('input[name="slot-change-replacement"][value="3"]');
  await replacement.waitFor();
  assert.equal(await replacement.isDisabled(), false);
  await replacement.check();
  await page.getByRole("button", { name: /Approve.*move to group 3/ }).click();
  await page.getByText("can no longer be decided").waitFor();
  const saved = await models.Schedule.findById(fixture.schedules.sch1._id).lean();
  assert.equal(saved.entries[2].lectureGroupNumber, 1);
  assert.equal(saved.entries[2].tutorialGroupNumber, 3);
  assert.deepEqual(await counts(fixture.offerings.offT._id, "TUTORIAL", 1), [4]);
  assert.deepEqual(await counts(fixture.offerings.offT._id, "TUTORIAL", 3), [6]);
  console.log("PASS Advisor browser approval changed only the tutorial and both seat counts");

  await enter(fixture.viewers.student1, "/my/slot-change-requests");
  await page.getByText("Approved replacement slot", { exact: true }).waitFor();
  await page.getByText("Approval response", { exact: true }).waitFor();
  await page.getByText("Assigned Advisor (Advisor)", { exact: true }).waitFor();
  await page.getByText(/10:00 AM/).first().waitFor();
  await page.getByText(/1:45 PM/).first().waitFor();
  await page.getByText(/Group 3/).first().waitFor();
  assert.equal((await models.SlotChangeRequest.findById(pending._id).lean()).status, "APPROVED");
  await page.goto(`${webUrl}/my/schedule`);
  await select.waitFor();
  await page.waitForFunction(() => [...document.querySelectorAll("#slot-change-slot option")]
    .some((option) => option.textContent.includes("Tutorial group 3")));
  assert.equal((await select.locator("option").allTextContents()).some((label) => label.includes("Tutorial group 3")), true);
  assert.deepEqual(pageErrors, []);
  console.log("PASS student browser history and schedule show the persisted cross-group slot");

  const submitLecture = async () => {
    await page.goto(`${webUrl}/my/schedule`);
    await select.waitFor();
    const label = (await select.locator("option").allTextContents())
      .find((text) => text.includes("CSEN 501") && text.includes("Lecture group 1"));
    assert.ok(label, "The assigned CSEN 501 lecture must be loaded before selection");
    await select.selectOption({ label });
    await page.locator("#slot-change-note").fill("Prefer Tuesday please");
    await page.getByRole("button", { name: "Submit request" }).click();
    await page.getByText(/is awaiting a decision/).waitFor();
    await page.goto(`${webUrl}/my/slot-change-requests`);
    await page.getByRole("button", { name: "Withdraw request", exact: true }).waitFor();
  };
  await submitLecture();
  await page.getByRole("button", { name: "Withdraw request", exact: true }).click();
  await page.getByText("WITHDRAWN", { exact: true }).waitFor();
  await page.getByText("Withdrawal details", { exact: true }).waitFor();
  assert.equal(await page.getByLabel("Withdrawal reason (optional)").count(), 0);
  assert.equal(await page.getByRole("button", { name: "Withdraw request", exact: true }).count(), 0);
  const withdrawn = await models.SlotChangeRequest.findOne({ student: fixture.students.s1._id, status: "WITHDRAWN" }).lean();
  assert.ok(withdrawn.withdrawnAt);
  await page.reload();
  await page.getByText("WITHDRAWN", { exact: true }).waitFor();
  console.log("PASS student browser withdrawal persists after reload and removes the action");

  await submitLecture();
  const toReject = await models.SlotChangeRequest.findOne({ student: fixture.students.s1._id, status: "PENDING" }).lean();
  await enter(fixture.viewers.coordinator, `/advising/slot-change-requests?request=${toReject._id}`);
  await page.getByLabel("Reject and keep the current slot").check();
  await page.getByLabel("Response note (optional)").fill("Please retain your current lecture.");
  await page.getByRole("button", { name: "Reject request", exact: true }).click();
  await page.getByText("can no longer be decided").waitFor();
  await enter(fixture.viewers.student1, "/my/slot-change-requests");
  await page.getByText("REJECTED", { exact: true }).waitFor();
  await page.getByText("Rejection response", { exact: true }).waitFor();
  await page.getByText("Main Coordinator (Coordinator)", { exact: true }).waitFor();
  await page.getByText("Please retain your current lecture.", { exact: true }).waitFor();
  assert.equal(await page.getByRole("button", { name: "Withdraw request", exact: true }).count(), 0);
  assert.equal((await models.Schedule.findById(fixture.schedules.sch1._id).lean()).entries[0].lectureGroupNumber, 1);
  assert.deepEqual(await counts(fixture.offerings.offA._id, "LECTURE", 1), [5]);
  await page.setViewportSize({ width: 375, height: 812 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await page.screenshot({ path: path.join(os.tmpdir(), "devs1-slot-change-history-mobile.png"), fullPage: true });
  assert.deepEqual(pageErrors, []);
  console.log("PASS Coordinator rejection, response, unchanged seats and student mobile history");

  // Regression: moving the lecture alone must not hide its retained tutorial.
  await models.Schedule.updateOne({ _id: fixture.schedules.sch2._id }, {
    $set: { "entries.2.tutorialGroupNumber": 2 },
  }, { runValidators: true });
  await page.setViewportSize({ width: 1280, height: 850 });
  await enter(fixture.viewers.student2, "/my/schedule");
  await select.waitFor();
  const lectureLabel = (await select.locator("option").allTextContents())
    .find((text) => text.includes("CSEN 503") && text.includes("Lecture group 1"));
  assert.ok(lectureLabel);
  await select.selectOption({ label: lectureLabel });
  await page.getByRole("button", { name: "Submit request" }).click();
  await page.getByText(/is awaiting a decision/).waitFor();
  const lectureRequest = await models.SlotChangeRequest.findOne({ student: fixture.students.s2._id, status: "PENDING" }).lean();
  await enter(fixture.viewers.advisor, `/advising/slot-change-requests?request=${lectureRequest._id}`);
  await page.getByLabel("Approve and choose the replacement lecture group").check();
  await page.locator('input[name="slot-change-replacement"][value="2"]').check();
  await page.getByRole("button", { name: /Approve.*move to group 2/ }).click();
  await page.getByText("can no longer be decided").waitFor();
  await enter(fixture.viewers.student2, "/my/schedule");
  await select.waitFor();
  const tutorialLabel = (await select.locator("option").allTextContents())
    .find((text) => text.includes("CSEN 503") && text.includes("Tutorial group 2"));
  assert.ok(tutorialLabel);
  await select.selectOption({ label: tutorialLabel });
  await page.locator(".slot-change-current").getByText("Sunday 11:45 AM–1:15 PM · Room c2.102", { exact: true }).waitFor();
  assert.deepEqual(await counts(fixture.offerings.offT._id, "TUTORIAL", 2), [5]);
  await page.reload();
  await select.waitFor();
  await select.selectOption({ label: tutorialLabel });
  await page.locator(".slot-change-current").getByText("Sunday 11:45 AM–1:15 PM · Room c2.102", { exact: true }).waitFor();
  assert.deepEqual(pageErrors, []);
  console.log("PASS lecture-only browser approval and reload preserve the assigned tutorial meeting and seats");
} finally {
  if (browser) await browser.close();
  if (vite) await vite.close();
  if (backend) await new Promise((resolve) => backend.close(resolve));
  await stopDb();
}
