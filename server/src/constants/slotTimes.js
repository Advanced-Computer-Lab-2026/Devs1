const SLOT_TIME_PAIRS = [
  { start: "08:15", end: "09:45" },
  { start: "10:00", end: "11:30" },
  { start: "11:45", end: "13:15" },
  { start: "13:45", end: "15:15" },
  { start: "15:45", end: "17:15" },
];

const SLOT_START_TIMES = SLOT_TIME_PAIRS.map(({ start }) => start);
const SLOT_END_TIMES = SLOT_TIME_PAIRS.map(({ end }) => end);

const SLOT_TIME_PAIR_KEYS = new Set(
  SLOT_TIME_PAIRS.map(({ start, end }) => `${start}-${end}`)
);

const isAllowedSlotTimePair = (start, end) =>
  SLOT_TIME_PAIR_KEYS.has(`${start}-${end}`);

module.exports = {
  SLOT_TIME_PAIRS,
  SLOT_START_TIMES,
  SLOT_END_TIMES,
  isAllowedSlotTimePair,
};
