const mongoose = require("mongoose");
const StandardScheduleTemplate = require("../models/StandardScheduleTemplate");

const connectDB = async () => {
  try {
    await mongoose.connect(process.env.MONGODB_URI, {
      serverSelectionTimeoutMS: 10000,
      connectTimeoutMS: 10000,
    });
    // Remove the old cohort-only uniqueness rule. The model's current
    // templateIdentityKey index is rebuilt by Mongoose on startup.
    try {
      await StandardScheduleTemplate.collection.dropIndex(
        "academicTerm_1_major_1_semester_1_studyGroup_1_groupNumber_1"
      );
    } catch (error) {
      if (error?.codeName !== "IndexNotFound") throw error;
    }
    await StandardScheduleTemplate.syncIndexes();
    console.log("MongoDB connected successfully");
  } catch (error) {
    console.error("MongoDB connection failed:", error.message);
    throw error;
  }
};

module.exports = connectDB;
