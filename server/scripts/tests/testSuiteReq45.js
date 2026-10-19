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
  getFilterOptions,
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
  console.log("=== REQUIREMENT 45: TEST SUITE START ===\n");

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
  // 1. Joi Query Validation Tests for Requirement 45 Filters
  // ---------------------------------------------------------------------------
  console.log("--- 1. Joi Filter Validation ---");

  test("accepts valid submissionDate string", () => {
    const res = runValidator(validateListSlotChangesQuery, {
      submissionDate: "2026-10-19",
    });
    assert.equal(res.status, null);
    assert.equal(res.nextCalled, true);
  });

  test("accepts valid submittedFrom and submittedTo date range", () => {
    const res = runValidator(validateListSlotChangesQuery, {
      submittedFrom: "2026-10-01",
      submittedTo: "2026-10-19",
    });
    assert.equal(res.status, null);
    assert.equal(res.nextCalled, true);
  });

  test("rejects invalid date format in submissionDate", () => {
    const res = runValidator(validateListSlotChangesQuery, {
      submissionDate: "not-a-valid-date",
    });
    assert.equal(res.status, 400);
    assert.equal(res.nextCalled, false);
    assert.ok(
      res.json.errors.some((e) => e.field === "submissionDate"),
      "Should report error on submissionDate"
    );
  });

  test("rejects inverted date range (submittedTo < submittedFrom)", () => {
    const res = runValidator(validateListSlotChangesQuery, {
      submittedFrom: "2026-10-20",
      submittedTo: "2026-10-10",
    });
    assert.equal(res.status, 400);
    assert.equal(res.nextCalled, false);
    assert.ok(
      res.json.errors.some((e) => e.field === "submittedTo"),
      "Should report error when submittedTo is before submittedFrom"
    );
  });

  test("accepts course filter by code or ObjectId", () => {
    const res = runValidator(validateListSlotChangesQuery, {
      course: "CSEN 701",
    });
    assert.equal(res.status, null);
    assert.equal(res.nextCalled, true);
  });

  test("accepts advisor filter by ObjectId", () => {
    const validId = new mongoose.Types.ObjectId().toHexString();
    const res = runValidator(validateListSlotChangesQuery, {
      advisor: validId,
    });
    assert.equal(res.status, null);
    assert.equal(res.nextCalled, true);
  });

  // ---------------------------------------------------------------------------
  // 2. Service Logic: Status Filter
  // ---------------------------------------------------------------------------
  console.log("\n--- 2. Filter by Request Status ---");

  await asyncTest("filters requests by status 'APPROVED'", async () => {
    const origSlotFind = SlotChangeRequest.find;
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
                status: "APPROVED",
                currentSlot: {},
              },
            ],
          };
        },
      };
    };

    try {
      const res = await listSlotChangeRequests({
        user: { _id: new mongoose.Types.ObjectId(), role: "COORDINATOR" },
        status: "approved",
      });

      assert.equal(res.count, 1);
      assert.equal(queriedFilter.status, "APPROVED");
    } finally {
      SlotChangeRequest.find = origSlotFind;
    }
  });

  // ---------------------------------------------------------------------------
  // 3. Service Logic: Course Filter
  // ---------------------------------------------------------------------------
  console.log("\n--- 3. Filter by Course ---");

  await asyncTest("filters requests by Course code", async () => {
    const origCourseFindOne = Course.findOne;
    const origSlotFind = SlotChangeRequest.find;
    const matchingCourseId = new mongoose.Types.ObjectId();

    Course.findOne = () => ({
      select: () => ({
        lean: async () => ({ _id: matchingCourseId, code: "CSEN 701" }),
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
                course: { _id: matchingCourseId, code: "CSEN 701" },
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
        course: "CSEN 701",
      });

      assert.equal(res.count, 1);
      assert.ok(queriedFilter.course.equals(matchingCourseId));
    } finally {
      Course.findOne = origCourseFindOne;
      SlotChangeRequest.find = origSlotFind;
    }
  });

  await asyncTest("returns 0 results immediately if filtered course code does not exist", async () => {
    const origCourseFindOne = Course.findOne;
    const origSlotFind = SlotChangeRequest.find;
    let slotFindCalled = false;

    Course.findOne = () => ({
      select: () => ({ lean: async () => null }),
    });
    SlotChangeRequest.find = () => {
      slotFindCalled = true;
      return { populate: () => this };
    };

    try {
      const res = await listSlotChangeRequests({
        user: { _id: new mongoose.Types.ObjectId(), role: "COORDINATOR" },
        course: "NONEXISTENT 999",
      });

      assert.equal(res.count, 0);
      assert.deepEqual(res.requests, []);
      assert.equal(slotFindCalled, false);
    } finally {
      Course.findOne = origCourseFindOne;
      SlotChangeRequest.find = origSlotFind;
    }
  });

  // ---------------------------------------------------------------------------
  // 4. Service Logic: Advisor Filter
  // ---------------------------------------------------------------------------
  console.log("\n--- 4. Filter by Advisor (Coordinator View) ---");

  await asyncTest("coordinator filtering by advisor scopes to that advisor's advisees", async () => {
    const origAssignmentFind = AdvisorAssignment.find;
    const origSlotFind = SlotChangeRequest.find;

    const targetAdvisorId = new mongoose.Types.ObjectId();
    const adviseeStudentId = new mongoose.Types.ObjectId();

    AdvisorAssignment.find = (filter) => {
      if (filter.advisor && String(filter.advisor) === String(targetAdvisorId)) {
        return {
          select: () => ({
            lean: async () => [{ student: adviseeStudentId }],
          }),
        };
      }
      return { select: () => ({ lean: async () => [] }) };
    };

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
        user: { _id: new mongoose.Types.ObjectId(), role: "COORDINATOR" },
        advisor: targetAdvisorId.toHexString(),
      });

      assert.ok(queriedFilter.student);
      assert.ok(queriedFilter.student.$in.some((id) => id.equals(adviseeStudentId)));
    } finally {
      AdvisorAssignment.find = origAssignmentFind;
      SlotChangeRequest.find = origSlotFind;
    }
  });

  // ---------------------------------------------------------------------------
  // 5. Service Logic: Submission Date Filter
  // ---------------------------------------------------------------------------
  console.log("\n--- 5. Filter by Submission Date ---");

  await asyncTest("filters requests by single submissionDate (start to end of UTC day)", async () => {
    const origSlotFind = SlotChangeRequest.find;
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
        user: { _id: new mongoose.Types.ObjectId(), role: "COORDINATOR" },
        submissionDate: "2026-10-19",
      });

      assert.ok(queriedFilter.submittedAt);
      assert.ok(queriedFilter.submittedAt.$gte instanceof Date);
      assert.ok(queriedFilter.submittedAt.$lte instanceof Date);
      assert.equal(queriedFilter.submittedAt.$gte.getUTCHours(), 0);
      assert.equal(queriedFilter.submittedAt.$lte.getUTCHours(), 23);
    } finally {
      SlotChangeRequest.find = origSlotFind;
    }
  });

  await asyncTest("filters requests by submittedFrom and submittedTo date range", async () => {
    const origSlotFind = SlotChangeRequest.find;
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
        user: { _id: new mongoose.Types.ObjectId(), role: "COORDINATOR" },
        submittedFrom: "2026-10-01",
        submittedTo: "2026-10-15",
      });

      assert.ok(queriedFilter.submittedAt);
      assert.ok(queriedFilter.submittedAt.$gte instanceof Date);
      assert.ok(queriedFilter.submittedAt.$lte instanceof Date);
      assert.equal(queriedFilter.submittedAt.$gte.getUTCDate(), 1);
      assert.equal(queriedFilter.submittedAt.$lte.getUTCDate(), 15);
    } finally {
      SlotChangeRequest.find = origSlotFind;
    }
  });

  // ---------------------------------------------------------------------------
  // 6. Service Logic: Combined Filters & Filter Options
  // ---------------------------------------------------------------------------
  console.log("\n--- 6. Combined Multi-Filter & Filter Options ---");

  await asyncTest("applies status, course, advisor, and date simultaneously", async () => {
    const origAssignmentFind = AdvisorAssignment.find;
    const origCourseFindOne = Course.findOne;
    const origSlotFind = SlotChangeRequest.find;

    const advisorId = new mongoose.Types.ObjectId();
    const adviseeId = new mongoose.Types.ObjectId();
    const courseId = new mongoose.Types.ObjectId();

    AdvisorAssignment.find = () => ({
      select: () => ({
        lean: async () => [{ student: adviseeId }],
      }),
    });
    Course.findOne = () => ({
      select: () => ({
        lean: async () => ({ _id: courseId }),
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
            lean: async () => [],
          };
        },
      };
    };

    try {
      const res = await listSlotChangeRequests({
        user: { _id: new mongoose.Types.ObjectId(), role: "COORDINATOR" },
        status: "PENDING",
        advisor: advisorId.toHexString(),
        course: "CSEN 701",
        submissionDate: "2026-10-19",
      });

      assert.equal(queriedFilter.status, "PENDING");
      assert.ok(queriedFilter.course.equals(courseId));
      assert.ok(queriedFilter.student.$in.some((id) => id.equals(adviseeId)));
      assert.ok(queriedFilter.submittedAt.$gte);
      assert.ok(res.filterOptions, "Should return filterOptions");
      assert.ok(Array.isArray(res.filterOptions.statuses));
    } finally {
      AdvisorAssignment.find = origAssignmentFind;
      Course.findOne = origCourseFindOne;
      SlotChangeRequest.find = origSlotFind;
    }
  });

  console.log(`\n========================================`);
  console.log(`REQ 45 TEST RESULTS: ${passed} passed, ${failed} failed`);
  console.log(`========================================\n`);

  if (failed > 0) {
    process.exit(1);
  }
};

runAllTests().catch((err) => {
  console.error("Test runner failed unexpectedly:", err);
  process.exit(1);
});

