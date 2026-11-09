#!/usr/bin/env node
/* eslint-disable no-console */

const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const {
  validateScheduleActivityQuery,
} = require("../../src/validators/scheduleActivityValidator");
const {
  listScheduleActivities,
  generateScheduleActivitiesCsv,
  exportScheduleActivitiesCsv,
  recordScheduleActivity,
  ScheduleActivityError,
} = require("../../src/services/scheduleActivityService");
const ScheduleActivity = require("../../src/models/ScheduleActivity");
const Student = require("../../src/models/Student");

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
  console.log("=== REQUIREMENT 126: TEST SUITE START ===\n");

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
    const res = runValidator(validateScheduleActivityQuery, {});
    assert.equal(res.status, null);
    assert.equal(res.nextCalled, true);
  });

  test("accepts valid action PROCESSED and REOPENED", () => {
    const res = runValidator(validateScheduleActivityQuery, {
      action: "PROCESSED",
    });
    assert.equal(res.status, null);
    assert.equal(res.nextCalled, true);
    assert.equal(res.validated.query.action, "PROCESSED");

    const res2 = runValidator(validateScheduleActivityQuery, {
      action: "reopened",
    });
    assert.equal(res2.status, null);
    assert.equal(res2.nextCalled, true);
    assert.equal(res2.validated.query.action, "REOPENED");
  });

  test("rejects invalid action enum", () => {
    const res = runValidator(validateScheduleActivityQuery, {
      action: "INVALID_ACTION",
    });
    assert.equal(res.status, 400);
    assert.equal(res.nextCalled, false);
    assert.ok(
      res.json.errors.some((e) => e.field === "action"),
      "Should report error on action field"
    );
  });

  test("accepts valid date range (YYYY-MM-DD)", () => {
    const res = runValidator(validateScheduleActivityQuery, {
      from: "2026-10-01",
      to: "2026-10-15",
    });
    assert.equal(res.status, null);
    assert.equal(res.nextCalled, true);
    assert.equal(res.validated.query.from, "2026-10-01");
    assert.equal(res.validated.query.to, "2026-10-15");
  });

  test("rejects inverted date range (from > to)", () => {
    const res = runValidator(validateScheduleActivityQuery, {
      from: "2026-10-20",
      to: "2026-10-10",
    });
    assert.equal(res.status, 400);
    assert.equal(res.nextCalled, false);
    assert.ok(
      res.json.errors.some((e) => /start date must not be after/i.test(e.message)),
      "Should report error when start date is after end date"
    );
  });

  test("rejects malformed date string", () => {
    const res = runValidator(validateScheduleActivityQuery, {
      from: "10-20-2026",
    });
    assert.equal(res.status, 400);
    assert.equal(res.nextCalled, false);
    assert.ok(
      res.json.errors.some((e) => e.field === "from"),
      "Should report error on malformed from date"
    );
  });

  // ---------------------------------------------------------------------------
  // 2. CSV Generation & RFC 4180 Escaping (Requirement 126 Core)
  // ---------------------------------------------------------------------------
  console.log("\n--- 2. CSV Generation & RFC 4180 Escaping ---");

  test("generates expected RFC 4180 CSV header", () => {
    const csv = generateScheduleActivitiesCsv([]);
    const expectedHeader =
      "Student ID,Action,Schedule Version,Staff Member Name,Staff Member Email,Staff Member Role,Date and Time,Reopening Reason";
    assert.equal(csv, expectedHeader);
  });

  test("formats processed schedule activity row correctly without reason", () => {
    const activity = {
      student: { studentId: "61-10003" },
      action: "PROCESSED",
      scheduleVersion: 1,
      staff: {
        fullName: "System Coordinator",
        email: "coordinator@guc.edu.eg",
        role: "COORDINATOR",
      },
      occurredAt: new Date("2026-11-01T10:00:00.000Z"),
      reopeningReason: "",
    };

    const csv = generateScheduleActivitiesCsv([activity]);
    const lines = csv.split("\r\n");
    assert.equal(lines.length, 2);
    assert.equal(
      lines[1],
      "61-10003,PROCESSED,1,System Coordinator,coordinator@guc.edu.eg,COORDINATOR,2026-11-01T10:00:00.000Z,"
    );
  });

  test("escapes commas, quotes, and newlines in CSV cells correctly", () => {
    const activity = {
      student: { studentId: "61-10009" },
      action: "REOPENED",
      scheduleVersion: 2,
      staff: {
        fullName: "Admin, Dr. John",
        email: "john.admin@guc.edu.eg",
        role: "ADMINISTRATOR",
      },
      occurredAt: new Date("2026-11-02T15:30:00.000Z"),
      reopeningReason: 'Reason with "double quotes", and a\nnewline break.',
    };

    const csv = generateScheduleActivitiesCsv([activity]);
    const lines = csv.split("\r\n");
    assert.ok(csv.includes('"Admin, Dr. John"'), "Staff name with comma must be quoted");
    assert.ok(
      csv.includes('"Reason with ""double quotes"", and a\nnewline break."'),
      "Quotes and newlines must be escaped per RFC 4180"
    );
  });

  // ---------------------------------------------------------------------------
  // 3. Filtered & Searched Exports
  // ---------------------------------------------------------------------------
  console.log("\n--- 3. Filtered & Searched Exports ---");

  await asyncTest("exports only filtered action when action parameter is applied", async () => {
    const origFind = ScheduleActivity.find;
    let appliedFilter = null;

    ScheduleActivity.find = (filter) => {
      appliedFilter = filter;
      return {
        populate() {
          return this;
        },
        sort() {
          return {
            lean: async () => [
              {
                _id: new mongoose.Types.ObjectId(),
                student: { studentId: "61-10009" },
                action: "REOPENED",
                scheduleVersion: 2,
                staff: { fullName: "Coordinator User", email: "coord@guc.edu.eg", role: "COORDINATOR" },
                reopeningReason: "Elective change",
                occurredAt: new Date(),
              },
            ],
          };
        },
      };
    };

    try {
      const { csv, count } = await exportScheduleActivitiesCsv({
        action: "REOPENED",
      });

      assert.equal(count, 1);
      assert.equal(appliedFilter.action, "REOPENED");
      assert.ok(csv.includes("REOPENED"));
      assert.ok(csv.includes("Elective change"));
    } finally {
      ScheduleActivity.find = origFind;
    }
  });

  await asyncTest("exports filtered date range with proper UTC day boundaries", async () => {
    const origFind = ScheduleActivity.find;
    let appliedFilter = null;

    ScheduleActivity.find = (filter) => {
      appliedFilter = filter;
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
      const { count } = await exportScheduleActivitiesCsv({
        from: "2026-10-01",
        to: "2026-10-31",
      });

      assert.equal(count, 0);
      assert.ok(appliedFilter.occurredAt);
      assert.equal(appliedFilter.occurredAt.$gte.toISOString(), "2026-10-01T00:00:00.000Z");
      assert.equal(appliedFilter.occurredAt.$lte.toISOString(), "2026-10-31T23:59:59.999Z");
    } finally {
      ScheduleActivity.find = origFind;
    }
  });

  await asyncTest("exports searched history matching student ID", async () => {
    const origActivityFind = ScheduleActivity.find;
    const origStudentFind = Student.find;

    const studentObjectId = new mongoose.Types.ObjectId();

    Student.find = (filter) => ({
      select: () => ({
        lean: async () => {
          if (filter.studentId) {
            return [{ _id: studentObjectId }];
          }
          return [];
        },
      }),
    });

    let appliedFilter = null;
    ScheduleActivity.find = (filter) => {
      appliedFilter = filter;
      return {
        populate() {
          return this;
        },
        sort() {
          return {
            lean: async () => [
              {
                _id: new mongoose.Types.ObjectId(),
                student: { _id: studentObjectId, studentId: "61-10003", user: { fullName: "Youssef Ali" } },
                action: "PROCESSED",
                scheduleVersion: 1,
                staff: { fullName: "System Coordinator", email: "coord@guc.edu.eg", role: "COORDINATOR" },
                occurredAt: new Date(),
              },
            ],
          };
        },
      };
    };

    try {
      const { csv, count } = await exportScheduleActivitiesCsv({
        search: "61-10003",
      });

      assert.equal(count, 1);
      assert.ok(appliedFilter.$or);
      const studentMatch = appliedFilter.$or.some(
        (c) => c.student && c.student.$in.some((id) => id.equals(studentObjectId))
      );
      assert.ok(studentMatch, "Filter should include student ObjectId match");
      assert.ok(csv.includes("61-10003"));
    } finally {
      ScheduleActivity.find = origActivityFind;
      Student.find = origStudentFind;
    }
  });

  await asyncTest("exports searched history matching staff full name or email", async () => {
    const origActivityFind = ScheduleActivity.find;
    const origStudentFind = Student.find;

    Student.find = () => ({
      select: () => ({ lean: async () => [] }),
    });

    let appliedFilter = null;
    ScheduleActivity.find = (filter) => {
      appliedFilter = filter;
      return {
        populate() {
          return this;
        },
        sort() {
          return {
            lean: async () => [
              {
                _id: new mongoose.Types.ObjectId(),
                student: { studentId: "61-10001" },
                action: "PROCESSED",
                scheduleVersion: 1,
                staff: { fullName: "Dr. Ahmed Advisor", email: "ahmed.advisor@guc.edu.eg", role: "ADVISOR" },
                occurredAt: new Date(),
              },
            ],
          };
        },
      };
    };

    try {
      const { csv, count } = await exportScheduleActivitiesCsv({
        search: "ahmed.advisor",
      });

      assert.equal(count, 1);
      assert.ok(appliedFilter.$or);
      assert.ok(
        appliedFilter.$or.some((c) => c["staff.email"]),
        "Filter should include staff email match"
      );
      assert.ok(csv.includes("Dr. Ahmed Advisor"));
      assert.ok(csv.includes("ahmed.advisor@guc.edu.eg"));
    } finally {
      ScheduleActivity.find = origActivityFind;
      Student.find = origStudentFind;
    }
  });

  // ---------------------------------------------------------------------------
  // 4. Activity Logger Helper Tests
  // ---------------------------------------------------------------------------
  console.log("\n--- 4. Activity Recording Helper ---");

  await asyncTest("recordScheduleActivity rejects missing required parameters", async () => {
    try {
      await recordScheduleActivity({ student: null });
      assert.fail("Should throw error on missing parameters");
    } catch (err) {
      assert.ok(err instanceof ScheduleActivityError);
      assert.equal(err.status, 400);
    }
  });

  await asyncTest("recordScheduleActivity creates valid ScheduleActivity document", async () => {
    const origCreate = ScheduleActivity.create;
    let createArgs = null;

    ScheduleActivity.create = async (doc) => {
      createArgs = doc;
      return { _id: new mongoose.Types.ObjectId(), ...doc };
    };

    const studentId = new mongoose.Types.ObjectId();
    const scheduleId = new mongoose.Types.ObjectId();
    const staffUserId = new mongoose.Types.ObjectId();

    try {
      await recordScheduleActivity({
        student: studentId,
        schedule: scheduleId,
        action: "REOPENED",
        scheduleVersion: 2,
        staff: {
          user: staffUserId,
          fullName: "Staff Member",
          email: "staff@guc.edu.eg",
          role: "COORDINATOR",
        },
        reopeningReason: "Schedule adjustment approved",
      });

      assert.ok(createArgs.student.equals(studentId));
      assert.ok(createArgs.schedule.equals(scheduleId));
      assert.equal(createArgs.action, "REOPENED");
      assert.equal(createArgs.scheduleVersion, 2);
      assert.equal(createArgs.reopeningReason, "Schedule adjustment approved");
      assert.equal(createArgs.staff.role, "COORDINATOR");
    } finally {
      ScheduleActivity.create = origCreate;
    }
  });

  console.log(`\n========================================`);
  console.log(`REQ 126 TEST RESULTS: ${passed} passed, ${failed} failed`);
  console.log(`========================================\n`);

  if (failed > 0) {
    process.exit(1);
  }
};

runAllTests().catch((err) => {
  console.error("Test runner failed unexpectedly:", err);
  process.exit(1);
});
