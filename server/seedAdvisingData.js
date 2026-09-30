require("dotenv").config();

const dns = require("dns");
dns.setServers(["8.8.8.8", "1.1.1.1"]);
const mongoose = require("mongoose");
const User = require("./src/models/User");
const Student = require("./src/models/Student");
const Advisor = require("./src/models/Advisor");
const AdvisorAssignment = require("./src/models/AdvisorAssignment");
const AcademicRecord = require("./src/models/AcademicRecord");
const Schedule = require("./src/models/Schedule");
const MandatoryCourseRemovalRequest = require("./src/models/MandatoryCourseRemovalRequest");
const { getCurrentActiveAcademicTerm } = require("./src/services/academicTermService");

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

// Left without an advisor so the list shows an unassigned student.
const UNASSIGNED_STUDENT = "61-11111";

// Has failed courses in its transcript, so one of them gets a pending removal
// request, which blocks the schedule on the Coordinator.
const REMOVAL_REQUEST_STUDENT = "61-10002";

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
      await Schedule.findOneAndUpdate(
        { student: student._id, academicTerm: currentTerm._id },
        {
          $set: { status: scheduleStatus },
          $setOnInsert: { scheduleType: "ADVISING", entries: [], registeredCreditHours: 0 },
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
