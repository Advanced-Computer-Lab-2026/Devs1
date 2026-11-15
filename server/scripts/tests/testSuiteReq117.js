#!/usr/bin/env node
/* eslint-disable no-console */

const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const Notification = require("../../src/models/Notification");
const User = require("../../src/models/User");
const Student = require("../../src/models/Student");
const Advisor = require("../../src/models/Advisor");
const AdvisorAssignment = require("../../src/models/AdvisorAssignment");
const WholeScheduleSwapRequest = require("../../src/models/WholeScheduleSwapRequest");
const SlotChangeRequest = require("../../src/models/SlotChangeRequest");
const ExtraHoursRequest = require("../../src/models/ExtraHoursRequest");
const FinancialRecord = require("../../src/models/FinancialRecord");
const Schedule = require("../../src/models/Schedule");
const Course = require("../../src/models/Course");

const {
  getMyNotifications,
  markNotificationAsRead,
  resolveStudentRecipient,
  notifyStudentOnOpenSwap,
  notifyStudentOnCompletedSwap,
  notifyStudentOnAdvisingReview,
  notifyStudentOnSlotChangeDecision,
  notifyStudentOnScheduleProcessed,
  notifyStudentOnScheduleReopened,
  notifyStudentOnExtraHoursDecision,
  notifyStudentOnPayment,
  notifyStudentOnDeferredCharge,
  notifyStudentOnRefund,
  notifyStudentOnGraduationPlanDecision,
  notifyStudentOnExitExamDecision,
} = require("../../src/services/notificationService");

const {
  decideSlotChangeRequest,
} = require("../../src/services/slotChangeService");

const runAllTests = async () => {
  console.log("=== REQUIREMENT 117: TEST SUITE START ===\n");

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
  // 1. Student Recipient Resolution & Relevance Filtering
  // ---------------------------------------------------------------------------
  console.log("--- 1. Student Recipient Resolution & Filtering ---");

  await asyncTest("resolves active student user from Student document", async () => {
    const origStudentFindOne = Student.findOne;
    const origUserFindById = User.findById;

    const studentUserId = new mongoose.Types.ObjectId();
    const studentDocId = new mongoose.Types.ObjectId();

    Student.findOne = () => ({
      select: () => ({
        lean: async () => ({
          _id: studentDocId,
          user: studentUserId,
          studentType: "NORMAL",
        }),
      }),
    });

    User.findById = () => ({
      select: () => ({
        lean: async () => ({
          _id: studentUserId,
          role: "STUDENT",
          accountStatus: "ACTIVE",
        }),
      }),
    });

    try {
      const recipient = await resolveStudentRecipient({ studentObjectId: studentDocId });
      assert.ok(recipient.equals(studentUserId));
    } finally {
      Student.findOne = origStudentFindOne;
      User.findById = origUserFindById;
    }
  });

  await asyncTest("rejects if student does not match required student type", async () => {
    const origStudentFindOne = Student.findOne;
    const origUserFindById = User.findById;

    const studentUserId = new mongoose.Types.ObjectId();
    const studentDocId = new mongoose.Types.ObjectId();

    // Student is NORMAL, but required type is ADVISING
    Student.findOne = () => ({
      select: () => ({
        lean: async () => ({
          _id: studentDocId,
          user: studentUserId,
          studentType: "NORMAL",
        }),
      }),
    });

    User.findById = () => ({
      select: () => ({
        lean: async () => ({
          _id: studentUserId,
          role: "STUDENT",
          accountStatus: "ACTIVE",
        }),
      }),
    });

    try {
      const recipient = await resolveStudentRecipient({
        studentObjectId: studentDocId,
        requiredStudentType: "ADVISING",
      });
      assert.equal(recipient, null, "NORMAL student must not receive ADVISING-specific notifications");
    } finally {
      Student.findOne = origStudentFindOne;
      User.findById = origUserFindById;
    }
  });

  await asyncTest("rejects inactive student accounts", async () => {
    const origUserFindById = User.findById;

    const studentUserId = new mongoose.Types.ObjectId();

    User.findById = () => ({
      select: () => ({
        lean: async () => ({
          _id: studentUserId,
          role: "STUDENT",
          accountStatus: "SUSPENDED",
        }),
      }),
    });

    try {
      const recipient = await resolveStudentRecipient({ studentUserId });
      assert.equal(recipient, null, "Inactive or suspended accounts must not receive notifications");
    } finally {
      User.findById = origUserFindById;
    }
  });

  // ---------------------------------------------------------------------------
  // 2. Specific Event Dispatchers
  // ---------------------------------------------------------------------------
  console.log("\n--- 2. Twelve Specific Event Dispatchers ---");

  await asyncTest("1) notifyStudentOnOpenSwap creates SWAP_REQUEST_OPEN notification", async () => {
    const origUserFindById = User.findById;
    const origNotifCreate = Notification.create;

    const studentUserId = new mongoose.Types.ObjectId();
    const requestId = new mongoose.Types.ObjectId();

    User.findById = () => ({
      select: () => ({
        lean: async () => ({ _id: studentUserId, role: "STUDENT", accountStatus: "ACTIVE" }),
      }),
    });

    let createdDoc = null;
    Notification.create = async (doc) => {
      createdDoc = doc;
      return { _id: new mongoose.Types.ObjectId(), ...doc };
    };

    try {
      const res = await notifyStudentOnOpenSwap({
        studentUserId,
        requestId,
        groupNumber: 12,
        desiredGroups: [14, 15],
      });

      assert.ok(res);
      assert.ok(createdDoc.recipient.equals(studentUserId));
      assert.equal(createdDoc.type, "SWAP_REQUEST_OPEN");
      assert.equal(createdDoc.title, "Schedule Swap Request Opened");
      assert.match(createdDoc.message, /Lecture 12/);
      assert.match(createdDoc.message, /14, 15/);
      assert.ok(createdDoc.relatedEntity.entityId.equals(requestId));
    } finally {
      User.findById = origUserFindById;
      Notification.create = origNotifCreate;
    }
  });

  await asyncTest("2) notifyStudentOnCompletedSwap creates SWAP_REQUEST_COMPLETED notification", async () => {
    const origUserFindById = User.findById;
    const origNotifCreate = Notification.create;

    const studentUserId = new mongoose.Types.ObjectId();
    const requestId = new mongoose.Types.ObjectId();

    User.findById = () => ({
      select: () => ({
        lean: async () => ({ _id: studentUserId, role: "STUDENT", accountStatus: "ACTIVE" }),
      }),
    });

    let createdDoc = null;
    Notification.create = async (doc) => {
      createdDoc = doc;
      return { _id: new mongoose.Types.ObjectId(), ...doc };
    };

    try {
      const res = await notifyStudentOnCompletedSwap({
        studentUserId,
        oldGroupNumber: 12,
        newGroupNumber: 15,
        requestId,
      });

      assert.ok(res);
      assert.ok(createdDoc.recipient.equals(studentUserId));
      assert.equal(createdDoc.type, "SWAP_REQUEST_COMPLETED");
      assert.equal(createdDoc.title, "Schedule Swap Completed");
      assert.match(createdDoc.message, /from Lecture 12 to Lecture 15/);
    } finally {
      User.findById = origUserFindById;
      Notification.create = origNotifCreate;
    }
  });

  await asyncTest("3) notifyStudentOnAdvisingReview creates ADVISING_SCHEDULE_REVIEW notification", async () => {
    const origUserFindById = User.findById;
    const origNotifCreate = Notification.create;

    const studentUserId = new mongoose.Types.ObjectId();
    const scheduleId = new mongoose.Types.ObjectId();

    User.findById = () => ({
      select: () => ({
        lean: async () => ({ _id: studentUserId, role: "STUDENT", accountStatus: "ACTIVE" }),
      }),
    });

    let createdDoc = null;
    Notification.create = async (doc) => {
      createdDoc = doc;
      return { _id: new mongoose.Types.ObjectId(), ...doc };
    };

    try {
      const res = await notifyStudentOnAdvisingReview({
        studentUserId,
        termSeason: "Winter 2024",
        scheduleId,
      });

      assert.ok(res);
      assert.equal(createdDoc.type, "ADVISING_SCHEDULE_REVIEW");
      assert.equal(createdDoc.title, "Advising Schedule Ready for Review");
      assert.match(createdDoc.message, /Winter 2024/);
    } finally {
      User.findById = origUserFindById;
      Notification.create = origNotifCreate;
    }
  });

  await asyncTest("4) notifyStudentOnSlotChangeDecision creates SLOT_CHANGE_APPROVED or REJECTED", async () => {
    const origUserFindById = User.findById;
    const origNotifCreate = Notification.create;

    const studentUserId = new mongoose.Types.ObjectId();
    const requestId = new mongoose.Types.ObjectId();

    User.findById = () => ({
      select: () => ({
        lean: async () => ({ _id: studentUserId, role: "STUDENT", accountStatus: "ACTIVE" }),
      }),
    });

    let createdDoc = null;
    Notification.create = async (doc) => {
      createdDoc = doc;
      return { _id: new mongoose.Types.ObjectId(), ...doc };
    };

    try {
      // Test Approved
      await notifyStudentOnSlotChangeDecision({
        studentUserId,
        requestId,
        courseCode: "CSEN 501",
        status: "APPROVED",
        responseNote: "Moved to slot T1",
      });
      assert.equal(createdDoc.type, "SLOT_CHANGE_APPROVED");
      assert.equal(createdDoc.title, "Slot-Change Request Approved");
      assert.match(createdDoc.message, /CSEN 501/);
      assert.match(createdDoc.message, /Moved to slot T1/);

      // Test Rejected
      await notifyStudentOnSlotChangeDecision({
        studentUserId,
        requestId,
        courseCode: "CSEN 501",
        status: "REJECTED",
        responseNote: "Slot is full",
      });
      assert.equal(createdDoc.type, "SLOT_CHANGE_REJECTED");
      assert.equal(createdDoc.title, "Slot-Change Request Rejected");
      assert.match(createdDoc.message, /Slot is full/);
    } finally {
      User.findById = origUserFindById;
      Notification.create = origNotifCreate;
    }
  });

  await asyncTest("5) notifyStudentOnScheduleProcessed creates SCHEDULE_PROCESSED notification", async () => {
    const origUserFindById = User.findById;
    const origNotifCreate = Notification.create;

    const studentUserId = new mongoose.Types.ObjectId();
    const scheduleId = new mongoose.Types.ObjectId();

    User.findById = () => ({
      select: () => ({
        lean: async () => ({ _id: studentUserId, role: "STUDENT", accountStatus: "ACTIVE" }),
      }),
    });

    let createdDoc = null;
    Notification.create = async (doc) => {
      createdDoc = doc;
      return { _id: new mongoose.Types.ObjectId(), ...doc };
    };

    try {
      const res = await notifyStudentOnScheduleProcessed({
        studentUserId,
        scheduleId,
        termSeason: "Spring 2025",
      });
      assert.ok(res);
      assert.equal(createdDoc.type, "SCHEDULE_PROCESSED");
      assert.equal(createdDoc.title, "Schedule Processed");
      assert.match(createdDoc.message, /Spring 2025/);
    } finally {
      User.findById = origUserFindById;
      Notification.create = origNotifCreate;
    }
  });

  await asyncTest("6) notifyStudentOnScheduleReopened creates SCHEDULE_REOPENED notification", async () => {
    const origUserFindById = User.findById;
    const origNotifCreate = Notification.create;

    const studentUserId = new mongoose.Types.ObjectId();
    const scheduleId = new mongoose.Types.ObjectId();

    User.findById = () => ({
      select: () => ({
        lean: async () => ({ _id: studentUserId, role: "STUDENT", accountStatus: "ACTIVE" }),
      }),
    });

    let createdDoc = null;
    Notification.create = async (doc) => {
      createdDoc = doc;
      return { _id: new mongoose.Types.ObjectId(), ...doc };
    };

    try {
      const res = await notifyStudentOnScheduleReopened({
        studentUserId,
        scheduleId,
        reason: "Curriculum adjustment needed",
        termSeason: "Fall 2024",
      });
      assert.ok(res);
      assert.equal(createdDoc.type, "SCHEDULE_REOPENED");
      assert.equal(createdDoc.title, "Schedule Reopened");
      assert.match(createdDoc.message, /Curriculum adjustment needed/);
    } finally {
      User.findById = origUserFindById;
      Notification.create = origNotifCreate;
    }
  });

  await asyncTest("7) notifyStudentOnExtraHoursDecision creates EXTRA_HOURS_APPROVED / REJECTED", async () => {
    const origUserFindById = User.findById;
    const origNotifCreate = Notification.create;

    const studentUserId = new mongoose.Types.ObjectId();
    const requestId = new mongoose.Types.ObjectId();

    User.findById = () => ({
      select: () => ({
        lean: async () => ({ _id: studentUserId, role: "STUDENT", accountStatus: "ACTIVE" }),
      }),
    });

    let createdDoc = null;
    Notification.create = async (doc) => {
      createdDoc = doc;
      return { _id: new mongoose.Types.ObjectId(), ...doc };
    };

    try {
      await notifyStudentOnExtraHoursDecision({
        studentUserId,
        requestId,
        status: "APPROVED",
        requestedHours: 3,
        decisionNote: "Granted for graduation term",
      });
      assert.equal(createdDoc.type, "EXTRA_HOURS_APPROVED");
      assert.equal(createdDoc.title, "Extra-Hours Request Approved");
      assert.match(createdDoc.message, /3 credit hour\(s\)/);
      assert.match(createdDoc.message, /Granted for graduation term/);
    } finally {
      User.findById = origUserFindById;
      Notification.create = origNotifCreate;
    }
  });

  await asyncTest("8) notifyStudentOnPayment creates PAYMENT_RECORDED notification", async () => {
    const origUserFindById = User.findById;
    const origNotifCreate = Notification.create;

    const studentUserId = new mongoose.Types.ObjectId();
    const recordId = new mongoose.Types.ObjectId();

    User.findById = () => ({
      select: () => ({
        lean: async () => ({ _id: studentUserId, role: "STUDENT", accountStatus: "ACTIVE" }),
      }),
    });

    let createdDoc = null;
    Notification.create = async (doc) => {
      createdDoc = doc;
      return { _id: new mongoose.Types.ObjectId(), ...doc };
    };

    try {
      await notifyStudentOnPayment({
        studentUserId,
        amount: 250,
        transactionReference: "TXN-12345",
        recordId,
      });
      assert.equal(createdDoc.type, "PAYMENT_RECORDED");
      assert.equal(createdDoc.title, "Payment Recorded");
      assert.match(createdDoc.message, /250 EUR/);
      assert.match(createdDoc.message, /TXN-12345/);
    } finally {
      User.findById = origUserFindById;
      Notification.create = origNotifCreate;
    }
  });

  await asyncTest("9) notifyStudentOnDeferredCharge creates DEFERRED_CHARGE_RECORDED notification", async () => {
    const origUserFindById = User.findById;
    const origNotifCreate = Notification.create;

    const studentUserId = new mongoose.Types.ObjectId();
    const recordId = new mongoose.Types.ObjectId();

    User.findById = () => ({
      select: () => ({
        lean: async () => ({ _id: studentUserId, role: "STUDENT", accountStatus: "ACTIVE" }),
      }),
    });

    let createdDoc = null;
    Notification.create = async (doc) => {
      createdDoc = doc;
      return { _id: new mongoose.Types.ObjectId(), ...doc };
    };

    try {
      await notifyStudentOnDeferredCharge({
        studentUserId,
        amount: 300,
        deferredChargeReference: "DEF-9988",
        recordId,
      });
      assert.equal(createdDoc.type, "DEFERRED_CHARGE_RECORDED");
      assert.equal(createdDoc.title, "Deferred Charge Recorded");
      assert.match(createdDoc.message, /EGP 300/);
      assert.match(createdDoc.message, /DEF-9988/);
    } finally {
      User.findById = origUserFindById;
      Notification.create = origNotifCreate;
    }
  });

  await asyncTest("10) notifyStudentOnRefund creates REFUND_RECORDED notification", async () => {
    const origUserFindById = User.findById;
    const origNotifCreate = Notification.create;

    const studentUserId = new mongoose.Types.ObjectId();
    const recordId = new mongoose.Types.ObjectId();

    User.findById = () => ({
      select: () => ({
        lean: async () => ({ _id: studentUserId, role: "STUDENT", accountStatus: "ACTIVE" }),
      }),
    });

    let createdDoc = null;
    Notification.create = async (doc) => {
      createdDoc = doc;
      return { _id: new mongoose.Types.ObjectId(), ...doc };
    };

    try {
      await notifyStudentOnRefund({
        studentUserId,
        amount: 150,
        recordId,
      });
      assert.equal(createdDoc.type, "REFUND_RECORDED");
      assert.equal(createdDoc.title, "Refund Processed");
      assert.match(createdDoc.message, /150 EUR/);
    } finally {
      User.findById = origUserFindById;
      Notification.create = origNotifCreate;
    }
  });

  await asyncTest("11) notifyStudentOnGraduationPlanDecision creates GRADUATION_PLAN_ACCEPTED / REJECTED", async () => {
    const origUserFindById = User.findById;
    const origNotifCreate = Notification.create;

    const studentUserId = new mongoose.Types.ObjectId();
    const planId = new mongoose.Types.ObjectId();

    User.findById = () => ({
      select: () => ({
        lean: async () => ({ _id: studentUserId, role: "STUDENT", accountStatus: "ACTIVE" }),
      }),
    });

    let createdDoc = null;
    Notification.create = async (doc) => {
      createdDoc = doc;
      return { _id: new mongoose.Types.ObjectId(), ...doc };
    };

    try {
      await notifyStudentOnGraduationPlanDecision({
        studentUserId,
        planId,
        status: "ACCEPTED",
        responseNote: "All requirements confirmed",
      });
      assert.equal(createdDoc.type, "GRADUATION_PLAN_ACCEPTED");
      assert.equal(createdDoc.title, "Graduation Plan Accepted");
      assert.match(createdDoc.message, /All requirements confirmed/);
    } finally {
      User.findById = origUserFindById;
      Notification.create = origNotifCreate;
    }
  });

  await asyncTest("12) notifyStudentOnExitExamDecision creates EXIT_EXAM_APPROVED / REJECTED", async () => {
    const origUserFindById = User.findById;
    const origNotifCreate = Notification.create;

    const studentUserId = new mongoose.Types.ObjectId();
    const requestId = new mongoose.Types.ObjectId();

    User.findById = () => ({
      select: () => ({
        lean: async () => ({ _id: studentUserId, role: "STUDENT", accountStatus: "ACTIVE" }),
      }),
    });

    let createdDoc = null;
    Notification.create = async (doc) => {
      createdDoc = doc;
      return { _id: new mongoose.Types.ObjectId(), ...doc };
    };

    try {
      await notifyStudentOnExitExamDecision({
        studentUserId,
        requestId,
        courseCode: "MATH 201",
        status: "APPROVED",
        responseNote: "Final approval granted",
      });
      assert.equal(createdDoc.type, "EXIT_EXAM_APPROVED");
      assert.equal(createdDoc.title, "Exit-Exam Request Approved");
      assert.match(createdDoc.message, /MATH 201/);
      assert.match(createdDoc.message, /Final approval granted/);
    } finally {
      User.findById = origUserFindById;
      Notification.create = origNotifCreate;
    }
  });

  // ---------------------------------------------------------------------------
  // 3. Service Integration: decideSlotChangeRequest
  // ---------------------------------------------------------------------------
  console.log("\n--- 3. Service Integration ---");

  await asyncTest("decideSlotChangeRequest in slotChangeService updates status and notifies student", async () => {
    const origSlotFindById = SlotChangeRequest.findById;
    const origSlotFindOneAndUpdate = SlotChangeRequest.findOneAndUpdate;
    const origNotifCreate = Notification.create;
    const origStudentFindOne = Student.findOne;
    const origUserFindById = User.findById;
    const origAdvisorAssignmentFindOne = AdvisorAssignment.findOne;
    const origAdvisorFindById = Advisor.findById;

    const coordUserId = new mongoose.Types.ObjectId();
    const studentDocId = new mongoose.Types.ObjectId();
    const studentUserId = new mongoose.Types.ObjectId();
    const advisorId = new mongoose.Types.ObjectId();
    const advisorUserId = new mongoose.Types.ObjectId();
    const requestId = new mongoose.Types.ObjectId();

    const mockRequest = {
      _id: requestId,
      student: studentDocId,
      status: "PENDING",
      course: { code: "CSEN 102", name: "Intro to CS" },
      save: async function () { return this; },
    };

    SlotChangeRequest.findById = () => ({
      lean: async () => mockRequest,
    });

    SlotChangeRequest.findOneAndUpdate = () => ({
      lean: async () => ({
        ...mockRequest,
        status: "REJECTED",
        responseNote: "Class is full",
      }),
    });

    Student.findOne = () => ({
      select: () => ({
        lean: async () => ({
          _id: studentDocId,
          user: studentUserId,
          studentType: "ADVISING",
        }),
      }),
    });

    User.findById = () => ({
      select: () => ({
        lean: async () => ({
          _id: studentUserId,
          role: "STUDENT",
          accountStatus: "ACTIVE",
        }),
      }),
    });

    AdvisorAssignment.findOne = () => ({
      select: () => ({ lean: async () => ({ advisor: advisorId }) }),
    });
    Advisor.findById = () => ({
      select: () => ({ lean: async () => ({ user: advisorUserId }) }),
    });

    const notificationDocs = [];
    Notification.create = async (doc) => {
      notificationDocs.push(doc);
      return { _id: new mongoose.Types.ObjectId(), ...doc };
    };

    try {
      const res = await decideSlotChangeRequest(
        { id: coordUserId.toHexString(), role: "COORDINATOR" },
        requestId.toHexString(),
        {
          status: "REJECTED",
          responseNote: "Class is full",
        }
      );

      assert.ok(res);
      const studentNotice = notificationDocs.find((doc) => String(doc.recipient) === String(studentUserId));
      const advisorNotice = notificationDocs.find((doc) => String(doc.recipient) === String(advisorUserId));
      assert.ok(studentNotice, "Student notification must be created");
      assert.equal(studentNotice.type, "SLOT_CHANGE_REJECTED");
      assert.match(studentNotice.message, /CSEN 102/);
      assert.ok(advisorNotice, "Assigned advisor notification must be created");
      assert.equal(advisorNotice.type, "SLOT_CHANGE_DECIDED_ADVISOR");
    } finally {
      SlotChangeRequest.findById = origSlotFindById;
      SlotChangeRequest.findOneAndUpdate = origSlotFindOneAndUpdate;
      Notification.create = origNotifCreate;
      Student.findOne = origStudentFindOne;
      User.findById = origUserFindById;
      AdvisorAssignment.findOne = origAdvisorAssignmentFindOne;
      Advisor.findById = origAdvisorFindById;
    }
  });

  // ---------------------------------------------------------------------------
  // 4. Student Viewing & Interacting with Notifications
  // ---------------------------------------------------------------------------
  console.log("\n--- 4. Student Notifications Consumption ---");

  await asyncTest("student retrieves notifications and marks them as read", async () => {
    const studentUserId = new mongoose.Types.ObjectId();
    const notifId = new mongoose.Types.ObjectId();

    const origNotifFind = Notification.find;
    const origNotifFindOneAndUpdate = Notification.findOneAndUpdate;

    Notification.find = (filter) => {
      assert.ok(filter.recipient.equals(studentUserId));
      assert.equal(filter.channels, "IN_APP");
      return {
        sort: async () => [
          {
            _id: notifId,
            recipient: studentUserId,
            title: "Schedule Processed",
            message: "Your schedule has been processed.",
            type: "SCHEDULE_PROCESSED",
            isRead: false,
          },
        ],
      };
    };

    Notification.findOneAndUpdate = async (filter, update) => {
      assert.equal(String(filter._id), notifId.toHexString());
      assert.ok(filter.recipient.equals(studentUserId));
      return {
        _id: notifId,
        recipient: studentUserId,
        isRead: update.$set.isRead,
        readAt: update.$set.readAt,
      };
    };

    try {
      const notifications = await getMyNotifications(studentUserId);
      assert.equal(notifications.length, 1);
      assert.equal(notifications[0].title, "Schedule Processed");
      assert.equal(notifications[0].isRead, false);

      const updated = await markNotificationAsRead(studentUserId, notifId.toHexString());
      assert.equal(updated.isRead, true);
      assert.ok(updated.readAt instanceof Date);
    } finally {
      Notification.find = origNotifFind;
      Notification.findOneAndUpdate = origNotifFindOneAndUpdate;
    }
  });

  console.log("\n========================================");
  console.log(`REQ 117 TEST RESULTS: ${passed} passed, ${failed} failed`);
  console.log("========================================\n");

  if (failed > 0) {
    process.exit(1);
  }
};

runAllTests().catch((err) => {
  console.error("Unhandled test suite error:", err);
  process.exit(1);
});
