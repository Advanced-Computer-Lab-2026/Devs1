const DAYS = new Set(['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY']);
const DAY_TYPES = new Set(['PREFERRED_DAY', 'AVOIDED_DAY', 'DESIRED_DAY_OFF']);
const TIME_TYPES = new Set(['PREFERRED_TIME_RANGE', 'AVOIDED_TIME_RANGE']);
const COMPONENTS = new Set(['LECTURE', 'TUTORIAL', 'LAB']);

const PREDEFINED_TIME_SLOTS = Object.freeze([
  Object.freeze({ slot: 1, key: 'FIRST', label: 'First slot', start: '08:15', end: '09:45' }),
  Object.freeze({ slot: 2, key: 'SECOND', label: 'Second slot', start: '10:00', end: '11:30' }),
  Object.freeze({ slot: 3, key: 'THIRD', label: 'Third slot', start: '11:45', end: '13:15' }),
  Object.freeze({ slot: 4, key: 'FOURTH', label: 'Fourth slot', start: '13:45', end: '15:15' }),
  Object.freeze({ slot: 5, key: 'FIFTH', label: 'Fifth slot', start: '15:45', end: '17:15' }),
]);

const PREDEFINED_SLOT_KEYS = new Set(
  PREDEFINED_TIME_SLOTS.map((item) => `${item.start}-${item.end}`)
);

const plainObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const keysAre = (value, keys) => Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));

const isPredefinedTimeSlot = (start, end) =>
  typeof start === 'string' && typeof end === 'string' && PREDEFINED_SLOT_KEYS.has(`${start}-${end}`);

const isValidPreferenceValue = (type, value) => {
  if (DAY_TYPES.has(type)) return typeof value === 'string' && DAYS.has(value);
  if (TIME_TYPES.has(type)) {
    return plainObject(value) && (keysAre(value, ['start', 'end']) ||
      (keysAre(value, ['start', 'end', 'day']) && DAYS.has(value.day))) &&
      isPredefinedTimeSlot(value.start, value.end);
  }
  if (type === 'PREFERRED_GROUP') {
    return plainObject(value) && keysAre(value, ['courseCode', 'componentType', 'groupNumber']) &&
      typeof value.courseCode === 'string' && value.courseCode.trim().length > 0 &&
      value.courseCode.length <= 30 && COMPONENTS.has(value.componentType) &&
      Number.isInteger(value.groupNumber) && value.groupNumber >= 1 && value.groupNumber <= 999;
  }
  return false;
};

module.exports = {
  PREDEFINED_TIME_SLOTS,
  isPredefinedTimeSlot,
  isValidPreferenceValue,
};
