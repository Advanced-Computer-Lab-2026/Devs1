import assert from "node:assert/strict";
import { createServer } from "vite";
import { chromium } from "playwright";
import { fileURLToPath } from "node:url";

export async function verifySwapNotificationInbox({ baseUrl, viewer, token }) {
  const root = fileURLToPath(new URL(".", import.meta.url));
  const vite = await createServer({ root, logLevel: "error", server: { host: "127.0.0.1", port: 0 } });
  await vite.listen();
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.addInitScript(({ viewer, token }) => {
      localStorage.setItem("gucUser", JSON.stringify(viewer)); localStorage.setItem("gucToken", token);
    }, { viewer, token });
    await page.route("https://fonts.googleapis.com/**", route => route.fulfill({ contentType: "text/css", body: "" }));
    await page.route("http://localhost:5000/api/**", async route => {
      const url = new URL(route.request().url());
      const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
      if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
      if (!url.pathname.startsWith("/api/notifications")) return route.fulfill({ headers, json: {} });
      const response = await route.fetch({ url: `${baseUrl}${url.pathname}${url.search}` });
      await route.fulfill({ response, headers: { ...response.headers(), ...headers } });
    });
    const url = `http://127.0.0.1:${vite.httpServer.address().port}/notifications`;
    await page.goto(url);
    for (const title of ["Schedule swap request withdrawn", "Schedule swap request expired", "Academic term deadline updated"]) {
      await page.getByRole("heading", { name: title, exact: true }).first().waitFor();
    }
    await page.locator(".notification-card").first().getByRole("button", { name: "Mark as read", exact: true }).click();
    await page.getByRole("article", { name: "Read notification", exact: true }).first().waitFor();
    await page.reload();
    await page.getByRole("article", { name: "Read notification", exact: true }).first().waitFor();
    for (const title of ["Schedule swap request withdrawn", "Schedule swap request expired", "Academic term deadline updated"]) {
      assert(await page.getByRole("heading", { name: title, exact: true }).count() > 0);
    }
    assert.deepEqual(errors, []);
    console.log("PASS real inbox UI: all three persistent notice types render, survive reload, and support mark-as-read");
  } finally { await browser.close(); await vite.close(); }
}
