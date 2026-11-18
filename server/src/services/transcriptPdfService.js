const PDFDocument = require("pdfkit");

// Requirement 56. Renders the academic history shown on screen (requirement 54)
// as a PDF, so the download matches exactly what the viewer was looking at.

const COLORS = {
  navy: "#152b57",
  ink: "#1e3156",
  muted: "#72809c",
  line: "#dbe3f4",
  band: "#f5f8ff",
};

const MARGIN = 48;
const ROW_PADDING = 5;

const seasonLabel = (season) => season.charAt(0) + season.slice(1).toLowerCase();
const termLabel = (term) => `${seasonLabel(term.season)} ${term.academicYear}`;
const attemptLabel = (attemptType) =>
  ({ REGULAR: "Regular", FIRST_MAKEUP: "First makeup", SECOND_MAKEUP: "Second makeup" })[
    attemptType
  ] || attemptType;
const remainingStatusLabel = (course) => {
  if (course.status === "FAILED") return `Failed${course.lastAttempt?.grade ? ` (${course.lastAttempt.grade})` : ""}`;
  if (course.status === "UNATTENDED") return "Unattended";
  return "Not taken";
};
const formatHours = (hours) => String(Number.isInteger(hours) ? hours : hours.toFixed(1));

const contentWidth = (doc) => doc.page.width - MARGIN * 2;
const bottomLimit = (doc) => doc.page.height - MARGIN - 20;

const ensureSpace = (doc, height) => {
  if (doc.y + height > bottomLimit(doc)) doc.addPage();
};

const sectionHeading = (doc, text) => {
  ensureSpace(doc, 60);
  doc.moveDown(0.8);
  doc.font("Helvetica-Bold").fontSize(13).fillColor(COLORS.navy).text(text, MARGIN);
  doc.moveDown(0.3);
};

const subHeading = (doc, text, note) => {
  ensureSpace(doc, 60);
  doc.moveDown(0.9);
  doc.font("Helvetica-Bold").fontSize(10.5).fillColor(COLORS.ink).text(text, MARGIN, doc.y, {
    continued: Boolean(note),
  });
  if (note) doc.font("Helvetica").fillColor(COLORS.muted).text(`   ${note}`);
  doc.moveDown(0.2);
};

const emptyNote = (doc, text) => {
  doc.font("Helvetica-Oblique").fontSize(9.5).fillColor(COLORS.muted).text(text, MARGIN);
};

// Columns are { header, width (fraction of content width), value(row), align }.
const drawTable = (doc, columns, rows) => {
  const totalWidth = contentWidth(doc);
  const widths = columns.map((column) => column.width * totalWidth);

  const drawRow = (cells, { header = false, shaded = false } = {}) => {
    const useRowFont = () => doc.font(header ? "Helvetica-Bold" : "Helvetica").fontSize(header ? 8 : 9);
    useRowFont();
    const heights = cells.map((cell, index) =>
      doc.heightOfString(cell, { width: widths[index] - ROW_PADDING * 2 })
    );
    const rowHeight = Math.max(...heights) + ROW_PADDING * 2;

    if (doc.y + rowHeight > bottomLimit(doc)) {
      doc.addPage();
      if (!header) drawRow(columns.map((column) => column.header.toUpperCase()), { header: true });
      // The repeated header switched to its bold font.
      useRowFont();
    }

    const top = doc.y;
    if (header || shaded) {
      doc.rect(MARGIN, top, totalWidth, rowHeight).fill(header ? COLORS.navy : COLORS.band);
    }

    let x = MARGIN;
    cells.forEach((cell, index) => {
      doc
        .fillColor(header ? "#ffffff" : COLORS.ink)
        .text(cell, x + ROW_PADDING, top + ROW_PADDING, {
          width: widths[index] - ROW_PADDING * 2,
          align: columns[index].align || "left",
        });
      x += widths[index];
    });

    doc
      .moveTo(MARGIN, top + rowHeight)
      .lineTo(MARGIN + totalWidth, top + rowHeight)
      .lineWidth(0.5)
      .strokeColor(COLORS.line)
      .stroke();
    doc.x = MARGIN;
    doc.y = top + rowHeight;
  };

  drawRow(columns.map((column) => column.header.toUpperCase()), { header: true });
  rows.forEach((row, index) =>
    drawRow(columns.map((column) => String(column.value(row) ?? "")), { shaded: index % 2 === 1 })
  );
};

const drawSummary = (doc, history) => {
  const { student, totals } = history;
  const fields = [
    ["Student", student.fullName],
    ["Student ID", student.studentId],
    ["GUC email", student.email],
    ["Advisor", student.advisor ? `${student.advisor.fullName} (${student.advisor.email})` : "Not assigned"],
    ["Faculty / major", `${student.faculty} / ${student.major}`],
    ["Current semester", String(student.currentSemester)],
    ["GPA", student.gpa.toFixed(2)],
    ["Completed hours", formatHours(totals.completedHours)],
  ];

  const columnWidth = contentWidth(doc) / 2;
  const startY = doc.y;
  fields.forEach(([label, value], index) => {
    const x = MARGIN + (index % 2) * columnWidth;
    const y = startY + Math.floor(index / 2) * 30;
    doc.font("Helvetica-Bold").fontSize(7.5).fillColor(COLORS.muted).text(label.toUpperCase(), x, y, {
      width: columnWidth - 12,
      characterSpacing: 0.6,
    });
    doc.font("Helvetica").fontSize(10).fillColor(COLORS.ink).text(value, x, y + 10, {
      width: columnWidth - 12,
      ellipsis: true,
      height: 14,
    });
  });
  doc.x = MARGIN;
  doc.y = startY + Math.ceil(fields.length / 2) * 30;
};

const addPageNumbers = (doc, generatedAt) => {
  const range = doc.bufferedPageRange();
  const stamp = `Generated ${new Date(generatedAt).toLocaleString("en-GB", {
    dateStyle: "medium",
    timeStyle: "short", hour12: true,
    timeZone: "Africa/Cairo",
  })} (Cairo time)`;

  for (let index = range.start; index < range.start + range.count; index += 1) {
    doc.switchToPage(index);
    const y = doc.page.height - MARGIN + 10;
    // Writing inside the bottom margin would otherwise trigger an automatic page.
    doc.page.margins.bottom = 0;
    doc.font("Helvetica").fontSize(8).fillColor(COLORS.muted);
    doc.text(stamp, MARGIN, y, { width: contentWidth(doc), align: "left", lineBreak: false });
    doc.text(`Page ${index + 1} of ${range.count}`, MARGIN, y, {
      width: contentWidth(doc),
      align: "right",
      lineBreak: false,
    });
  }
};

const renderTranscriptPdf = (history) =>
  new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: "A4",
      margin: MARGIN,
      bufferPages: true,
      info: {
        Title: `Academic transcript - ${history.student.studentId}`,
        Author: "University Schedule Management System",
        Subject: `Academic history of ${history.student.fullName}`,
      },
    });

    const chunks = [];
    doc.on("data", (chunk) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    doc.font("Helvetica-Bold").fontSize(9).fillColor(COLORS.muted).text("GERMAN UNIVERSITY IN CAIRO · UNIVERSITY SCHEDULE MANAGEMENT SYSTEM", {
      characterSpacing: 0.8,
    });
    doc.moveDown(0.3);
    doc.font("Times-Roman").fontSize(24).fillColor(COLORS.navy).text("Academic transcript");
    doc.moveDown(0.6);
    doc.moveTo(MARGIN, doc.y).lineTo(MARGIN + contentWidth(doc), doc.y).lineWidth(1).strokeColor(COLORS.line).stroke();
    doc.moveDown(0.8);

    drawSummary(doc, history);

    sectionHeading(doc, "Completed semesters");
    if (history.completedTerms.length === 0) {
      emptyNote(doc, "No completed semesters on record.");
    }
    for (const group of history.completedTerms) {
      subHeading(
        doc,
        termLabel(group.term),
        group.creditHours === group.attemptedHours
          ? `${formatHours(group.creditHours)} credit hours`
          : `${formatHours(group.creditHours)} of ${formatHours(group.attemptedHours)} credit hours passed`
      );
      drawTable(
        doc,
        [
          { header: "Code", width: 0.14, value: (row) => row.code },
          { header: "Course", width: 0.46, value: (row) => row.name },
          {
            header: "Attempt",
            width: 0.18,
            value: (row) => (row.isRetake ? "Retake" : attemptLabel(row.attemptType)),
          },
          { header: "Hours", width: 0.1, value: (row) => formatHours(row.creditHours), align: "right" },
          { header: "Grade", width: 0.12, value: (row) => row.grade || "—", align: "center" },
        ],
        group.courses
      );
    }

    sectionHeading(doc, "Current courses");
    if (history.currentCourses.length === 0) {
      emptyNote(doc, "No courses in progress.");
    } else {
      drawTable(
        doc,
        [
          { header: "Code", width: 0.14, value: (row) => row.code },
          { header: "Course", width: 0.5, value: (row) => row.name },
          { header: "Term", width: 0.24, value: (row) => termLabel(row.term) },
          { header: "Hours", width: 0.12, value: (row) => formatHours(row.creditHours), align: "right" },
        ],
        history.currentCourses
      );
    }

    sectionHeading(doc, "Remaining courses");
    if (history.remainingCourses.length === 0) {
      emptyNote(doc, "No remaining curriculum courses.");
    } else {
      drawTable(
        doc,
        [
          { header: "Code", width: 0.12, value: (row) => row.code },
          { header: "Course", width: 0.3, value: (row) => row.name },
          { header: "Hours", width: 0.08, value: (row) => formatHours(row.creditHours), align: "right" },
          {
            header: "Prerequisites",
            width: 0.2,
            value: (row) =>
              row.prerequisites.length > 0
                ? row.prerequisites.map((prerequisite) => prerequisite.code).join(", ")
                : "None",
          },
          {
            header: "Offered",
            width: 0.15,
            value: (row) => row.offeringSeasons.map(seasonLabel).join(", ") || "—",
          },
          { header: "Status", width: 0.15, value: remainingStatusLabel },
        ],
        history.remainingCourses
      );
    }

    doc.moveDown(0.8);
    ensureSpace(doc, 30);
    doc
      .font("Helvetica")
      .fontSize(9)
      .fillColor(COLORS.muted)
      .text(
        `Totals: ${formatHours(history.totals.completedHours)} completed hours · ` +
          `${formatHours(history.totals.currentHours)} current hours · ` +
          `${formatHours(history.totals.remainingHours)} remaining hours`,
        MARGIN
      );

    addPageNumbers(doc, history.generatedAt);
    doc.end();
  });

module.exports = {
  renderTranscriptPdf,
};
