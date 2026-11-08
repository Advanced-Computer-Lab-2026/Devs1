#!/usr/bin/env node
/* eslint-disable no-console */

const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const Notification = require("../../src/models/Notification");
const User = require("../../src/models/User");
const Student = require("../../src/models/Student");
const Advisor = require("../../src/models/Advisor");
const AcademicRecord = require("../../src/models/AcademicRecord");
const MandatoryCourseRemovalRequest = require("../../src/models/MandatoryCourseRemovalRequest");
const ExtraHoursRequest = require("../../src/models/ExtraHoursRequest");
const Schedule = require("../../src/models/Schedule");
const Course = require("../../src/models/Course");

const {
  getMyNotifications,
  markNotificationAsRead,
  notifyCoordinatorsOnActionRequired,
  notifyCoordinatorsOnGraduationPlanSubmission,
  notifyCoordinatorsOnExitExamRequest,
  notifyCoordinatorsOnMandatoryCourseRemoval,
  notifyCoordinatorsOnExtraHoursRequest,
  notifyCoordinatorsOnFinancialReversal,
} = require("../../src/services/notificationService");

const {
  submitMandatoryCourseRemoval,
} = require("../../src/services/mandatoryCourseRemovalService");

const runAllTests = async () => {
  console.log("=== REQUIREMENT 120: TEST SUITE START ===\n");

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
  // 1. Base Dispatcher to All Active Coordinators
  // ---------------------------------------------------------------------------
  console.log("--- 1. Base Coordinator Dispatcher ---");

  await asyncTest("dispatches notification to every active coordinator", async () => {
    const origUserFind = User.find;
    const origNotifCreate = Notification.create;

    const coord1 = new mongoose.Types.ObjectId();
    const coord2 = new mongoose.Types.ObjectId();

    User.find = (filter) => {
      assert.equal(filter.role, "COORDINATOR");
      assert.equal(filter.accountStatus, "ACTIVE");
      return {
        select: () => ({
          lean: async () => [{ _id: coord1 }, { _id: coord2 }],
        }),
      };
    };

    const createdDocs = [];
    Notification.create = async (doc) => {
      createdDocs.push(doc);
      return { _id: new mongoose.Types.ObjectId(), ...doc };
    };

    try {
      const results = await notifyCoordinatorsOnActionRequired({
        type: "TEST_ACTION_REQUIRED",
        title: "Test Coordinator Notification",
        message: "Something requires Coordinator attention.",
      });

      assert.equal(results.length, 2);
      assert.equal(createdDocs.length, 2);
      assert.ok(createdDocs.some((d) => d.recipient.equals(coord1)));
      assert.ok(createdDocs.some((d) => d.recipient.equals(coord2)));
      assert.equal(createdDocs[0].type, "TEST_ACTION_REQUIRED");
      assert.deepEqual(createdDocs[0].channels, ["IN_APP"]);
    } finally {
      User.find = origUserFind;
      Notification.create = origNotifCreate;
    }
  });

  await asyncTest("returns empty array if no active coordinators exist", async () => {
    const origUserFind = User.find;
    const origNotifCreate = Notification.create;

    User.find = () => ({
      select: () => ({
        lean: async () => [],
      }),
    });

    let notifCalled = false;
    Notification.create = async () => {
      notifCalled = true;
    };

    try {
      const results = await notifyCoordinatorsOnActionRequired({
        type: "TEST_ACTION",
        title: "Test",
        message: "Msg",
      });

      assert.deepEqual(results, []);
      assert.equal(notifCalled, false);
    } finally {
      User.find = origUserFind;
      Notification.create = origNotifCreate;
    }
  });

  // ---------------------------------------------------------------------------
  // 2. The 5 Specific Coordinator Action Triggers
  // ---------------------------------------------------------------------------
  console.log("\n--- 2. Five Specific Action Triggers ---");

  await asyncTest("1) Graduation Plan Submission trigger notifies coordinators", async () => {
    const origUserFind = User.find;
    const origNotifCreate = Notification.create;

    const coordId = new mongoose.Types.ObjectId();
    const planId = new mongoose.Types.ObjectId();

    User.find = () => ({
      select: () => ({
        lean: async () => [{ _id: coordId }],
      }),
    });

    let createdDoc = null;
    Notification.create = async (doc) => {
      createdDoc = doc;
      return { _id: new mongoose.Types.ObjectId(), ...doc };
    };

    try {
      const res = await notifyCoordinatorsOnGraduationPlanSubmission({
        studentId: "61-10001",
        studentName: "Ahmed Hassan",
        planId,
      });

      assert.equal(res.length, 1);
      assert.ok(createdDoc.recipient.equals(coordId));
      assert.equal(createdDoc.type, "GRADUATION_PLAN_SUBMITTED");
      assert.equal(createdDoc.title, "Graduation Plan Submitted");
      assert.match(createdDoc.message, /61-10001/);
      assert.match(createdDoc.message, /Ahmed Hassan/);
      assert.ok(createdDoc.relatedEntity.entityId.equals(planId));
    } finally {
      User.find = origUserFind;
      Notification.create = origNotifCreate;
    }
  });

  await asyncTest("2) Exit-Exam Request trigger notifies coordinators", async () => {
    const origUserFind = User.find;
    const origNotifCreate = Notification.create;

    const coordId = new mongoose.Types.ObjectId();
    const requestId = new mongoose.Types.ObjectId();

    User.find = () => ({
      select: () => ({
        lean: async () => [{ _id: coordId }],
      }),
    });

    let createdDoc = null;
    Notification.create = async (doc) => {
      createdDoc = doc;
      return { _id: new mongoose.Types.ObjectId(), ...doc };
    };

    try {
      const res = await notifyCoordinatorsOnExitExamRequest({
        studentId: "61-10005",
        studentName: "Mohamed Mahmoud",
        courseCode: "CSEN 401",
        requestId,
      });

      assert.equal(res.length, 1);
      assert.ok(createdDoc.recipient.equals(coordId));
      assert.equal(createdDoc.type, "EXIT_EXAM_REQUEST_ACTION_REQUIRED");
      assert.equal(createdDoc.title, "Exit-Exam Request Requires Action");
      assert.match(createdDoc.message, /61-10005/);
      assert.match(createdDoc.message, /CSEN 401/);
      assert.ok(createdDoc.relatedEntity.entityId.equals(requestId));
    } finally {
      User.find = origUserFind;
      Notification.create = origNotifCreate;
    }
  });

  await asyncTest("3) Mandatory-Course Removal Request trigger notifies coordinators", async () => {
    const origUserFind = User.find;
    const origNotifCreate = Notification.create;

    const coordId = new mongoose.Types.ObjectId();
    const requestId = new mongoose.Types.ObjectId();

    User.find = () => ({
      select: () => ({
        lean: async () => [{ _id: coordId }],
      }),
    });

    let createdDoc = null;
    Notification.create = async (doc) => {
      createdDoc = doc;
      return { _id: new mongoose.Types.ObjectId(), ...doc };
    };

    try {
      const res = await notifyCoordinatorsOnMandatoryCourseRemoval({
        studentId: "61-10002",
        studentName: "Omar Mohamed",
        courseCode: "DMET 501",
        requestId,
      });

      assert.equal(res.length, 1);
      assert.ok(createdDoc.recipient.equals(coordId));
      assert.equal(createdDoc.type, "MANDATORY_COURSE_REMOVAL_ACTION_REQUIRED");
      assert.equal(createdDoc.title, "Mandatory-Course Removal Requires Action");
      assert.match(createdDoc.message, /61-10002/);
      assert.match(createdDoc.message, /DMET 501/);
      assert.ok(createdDoc.relatedEntity.entityId.equals(requestId));
    } finally {
      User.find = origUserFind;
      Notification.create = origNotifCreate;
    }
  });

  await asyncTest("4) Extra-Hours Request trigger notifies coordinators", async () => {
    const origUserFind = User.find;
    const origNotifCreate = Notification.create;

    const coordId = new mongoose.Types.ObjectId();
    const requestId = new mongoose.Types.ObjectId();

    User.find = () => ({
      select: () => ({
        lean: async () => [{ _id: coordId }],
      }),
    });

    let createdDoc = null;
    Notification.create = async (doc) => {
      createdDoc = doc;
      return { _id: new mongoose.Types.ObjectId(), ...doc };
    };

    try {
      const res = await notifyCoordinatorsOnExtraHoursRequest({
        studentId: "61-10004",
        studentName: "Kareem Tarek",
        requestId,
      });

      assert.equal(res.length, 1);
      assert.ok(createdDoc.recipient.equals(coordId));
      assert.equal(createdDoc.type, "EXTRA_HOURS_REQUEST_ACTION_REQUIRED");
      assert.equal(createdDoc.title, "Extra-Hours Request Requires Action");
      assert.match(createdDoc.message, /61-10004/);
      assert.ok(createdDoc.relatedEntity.entityId.equals(requestId));
    } finally {
      User.find = origUserFind;
      Notification.create = origNotifCreate;
    }
  });

  await asyncTest("5) Financial-Reversal Request trigger notifies coordinators", async () => {
    const origUserFind = User.find;
    const origNotifCreate = Notification.create;

    const coordId = new mongoose.Types.ObjectId();
    const recordId = new mongoose.Types.ObjectId();

    User.find = () => ({
      select: () => ({
        lean: async () => [{ _id: coordId }],
      }),
    });

    let createdDoc = null;
    Notification.create = async (doc) => {
      createdDoc = doc;
      return { _id: new mongoose.Types.ObjectId(), ...doc };
    };

    try {
      const res = await notifyCoordinatorsOnFinancialReversal({
        studentId: "61-10006",
        studentName: "Mona Adel",
        recordId,
      });

      assert.equal(res.length, 1);
      assert.ok(createdDoc.recipient.equals(coordId));
      assert.equal(createdDoc.type, "FINANCIAL_REVERSAL_ACTION_REQUIRED");
      assert.equal(createdDoc.title, "Financial Reversal Requires Action");
      assert.match(createdDoc.message, /61-10006/);
      assert.ok(createdDoc.relatedEntity.entityId.equals(recordId));
    } finally {
      User.find = origUserFind;
      Notification.create = origNotifCreate;
    }
  });

  // ---------------------------------------------------------------------------
  // 3. Integration Test: Service Invocation
  // ---------------------------------------------------------------------------
  console.log("\n--- 3. Service Integration ---");

  await asyncTest("submitMandatoryCourseRemoval in mandatoryCourseRemovalService dispatches notification", async () => {
    const origUserFindById = User.findById;
    const origUserFind = User.find;
    const origAdvisorFindOne = Advisor.findOne;
    const origStudentFindOne = Student.findOne;
    const origStudentUpdateOne = Student.updateOne;
    const origAcademicFind = AcademicRecord.find;
    const origRemovalFind = MandatoryCourseRemovalRequest.find;
    const origRemovalExists = MandatoryCourseRemovalRequest.exists;
    const origRemovalCreate = MandatoryCourseRemovalRequest.create;
    const origStartSession = mongoose.startSession;
    const origNotifCreate = Notification.create;

    const advisorUserId = new mongoose.Types.ObjectId();
    const advisorDocId = new mongoose.Types.ObjectId();
    const studentDocId = new mongoose.Types.ObjectId();
    const coordUserId = new mongoose.Types.ObjectId();
    const courseId = new mongoose.Types.ObjectId();

    mongoose.startSession = async () => ({
      withTransaction: async (cb) => cb(),
      endSession: async () => {},
    });

    Student.updateOne = async () => ({ matchedCount: 1 });
    MandatoryCourseRemovalRequest.exists = () => ({
      session: async () => false,
    });

    User.findById = () => ({
      select: () => ({
        lean: async () => ({
          _id: advisorUserId,
          role: "ADVISOR",
          accountStatus: "ACTIVE",
        }),
      }),
    });

    Advisor.findOne = () => ({
      select: () => ({
        lean: async () => ({ _id: advisorDocId }),
      }),
    });

    Student.findOne = () => ({
      populate: () => ({
        lean: async () => ({
          _id: studentDocId,
          studentId: "61-10002",
          enrollmentStatus: "ACTIVE",
          user: { role: "STUDENT", accountStatus: "ACTIVE", fullName: "Omar Mohamed" },
        }),
      }),
    });

    AcademicRecord.find = () => ({
      populate: () => ({
        populate: () => ({
          lean: async () => [
            {
              course: {
                _id: courseId,
                code: "CSEN 102",
                name: "Intro to CS",
                courseType: "CORE",
                creditHours: 4,
                offeringSeasons: ["WINTER"],
              },
              academicTerm: { academicYear: "2024/2025", season: "WINTER" },
              status: "FAILED",
              grade: "F",
              points: 0,
            },
          ],
        }),
      }),
    });

    MandatoryCourseRemovalRequest.find = () => ({
      sort: () => ({
        lean: async () => [],
      }),
    });

    MandatoryCourseRemovalRequest.create = async (docs) => {
      const list = Array.isArray(docs) ? docs : [docs];
      return list.map((d) => ({ _id: new mongoose.Types.ObjectId(), ...d }));
    };

    User.find = () => ({
      select: () => ({
        lean: async () => [{ _id: coordUserId }],
      }),
    });

    let notifCreated = null;
    Notification.create = async (doc) => {
      notifCreated = doc;
      return { _id: new mongoose.Types.ObjectId(), ...doc };
    };

    try {
      const res = await submitMandatoryCourseRemoval(
        { id: advisorUserId.toHexString(), role: "ADVISOR" },
        "61-10002",
        {
          courseId: courseId.toHexString(),
          reasonType: "MAKEUP_ELIGIBILITY",
          reason: "Student eligible for makeup examination",
        }
      );

      assert.ok(res);
      assert.ok(notifCreated, "Notification must be dispatched on removal request creation");
      assert.ok(notifCreated.recipient.equals(coordUserId));
      assert.equal(notifCreated.type, "MANDATORY_COURSE_REMOVAL_ACTION_REQUIRED");
      assert.match(notifCreated.message, /61-10002/);
    } finally {
      mongoose.startSession = origStartSession;
      User.findById = origUserFindById;
      User.find = origUserFind;
      Advisor.findOne = origAdvisorFindOne;
      Student.findOne = origStudentFindOne;
      Student.updateOne = origStudentUpdateOne;
      AcademicRecord.find = origAcademicFind;
      MandatoryCourseRemovalRequest.find = origRemovalFind;
      MandatoryCourseRemovalRequest.exists = origRemovalExists;
      MandatoryCourseRemovalRequest.create = origRemovalCreate;
      Notification.create = origNotifCreate;
    }
  });

  // ---------------------------------------------------------------------------
  // 4. Coordinator Viewing & Marking As Read
  // ---------------------------------------------------------------------------
  console.log("\n--- 4. Coordinator Notifications Consumption ---");

  await asyncTest("coordinator retrieves notifications and marks them as read", async () => {
    const origFind = Notification.find;
    const origFindOneAndUpdate = Notification.findOneAndUpdate;
    const coordUserId = new mongoose.Types.ObjectId();
    const notifId = new mongoose.Types.ObjectId();

    Notification.find = (filter) => {
      assert.ok(filter.recipient.equals(coordUserId));
      return {
        sort: () => [
          {
            _id: notifId,
            type: "MANDATORY_COURSE_REMOVAL_ACTION_REQUIRED",
            title: "Mandatory-Course Removal Requires Action",
            isRead: false,
          },
        ],
      };
    };

    Notification.findOneAndUpdate = async (filter, update) => {
      assert.equal(String(filter._id), notifId.toHexString());
      assert.ok(filter.recipient.equals(coordUserId));
      return {
        _id: notifId,
        isRead: true,
        readAt: update.$set.readAt,
      };
    };

    try {
      const list = await getMyNotifications(coordUserId);
      assert.equal(list.length, 1);
      assert.equal(list[0].type, "MANDATORY_COURSE_REMOVAL_ACTION_REQUIRED");

      const marked = await markNotificationAsRead(coordUserId, notifId.toHexString());
      assert.equal(marked.isRead, true);
    } finally {
      Notification.find = origFind;
      Notification.findOneAndUpdate = origFindOneAndUpdate;
    }
  });

  console.log(`\n========================================`);
  console.log(`REQ 120 TEST RESULTS: ${passed} passed, ${failed} failed`);
  console.log(`========================================\n`);

  if (failed > 0) {
    process.exit(1);
  }
};

runAllTests().catch((err) => {
  console.error("Test runner failed unexpectedly:", err);
  process.exit(1);
});
