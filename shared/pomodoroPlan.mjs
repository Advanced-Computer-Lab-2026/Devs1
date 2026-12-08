const validTotal = total => Number.isInteger(total) && total >= 15 && total <= 1440 && total % 5 === 0;

export function defaultBreakMinutes(total) {
  return validTotal(total) ? Math.max(5, Math.min(total - 10, Math.round(total / 30) * 5)) : 0;
}

export function maxBreakCount(total, breakMinutes) {
  if (!validTotal(total) || !Number.isInteger(breakMinutes) || breakMinutes < 5 || breakMinutes % 5 !== 0) return 0;
  return Math.max(0, Math.min(breakMinutes / 5, (total - breakMinutes) / 5 - 1));
}

// Split whole five-minute blocks evenly, giving any remainder to earlier periods.
export function ratioSegments(total, breakMinutes, breakCount) {
  if (!validTotal(total) || !Number.isInteger(breakCount) || breakCount < 0 || !Number.isInteger(breakMinutes) || breakMinutes < 0 || breakMinutes % 5 !== 0) return [];
  if (breakCount === 0) return breakMinutes === 0 ? [{ kind: "WORK", startMs: 0, endMs: total * 60000 }] : [];
  if (breakCount > maxBreakCount(total, breakMinutes)) return [];
  const split = (blocks, count, index) => Math.floor(blocks / count) + (index < blocks % count ? 1 : 0);
  const segments = [];
  let startMs = 0;
  const add = (kind, blocks) => {
    const endMs = startMs + blocks * 300000;
    segments.push({ kind, startMs, endMs }); startMs = endMs;
  };
  for (let index = 0; index <= breakCount; index++) {
    add("WORK", split((total - breakMinutes) / 5, breakCount + 1, index));
    if (index < breakCount) add("BREAK", split(breakMinutes / 5, breakCount, index));
  }
  return segments;
}
