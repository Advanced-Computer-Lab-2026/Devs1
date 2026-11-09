#!/usr/bin/env node
/* eslint-disable no-console */
// Requirement 122: the Coordinator's pending-work dashboard shows every
// student's system-derived workflow status, blocking step and requests awaiting
// action, grouped by student type, request type and Advisor. It includes open
// and completed normal-student group swaps and the advising-student draft,
// review, change-request, approval, settlement and processing states.
// Runs against an in-memory MongoDB replica set.
const assert = require("node:assert/strict");
const request = require("supertest");
const {
  startDb, stopDb, buildApp, bearer, seed, createRunner, lectureRequestBody, models,
} = require("./helpers/slotChangeTestDb");
const { createSlotChangeRequest } = require("../../src/services/slotChangeService");
const { listStudents } = require("../../src/services/coordinatorStudentService");
const StandardScheduleTemplate = require("../../src/models/StandardScheduleTemplate");
const WholeScheduleSwapRequest = require("../../src/models/WholeScheduleSwapRequest");
const MandatoryCourseRemovalRequest = require("../../src/models/MandatoryCourseRemovalRequest");
const ExtraHoursRequest = require("../../src/models/ExtraHoursRequest");

const { Schedule, Advisor, Student, User, SlotChangeRequest } = models;
const URL = "/api/coordinator/pending-work";

(async () => {
  console.log("=== REQUIREMENT 122: PENDING-WORK DASHBOARD ===\n");
  const { test, finish } = createRunner("Requirement 122");
  await startDb();
  const app = buildApp();
  let f;
  let ids;
  const get = (viewer, path = URL) => {
    const call = request(app).get(path);
    return viewer ? call.set("Authorization", bearer(viewer)) : call;
  };
  const dashboard = async () => {
    const res = await get(f.viewers.coordinator);
    assert.equal(res.status, 200, JSON.stringify(res.body).slice(0, 300));
    return res.body;
  };
  const row = (body, studentId) => body.students.find((item) => item.studentId === studentId);
  const group = (list, key) => list.find((item) => item.key === key);

  // Normal students with standard schedules and group swaps, and a third
  // advising student without an Advisor, on top of the shared fixture.
  const extend = async () => {
    const template = await StandardScheduleTemplate.create({ academicTerm: f.term._id, major: "CS", semester: 5,
      studyGroup: "1", groupNumber: 1, registeredCreditHours: 0, publicationStatus: "PUBLISHED", courses: [] });
    const person = async (studentId, fullName, studentType) => {
      const user = await User.create({ username: `u${studentId}`, fullName, email: `u${studentId.replace("-", "")}@student.guc.edu.eg`,
        passwordHash: "x", role: "STUDENT", accountStatus: "ACTIVE" });
      return Student.create({ user: user._id, studentId, studentType, major: "CS", gpa: 2, currentSemester: 5,
        academicStanding: "GOOD_ACADEMIC_STANDING", studyGroup: "1" });
    };
    const normal3 = await Student.findOne({ studentId: "61-00003" }).lean();
    const normal4 = await person("61-00004", "Normal Four", "NORMAL");
    const normal5 = await person("61-00005", "Normal Five", "NORMAL");
    const advising6 = await person("61-00006", "Advising Six", "ADVISING");
    for (const student of [normal3, normal4, normal5]) {
      await Schedule.create({ student: student._id, academicTerm: f.term._id, scheduleType: "STANDARD",
        standardScheduleTemplate: template._id, status: "PROCESSED", registeredCreditHours: 0, entries: [] });
    }
    const snapshot = [{ course: f.courses.cA._id, courseCode: "CSEN 501", courseName: "Course", courseOffering: f.offerings.offA._id,
      lectureGroupNumber: 1, creditHours: 2 }];
    const swap = (requester, fields) => WholeScheduleSwapRequest.create({ requester, academicTerm: f.term._id,
      currentTemplate: template._id, currentGroupNumber: 1, desiredGroupNumbers: [2, 3], currentScheduleSnapshot: snapshot, ...fields });
    await swap(normal3._id, { status: "OPEN" });
    const resultingSnapshot = snapshot.map(entry => ({ ...entry, lectureGroupNumber: 2 }));
    const resultingTemplate = await StandardScheduleTemplate.create({ academicTerm: f.term._id, major: "CS", semester: 5,
      studyGroup: "2", groupNumber: 2, registeredCreditHours: 2, publicationStatus: "PUBLISHED", courses: resultingSnapshot });
    await swap(normal4._id, { status: "COMPLETED", completedByStudent: normal5._id,
      resultingGroupNumber: 2, resultingTemplate: resultingTemplate._id, resultingScheduleSnapshot: resultingSnapshot, completedAt: new Date() });
    await swap(normal4._id, { status: "WITHDRAWN" });
    await Schedule.create({ student: advising6._id, academicTerm: f.term._id, scheduleType: "ADVISING",
      status: "DRAFT", registeredCreditHours: 0, entries: [] });
    const advisor = await Advisor.findOne({ user: f.viewers.advisor.id }).lean();
    const extraHours = (student, fields) => ExtraHoursRequest.create({
      student, requestingAdvisor: advisor._id, academicTerm: f.term._id,
      requestedItems: [{ course: f.courses.cX._id, requestedHours: 2, pricingCategory: "NEW_COURSE", pricePerHour: 800, subtotal: 1600 }],
      totalRequestedHours: 2, standardCreditHourAllowance: 18, bachelorProjectCompanion: false, totalAllowedCreditHours: 20,
      totalCost: 1600, eligibilitySnapshot: { probationStudent: false, graduatingWithinOneYear: false, currentCreditHours: 18,
        resultingCreditHours: 20, maximumCreditHours: 21, eligible: true },
      requestStatus: "OPEN", decisionStatus: "PENDING", settlementStatus: "NONE", ...fields });
    await createSlotChangeRequest(f.viewers.student1, lectureRequestBody(f));
    await MandatoryCourseRemovalRequest.create({ student: f.students.s2._id, advisor: advisor._id, course: f.courses.cA._id,
      reasonType: "OTHER", reason: "Test", status: "PENDING" });
    await extraHours(f.students.s2._id, {});
    await extraHours(advising6._id, { decisionStatus: "APPROVED", settlementStatus: "AWAITING_PAYMENT_CHOICE",
      decidedBy: f.viewers.coordinator.id, decidedAt: new Date() });
    await extraHours(advising6._id, { decisionStatus: "REJECTED", decidedBy: f.viewers.coordinator.id, decidedAt: new Date() });
    return { normal3, normal4, normal5, advising6 };
  };

  try {
    f = await seed();
    ids = await extend();

    await test("only Coordinators can open the dashboard; it takes no query parameters", async () => {
      assert.equal((await get(f.viewers.coordinator)).status, 200);
      for (const viewer of [f.viewers.advisor, f.viewers.admin, f.viewers.student1]) {
        assert.equal((await get(viewer)).status, 403);
      }
      assert.equal((await get(null)).status, 401);
      assert.equal((await get(f.viewers.coordinator, `${URL}?status=PROCESSED`)).status, 400);
    });

    await test("every student appears with the same derived status and blocking step as the student list (Req 6)", async () => {
      const body = await dashboard();
      const directory = await listStudents();
      assert.equal(body.students.length, directory.students.length);
      assert.equal(body.students.length, 6);
      for (const student of directory.students) {
        const item = row(body, student.studentId);
        assert.deepEqual(item.workflow, student.workflow, student.studentId);
        assert.deepEqual(item.advisor, student.advisor);
      }
      assert.equal(body.academicTerm.id, String(f.term._id));
    });

    await test("each student's requests awaiting action are listed with who must act", async () => {
      const body = await dashboard();
      const types = (studentId) => row(body, studentId).requestsAwaitingAction.map((item) => `${item.type}:${item.count}:${item.waitingOn}`).sort();
      assert.deepEqual(types("61-00001"), ["SLOT_CHANGE:1:ADVISOR"]);
      assert.deepEqual(types("61-00002"), ["EXTRA_HOURS_APPROVAL:1:COORDINATOR", "MANDATORY_REMOVAL:1:COORDINATOR"]);
      assert.deepEqual(types("61-00003"), ["GROUP_SWAP_OPEN:1:STUDENT"]);
      assert.deepEqual(types("61-00004"), [], "completed and withdrawn swaps await nothing");
      assert.deepEqual(types("61-00006"), ["PAYMENT_CHOICE:1:STUDENT"]);
      assert.equal(row(body, "61-00001").workflow.label, "Change Request Pending");
      assert.match(row(body, "61-00001").workflow.blockingStep, /slot-change/);
      assert.equal(row(body, "61-00003").workflow.label, "Swap Request Open");
      assert.equal(row(body, "61-00004").workflow.label, "Swap Withdrawn", "latest swap action");
      assert.equal(row(body, "61-00005").workflow.label, "Swap Completed");
      assert.equal(row(body, "61-00006").workflow.label, "Awaiting Payment Choice");
      assert.equal(row(body, "61-00004").hasPendingWork, false);
      assert.equal(row(body, "61-00003").hasPendingWork, true);
    });

    await test("grouped by student type with status counts, including open and completed swaps", async () => {
      const { groups } = await dashboard();
      const normal = group(groups.byStudentType, "NORMAL");
      const advising = group(groups.byStudentType, "ADVISING");
      assert.equal(normal.studentCount, 3);
      assert.equal(advising.studentCount, 3);
      assert.equal(normal.statusCounts["Swap Request Open"], 1);
      assert.equal(normal.statusCounts["Swap Completed"], 1, "the student who completed it");
      assert.equal(normal.statusCounts["Swap Withdrawn"], 1, "the requester later withdrew a newer swap");
      assert.equal(advising.requestsAwaitingAction, 4);
      assert.equal(normal.requestsAwaitingAction, 1);
    });

    await test("grouped by request type, oldest first, with details", async () => {
      const { groups, students } = await dashboard();
      const byKey = Object.fromEntries(groups.byRequestType.map((item) => [item.key, item]));
      assert.deepEqual(Object.fromEntries(Object.entries(byKey).map(([key, item]) => [key, item.count])), {
        GROUP_SWAP_OPEN: 1, GROUP_SWAP_COMPLETED: 1, SLOT_CHANGE: 1, MANDATORY_REMOVAL: 1, EXTRA_HOURS_APPROVAL: 1, PAYMENT_CHOICE: 1,
      });
      assert.equal(byKey.GROUP_SWAP_COMPLETED.awaitingAction, false);
      assert.equal(byKey.SLOT_CHANGE.waitingOn, "ADVISOR");
      assert.match(byKey.SLOT_CHANGE.requests[0].detail, /CSEN ?501 lecture group 1/);
      assert.equal(byKey.GROUP_SWAP_OPEN.requests[0].detail, "From group 1 to group 2 or 3");
      assert.equal(byKey.GROUP_SWAP_COMPLETED.requests[0].detail, "Group 1 swapped to group 2");
      assert.equal(byKey.PAYMENT_CHOICE.requests[0].detail, "2 extra hours · EGP 1600");
      const studentOf = (key) => students.find((item) => item.id === byKey[key].requests[0].studentRowId).studentId;
      assert.equal(studentOf("MANDATORY_REMOVAL"), "61-00002");
      assert.equal(studentOf("PAYMENT_CHOICE"), "61-00006");
    });

    await test("grouped by Advisor for advising students, with the unassigned group last", async () => {
      const { groups } = await dashboard();
      assert.deepEqual(groups.byAdvisor.map((item) => item.label), ["Assigned Advisor", "No assigned Advisor"]);
      const assigned = groups.byAdvisor[0];
      assert.equal(assigned.studentCount, 2);
      assert.equal(assigned.requestsAwaitingAction, 3);
      assert.equal(assigned.advisor.email, "advisor4@guc.edu.eg");
      assert.equal(groups.byAdvisor[1].studentCount, 1);
      const advisingIds = groups.byAdvisor.flatMap((item) => item.studentIds);
      assert.equal(advisingIds.length, 3, "normal students are not grouped by Advisor");
    });

    await test("summary counts students with pending work and who it is waiting on", async () => {
      const { summary } = await dashboard();
      assert.equal(summary.studentCount, 6);
      assert.equal(summary.requestsAwaitingAction, 5);
      assert.equal(summary.waitingOn.STUDENT >= 2, true);
      assert.equal(summary.withPendingWork, 4);
    });

    await test("all advising states appear as derived: draft, review, change request, approval, settlement, processing", async () => {
      const labels = new Set();
      const statuses = ["DRAFT", "READY_FOR_STUDENT_REVIEW", "DEFERRED_TO_NEXT_INSTALLMENT", "READY_TO_PROCESS", "PROCESSED", "REOPENED"];
      await SlotChangeRequest.updateMany({}, { $set: { status: "REJECTED" } });
      await MandatoryCourseRemovalRequest.updateMany({}, { $set: { status: "REJECTED", responseNote: "x",
        decidedBy: f.viewers.coordinator.id, decidedAt: new Date() } });
      await ExtraHoursRequest.updateMany({}, { $set: { requestStatus: "WITHDRAWN" } });
      for (const status of statuses) {
        await Schedule.updateOne({ _id: f.schedules.sch1._id }, { $set: { status } });
        labels.add(row(await dashboard(), "61-00001").workflow.label);
      }
      assert.deepEqual([...labels], ["Draft", "Ready For Student Review", "Deferred To Next Installment",
        "Ready To Process", "Processed", "Reopened"]);
      await Schedule.updateOne({ _id: f.schedules.sch1._id }, { $set: { status: "READY_FOR_STUDENT_REVIEW" } });
      await createSlotChangeRequest(f.viewers.student1, lectureRequestBody(f));
      assert.equal(row(await dashboard(), "61-00001").workflow.label, "Change Request Pending");
      await ExtraHoursRequest.updateOne({ student: f.students.s2._id }, { $set: { requestStatus: "OPEN", decisionStatus: "PENDING" } });
      assert.equal(row(await dashboard(), "61-00002").workflow.label, "Pending Approval");
    });

    await test("statuses follow recorded actions only: resolving a request updates the dashboard", async () => {
      const before = row(await dashboard(), "61-00001");
      assert.equal(before.requestsAwaitingAction[0].type, "SLOT_CHANGE");
      await SlotChangeRequest.updateMany({ status: "PENDING" }, { $set: { status: "WITHDRAWN", withdrawnAt: new Date() } });
      const after = row(await dashboard(), "61-00001");
      assert.deepEqual(after.requestsAwaitingAction, []);
      assert.equal(after.workflow.label, "Ready For Student Review");
    });

    await test("the dashboard is read-only and offers no way to overwrite a status", async () => {
      const snapshot = async () => JSON.stringify(await Promise.all([Schedule.find().sort({ _id: 1 }).lean(),
        SlotChangeRequest.find().sort({ _id: 1 }).lean(), WholeScheduleSwapRequest.find().sort({ _id: 1 }).lean()]));
      const before = await snapshot();
      await dashboard();
      assert.equal(await snapshot(), before);
      for (const method of ["post", "put", "patch", "delete"]) {
        const res = await request(app)[method](URL).set("Authorization", bearer(f.viewers.advisor)).send({ status: "PROCESSED" });
        assert.equal(res.status, 404, method);
      }
    });

    await test("slot-change requests on an old term's schedule are not shown as current work", async () => {
      await Schedule.updateOne({ _id: f.schedules.sch2._id }, { $set: { status: "READY_FOR_STUDENT_REVIEW" } });
      const { request: pending } = await createSlotChangeRequest(f.viewers.student2, lectureRequestBody(f));
      await SlotChangeRequest.updateOne({ _id: pending.id }, { $set: { schedule: f.schedules.sch1._id.constructor.createFromTime(1) } });
      const body = await dashboard();
      assert.equal(group(body.groups.byRequestType, "SLOT_CHANGE").count, 0);
      assert.equal(ids.advising6.studentId, "61-00006");
    });
  } finally {
    await stopDb();
    finish();
  }
})();
