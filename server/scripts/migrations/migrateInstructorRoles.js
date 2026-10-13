require("dotenv").config();
const mongoose = require("mongoose");
const CourseOffering = require("../../src/models/CourseOffering");

(async () => {
  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000 });
  const result = await CourseOffering.updateMany(
    { instructors: { $exists: true } },
    { $set: { "instructors.$[instructor].role": "DOCTOR" } },
    { arrayFilters: [{ "instructor.role": { $exists: false } }] }
  );
  const offerings = await CourseOffering.find({}, { instructors: 1 }).lean();
  const roles = offerings.flatMap((offering) => offering.instructors || []).reduce((counts, instructor) => {
    const role = instructor.role || "MISSING";
    counts[role] = (counts[role] || 0) + 1;
    return counts;
  }, {});
  console.log(JSON.stringify({ matched: result.matchedCount, modified: result.modifiedCount, roles }));
  await mongoose.disconnect();
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
