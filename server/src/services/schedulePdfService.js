const { formatTime } = require("../utils/timeFormat");
const PDFDocument = require("pdfkit");

// Requirement 49: a student's processed schedule as a PDF. It renders the same
// data the schedule page shows (requirement 31): the courses and the weekly
// timetable, grouped by day.

const COLORS = {
  navy: "#152b57",
  ink: "#1e3156",
  muted: "#72809c",
  line: "#dbe3f4",
  band: "#f5f8ff",
};

const MARGIN = 48;
const ROW_PADDING = 5;
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const titleCase = (value) => (value ? value.charAt(0) + value.slice(1).toLowerCase() : "");
const contentWidth = (doc) => doc.page.width - MARGIN * 2;
const bottomLimit = (doc) => doc.page.height - MARGIN - 20;

const drawTable = (doc, columns, rows) => {
  const totalWidth = contentWidth(doc);
  const widths = columns.map((column) => column.width * totalWidth);

  const drawRow = (cells, { header = false, shaded = false } = {}) => {
    const useRowFont = () => doc.font(header ? "Helvetica-Bold" : "Helvetica").fontSize(header ? 8 : 9);
    useRowFont();
    const rowHeight =
      Math.max(...cells.map((cell, i) => doc.heightOfString(cell, { width: widths[i] - ROW_PADDING * 2 }))) +
      ROW_PADDING * 2;

    if (doc.y + rowHeight > bottomLimit(doc)) {
      doc.addPage();
      if (!header) drawRow(columns.map((column) => column.header.toUpperCase()), { header: true });
      useRowFont();
    }

    const top = doc.y;
    if (header || shaded) doc.rect(MARGIN, top, totalWidth, rowHeight).fill(header ? COLORS.navy : COLORS.band);

    let x = MARGIN;
    cells.forEach((cell, i) => {
      doc.fillColor(header ? "#ffffff" : COLORS.ink).text(cell, x + ROW_PADDING, top + ROW_PADDING, {
        width: widths[i] - ROW_PADDING * 2,
        align: columns[i].align || "left",
      });
      x += widths[i];
    });

    doc.moveTo(MARGIN, top + rowHeight).lineTo(MARGIN + totalWidth, top + rowHeight).lineWidth(0.5).strokeColor(COLORS.line).stroke();
    doc.x = MARGIN;
    doc.y = top + rowHeight;
  };

  drawRow(columns.map((column) => column.header.toUpperCase()), { header: true });
  rows.forEach((row, index) => drawRow(columns.map((column) => String(column.value(row) ?? "")), { shaded: index % 2 === 1 }));
};

const heading = (doc, text) => {
  if (doc.y + 60 > bottomLimit(doc)) doc.addPage();
  doc.moveDown(0.9);
  doc.font("Helvetica-Bold").fontSize(13).fillColor(COLORS.navy).text(text, MARGIN);
  doc.moveDown(0.3);
};

const renderSchedulePdf = (schedule) =>
  new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: "A4",
      margin: MARGIN,
      bufferPages: true,
      info: {
        Title: `Schedule - ${schedule.studentGucId}`,
        Author: "University Schedule Management System",
      },
    });
    const chunks = [];
    doc.on("data", (chunk) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    const term = schedule.academicTerm;
    doc.font("Helvetica-Bold").fontSize(9).fillColor(COLORS.muted)
      .text("GERMAN UNIVERSITY IN CAIRO · UNIVERSITY SCHEDULE MANAGEMENT SYSTEM", { characterSpacing: 0.8 });
    doc.moveDown(0.3);
    doc.font("Times-Roman").fontSize(24).fillColor(COLORS.navy).text("Processed schedule");
    doc.moveDown(0.4);
    doc.font("Helvetica").fontSize(10).fillColor(COLORS.ink).text(
      [
        `${schedule.studentName} (${schedule.studentGucId})`,
        term ? `${titleCase(term.season)} ${term.academicYear}` : null,
        `${schedule.courses.length} course${schedule.courses.length === 1 ? "" : "s"} · ${schedule.registeredCreditHours} credit hours`,
      ].filter(Boolean).join("   ·   ")
    );
    doc.moveDown(0.6);
    doc.moveTo(MARGIN, doc.y).lineTo(MARGIN + contentWidth(doc), doc.y).lineWidth(1).strokeColor(COLORS.line).stroke();

    heading(doc, "Courses");
    if (schedule.courses.length === 0) {
      doc.font("Helvetica-Oblique").fontSize(9.5).fillColor(COLORS.muted).text("No courses in this schedule.", MARGIN);
    } else {
      drawTable(
        doc,
        [
          { header: "Code", width: 0.14, value: (c) => c.code },
          { header: "Course", width: 0.44, value: (c) => c.name },
          // Requirement 60: the bachelor project has supervisor meetings, not groups.
          { header: "Groups", width: 0.3, value: (c) => c.kind === "BACHELOR_PROJECT"
            ? `${c.supervisor || "Supervisor"} · ${c.meetingsPerWeek} meeting${c.meetingsPerWeek === 1 ? "" : "s"}/week`
            : [
            c.lectureGroupNumber ? `Lecture ${c.lectureGroupNumber}` : null,
            c.tutorialGroupNumber ? `Tutorial ${c.tutorialGroupNumber}` : null,
            c.labGroupNumber ? `Lab ${c.labGroupNumber}` : null,
          ].filter(Boolean).join(", ") || "—" },
          { header: "Hours", width: 0.12, value: (c) => c.creditHours, align: "right" },
        ],
        schedule.courses
      );
    }

    heading(doc, "Weekly timetable");
    if (schedule.weeklyActivities.length === 0) {
      doc.font("Helvetica-Oblique").fontSize(9.5).fillColor(COLORS.muted).text("No classes scheduled.", MARGIN);
    } else {
      const ordered = [...schedule.weeklyActivities].sort(
        (a, b) => DAYS.indexOf(a.dayName) - DAYS.indexOf(b.dayName) || a.startTime.localeCompare(b.startTime)
      );
      drawTable(
        doc,
        [
          { header: "Day", width: 0.14, value: (a) => a.dayName },
          { header: "Time", width: 0.16, value: (a) => `${formatTime(a.startTime)} – ${formatTime(a.endTime)}` },
          { header: "Course", width: 0.36, value: (a) => `${a.courseCode} · ${a.courseName}` },
          { header: "Type", width: 0.18, value: (a) => `${titleCase(a.type)} ${a.groupNumber ?? ""}`.trim() },
          { header: "Room", width: 0.16, value: (a) => a.room },
        ],
        ordered
      );
    }

    if (schedule.daysOff.length > 0) {
      doc.moveDown(0.8);
      doc.font("Helvetica").fontSize(9.5).fillColor(COLORS.muted).text(`Days off: ${schedule.daysOff.join(", ")}`, MARGIN);
    }

    const range = doc.bufferedPageRange();
    const stamp = `Generated ${new Date().toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short", hour12: true, timeZone: "Africa/Cairo" })} (Cairo time)`;
    for (let i = range.start; i < range.start + range.count; i += 1) {
      doc.switchToPage(i);
      const y = doc.page.height - MARGIN + 10;
      doc.page.margins.bottom = 0;
      doc.font("Helvetica").fontSize(8).fillColor(COLORS.muted);
      doc.text(stamp, MARGIN, y, { width: contentWidth(doc), lineBreak: false });
      doc.text(`Page ${i + 1} of ${range.count}`, MARGIN, y, { width: contentWidth(doc), align: "right", lineBreak: false });
    }
    doc.end();
  });

module.exports = { renderSchedulePdf };
