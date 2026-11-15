const DAYS = new Set(['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY']);
const DAY_TYPES = new Set(['PREFERRED_DAY', 'AVOIDED_DAY', 'DESIRED_DAY_OFF']);
const TIME_TYPES = new Set(['PREFERRED_TIME_RANGE', 'AVOIDED_TIME_RANGE']);
const COMPONENTS = new Set(['LECTURE', 'TUTORIAL', 'LAB']);
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const plainObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const keysAre = (value, keys) => Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));

const isValidPreferenceValue = (type, value) => {
  if (DAY_TYPES.has(type)) return typeof value === 'string' && DAYS.has(value);
  if (TIME_TYPES.has(type)) {
    return plainObject(value) && (keysAre(value, ['start', 'end']) ||
      (keysAre(value, ['start', 'end', 'day']) && DAYS.has(value.day))) &&
      typeof value.start === 'string' && typeof value.end === 'string' &&
      TIME.test(value.start) && TIME.test(value.end) && value.start < value.end;
  }
  if (type === 'PREFERRED_GROUP') {
    return plainObject(value) && keysAre(value, ['courseCode', 'componentType', 'groupNumber']) &&
      typeof value.courseCode === 'string' && value.courseCode.trim().length > 0 &&
      value.courseCode.length <= 30 && COMPONENTS.has(value.componentType) &&
      Number.isInteger(value.groupNumber) && value.groupNumber >= 1 && value.groupNumber <= 999;
  }
  return false;
};

module.exports = { isValidPreferenceValue };
