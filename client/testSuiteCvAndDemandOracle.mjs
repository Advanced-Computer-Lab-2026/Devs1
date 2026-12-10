import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { chromium } from "playwright";
import { createServer } from "vite";
import fixtures from "../server/scripts/tests/helpers/bachelorStudentDetailsFixtures.js";
import CvDraft from "../server/src/models/CvDraft.js";

const headers = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "*",
  "access-control-allow-methods": "GET,POST,PUT,DELETE,OPTIONS",
};
let vite;
let browser;
let webOrigin;

before(async () => {
  vite = await createServer({ logLevel: "error", server: { host: "127.0.0.1", port: 0 } });
  await vite.listen();
  webOrigin = `http://127.0.0.1:${vite.httpServer.address().port}`;
  browser = await chromium.launch({ channel: process.env.EXTRA_TEST_BROWSER_CHANNEL || "msedge", headless: true });
});

after(async () => {
  await browser?.close();
  await vite?.close();
});

async function openPage(user, token, intercept) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.setDefaultTimeout(10000);
  page.on("pageerror", error => errors.push(error.message));
  await page.addInitScript(({ user, token }) => {
    localStorage.setItem("gucUser", JSON.stringify(user));
    localStorage.setItem("gucToken", token);
  }, { user, token });
  await page.route("https://fonts.googleapis.com/**", route => route.fulfill({ body: "", contentType: "text/css" }));
  await page.route("http://localhost:5000/api/**", route => {
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    return intercept(route, new URL(route.request().url()));
  });
  return { page, errors };
}

test("CV browser flow saves to MongoDB, renders the PDF preview, exports both formats, and deletes", async t => {
  t.after(fixtures.stopDb);
  await fixtures.startDb();
  const fixture = await fixtures.seed();
  const server = await new Promise(resolve => {
    const listener = fixtures.buildApp().listen(0, "127.0.0.1", () => resolve(listener));
  });
  const apiOrigin = `http://127.0.0.1:${server.address().port}`;
  const owner = { ...fixture.viewers.student1, studentType: "ADVISING", fullName: "Fixture Student" };
  let page;
  t.after(async () => {
    await page?.close();
    await new Promise(resolve => server.close(resolve));
  });
  const opened = await openPage(owner, fixtures.bearer(owner).slice("Bearer ".length), async (route, url) => {
    if (!url.pathname.startsWith("/api/cv-drafts/")) {
      return route.fulfill({ headers, json: { notifications: [], unreadCount: 0 } });
    }
    const response = await route.fetch({ url: apiOrigin + url.pathname });
    return route.fulfill({ response, headers: { ...response.headers(), ...headers } });
  });
  page = opened.page;
  await page.goto(webOrigin + "/my/cvs");
  await page.getByRole("heading", { name: "No CV drafts yet" }).waitFor();
  await page.getByRole("link", { name: "Create your first CV" }).click();
  await page.getByLabel("CV version name").fill("Browser CV");
  await page.getByLabel("Full name").fill("Fixture Student");
  await page.getByRole("button", { name: "Save and continue to next step" }).click();
  await page.getByRole("textbox", { name: "Profile summary" }).fill("Computer science student");
  const [updated] = await Promise.all([
    page.waitForResponse(response => response.request().method() === "PUT" && response.url().includes("/api/cv-drafts/me/")),
    page.getByRole("button", { name: "Save and continue to next step" }).click(),
  ]);
  assert.equal(updated.status(), 200, await updated.text());
  await page.getByRole("textbox", { name: "Profile summary" }).waitFor({ state: "hidden" });
  const saved = await CvDraft.findOne({ student: fixture.students.s1._id }).lean();
  assert.equal(saved.summary, "Computer science student");

  await page.getByRole("link", { name: /All CV drafts/ }).click();
  await page.getByRole("img", { name: "First page of Browser CV CV PDF" }).waitFor();
  for (const [button, extension, prefix] of [
    ["Download Browser CV PDF", "pdf", "%PDF-"],
    ["Download Browser CV document", "rtf", "{\\rtf1"],
  ]) {
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: button, exact: true }).click(),
    ]);
    assert.equal(download.suggestedFilename(), `Browser-CV.${extension}`);
    const content = await readFile(await download.path());
    assert.equal(content.subarray(0, prefix.length).toString(), prefix);
  }
  await page.getByRole("button", { name: "Delete Browser CV", exact: true }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete CV", exact: true }).click();
  await page.getByRole("heading", { name: "No CV drafts yet" }).waitFor();
  assert.equal(await CvDraft.exists({ _id: saved._id }), null);
  assert.deepEqual(opened.errors, []);
});

test("Demand Oracle handles forecast retry and validates read-only what-if scenarios", async t => {
  const requests = [];
  let forecastAvailable = false;
  const targetTerm = { season: "SPRING", academicYear: "2026/2027" };
  const currentTerm = { season: "WINTER", academicYear: "2026/2027" };
  const totals = { expectedStudents: 0, groupsToAdd: 0, rowsNeedingGroups: 0, groupsMoreThanNeeded: 0 };
  const { page, errors } = await openPage({ id: "admin1", role: "ADMINISTRATOR" }, "fixture", (route, url) => {
    const reply = (json, status = 200) => route.fulfill({ headers, json, status });
    if (!url.pathname.startsWith("/api/demand-oracle/")) return reply({ notifications: [], unreadCount: 0 });
    requests.push({ method: route.request().method(), path: url.pathname, query: Object.fromEntries(url.searchParams) });
    if (url.pathname.endsWith("/forecast")) {
      if (!forecastAvailable) return reply({ message: "Forecast temporarily unavailable." }, 503);
      return reply({ targetTerm, currentTerm, courses: [], electives: [], population: { students: 0, NORMAL: 0, ADVISING: 0 } });
    }
    return reply({
      targetTerm, levelLabel: "Very safe (90%)", changes: { groupSizes: { LECTURE: 20 }, passRateChange: 0 },
      rows: [], totals: { before: totals, after: totals },
    });
  });
  t.after(() => page.close());
  await page.goto(webOrigin + "/admin/demand-oracle");
  await page.getByRole("alert").getByText("Forecast temporarily unavailable.").waitFor();
  forecastAvailable = true;
  await page.getByRole("button", { name: "Retry forecast" }).click();
  await page.getByText("No courses match your search and filter.").waitFor();
  await page.getByRole("tab", { name: "What if" }).click();
  const run = page.getByRole("button", { name: "Run scenario" });
  await run.click();
  await page.getByRole("alert").getByText(/Choose at least one change/).waitFor();
  const lectureSize = page.getByRole("spinbutton", { name: /Lecture.*seats/ });
  await lectureSize.fill("501");
  await run.click();
  await page.getByText("Enter whole seats from 1 to 500.").waitFor();
  assert.ok(requests.every(request => request.path.endsWith("/forecast")), "Invalid scenarios must not reach the API");
  await lectureSize.fill("20");
  await run.click();
  const emptyResult = page.getByText("No course needs a different number of students or groups with this change.");
  await emptyResult.waitFor();
  assert.deepEqual(requests.at(-1), {
    method: "GET", path: "/api/demand-oracle/what-if", query: { level: "p90", lectureSize: "20" },
  });
  await page.getByRole("button", { name: "Reset" }).click();
  await emptyResult.waitFor({ state: "hidden" });
  assert.equal(await lectureSize.inputValue(), "");
  assert.deepEqual(errors, []);
});
