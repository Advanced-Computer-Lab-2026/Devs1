import assert from "node:assert/strict";
import { defaultBreakMinutes, maxBreakCount, ratioSegments } from "../shared/pomodoroPlan.mjs";

const minutes = segments => segments.map(segment => [segment.kind, (segment.endMs - segment.startMs) / 60000]);
assert.equal(defaultBreakMinutes(60), 10);
assert.deepEqual(minutes(ratioSegments(60, 10, 1)), [["WORK", 25], ["BREAK", 10], ["WORK", 25]]);
assert.deepEqual(minutes(ratioSegments(60, 10, 2)), [["WORK", 20], ["BREAK", 5], ["WORK", 15], ["BREAK", 5], ["WORK", 15]]);
assert.deepEqual(minutes(ratioSegments(60, 0, 0)), [["WORK", 60]]);
assert.equal(maxBreakCount(60, 10), 2);
for (const input of [[60, 10, 3], [60, 5, 2], [60, 55, 1], [60, 10, 0], [60, 0, 1], [60, 6, 1], [60, 10, 1.5], [60, -5, 1]]) assert.deepEqual(ratioSegments(...input), []);
for (let total = 15; total <= 1440; total += 15) {
  for (let rest = 5; rest <= total - 10; rest += 5) {
    const maximum = maxBreakCount(total, rest);
    for (const count of new Set([1, maximum])) {
      const segments = ratioSegments(total, rest, count);
      assert.equal(segments.at(-1).endMs, total * 60000);
      assert.equal(segments.filter(segment => segment.kind === "BREAK").length, count);
      assert.equal(segments.filter(segment => segment.kind === "BREAK").reduce((sum, segment) => sum + segment.endMs - segment.startMs, 0), rest * 60000);
      segments.forEach((segment, index) => {
        assert.equal(segment.startMs, index ? segments[index - 1].endMs : 0);
        assert(segment.endMs > segment.startMs);
        assert.equal((segment.endMs - segment.startMs) % 300000, 0);
      });
      assert.equal(segments[0].kind, "WORK"); assert.equal(segments.at(-1).kind, "WORK");
    }
  }
}
console.log("PASS ratio allocation, exact totals, even five-minute periods, available break counts, zero breaks and all supported task durations");
