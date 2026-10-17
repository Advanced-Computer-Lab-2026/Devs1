require("dotenv").config();

const dns = require("dns");
dns.setServers(["8.8.8.8", "1.1.1.1"]);
const mongoose = require("mongoose");
const User = require("../../src/models/User");
const Student = require("../../src/models/Student");
const Course = require("../../src/models/Course");
const AcademicRecord = require("../../src/models/AcademicRecord");
const Schedule = require("../../src/models/Schedule");
const { getCurrentActiveAcademicTerm } = require("../../src/services/academicTermService");
const { BACHELOR_SEASONS, evaluateBachelorEligibility } = require("../../src/services/bachelorProjectService");

// Requirement 60: records the bachelor project on the current-term advising
// schedule of every student who meets the eligibility rules.
//
//   node scripts/migrations/assignEligibleBachelorProjects.js --by=coordinator@guc.edu.eg
//       dry run: lists what would change, writes nothing
//   node scripts/migrations/assignEligibleBachelorProjects.js --by=coordinator@guc.edu.eg --apply
//       writes the changes
//   --season=SPRING (default) or --season=WINTER
//
// Eligibility is recalculated from each transcript. A schedule that already has
// a project is left alone, so the script is safe to rerun. Taking the project
// in the schedule's own term needs an empty schedule (its courses would need
// approved extra hours), so such schedules are skipped with a reason.

const argument = (name) => process.argv.find((value) => value.startsWith(`--${name}=`))?.split("=")[1];
const apply = process.argv.includes("--apply");
const season = (argument("season") || "SPRING").toUpperCase();
const staffEmail = (argument("by") || "").toLowerCase();

const run = async () => {
  if (!BACHELOR_SEASONS.includes(season)) throw new Error("--season must be WINTER or SPRING.");
  if (!staffEmail) throw new Error("--by=<Advisor or Coordinator GUC email> is required to record who added the project.");

  await mongoose.connect(process.env.MONGODB_URI);
  const staff = await User.findOne({ email: staffEmail, role: { $in: ["ADVISOR", "COORDINATOR"] }, accountStatus: "ACTIVE" }).lean();
  if (!staff) throw new Error(`No active Advisor or Coordinator with email ${staffEmail}.`);
  const term = await getCurrentActiveAcademicTerm();
  if (!term) throw new Error("No active academic term.");
  const takenThisTerm = season === term.season;
  console.log(`${apply ? "Applying" : "Dry run"}: ${season} project for ${term.season} ${term.academicYear} schedules ` +
    `(${takenThisTerm ? "taken this term" : `planned for the next ${season} term`}), by ${staff.fullName}.\n`);

  const [students, catalogue] = await Promise.all([
    Student.find({ studentType: "ADVISING", enrollmentStatus: "ACTIVE" }).sort({ studentId: 1 }).lean(),
    Course.find().select("code name courseType faculty majors recommendedSemester majorSemesters").lean(),
  ]);
  const counts = { added: 0, already: 0, skipped: 0, ineligible: 0 };
  for (const student of students) {
    const records = await AcademicRecord.find({ student: student._id }).lean();
    const eligibility = evaluateBachelorEligibility({
      student, records, catalogue: catalogue.filter((course) => course.faculty === student.faculty),
    });
    if (!eligibility.eligible) {
      counts.ineligible += 1;
      continue;
    }
    const schedule = await Schedule.findOne({ student: student._id, academicTerm: term._id, scheduleType: "ADVISING" }).lean();
    const label = `${student.studentId} (semester ${student.currentSemester})`;
    if (!schedule) {
      counts.skipped += 1;
      console.log(`SKIP     ${label}: no advising schedule for this term; create a draft first.`);
      continue;
    }
    if (schedule.bachelorProject) {
      counts.already += 1;
      console.log(`ALREADY  ${label}: ${schedule.bachelorProject.season} project already recorded.`);
      continue;
    }
    if (takenThisTerm && schedule.entries.length) {
      counts.skipped += 1;
      console.log(`SKIP     ${label}: ${schedule.entries.length} course(s) in the schedule; taking the project this term needs an empty schedule.`);
      continue;
    }

    const bachelorProject = { season, addedBy: staff._id, addedAt: new Date() };
    if (apply) {
      await new Schedule({ ...schedule, bachelorProject, version: schedule.version + 1, lastUpdatedBy: staff._id }).validate();
      const updated = await Schedule.findOneAndUpdate(
        { _id: schedule._id, version: schedule.version, bachelorProject: { $exists: false } },
        { $set: { bachelorProject, lastUpdatedBy: staff._id }, $inc: { version: 1 } },
        { returnDocument: "after", runValidators: true }
      );
      if (!updated) {
        counts.skipped += 1;
        console.log(`SKIP     ${label}: the schedule changed while running; rerun the script.`);
        continue;
      }
    }
    counts.added += 1;
    console.log(`${apply ? "ADDED" : "WOULD ADD"}  ${label}: ${season} project on its ${schedule.status} schedule` +
      `${eligibility.failedCourses.length ? ` (eligible with failed ${eligibility.failedCourses.map((course) => course.code).join(", ")})` : ""}.`);
  }
  console.log(`\n${apply ? "Added" : "Would add"} ${counts.added}; already had one ${counts.already}; skipped ${counts.skipped}; ineligible ${counts.ineligible}.`);
};

run()
  .catch((error) => {
    console.error("Assigning bachelor projects failed:", error.message);
    process.exitCode = 1;
  })
  .finally(() => mongoose.connection.close());
