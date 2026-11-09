// Isolated merge regression runner. Never reads a configured database URI.
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { spawnSync } = require("node:child_process");

const root = path.resolve(__dirname, "../../..");
const output = path.join(root, "docs/integration-2026-11-09/memory-tests");
fs.mkdirSync(output, { recursive: true });
const binary = path.join(os.homedir(), ".cache/mongodb-binaries/mongod-x64-win32-6.0.14.exe");
if (!fs.existsSync(binary)) throw new Error("Cached Mongo executable is missing; downloads are disabled.");
const allSuites = ["testSuiteReq40.js", "testSuiteReq46.js", "testSuiteReq48.js", "testSuiteReq81_82.js", "testSuiteReq116.js", "testSuiteReq118_127.js", "testSuiteReq121.js", "testSuiteReq122.js", "testSuiteReq123.js", "testSuiteReq124.js", "testSuiteReq125.js"];
const requested = process.argv.slice(2);
if (requested.some(suite => !allSuites.includes(suite))) throw new Error("Only the audited suite names are allowed.");
const suites = requested.length ? requested : allSuites;
const previousReport = path.join(output, "results.json");
const results = requested.length && fs.existsSync(previousReport)
  ? JSON.parse(fs.readFileSync(previousReport, "utf8")).filter(result => !suites.includes(result.suite)) : [];
for (const suite of suites) {
  const ownedTemp = fs.mkdtempSync(path.join(os.tmpdir(), "devs1-merge-test-"));
  const result = spawnSync(process.execPath, ["--require", path.join(__dirname, "helpers/mergeMemorySafety.js"), path.join(__dirname, suite)], {
    cwd: path.join(root, "server"), encoding: "utf8", windowsHide: true, timeout: 240000,
    env: { ...process.env, MONGODB_URI: "", TEST_MONGODB_URI: "", MONGOMS_RUNTIME_DOWNLOAD: "false", MONGOMS_SYSTEM_BINARY: binary, MONGOMS_VERSION: "6.0.14", TEMP: ownedTemp, TMP: ownedTemp },
  });
  fs.writeFileSync(path.join(output, suite + ".txt"), (result.stdout || "") + (result.stderr || ""));
  const record = { suite, exitCode: result.status, error: result.error?.message, ownedTemp, summary: (result.stdout || "").trim().split(/\r?\n/).slice(-3) };
  results.push(record);
  fs.writeFileSync(path.join(output, "results.json"), JSON.stringify(results, null, 2));
  console.log(JSON.stringify(record));
}
process.exitCode = results.some(result => result.exitCode !== 0) ? 1 : 0;
