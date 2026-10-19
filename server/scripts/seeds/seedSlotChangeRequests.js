require("dotenv").config();

const dns = require("dns");
dns.setServers(["8.8.8.8", "1.1.1.1"]);
const mongoose = require("mongoose");
const Student = require("../../src/models/Student");
const Course = require("../../src/models/Course");
const CourseOffering = require("../../src/models/CourseOffering");
const Schedule = require("../../src/models/Schedule");
const SlotChangeRequest = require("../../src/models/SlotChangeRequest");
const AdvisorAssignment = require("../../src/models/AdvisorAssignment");
const Advisor = require("../../src/models/Advisor");

const seedSlotChangeRequests = async () => {
  try {
    if (!process.env.MONGODB_URI) {
      throw new Error("MONGODB_URI is not defined in environment variables.");
    }

    await mongoose.connect(process.env.MONGODB_URI);
    console.log("Connected to MongoDB.");

    // 1. Find a course to attach the requests to (e.g. CSEN 701 or first available course)
    let course = await Course.findOne({ code: "CSEN 701" });
    if (!course) {
      course = await Course.findOne();
    }
    if (!course) {
      throw new Error("No courses found in database. Run seedCourses.js first.");
    }

    // 2. Find a course offering for that course (or any offering)
    let offering = await CourseOffering.findOne({ course: course._id });
    if (!offering) {
      offering = await CourseOffering.findOne();
    }

    const tutorialSlot = offering?.tutorialGroups?.[0] || {
      groupNumber: 1,
      day: "MONDAY",
      startTime: "08:30",
      endTime: "10:00",
      room: "C5.201",
    };

    const labSlot = offering?.labGroups?.[0] || {
      groupNumber: 1,
      day: "WEDNESDAY",
      startTime: "10:15",
      endTime: "11:45",
      room: "C6.102",
    };

    // 3. Find target advising students
    const student1 = await Student.findOne({ studentId: "61-10001" }).populate("user");
    const student2 = await Student.findOne({ studentId: "61-10005" }).populate("user");
    const student3 = await Student.findOne({ studentId: "61-10002" }).populate("user");

    const targetStudents = [
      {
        student: student1,
        componentType: "TUTORIAL",
        status: "PENDING",
        slot: tutorialSlot,
        note: "Requesting move to Tuesday tutorial to resolve transport clash.",
      },
      {
        student: student2,
        componentType: "LAB",
        status: "APPROVED",
        slot: labSlot,
        note: "Morning lab slot clashes with medical appointment.",
        responseNote: "Approved and swapped to Lab Group 2.",
      },
      {
        student: student3,
        componentType: "TUTORIAL",
        status: "REJECTED",
        slot: tutorialSlot,
        note: "Would prefer Thursday slot with study group.",
        responseNote: "Target group is currently at maximum capacity.",
      },
    ];

    let createdCount = 0;

    for (const item of targetStudents) {
      if (!item.student) continue;

      // Find or create a schedule for this student so reference is valid
      let schedule = await Schedule.findOne({ student: item.student._id });
      if (!schedule) {
        schedule = await Schedule.create({
          student: item.student._id,
          academicTerm: offering?.academicTerm || new mongoose.Types.ObjectId(),
          status: "READY_FOR_STUDENT_REVIEW",
          items: [],
        });
      }

      await SlotChangeRequest.findOneAndUpdate(
        {
          student: item.student._id,
          course: course._id,
          componentType: item.componentType,
        },
        {
          $set: {
            schedule: schedule._id,
            status: item.status,
            preferenceNote: item.note,
            responseNote: item.responseNote || "",
            currentSlot: {
              courseOffering: offering?._id || new mongoose.Types.ObjectId(),
              groupNumber: item.slot.groupNumber || 1,
              day: item.slot.day || "MONDAY",
              startTime: item.slot.startTime || "08:30",
              endTime: item.slot.endTime || "10:00",
              room: item.slot.room || "C5.201",
            },
            submittedAt: new Date(),
          },
        },
        { upsert: true, returnDocument: "after" }
      );
      createdCount++;
      console.log(`  ✓ Upserted slot change request for ${item.student.studentId} (${item.status})`);
    }

    console.log(`\nSuccessfully seeded ${createdCount} sample slot-change request(s).`);
  } catch (error) {
    console.error("Failed to seed slot-change requests:", error);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
    console.log("Disconnected from MongoDB.");
  }
};

seedSlotChangeRequests();

