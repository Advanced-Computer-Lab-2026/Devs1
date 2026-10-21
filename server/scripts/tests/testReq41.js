#!/usr/bin/env node
/* eslint-disable no-console */

const assert = require("node:assert/strict");
const {
  getMySlotChangeRequests,
  SlotChangeError,
} = require("../../src/services/slotChangeService");
const Student = require("../../src/models/Student");
const SlotChangeRequest = require("../../src/models/SlotChangeRequest");

const originalStudentFindOne = Student.findOne;
const originalSlotFind = SlotChangeRequest.find;

(async () => {
  console.log("=== REQUIREMENT 41: STUDENT SLOT-CHANGE HISTORY ===\n");

  try {
    Student.findOne = () => ({
      select: () => ({
        lean: async () => ({ _id: "student-123", studentId: "61-10001", studentType: "ADVISING" }),
      }),
    });

    SlotChangeRequest.find = (filter) => {
      assert.deepEqual(filter, { student: "student-123" });
      return {
        populate() {
          return this;
        },
        sort() {
          return this;
        },
        lean: async () => [
          {
            _id: "req-1",
            course: { _id: "course-1", code: "CSEN 701", name: "Software Engineering", creditHours: 3 },
            componentType: "LECTURE",
            currentSlot: { day: "MONDAY", startTime: "09:00", endTime: "10:00", room: "C5.101" },
            requestedReplacementSlot: { day: "WEDNESDAY", startTime: "09:00", endTime: "10:00", room: "C5.202" },
            preferenceNote: "I need a 2-day spread.",
            status: "APPROVED",
            responseNote: "Approved to move to Wednesday lecture.",
            submittedAt: new Date("2026-10-01T09:00:00Z"),
            decidedAt: new Date("2026-10-02T09:00:00Z"),
            withdrawnAt: null,
          },
          {
            _id: "req-2",
            course: { _id: "course-2", code: "MATH 401", name: "Linear Algebra", creditHours: 3 },
            componentType: "TUTORIAL",
            currentSlot: { day: "TUESDAY", startTime: "11:00", endTime: "12:00", room: "A3.201" },
            requestedReplacementSlot: { day: "THURSDAY", startTime: "11:00", endTime: "12:00", room: "A3.202" },
            preferenceNote: "Prefer later tutorial.",
            status: "PENDING",
            responseNote: "Waiting for advisor review.",
            submittedAt: new Date("2026-10-03T09:00:00Z"),
            decidedAt: null,
            withdrawnAt: null,
          },
        ],
      };
    };

    const result = await getMySlotChangeRequests({ id: "user-42", role: "STUDENT" });
    assert.equal(result.count, 2);
    assert.equal(result.requests[0].status, "APPROVED");
    assert.equal(result.requests[0].approvedReplacementSlot.day, "WEDNESDAY");
    assert.equal(result.requests[0].responseNote, "Approved to move to Wednesday lecture.");
    assert.equal(result.requests[1].status, "PENDING");
    assert.equal(result.requests[1].approvedReplacementSlot, null);
    console.log("✓ student sees only their own requests and approval details");

    // Normal student access must be rejected with 403
    Student.findOne = () => ({
      select: () => ({
        lean: async () => ({ _id: "student-456", studentId: "61-10002", studentType: "NORMAL" }),
      }),
    });
    await assert.rejects(
      () => getMySlotChangeRequests({ id: "user-43", role: "STUDENT" }),
      (err) => err instanceof SlotChangeError && err.status === 403
    );
    console.log("✓ normal student access is rejected");

    // Missing student profile must return 404
    Student.findOne = () => ({
      select: () => ({
        lean: async () => null,
      }),
    });
    await assert.rejects(
      () => getMySlotChangeRequests({ id: "user-44", role: "STUDENT" }),
      (err) => err instanceof SlotChangeError && err.status === 404
    );
    console.log("✓ missing student profile is rejected with 404");

    await assert.rejects(
      () => getMySlotChangeRequests({ id: "user-99", role: "ADVISOR" }),
      (err) => err instanceof SlotChangeError && err.status === 403
    );
    console.log("✓ non-student access is rejected");

    console.log("\nRequirement 41 validation passed.");
  } catch (error) {
    console.error("\nRequirement 41 validation failed.");
    console.error(error);
    process.exitCode = 1;
  } finally {
    Student.findOne = originalStudentFindOne;
    SlotChangeRequest.find = originalSlotFind;
  }
})();
