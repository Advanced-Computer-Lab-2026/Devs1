#!/usr/bin/env node
/* eslint-disable no-console */

const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const Notification = require("../../src/models/Notification");
const Student = require("../../src/models/Student");
const Advisor = require("../../src/models/Advisor");
const AdvisorAssignment = require("../../src/models/AdvisorAssignment");
const SlotChangeRequest = require("../../src/models/SlotChangeRequest");
const Course = require("../../src/models/Course");
const Schedule = require("../../src/models/Schedule");
const CourseOffering = require("../../src/models/CourseOffering");
const AcademicTerm = require("../../src/models/AcademicTerm");
const User = require("../../src/models/User");

const {
  getMyNotifications,
  markNotificationAsRead,
  createNotification,
  notifyAdvisorOnStudentAssignment,
  notifyAdvisorOnSlotChangeSubmission,
  notifyAdvisorOnSlotChangeWithdrawal,
} = require("../../src/services/notificationService");

const {
  assignAdvisorToStudent,
} = require("../../src/services/coordinatorStudentService");

const {
  withdrawSlotChangeRequest,
  createSlotChangeRequest,
} = require("../../src/services/slotChangeService");

const runAllTests = async () => {
  console.log("=== REQUIREMENT 119: TEST SUITE START ===\n");

  let passed = 0;
  let failed = 0;

  const asyncTest = async (name, fn) => {
    try {
      await fn();
      console.log(`  ✓ ${name}`);
      passed += 1;
    } catch (err) {
      console.error(`  ✗ ${name}`);
      console.error(err);
      failed += 1;
    }
  };

  // ---------------------------------------------------------------------------
  // 1. Direct Notification Dispatch Functions
  // ---------------------------------------------------------------------------
  console.log("--- 1. Notification Dispatch Logic ---");

  await asyncTest("notifyAdvisorOnStudentAssignment creates in-app notification for advisor", async () => {
    const origCreate = Notification.create;
    let createdPayload = null;

    Notification.create = async (doc) => {
      createdPayload = doc;
      return { _id: new mongoose.Types.ObjectId(), ...doc };
    };

    const advisorUserId = new mongoose.Types.ObjectId();
    const studentObjectId = new mongoose.Types.ObjectId();

    try {
      const notif = await notifyAdvisorOnStudentAssignment({
        advisorUserId,
        studentId: "61-10001",
        studentName: "Ahmed Hassan",
        studentObjectId,
      });

      assert.ok(notif);
      assert.ok(createdPayload.recipient.equals(advisorUserId));
      assert.equal(createdPayload.type, "ADVISOR_STUDENT_ASSIGNED");
      assert.equal(createdPayload.title, "New Advising Student Assigned");
      assert.match(createdPayload.message, /61-10001/);
      assert.match(createdPayload.message, /Ahmed Hassan/);
      assert.deepEqual(createdPayload.channels, ["IN_APP"]);
      assert.ok(createdPayload.relatedEntity.entityId.equals(studentObjectId));
    } finally {
      Notification.create = origCreate;
    }
  });

  await asyncTest("notifyAdvisorOnSlotChangeSubmission finds active advisor and creates notification", async () => {
    const origAssignmentFind = AdvisorAssignment.findOne;
    const origStudentFind = Student.findById;
    const origCourseFind = Course.findById;
    const origNotifCreate = Notification.create;

    const advisorUserId = new mongoose.Types.ObjectId();
    const studentObjectId = new mongoose.Types.ObjectId();
    const requestId = new mongoose.Types.ObjectId();
    const courseId = new mongoose.Types.ObjectId();

    AdvisorAssignment.findOne = () => ({
      populate: () => Promise.resolve({
        advisor: {
          user: { _id: advisorUserId },
        },
      }),
    });

    Student.findById = () => ({
      select: () => ({
        populate: () => ({
          lean: async () => ({
            studentId: "61-10005",
            user: { fullName: "Mohamed Mahmoud" },
          }),
        }),
      }),
    });

    Course.findById = () => ({
      select: () => ({
        lean: async () => ({ code: "CSEN 701" }),
      }),
    });

    let createdPayload = null;
    Notification.create = async (doc) => {
      createdPayload = doc;
      return { _id: new mongoose.Types.ObjectId(), ...doc };
    };

    try {
      const notif = await notifyAdvisorOnSlotChangeSubmission({
        studentObjectId,
        requestId,
        courseId,
      });

      assert.ok(notif);
      assert.ok(createdPayload.recipient.equals(advisorUserId));
      assert.equal(createdPayload.type, "SLOT_CHANGE_SUBMITTED");
      assert.equal(createdPayload.title, "Slot-Change Request Submitted");
      assert.match(createdPayload.message, /61-10005/);
      assert.match(createdPayload.message, /CSEN 701/);
      assert.ok(createdPayload.relatedEntity.entityId.equals(requestId));
    } finally {
      AdvisorAssignment.findOne = origAssignmentFind;
      Student.findById = origStudentFind;
      Course.findById = origCourseFind;
      Notification.create = origNotifCreate;
    }
  });

  await asyncTest("notifyAdvisorOnSlotChangeWithdrawal finds active advisor and creates notification", async () => {
    const origAssignmentFind = AdvisorAssignment.findOne;
    const origStudentFind = Student.findById;
    const origNotifCreate = Notification.create;

    const advisorUserId = new mongoose.Types.ObjectId();
    const studentObjectId = new mongoose.Types.ObjectId();
    const requestId = new mongoose.Types.ObjectId();

    AdvisorAssignment.findOne = () => ({
      populate: () => Promise.resolve({
        advisor: {
          user: { _id: advisorUserId },
        },
      }),
    });

    Student.findById = () => ({
      select: () => ({
        populate: () => ({
          lean: async () => ({
            studentId: "61-10002",
            user: { fullName: "Omar Mohamed" },
          }),
        }),
      }),
    });

    let createdPayload = null;
    Notification.create = async (doc) => {
      createdPayload = doc;
      return { _id: new mongoose.Types.ObjectId(), ...doc };
    };

    try {
      const notif = await notifyAdvisorOnSlotChangeWithdrawal({
        studentObjectId,
        requestId,
        courseCode: "DMET 501",
      });

      assert.ok(notif);
      assert.ok(createdPayload.recipient.equals(advisorUserId));
      assert.equal(createdPayload.type, "SLOT_CHANGE_WITHDRAWN");
      assert.equal(createdPayload.title, "Slot-Change Request Withdrawn");
      assert.match(createdPayload.message, /61-10002/);
      assert.match(createdPayload.message, /DMET 501/);
    } finally {
      AdvisorAssignment.findOne = origAssignmentFind;
      Student.findById = origStudentFind;
      Notification.create = origNotifCreate;
    }
  });

  await asyncTest("gracefully returns null if student has no active advisor assigned", async () => {
    const origAssignmentFind = AdvisorAssignment.findOne;
    const origStudentFind = Student.findById;
    const origNotifCreate = Notification.create;

    AdvisorAssignment.findOne = () => ({
      populate: () => Promise.resolve(null),
    });

    Student.findById = () => ({
      select: () => ({
        populate: () => ({
          lean: async () => ({ studentId: "61-11111" }),
        }),
      }),
    });

    let notifCalled = false;
    Notification.create = async () => {
      notifCalled = true;
    };

    try {
      const result = await notifyAdvisorOnSlotChangeSubmission({
        studentObjectId: new mongoose.Types.ObjectId(),
        requestId: new mongoose.Types.ObjectId(),
        courseCode: "CSEN 102",
      });

      assert.equal(result, null);
      assert.equal(notifCalled, false);
    } finally {
      AdvisorAssignment.findOne = origAssignmentFind;
      Student.findById = origStudentFind;
      Notification.create = origNotifCreate;
    }
  });

  // ---------------------------------------------------------------------------
  // 2. Integration: Advisor Assignment Triggers Notification
  // ---------------------------------------------------------------------------
  console.log("\n--- 2. Integration: Assignment Trigger ---");

  await asyncTest("assignAdvisorToStudent triggers notifyAdvisorOnStudentAssignment", async () => {
    const origStudentFindOne = Student.findOne;
    const origUserFindOne = User.findOne;
    const origAdvisorFindOne = Advisor.findOne;
    const origAssignmentFindOne = AdvisorAssignment.findOne;
    const origAssignmentUpdate = AdvisorAssignment.updateOne;
    const origAssignmentSave = AdvisorAssignment.prototype.save;
    const origAssignmentFindById = AdvisorAssignment.findById;
    const origStartSession = AdvisorAssignment.startSession;
    const origNotifCreate = Notification.create;

    const advisorUserId = new mongoose.Types.ObjectId();
    const advisorDocId = new mongoose.Types.ObjectId();
    const studentDocId = new mongoose.Types.ObjectId();

    Student.findOne = () => ({
      select: () => ({
        populate: async () => ({
          _id: studentDocId,
          studentId: "61-10001",
          user: { fullName: "Ahmed Hassan" },
        }),
      }),
    });

    User.findOne = () => ({
      select: () => ({
        lean: async () => ({
          _id: advisorUserId,
          fullName: "Dr. Ahmed Advisor",
          email: "ahmed.advisor@guc.edu.eg",
        }),
      }),
    });

    Advisor.findOne = () => ({
      select: () => ({
        lean: async () => ({ _id: advisorDocId }),
      }),
    });

    AdvisorAssignment.startSession = async () => ({
      withTransaction: async (cb) => cb(),
      endSession: async () => {},
    });

    AdvisorAssignment.findOne = () => ({
      session: async () => null, // no previous assignment
    });

    AdvisorAssignment.prototype.save = async function () {
      this._id = new mongoose.Types.ObjectId();
      return this;
    };

    AdvisorAssignment.findById = () => ({
      select: () => ({
        lean: async () => ({ assignedAt: new Date() }),
      }),
    });

    let notifCreated = null;
    Notification.create = async (doc) => {
      notifCreated = doc;
      return { _id: new mongoose.Types.ObjectId(), ...doc };
    };

    try {
      const res = await assignAdvisorToStudent(
        "61-10001",
        "ahmed.advisor@guc.edu.eg",
        new mongoose.Types.ObjectId()
      );

      assert.ok(res);
      assert.ok(notifCreated, "Notification must be created on assignment");
      assert.ok(notifCreated.recipient.equals(advisorUserId));
      assert.equal(notifCreated.type, "ADVISOR_STUDENT_ASSIGNED");
      assert.match(notifCreated.message, /61-10001/);
    } finally {
      Student.findOne = origStudentFindOne;
      User.findOne = origUserFindOne;
      Advisor.findOne = origAdvisorFindOne;
      AdvisorAssignment.findOne = origAssignmentFindOne;
      AdvisorAssignment.updateOne = origAssignmentUpdate;
      AdvisorAssignment.prototype.save = origAssignmentSave;
      AdvisorAssignment.findById = origAssignmentFindById;
      AdvisorAssignment.startSession = origStartSession;
      Notification.create = origNotifCreate;
    }
  });

  // ---------------------------------------------------------------------------
  // 3. Integration: Slot Change Request Withdrawal & Submission Triggers
  // ---------------------------------------------------------------------------
  console.log("\n--- 3. Integration: Slot-Change Triggers ---");

  await asyncTest("withdrawSlotChangeRequest notifies advisor of withdrawal", async () => {
    const origStudentFindOne = Student.findOne;
    const origStudentFindById = Student.findById;
    const origCourseFind = Course.findById;
    const origSlotFindById = SlotChangeRequest.findById;
    const origAssignmentFind = AdvisorAssignment.findOne;
    const origNotifCreate = Notification.create;

    const studentObjectId = new mongoose.Types.ObjectId();
    const advisorUserId = new mongoose.Types.ObjectId();
    const requestId = new mongoose.Types.ObjectId();
    const courseId = new mongoose.Types.ObjectId();

    Student.findOne = () => ({
      select: () => ({
        lean: async () => ({
          _id: studentObjectId,
          studentId: "61-10001",
          studentType: "ADVISING",
        }),
      }),
    });

    Student.findById = () => ({
      select: () => ({
        populate: () => ({
          lean: async () => ({
            studentId: "61-10001",
            user: { fullName: "Ahmed Hassan" },
          }),
        }),
      }),
    });

    Course.findById = () => ({
      select: () => ({
        lean: async () => ({ code: "CSEN 701" }),
      }),
    });

    AdvisorAssignment.findOne = () => ({
      populate: () => Promise.resolve({
        advisor: {
          user: { _id: advisorUserId },
        },
      }),
    });

    const mockRequest = {
      _id: requestId,
      student: studentObjectId,
      course: courseId,
      status: "PENDING",
      save: async () => {},
    };

    SlotChangeRequest.findById = async () => mockRequest;

    let notifCreated = null;
    Notification.create = async (doc) => {
      notifCreated = doc;
      return { _id: new mongoose.Types.ObjectId(), ...doc };
    };

    try {
      const res = await withdrawSlotChangeRequest(
        { id: new mongoose.Types.ObjectId(), role: "STUDENT" },
        requestId.toHexString()
      );

      assert.equal(res.request.status, "WITHDRAWN");
      assert.ok(notifCreated, "Notification must be dispatched on withdrawal");
      assert.ok(notifCreated.recipient.equals(advisorUserId));
      assert.equal(notifCreated.type, "SLOT_CHANGE_WITHDRAWN");
      assert.match(notifCreated.message, /CSEN 701/);
    } finally {
      Student.findOne = origStudentFindOne;
      Student.findById = origStudentFindById;
      Course.findById = origCourseFind;
      SlotChangeRequest.findById = origSlotFindById;
      AdvisorAssignment.findOne = origAssignmentFind;
      Notification.create = origNotifCreate;
    }
  });

  await asyncTest("createSlotChangeRequest notifies advisor of submission", async () => {
    const origStudentFindOne = Student.findOne;
    const origStudentFindById = Student.findById;
    const origCourseFind = Course.findById;
    const origScheduleFindOne = Schedule.findOne;
    const origScheduleUpdateOne = Schedule.updateOne;
    const origOfferingFindById = CourseOffering.findById;
    const origTermFindOne = AcademicTerm.findOne;
    const origTermFindById = AcademicTerm.findById;
    const origSlotExists = SlotChangeRequest.exists;
    const origSlotCreate = SlotChangeRequest.create;
    const origAssignmentFind = AdvisorAssignment.findOne;
    const origStartSession = mongoose.startSession;
    const origNotifCreate = Notification.create;

    const studentObjectId = new mongoose.Types.ObjectId();
    const advisorUserId = new mongoose.Types.ObjectId();
    const courseId = new mongoose.Types.ObjectId();
    const scheduleId = new mongoose.Types.ObjectId();
    const termId = new mongoose.Types.ObjectId();
    const offeringId = new mongoose.Types.ObjectId();

    AcademicTerm.findOne = () => ({
      session: () => Promise.resolve({
        _id: termId,
        advisingStartDate: new Date(Date.now() - 86400000),
        advisingDeadline: new Date(Date.now() + 86400000),
      }),
      then: (resolve) => resolve({
        _id: termId,
        advisingStartDate: new Date(Date.now() - 86400000),
        advisingDeadline: new Date(Date.now() + 86400000),
      }),
    });
    AcademicTerm.findById = () => Promise.resolve({
      _id: termId,
      advisingStartDate: new Date(Date.now() - 86400000),
      advisingDeadline: new Date(Date.now() + 86400000),
    });

    Student.findOne = () => ({
      select: () => ({
        lean: async () => ({
          _id: studentObjectId,
          studentId: "61-10005",
          studentType: "ADVISING",
          major: "CS",
        }),
      }),
    });

    Student.findById = () => ({
      select: () => ({
        populate: () => ({
          lean: async () => ({
            studentId: "61-10005",
            user: { fullName: "Mohamed Mahmoud" },
          }),
        }),
      }),
    });

    Course.findById = () => ({
      select: () => ({
        lean: async () => ({ code: "MATH 501" }),
      }),
    });

    Schedule.findOne = () => ({
      lean: async () => ({
        _id: scheduleId,
        status: "READY_FOR_STUDENT_REVIEW",
        academicTerm: termId,
        entries: [
          {
            course: courseId,
            courseOffering: offeringId,
            tutorialGroupNumber: 1,
          },
        ],
      }),
    });

    CourseOffering.findById = () => ({
      lean: async () => ({
        _id: offeringId,
        groups: [
          {
            type: "TUTORIAL",
            groupNumber: 1,
            day: "MONDAY",
            startTime: "08:30",
            endTime: "10:00",
            room: "C5.201",
          },
        ],
      }),
    });

    mongoose.startSession = async () => ({
      withTransaction: async (cb) => cb(),
      endSession: async () => {},
    });

    Schedule.updateOne = async () => ({ matchedCount: 1 });
    SlotChangeRequest.exists = () => ({ session: async () => false });

    SlotChangeRequest.create = async (docs) => {
      const list = Array.isArray(docs) ? docs : [docs];
      return list.map((d) => ({
        _id: new mongoose.Types.ObjectId(),
        ...d,
        toObject: () => d,
      }));
    };

    AdvisorAssignment.findOne = () => ({
      populate: () => Promise.resolve({
        advisor: {
          user: { _id: advisorUserId },
        },
      }),
    });

    let notifCreated = null;
    Notification.create = async (doc) => {
      notifCreated = doc;
      return { _id: new mongoose.Types.ObjectId(), ...doc };
    };

    try {
      const res = await createSlotChangeRequest(
        { id: new mongoose.Types.ObjectId(), role: "STUDENT" },
        {
          courseId,
          componentType: "TUTORIAL",
          currentSlot: {
            courseOffering: offeringId.toHexString(),
            groupNumber: 1,
            day: "MONDAY",
            startTime: "08:30",
            endTime: "10:00",
            room: "C5.201",
          },
          preferenceNote: "Prefer Tuesday tutorial",
        }
      );

      assert.equal(res.request.status, "PENDING");
      assert.ok(notifCreated, "Notification must be dispatched on submission");
      assert.ok(notifCreated.recipient.equals(advisorUserId));
      assert.equal(notifCreated.type, "SLOT_CHANGE_SUBMITTED");
      assert.match(notifCreated.message, /MATH 501/);
    } finally {
      Student.findOne = origStudentFindOne;
      Student.findById = origStudentFindById;
      Course.findById = origCourseFind;
      CourseOffering.findById = origOfferingFindById;
      AcademicTerm.findOne = origTermFindOne;
      AcademicTerm.findById = origTermFindById;
      Schedule.findOne = origScheduleFindOne;
      Schedule.updateOne = origScheduleUpdateOne;
      SlotChangeRequest.exists = origSlotExists;
      SlotChangeRequest.create = origSlotCreate;
      AdvisorAssignment.findOne = origAssignmentFind;
      mongoose.startSession = origStartSession;
      Notification.create = origNotifCreate;
    }
  });

  // ---------------------------------------------------------------------------
  // 4. Advisor Notification Querying & Mark As Read
  // ---------------------------------------------------------------------------
  console.log("\n--- 4. Advisor Viewing & Interacting with Notifications ---");

  await asyncTest("getMyNotifications retrieves in-app notifications for advisor", async () => {
    const origFind = Notification.find;
    const advisorUserId = new mongoose.Types.ObjectId();

    Notification.find = (filter) => {
      assert.ok(filter.recipient.equals(advisorUserId));
      assert.equal(filter.channels, "IN_APP");
      return {
        sort: () => [
          {
            _id: new mongoose.Types.ObjectId(),
            title: "New Advising Student Assigned",
            message: "You have been assigned to advise student 61-10001.",
            type: "ADVISOR_STUDENT_ASSIGNED",
            isRead: false,
          },
        ],
      };
    };

    try {
      const list = await getMyNotifications(advisorUserId);
      assert.equal(list.length, 1);
      assert.equal(list[0].type, "ADVISOR_STUDENT_ASSIGNED");
    } finally {
      Notification.find = origFind;
    }
  });

  await asyncTest("markNotificationAsRead updates notification state to isRead: true", async () => {
    const origFindOneAndUpdate = Notification.findOneAndUpdate;
    const advisorUserId = new mongoose.Types.ObjectId();
    const notifId = new mongoose.Types.ObjectId();

    Notification.findOneAndUpdate = async (filter, update) => {
      assert.equal(String(filter._id), notifId.toHexString());
      assert.ok(filter.recipient.equals(advisorUserId));
      assert.equal(update.$set.isRead, true);
      return {
        _id: notifId,
        isRead: true,
        readAt: update.$set.readAt,
      };
    };

    try {
      const updated = await markNotificationAsRead(advisorUserId, notifId.toHexString());
      assert.equal(updated.isRead, true);
      assert.ok(updated.readAt instanceof Date);
    } finally {
      Notification.findOneAndUpdate = origFindOneAndUpdate;
    }
  });

  console.log(`\n========================================`);
  console.log(`REQ 119 TEST RESULTS: ${passed} passed, ${failed} failed`);
  console.log(`========================================\n`);

  if (failed > 0) {
    process.exit(1);
  }
};

runAllTests().catch((err) => {
  console.error("Test runner failed unexpectedly:", err);
  process.exit(1);
});
