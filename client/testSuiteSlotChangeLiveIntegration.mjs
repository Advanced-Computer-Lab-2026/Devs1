// Browser journey using the real Express routes and a disposable MongoDB
// replica set. Only the API origin is proxied; responses are never mocked.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { createServer } from "vite";
import { chromium } from "playwright";
import { fileURLToPath } from "node:url";
import path from "node:path";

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
  await page.getByText("Approved replacement slot").waitFor();
  await page.getByText(/Group 3/).first().waitFor();
  assert.equal((await models.SlotChangeRequest.findById(pending._id).lean()).status, "APPROVED");
  await page.goto(`${webUrl}/my/schedule`);
  await select.waitFor();
  await page.waitForFunction(() => [...document.querySelectorAll("#slot-change-slot option")]
    .some((option) => option.textContent.includes("Tutorial group 3")));
  assert.equal((await select.locator("option").allTextContents()).some((label) => label.includes("Tutorial group 3")), true);
  assert.deepEqual(pageErrors, []);
  console.log("PASS student browser history and schedule show the persisted cross-group slot");
} finally {
  if (browser) await browser.close();
  if (vite) await vite.close();
  if (backend) await new Promise((resolve) => backend.close(resolve));
  await stopDb();
}
