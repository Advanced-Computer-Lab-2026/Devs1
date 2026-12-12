import { formatTime } from "./timeFormat";

export const PREDEFINED_SCHEDULING_SLOTS = [
  { key: "08:15-09:45", name: "First slot", start: "08:15", end: "09:45" },
  { key: "10:00-11:30", name: "Second slot", start: "10:00", end: "11:30" },
  { key: "11:45-13:15", name: "Third slot", start: "11:45", end: "13:15" },
  { key: "13:45-15:15", name: "Fourth slot", start: "13:45", end: "15:15" },
  { key: "15:45-17:15", name: "Fifth slot", start: "15:45", end: "17:15" },
].map((slot) => ({
  ...slot,
  label: `${slot.name} (${formatTime(slot.start)} – ${formatTime(slot.end)})`,
}));

export function findPredefinedSlot(value) {
  if (!value || typeof value !== "object") return null;
  return (
    PREDEFINED_SCHEDULING_SLOTS.find(
      (slot) => slot.start === value.start && slot.end === value.end
    ) || null
  );
}
