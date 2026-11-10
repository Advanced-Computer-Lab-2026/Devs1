require("dotenv").config();

const dns = require("dns");
dns.setServers(["8.8.8.8", "1.1.1.1"]);
const mongoose = require("mongoose");
const User = require("../../src/models/User");
const Student = require("../../src/models/Student");
const Advisor = require("../../src/models/Advisor");
const AdvisorAssignment = require("../../src/models/AdvisorAssignment");
const AcademicRecord = require("../../src/models/AcademicRecord");
const Course = require("../../src/models/Course");
const CourseOffering = require("../../src/models/CourseOffering");
const Schedule = require("../../src/models/Schedule");
const WalletTransaction = require("../../src/models/WalletTransaction");
const MandatoryCourseRemovalRequest = require("../../src/models/MandatoryCourseRemovalRequest");
const SchedulingPreference = require("../../src/models/SchedulingPreference");
const { getCurrentActiveAcademicTerm } = require("../../src/services/academicTermService");
const { loadMandatoryCourseRecords, getMandatoryCourseCandidates } = require("../../src/services/mandatoryCourseService");

// Sample advising data for requirement 50: advisor assignments, schedules in
// different workflow states and one pending mandatory-course removal request.
// Grades and academic history come from seedTranscripts.js, which must run
// first. Every write is an upsert, so the script can be re-run safely.

// Schedule statuses spread across the list so each workflow state and blocking
// step from requirement 50 can be seen.
const SCHEDULE_STATUS_BY_STUDENT = {
  "61-10001": "DRAFT",
  "61-10002": "DRAFT",
  "61-10003": "PROCESSED",
  "61-10004": "PENDING_APPROVAL",
  "61-10005": "READY_FOR_STUDENT_REVIEW",
  "61-10006": "READY_TO_PROCESS",
  "61-10007": "AWAITING_PAYMENT_CHOICE",
  "61-10009": "REOPENED",
};

// Keep representative registered courses on the review-ready and processed
// fixtures so schedule, course-summary, detail, and download flows have real
// offering-backed data after a fresh seed.
const SCHEDULE_COURSE_BY_STUDENT = {
  "61-10001": "CSEN 701",
  "61-10005": "CSEN 701",
  "61-10003": "CSEN 701",
  "61-10004": "MATH 501",
  "61-10006": "MATH 501",
};

// Left without an advisor so the list shows an unassigned student.
const UNASSIGNED_STUDENT = "61-11111";

// Has failed courses in its transcript, so one of them gets a pending removal
// request, which blocks the schedule on the Coordinator.
const REMOVAL_REQUEST_STUDENT = "61-10002";

// Requirement 58: sample preferences for the current term, since students cannot
// submit them yet (requirement 57). Priorities are stored out of order on
// purpose; the advising details page lists them by priority.
const PREFERENCES_BY_STUDENT = {
  "61-10001": {
    submittedAt: "2026-09-20T09:30:00Z",
    updatedAt: "2026-09-27T18:05:00Z",
    note: "I work part-time on Thursdays, so a day off then would help most.",
    preferences: [
      { type: "AVOIDED_DAY", value: "SATURDAY", priority: 3 },
      { type: "DESIRED_DAY_OFF", value: "THURSDAY", priority: 1 },
      { type: "PREFERRED_TIME_RANGE", value: { start: "08:15", end: "13:15" }, priority: 2 },
      { type: "PREFERRED_GROUP", value: { courseCode: "CSEN 701", componentType: "TUTORIAL", groupNumber: 3 }, priority: 4 },
    ],
  },
  "61-10004": {
    submittedAt: "2026-09-22T11:00:00Z",
    updatedAt: "2026-09-22T11:00:00Z",
    preferences: [{ type: "PREFERRED_DAY", value: "SUNDAY", priority: 1 }],
  },
};

// Requirement 61: an approved removal, so one failed course is shown as no
// longer mandatory.
const APPROVED_REMOVAL_STUDENT = "61-10003";


// Sample wallet transactions for Requirement 89 (only for Good Academic Standing students).
const WALLET_TRANSACTIONS_BY_STUDENT = {
  "61-10001": [
    {
      reference: "REF-2026-1001",
      type: "REFUND_CREDIT",
      amount: 3200,
      description: "Refund credit for cancelled extra-hours request (4 hrs · CSEN 603)",
      transactionDate: new Date("2026-02-10T11:15:00Z"),
    },
    {
      reference: "PAY-2026-1042",
      type: "PAYMENT_DEBIT",
      amount: 1600,
      description: "Wallet payment for approved extra-hours request (2 hrs · MNGT 601)",
      transactionDate: new Date("2026-09-18T14:30:00Z"),
    },
  ],
  "61-10003": [
    {
      reference: "REF-2026-1012",
      type: "REFUND_CREDIT",
      amount: 4000,
      description: "Refund credit for cancelled repeated-course extra hours (4 hrs · CSEN 602)",
      transactionDate: new Date("2026-03-14T09:30:00Z"),
    },
    {
      reference: "PAY-2026-1055",
      type: "PAYMENT_DEBIT",
      amount: 1600,
      description: "Wallet payment for approved extra-hours request (2 hrs · MNGT 601)",
      transactionDate: new Date("2026-09-19T13:00:00Z"),
    },
  ],
  "61-10006": [
    {
      reference: "REF-2026-1020",
      type: "REFUND_CREDIT",
      amount: 3200,
      description: "Refund credit for cancelled extra-hours request (4 hrs · DMET 601)",
      transactionDate: new Date("2026-04-02T10:00:00Z"),
    },
    {
      reference: "PAY-2026-1071",
      type: "PAYMENT_DEBIT",
      amount: 3200,
      description: "Wallet payment for approved extra-hours request (4 hrs · HUMA 1001)",
      transactionDate: new Date("2026-09-21T15:45:00Z"),
    },
  ],
  "61-10007": [
    {
      reference: "REF-2026-1033",
      type: "REFUND_CREDIT",
      amount: 1600,
      description: "Refund credit for cancelled extra-hours charge (2 hrs · AS 102)",
      transactionDate: new Date("2026-05-11T12:20:00Z"),
    },
  ],
};


const findOutstandingFailure = async (studentId) => {
  const records = await AcademicRecord.find({ student: studentId }).lean();
  const passed = new Set(
    records.filter((record) => record.status === "COMPLETED").map((record) => String(record.course))
  );
  return records.find(
    (record) =>
      (record.status === "FAILED" || record.status === "UNATTENDED") && !passed.has(String(record.course))
  );
};

const buildSampleSchedule = async (student, academicTerm) => {
  const code = SCHEDULE_COURSE_BY_STUDENT[student.studentId];
  if (!code) return null;

  const course = await Course.findOne({ code }).lean();
  const offering = course
    ? await CourseOffering.findOne({
        course: course._id,
        academicTerm: academicTerm._id,
        publicationStatus: "PUBLISHED",
      }).lean()
    : null;
  if (!course || !offering) return null;

  const lecture = offering.groups.find(
    (group) => group.type === "LECTURE" && (!group.major || group.major === student.major)
  );
  const tutorial = offering.groups.find(
    (group) => group.type === "TUTORIAL" && (!group.major || group.major === student.major)
  );
  if (!lecture || (course.tutorialHours > 0 && !tutorial)) return null;

  // Requirement 61: sample selections follow academic history, rather than
  // marking every seeded core course as mandatory.
  const { records, removals } = await loadMandatoryCourseRecords(student._id);
  const mandatory = getMandatoryCourseCandidates(records, removals, academicTerm).candidates
    .some((candidate) => candidate.courseId === String(course._id));
  const entry = {
    course: course._id,
    courseOffering: offering._id,
    lectureGroupNumber: lecture.groupNumber,
    ...(tutorial ? { tutorialGroupNumber: tutorial.groupNumber } : {}),
    creditHours: course.creditHours,
    isMandatory: mandatory,
  };
  return { entries: [entry], registeredCreditHours: course.creditHours };
};

const seedAdvisingData = async () => {
  await mongoose.connect(process.env.MONGODB_URI);

  const currentTerm = await getCurrentActiveAcademicTerm();
  if (!currentTerm) throw new Error("No academic term exists. Run seedAcademicTerms.js first.");

  const advisors = await Advisor.find({ advisingSystemStatus: "ACTIVE" })
    .populate("user", "email")
    .lean();
  if (advisors.length === 0) throw new Error("No advisors exist. Run seedDatabase.js first.");
  advisors.sort((a, b) => a.user.email.localeCompare(b.user.email));

  const coordinator = await User.findOne({ role: "COORDINATOR" }).lean();

  const students = await Student.find({ studentType: "ADVISING", enrollmentStatus: "ACTIVE" })
    .sort({ studentId: 1 })
    .lean();

  let assignedCount = 0;

  for (const [index, student] of students.entries()) {
    let advisor = null;
    if (student.studentId !== UNASSIGNED_STUDENT) {
      const existing = await AdvisorAssignment.findOne({ student: student._id, status: "ACTIVE" });
      if (existing) {
        advisor = advisors.find((item) => String(item._id) === String(existing.advisor)) || null;
      } else {
        advisor = advisors[index % advisors.length];
        await AdvisorAssignment.create({
          student: student._id,
          advisor: advisor._id,
          assignedBy: coordinator?._id,
        });
        assignedCount += 1;
      }
    }

    const scheduleStatus = SCHEDULE_STATUS_BY_STUDENT[student.studentId];
    if (scheduleStatus) {
      const sampleSchedule = await buildSampleSchedule(student, currentTerm);
      await Schedule.findOneAndUpdate(
        { student: student._id, academicTerm: currentTerm._id },
        {
          $set: {
            status: scheduleStatus,
            ...(sampleSchedule || {}),
          },
          $setOnInsert: { scheduleType: "ADVISING" },
        },
        { upsert: true, returnDocument: "after", runValidators: true }
      );
    }

    if (student.studentId === REMOVAL_REQUEST_STUDENT && advisor) {
      const failure = await findOutstandingFailure(student._id);
      if (failure) {
        await MandatoryCourseRemovalRequest.findOneAndUpdate(
          { student: student._id, course: failure.course, status: "PENDING" },
          {
            $setOnInsert: {
              advisor: advisor._id,
              reasonType: "OTHER",
              reason: "Sample request: the student asks to defer this failed course to a later term.",
            },
          },
          { upsert: true, returnDocument: "after", runValidators: true }
        );
      } else {
        console.warn(`${student.studentId} has no outstanding failed course; no removal request created.`);
      }
    }

    const samplePreferences = PREFERENCES_BY_STUDENT[student.studentId];
    if (samplePreferences) {
      await SchedulingPreference.findOneAndUpdate(
        { student: student._id, academicTerm: currentTerm._id },
        {
          $set: {
            preferences: samplePreferences.preferences,
            note: samplePreferences.note,
            lastSubmittedAt: new Date(samplePreferences.submittedAt),
            lastUpdatedAt: new Date(samplePreferences.updatedAt),
          },
        },
        { upsert: true, returnDocument: "after", runValidators: true }
      );
    }

    if (student.studentId === APPROVED_REMOVAL_STUDENT && advisor) {
      const failure = await findOutstandingFailure(student._id);
      if (failure) {
        await MandatoryCourseRemovalRequest.findOneAndUpdate(
          { student: student._id, course: failure.course },
          {
            $setOnInsert: {
              advisor: advisor._id,
              reasonType: "OTHER",
              reason: "Sample request: course replaced by an equivalent after a curriculum review.",
              status: "APPROVED",
              responseNote: "Approved: the equivalent course was completed.",
              decidedAt: new Date("2026-09-25T10:00:00Z"),
              decidedBy: coordinator?._id,
            },
          },
          { upsert: true, returnDocument: "after", runValidators: true }
        );
      } else {
        console.warn(`${student.studentId} has no outstanding failed course; no approved removal created.`);
      }
    }
        const sampleTransactions = WALLET_TRANSACTIONS_BY_STUDENT[student.studentId] || [];
    let runningBalance = 0;

    for (const tx of sampleTransactions) {
      runningBalance =
        tx.type === "REFUND_CREDIT" ? runningBalance + tx.amount : runningBalance - tx.amount;

      await WalletTransaction.findOneAndUpdate(
        { student: student._id, reference: tx.reference },
        {
          $set: {
            ...tx,
            student: student._id,
            balanceAfterTransaction: runningBalance,
          },
        },
        { upsert: true, returnDocument: "after", runValidators: true }
      );
    }

    await Student.updateOne(
      { _id: student._id },
      { $set: { walletBalance: runningBalance } }
    );
  }

  console.log(
    `Advising data ready: ${students.length} advising students, ${assignedCount} new advisor ` +
      `assignment(s). Current term: ${currentTerm.season} ${currentTerm.academicYear}.`
  );
};

seedAdvisingData()
  .catch((error) => {
    console.error("Advising data seeding failed:", error.message);
    process.exitCode = 1;
  })
  .finally(() => mongoose.connection.close());
