#!/usr/bin/env node
/* eslint-disable no-console */

const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const {
  validateDuplicateOfferings,
} = require("../../src/validators/courseOfferingValidator");
const {
  duplicateCourseOfferings,
  OfferingError,
} = require("../../src/services/courseOfferingService");
const CourseOffering = require("../../src/models/CourseOffering");
const AcademicTerm = require("../../src/models/AcademicTerm");
const Course = require("../../src/models/Course");

// Helper to simulate Express middleware run
const runValidator = (middleware, body) => {
  let status = null;
  let json = null;
  let nextCalled = false;

  const req = { body };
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
  console.log("=== REQUIREMENT 24: TEST SUITE START ===\n");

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
  // 1. Joi Validation Unit Tests
  // ---------------------------------------------------------------------------
  console.log("--- 1. Joi Request Validation ---");

  test("rejects completely empty body", () => {
    const res = runValidator(validateDuplicateOfferings, {});
    assert.equal(res.status, 400);
    assert.equal(res.nextCalled, false);
    assert.match(res.json.message, /Invalid request/);
  });

  test("rejects missing target term", () => {
    const res = runValidator(validateDuplicateOfferings, {
      sourceAcademicYear: "2024/2025",
      sourceSeason: "WINTER",
    });
    assert.equal(res.status, 400);
    assert.equal(res.nextCalled, false);
    const hasTargetError = res.json.errors.some((e) =>
      e.field.includes("target") || e.message.includes("target")
    );
    assert.ok(hasTargetError, "Should complain about missing target term");
  });

  test("rejects missing source term", () => {
    const res = runValidator(validateDuplicateOfferings, {
      targetAcademicTerm: "651a1b2c3d4e5f6a7b8c9d01",
    });
    assert.equal(res.status, 400);
    assert.equal(res.nextCalled, false);
  });

  test("rejects invalid source academic year format", () => {
    const res = runValidator(validateDuplicateOfferings, {
      sourceAcademicYear: "2024-2025", // Dash instead of slash
      sourceSeason: "WINTER",
      targetAcademicTerm: "651a1b2c3d4e5f6a7b8c9d01",
    });
    assert.equal(res.status, 400);
    assert.equal(res.nextCalled, false);
    assert.ok(
      res.json.errors.some((e) => e.field === "sourceAcademicYear"),
      "Should report error on sourceAcademicYear"
    );
  });

  test("rejects invalid source season enum", () => {
    const res = runValidator(validateDuplicateOfferings, {
      sourceAcademicYear: "2024/2025",
      sourceSeason: "AUTUMN",
      targetAcademicTerm: "651a1b2c3d4e5f6a7b8c9d01",
    });
    assert.equal(res.status, 400);
    assert.equal(res.nextCalled, false);
    assert.ok(
      res.json.errors.some((e) => e.field === "sourceSeason"),
      "Should report error on sourceSeason"
    );
  });

  test("accepts valid sourceAcademicYear + sourceSeason + targetAcademicTerm", () => {
    const res = runValidator(validateDuplicateOfferings, {
      sourceAcademicYear: "2024/2025",
      sourceSeason: "winter", // lowercase will be uppercased by validator
      targetAcademicTerm: "651a1b2c3d4e5f6a7b8c9d01",
    });
    assert.equal(res.status, null);
    assert.equal(res.nextCalled, true);
    assert.equal(res.validated.body.sourceSeason, "WINTER");
  });

  test("accepts valid sourceAcademicTerm ObjectId + targetAcademicTerm ObjectId", () => {
    const res = runValidator(validateDuplicateOfferings, {
      sourceAcademicTerm: "651a1b2c3d4e5f6a7b8c9d00",
      targetAcademicTerm: "651a1b2c3d4e5f6a7b8c9d01",
    });
    assert.equal(res.status, null);
    assert.equal(res.nextCalled, true);
  });

  // ---------------------------------------------------------------------------
  // 2. Service Unit & Business Logic Tests (Mock / In-Memory Models)
  // ---------------------------------------------------------------------------
  console.log("\n--- 2. Service Logic & Invariants ---");

  await asyncTest("rejects when source term and target term are identical", async () => {
    const origFindById = AcademicTerm.findById;
    const sameId = new mongoose.Types.ObjectId();
    AcademicTerm.findById = async (id) => ({
      _id: sameId,
      academicYear: "2024/2025",
      season: "WINTER",
    });

    try {
      await duplicateCourseOfferings({
        sourceTermId: sameId,
        targetTermId: sameId,
      });
      assert.fail("Should have thrown error for identical terms");
    } catch (err) {
      assert.ok(err instanceof OfferingError);
      assert.equal(err.status, 400);
      assert.match(err.message, /cannot be the same/i);
    } finally {
      AcademicTerm.findById = origFindById;
    }
  });

  await asyncTest("rejects when source term does not exist", async () => {
    const origFindById = AcademicTerm.findById;
    AcademicTerm.findById = async () => null;

    try {
      await duplicateCourseOfferings({
        sourceTermId: new mongoose.Types.ObjectId(),
        targetTermId: new mongoose.Types.ObjectId(),
      });
      assert.fail("Should have thrown error for missing source term");
    } catch (err) {
      assert.ok(err instanceof OfferingError);
      assert.equal(err.status, 404);
      assert.match(err.message, /Source academic term not found/i);
    } finally {
      AcademicTerm.findById = origFindById;
    }
  });

  await asyncTest("rejects when target term does not exist", async () => {
    const origFindById = AcademicTerm.findById;
    const sourceId = new mongoose.Types.ObjectId();
    const targetId = new mongoose.Types.ObjectId();
    AcademicTerm.findById = async (id) => {
      if (String(id) === String(sourceId)) {
        return { _id: sourceId, academicYear: "2024/2025", season: "WINTER" };
      }
      return null;
    };

    try {
      await duplicateCourseOfferings({
        sourceTermId: sourceId,
        targetTermId: targetId,
      });
      assert.fail("Should have thrown error for missing target term");
    } catch (err) {
      assert.ok(err instanceof OfferingError);
      assert.equal(err.status, 404);
      assert.match(err.message, /Target academic term not found/i);
    } finally {
      AcademicTerm.findById = origFindById;
    }
  });

  await asyncTest("returns 0 copied and informative message when source has no offerings", async () => {
    const origTermFind = AcademicTerm.findById;
    const origOfferingFind = CourseOffering.find;

    const sourceId = new mongoose.Types.ObjectId();
    const targetId = new mongoose.Types.ObjectId();

    AcademicTerm.findById = async (id) => {
      if (String(id) === String(sourceId)) {
        return { _id: sourceId, academicYear: "2024/2025", season: "WINTER" };
      }
      return { _id: targetId, academicYear: "2025/2026", season: "WINTER" };
    };

    CourseOffering.find = () => ({
      populate: async () => [],
    });

    try {
      const res = await duplicateCourseOfferings({
        sourceTermId: sourceId,
        targetTermId: targetId,
      });
      assert.equal(res.copiedCount, 0);
      assert.equal(res.skippedCount, 0);
      assert.match(res.message, /No course offerings found/i);
    } finally {
      AcademicTerm.findById = origTermFind;
      CourseOffering.find = origOfferingFind;
    }
  });

  await asyncTest("skips existing course offerings in target term without overwriting", async () => {
    const origTermFind = AcademicTerm.findById;
    const origOfferingFind = CourseOffering.find;

    const sourceId = new mongoose.Types.ObjectId();
    const targetId = new mongoose.Types.ObjectId();
    const courseId = new mongoose.Types.ObjectId();

    AcademicTerm.findById = async (id) => {
      if (String(id) === String(sourceId)) {
        return { _id: sourceId, academicYear: "2024/2025", season: "WINTER" };
      }
      return { _id: targetId, academicYear: "2025/2026", season: "WINTER" };
    };

    // Source has 1 offering
    const mockSourceOffering = {
      course: {
        _id: courseId,
        code: "CSEN 102",
        name: "Introduction to Computer Science",
        offeringSeasons: ["WINTER", "SPRING"],
      },
      academicTerm: sourceId,
      instructors: [{ fullName: "Dr. Smith", email: "smith@guc.edu.eg", role: "DOCTOR" }],
      eligibleGroups: [{ major: "CS", semester: 1, studyGroup: "1" }],
      groups: [
        {
          type: "LECTURE",
          groupNumber: 1,
          day: "SUNDAY",
          startTime: "08:30",
          endTime: "10:00",
          room: "H1",
          maximumCapacity: 100,
          assignedStudentCount: 45,
        },
      ],
      publicationStatus: "PUBLISHED",
    };

    let callCount = 0;
    CourseOffering.find = (query) => {
      callCount += 1;
      if (callCount === 1) {
        // Query for source offerings
        return {
          populate: async () => [mockSourceOffering],
        };
      }
      // Query for target offerings: course already exists!
      return {
        select: () => ({
          lean: async () => [{ course: courseId }],
        }),
      };
    };

    try {
      const res = await duplicateCourseOfferings({
        sourceTermId: sourceId,
        targetTermId: targetId,
      });

      assert.equal(res.copiedCount, 0, "No offerings should be copied");
      assert.equal(res.skippedCount, 1, "Existing offering must be skipped");
      assert.equal(res.skipped[0].courseCode, "CSEN 102");
      assert.match(res.skipped[0].reason, /already exists in the target term/i);
    } finally {
      AcademicTerm.findById = origTermFind;
      CourseOffering.find = origOfferingFind;
    }
  });

  await asyncTest("skips courses not offered in the target season according to curriculum", async () => {
    const origTermFind = AcademicTerm.findById;
    const origOfferingFind = CourseOffering.find;

    const sourceId = new mongoose.Types.ObjectId();
    const targetId = new mongoose.Types.ObjectId();
    const courseId = new mongoose.Types.ObjectId();

    AcademicTerm.findById = async (id) => {
      if (String(id) === String(sourceId)) {
        return { _id: sourceId, academicYear: "2024/2025", season: "WINTER" };
      }
      // Target term is SPRING
      return { _id: targetId, academicYear: "2024/2025", season: "SPRING" };
    };

    // Course is ONLY offered in WINTER
    const mockSourceOffering = {
      course: {
        _id: courseId,
        code: "CSEN 601",
        name: "Winter Special Topic",
        offeringSeasons: ["WINTER"], // NOT SPRING
      },
      academicTerm: sourceId,
      instructors: [{ fullName: "Dr. Smith", email: "smith@guc.edu.eg", role: "DOCTOR" }],
      eligibleGroups: [{ major: "CS", semester: 6, studyGroup: "1" }],
      groups: [],
    };

    let callCount = 0;
    CourseOffering.find = () => {
      callCount += 1;
      if (callCount === 1) {
        return {
          populate: async () => [mockSourceOffering],
        };
      }
      return {
        select: () => ({
          lean: async () => [], // None exist in target term
        }),
      };
    };

    try {
      const res = await duplicateCourseOfferings({
        sourceTermId: sourceId,
        targetTermId: targetId,
      });

      assert.equal(res.copiedCount, 0, "Should not copy unoffered season course");
      assert.equal(res.skippedCount, 1, "Should skip season-mismatched course");
      assert.equal(res.skipped[0].courseCode, "CSEN 601");
      assert.match(res.skipped[0].reason, /not offered in the SPRING season/i);
    } finally {
      AcademicTerm.findById = origTermFind;
      CourseOffering.find = origOfferingFind;
    }
  });

  await asyncTest("resets assignedStudentCount to 0 and sets publicationStatus to DRAFT", async () => {
    const origTermFind = AcademicTerm.findById;
    const origOfferingFind = CourseOffering.find;
    const origSave = CourseOffering.prototype.save;
    const origFindById = CourseOffering.findById;

    const sourceId = new mongoose.Types.ObjectId();
    const targetId = new mongoose.Types.ObjectId();
    const courseId = new mongoose.Types.ObjectId();

    AcademicTerm.findById = async (id) => {
      if (String(id) === String(sourceId)) {
        return { _id: sourceId, academicYear: "2024/2025", season: "WINTER" };
      }
      return { _id: targetId, academicYear: "2025/2026", season: "WINTER" };
    };

    const mockSourceOffering = {
      course: {
        _id: courseId,
        code: "CSEN 102",
        name: "Introduction to Computer Science",
        offeringSeasons: ["WINTER", "SPRING"],
      },
      academicTerm: sourceId,
      instructors: [{ fullName: "Dr. Jane", email: "jane@guc.edu.eg", role: "DOCTOR" }],
      eligibleGroups: [{ major: "CS", semester: 1, studyGroup: "1" }],
      groups: [
        {
          type: "LECTURE",
          groupNumber: 1,
          day: "MONDAY",
          startTime: "08:30",
          endTime: "10:00",
          room: "H2",
          maximumCapacity: 80,
          assignedStudentCount: 75, // Non-zero in source!
        },
      ],
      publicationStatus: "PUBLISHED", // Published in source!
    };

    let callCount = 0;
    CourseOffering.find = () => {
      callCount += 1;
      if (callCount === 1) {
        return { populate: async () => [mockSourceOffering] };
      }
      return { select: () => ({ lean: async () => [] }) };
    };

    let savedOffering = null;
    CourseOffering.prototype.save = async function () {
      savedOffering = this;
      return this;
    };

    CourseOffering.findById = (id) => ({
      conflictFlags: [],
      save: async () => {},
      populate: async () => ({
        course: { code: "CSEN 102", name: "Introduction to Computer Science" },
      }),
    });

    try {
      const res = await duplicateCourseOfferings({
        sourceTermId: sourceId,
        targetTermId: targetId,
      });

      assert.equal(res.copiedCount, 1);
      assert.ok(savedOffering, "Offering must have been saved");
      assert.equal(savedOffering.publicationStatus, "DRAFT", "Must be unpublished DRAFT");
      assert.equal(
        savedOffering.groups[0].assignedStudentCount,
        0,
        "assignedStudentCount must be reset to 0"
      );
      assert.equal(
        savedOffering.groups[0].maximumCapacity,
        80,
        "maximumCapacity must be preserved"
      );
      assert.equal(
        savedOffering.groups[0].remainingCapacity,
        80,
        "remainingCapacity must equal maximumCapacity"
      );
    } finally {
      AcademicTerm.findById = origTermFind;
      CourseOffering.find = origOfferingFind;
      CourseOffering.prototype.save = origSave;
      CourseOffering.findById = origFindById;
    }
  });

  await asyncTest("flags room and instructor conflicts in duplicated offerings", async () => {
    const origTermFind = AcademicTerm.findById;
    const origOfferingFind = CourseOffering.find;
    const origSave = CourseOffering.prototype.save;
    const origFindById = CourseOffering.findById;

    const sourceId = new mongoose.Types.ObjectId();
    const targetId = new mongoose.Types.ObjectId();
    const courseId = new mongoose.Types.ObjectId();

    AcademicTerm.findById = async (id) => {
      if (String(id) === String(sourceId)) {
        return { _id: sourceId, academicYear: "2024/2025", season: "WINTER" };
      }
      return { _id: targetId, academicYear: "2025/2026", season: "WINTER" };
    };

    const mockSourceOffering = {
      course: {
        _id: courseId,
        code: "CSEN 102",
        name: "Introduction to Computer Science",
        offeringSeasons: ["WINTER"],
      },
      academicTerm: sourceId,
      instructors: [{ fullName: "Dr. Jane", email: "jane@guc.edu.eg", role: "DOCTOR" }],
      eligibleGroups: [{ major: "CS", semester: 1, studyGroup: "1" }],
      groups: [
        {
          type: "LECTURE",
          groupNumber: 1,
          day: "MONDAY",
          startTime: "08:30",
          endTime: "10:00",
          room: "H2",
          maximumCapacity: 80,
          assignedStudentCount: 0,
        },
      ],
      publicationStatus: "PUBLISHED",
    };

    let callCount = 0;
    CourseOffering.find = () => {
      callCount += 1;
      if (callCount === 1) {
        // Source offerings
        return { populate: async () => [mockSourceOffering] };
      }
      if (callCount === 2) {
        // Target offerings list to check duplicates
        return { select: () => ({ lean: async () => [] }) };
      }
      // Conflict detection query: target term has an existing offering with same room and instructor
      return {
        select: () => ({
          lean: async () => [
            {
              instructors: [{ email: "jane@guc.edu.eg" }],
              groups: [
                {
                  day: "MONDAY",
                  startTime: "08:30",
                  endTime: "10:00",
                  room: "H2",
                },
              ],
            },
          ],
        }),
      };
    };

    let savedFlags = [];
    CourseOffering.prototype.save = async function () {
      savedFlags = this.conflictFlags || [];
      return this;
    };

    CourseOffering.findById = (id) => ({
      _id: id,
      academicTerm: targetId,
      instructors: [{ email: "jane@guc.edu.eg" }],
      groups: [
        {
          day: "MONDAY",
          startTime: "08:30",
          endTime: "10:00",
          room: "H2",
        },
      ],
      conflictFlags: [],
      save: async function () {
        savedFlags = this.conflictFlags;
      },
      populate: async () => ({
        course: { code: "CSEN 102", name: "Introduction to Computer Science" },
      }),
    });

    try {
      const res = await duplicateCourseOfferings({
        sourceTermId: sourceId,
        targetTermId: targetId,
      });

      assert.equal(res.copiedCount, 1);
      assert.ok(
        res.copied[0].conflictFlags.includes("ROOM_CONFLICT"),
        "Should detect ROOM_CONFLICT"
      );
      assert.ok(
        res.copied[0].conflictFlags.includes("INSTRUCTOR_CONFLICT"),
        "Should detect INSTRUCTOR_CONFLICT"
      );
    } finally {
      AcademicTerm.findById = origTermFind;
      CourseOffering.find = origOfferingFind;
      CourseOffering.prototype.save = origSave;
      CourseOffering.findById = origFindById;
    }
  });

  // ---------------------------------------------------------------------------
  // Summary
  // ---------------------------------------------------------------------------
  console.log("\n========================================");
  console.log(`TOTAL TESTS: ${passed + failed}`);
  console.log(`PASSED: ${passed}`);
  console.log(`FAILED: ${failed}`);
  console.log("========================================\n");

  if (failed > 0) {
    process.exit(1);
  }
};

runAllTests().catch((err) => {
  console.error("Test execution failed with unhandled error:", err);
  process.exit(1);
});
