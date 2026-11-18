const assert = require("node:assert/strict");
const PDFDocument = require("pdfkit");
const { renderSchedulePdf } = require("../../src/services/schedulePdfService");
const { renderExtraHoursReceiptPdf } = require("../../src/services/extraHoursReceiptPdfService");
const { buildCalendarEvents } = require("../../src/services/calendarEvents");

(async () => {
  const schedule = {
    scheduleId: "test-schedule", studentGucId: "61-00001", studentName: "Test Student",
    academicTerm: { academicYear: "2026/2027", season: "WINTER" }, registeredCreditHours: 2,
    courses: [{ courseId: "course", courseOfferingId: "offering", code: "CSEN501", name: "Test Course", lectureGroupNumber: 1, creditHours: 2 }],
    weeklyActivities: [{ courseId: "course", courseCode: "CSEN501", courseName: "Test Course", type: "LECTURE",
      day: "MONDAY", dayName: "Monday", startTime: "13:45", endTime: "15:15", room: "H1", groupNumber: 1, frequency: "WEEKLY" }],
    daysOff: [],
  };
  const before = JSON.stringify(schedule);
  const events = [...buildCalendarEvents(schedule, {
    teachingStartDate: "2026-11-01T00:00:00Z", teachingEndDate: "2026-12-01T00:00:00Z",
  }, [], "user").values()];
  assert.equal(events.length, 1);
  assert.match(events[0].description, /1:45 PM–3:15 PM/);
  assert.match(events[0].start.dateTime, /T13:45:00$/);
  assert.match(events[0].end.dateTime, /T15:15:00$/);
  assert.equal(events[0].start.timeZone, "Africa/Cairo");
  console.log("PASS calendar text uses AM/PM while event scheduling retains 24-hour ISO values");

  const texts = [];
  const originalText = PDFDocument.prototype.text;
  PDFDocument.prototype.text = function (text, ...args) {
    texts.push(String(text));
    return originalText.call(this, text, ...args);
  };
  try {
    const pdf = await renderSchedulePdf(schedule);
    assert.equal(pdf.subarray(0, 4).toString(), "%PDF");
    assert.ok(texts.includes("1:45 PM – 3:15 PM"));
    assert.equal(JSON.stringify(schedule), before);
    console.log("PASS real schedule PDF renders AM/PM without mutating schedule values");
    texts.length = 0;
    const receipt = await renderExtraHoursReceiptPdf({ title: "Payment receipt", documentType: "PAYMENT_RECEIPT",
      student: { fullName: "Test Student", studentId: "61-00001" }, amount: 1000, paidAt: "2026-11-18T11:45:00Z" });
    assert.equal(receipt.subarray(0, 4).toString(), "%PDF");
    assert.ok(texts.some((text) => /1:45\s?pm/i.test(text)));
    console.log("PASS real receipt PDF renders the Cairo payment timestamp in AM/PM");
  } finally {
    PDFDocument.prototype.text = originalText;
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
