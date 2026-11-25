const assert = require('node:assert/strict');
const request = require('supertest');
const mongoose = require('mongoose');
const { startDb, stopDb, seed, buildApp, bearer } = require('./helpers/bachelorStudentDetailsFixtures');
const Student = require('../../src/models/Student');
const User = require('../../src/models/User');
const Course = require('../../src/models/Course');
const CourseOffering = require('../../src/models/CourseOffering');
const Schedule = require('../../src/models/Schedule');
const Template = require('../../src/models/StandardScheduleTemplate');
const Swap = require('../../src/models/WholeScheduleSwapRequest');
const Activity = require('../../src/models/ScheduleActivity');
const Notification = require('../../src/models/Notification');
const { getStudentSchedule, getStudentCourseDetails, getEligibleSwapGroups, getMySwapRequests, getProcessedScheduleForDownload, createSwapRequest, completeSwapRequest } = require('../../src/services/scheduleService');
let passed = 0;
const check = async (name, fn) => { await fn(); console.log(`PASS ${name}`); passed++; };
(async () => {
  await startDb();
  let httpServer;
  try {
    const f = await seed();
    await Template.syncIndexes();
    const app = buildApp();
    const actor = f.viewers.coordinator;
    const api = (method, url, body, viewer = actor) => {
      const call = request(app)[method](url);
      if (viewer) call.set('Authorization', bearer(viewer));
      return body === undefined ? call : call.send(body);
    };
    const course = await Course.create({ code: 'TEST 501', name: 'Template test', courseType: 'CORE', majors: ['CS', 'DMET'],
      recommendedSemester: 5, majorSemesters: [{ major: 'DMET', semester: 7 }], lectureHours: 2, creditHours: 2 });
    const offering = await CourseOffering.create({ course: course._id, academicTerm: f.term._id, publicationStatus: 'PUBLISHED',
      eligibleGroups: ['CS', 'DMET'].flatMap(major => [1, 2, 3].map(group => ({ major, semester: major === 'CS' ? 5 : 7, studyGroup: String(group) }))),
      groups: ['CS', 'DMET'].flatMap(major => [1, 2, 3].map(groupNumber => ({ type: 'LECTURE', major, groupNumber,
        day: major === 'CS' ? 'MONDAY' : 'TUESDAY', startTime: '08:15', endTime: '09:45', room: `H${groupNumber + (major === 'CS' ? 0 : 10)}`,
        maximumCapacity: groupNumber === 3 ? 1 : 10, assignedStudentCount: 0 }))) });
    const body = (major = 'CS', groupNumber = 1) => ({ academicTerm: String(f.term._id), major, semester: major === 'CS' ? 5 : 7,
      groupNumber, publicationStatus: 'PUBLISHED', name: 'Template test', courses: [{ courseOffering: String(offering._id), lectureGroupNumber: groupNumber }] });
    const created = await api('post', '/api/standard-schedules', body());
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const id = created.body.template._id;
    const url = `/api/standard-schedules/${id}`;
    const normal = await Student.findOne({ user: f.viewers.normal.id });
    const otherUser = await User.create({ username: 'template-normal', fullName: 'Template Student', email: 'template@student.guc.edu.eg', passwordHash: 'test', role: 'STUDENT' });
    const other = await Student.create({ user: otherUser._id, studentId: '88-00001', studentType: 'NORMAL', major: 'CS', currentSemester: 5, gpa: 2, academicStanding: 'GOOD_ACADEMIC_STANDING' });
    for (const student of [normal, other]) {
      const assigned = await api('put', `/api/coordinator/students/${student.studentId}/standard-schedule`, { templateId: id });
      assert.equal(assigned.status, 200, JSON.stringify(assigned.body));
    }
    await check('authorization and Joi reject unauthorized, malformed and unknown fields', async () => {
      assert.equal((await api('put', url, body(), null)).status, 401);
      assert.equal((await api('put', url, body(), f.viewers.admin)).status, 403);
      assert.equal((await api('put', url, body(), f.viewers.normal)).status, 403);
      for (const data of [{ ...body(), semester: 11 }, { ...body(), confirmAssignedSchedules: 'true' }, { ...body(), studentType: 'NORMAL' }, { ...body(), courses: [{ courseOffering: 'bad' }] }]) {
        assert.equal((await api('put', url, data)).status, 400);
      }
      assert.equal((await api('put', '/api/standard-schedules/bad', body())).status, 400);
    });
    await check('assigned updates require explicit confirmation without writes', async () => {
      const res = await api('put', url, body('DMET'));
      assert.equal(res.status, 409); assert.equal(res.body.assignedStudentsCount, 2);
      assert.equal((await Template.findById(id)).major, 'CS');
    });
    const before = await Schedule.findOne({ student: normal._id }).lean();
    const snapshot = before.entries.map(entry => ({ ...entry, courseCode: course.code, courseName: course.name }));
    const swap = await Swap.create({ requester: normal._id, academicTerm: f.term._id, currentTemplate: id,
      currentGroupNumber: 1, desiredGroupNumbers: [2], currentScheduleSnapshot: snapshot,
      desiredScheduleSnapshots: [{ template: id, groupNumber: 2, entries: snapshot }] });
    await check('cohort edit propagates to every schedule, counts, history and notifications without changing profiles', async () => {
      const res = await api('put', url, { ...body('DMET'), confirmAssignedSchedules: true });
      assert.equal(res.status, 200, JSON.stringify(res.body));
      for (const student of [normal, other]) {
        const schedule = await Schedule.findOne({ student: student._id });
        assert.equal(schedule.version, 2); assert.equal(schedule.status, 'PROCESSED'); assert.equal(schedule.registeredCreditHours, 2);
        const profile = await Student.findById(student._id);
        assert.equal(profile.major, 'CS'); assert.equal(profile.currentSemester, 5);
        assert.equal(await Activity.countDocuments({ schedule: schedule._id, scheduleVersion: 2 }), 1);
      }
      const saved = await CourseOffering.findById(offering._id);
      assert.equal(saved.groups.find(g => g.major === 'CS' && g.groupNumber === 1).assignedStudentCount, 0);
      assert.equal(saved.groups.find(g => g.major === 'DMET' && g.groupNumber === 1).assignedStudentCount, 2);
      assert.ok(await Notification.countDocuments({ type: 'STANDARD_SCHEDULE_TEMPLATE_UPDATED' }) >= 2);
    });
    await check('weekly display, course details and download use template major', async () => {
      const weekly = await getStudentSchedule(f.viewers.normal);
      assert.ok(JSON.stringify(weekly).includes('H11'));
      assert.ok(!JSON.stringify(weekly).includes('H1"'));
      const details = await getStudentCourseDetails(f.viewers.normal, String(course._id));
      assert.ok(JSON.stringify(details).includes('H11'));
      const download = await getProcessedScheduleForDownload(f.viewers.normal);
      assert.ok(JSON.stringify(download).includes('H11'));
    });
    await check('stale swaps expire permanently even before the deadline', async () => {
      await getMySwapRequests(f.viewers.normal);
      const saved = await Swap.findById(swap._id);
      assert.equal(saved.status, 'EXPIRED'); assert.ok(saved.invalidatedAt);
      assert.equal(saved.currentScheduleSnapshot[0].groupMajor, 'CS');
    });
    await check('new assignment still rejects cohort mismatch', async () => {
      const res = await api('put', `/api/coordinator/students/${normal.studentId}/standard-schedule`, { templateId: id });
      assert.equal(res.status, 400);
    });
    await check('capacity failure rolls back template, every schedule, profiles, counts and audit', async () => {
      const oldTemplate = await Template.findById(id).lean();
      const count = await Activity.countDocuments();
      const res = await api('put', url, { ...body('DMET', 3), confirmAssignedSchedules: true });
      assert.equal(res.status, 409, JSON.stringify(res.body));
      assert.equal((await Template.findById(id)).groupNumber, oldTemplate.groupNumber);
      assert.equal(await Activity.countDocuments(), count);
      assert.equal((await Schedule.findOne({ student: normal._id })).version, 2);
      assert.equal((await Student.findById(normal._id)).studyGroup, '1');
      assert.equal((await CourseOffering.findById(offering._id)).groups.find(g => g.major === 'DMET' && g.groupNumber === 3).assignedStudentCount, 0);
    });
    await check('group updates move seats and profiles without altering advising schedules', async () => {
      const res = await api('put', url, { ...body('DMET', 2), confirmAssignedSchedules: true });
      assert.equal(res.status, 200, JSON.stringify(res.body));
      assert.equal((await Student.findById(normal._id)).studyGroup, '2');
      assert.equal((await Schedule.findOne({ student: normal._id })).entries[0].lectureGroupNumber, 2);
      assert.equal((await Schedule.findById(f.schedules.sch1._id)).status, 'READY_FOR_STUDENT_REVIEW');
    });
    await check('assigned templates cannot move term or become drafts; invalid references fail', async () => {
      for (const data of [{ ...body('DMET', 2), publicationStatus: 'DRAFT' }, { ...body('DMET', 2), academicTerm: String(new mongoose.Types.ObjectId()) }]) {
        assert.equal((await api('put', url, { ...data, confirmAssignedSchedules: true })).status, 409);
      }
      const missing = { ...body('DMET', 2), courses: [{ courseOffering: String(new mongoose.Types.ObjectId()), lectureGroupNumber: 2 }], confirmAssignedSchedules: true };
      assert.equal((await api('put', url, missing)).status, 404);
    });
    await check('matching assignments and swaps remain usable after a cohort edit', async () => {
      const candidateUser = await User.create({ username: 'dmet-normal', fullName: 'DMET Student', email: 'dmet.normal@student.guc.edu.eg', passwordHash: 'test', role: 'STUDENT' });
      const candidate = await Student.create({ user: candidateUser._id, studentId: '88-00002', studentType: 'NORMAL', major: 'DMET', currentSemester: 7, gpa: 2, academicStanding: 'GOOD_ACADEMIC_STANDING' });
      const destination = await api('post', '/api/standard-schedules', body('DMET', 1));
      assert.equal(destination.status, 201, JSON.stringify(destination.body));
      const destinationId = destination.body.template._id;
      assert.equal((await api('put', `/api/coordinator/students/${candidate.studentId}/standard-schedule`, { templateId: destinationId })).status, 200);
      const eligible = await getEligibleSwapGroups(f.viewers.normal);
      assert.ok(eligible.eligibleGroups.some(group => group.templateId === destinationId));
      await createSwapRequest(f.viewers.normal, { desiredTemplateIds: [destinationId] });
      const open = await Swap.findOne({ requester: normal._id, status: 'OPEN' });
      await completeSwapRequest({ id: String(candidateUser._id), role: 'STUDENT' }, String(open._id));
      assert.equal(String((await Schedule.findOne({ student: normal._id })).standardScheduleTemplate), destinationId);
      assert.equal((await Student.findById(normal._id)).major, 'CS');
      // Put the original student back through an edit-compatible cohort for UI coverage.
      assert.equal((await api('put', url, { ...body('CS', 2), confirmAssignedSchedules: true })).status, 200);
    });
    await check('unassigned templates edit normally and duplicate templates are rejected', async () => {
      const unused = await api('post', '/api/standard-schedules', { ...body('CS', 3), publicationStatus: 'DRAFT' });
      assert.equal(unused.status, 201);
      assert.equal((await api('put', `/api/standard-schedules/${unused.body.template._id}`, { ...body('CS', 3), name: 'Renamed draft', publicationStatus: 'DRAFT' })).status, 200);
      assert.equal((await api('put', `/api/standard-schedules/${unused.body.template._id}`, body('CS', 2))).status, 409);
    });
    await check('course replacement recalculates credits; invalid clashes leave schedules unchanged', async () => {
      const extraCourse = await Course.create({ code: 'TEST 502', name: 'Extra course', courseType: 'CORE', lectureHours: 2, creditHours: 2 });
      const extra = await CourseOffering.create({ course: extraCourse._id, academicTerm: f.term._id, publicationStatus: 'PUBLISHED',
        eligibleGroups: [{ major: 'CS', semester: 5, studyGroup: '2' }], groups: [{ type: 'LECTURE', major: 'CS', groupNumber: 2,
          day: 'MONDAY', startTime: '08:15', endTime: '09:45', room: 'H20', maximumCapacity: 10 }] });
      const data = { ...body('CS', 2), confirmAssignedSchedules: true, courses: [...body('CS', 2).courses, { courseOffering: String(extra._id), lectureGroupNumber: 2 }] };
      assert.equal((await api('put', url, data)).status, 400);
      extra.groups[0].day = 'WEDNESDAY'; await extra.save();
      assert.equal((await api('put', url, data)).status, 200);
      const schedules = await Schedule.find({ standardScheduleTemplate: id });
      assert.ok(schedules.every(schedule => schedule.entries.length === 2 && schedule.registeredCreditHours === 4));
      assert.equal((await api('put', url, { ...body('CS', 2), confirmAssignedSchedules: true })).status, 200);
      assert.equal((await CourseOffering.findById(extra._id)).groups[0].assignedStudentCount, 0);
    });
    await check('concurrent edits and assignment never leave schedules behind their template', async () => {
      const outcomes = await Promise.all([
        api('put', url, { ...body('CS', 1), confirmAssignedSchedules: true }),
        api('put', `/api/coordinator/students/${normal.studentId}/standard-schedule`, { templateId: id }),
      ]);
      assert.equal(outcomes[0].status, 200, JSON.stringify(outcomes[0].body));
      assert.ok([200, 409].includes(outcomes[1].status), JSON.stringify(outcomes[1].body));
      const saved = await Template.findById(id);
      const schedules = await Schedule.find({ standardScheduleTemplate: id });
      assert.ok(schedules.every(schedule => schedule.entries[0].lectureGroupNumber === saved.groupNumber));
      assert.equal((await api('put', url, { ...body('CS', 2), confirmAssignedSchedules: true })).status, 200);
    });
    if (process.env.TEMPLATE_UI_TEST === '1') {
      httpServer = app.listen(0, '127.0.0.1');
      await new Promise(resolve => httpServer.once('listening', resolve));
      const { runUi } = await import('../../../client/testSuiteTemplateUpdateUi.mjs');
      await runUi({ apiPort: httpServer.address().port, token: bearer(actor).slice(7), templateId: id });
    }
    console.log(`${passed} template update integration scenarios passed`);
  } finally { if (httpServer) await new Promise(resolve => httpServer.close(resolve)); await stopDb(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
