const path = require("path");
require("dotenv").config({ path: path.resolve(__dirname, "../../.env") });

const dns = require("dns");
dns.setServers(["8.8.8.8", "1.1.1.1"]);
const mongoose = require("mongoose");
const User = require("../../src/models/User");
const Student = require("../../src/models/Student");
const Schedule = require("../../src/models/Schedule");
const ScheduleActivity = require("../../src/models/ScheduleActivity");

const seedScheduleActivities = async () => {
  try {
    if (!process.env.MONGODB_URI) {
      throw new Error("MONGODB_URI is not defined in environment variables.");
    }

    await mongoose.connect(process.env.MONGODB_URI);
    console.log("Connected to MongoDB.");

    const coordinatorUser = await User.findOne({ role: "COORDINATOR" });
    const adminUser = await User.findOne({ role: "ADMINISTRATOR" });
    const advisorUser = await User.findOne({ role: "ADVISOR" });

    const staffCoordinator = {
      user: coordinatorUser?._id,
      fullName: coordinatorUser?.fullName || "System Coordinator",
      email: coordinatorUser?.email || "coordinator@guc.edu.eg",
      role: "COORDINATOR",
    };

    const staffAdmin = {
      user: adminUser?._id,
      fullName: adminUser?.fullName || "System Administrator",
      email: adminUser?.email || "administrator@guc.edu.eg",
      role: "ADMINISTRATOR",
    };

    const studentProcessed = await Student.findOne({ studentId: "61-10003" });
    const studentReopened = await Student.findOne({ studentId: "61-10009" });
    const studentGeneral = await Student.findOne({ studentId: "61-10001" });

    const sampleEntries = [
      {
        student: studentProcessed,
        action: "PROCESSED",
        scheduleVersion: 1,
        staff: staffCoordinator,
        occurredAt: new Date(Date.now() - 1000 * 60 * 60 * 48), // 2 days ago
      },
      {
        student: studentReopened,
        action: "PROCESSED",
        scheduleVersion: 1,
        staff: staffCoordinator,
        occurredAt: new Date(Date.now() - 1000 * 60 * 60 * 72), // 3 days ago
      },
      {
        student: studentReopened,
        action: "REOPENED",
        scheduleVersion: 2,
        staff: staffAdmin,
        reopeningReason: "Student approved for late elective addition with advisor concurrence.",
        occurredAt: new Date(Date.now() - 1000 * 60 * 60 * 24), // 1 day ago
      },
      {
        student: studentGeneral,
        action: "PROCESSED",
        scheduleVersion: 1,
        staff: staffCoordinator,
        occurredAt: new Date(Date.now() - 1000 * 60 * 60 * 12), // 12 hours ago
      },
      {
        student: studentGeneral,
        action: "REOPENED",
        scheduleVersion: 2,
        staff: staffAdmin,
        reopeningReason: "Urgent timetable adjustment due to room reallocation.",
        occurredAt: new Date(Date.now() - 1000 * 60 * 60 * 2), // 2 hours ago
      },
    ];

    let count = 0;
    for (const entry of sampleEntries) {
      if (!entry.student) continue;

      let schedule = await Schedule.findOne({ student: entry.student._id });
      if (!schedule) {
        schedule = await Schedule.create({
          student: entry.student._id,
          academicTerm: new mongoose.Types.ObjectId(),
          scheduleType: "ADVISING",
          status: entry.action,
          entries: [],
          registeredCreditHours: 0,
          version: entry.scheduleVersion,
        });
      }

      await ScheduleActivity.findOneAndUpdate(
        {
          student: entry.student._id,
          action: entry.action,
          scheduleVersion: entry.scheduleVersion,
        },
        {
          $set: {
            schedule: schedule._id,
            staff: entry.staff,
            reopeningReason: entry.reopeningReason || undefined,
            occurredAt: entry.occurredAt,
          },
        },
        { upsert: true, returnDocument: "after" }
      );
      count++;
    }

    console.log(`\nSuccessfully seeded ${count} schedule activity log entries.`);
  } catch (error) {
    console.error("Failed to seed schedule activities:", error);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
    console.log("Disconnected from MongoDB.");
  }
};

seedScheduleActivities();

