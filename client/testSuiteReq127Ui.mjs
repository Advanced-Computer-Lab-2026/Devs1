import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createServer } from "vite";

export async function runReq127Ui({ baseUrl, coordinator, token }) {
  const moduleName = process.env.FINANCIAL_RECORDS_PLAYWRIGHT_MODULE || "playwright";
  const imported = await import(path.isAbsolute(moduleName) ? pathToFileURL(moduleName).href : moduleName);
  const { chromium } = imported.default || imported;
  const root = fileURLToPath(new URL(".", import.meta.url));
  const vite = await createServer({
    root,
    configFile: path.join(root, "vite.config.js"),
    logLevel: "error",
    server: { host: "127.0.0.1", port: 0 },
  });
  let browser;
  const errors = [];
  let failExport = false;
  let exportQuery = null;
  try {
    await vite.listen();
    const webUrl = `http://127.0.0.1:${vite.httpServer.address().port}`;
    browser = await chromium.launch({ channel: process.env.FINANCIAL_RECORDS_BROWSER_CHANNEL || "msedge", headless: true });
    const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1440, height: 1000 } });
    await context.addInitScript(({ user, tokenValue }) => {
      localStorage.setItem("gucToken", tokenValue);
      localStorage.setItem("gucUser", JSON.stringify(user));
    }, {
      user: { id: String(coordinator._id), role: coordinator.role, fullName: coordinator.fullName, email: coordinator.email },
      tokenValue: token(coordinator).replace(/^Bearer\s+/, ""),
    });
    await context.route("http://localhost:5000/**", async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === "/api/financial-records/export.csv") {
        exportQuery = url.searchParams;
        if (failExport) return route.fulfill({ status: 500, json: { message: "Unable to export financial records." } });
      }
      if (url.pathname.startsWith("/api/financial-records")) {
        const response = await route.fetch({ url: `${baseUrl}${url.pathname}${url.search}` });
        return route.fulfill({ response });
      }
      return route.fulfill({ json: { notifications: [], unreadCount: 0, count: 0 } });
    });
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    page.on("pageerror", (error) => errors.push(error.message));

    await page.goto(`${webUrl}/financial-records?page=99&status=PAID&settlementOption=WALLET`);
    await page.getByText("No financial records on this page.", { exact: true }).waitFor();
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export CSV", exact: true }).click();
    const download = await downloadPromise;
    const downloadedCsv = await fs.readFile(await download.path(), "utf8");
    assert.equal(download.suggestedFilename(), "extra-hours-financial-records.csv");
    assert.match(downloadedCsv, /PAYMENT-ONE/);
    assert.match(downloadedCsv, /HYPERLINK/);
    assert.equal(downloadedCsv.split("\r\n").length, 3, "all matching filtered rows export despite page 99 being empty");
    assert.equal(exportQuery.get("status"), "PAID");
    assert.equal(exportQuery.get("settlementOption"), "WALLET");
    assert.equal(exportQuery.has("page"), false, "the current pagination state is excluded from the export");
    await page.getByRole("status").filter({ hasText: "Filtered financial records exported." }).waitFor();

    failExport = true;
    await page.getByRole("button", { name: "Export CSV", exact: true }).click();
    await page.getByRole("alert").filter({ hasText: "Unable to export financial records." }).waitFor();
    assert.deepEqual(errors, []);
    await context.close();
    console.log("  ✓ Req 127 browser export downloads the filtered CSV and shows an export error");
  } finally {
    if (browser) await browser.close();
    await vite.close();
  }
}
