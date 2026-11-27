import assert from "node:assert/strict";
import { createServer } from "vite";
import { chromium } from "playwright";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL(".", import.meta.url));
const vite = await createServer({ root, logLevel: "error", server: { host: "127.0.0.1", port: 0 },
  plugins: [{ name: "time-input-harness", configureServer(server) {
    server.middlewares.use("/__time-inputs", async (_req, res) => {
      res.setHeader("Content-Type", "text/html");
      res.end(await server.transformIndexHtml("/__time-inputs", '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/test-fixtures/timeInputHarness.jsx"></script></body></html>'));
    });
  } }],
});
let browser;
try {
  await vite.listen();
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 375, height: 812 }, locale: "en-GB" });
  await page.goto(`http://127.0.0.1:${vite.httpServer.address().port}/__time-inputs`);
  const period = page.getByLabel("Preference start AM or PM", { exact: true });
  await period.waitFor();
  assert.equal(await period.inputValue(), "AM");
  assert.equal(await page.getByLabel("Preference start hour", { exact: true }).inputValue(), "12");
  console.log("PASS midnight displays 12 AM under a 24-hour browser locale");
  await period.selectOption("PM");
  assert.equal(await page.getByLabel("Stored time", { exact: true }).textContent(), "12:15");
  await page.getByLabel("Preference start hour", { exact: true }).selectOption("1");
  await page.getByLabel("Preference start minute", { exact: true }).selectOption("42");
  assert.equal(await page.getByLabel("Stored time", { exact: true }).textContent(), "13:42");
  await period.selectOption("AM");
  assert.equal(await page.getByLabel("Stored time", { exact: true }).textContent(), "01:42");
  console.log("PASS noon, afternoon, arbitrary minutes and AM conversion retain HH:mm values");
  await page.getByLabel("deadline hour", { exact: true }).selectOption("5");
  await page.getByLabel("deadline AM or PM", { exact: true }).selectOption("PM");
  await page.getByLabel("Deadline date", { exact: true }).fill("12/04/2030");
  assert.equal(await page.getByLabel("Stored deadline", { exact: true }).textContent(), "2030-04-12T17:00");
  await page.getByLabel("Deadline date", { exact: true }).fill("");
  assert.equal(await page.getByLabel("Stored deadline", { exact: true }).textContent(), "Empty");
  console.log("PASS date-time combines local date and selected PM time, and optional date clears");
  const dateField = page.getByRole("textbox", { name: "Required date", exact: true });
  const submitDate = page.getByRole("button", { name: "Submit date", exact: true });
  const submittedDate = page.getByLabel("Submitted date", { exact: true });
  await submitDate.click();
  await page.getByText("Enter a date in dd/mm/yyyy format.", { exact: true }).waitFor();
  await dateField.fill("31/10/2026");
  await submitDate.click();
  await page.getByText("Enter a date on or after 01/11/2026.", { exact: true }).waitFor();
  assert.equal(await submittedDate.textContent(), "Empty");
  await dateField.fill("01/11/2026");
  await submitDate.click();
  assert.equal(await submittedDate.textContent(), "2026-11-01");
  await dateField.fill("01/12/2026");
  await submitDate.click();
  await page.getByText("Enter a date on or before 30/11/2026.", { exact: true }).waitFor();
  assert.equal(await submittedDate.textContent(), "2026-11-01");
  console.log("PASS missing date and both bounds block submission with day-first guidance");
  await page.getByRole("button", { name: "Toggle editing" }).click();
  assert.equal(await period.isDisabled(), true);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  console.log("PASS disabled editing and phone width");
} finally {
  if (browser) await browser.close();
  await vite.close();
}
