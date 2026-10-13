require("dotenv").config();
const mongoose = require("mongoose");
const CourseOffering = require("../../src/models/CourseOffering");
const Course = require("../../src/models/Course");
const Schedule = require("../../src/models/Schedule");
require("../../src/models/AcademicTerm");
const StandardScheduleTemplate = require("../../src/models/StandardScheduleTemplate");
const { buildCurriculumWarnings } = require("../../src/services/courseOfferingService");

const ids = {
  csen701Spring: "6ac58d8a9eed1e6d598a495d",
  csen702Spring: "6ac58d929eed1e6d598a4962",
  csen601: "6aca0d58b3aaed409ad02d10",
  csen1002: "6aca0ea392f64ef738c823b3",
  csen701Winter: "6aca8076b69666d68011cb6f",
  csen401: "6ac7aae63c98198540302efb",
  dmet501: "6acad28d6b308140c4537216",
};

const eligibleFromCourse = (course) => (course.majors || []).map((major) => ({
  major,
  semester: course.majorSemesters?.find((entry) => entry.major === major)?.semester || course.recommendedSemester,
  studyGroup: "1",
}));

const scheduleReferences = async (offeringId) => {
  const schedules = await Schedule.find({ "entries.courseOffering": offeringId }, { entries: 1 }).lean();
  return schedules.flatMap((schedule) => (schedule.entries || []).filter((entry) => String(entry.courseOffering) === String(offeringId)));
};

(async () => {
  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000 });
  const changed = [];
  const preservedSeasonExceptions = [];

  const springIds = [ids.csen701Spring, ids.csen702Spring];
  for (const id of springIds) {
    const offering = await CourseOffering.findById(id);
    if (!offering) continue;
    const course = await Course.findById(offering.course).lean();
    const references = await scheduleReferences(id);
    if (references.some((entry) => entry.labGroupNumber !== undefined)) {
      throw new Error(`Refusing to repurpose a referenced lab slot on ${id}.`);
    }
    const legacyLab = offering.groups.find((group) => group.type === "LAB");
    if (!legacyLab) continue;
    legacyLab.type = "LECTURE";
    legacyLab.frequency = "BIWEEKLY";
    legacyLab.groupNumber = 1;
    legacyLab.lectureGroupNumber = undefined;
    offering.eligibleGroups = eligibleFromCourse(course);
    offering.markModified("groups");
    offering.markModified("eligibleGroups");
    await offering.save();
    changed.push(`${course.code} Spring: repurposed the unused legacy lab row as the required biweekly lecture and restored catalogue eligibility.`);
  }

  {
    const offering = await CourseOffering.findById(ids.csen601);
    if (offering) {
      const lab = offering.groups.find((group) => group.type === "LAB");
      if (lab) lab.groupNumber = 1;
      const eligible = offering.eligibleGroups.find((group) => group.major === "CS");
      if (eligible) eligible.semester = 6;
      offering.markModified("groups");
      offering.markModified("eligibleGroups");
      await offering.save();
      changed.push("CSEN 601: aligned the lab number with Tutorial 1 and corrected the legacy CS semester to 6.");
    }
  }

  // Existing records predate the catalogue-season guard. Unpublish an
  // off-season offering when it has no schedule history. If it is referenced
  // by a schedule, preserve it for historical integrity and let the runtime
  // mark it non-schedulable; changing it would invalidate that schedule.
  const seasonOfferings = await CourseOffering.find({})
    .populate("course", "code offeringSeasons")
    .populate("academicTerm", "academicYear season");
  for (const offering of seasonOfferings) {
    const allowedSeasons = offering.course?.offeringSeasons || [];
    const season = offering.academicTerm?.season;
    if (!season || allowedSeasons.length === 0 || allowedSeasons.includes(season)) {
      continue;
    }

    const scheduleRefs = await Schedule.find(
      { "entries.courseOffering": offering._id },
      { _id: 1, status: 1 }
    ).lean();
    const templateRefs = await StandardScheduleTemplate.countDocuments({
      "courses.courseOffering": offering._id,
    });

    if (scheduleRefs.length === 0 && templateRefs === 0) {
      if (offering.publicationStatus !== "UNPUBLISHED") {
        offering.publicationStatus = "UNPUBLISHED";
        await offering.save();
        changed.push(
          `${offering.course.code} ${offering.academicTerm.academicYear} ${season}: unpublished legacy off-season offering.`
        );
      }
    } else {
      preservedSeasonExceptions.push({
        id: String(offering._id),
        code: offering.course.code,
        term: `${offering.academicTerm.academicYear} ${season}`,
        scheduleReferences: scheduleRefs.length,
        templateReferences: templateRefs,
        reason: "Preserved because existing schedule/template history references it.",
      });
    }
  }

  {
    const offering = await CourseOffering.findById(ids.csen1002);
    if (offering) {
      const labs = offering.groups.filter((group) => group.type === "LAB");
      const capacity = Math.max(...labs.map((group) => Number(group.maximumCapacity) || 0));
      labs.forEach((lab) => {
        lab.groupNumber = 1;
        lab.maximumCapacity = capacity;
      });
      offering.markModified("groups");
      await offering.save();
      changed.push("CSEN 1002: merged legacy lab numbers into Lab 1 and aligned both repeated lab rows to one capacity.");
    }
  }

  {
    const offering = await CourseOffering.findById(ids.csen701Winter);
    if (offering) {
      const lectures = offering.groups.filter((group) => group.type === "LECTURE");
      const secondLecture = lectures.find((group) => Number(group.groupNumber) === 2);
      if (secondLecture) {
        secondLecture.groupNumber = 1;
        secondLecture.frequency = "BIWEEKLY";
      }
      offering.markModified("groups");
      await offering.save();
      changed.push("CSEN 701 Winter: normalized the two legacy lecture numbers into Lecture 1 weekly + biweekly.");
    }
  }

  {
    const offering = await CourseOffering.findById(ids.csen401);
    if (offering) {
      const eligible = offering.eligibleGroups.find((group) => group.major === "CS");
      if (eligible) eligible.semester = 4;
      offering.markModified("eligibleGroups");
      await offering.save();
      changed.push("CSEN 401: corrected the legacy CS eligibility semester to 4.");
    }
  }

  {
    const offering = await CourseOffering.findById(ids.csen1002);
    if (offering) {
      const eligible = offering.eligibleGroups.find((group) => group.major === "CS");
      if (eligible) eligible.semester = 10;
      offering.markModified("eligibleGroups");
      await offering.save();
      changed.push("CSEN 1002: corrected the legacy CS eligibility semester to 10.");
    }
  }

  {
    const offering = await CourseOffering.findById(ids.dmet501);
    if (offering) {
      const course = await Course.findById(offering.course).lean();
      offering.eligibleGroups = offering.eligibleGroups.filter((group) => course.majors.includes(group.major));
      offering.markModified("eligibleGroups");
      await offering.save();
      changed.push("DMET 501: removed the legacy ineligible CS group, leaving the catalogue-approved DMET group.");
    }
  }

  const offerings = await CourseOffering.find({})
    .populate("course", "code lectureHours tutorialHours labHours")
    .lean();
  const remaining = offerings.flatMap((offering) => buildCurriculumWarnings(offering.course, offering.groups, offering.eligibleGroups).map((warning) => ({ id: String(offering._id), code: offering.course.code, warning })));
  console.log(JSON.stringify({ changed, preservedSeasonExceptions, offeringCount: offerings.length, remainingWarnings: remaining }, null, 2));
  if (remaining.length > 0) process.exitCode = 2;
  await mongoose.disconnect();
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
