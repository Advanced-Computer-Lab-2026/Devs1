require("dotenv").config();

const mongoose = require("mongoose");
const CourseOffering = require("../../src/models/CourseOffering");
const { SLOT_TIME_PAIRS } = require("../../src/constants/slotTimes");

const toMinutes = (value) => {
  const [hours, minutes] = String(value).split(":").map(Number);
  return hours * 60 + minutes;
};

const overlaps = (first, second) =>
  first.day === second.day &&
  toMinutes(first.startTime) < toMinutes(second.endTime) &&
  toMinutes(second.startTime) < toMinutes(first.endTime);

const choosePair = (group, assigned) => {
  const oldStart = toMinutes(group.startTime);
  const oldEnd = toMinutes(group.endTime);
  const candidates = SLOT_TIME_PAIRS
    .map((pair, index) => ({
      ...pair,
      index,
      distance:
        Math.abs(toMinutes(pair.start) - oldStart) +
        Math.abs(toMinutes(pair.end) - oldEnd),
    }))
    .sort((first, second) => first.distance - second.distance || first.index - second.index);

  const selected = candidates.find((candidate) =>
    !assigned.some((other) => overlaps(
      {
        day: group.day,
        startTime: candidate.start,
        endTime: candidate.end,
      },
      other
    ))
  );

  if (!selected) {
    throw new Error(
      `No clash-free approved slot remains for ${group.type} group ${group.groupNumber} on ${group.day}.`
    );
  }
  return selected;
};

async function migrate() {
  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000 });

  const offerings = await CourseOffering.find({});
  let changedOfferings = 0;
  let changedSlots = 0;

  for (const offering of offerings) {
    const assignedByDay = new Map();
    const originalGroups = [...offering.groups].sort((first, second) => {
      const dayOrder = String(first.day).localeCompare(String(second.day));
      return dayOrder || toMinutes(first.startTime) - toMinutes(second.startTime);
    });

    let offeringChanged = false;
    for (const group of originalGroups) {
      const assigned = assignedByDay.get(group.day) || [];
      const pair = choosePair(group, assigned);
      const changed = group.startTime !== pair.start || group.endTime !== pair.end;
      if (changed) {
        group.startTime = pair.start;
        group.endTime = pair.end;
        changedSlots += 1;
        offeringChanged = true;
      }
      assigned.push({ day: group.day, startTime: group.startTime, endTime: group.endTime });
      assignedByDay.set(group.day, assigned);
    }

    if (offeringChanged) {
      await offering.save();
      changedOfferings += 1;
    }
  }

  console.log(JSON.stringify({
    examinedOfferings: offerings.length,
    changedOfferings,
    changedSlots,
    approvedPairs: SLOT_TIME_PAIRS,
  }, null, 2));
}

migrate()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => mongoose.connection.close());
