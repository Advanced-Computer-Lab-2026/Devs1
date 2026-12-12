const PDFDocument = require("pdfkit");

const COLORS = { ink: "#17343a", accent: "#14788a", muted: "#607578", line: "#cbd9da", pale: "#eaf4f4" };
const MARGIN = 42;

const renderCvDraftPdf = (cv) => new Promise((resolve, reject) => {
  const doc = new PDFDocument({
    size: "A4",
    margin: MARGIN,
    bufferPages: true,
    info: {
      Title: cv.title || "Student CV",
      Author: cv.contact?.fullName || "Student",
      Subject: "Curriculum vitae",
    },
  });
  const chunks = [];
  doc.on("data", (chunk) => chunks.push(chunk));
  doc.on("end", () => resolve(Buffer.concat(chunks)));
  doc.on("error", reject);

  const width = doc.page.width - MARGIN * 2;
  const bottom = () => doc.page.height - MARGIN - 26;
  const ensureSpace = (height) => { if (doc.y + height > bottom()) doc.addPage(); };
  const clean = (value) => String(value ?? "").trim();

  doc.rect(0, 0, doc.page.width, 12).fill(COLORS.accent);
  doc.y = MARGIN + 5;
  doc.font("Helvetica-Bold").fontSize(25).fillColor(COLORS.ink)
    .text(clean(cv.contact?.fullName) || clean(cv.title) || "Curriculum Vitae", { width });
  if (clean(cv.contact?.fullName) && clean(cv.title)) {
    doc.moveDown(0.2).font("Helvetica").fontSize(11).fillColor(COLORS.muted).text(clean(cv.title), { width });
  }

  const contact = [cv.contact?.email, cv.contact?.phone, cv.contact?.location, cv.contact?.website, cv.contact?.linkedIn, cv.contact?.github].map(clean).filter(Boolean);
  if (contact.length) {
    doc.moveDown(0.6);
    doc.font("Helvetica").fontSize(9.5).fillColor(COLORS.muted).text(contact.join("  ·  "), { width, lineGap: 3 });
  }
  doc.moveDown(0.7);
  doc.moveTo(MARGIN, doc.y).lineTo(doc.page.width - MARGIN, doc.y).lineWidth(1).strokeColor(COLORS.line).stroke();
  doc.moveDown(0.7);

  const heading = (title, followingSpace = 32) => {
    ensureSpace(42 + followingSpace);
    doc.moveDown(0.2);
    doc.font("Helvetica-Bold").fontSize(12).fillColor(COLORS.accent).text(title.toUpperCase(), { characterSpacing: 0.8 });
    doc.moveDown(0.12);
    doc.moveTo(MARGIN, doc.y).lineTo(MARGIN + width, doc.y).lineWidth(0.65).strokeColor(COLORS.line).stroke();
    doc.moveDown(0.3);
  };

  const paragraph = (text) => {
    const value = clean(text);
    if (!value) return;
    ensureSpace(32);
    doc.font("Helvetica").fontSize(10).fillColor(COLORS.ink).text(value, { width, lineGap: 3 });
    doc.moveDown(0.25);
  };

  if (clean(cv.summary)) {
    heading("Profile");
    paragraph(cv.summary);
  }

  const entriesSection = (title, entries, { project = false } = {}) => {
    const contentFields = project
      ? ["title", "toolsUsed", "skills", "description"]
      : ["title", "organization", "location", "startDate", "endDate", "description"];
    const items = (entries || []).filter((entry) => contentFields.some((field) => clean(entry?.[field])));
    if (!items.length) return;
    heading(title, 58);
    items.forEach((entry) => {
      const primary = clean(entry.title);
      const organization = project ? "" : clean(entry.organization);
      const location = project ? "" : clean(entry.location);
      const dates = project ? "" : [entry.startDate, entry.endDate].map(clean).filter(Boolean).join(" – ");
      ensureSpace(58);
      if (primary) doc.font("Helvetica-Bold").fontSize(10.5).fillColor(COLORS.ink).text(primary, { width });
      const subline = project
        ? [clean(entry.toolsUsed) && `Tools used: ${clean(entry.toolsUsed)}`, clean(entry.skills) && `Skills: ${clean(entry.skills)}`].filter(Boolean).join("  ·  ")
        : [organization, location, dates].filter(Boolean).join("  ·  ");
      if (subline) doc.moveDown(0.15).font("Helvetica").fontSize(9).fillColor(COLORS.muted).text(subline, { width });
      if (clean(entry.description)) {
        doc.moveDown(0.25).font("Helvetica").fontSize(9.5).fillColor(COLORS.ink)
          .text(clean(entry.description), { width, lineGap: 2 });
      }
      doc.moveDown(0.25);
    });
  };

  const listSection = (title, values) => {
    const items = (values || []).map(clean).filter(Boolean);
    if (!items.length) return;
    heading(title);
    paragraph(items.join("  ·  "));
  };

  entriesSection("Education", cv.education);
  entriesSection("Experience", cv.experience);
  entriesSection("Projects", cv.projects, { project: true });
  listSection("Skills", cv.skills);
  entriesSection("Certifications", cv.certifications);
  listSection("Languages", cv.languages);
  entriesSection("Activities & Leadership", cv.activities);

  const range = doc.bufferedPageRange();
  for (let index = range.start; index < range.start + range.count; index += 1) {
    doc.switchToPage(index);
    const footerY = doc.page.height - MARGIN - 14;
    doc.moveTo(MARGIN, footerY - 8).lineTo(doc.page.width - MARGIN, footerY - 8).lineWidth(0.5).strokeColor(COLORS.line).stroke();
    doc.font("Helvetica").fontSize(8).fillColor(COLORS.muted)
      .text("Curriculum Vitae", MARGIN, footerY, { width: width / 2, lineBreak: false })
      .text(`Page ${index + 1} of ${range.count}`, MARGIN + width / 2, footerY, { width: width / 2, align: "right", lineBreak: false });
  }
  doc.end();
});

module.exports = { renderCvDraftPdf };
