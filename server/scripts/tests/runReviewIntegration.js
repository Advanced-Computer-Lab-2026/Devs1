// Fixed, audited API/browser review suites. Never run configured-server entrypoints
// or arbitrary test globs; every database suite below selects local memory DBs.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const root = path.resolve(__dirname, "../../..");
const output = path.join(root, "docs/review-2026-11-10/integration");
const binary = path.join(os.homedir(), ".cache/mongodb-binaries/mongod-x64-win32-6.0.14.exe");
assert(fs.existsSync(binary), "Cached Mongo 6.0.14 is required; downloads are disabled.");
const suites = {
  "deferred-settlement": { script: "testReq93DeferredSettlement.js", args: [], database: "owned local MongoMemoryReplSet" },
  "financial-adjustments": { script: "testFinancialAdjustments.js", args: ["--integration", "--memory"], database: "owned local MongoMemoryReplSet" },
  "extra-hours-filter": { script: "testReq85.js", args: [], database: "controlled model stubs only" },
  "week1-workflows": { script: "testWeek1.js", args: [], database: "owned local MongoMemoryReplSet" },
  "deferred-settlement-ui": { script: "testReq93DeferredSettlement.js", args: ["--ui"], database: "owned local MongoMemoryReplSet" },
  "gateway-retry-ui": { script: "testReq94_95_96.js", args: ["--integration", "--ui"], database: "owned local MongoMemoryReplSet" },
};
const requested = process.argv.slice(2);
for (const name of requested) assert(Object.hasOwn(suites, name), `Unreviewed suite rejected: ${name}`);
const names = requested.length ? requested : Object.keys(suites);
fs.mkdirSync(output, { recursive: true });
const report = path.join(output, "results.json");
const results = requested.length && fs.existsSync(report)
  ? JSON.parse(fs.readFileSync(report, "utf8")).filter(result => !names.includes(result.suite)) : [];

for (const name of names) {
  const suite = suites[name];
  const ownedTemp = fs.mkdtempSync(path.join(os.tmpdir(), "devs1-review-integration-"));
  const startedAt = new Date().toISOString();
  console.log(`START ${name}: ${suite.script} ${suite.args.join(" ")} (${suite.database})`);
  const result = spawnSync(process.execPath, ["--require", path.join(__dirname, "helpers/mergeMemorySafety.js"),
    path.join(__dirname, suite.script), ...suite.args], {
    cwd: path.join(root, "server"), encoding: "utf8", windowsHide: true, timeout: 240000,
    maxBuffer: 8 * 1024 * 1024,
    env: { ...process.env, MONGODB_URI: "", TEST_MONGODB_URI: "", EMAIL_MODE: "console", NODE_ENV: "test",
      MONGOMS_RUNTIME_DOWNLOAD: "false", MONGOMS_SYSTEM_BINARY: binary, MONGOMS_VERSION: "6.0.14",
      TEMP: ownedTemp, TMP: ownedTemp },
  });
  const log = (result.stdout || "") + (result.stderr || "");
  const stdoutLines = (result.stdout || "").trim().split(/\r?\n/);
  fs.writeFileSync(path.join(output, `${name}.txt`), log);
  const record = { suite: name, script: suite.script, args: suite.args, database: suite.database,
    exitCode: result.status, error: result.error?.message || null, signal: result.signal || null,
    startedAt, completedAt: new Date().toISOString(), ownedTemp,
    summary: stdoutLines.slice(-6),
    stderrTail: (result.stderr || "").trim().split(/\r?\n/).filter(Boolean).slice(-4) };
  if (name === "week1-workflows") {
    const detailedReport = path.join(root, "docs/testing/week1-results.json");
    if (fs.existsSync(detailedReport) && fs.statSync(detailedReport).mtimeMs >= Date.parse(startedAt)) {
      const source = fs.readFileSync(detailedReport, "utf8");
      const data = JSON.parse(source);
      fs.writeFileSync(path.join(output, "week1-workflows-cases.json"), source);
      record.detailedReport = "week1-workflows-cases.json";
      record.refreshedSourceReport = "docs/testing/week1-results.json";
      const cases = Array.isArray(data) ? data : data.results;
      if (Array.isArray(cases)) {
        record.cases = { passed: cases.filter(item => item.status === "PASS").length,
          failed: cases.filter(item => item.status === "FAIL").length, total: cases.length };
        record.failures = cases.filter(item => item.status === "FAIL")
          .map(({ key, title, expected, error }) => ({ key, title, expected, error }));
      }
    }
  }
  results.push(record);
  fs.writeFileSync(report, JSON.stringify(results, null, 2) + "\n");
  console.log(JSON.stringify(record));
}
process.exitCode = results.some(result => result.exitCode !== 0) ? 1 : 0;
