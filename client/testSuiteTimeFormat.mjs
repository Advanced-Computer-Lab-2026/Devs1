import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { formatTime, formatTimestamp } from "./src/utils/timeFormat.js";
const require = createRequire(import.meta.url);
const { formatTime: serverTime } = require("../server/src/utils/timeFormat.js");

for (const [value, expected] of [
  ["00:00", "12:00 AM"], ["00:15", "12:15 AM"], ["08:15", "8:15 AM"],
  ["11:59", "11:59 AM"], ["12:00", "12:00 PM"], ["12:30", "12:30 PM"],
  ["13:45", "1:45 PM"], ["23:59", "11:59 PM"], ["17:15:00", "5:15 PM"],
  [null, "—"], [undefined, "—"], ["", "—"], ["24:00", "—"], ["12:60", "—"], ["bad", "—"],
]) {
  assert.equal(formatTime(value), expected);
  assert.equal(serverTime(value), expected);
}
assert.match(formatTimestamp("2026-11-18T00:00:00Z", { timeZone: "UTC" }), /12:00 AM/);
assert.match(formatTimestamp("2026-11-18T12:00:00Z", { timeZone: "UTC" }), /12:00 PM/);
assert.match(formatTimestamp("2026-11-18T13:45:00Z", { timeZone: "Africa/Cairo" }), /3:45 PM/);
assert.equal(formatTimestamp(null), "—");
assert.equal(formatTimestamp("bad"), "—");
console.log("PASS 15 clock cases in frontend and backend; timestamp midnight, noon, Cairo timezone and invalid values");
