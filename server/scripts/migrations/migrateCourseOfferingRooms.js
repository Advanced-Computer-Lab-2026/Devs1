require("dotenv").config();

const mongoose = require("mongoose");
const CourseOffering = require("../../src/models/CourseOffering");
const { isLectureRoom, isTeachingRoom } = require("../../src/constants/roomRules");

const toMinutes = (value) => {
  const [hours, minutes] = String(value).split(":").map(Number);
  return hours * 60 + minutes;
};

const overlaps = (first, second) =>
  first.day === second.day &&
  toMinutes(first.startTime) < toMinutes(second.endTime) &&
  toMinutes(second.startTime) < toMinutes(first.endTime);

const roomClashes = (candidate, group, occupied) =>
  occupied.some(
    (entry) =>
      entry.academicTerm === String(group.academicTerm) &&
      entry.room === candidate &&
      overlaps(entry, group)
  );

const lectureRooms = Array.from({ length: 20 }, (_, index) => `H${index + 1}`);
const teachingRooms = ["c", "b", "d"].flatMap((building) => {
  const lastPart = building === "c" ? 7 : 4;
  const firstPart = building === "c" ? 2 : 1;
  return Array.from({ length: lastPart - firstPart + 1 }, (_, partIndex) => {
    const part = firstPart + partIndex;
    return Array.from({ length: 3 }, (_, floorIndex) => {
      const floor = floorIndex + 1;
      return Array.from({ length: 10 }, (_, roomIndex) =>
        `${building}${part}.${floor}${String(roomIndex + 1).padStart(2, "0")}`
      );
    }).flat();
  }).flat();
});

const canonicalExistingRoom = (group) => {
  const room = String(group.room || "").trim();
  if (group.type === "LECTURE" && isLectureRoom(room.toUpperCase())) {
    return room.toUpperCase();
  }
  if (group.type !== "LECTURE" && isTeachingRoom(room.toLowerCase())) {
    return room.toLowerCase();
  }
  return null;
};

const inferMajor = (group, eligibleGroups) => {
  if (group.major) return group.major;
  const eligibleMajors = [...new Set((eligibleGroups || []).map((entry) => entry.major))];
  if (eligibleMajors.length === 1) return eligibleMajors[0];
  const number = Number(
    group.type === "TUTORIAL" ? group.lectureGroupNumber : group.groupNumber
  );
  const matching = [...new Set(
    (eligibleGroups || [])
      .filter((entry) => Number(entry.studyGroup) === number)
      .map((entry) => entry.major)
  )];
  return matching.length === 1 ? matching[0] : null;
};

async function migrate() {
  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000 });
  const offerings = await CourseOffering.find({}).sort({ academicTerm: 1, createdAt: 1 });
  const occupied = [];
  let changedOfferings = 0;
  let changedRooms = 0;

  for (const offering of offerings) {
    let offeringChanged = false;
    for (const group of offering.groups) {
      group.academicTerm = offering.academicTerm;
      const preferred = canonicalExistingRoom(group);
      const candidates = group.type === "LECTURE" ? lectureRooms : teachingRooms;
      const available = candidates.find((candidate) => {
        if (roomClashes(candidate, group, occupied)) return false;
        return true;
      });
      if (!available) {
        throw new Error(`No clash-free room remains for ${group.type} group ${group.groupNumber}.`);
      }

      // Preserve a valid room when it is not currently double-booked;
      // otherwise assign the first available room in the approved inventory.
      const selected = preferred && !roomClashes(preferred, group, occupied)
        ? preferred
        : available;
      const inferredMajor = inferMajor(group, offering.eligibleGroups);
      if (!group.major && inferredMajor) {
        group.major = inferredMajor;
        offeringChanged = true;
      }
      if (group.room !== selected) {
        group.room = selected;
        changedRooms += 1;
        offeringChanged = true;
      }
      occupied.push({
        academicTerm: String(offering.academicTerm),
        room: selected,
        day: group.day,
        startTime: group.startTime,
        endTime: group.endTime,
      });
    }

    if (offeringChanged) {
      await offering.save();
      changedOfferings += 1;
    }
  }

  console.log(JSON.stringify({
    examinedOfferings: offerings.length,
    changedOfferings,
    changedRooms,
    lectureRoomCount: lectureRooms.length,
    teachingRoomCount: teachingRooms.length,
  }, null, 2));
}

migrate()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => mongoose.connection.close());
