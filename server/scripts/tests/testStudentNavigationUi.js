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
    await page.getByLabel("University email", { exact: true }).fill(env.fixtures.accounts["swap-a"].email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.waitForURL("**/home");

    await page.locator('a.primary-button[href="/my/schedule"]').click();
    await page.waitForURL("**/my/schedule");
    await page.getByRole("link", { name: /View swap requests/i }).click();
    await page.waitForURL("**/schedule/swap-requests");

    const back = page.locator("a.page-back-button").first();
    await back.waitFor();
    await page.waitForFunction(() => Boolean(document.querySelector("a.page-back-button")?.getClientRects().length));
    const backBox = await back.boundingBox();
    const headingBox = await page.locator(".page-heading-frame").boundingBox();
    assert.ok(backBox && headingBox && backBox.x <= headingBox.x + 2 && backBox.y <= headingBox.y + 2,
      `Return control occupies the heading's top-left cutout: ${JSON.stringify({ backBox, headingBox })}`);
    assert.equal(await back.getAttribute("href"), "/my/schedule");
    await back.click();
    await page.waitForURL("**/my/schedule");
    await page.locator("a.page-back-button").first().click();
    await page.waitForURL("**/home");

    await page.locator('a.primary-button[href="/my/schedule"]').click();
    await page.waitForURL("**/my/schedule");
    await page.getByRole("link", { name: /View swap requests/i }).click();
    await page.waitForURL("**/schedule/swap-requests");
    await page.getByRole("link", { name: "Veyra Campus home", exact: true }).click();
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
      await rolePage.getByLabel("University email", { exact: true }).fill(env.fixtures.accounts[account].email);
      await rolePage.getByLabel("Password", { exact: true }).fill(password);
      await rolePage.getByRole("button", { name: "Sign in", exact: true }).click();
      await rolePage.waitForURL("**/home");
      await rolePage.goto(`${env.ui}${route}`);
      const roleBack = rolePage.locator("a.page-back-button").first();
      await roleBack.waitFor();
      assert.equal(await roleBack.getAttribute("href"), "/home", `${account} explicit return reaches Home`);
      assert.ok((await roleBack.boundingBox()).y < 240, `${account} return control is at the top`);
      await rolePage.getByRole("link", { name: "Veyra Campus home", exact: true }).click();
      await rolePage.waitForURL("**/home");
      await rolePage.close();
    }

    const recoveryPage = await browser.newPage();
    await recoveryPage.goto(`${env.ui}/forgot-password`);
    const recoveryBack = recoveryPage.getByRole("link", { name: /Back to sign in/ });
    await recoveryBack.waitFor();
    assert.equal(await recoveryBack.getAttribute("href"), "/login", "Recovery has an explicit sign-in return");
    assert.ok(await recoveryBack.isVisible(), "Recovery return is visible");
    await recoveryBack.click();
    await recoveryPage.waitForURL("**/login");
    await recoveryPage.goto(`${env.ui}/reset-password`);
    const resetBack = recoveryPage.getByRole("link", { name: /Back to sign in/ });
    await resetBack.waitFor();
    assert.equal(await resetBack.getAttribute("href"), "/login", "Direct-entry reset has an explicit sign-in return");
    await resetBack.click();
    await recoveryPage.waitForURL("**/login");
    await recoveryPage.close();

    console.log("PASS navigation: explicit return chain, top-left cutouts, role home links, recovery, direct-entry reset");
  } finally {
    if (browser) await browser.close();
    await env.close();
  }
}

run().catch((error) => { console.error(error); process.exitCode = 1; });
