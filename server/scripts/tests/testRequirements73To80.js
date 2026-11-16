// Functional checks for list requirements 72-80 (detailed clauses E73-E81).
// The shared helper starts a disposable local MongoDB replica set.
const assert = require('node:assert/strict');
const request = require('supertest');
const mongoose = require('mongoose');
const { startDb, stopDb, buildApp, bearer, seed, counts, createRunner, models } = require('./helpers/slotChangeTestDb');

const { Schedule, CourseOffering, AcademicTerm } = models;
const AcademicRecord = require('../../src/models/AcademicRecord');
const Notification = require('../../src/models/Notification');
const studentId = '61-00001';
const base = `/api/advising-students/${studentId}`;

(async () => {
  const { test, finish } = createRunner('Requirements 73-80');
  await startDb();
  const app = buildApp();
  const call = (method, path, viewer, body) => {
    const operation = request(app)[method](path);
    if (viewer) operation.set('Authorization', bearer(viewer));
    return body === undefined ? operation : operation.send(body);
  };
  const body = (f, version, extra = {}) => ({ academicTerm: String(f.term._id), version, ...extra });
  const schedule = (f) => Schedule.findById(f.schedules.sch1._id).lean();
  const slots = (f, course = f.courses.cA) => `${base}/draft-schedule/courses/${course._id}/slots`;
  const readiness = `${base}/schedule/review-readiness`;
  const ready = `${base}/schedule/ready-for-review`;
  const seedDraft = async () => {
    const f = await seed({ scheduleStatus: 'DRAFT' });
    for (const [key, lectureGroups] of [['offA', 4], ['offB', 1], ['offT', 2], ['offM', 2], ['offX', 1]]) {
      await CourseOffering.updateOne({ _id: f.offerings[key]._id }, { $set: {
        instructors: [{ fullName: 'Test Instructor', email: 'test.instructor@guc.edu.eg', role: 'DOCTOR' }],
        eligibleGroups: Array.from({ length: lectureGroups }, (_, index) =>
          ({ major: 'CS', semester: 5, studyGroup: String(index + 1) }))
      } }, { runValidators: true });
    }
    await Schedule.updateMany({ scheduleType: 'ADVISING' }, { $set: {
      'entries.0.creditHours': f.courses.cA.creditHours,
      'entries.1.creditHours': f.courses.cB.creditHours,
      'entries.2.creditHours': f.courses.cT.creditHours,
      'entries.3.creditHours': f.courses.cM.creditHours,
      registeredCreditHours: [f.courses.cA, f.courses.cB, f.courses.cT, f.courses.cM]
        .reduce((sum, course) => sum + course.creditHours, 0),
    } }, { runValidators: true });
    return f;
  };

  try {
    await test('credit summary is tied to the saved draft and includes selected, allowed, extra and remaining', async () => {
      const f = await seedDraft();
      const result = await call('get', `${base}/eligible-courses?academicTerm=${f.term._id}`, f.viewers.advisor);
      assert.equal(result.status, 200, JSON.stringify(result.body));
      const summary = result.body.creditHourSummary;
      assert.equal(summary.draftVersion, f.schedules.sch1.version);
      assert.equal(summary.selected, (await schedule(f)).registeredCreditHours);
      for (const field of ['allowed', 'extra', 'remaining']) assert.ok(Number.isFinite(summary[field]), field);
      assert.equal(summary.remaining, summary.allowed + summary.extra - summary.selected);
    });

    await test('an incomplete draft survives a reload and is hidden from the student', async () => {
      const f = await seedDraft();
      const before = await schedule(f);
      const staff = await call('get', `${base}`, f.viewers.coordinator);
      assert.equal(staff.status, 200, JSON.stringify(staff.body));
      assert.equal((await schedule(f)).version, before.version);
      const student = await call('get', '/api/schedules/me/current', f.viewers.student1);
      assert.notEqual(student.body.status, 'DRAFT');
    });

    await test('selected course slots show available groups and live remaining capacities', async () => {
      const f = await seedDraft();
      const path = `${base}/eligible-courses/${f.offerings.offA._id}/slots?academicTerm=${f.term._id}`;
      const result = await call('get', path, f.viewers.advisor);
      assert.equal(result.status, 200, JSON.stringify(result.body));
      assert.equal(result.body.groups.find((group) => group.groupNumber === 2).remainingCapacity, 1);
      assert.equal((await call('get', path, f.viewers.student1)).status, 403);
      assert.equal((await call('get', path, f.viewers.admin)).status, 403);
    });

    await test('first slot assignment reserves one seat and rejects invalid or unauthorized requests', async () => {
      const f = await seedDraft();
      const current = await schedule(f);
      await Schedule.updateOne({ _id: current._id }, { $set: {
        entries: [...current.entries, { course: f.courses.cX._id, courseOffering: f.offerings.offX._id,
          creditHours: f.courses.cX.creditHours }],
        registeredCreditHours: current.registeredCreditHours + f.courses.cX.creditHours,
      } }, { runValidators: true });
      const path = slots(f, f.courses.cX);
      const selected = body(f, current.version, { lectureGroupNumber: 1 });
      assert.equal((await call('patch', path, null, selected)).status, 401);
      assert.equal((await call('patch', path, f.viewers.student1, selected)).status, 403);
      assert.equal((await call('patch', path, f.viewers.admin, selected)).status, 403);
      assert.equal((await call('patch', path, f.viewers.advisor, body(f, current.version,
        { lectureGroupNumber: 0 }))).status, 400);
      assert.equal((await call('patch', path, f.viewers.advisor, { ...selected, status: 'PROCESSED' })).status, 400);
      assert.equal((await call('patch', `${base}/draft-schedule/courses/${new mongoose.Types.ObjectId()}/slots`,
        f.viewers.advisor, selected)).status, 404);
      const assigned = await call('patch', path, f.viewers.advisor, selected);
      assert.equal(assigned.status, 200, JSON.stringify(assigned.body));
      assert.equal((await schedule(f)).entries.at(-1).lectureGroupNumber, 1);
      assert.deepEqual(await counts(f.offerings.offX._id, 'LECTURE', 1), [6]);
    });

    await test('slot change reserves the new seat, releases the old and rejects stale or full choices', async () => {
      const f = await seedDraft();
      const version = (await schedule(f)).version;
      const path = slots(f);
      const changed = await call('patch', path, f.viewers.coordinator, body(f, version, { lectureGroupNumber: 2 }));
      assert.equal(changed.status, 200, JSON.stringify(changed.body));
      assert.equal((await schedule(f)).entries[0].lectureGroupNumber, 2);
      assert.deepEqual(await counts(f.offerings.offA._id, 'LECTURE', 1), [4]);
      assert.deepEqual(await counts(f.offerings.offA._id, 'LECTURE', 2), [10]);
      assert.equal((await call('patch', path, f.viewers.coordinator, body(f, version, { lectureGroupNumber: 1 }))).status, 409);
      const next = (await schedule(f)).version;
      assert.equal((await call('patch', path, f.viewers.coordinator, body(f, next, { lectureGroupNumber: 3 }))).status, 409);
      assert.equal((await schedule(f)).version, next);
    });

    await test('an advising draft can assign a tutorial from another lecture group', async () => {
      const f = await seedDraft();
      await CourseOffering.updateOne({ _id: f.offerings.offT._id }, { $set: {
        'groups.2.maximumCapacity': 5, 'groups.3.maximumCapacity': 5,
      } }, { runValidators: true });
      const version = (await schedule(f)).version;
      const changed = await call('patch', slots(f, f.courses.cT), f.viewers.coordinator,
        body(f, version, { tutorialGroupNumber: 3 }));
      assert.equal(changed.status, 200, JSON.stringify(changed.body));
      const entry = (await schedule(f)).entries.find((item) => String(item.course) === String(f.courses.cT._id));
      assert.equal(entry.lectureGroupNumber, 1);
      assert.equal(entry.tutorialGroupNumber, 3);
      assert.deepEqual(await counts(f.offerings.offT._id, 'TUTORIAL', 1), [4]);
      assert.deepEqual(await counts(f.offerings.offT._id, 'TUTORIAL', 3), [6]);
      const preview = await call('get', readiness, f.viewers.coordinator);
      assert.equal(preview.status, 200);
      assert.equal(preview.body.validationIssues.some((issue) => issue.type === 'SLOT_PAIRING'), false);
    });

    await test('removing one assigned slot releases its seat and leaves other components intact', async () => {
      const f = await seedDraft();
      const version = (await schedule(f)).version;
      const path = `${slots(f, f.courses.cT)}/TUTORIAL`;
      const removed = await call('delete', path, f.viewers.advisor, body(f, version));
      assert.equal(removed.status, 200, JSON.stringify(removed.body));
      const saved = await schedule(f);
      const entry = saved.entries.find((item) => String(item.course) === String(f.courses.cT._id));
      assert.equal(entry.tutorialGroupNumber, undefined);
      assert.equal(entry.lectureGroupNumber, 1);
      assert.deepEqual(await counts(f.offerings.offT._id, 'TUTORIAL', 1), [4]);
      assert.equal((await call('delete', path, f.viewers.advisor, body(f, version))).status, 409);
    });

    await test('two students cannot reserve the same last seat', async () => {
      const f = await seedDraft();
      const firstVersion = (await schedule(f)).version;
      const secondVersion = (await Schedule.findById(f.schedules.sch2._id).lean()).version;
      const otherPath = `/api/advising-students/61-00002/draft-schedule/courses/${f.courses.cA._id}/slots`;
      const results = await Promise.all([
        call('patch', slots(f), f.viewers.advisor, body(f, firstVersion, { lectureGroupNumber: 2 })),
        call('patch', otherPath, f.viewers.coordinator, body(f, secondVersion, { lectureGroupNumber: 2 })),
      ]);
      assert.equal(results.filter((result) => result.status === 200).length, 1, JSON.stringify(results.map((r) => r.body)));
      assert.equal(results.filter((result) => result.status === 409).length, 1, JSON.stringify(results.map((r) => r.body)));
      assert.deepEqual(await counts(f.offerings.offA._id, 'LECTURE', 2), [10]);
      const selected = await Schedule.countDocuments({ _id: { $in: [f.schedules.sch1._id, f.schedules.sch2._id] },
        'entries.lectureGroupNumber': 2 });
      assert.equal(selected, 1);
    });

    await test('readiness preview lists issues and refuses to expose an incomplete draft', async () => {
      const f = await seedDraft();
      const before = await schedule(f);
      const preview = await call('get', readiness, f.viewers.coordinator);
      assert.equal(preview.status, 200, JSON.stringify(preview.body));
      assert.equal(preview.body.canMarkReady, false);
      assert.ok(preview.body.validationIssues.length > 0);
      assert.equal((await schedule(f)).version, before.version);
      const denied = await call('post', ready, f.viewers.coordinator, body(f, before.version));
      assert.equal(denied.status, 409, JSON.stringify(denied.body));
      assert.equal((await schedule(f)).status, 'DRAFT');
      assert.equal((await call('get', readiness, f.viewers.student1)).status, 403);
    });

    await test('readiness reports missing slots, unpublished offerings, timetable clashes and capacity defects', async () => {
      const scenarios = [
        ['MISSING_SLOT', async (f) => Schedule.updateOne({ _id: f.schedules.sch1._id },
          { $unset: { 'entries.2.tutorialGroupNumber': '' } }, { runValidators: true })],
        ['UNPUBLISHED_OFFERING', async (f) => CourseOffering.updateOne({ _id: f.offerings.offA._id },
          { $set: { publicationStatus: 'DRAFT' } }, { runValidators: true })],
        ['CLASH', async (f) => CourseOffering.updateOne({ _id: f.offerings.offB._id },
          { $set: { 'groups.0.day': 'MONDAY' } }, { runValidators: true })],
        ['CAPACITY', async (f) => CourseOffering.collection.updateOne({ _id: f.offerings.offA._id },
          { $set: { 'groups.0.assignedStudentCount': 11 } })],
      ];
      for (const [type, change] of scenarios) {
        const f = await seedDraft();
        await change(f);
        const result = await call('get', readiness, f.viewers.advisor);
        assert.equal(result.status, 200, JSON.stringify(result.body));
        assert.ok(result.body.validationIssues.some((issue) => issue.type === type),
          `${type}: ${JSON.stringify(result.body.validationIssues)}`);
        assert.equal(result.body.canMarkReady, false);
      }
    });

    await test('readiness reports missing mandatory, unmet prerequisite and invalid credit totals', async () => {
      const mandatory = await seedDraft();
      const previous = await AcademicTerm.create({ academicYear: '2025/2026', season: 'WINTER',
        termStartDate: new Date('2025-01-01'), termEndDate: new Date('2025-04-01'),
        teachingStartDate: new Date('2025-01-10'), teachingEndDate: new Date('2025-03-25'),
        registrationStartDate: new Date('2024-12-01'), registrationEndDate: new Date('2024-12-31'),
        advisingStartDate: new Date('2024-12-01'), advisingDeadline: new Date('2024-12-31'),
        wholeScheduleSwapDeadline: new Date('2025-02-01') });
      await AcademicRecord.create({ student: mandatory.students.s1._id, course: mandatory.courses.cX._id,
        academicTerm: previous._id, status: 'FAILED', grade: 'F', creditHours: mandatory.courses.cX.creditHours });
      let result = await call('get', readiness, mandatory.viewers.advisor);
      assert.equal(result.status, 200, JSON.stringify(result.body));
      assert.ok(result.body.validationIssues.some((issue) => issue.type === 'MANDATORY_COURSE_MISSING'),
        JSON.stringify(result.body.validationIssues));

      const prerequisite = await seedDraft();
      await models.Course.updateOne({ _id: prerequisite.courses.cA._id },
        { $set: { prerequisites: [prerequisite.courses.cX._id] } }, { runValidators: true });
      result = await call('get', readiness, prerequisite.viewers.advisor);
      assert.equal(result.status, 200, JSON.stringify(result.body));
      assert.ok(result.body.validationIssues.some((issue) => issue.type === 'INELIGIBLE_COURSE'),
        JSON.stringify(result.body.validationIssues));

      const credit = await seedDraft();
      await Schedule.updateOne({ _id: credit.schedules.sch1._id },
        { $set: { registeredCreditHours: 30 } }, { runValidators: true });
      result = await call('get', readiness, credit.viewers.advisor);
      assert.equal(result.status, 200, JSON.stringify(result.body));
      assert.ok(result.body.validationIssues.some((issue) => issue.type === 'CREDIT_HOURS'),
        JSON.stringify(result.body.validationIssues));
    });

    await test('a complete valid draft becomes Ready for Student Review and is visible to the student', async () => {
      const f = await seedDraft();
      await Schedule.updateOne({ _id: f.schedules.sch1._id }, { $set: {
        entries: [{ course: f.courses.cA._id, courseOffering: f.offerings.offA._id,
          lectureGroupNumber: 1, creditHours: f.courses.cA.creditHours }],
        registeredCreditHours: f.courses.cA.creditHours,
      } }, { runValidators: true });
      const current = await schedule(f);
      const preview = await call('get', readiness, f.viewers.advisor);
      assert.equal(preview.status, 200, JSON.stringify(preview.body));
      assert.equal(preview.body.canMarkReady, true, JSON.stringify(preview.body));
      assert.equal((await call('post', ready, null, body(f, current.version))).status, 401);
      assert.equal((await call('post', ready, f.viewers.student1, body(f, current.version))).status, 403);
      assert.equal((await call('post', ready, f.viewers.admin, body(f, current.version))).status, 403);
      assert.equal((await call('post', ready, f.viewers.advisor, { ...body(f, current.version), status: 'PROCESSED' })).status, 400);
      assert.equal((await call('post', ready, f.viewers.advisor, body(f, current.version + 1))).status, 409);
      assert.equal((await schedule(f)).status, 'DRAFT');
      const result = await call('post', ready, f.viewers.advisor, body(f, current.version));
      assert.equal(result.status, 200, JSON.stringify(result.body));
      const saved = await schedule(f);
      assert.equal(saved.status, 'READY_FOR_STUDENT_REVIEW');
      assert.equal(saved.version, current.version + 1);
      assert.ok(saved.readyForStudentReviewAt);
      const student = await call('get', '/api/schedules/me/current', f.viewers.student1);
      assert.equal(student.status, 200, JSON.stringify(student.body));
      assert.equal(student.body.status, 'READY_FOR_STUDENT_REVIEW');
      assert.equal((await call('post', ready, f.viewers.advisor, body(f, current.version))).status, 409);
      assert.equal((await call('patch', slots(f), f.viewers.advisor,
        body(f, saved.version, { lectureGroupNumber: 2 }))).status, 409);
      assert.equal(await Notification.countDocuments({ recipient: f.students.s1.user,
        type: 'ADVISING_SCHEDULE_REVIEW' }), 1);
    });
  } finally {
    await stopDb();
    finish();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
