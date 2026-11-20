// Recount offering rows referenced by slot-change requests, or every offering
// with --all-offerings. The default invocation is a dry run; --apply commits
// each offering's corrections in a transaction. Requests and schedules are
// never changed.
require("dotenv").config();
const mongoose = require("mongoose");
const SlotChangeRequest = require("../../src/models/SlotChangeRequest");
const Schedule = require("../../src/models/Schedule");
const Student = require("../../src/models/Student");
const CourseOffering = require("../../src/models/CourseOffering");
const { mapOfferingGroup } = require("../../src/services/courseOfferingService");

const FIELD = { LECTURE: "lectureGroupNumber", TUTORIAL: "tutorialGroupNumber", LAB: "labGroupNumber" };
const key = (value) => String(value || "");
const unique = (values) => [...new Set(values.map(key).filter(Boolean))];

async function planOffering(offering, session) {
  const schedules = await Schedule.find({ "entries.courseOffering": offering._id }).session(session).lean();
  const students = await Student.find({ _id: { $in: unique(schedules.map((schedule) => schedule.student)) } })
    .select("major").session(session).lean();
  const majorByStudent = new Map(students.map((student) => [key(student._id), student.major]));
  if (majorByStudent.size !== unique(schedules.map((schedule) => schedule.student)).length) {
    throw new Error("A schedule references a missing student; reconcile the reference before updating seat counts.");
  }
  const corrections = [];
  for (let index = 0; index < offering.groups.length; index += 1) {
    const row = offering.groups[index];
    if (!row || !FIELD[row.type] || !row._id) throw new Error("An offering has an invalid group row.");
    const mapped = mapOfferingGroup(row, offering.groups, offering.eligibleGroups);
    if (!mapped.major) throw new Error("A group has no resolvable major; reconcile its offering before updating seat counts.");
    const assigned = schedules.reduce((count, schedule) => count + schedule.entries.filter((entry) =>
      key(entry.courseOffering) === key(offering._id) &&
      entry[FIELD[row.type]] === row.groupNumber &&
      majorByStudent.get(key(schedule.student)) === mapped.major).length, 0);
    if (assigned > row.maximumCapacity) throw new Error("A scheduled group exceeds its maximum capacity.");
    if (assigned !== row.assignedStudentCount) corrections.push({ index, before: row.assignedStudentCount, after: assigned });
  }
  return corrections;
}

async function main() {
  const apply = process.argv.includes("--apply");
  const allOfferings = process.argv.includes("--all-offerings");
  if (process.argv.some((arg) => arg.startsWith("--") && !["--apply", "--all-offerings"].includes(arg))) {
    throw new Error("Only --apply and --all-offerings are supported.");
  }
  if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI is required.");
  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 8000 });
  try {
    const requests = allOfferings ? [] : await SlotChangeRequest.find().select("currentSlot requestedReplacementSlot").lean();
    const offeringIds = allOfferings ? (await CourseOffering.find().select("_id").lean()).map((offering) => key(offering._id))
      : unique(requests.flatMap((request) => [
        request.currentSlot?.courseOffering, request.requestedReplacementSlot?.courseOffering,
      ]));
    let changedRows = 0;
    for (const offeringId of offeringIds) {
      const session = await mongoose.startSession();
      try {
        await session.withTransaction(async () => {
          const offering = await CourseOffering.findById(offeringId).session(session).lean();
          if (!offering) throw new Error("A referenced offering is missing.");
          const corrections = await planOffering(offering, session);
          changedRows += corrections.length;
          if (!apply || !corrections.length) return;
          const sets = Object.fromEntries(corrections.map(({ index, after }) => [`groups.${index}.assignedStudentCount`, after]));
          const result = await CourseOffering.updateOne(
            { _id: offering._id, __v: offering.__v,
              $and: corrections.map(({ index, before }) => ({ [`groups.${index}.assignedStudentCount`]: before })) },
            { $set: sets, $inc: { __v: 1 } },
            { session, runValidators: true }
          );
          if (result.modifiedCount !== 1) throw new Error("An offering changed during reconciliation; retry after checking current schedules.");
        });
      } finally {
        await session.endSession();
      }
    }
    console.log(JSON.stringify({ mode: apply ? "applied" : "dry-run", referencedOfferings: offeringIds.length, changedRows }));
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((error) => {
  console.error(`Seat reconciliation failed: ${error.name}: ${error.message}`);
  process.exitCode = 1;
});
