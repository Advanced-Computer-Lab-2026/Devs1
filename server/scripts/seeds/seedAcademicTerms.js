require("dotenv").config();

const mongoose = require("mongoose");
const AcademicTerm = require("../../src/models/AcademicTerm");


const termTemplates = [
  { academicYear: "2025/2026", season: "WINTER", start: "2026-01-12", end: "2026-03-19" },
  { academicYear: "2025/2026", season: "SPRING", start: "2026-03-23", end: "2026-06-18" },
  { academicYear: "2025/2026", season: "SUMMER", start: "2026-07-06", end: "2026-08-27" },
  { academicYear: "2026/2027", season: "WINTER", start: "2027-01-11", end: "2027-03-18" },
  { academicYear: "2026/2027", season: "SPRING", start: "2027-03-22", end: "2027-06-17" },
  { academicYear: "2026/2027", season: "SUMMER", start: "2027-07-05", end: "2027-08-26" },
];

const toDate = (value) => new Date(`${value}T08:00:00.000Z`);

const addDays = (date, days) => {
  const shifted = new Date(date);
  shifted.setUTCDate(shifted.getUTCDate() + days);
  return shifted;
};

const toAcademicTerm = ({ academicYear, season, start, end }) => {
  const termStartDate = toDate(start);
  const termEndDate = toDate(end);

  return {
    academicYear,
    season,
    termStartDate,
    termEndDate,
    teachingStartDate: termStartDate,
    teachingEndDate: termEndDate,
    // Registration opens three weeks before classes and closes the day before.
    registrationStartDate: addDays(termStartDate, -22),
    registrationEndDate: addDays(termStartDate, -1),
    // Advising starts a week earlier and closes four days before classes.
    advisingStartDate: addDays(termStartDate, -29),
    advisingDeadline: addDays(termStartDate, -4),
    // Whole schedule swaps are allowed during the first teaching week.
    wholeScheduleSwapDeadline: addDays(termStartDate, 3),
  };
};

const seedAcademicTerms = async () => {
  await mongoose.connect(process.env.MONGODB_URI);

  for (const template of termTemplates) {
    const term = toAcademicTerm(template);

    await AcademicTerm.findOneAndUpdate(
      { academicYear: term.academicYear, season: term.season },
      { $set: term },
      { upsert: true, returnDocument: "after", runValidators: true }
    );
  }

  console.log(`Seeded ${termTemplates.length} academic terms.`);
  await mongoose.connection.close();
};

seedAcademicTerms().catch(async (error) => {
  console.error("Academic term seeding failed:", error.message);
  await mongoose.connection.close();
  process.exitCode = 1;
});
