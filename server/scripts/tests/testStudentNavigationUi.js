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

    const routes = [
      ["/notifications", "/home"],
      ["/my/profile", "/home"],
      ["/courses", "/home"],
      ["/my/academic-history", "/home"],
      ["/my/wallet", "/home"],
      ["/my/payment-history", "/home"],
      ["/my/graduation-plans", "/home"],
      ["/my/exit-exam-requests", "/home"],
      ["/my/extra-hours-requests", "/home"],
      ["/my/scheduling-preferences", "/home"],
      ["/my/schedule", "/home"],
      ["/my/slot-change-requests", "/home"],
      ["/schedule/swap-groups", "/my/schedule"],
      ["/schedule/swap-requests", "/my/schedule"],
      ["/my/extra-hours-requests/000000000000000000000001/receipt", "/my/extra-hours-requests"],
      ["/my/extra-hours-payment/000000000000000000000001", "/my/extra-hours-requests"],
    ];
    for (const [route, parent] of routes) {
      await page.goto(`${env.ui}/schedule/swap-requests`);
      await page.goto(`${env.ui}${route}`);
      const back = page.locator("a.page-back-button, a.back-link").first();
      await back.waitFor();
      assert.equal(new URL(await back.getAttribute("href"), env.ui).pathname, parent, route);
      await page.evaluate(() => window.history.replaceState({ ...window.history.state, idx: 2 }, ""));
      await back.click();
      await page.waitForURL((url) => url.pathname === parent);
    }
    console.log(`PASS normal-student navigation: ${routes.length} back links reach their parent routes`);
  } finally {
    if (browser) await browser.close();
    await env.close();
  }
}

run().catch((error) => { console.error(error); process.exitCode = 1; });
