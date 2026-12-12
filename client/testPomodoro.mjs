import assert from "node:assert/strict";
import { pomodoroSegments, currentPomodoroSegment, validInterval, validBreakInterval, focusedTimeMs } from "./src/pages/pomodoro.js";

for (const [elapsedMinutes, expectedFocus] of [[0, 0], [20, 20], [25, 25], [28, 25], [30, 25], [31, 26], [60, 50], [90, 50]]) {
  assert.equal(focusedTimeMs({ durationMinutes: 60, workMinutes: 25, breakMinutes: 5, elapsedMs: elapsedMinutes * 60000 }), expectedFocus * 60000, "Recorded focus excludes breaks and caps at the plan duration");
}
assert.equal(focusedTimeMs({ durationMinutes: 15, workMinutes: 15, breakMinutes: 0, elapsedMs: 900000 }), 900000);
assert.equal(focusedTimeMs({ durationMinutes: 60, totalBreakMinutes: 10, breakCount: 1, elapsedMs: 35 * 60000 }), 25 * 60000, "Historical ratio sessions exclude their breaks too");

const plan = pomodoroSegments(60, 25, 5);
assert.deepEqual(plan.map(segment => [segment.kind, (segment.endMs - segment.startMs) / 60000]), [
  ["WORK", 25], ["BREAK", 5], ["WORK", 25], ["BREAK", 5],
]);
assert.equal(plan.at(-1).endMs, 60 * 60000, "Breaks fit inside the task duration");
assert.equal(currentPomodoroSegment(plan, 25 * 60000 - 1).kind, "WORK");
assert.equal(currentPomodoroSegment(plan, 25 * 60000).kind, "BREAK");
assert.equal(currentPomodoroSegment(plan, 30 * 60000).kind, "WORK");
assert.equal(currentPomodoroSegment(plan, 60 * 60000), null);
assert.deepEqual(pomodoroSegments(15, 25, 5), [{ kind: "WORK", startMs: 0, endMs: 900000 }]);
assert.equal(pomodoroSegments(30, 20, 15).at(-1).endMs, 1800000, "Final break is shortened");
assert.equal(pomodoroSegments(45, 25, 5).at(-1).endMs, 2700000, "Final work period is shortened");
assert.equal(pomodoroSegments(60, 60, 0).length, 1, "Legacy sessions remain continuous");
assert.deepEqual(pomodoroSegments(60, 25, 0), [{ kind: "WORK", startMs: 0, endMs: 3600000 }], "Zero breaks means uninterrupted focus");
for (const value of [0, "0", 5, 10]) assert.equal(validBreakInterval(value), true);
for (const value of [-5, 1, 6, "", null, undefined]) assert.equal(validBreakInterval(value), false);
for (const value of ["", 0, -1, 1, 2, 6, 24, 26, 1.5, 1441, NaN, Infinity]) assert.equal(validInterval(value), false);
for (const value of [5, 10, "25", 1440]) assert.equal(validInterval(value), true);
assert.deepEqual(pomodoroSegments(60, 0, 5), []);
assert.deepEqual(pomodoroSegments(60, 25, ""), []);
for (const [total, work, rest] of [[15, 1, 1], [45, 17, 6], [1440, 1, 1], [60, 1440, 1440]]) {
  const segments = pomodoroSegments(total, work, rest);
  assert.equal(segments.at(-1).endMs, total * 60000);
  segments.forEach((segment, index) => {
    assert(segment.endMs > segment.startMs);
    assert.equal(segment.startMs, index ? segments[index - 1].endMs : 0);
  });
}
console.log("PASS Pomodoro totals, exact phase boundaries, partial final periods, short tasks, invalid settings and legacy sessions");
