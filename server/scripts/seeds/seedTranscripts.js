require("dotenv").config();

const dns = require("dns");
dns.setServers(["8.8.8.8", "1.1.1.1"]);
const mongoose = require("mongoose");
const Student = require("../../src/models/Student");
const Course = require("../../src/models/Course");
const AcademicTerm = require("../../src/models/AcademicTerm");
const AcademicRecord = require("../../src/models/AcademicRecord");
const { validateTranscripts } = require("../../src/services/transcriptValidator");
const { getCurrentActiveAcademicTerm } = require("../../src/services/academicTermService");
const transcripts = require("../../data/transcripts");

// Loads server/data/transcripts.js into the database: every course a student
// took, with grades and makeups, plus the GPA and academic standing calculated
// from those grades. Run after seedDatabase.js, seedCourses.js and
// seedAcademicTerms.js, and before seedAdvisingData.js.
//
// The file is the source of truth: each listed student's academic records are
// replaced by what the file says. Students not in the file are never touched.
// Add --check to validate the file without writing anything.

const checkOnly = process.argv.includes("--check");

const toDate = (value) => new Date(`${value}T08:00:00.000Z`);
const addDays = (date, days) => new Date(date.getTime() + days * 86400000);

// Same shape as seedAcademicTerms.js, so generated past terms look like the rest.
const termDates = ({ academicYear, season }) => {
  const endYear = academicYear.split("/")[1];
  const [start, end] =
    season === "WINTER"
      ? [`${endYear}-01-12`, `${endYear}-03-19`]
      : [`${endYear}-03-23`, `${endYear}-06-18`];
  const termStartDate = toDate(start);
  const termEndDate = toDate(end);
  return {
    termStartDate,
    termEndDate,
    teachingStartDate: termStartDate,
    teachingEndDate: termEndDate,
    registrationStartDate: addDays(termStartDate, -22),
    registrationEndDate: addDays(termStartDate, -1),
    advisingStartDate: addDays(termStartDate, -29),
    advisingDeadline: addDays(termStartDate, -4),
    wholeScheduleSwapDeadline: addDays(termStartDate, 3),
  };
};

const termKey = ({ academicYear, season }) => `${season} ${academicYear}`;

const seedTranscripts = async () => {
  await mongoose.connect(process.env.MONGODB_URI);

  const [students, courses] = await Promise.all([
    Student.find({ studentId: { $in: transcripts.map((item) => item.studentId) } }).lean(),
    Course.find().populate("prerequisites", "code").lean(),
  ]);

  const studentsById = new Map(students.map((student) => [student.studentId, student]));
  const coursesByCode = new Map(
    courses.map((course) => [
      course.code,
      { ...course, prerequisiteCodes: (course.prerequisites || []).map((item) => item.code) },
    ])
  );

  const { errors, warnings, plans } = validateTranscripts(transcripts, { studentsById, coursesByCode });

  warnings.forEach((warning) => console.warn(`Warning: ${warning}`));
  if (errors.length > 0) {
    console.error(`\nThe transcripts file has ${errors.length} problem(s); nothing was written:\n`);
    errors.forEach((error) => console.error(`  - ${error}`));
    process.exitCode = 1;
    return;
  }

  // The current semester should fall in the term the rest of the system treats
  // as current, otherwise "current courses" would sit in the wrong term.
  const currentTerm = await getCurrentActiveAcademicTerm();
  for (const plan of plans) {
    const current = plan.records.find((record) => record.status === "CURRENT");
    if (current && currentTerm && termKey(current.term) !== termKey(currentTerm)) {
      console.warn(
        `Warning: ${plan.studentId}'s current semester is ${termKey(current.term)}, ` +
          `but the current term is ${termKey(currentTerm)}.`
      );
    }
  }

  if (checkOnly) {
    console.log(`Transcripts file is valid (${plans.length} students). Nothing was written.`);
    plans.forEach((plan) =>
      console.log(`  ${plan.studentId}  GPA ${plan.gpa ?? "-"}  ${plan.academicStanding}  ${plan.advisingReasons.join(", ")}`)
    );
    return;
  }

  // Create any past term a transcript refers to that does not exist yet.
  const termIds = new Map();
  for (const record of plans.flatMap((plan) => plan.records)) {
    const key = termKey(record.term);
    if (termIds.has(key)) continue;
    const term = await AcademicTerm.findOneAndUpdate(
      record.term,
      { $setOnInsert: { ...record.term, ...termDates(record.term) } },
      { upsert: true, returnDocument: "after", runValidators: true }
    );
    termIds.set(key, term._id);
  }

  for (const plan of plans) {
    await AcademicRecord.deleteMany({ student: plan.student._id });
    await AcademicRecord.insertMany(
      plan.records.map((record) => ({
        student: plan.student._id,
        course: record.course,
        academicTerm: termIds.get(termKey(record.term)),
        status: record.status,
        grade: record.grade,
        creditHours: record.creditHours,
        attemptType: record.attemptType,
      }))
    );

    const update = {
      academicStanding: plan.academicStanding,
      advisingReasons: plan.advisingReasons,
    };
    if (plan.gpa !== null) update.gpa = plan.gpa;
    await Student.updateOne({ _id: plan.student._id }, { $set: update });

    console.log(
      `${plan.studentId}  ${String(plan.records.length).padStart(3)} records  ` +
        `GPA ${plan.gpa ?? "-"}  ${plan.academicStanding}  ${plan.advisingReasons.join(", ")}`
    );
  }

  console.log(`\nTranscripts seeded for ${plans.length} students.`);
};

seedTranscripts()
  .catch((error) => {
    console.error("Transcript seeding failed:", error.message);
    process.exitCode = 1;
  })
  .finally(() => mongoose.connection.close());
