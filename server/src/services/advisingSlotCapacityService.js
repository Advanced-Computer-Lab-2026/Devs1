const CourseOffering = require("../models/CourseOffering");
const { mapOfferingGroup } = require("./courseOfferingService");

const COMPONENTS = [
  { type: "LECTURE", field: "lectureGroupNumber" },
  { type: "TUTORIAL", field: "tutorialGroupNumber" },
  { type: "LAB", field: "labGroupNumber" },
];

const rowsForGroup = (offering, major, type, groupNumber) => (offering?.groups || []).filter((row) => {
  if (!row || row.type !== type || Number(row.groupNumber) !== Number(groupNumber)) return false;
  return mapOfferingGroup(row, offering.groups, offering.eligibleGroups).major === major;
});

const updateGroupSeatCount = async ({ offeringId, row, session, delta }) => {
  const capacityFilter = delta > 0
    ? { assignedStudentCount: { $lt: Number(row.maximumCapacity || 0) } }
    : { assignedStudentCount: { $gt: 0 } };
  const result = await CourseOffering.updateOne(
    { _id: offeringId, groups: { $elemMatch: { _id: row._id, ...capacityFilter } } },
    { $inc: { "groups.$.assignedStudentCount": delta } },
    { session }
  );
  return result.modifiedCount === 1;
};

// Removing a course releases its selected groups in the same transaction as
// the schedule edit. Duplicate legacy entries are counted only once per group.
const releaseEntrySeatCounts = async ({ entries, major, session }) => {
  const selectedEntries = (entries || []).filter((entry) => entry && COMPONENTS.some(({ field }) => entry[field] != null));
  const offeringIds = [...new Set(selectedEntries.map((entry) => String(entry.courseOffering)).filter(Boolean))];
  if (!offeringIds.length) return;
  const offerings = await CourseOffering.find({ _id: { $in: offeringIds } }).session(session).lean();
  const offeringById = new Map(offerings.map((offering) => [String(offering._id), offering]));
  const released = new Set();
  for (const entry of selectedEntries) {
    const offering = offeringById.get(String(entry.courseOffering));
    if (!offering) continue;
    for (const { type, field } of COMPONENTS) {
      const groupNumber = entry[field];
      if (!Number.isInteger(Number(groupNumber)) || Number(groupNumber) < 1) continue;
      const key = `${offering._id}|${type}|${major}|${Number(groupNumber)}`;
      if (released.has(key)) continue;
      released.add(key);
      for (const row of rowsForGroup(offering, major, type, groupNumber)) {
        // A zero counter can occur on pre-feature drafts; never decrement below zero.
        await updateGroupSeatCount({ offeringId: offering._id, row, session, delta: -1 });
      }
    }
  }
};

module.exports = { COMPONENTS, rowsForGroup, updateGroupSeatCount, releaseEntrySeatCounts };
