#!/usr/bin/env node
/* eslint-disable no-console */

const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const {
  withdrawSlotChangeRequest,
  SlotChangeError,
} = require("../../src/services/slotChangeService");
const {
  validateSlotChangeRequestIdParams,
} = require("../../src/validators/slotChangeValidator");
const Student = require("../../src/models/Student");
const SlotChangeRequest = require("../../src/models/SlotChangeRequest");
const AdvisorAssignment = require("../../src/models/AdvisorAssignment");
const Course = require("../../src/models/Course");

const originalStudentFindOne = Student.findOne;
const originalSlotFindById = SlotChangeRequest.findById;
const originalStudentFindById = Student.findById;
const originalAssignmentFindOne = AdvisorAssignment.findOne;
const originalCourseFindById = Course.findById;

(async () => {
  console.log("=== REQUIREMENT 42: WITHDRAW PENDING SLOT-CHANGE REQUEST ===\n");

  try {
    const advisingStudentId = "60c72b2f9b1d8b2bad000001";
    const otherStudentId = "60c72b2f9b1d8b2bad000002";
    const validPendingRequestId = "60c72b2f9b1d8b2bad000010";
    const validApprovedRequestId = "60c72b2f9b1d8b2bad000011";
    const validRejectedRequestId = "60c72b2f9b1d8b2bad000012";
    const validWithdrawnRequestId = "60c72b2f9b1d8b2bad000013";

    // Setup mock documents
    const mockRequests = {
      [validPendingRequestId]: {
        _id: validPendingRequestId,
        student: advisingStudentId,
        status: "PENDING",
        withdrawnAt: null,
        async save() {
          return this;
        },
      },
      [validApprovedRequestId]: {
        _id: validApprovedRequestId,
        student: advisingStudentId,
        status: "APPROVED",
        withdrawnAt: null,
        async save() {
          return this;
        },
      },
      [validRejectedRequestId]: {
        _id: validRejectedRequestId,
        student: advisingStudentId,
        status: "REJECTED",
        withdrawnAt: null,
        async save() {
          return this;
        },
      },
      [validWithdrawnRequestId]: {
        _id: validWithdrawnRequestId,
        student: advisingStudentId,
        status: "WITHDRAWN",
        withdrawnAt: new Date("2026-10-15"),
        async save() {
          return this;
        },
      },
    };

    Student.findOne = ({ user }) => ({
      select: () => ({
        lean: async () => {
          if (user === "user-advising") {
            return { _id: advisingStudentId, studentId: "61-10001", studentType: "ADVISING" };
          }
          if (user === "user-normal") {
            return { _id: "normal-student-id", studentId: "61-20002", studentType: "NORMAL" };
          }
          return null;
        },
      }),
    });

    SlotChangeRequest.findById = async (id) => {
      const match = mockRequests[String(id)];
      return match || null;
    };
    // This unit fixture has no assigned Advisor. Complete the notification
    // lookup chain so a passing withdrawal does not hide a mock error.
    AdvisorAssignment.findOne = () => ({ populate: async () => null });
    Student.findById = () => ({ select: () => ({ populate: () => ({ lean: async () => null }) }) });
    Course.findById = () => ({ select: () => ({ lean: async () => null }) });

    // 1. Positive Test: Advising student withdraws PENDING request
    const positiveResult = await withdrawSlotChangeRequest(
      { id: "user-advising", role: "STUDENT" },
      validPendingRequestId
    );
    assert.equal(positiveResult.request.status, "WITHDRAWN");
    assert.ok(positiveResult.request.withdrawnAt instanceof Date);
    assert.equal(mockRequests[validPendingRequestId].status, "WITHDRAWN");
    console.log("✓ Advising student successfully withdraws a PENDING request");

    // 2. Negative Test: Cannot withdraw already WITHDRAWN request
    await assert.rejects(
      () =>
        withdrawSlotChangeRequest(
          { id: "user-advising", role: "STUDENT" },
          validWithdrawnRequestId
        ),
      (err) => {
        assert.ok(err instanceof SlotChangeError);
        assert.equal(err.status, 400);
        assert.match(err.message, /already been withdrawn/i);
        return true;
      }
    );
    console.log("✓ Cannot withdraw an already WITHDRAWN request (rejected with 400)");

    // 3. Negative Test: Cannot withdraw an APPROVED request
    await assert.rejects(
      () =>
        withdrawSlotChangeRequest(
          { id: "user-advising", role: "STUDENT" },
          validApprovedRequestId
        ),
      (err) => {
        assert.ok(err instanceof SlotChangeError);
        assert.equal(err.status, 400);
        assert.match(err.message, /already been approved/i);
        return true;
      }
    );
    console.log("✓ Cannot withdraw an APPROVED request (rejected with 400)");

    // 4. Negative Test: Cannot withdraw a REJECTED request
    await assert.rejects(
      () =>
        withdrawSlotChangeRequest(
          { id: "user-advising", role: "STUDENT" },
          validRejectedRequestId
        ),
      (err) => {
        assert.ok(err instanceof SlotChangeError);
        assert.equal(err.status, 400);
        assert.match(err.message, /already been rejected/i);
        return true;
      }
    );
    console.log("✓ Cannot withdraw a REJECTED request (rejected with 400)");

    // 5. Negative Test: Authorization - student cannot withdraw another student's request
    const otherStudentRequestId = "60c72b2f9b1d8b2bad000099";
    mockRequests[otherStudentRequestId] = {
      _id: otherStudentRequestId,
      student: otherStudentId, // belongs to someone else
      status: "PENDING",
      withdrawnAt: null,
      async save() {
        return this;
      },
    };
    await assert.rejects(
      () =>
        withdrawSlotChangeRequest(
          { id: "user-advising", role: "STUDENT" },
          otherStudentRequestId
        ),
      (err) => {
        assert.ok(err instanceof SlotChangeError);
        assert.equal(err.status, 403);
        assert.match(err.message, /not authorized/i);
        return true;
      }
    );
    console.log("✓ Student cannot withdraw another student's request (rejected with 403)");

    // 6. Negative Test: Normal student cannot withdraw slot-change request
    await assert.rejects(
      () =>
        withdrawSlotChangeRequest(
          { id: "user-normal", role: "STUDENT" },
          validPendingRequestId
        ),
      (err) => {
        assert.ok(err instanceof SlotChangeError);
        assert.equal(err.status, 403);
        assert.match(err.message, /only advising students/i);
        return true;
      }
    );
    console.log("✓ Normal student cannot withdraw slot-change requests (rejected with 403)");

    // 7. Negative Test: Non-student role (e.g. ADVISOR) cannot withdraw request
    await assert.rejects(
      () =>
        withdrawSlotChangeRequest(
          { id: "user-advisor", role: "ADVISOR" },
          validPendingRequestId
        ),
      (err) => {
        assert.ok(err instanceof SlotChangeError);
        assert.equal(err.status, 403);
        return true;
      }
    );
    console.log("✓ Non-student role cannot withdraw request (rejected with 403)");

    // 8. Negative Test: Non-existent request returns 404
    const nonExistentId = "60c72b2f9b1d8b2bad000404";
    await assert.rejects(
      () =>
        withdrawSlotChangeRequest(
          { id: "user-advising", role: "STUDENT" },
          nonExistentId
        ),
      (err) => {
        assert.ok(err instanceof SlotChangeError);
        assert.equal(err.status, 404);
        assert.match(err.message, /not found/i);
        return true;
      }
    );
    console.log("✓ Non-existent request ID returns 404");

    // 9. Negative Test: Malformed/invalid identifier returns 400
    await assert.rejects(
      () =>
        withdrawSlotChangeRequest(
          { id: "user-advising", role: "STUDENT" },
          "invalid-id"
        ),
      (err) => {
        assert.ok(err instanceof SlotChangeError);
        assert.equal(err.status, 400);
        return true;
      }
    );
    console.log("✓ Malformed ObjectId returns 400");

    // 10. Joi Validator Middleware Test
    let passedNext = false;
    const mockReqValid = { params: { requestId: validPendingRequestId } };
    const mockRes = {
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(data) {
        this.data = data;
        return this;
      },
    };
    validateSlotChangeRequestIdParams(mockReqValid, mockRes, () => {
      passedNext = true;
    });
    assert.equal(passedNext, true);
    assert.equal(mockReqValid.validated.params.requestId, validPendingRequestId);
    console.log("✓ Joi validator accepts valid 24-character hexadecimal ObjectId param");

    let failedNext = false;
    const mockReqInvalid = { params: { requestId: "too-short" } };
    const mockResInvalid = {
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(data) {
        this.data = data;
        return this;
      },
    };
    validateSlotChangeRequestIdParams(mockReqInvalid, mockResInvalid, () => {
      failedNext = true;
    });
    assert.equal(failedNext, false);
    assert.equal(mockResInvalid.statusCode, 400);
    assert.match(mockResInvalid.data.errors[0].message, /valid 24 character identifier/i);
    console.log("✓ Joi validator rejects invalid requestId param with 400");

    console.log("\nAll Requirement 42 tests passed successfully!");
  } catch (error) {
    console.error("\nRequirement 42 validation failed.");
    console.error(error);
    process.exitCode = 1;
  } finally {
    Student.findOne = originalStudentFindOne;
    SlotChangeRequest.findById = originalSlotFindById;
    Student.findById = originalStudentFindById;
    AdvisorAssignment.findOne = originalAssignmentFindOne;
    Course.findById = originalCourseFindById;
  }
})();
