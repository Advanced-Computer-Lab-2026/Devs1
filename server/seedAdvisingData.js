require("dotenv").config();

const mongoose = require("mongoose");
const User = require("./src/models/User");
const Student = require("./src/models/Student");
const Advisor = require("./src/models/Advisor");
const AdvisorAssignment = require("./src/models/AdvisorAssignment");
const AcademicTerm = require("./src/models/AcademicTerm");
const AcademicRecord = require("./src/models/AcademicRecord");
const Course = require("./src/models/Course");
const Schedule = require("./src/models/Schedule");
const MandatoryCourseRemovalRequest = require("./src/models/MandatoryCourseRemovalRequest");
const { getCurrentActiveAcademicTerm } = require("./src/services/academicTermService");

// Sample data for requirements 50, 54 and 56. Run after seedDatabase.js,
// seedCourses.js and seedAcademicTerms.js. Every write is an upsert, so the
// script can be re-run safely and never deletes anything.

const GOOD_GRADES = ["A+", "A", "A-", "B+", "B", "B-", "C+", "C"];
const WEAK_GRADES = ["B-", "C+", "C", "C-", "D+", "D"];
const MAKEUP_GRADES = ["C", "C-", "D+", "D"];

// Deterministic so re-running the seed produces the same history.
const hash = (text) => {
  let value = 0;
  for (const character of text) value = (value * 31 + character.charCodeAt(0)) >>> 0;
  return value;
};
const pick = (list, key) => list[hash(key) % list.length];

const previousTerm = ({ academicYear, season }) => {
  const [startYear] = academicYear.split("/").map(Number);
  if (season === "SPRING") return { academicYear, season: "WINTER" };
  return { academicYear: `${startYear - 1}/${startYear}`, season: "SPRING" };
};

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

const ensureTerm = async (key) =>
  AcademicTerm.findOneAndUpdate(
    key,
    { $setOnInsert: { ...key, ...termDates(key) } },
    { upsert: true, returnDocument: "after", runValidators: true }
  );

const upsertRecord = (record) =>
  AcademicRecord.findOneAndUpdate(
    {
      student: record.student,
      course: record.course,
      academicTerm: record.academicTerm,
      attemptType: record.attemptType,
    },
    { $set: record },
    { upsert: true, returnDocument: "after", runValidators: true }
  );

// Schedule statuses spread across the list so each workflow state and blocking
// step from requirement 50 can be seen.
const SCHEDULE_STATUS_BY_STUDENT = {
  "61-10001": "DRAFT",
  "61-10002": "READY_FOR_STUDENT_REVIEW",
  "61-10003": "PROCESSED",
  "61-10004": "PENDING_APPROVAL",
  "61-10006": "READY_TO_PROCESS",
  "61-10007": "AWAITING_PAYMENT_CHOICE",
  "61-10009": "REOPENED",
};

// Left without an advisor so the list shows an unassigned student.
const UNASSIGNED_STUDENT = "61-11111";

const seedAdvisingData = async () => {
  await mongoose.connect(process.env.MONGODB_URI);

  const currentTerm = await getCurrentActiveAcademicTerm();
  if (!currentTerm) throw new Error("No academic term exists. Run seedAcademicTerms.js first.");

  const courses = await Course.find({ courseType: { $ne: "ELECTIVE" } }).lean();
  if (courses.length === 0) throw new Error("No courses exist. Run seedCourses.js first.");

  const advisors = await Advisor.find({ advisingSystemStatus: "ACTIVE" })
    .populate("user", "email")
    .lean();
  advisors.sort((a, b) => a.user.email.localeCompare(b.user.email));
  if (advisors.length === 0) throw new Error("No advisors exist. Run seedDatabase.js first.");

  const coordinator = await User.findOne({ role: "COORDINATOR" }).lean();

  const students = await Student.find({ studentType: "ADVISING", enrollmentStatus: "ACTIVE" })
    .sort({ studentId: 1 })
    .lean();

  let assignedCount = 0;
  let recordCount = 0;

  for (const [index, student] of students.entries()) {
    // Terms going back from the current one: index 0 is the current semester.
    const semesterTerms = [currentTerm];
    for (let semester = student.currentSemester - 1; semester >= 1; semester -= 1) {
      const key = previousTerm(semesterTerms[semesterTerms.length - 1]);
      semesterTerms.push(await ensureTerm(key));
    }
    const termForSemester = (semester) => semesterTerms[student.currentSemester - semester];

    const isWeak = student.academicStanding === "PROBATION";
    const planned = courses
      .filter(
        (course) =>
          course.majors.includes(student.major) &&
          course.recommendedSemester &&
          course.recommendedSemester <= student.currentSemester
      )
      .sort((a, b) => a.recommendedSemester - b.recommendedSemester || a.code.localeCompare(b.code));

    let failedOutstanding = 0;
    let unattended = 0;

    for (const course of planned) {
      const term = termForSemester(course.recommendedSemester);
      const key = `${student.studentId}:${course.code}`;
      const base = {
        student: student._id,
        course: course._id,
        academicTerm: term._id,
        creditHours: course.creditHours,
      };

      if (course.recommendedSemester === student.currentSemester) {
        await upsertRecord({ ...base, status: "CURRENT", attemptType: "REGULAR" });
        recordCount += 1;
        continue;
      }

      const roll = hash(key) % 100;
      const failRate = isWeak ? 18 : 5;

      if (roll < failRate) {
        await upsertRecord({ ...base, status: "FAILED", attemptType: "REGULAR", grade: "F" });
        recordCount += 1;

        // Most failures are recovered in the first makeup; the rest stay outstanding.
        if (roll % 3 !== 0) {
          await upsertRecord({
            ...base,
            status: "COMPLETED",
            attemptType: "FIRST_MAKEUP",
            grade: pick(MAKEUP_GRADES, `${key}:makeup`),
          });
          recordCount += 1;
        } else {
          failedOutstanding += 1;
        }
      } else if (roll < failRate + 2) {
        await upsertRecord({ ...base, status: "UNATTENDED", attemptType: "REGULAR", grade: "FA" });
        recordCount += 1;
        unattended += 1;
      } else {
        await upsertRecord({
          ...base,
          status: "COMPLETED",
          attemptType: "REGULAR",
          grade: pick(isWeak ? WEAK_GRADES : GOOD_GRADES, key),
        });
        recordCount += 1;
      }
    }

    const advisingReasons = [];
    if (student.academicStanding === "PROBATION") advisingReasons.push("PROBATION");
    if (failedOutstanding > 2) advisingReasons.push("MORE_THAN_TWO_FAILED_COURSES");
    if (unattended > 0) advisingReasons.push("UNATTENDED_COURSES");
    if (advisingReasons.length === 0) advisingReasons.push("TRANSFER_STUDENT");
    await Student.updateOne({ _id: student._id }, { $set: { advisingReasons } });

    let advisor = null;
    if (student.studentId !== UNASSIGNED_STUDENT) {
      advisor = advisors[index % advisors.length];
      const existing = await AdvisorAssignment.findOne({ student: student._id, status: "ACTIVE" });
      if (!existing) {
        await AdvisorAssignment.create({
          student: student._id,
          advisor: advisor._id,
          assignedBy: coordinator?._id,
        });
        assignedCount += 1;
      } else {
        advisor = advisors.find((item) => String(item._id) === String(existing.advisor)) || advisor;
      }
    }

    const scheduleStatus = SCHEDULE_STATUS_BY_STUDENT[student.studentId];
    if (scheduleStatus) {
      await Schedule.findOneAndUpdate(
        { student: student._id, academicTerm: currentTerm._id },
        {
          $set: { status: scheduleStatus },
          $setOnInsert: { scheduleType: "ADVISING", entries: [], registeredCreditHours: 0 },
        },
        { upsert: true, returnDocument: "after", runValidators: true }
      );
    }

    // One pending mandatory-course removal, which blocks on the Coordinator.
    if (student.studentId === "61-10008" && advisor) {
      const course = planned.find((item) => item.recommendedSemester < student.currentSemester);
      if (course) {
        await MandatoryCourseRemovalRequest.findOneAndUpdate(
          { student: student._id, course: course._id, status: "PENDING" },
          {
            $setOnInsert: {
              advisor: advisor._id,
              reasonType: "MAKEUP_ELIGIBILITY",
              reason: "Student is eligible for the first makeup exam in this course.",
            },
          },
          { upsert: true, returnDocument: "after", runValidators: true }
        );
      }
    }

    console.log(
      `Seeded ${student.studentId}: semester ${student.currentSemester}, ` +
        `${failedOutstanding} outstanding failure(s), ${unattended} unattended`
    );
  }

  console.log(
    `\nAdvising data ready: ${students.length} students, ${recordCount} academic records, ` +
      `${assignedCount} new advisor assignment(s). Current term: ` +
      `${currentTerm.season} ${currentTerm.academicYear}.`
  );
};

seedAdvisingData()
  .catch((error) => {
    console.error("Advising data seeding failed:", error.message);
    process.exitCode = 1;
  })
  .finally(() => mongoose.connection.close());
