const normalizeRoomCode = (value) => String(value || "").trim().replace(/\s+/g, " ").toUpperCase();

// Preserve special campus labels; do not invent floors for B1.01 or C5.BASE.
const parseRoomCode = (value) => {
  const code = normalizeRoomCode(value);
  const prefix = code.match(/^([A-Z])(\d+)?\./);
  const numbered = code.match(/^[A-Z]\d*\.(\d)(\d{2})(?=$|[\s-])/);
  return {
    code,
    building: prefix?.[1] || null,
    section: prefix?.[2] ? Number(prefix[2]) : null,
    floor: numbered ? Number(numbered[1]) : null,
    roomNumber: numbered?.[2] || null,
  };
};

// A suffix such as CAD Lab or -MD describes the same physical numbered room.
const roomLocationKeys = (value) => {
  const code = normalizeRoomCode(value);
  const keys = code.match(/(?<![A-Z0-9.])(?:[A-Z]\d*\.[A-Z0-9]+|H\d+)(?![A-Z0-9.])/g);
  return keys?.length ? keys : [code];
};

module.exports = { normalizeRoomCode, parseRoomCode, roomLocationKeys };
