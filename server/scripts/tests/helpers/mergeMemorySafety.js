// Fail closed before a merge test can start an isolated Mongo instance.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { resolveConfig, ResolveConfigVariables: options } = require("mongodb-memory-server-core/lib/util/resolveConfig");
assert.equal(resolveConfig(options.RUNTIME_DOWNLOAD), "false", "Mongo downloads must be disabled.");
assert.equal(resolveConfig(options.VERSION), "6.0.14", "Use the explicitly selected cached Mongo version.");
assert.ok(fs.existsSync(resolveConfig(options.SYSTEM_BINARY)), "A real cached executable is required.");
assert.equal(process.env.MONGODB_URI, "", "Do not inherit the configured database.");
assert.equal(process.env.TEST_MONGODB_URI, "", "Do not inherit a shared test database.");
