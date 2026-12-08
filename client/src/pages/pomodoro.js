import { ratioSegments } from "../../../shared/pomodoroPlan.mjs";

const positiveInterval = value => Number.isInteger(Number(value)) && Number(value) >= 1 && Number(value) <= 1440;
export const validInterval = value => positiveInterval(value) && Number(value) % 5 === 0;
export const validBreakInterval = value => value === 0 || value === "0" || validInterval(value);

// Every segment consumes part of the task's fixed total, including breaks.
export function pomodoroSegments(totalMinutes, workMinutes, breakMinutes) {
  // Older saved sessions may use one-minute periods; preserve their countdowns.
  if (!Number.isFinite(totalMinutes) || totalMinutes <= 0 || !positiveInterval(workMinutes) ||
    !(breakMinutes === 0 || breakMinutes === "0" || positiveInterval(breakMinutes))) return [];
  const totalMs = totalMinutes * 60000, segments = [];
  if (Number(breakMinutes) === 0) return [{ kind: "WORK", startMs: 0, endMs: totalMs }];
  let startMs = 0, kind = "WORK";
  while (startMs < totalMs) {
    const lengthMs = Math.min((kind === "WORK" ? Number(workMinutes) : Number(breakMinutes)) * 60000, totalMs - startMs);
    segments.push({ kind, startMs, endMs: startMs + lengthMs });
    startMs += lengthMs;
    kind = kind === "WORK" && Number(breakMinutes) > 0 ? "BREAK" : "WORK";
  }
  return segments;
}

export function currentPomodoroSegment(segments, elapsedMs) {
  return segments.find(segment => elapsedMs < segment.endMs) || null;
}

export function focusedTimeMs(session) {
  const plan = Number.isInteger(session.breakCount)
    ? ratioSegments(session.durationMinutes, session.totalBreakMinutes, session.breakCount)
    : pomodoroSegments(session.durationMinutes, session.workMinutes ?? session.durationMinutes, session.breakMinutes ?? 0);
  const elapsed = Math.max(0, Number(session.elapsedMs) || 0);
  return plan.filter(segment => segment.kind === "WORK").reduce((sum, segment) => sum + Math.max(0, Math.min(segment.endMs, elapsed) - segment.startMs), 0);
}
