// Requirement 60, end to end through the real UI, API and local database.
//
// Start the local environment first (in-memory database, seeds and scenarios):
//   cd server && node scripts/tests/serveAdvisingLocal.js
// then, in another terminal:
//   cd client && node testE2EBachelorProject.mjs
//
// It changes the local test data, so restart serveAdvisingLocal.js before running it again.
// Supply an installed Playwright entry point via REQ60_PLAYWRIGHT_MODULE if
// "playwright" is not resolvable.
import assert from "node:assert/strict";
import { createServer } from "vite";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";

const moduleName = process.env.REQ60_PLAYWRIGHT_MODULE || "playwright";
const imported = await import(path.isAbsolute(moduleName) ? pathToFileURL(moduleName).href : moduleName);
const { chromium } = imported.default || imported;
const root = fileURLToPath(new URL(".", import.meta.url));
const PASSWORD = "Test1234!";
const STUDENT = "61-10001";

const health = await fetch("http://localhost:5000/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })
  .catch(() => null);
assert.ok(health, "The API on http://localhost:5000 is not running. Start server/scripts/tests/serveAdvisingLocal.js first.");

const vite = await createServer({ root, configFile: path.join(root, "vite.config.js"), logLevel: "error", server: { host: "127.0.0.1", port: 0 } });
let browser;
let passed = 0;
const check = async (name, fn) => { await fn(); passed += 1; console.log(`PASS ${name}`); };
try {
  await vite.listen();
  const url = `http://127.0.0.1:${vite.httpServer.address().port}`;
  browser = await chromium.launch({ headless: true });
  const page = await (await browser.newContext({ viewport: { width: 1400, height: 900 } })).newPage();
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("response", (response) => { if (response.url().includes(":5000/api") && response.status() >= 500) errors.push(`${response.status()} ${response.url()}`); });

  const login = async (email) => {
    await page.goto(`${url}/login`);
    await page.evaluate(() => localStorage.clear());
    await page.goto(`${url}/login`);
    await page.locator('input[type="email"]').fill(email);
    await page.locator('input[type="password"]').fill(PASSWORD);
    await page.locator('button[type="submit"]').click();
    await page.waitForURL((current) => !current.pathname.startsWith("/login"));
  };
  const project = page.locator("section.bachelor-project");
  const openStudent = async (studentId) => {
    await page.goto(`${url}/advising/students/${studentId}`);
    await project.waitFor();
  };
  const message = (text) => page.getByText(text, { exact: false }).first().waitFor();

  await check("eligible student: Advisor sees Eligible with Winter and Spring options", async () => {
    await login("ahmed.advisor@guc.edu.eg");
    await openStudent(STUDENT);
    await project.getByText("Eligible", { exact: true }).waitFor();
    await project.getByRole("radio", { name: "WINTER" }).waitFor();
    await project.getByRole("radio", { name: "SPRING" }).waitFor();
  });

  await check("Advisor adds the project for Winter after emptying the draft", async () => {
    await page.getByRole("button", { name: "Remove CSEN 701 from draft" }).click();
    await message("Course removed from the draft schedule.");
    await project.getByRole("radio", { name: "WINTER" }).check();
    await project.getByRole("button", { name: "Add bachelor project to this term" }).click();
    await project.getByText("In draft · Winter", { exact: false }).waitFor();
    await project.getByText("Courses with the project: 0 / 4 · core 0 / 2 · humanities 0 / 2").waitFor();
  });

  await check("Advisor adds the published bachelor offering like a course", async () => {
    await page.getByRole("button", { name: "Add BP-001 to draft" }).click();
    await message("Bachelor project BP-001 added to the draft schedule.");
    await page.getByRole("button", { name: "Remove BP-001 from draft" }).waitFor();
  });

  await check("a companion course cannot be added without approved and settled extra hours", async () => {
    await page.getByRole("button", { name: "Add CSEN 702 to draft" }).click();
    await message("requires an activated extra-hours approval");
    await page.getByRole("button", { name: "Add CSEN 702 to draft" }).waitFor();
  });

  const option = (code) => page.locator("label.extra-hours-course", { hasText: code }).getByRole("checkbox");
  await check("three core companions are refused: at most two core courses", async () => {
    for (const code of ["CSEN 701", "CSEN 702", "CSEN 703"]) await option(code).check();
    await message("At most two core courses can be taken with the bachelor project.");
    await option("CSEN 703").uncheck();
  });

  await check("Advisor submits two core companions as one extra-hours request (EGP 8,000)", async () => {
    await message("10 extra hours · estimated cost EGP 8,000");
    await page.getByRole("button", { name: "Submit extra-hours request" }).click();
    await message("Extra-hours request submitted for Coordinator review.");
  });

  await check("Coordinator approves the companion request", async () => {
    await login("coordinator@guc.edu.eg");
    await page.goto(`${url}/coordinator/extra-hours-requests`);
    const card = page.locator("article, li, div", { hasText: STUDENT }).filter({ hasText: "PENDING" }).last();
    await card.getByRole("button", { name: "Review" }).click();
    await page.getByLabel("Response note (required)").fill("Approved: two core courses with the bachelor project.");
    await page.getByRole("button", { name: "Approve request" }).click();
    await message("Extra-hours request approved");
  });

  await check("student confirms the amount on the next university installment", async () => {
    await login("ahmed.hassan@student.guc.edu.eg");
    await page.goto(`${url}/my/extra-hours-requests`);
    await page.getByText("Awaiting payment choice", { exact: false }).first().waitFor();
    await page.getByRole("button", { name: "Add to next university installment" }).click();
    await page.getByRole("button", { name: "Confirm EGP 8,000 on next installment" }).click();
    await page.reload();
    await page.getByText("Deferred to Next Installment", { exact: false }).first().waitFor();
  });

  await check("Advisor adds both settled companions; a third core course is still refused", async () => {
    await login("ahmed.advisor@guc.edu.eg");
    await openStudent(STUDENT);
    for (const code of ["CSEN 701", "CSEN 702"]) {
      await page.getByRole("button", { name: `Add ${code} to draft` }).click();
      await page.getByRole("button", { name: `Remove ${code} from draft` }).waitFor();
    }
    await project.getByText("Courses with the project: 2 / 4 · core 2 / 2 · humanities 0 / 2").waitFor();
    await page.getByRole("button", { name: "Add CSEN 703 to draft" }).click();
    await message("At most two core courses can be taken with the bachelor project.");
  });

  await check("the project cannot be removed while companion courses depend on it", async () => {
    // The offering (supervisor and meetings) may be swapped; the project stays.
    await page.getByRole("button", { name: "Remove BP-001 from draft" }).click();
    await project.getByText("Remove the courses taken with the bachelor project before removing the project.").waitFor();
    assert.equal(await project.getByRole("button", { name: "Remove bachelor project" }).count(), 0);
    await page.getByRole("button", { name: "Add BP-001 to draft" }).click();
    await page.getByRole("button", { name: "Remove BP-001 from draft" }).waitFor();
  });

  await check("ineligible student: Not eligible with the reason and no add control", async () => {
    await openStudent("61-10008");
    await project.getByText("Not eligible", { exact: true }).waitFor();
    await project.getByText("Semester 1-6 courses not yet taken", { exact: false }).waitFor();
    assert.equal(await project.getByRole("button").count(), 0);
  });

  await check("Coordinator plans the project for Spring for another eligible student", async () => {
    await login("coordinator@guc.edu.eg");
    await openStudent("61-10003");
    await project.getByRole("radio", { name: "SPRING" }).check();
    await project.getByRole("button", { name: "Plan bachelor project for Spring" }).click();
    await project.getByText("Bachelor project planned for the next Spring term.").waitFor();
  });

  assert.deepEqual(errors, []);
  console.log(`\n${passed} requirement-60 end-to-end checks passed.`);
} catch (error) {
  console.error(`FAIL after ${passed} checks: ${error.message.split("\n").slice(0, 6).join("\n")}`);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close();
  await vite.close();
}
