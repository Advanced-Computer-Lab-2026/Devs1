import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { formatTime, formatTimestamp } from "./src/utils/timeFormat.js";
import { formatDate, parseDisplayDate } from "./src/utils/dateFormat.js";
const require = createRequire(import.meta.url);
const { formatTime: serverTime } = require("../server/src/utils/timeFormat.js");
const { formatDate: serverDate, formatTimestamp: serverTimestamp } = require("../server/src/utils/dateFormat.js");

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

assert.equal(parseDisplayDate("07/02/2026"), "2026-02-07");
assert.equal(parseDisplayDate("29/02/2024"), "2024-02-29");
for (const invalid of ["29/02/2026", "31/04/2026", "13/13/2026", "2026-02-07", "7/2/2026", "01/01/0000", ""]) {
  assert.equal(parseDisplayDate(invalid), "");
}
assert.equal(formatDate("2026-02-07", { timeZone: "America/Los_Angeles" }), "07/02/2026");
assert.equal(formatDate("2026-02-30"), "—");
assert.equal(formatTimestamp("2026-02-07", { timeZone: "America/Los_Angeles" }), "07/02/2026");
const cairoMidnight = "2026-02-07T22:05:46Z";
assert.equal(formatTimestamp(cairoMidnight, { timeZone: "Africa/Cairo" }), "08/02/2026, 12:05 AM");
assert.equal(serverTimestamp(cairoMidnight), "08/02/2026, 12:05 AM");
assert.equal(serverDate(cairoMidnight), "08/02/2026");
console.log("PASS display dates, leap days, invalid dates, ISO calendar dates and Cairo midnight");
