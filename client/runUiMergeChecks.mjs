// Only these audited suites use wholly isolated browser API responses.
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, existsSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const root = fileURLToPath(new URL(".", import.meta.url));
const output = fileURLToPath(new URL("../docs/integration-2026-11-09/browser-workflows/", import.meta.url));
const allowed = ["testSuiteScheduleProcessing.mjs", "testSuiteSlotChangeRequests.mjs", "testSuiteSlotComparison.mjs", "testSuitePendingWork.mjs", "testSuiteScheduleHistory.mjs", "testSuiteExtraHoursHistory.mjs"];
const requested = process.argv.slice(2);
if (requested.some(name => !allowed.includes(name))) throw new Error("Only audited fixture suites are allowed.");
const suites = requested.length ? requested : allowed;
mkdirSync(output, { recursive: true });
const report = join(output, "results.json");
const results = requested.length && existsSync(report) ? JSON.parse(readFileSync(report, "utf8")).filter(entry => !suites.includes(entry.suite)) : [];
for (const suite of suites) {
  const result = spawnSync(process.execPath, ["--import", new URL("./mergeBrowserEnvironment.mjs", import.meta.url).href, join(root, suite)], {
    cwd: root, encoding: "utf8", windowsHide: true, timeout: 240000,
    env: { ...process.env, HISTORY_BROWSER_CHANNEL: "msedge" },
  });
  writeFileSync(join(output, suite + ".txt"), (result.stdout || "") + (result.stderr || ""));
  const record = { suite, exitCode: result.status, error: result.error?.message, summary: (result.stdout || "").trim().split(/\r?\n/).slice(-3) };
  results.push(record);
  writeFileSync(report, JSON.stringify(results, null, 2) + "\n");
  console.log(JSON.stringify(record));
}
process.exitCode = results.some(entry => entry.exitCode !== 0) ? 1 : 0;
