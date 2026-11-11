const assert = require("node:assert/strict");
const { chromium } = require("../../../client/node_modules/playwright");
const { startWeek1 } = require("./helpers/week1Environment");
const { models, password } = require("./helpers/week1Fixtures");

async function run() {
  const env = await startWeek1({ ui: true });
  let browser;
  try {
    browser = await chromium.launch({ headless: true, channel: "msedge" });
    const page = await browser.newPage();
    await page.goto(`${env.ui}/login`);
    await page.getByLabel("University email", { exact: true }).fill(env.fixtures.accounts["swap-a"].email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.waitForURL("**/home");
    await page.goto(`${env.ui}/schedule/swap-groups`);
    await page.getByRole("heading", { name: "Your Current Schedule" }).waitFor();
    assert.equal(await page.getByRole("link", { name: "Swap requests", exact: true }).getAttribute("href"), "/schedule/swap-requests");
    await page.getByLabel("Lecture 2 · Tutorial 2", { exact: true }).check();
    await page.getByRole("button", { name: "Submit swap request" }).click();
    await page.getByText(/You already have an open request for Lecture 2 · Tutorial 2/).waitFor();
    await page.goto(`${env.ui}/schedule/swap-requests`);
    const submittedText = await page.getByText(/^Submitted /).first().innerText();
    assert.doesNotMatch(submittedText, /:\d{2}:\d{2}/);
    const openColor = await page.locator('.swap-request-history .status-badge[data-status="open"]').evaluate(
      (element) => getComputedStyle(element).backgroundColor
    );
    await page.goto(`${env.ui}/my/schedule`);
    await page.getByRole("link", { name: /Submit swap request/i }).waitFor();
    await page.goto(`${env.ui}/schedule/swap-groups`);
    await page.getByText(/You already have an open request for Lecture 2 · Tutorial 2/).waitFor();

    await models.AcademicTerm.updateOne(
      { _id: env.fixtures.term._id },
      { $set: { wholeScheduleSwapDeadline: new Date(Date.now() + 5000) } },
      { runValidators: true }
    );
    await page.reload();
    await page.getByText(/You already have an open request for Lecture 2 · Tutorial 2/).waitFor();
    await page.getByText("The academic term’s swap deadline has passed. You can no longer submit a swap request.").waitFor({ timeout: 10000 });
    assert.equal(await page.getByText(/You already have an open request/).count(), 0);
    assert.equal(await page.getByRole("button", { name: "Submit swap request" }).isDisabled(), true);
    const request = await models.WholeScheduleSwapRequest.findOne({ requester: env.fixtures.students["swap-a"]._id }).lean();
    assert.equal(request.status, "EXPIRED");
    assert.ok(request.expiredAt);
    await page.goto(`${env.ui}/schedule/swap-requests`);
    const expiredColor = await page.locator('.swap-request-history .status-badge[data-status="expired"]').evaluate(
      (element) => getComputedStyle(element).backgroundColor
    );
    assert.equal(expiredColor, "rgb(254, 226, 226)");
    assert.notEqual(openColor, expiredColor);
    await page.getByText("This request expired because the academic term’s schedule swap deadline passed. It can no longer be completed.").waitFor();
    await page.goto(`${env.ui}/my/schedule`);
    await page.getByText("The academic term’s schedule swap deadline has passed. You can no longer submit a swap request.").waitFor();
    assert.equal(await page.getByRole("button", { name: /Submit swap request/i }).isDisabled(), true);
    await page.getByRole("link", { name: /View swap requests/i }).click();
    await page.getByText("This request expired because the academic term’s schedule swap deadline passed. It can no longer be completed.").waitFor();
    await models.AcademicTerm.updateOne(
      { _id: env.fixtures.term._id },
      { $set: { wholeScheduleSwapDeadline: new Date(Date.now() + 60 * 60 * 1000) } },
      { runValidators: true }
    );
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await page.locator('.swap-request-history .status-badge[data-status="open"]').waitFor();
    assert.equal(await page.getByText("This request expired because the academic term’s schedule swap deadline passed. It can no longer be completed.").count(), 0);
    const reopened = await models.WholeScheduleSwapRequest.findById(request._id).lean();
    assert.equal(reopened.status, "OPEN");
    assert.equal(reopened.expiredAt, undefined);
    await page.goto(`${env.ui}/my/schedule`);
    await page.getByRole("link", { name: /Submit swap request/i }).waitFor();
    await page.goto(`${env.ui}/schedule/swap-groups`);
    await page.getByText(/You already have an open request for Lecture 2 · Tutorial 2/).waitFor();
    console.log("PASS swap deadline: expiry and reopening follow the current term deadline across history and submission pages");
  } finally {
    if (browser) await browser.close();
    await env.close();
  }
}

run().catch((error) => { console.error(error); process.exitCode = 1; });
