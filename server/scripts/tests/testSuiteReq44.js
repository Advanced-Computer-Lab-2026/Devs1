#!/usr/bin/env node
/* eslint-disable no-console */

const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const {
  validateListSlotChangesQuery,
} = require("../../src/validators/slotChangeValidator");
const {
  listSlotChangeRequests,
  SlotChangeError,
} = require("../../src/services/slotChangeService");
const SlotChangeRequest = require("../../src/models/SlotChangeRequest");
const Student = require("../../src/models/Student");
const User = require("../../src/models/User");
const Course = require("../../src/models/Course");
const Advisor = require("../../src/models/Advisor");
const AdvisorAssignment = require("../../src/models/AdvisorAssignment");

// Helper to simulate Express middleware run
const runValidator = (middleware, query = {}) => {
  let status = null;
  let json = null;
  let nextCalled = false;

  const req = { query };
  const res = {
    status(code) {
      status = code;
      return {
        json(data) {
          json = data;
        },
      };
    },
  };
  const next = () => {
    nextCalled = true;
  };

  middleware(req, res, next);
  return { status, json, nextCalled, validated: req.validated };
};

const runAllTests = async () => {
  console.log("=== REQUIREMENT 44: TEST SUITE START ===\n");

  let passed = 0;
  let failed = 0;

  const test = (name, fn) => {
    try {
      fn();
      console.log(`  ✓ ${name}`);
      passed += 1;
    } catch (err) {
      console.error(`  ✗ ${name}`);
      console.error(err);
      failed += 1;
    }
  };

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
  // 1. Joi Query Validation Tests
  // ---------------------------------------------------------------------------
  console.log("--- 1. Joi Query Validation ---");

  test("accepts empty query parameters", () => {
    const res = runValidator(validateListSlotChangesQuery, {});
    assert.equal(res.status, null);
    assert.equal(res.nextCalled, true);
  });

  test("accepts valid search query and status", () => {
    const res = runValidator(validateListSlotChangesQuery, {
      search: "CSEN 102",
      status: "PENDING",
    });
    assert.equal(res.status, null);
    assert.equal(res.nextCalled, true);
    assert.equal(res.validated.query.status, "PENDING");
    assert.equal(res.validated.query.search, "CSEN 102");
  });

  test("normalizes lowercase status to uppercase", () => {
    const res = runValidator(validateListSlotChangesQuery, {
      status: "approved",
    });
    assert.equal(res.status, null);
    assert.equal(res.nextCalled, true);
    assert.equal(res.validated.query.status, "APPROVED");
  });

  test("rejects invalid status", () => {
    const res = runValidator(validateListSlotChangesQuery, {
      status: "INVALID_STATUS",
    });
    assert.equal(res.status, 400);
    assert.equal(res.nextCalled, false);
    assert.ok(
      res.json.errors.some((e) => e.field === "status"),
      "Should report error on invalid status field"
    );
  });

  test("accepts valid 24-char ObjectId for advisor filter", () => {
    const validId = new mongoose.Types.ObjectId().toHexString();
    const res = runValidator(validateListSlotChangesQuery, {
      advisor: validId,
    });
    assert.equal(res.status, null);
    assert.equal(res.nextCalled, true);
    assert.equal(res.validated.query.advisor, validId);
  });

  test("rejects malformed advisor identifier", () => {
    const res = runValidator(validateListSlotChangesQuery, {
      advisor: "123-invalid-id",
    });
    assert.equal(res.status, 400);
    assert.equal(res.nextCalled, false);
    assert.ok(
      res.json.errors.some((e) => e.field === "advisor"),
      "Should report error on malformed advisor id"
    );
  });

  // ---------------------------------------------------------------------------
  // 2. Authorization & Role Scoping Invariants
  // ---------------------------------------------------------------------------
  console.log("\n--- 2. Role & Scoping Authorization ---");

  await asyncTest("rejects request if user is not authenticated", async () => {
    try {
      await listSlotChangeRequests({ user: null });
      assert.fail("Should have thrown SlotChangeError");
    } catch (err) {
      assert.ok(err instanceof SlotChangeError);
      assert.equal(err.status, 403);
      assert.match(err.message, /Unauthorized/i);
    }
  });

  await asyncTest("rejects request if user has STUDENT role", async () => {
    try {
      await listSlotChangeRequests({
        user: { _id: new mongoose.Types.ObjectId(), role: "STUDENT" },
      });
      assert.fail("Should have thrown SlotChangeError");
    } catch (err) {
      assert.ok(err instanceof SlotChangeError);
      assert.equal(err.status, 403);
      assert.match(err.message, /Unauthorized/i);
    }
  });

  await asyncTest("advisor with no Advisor record returns empty list immediately", async () => {
    const origAdvisorFindOne = Advisor.findOne;
    Advisor.findOne = () => ({
      select: () => ({ lean: async () => null }),
      lean: async () => null,
      then: (fn) => Promise.resolve(null).then(fn),
    });

    try {
      const res = await listSlotChangeRequests({
        user: { _id: new mongoose.Types.ObjectId(), role: "ADVISOR" },
      });
      assert.equal(res.count, 0);
      assert.deepEqual(res.requests, []);
    } finally {
      Advisor.findOne = origAdvisorFindOne;
    }
  });

  await asyncTest("advisor with no active student assignments returns empty list", async () => {
    const origAdvisorFindOne = Advisor.findOne;
    const origAssignmentFind = AdvisorAssignment.find;

    const advisorId = new mongoose.Types.ObjectId();
    Advisor.findOne = () => ({
      _id: advisorId,
      user: new mongoose.Types.ObjectId(),
    });
    AdvisorAssignment.find = () => ({
      select: () => ({
        lean: async () => [],
      }),
    });

    try {
      const res = await listSlotChangeRequests({
        user: { _id: new mongoose.Types.ObjectId(), role: "ADVISOR" },
      });
      assert.equal(res.count, 0);
      assert.deepEqual(res.requests, []);
    } finally {
      Advisor.findOne = origAdvisorFindOne;
      AdvisorAssignment.find = origAssignmentFind;
    }
  });

  // ---------------------------------------------------------------------------
  // 3. Search Resolution & Filtering Logic (Requirement 44 Core)
  // ---------------------------------------------------------------------------
  console.log("\n--- 3. Search Matching (Student ID, Name, Course Code) ---");

  await asyncTest("search by studentId queries Student model and filters requests", async () => {
    const origAssignmentFind = AdvisorAssignment.find;
    const origStudentFind = Student.find;
    const origUserFind = User.find;
    const origCourseFind = Course.find;
    const origSlotFind = SlotChangeRequest.find;

    const matchingStudentId = new mongoose.Types.ObjectId();
    const courseId = new mongoose.Types.ObjectId();

    AdvisorAssignment.find = () => ({
      select: () => ({
        populate: () => ({
          lean: async () => [
            {
              student: matchingStudentId,
              advisor: { user: { fullName: "Advisor One", email: "advisor1@guc.edu.eg" } },
            },
          ],
        }),
      }),
    });

    Student.find = (filter) => ({
      select: () => ({
        lean: async () => {
          if (filter.studentId) {
            return [{ _id: matchingStudentId }];
          }
          return [];
        },
      }),
    });
    User.find = () => ({
      select: () => ({ lean: async () => [] }),
    });
    Course.find = () => ({
      select: () => ({ lean: async () => [] }),
    });

    let queriedFilter = null;
    SlotChangeRequest.find = (filter) => {
      queriedFilter = filter;
      return {
        populate() {
          return this;
        },
        sort() {
          return {
            lean: async () => [
              {
                _id: new mongoose.Types.ObjectId(),
                student: {
                  _id: matchingStudentId,
                  studentId: "64-12345",
                  user: { fullName: "Alice Smith", email: "alice@example.com" },
                  major: "CS",
                  currentSemester: 7,
                },
                course: {
                  _id: courseId,
                  code: "CSEN 102",
                  name: "Advanced Programming",
                },
                componentType: "TUTORIAL",
                currentSlot: { groupNumber: "T-01", day: "MONDAY", startTime: "08:30", endTime: "10:00" },
                status: "PENDING",
                submittedAt: new Date(),
              },
            ],
          };
        },
      };
    };

    try {
      const res = await listSlotChangeRequests({
        user: { _id: new mongoose.Types.ObjectId(), role: "COORDINATOR" },
        search: "64-12345",
      });

      assert.equal(res.count, 1);
      assert.equal(res.requests[0].student.studentId, "64-12345");
      assert.equal(res.requests[0].student.fullName, "Alice Smith");
      assert.equal(res.requests[0].assignedAdvisor.fullName, "Advisor One");
      assert.ok(queriedFilter.$or, "Should have $or search condition");
      const hasStudentCondition = queriedFilter.$or.some(
        (cond) => cond.student && cond.student.$in.some((id) => id.equals(matchingStudentId))
      );
      assert.ok(hasStudentCondition, "Filter should include matching student ID");
    } finally {
      AdvisorAssignment.find = origAssignmentFind;
      Student.find = origStudentFind;
      User.find = origUserFind;
      Course.find = origCourseFind;
      SlotChangeRequest.find = origSlotFind;
    }
  });

  await asyncTest("search by student full name resolves User -> Student -> Request", async () => {
    const origAssignmentFind = AdvisorAssignment.find;
    const origStudentFind = Student.find;
    const origUserFind = User.find;
    const origCourseFind = Course.find;
    const origSlotFind = SlotChangeRequest.find;

    const matchingUserId = new mongoose.Types.ObjectId();
    const matchingStudentId = new mongoose.Types.ObjectId();

    AdvisorAssignment.find = () => ({
      select: () => ({
        populate: () => ({ lean: async () => [] }),
      }),
    });

    User.find = (filter) => ({
      select: () => ({
        lean: async () => {
          if (filter.fullName) {
            return [{ _id: matchingUserId }];
          }
          return [];
        },
      }),
    });

    Student.find = (filter) => ({
      select: () => ({
        lean: async () => {
          if (filter.user && filter.user.$in && filter.user.$in.includes(matchingUserId)) {
            return [{ _id: matchingStudentId }];
          }
          return [];
        },
      }),
    });

    Course.find = () => ({
      select: () => ({ lean: async () => [] }),
    });

    SlotChangeRequest.find = (filter) => ({
      populate() {
        return this;
      },
      sort() {
        return {
          lean: async () => [
            {
              _id: new mongoose.Types.ObjectId(),
              student: {
                _id: matchingStudentId,
                studentId: "64-8888",
                user: { fullName: "Bob Johnson", email: "bob@example.com" },
              },
              course: { code: "MATH 101" },
              status: "APPROVED",
            },
          ],
        };
      },
    });

    try {
      const res = await listSlotChangeRequests({
        user: { _id: new mongoose.Types.ObjectId(), role: "COORDINATOR" },
        search: "Bob",
      });

      assert.equal(res.count, 1);
      assert.equal(res.requests[0].student.fullName, "Bob Johnson");
      assert.equal(res.requests[0].assignedAdvisor, null);
    } finally {
      AdvisorAssignment.find = origAssignmentFind;
      Student.find = origStudentFind;
      User.find = origUserFind;
      Course.find = origCourseFind;
      SlotChangeRequest.find = origSlotFind;
    }
  });

  await asyncTest("search by course code resolves Course -> Request", async () => {
    const origStudentFind = Student.find;
    const origUserFind = User.find;
    const origCourseFind = Course.find;
    const origSlotFind = SlotChangeRequest.find;

    const matchingCourseId = new mongoose.Types.ObjectId();

    Student.find = () => ({
      select: () => ({ lean: async () => [] }),
    });
    User.find = () => ({
      select: () => ({ lean: async () => [] }),
    });
    Course.find = () => ({
      select: () => ({
        lean: async () => [{ _id: matchingCourseId }],
      }),
    });

    let queriedFilter = null;
    SlotChangeRequest.find = (filter) => {
      queriedFilter = filter;
      return {
        populate() {
          return this;
        },
        sort() {
          return {
            lean: async () => [
              {
                _id: new mongoose.Types.ObjectId(),
                student: {
                  studentId: "64-5555",
                  user: { fullName: "Carol White" },
                },
                course: {
                  _id: matchingCourseId,
                  code: "CSEN 704",
                  name: "Advanced Computer Lab",
                },
                status: "PENDING",
              },
            ],
          };
        },
      };
    };

    try {
      const res = await listSlotChangeRequests({
        user: { _id: new mongoose.Types.ObjectId(), role: "COORDINATOR" },
        search: "CSEN 704",
      });

      assert.equal(res.count, 1);
      assert.equal(res.requests[0].course.code, "CSEN 704");
      const hasCourseCondition = queriedFilter.$or.some(
        (cond) => cond.course && cond.course.$in.some((id) => id.equals(matchingCourseId))
      );
      assert.ok(hasCourseCondition, "Filter should include matching course ID");
    } finally {
      Student.find = origStudentFind;
      User.find = origUserFind;
      Course.find = origCourseFind;
      SlotChangeRequest.find = origSlotFind;
    }
  });

  await asyncTest("search matching no student or course returns 0 results immediately", async () => {
    const origStudentFind = Student.find;
    const origUserFind = User.find;
    const origCourseFind = Course.find;
    const origSlotFind = SlotChangeRequest.find;

    Student.find = () => ({
      select: () => ({ lean: async () => [] }),
    });
    User.find = () => ({
      select: () => ({ lean: async () => [] }),
    });
    Course.find = () => ({
      select: () => ({ lean: async () => [] }),
    });

    let slotFindCalled = false;
    SlotChangeRequest.find = () => {
      slotFindCalled = true;
      return { populate: () => this };
    };

    try {
      const res = await listSlotChangeRequests({
        user: { _id: new mongoose.Types.ObjectId(), role: "COORDINATOR" },
        search: "NonexistentCourseOrStudent",
      });

      assert.equal(res.count, 0);
      assert.deepEqual(res.requests, []);
      assert.equal(slotFindCalled, false, "Should short-circuit when search yields no matches");
    } finally {
      Student.find = origStudentFind;
      User.find = origUserFind;
      Course.find = origCourseFind;
      SlotChangeRequest.find = origSlotFind;
    }
  });

  await asyncTest("advisor scoping intersects with search conditions", async () => {
    const origAdvisorFindOne = Advisor.findOne;
    const origAssignmentFind = AdvisorAssignment.find;
    const origStudentFind = Student.find;
    const origUserFind = User.find;
    const origCourseFind = Course.find;
    const origSlotFind = SlotChangeRequest.find;

    const advisorId = new mongoose.Types.ObjectId();
    const assignedStudent1 = new mongoose.Types.ObjectId();
    const assignedStudent2 = new mongoose.Types.ObjectId();
    const searchedCourseId = new mongoose.Types.ObjectId();

    Advisor.findOne = () => ({
      _id: advisorId,
      user: new mongoose.Types.ObjectId(),
    });
    AdvisorAssignment.find = () => ({
      select: () => ({
        lean: async () => [
          { student: assignedStudent1 },
          { student: assignedStudent2 },
        ],
      }),
    });

    Student.find = () => ({
      select: () => ({ lean: async () => [] }),
    });
    User.find = () => ({
      select: () => ({ lean: async () => [] }),
    });
    Course.find = () => ({
      select: () => ({ lean: async () => [{ _id: searchedCourseId }] }),
    });

    let queriedFilter = null;
    SlotChangeRequest.find = (filter) => {
      queriedFilter = filter;
      return {
        populate() {
          return this;
        },
        sort() {
          return {
            lean: async () => [],
          };
        },
      };
    };

    try {
      await listSlotChangeRequests({
        user: { _id: new mongoose.Types.ObjectId(), role: "ADVISOR" },
        search: "CSEN",
      });

      assert.ok(queriedFilter.$and, "Should have $and combining advisor student scope and search");
      assert.ok(
        queriedFilter.$and.some((c) => c.student && c.student.$in.length === 2),
        "Must scope to the 2 assigned students"
      );
      assert.ok(
        queriedFilter.$and.some((c) => c.$or),
        "Must include search query in $and"
      );
    } finally {
      Advisor.findOne = origAdvisorFindOne;
      AdvisorAssignment.find = origAssignmentFind;
      Student.find = origStudentFind;
      User.find = origUserFind;
      Course.find = origCourseFind;
      SlotChangeRequest.find = origSlotFind;
    }
  });

  console.log(`\n========================================`);
  console.log(`REQ 44 TEST RESULTS: ${passed} passed, ${failed} failed`);
  console.log(`========================================\n`);

  if (failed > 0) {
    process.exit(1);
  }
};

runAllTests().catch((err) => {
  console.error("Test runner failed unexpectedly:", err);
  process.exit(1);
});

