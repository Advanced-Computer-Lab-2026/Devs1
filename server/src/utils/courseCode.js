const normalizeCourseCode = (value) => {
  const normalized = String(value ?? "")
    .trim()
    .toUpperCase()
    .replace(/\s+/g, " ");

  // Store the catalogue's conventional spelling for codes such as CSEN701.
  const compactNumericCode = normalized.match(/^([A-Z]+)\s*(\d+)$/);
  return compactNumericCode
    ? `${compactNumericCode[1]} ${compactNumericCode[2]}`
    : normalized;
};

// Used for uniqueness checks so CSEN701 and CSEN 701 are treated as the same
// course code even if a legacy record was stored before canonicalization.
const courseCodeKey = (value) => normalizeCourseCode(value).replace(/[\s-]/g, "");

module.exports = { normalizeCourseCode, courseCodeKey };
