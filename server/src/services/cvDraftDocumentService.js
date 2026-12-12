const escapeRtf = (value) => Array.from(String(value ?? "")).map((character) => {
  const codePoint = character.codePointAt(0);
  if (character === "\n") return "\\line ";
  if (character === "\r") return "";
  if (character === "\t") return "\\tab ";
  if (codePoint < 32) return "";
  if (codePoint === 92 || codePoint === 123 || codePoint === 125) return `\\${character}`;
  if (codePoint < 127) return character;
  const units = codePoint > 0xffff
    ? [0xd800 + ((codePoint - 0x10000) >> 10), 0xdc00 + ((codePoint - 0x10000) & 0x3ff)]
    : [codePoint];
  return units.map((unit) => `\\u${unit > 0x7fff ? unit - 0x10000 : unit}?`).join("");
}).join("");

const clean = (value) => String(value ?? "").trim();

const renderCvDraftDocument = (cv) => {
  const blocks = [];
  const paragraph = (text, { bold = false, size = 20, color = 0, after = 100 } = {}) => {
    if (!clean(text)) return;
    blocks.push(`{\\pard\\sa${after}\\f0\\fs${size}\\cf${color}${bold ? "\\b" : ""} ${escapeRtf(text)}${bold ? "\\b0" : ""}\\par}`);
  };
  const heading = (title) => paragraph(title.toUpperCase(), { bold: true, size: 24, color: 2, after: 80 });
  const listSection = (title, values) => {
    const items = (values || []).map(clean).filter(Boolean);
    if (!items.length) return;
    heading(title);
    paragraph(items.join("  ·  "), { after: 180 });
  };
  const entriesSection = (title, entries, project = false) => {
    const fields = project ? ["title", "toolsUsed", "skills", "description"] : ["title", "organization", "location", "startDate", "endDate", "description"];
    const items = (entries || []).filter((entry) => fields.some((field) => clean(entry?.[field])));
    if (!items.length) return;
    heading(title);
    for (const entry of items) {
      paragraph(entry.title, { bold: true, after: 25 });
      const subline = project
        ? [clean(entry.toolsUsed) && `Tools used: ${clean(entry.toolsUsed)}`, clean(entry.skills) && `Skills: ${clean(entry.skills)}`].filter(Boolean).join("  ·  ")
        : [entry.organization, entry.location, [entry.startDate, entry.endDate].map(clean).filter(Boolean).join(" – ")].map(clean).filter(Boolean).join("  ·  ");
      paragraph(subline, { size: 18, color: 1, after: 50 });
      paragraph(entry.description, { size: 19, after: 160 });
    }
  };

  const fullName = clean(cv.contact?.fullName) || clean(cv.title) || "Curriculum Vitae";
  paragraph(fullName, { bold: true, size: 36, color: 3, after: 90 });
  if (clean(cv.contact?.fullName) && clean(cv.title)) paragraph(cv.title, { size: 22, color: 1, after: 100 });
  const contact = [cv.contact?.email, cv.contact?.phone, cv.contact?.location, cv.contact?.website, cv.contact?.linkedIn, cv.contact?.github].map(clean).filter(Boolean);
  if (contact.length) paragraph(contact.join("  ·  "), { size: 18, color: 1, after: 180 });
  if (clean(cv.summary)) { heading("Profile"); paragraph(cv.summary, { after: 180 }); }
  entriesSection("Education", cv.education);
  entriesSection("Experience", cv.experience);
  entriesSection("Projects", cv.projects, true);
  listSection("Skills", cv.skills);
  entriesSection("Certifications", cv.certifications);
  listSection("Languages", cv.languages);
  entriesSection("Activities & Leadership", cv.activities);

  const document = `{\\rtf1\\ansi\\ansicpg1252\\deff0{\\fonttbl{\\f0 Arial;}}{\\colortbl;\\red96\\green117\\blue120;\\red20\\green120\\blue138;\\red23\\green52\\blue58;}\\viewkind4\\uc1\\paperw11906\\paperh16838\\margl720\\margr720\\margt720\\margb720 ${blocks.join("\n")} }`;
  return Buffer.from(document, "ascii");
};

module.exports = { renderCvDraftDocument };
