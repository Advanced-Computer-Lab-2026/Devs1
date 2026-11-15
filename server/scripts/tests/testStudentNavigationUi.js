const assert = require("node:assert/strict");
const { chromium } = require("../../../client/node_modules/playwright");
const { startWeek1 } = require("./helpers/week1Environment");
const { password } = require("./helpers/week1Fixtures");

async function run() {
  const env = await startWeek1({ ui: true });
  let browser;
  try {
    browser = await chromium.launch({ headless: true, channel: "msedge" });
    const page = await browser.newPage();
    page.setDefaultTimeout(12000);
    await page.goto(`${env.ui}/login`);
    await page.getByLabel("Email").fill(env.fixtures.accounts["swap-a"].email);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: /log in/i }).click();
    await page.waitForURL("**/home");

    await page.getByRole("link", { name: /View Schedule/i }).click();
    await page.waitForURL("**/my/schedule");
    await page.getByRole("link", { name: /View swap requests/i }).click();
    await page.waitForURL("**/schedule/swap-requests");

    const back = page.locator("a.page-back-button").first();
    await back.waitFor();
    await page.waitForFunction(() => Boolean(document.querySelector("a.page-back-button")?.getClientRects().length));
    const backBox = await back.boundingBox();
    const brandBox = await page.locator("a.home-brand").first().boundingBox();
    assert.ok(backBox && brandBox && backBox.x < brandBox.x && backBox.y < 160,
      `Back control is at the top left: ${JSON.stringify({ backBox, brandBox })}`);
    await back.click();
    await page.waitForURL("**/my/schedule");
    await page.locator("a.page-back-button").first().click();
    await page.waitForURL("**/home");

    await page.getByRole("link", { name: /View Schedule/i }).click();
    await page.waitForURL("**/my/schedule");
    await page.getByRole("link", { name: /View swap requests/i }).click();
    await page.waitForURL("**/schedule/swap-requests");
    await page.locator("a.home-brand").first().click();
    await page.waitForURL("**/home");

    await page.goto(`${env.ui}/my/profile`);
    await page.locator("a.page-back-button").first().click();
    await page.waitForURL("**/home");

    for (const [account, route] of [
      ["advisor", "/advising/students"],
      ["coordinator", "/coordinator/students"],
      ["admin", "/admin/course-offerings"],
    ]) {
      const rolePage = await browser.newPage();
      await rolePage.goto(`${env.ui}/login`);
      await rolePage.getByLabel("Email").fill(env.fixtures.accounts[account].email);
      await rolePage.getByLabel("Password").fill(password);
      await rolePage.getByRole("button", { name: /log in/i }).click();
      await rolePage.waitForURL("**/home");
      await rolePage.goto(`${env.ui}${route}`);
      const roleBack = rolePage.locator("a.page-back-button").first();
      await roleBack.waitFor();
      assert.ok((await roleBack.boundingBox()).y < 160, `${account} Back control is at the top`);
      await rolePage.locator("a.home-brand").first().click();
      await rolePage.waitForURL("**/home");
      await rolePage.close();
    }

    const recoveryPage = await browser.newPage();
    await recoveryPage.goto(`${env.ui}/forgot-password`);
    const recoveryBack = recoveryPage.locator("a.auth-page-back");
    await recoveryBack.waitFor();
    assert.ok((await recoveryBack.boundingBox()).y < 100, "Recovery Back control is at the top");
    await recoveryBack.click();
    await recoveryPage.waitForURL("**/login");
    await recoveryPage.goto(`${env.ui}/reset-password`);
    assert.ok((await recoveryPage.locator("a.auth-page-back").boundingBox()).y < 100,
      "Reset Back control is at the top");
    await recoveryPage.close();

    console.log("PASS navigation: history chain, top-left controls, role home links, recovery, direct-entry fallback");
  } finally {
    if (browser) await browser.close();
    await env.close();
  }
}

run().catch((error) => { console.error(error); process.exitCode = 1; });
