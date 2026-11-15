// Functional checks for requirements 21-30 against an ephemeral local replica set.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { startWeek1 } = require('./helpers/week1Environment');
const { models, password } = require('./helpers/week1Fixtures');

const output = path.resolve(__dirname, '../../../docs/testing/requirements-21-30-results.json');
const results = [];

async function run() {
  const env = await startWeek1();
  const { accounts, term, previous, students, schedules, templates, courses } = env.fixtures;
  const token = {};
  let observed = [];
  const request = async (actor, method, route, body, expected) => {
    const response = await fetch(`${env.api}/api${route}`, { method,
      headers: { 'Content-Type': 'application/json', ...(token[actor] ? { Authorization: `Bearer ${token[actor]}` } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const data = await response.json();
    observed.push({ actor, method, route, status: response.status });
    if (expected !== undefined) assert.equal(response.status, expected, JSON.stringify(data));
    return data;
  };
  const check = async (id, scenario, expected, fn) => {
    observed = [];
    try { await fn(); results.push({ id, scenario, expected, actual: observed, status: 'PASS' }); }
    catch (error) { results.push({ id, scenario, expected, actual: observed, error: error.message, status: 'FAIL' }); }
    console.log(`${results.at(-1).status} ${id}: ${scenario}${results.at(-1).error ? ` — ${results.at(-1).error}` : ''}`);
  };
  const courseBody = code => ({ code, name: `Requirements ${code}`, creditHours: 2, courseType: 'CORE', faculty: 'MET', majors: ['CS'],
    recommendedSemester: 5, offeringSeasons: ['WINTER'], lectureHours: 2, tutorialHours: 0, labHours: 0, prerequisites: [] });
  const slot = (number, room = `H${number + 8}`) => ({ type: 'LECTURE', major: 'CS', groupNumber: number,
    frequency: 'WEEKLY', day: 'THURSDAY', startTime: '08:15', endTime: '09:45', room, maximumCapacity: 50 });
  const offeringBody = (courseId, termId, studyGroups = [1]) => ({ course: courseId, academicTerm: String(termId),
    instructors: [{ fullName: 'Dr Requirement Test', email: 'requirements.offering@guc.edu.eg', role: 'DOCTOR' }],
    eligibleGroups: studyGroups.map(number => ({ major: 'CS', semester: 5, studyGroup: String(number) })),
    groups: studyGroups.map(number => slot(number)), publicationStatus: 'DRAFT' });
  const templateBody = offeringId => ({ academicTerm: String(term._id), major: 'CS', semester: 5, groupNumber: 1,
    name: 'Requirements 28-30 template', publicationStatus: 'PUBLISHED', courses: [{ courseOffering: offeringId, lectureGroupNumber: 1 }] });
  let courseId, disposableId, dependentId, offeringId, disposableOfferingId, templateId;
  try {
    for (const key of ['admin', 'coordinator', 'advisor', 'swap-a', 'extra']) {
      const data = await request(null, 'POST', '/auth/login', { email: accounts[key].email, password }, 200);
      token[key] = data.token;
    }
    await check(21, 'Catalogue deletion protects referenced courses and role boundaries', '409/403; course remains', async () => {
      await request('coordinator', 'DELETE', `/courses/${courses.swap._id}`, undefined, 403);
      await request('admin', 'DELETE', `/courses/${courses.swap._id}`, undefined, 409);
      assert.ok(await models.Course.findById(courses.swap._id));
      await request('admin', 'DELETE', '/courses/bad-id', undefined, 400);
    });
    await check(22, 'Administrator creates complete draft offering with persisted lecture slot', '201; term/course references resolve', async () => {
      courseId = (await request('admin', 'POST', '/courses', courseBody('RQT 901'), 201)).course._id;
      const body = offeringBody(courseId, previous._id);
      await request('coordinator', 'POST', '/course-offerings', body, 403);
      const data = await request('admin', 'POST', '/course-offerings', body, 201);
      offeringId = data.offering.id;
      assert.equal(data.offering.groups.length, 1);
      const saved = await models.CourseOffering.findById(offeringId);
      assert.equal(String(saved.course), courseId); assert.equal(String(saved.academicTerm), String(previous._id));
      assert.equal(saved.groups[0].type, 'LECTURE');
    });
    await check(22, 'Offering create rejects duplicate, missing course/term, invalid slot, and unknown field', '409/404/400', async () => {
      await request('admin', 'POST', '/course-offerings', offeringBody(courseId, previous._id), 409);
      await request('admin', 'POST', '/course-offerings', offeringBody('000000000000000000000000', term._id), 404);
      await request('admin', 'POST', '/course-offerings', offeringBody(courseId, '000000000000000000000000'), 404);
      await request('admin', 'POST', '/course-offerings', { ...offeringBody(courseId, term._id), groups: [{ ...slot(1), room: 'BAD' }] }, 400);
      await request('admin', 'POST', '/course-offerings', { ...offeringBody(courseId, term._id), injected: true }, 400);
    });
    await check(23, 'Staff list by term and open offering details with slots; invalid query and unauthorized role denied', '200/400/403', async () => {
      const list = await request('coordinator', 'GET', `/course-offerings?academicTerm=${previous._id}`, undefined, 200);
      assert.ok(list.offerings.some(row => row.id === offeringId));
      const detail = await request('admin', 'GET', `/course-offerings/${offeringId}`, undefined, 200);
      assert.equal(detail.offering.courseDetails.code, 'RQT 901'); assert.equal(detail.offering.groups[0].room, 'H9');
      await request('admin', 'GET', '/course-offerings?semester=99', undefined, 400);
      await request('advisor', 'GET', `/course-offerings/${offeringId}`, undefined, 403);
    });
    await check(24, 'Duplicate previous Winter offering into target as draft and skip existing offerings on retry', '201; one copy; no overwrite on retry', async () => {
      const body = { sourceAcademicTerm: String(previous._id), targetAcademicTerm: String(term._id) };
      await request('coordinator', 'POST', '/course-offerings/duplicate', body, 403);
      const data = await request('admin', 'POST', '/course-offerings/duplicate', body, 201);
      assert.equal(data.copiedCount, 1); assert.ok(data.skippedCount >= 1);
      offeringId = data.copied[0].id;
      const copied = await models.CourseOffering.findById(offeringId);
      assert.equal(copied.publicationStatus, 'DRAFT'); assert.equal(copied.groups[0].assignedStudentCount, 0);
      const again = await request('admin', 'POST', '/course-offerings/duplicate', body, 201);
      assert.equal(again.copiedCount, 0); assert.equal(await models.CourseOffering.countDocuments({ course: courseId, academicTerm: term._id }), 1);
      await request('admin', 'POST', '/course-offerings/duplicate', { sourceAcademicTerm: String(term._id), targetAcademicTerm: String(term._id) }, 400);
    });
    await check(22, 'Published offering stores linked lecture, tutorial, and lab slots', '201; all three component references persist', async () => {
      const full = { ...courseBody('RQT 904'), creditHours: 6, tutorialHours: 2, labHours: 2 };
      const fullId = (await request('admin', 'POST', '/courses', full, 201)).course._id;
      const body = { ...offeringBody(fullId, term._id), publicationStatus: 'PUBLISHED', groups: [
        slot(1, 'H18'),
        { type: 'TUTORIAL', major: 'CS', groupNumber: 1, lectureGroupNumber: 1, frequency: 'WEEKLY', day: 'MONDAY', startTime: '10:00', endTime: '11:30', room: 'c5.101', maximumCapacity: 50 },
        { type: 'LAB', major: 'CS', groupNumber: 1, frequency: 'WEEKLY', day: 'TUESDAY', startTime: '11:45', endTime: '13:15', room: 'c5.102', maximumCapacity: 50 },
      ] };
      const data = await request('admin', 'POST', '/course-offerings', body, 201);
      assert.deepEqual(data.offering.groups.map(group => group.type), ['LECTURE', 'TUTORIAL', 'LAB']);
      assert.equal((await models.CourseOffering.findById(data.offering.id)).groups[1].lectureGroupNumber, 1);
      await request('admin', 'POST', '/course-offerings', { ...body, academicTerm: String(previous._id), groups: body.groups.map(group => group.type === 'LAB' ? { ...group, maximumCapacity: 40 } : group) }, 400);
    });
    await check(25, 'Admin updates offering instructor and an identified lecture slot; bad slot rejected', '200/400/404; changes persist', async () => {
      const detail = await request('admin', 'GET', `/course-offerings/${offeringId}`, undefined, 200);
      const group = detail.offering.groups[0];
      await request('coordinator', 'PUT', `/course-offerings/${offeringId}`, { instructors: [{ fullName: 'Dr Changed', email: 'changed@guc.edu.eg' }] }, 403);
      await request('admin', 'PUT', `/course-offerings/${offeringId}`, { instructors: [{ fullName: 'Dr Changed', email: 'changed@guc.edu.eg', role: 'DOCTOR' }] }, 200);
      const changed = await request('admin', 'PATCH', `/course-offerings/${offeringId}/groups`, { ...slot(1, 'H15'), _id: group.id }, 200);
      assert.equal(changed.offering.groups[0].room, 'H15');
      assert.equal((await models.CourseOffering.findById(offeringId)).instructors[0].fullName, 'Dr Changed');
      await request('admin', 'PATCH', `/course-offerings/${offeringId}/groups`, { ...slot(1, 'INVALID'), _id: group.id }, 400);
      await request('admin', 'PATCH', `/course-offerings/${offeringId}/groups`, { ...slot(1), _id: '000000000000000000000000' }, 404);
    });
    await check(27, 'Admin publishes and unpublishes offering; schedulable filter follows state', '200; filter includes only published', async () => {
      await request('coordinator', 'PUT', `/course-offerings/${offeringId}`, { publicationStatus: 'PUBLISHED' }, 403);
      await request('admin', 'PUT', `/course-offerings/${offeringId}`, { publicationStatus: 'PUBLISHED' }, 200);
      let list = await request('coordinator', 'GET', `/course-offerings?academicTerm=${term._id}&schedulableOnly=true`, undefined, 200);
      assert.ok(list.offerings.some(row => row.id === offeringId));
      await request('admin', 'PUT', `/course-offerings/${offeringId}`, { publicationStatus: 'UNPUBLISHED' }, 200);
      list = await request('coordinator', 'GET', `/course-offerings?academicTerm=${term._id}&schedulableOnly=true`, undefined, 200);
      assert.ok(!list.offerings.some(row => row.id === offeringId));
      await request('admin', 'PUT', `/course-offerings/${offeringId}`, { publicationStatus: 'PUBLISHED' }, 200);
    });
    await check(28, 'Coordinator creates published standard template from term-specific published offering', '201; derived course and hours; duplicate/role/bad reference denied', async () => {
      const body = templateBody(offeringId);
      await request('admin', 'POST', '/standard-schedules', body, 403);
      const data = await request('coordinator', 'POST', '/standard-schedules', body, 201);
      templateId = data.template._id;
      assert.equal(String(data.template.courses[0].course._id), courseId);
      assert.equal(data.template.registeredCreditHours, 2);
      assert.ok(await models.StandardScheduleTemplate.findById(templateId));
      await request('coordinator', 'POST', '/standard-schedules', body, 409);
      await request('coordinator', 'POST', '/standard-schedules', { ...body, courses: [{ courseOffering: '000000000000000000000000', lectureGroupNumber: 1 }] }, 404);
      await request('coordinator', 'POST', '/standard-schedules', { ...body, courses: [{ course: courseId, courseOffering: offeringId, lectureGroupNumber: 1 }] }, 400);
    });
    await check(29, 'Coordinator updates template metadata; malformed and unauthorized changes rejected', '200/400/403; entries persist', async () => {
      const body = templateBody(offeringId);
      await request('admin', 'PUT', `/standard-schedules/${templateId}`, { ...body, name: 'Wrong role' }, 403);
      await request('coordinator', 'PUT', `/standard-schedules/${templateId}`, { ...body, courses: [{ courseOffering: offeringId, lectureGroupNumber: 999 }] }, 400);
      const data = await request('coordinator', 'PUT', `/standard-schedules/${templateId}`, { ...body, name: 'Renamed template' }, 200);
      assert.equal(data.template.name, 'Renamed template');
      assert.equal((await models.StandardScheduleTemplate.findById(templateId)).courses.length, 1);
    });
    await check(30, 'Coordinator reassigns Normal Student atomically and preserves one schedule', '200; new group/template and seat counts', async () => {
      const studentId = students['swap-a'].studentId;
      const priorScheduleId = String(schedules['swap-a']._id);
      const priorCount = await models.Schedule.countDocuments({ student: students['swap-a']._id, academicTerm: term._id });
      const data = await request('coordinator', 'PUT', `/coordinator/students/${studentId}/standard-schedule`, { templateId: String(templates.g2._id) }, 200);
      assert.equal(data.result.status, 'PROCESSED'); assert.equal(data.result.studyGroup, '2');
      assert.equal(data.result.scheduleId, priorScheduleId);
      assert.equal(await models.Schedule.countDocuments({ student: students['swap-a']._id, academicTerm: term._id }), priorCount);
      assert.equal((await models.Student.findById(students['swap-a']._id)).studyGroup, '2');
      const moved = await models.CourseOffering.findById(env.fixtures.offerings.swap._id);
      assert.ok(moved.groups.some(group => group.type === 'LECTURE' && group.groupNumber === 2 && group.assignedStudentCount > 0));
    });
    await check(29, 'Assigned template rejects changes that would alter an existing student schedule', '409 and original template persists', async () => {
      const g2 = templates.g2;
      const body = { academicTerm: String(term._id), major: 'CS', semester: 5, groupNumber: 2,
        name: 'Invalid assigned edit', publicationStatus: 'DRAFT',
        courses: [{ courseOffering: String(env.fixtures.offerings.swap._id), lectureGroupNumber: 2, tutorialGroupNumber: 2, labGroupNumber: 2 }] };
      await request('coordinator', 'PUT', `/standard-schedules/${g2._id}`, body, 409);
      assert.equal((await models.StandardScheduleTemplate.findById(g2._id)).publicationStatus, 'PUBLISHED');
    });
    await check(30, 'Assignment rejects advising student, unpublished template, wrong role, bad ID and wrong cohort', '403/400; unchanged advising schedule', async () => {
      await request('admin', 'PUT', `/coordinator/students/${students['swap-a'].studentId}/standard-schedule`, { templateId: String(templates.g1._id) }, 403);
      await request('coordinator', 'PUT', `/coordinator/students/${students.extra.studentId}/standard-schedule`, { templateId: String(templates.g1._id) }, 403);
      await request('coordinator', 'PUT', `/coordinator/students/${students['swap-a'].studentId}/standard-schedule`, { templateId: 'bad' }, 400);
      await request('coordinator', 'PUT', `/coordinator/students/${students['swap-a'].studentId}/standard-schedule`, { templateId: '000000000000000000000000' }, 404);
      const draft = await models.StandardScheduleTemplate.create({ ...templates.g1.toObject(), _id: undefined, templateIdentityKey: undefined,
        groupNumber: 4, studyGroup: '4', publicationStatus: 'DRAFT', name: 'Unpublished test template' });
      await request('coordinator', 'PUT', `/coordinator/students/${students['swap-a'].studentId}/standard-schedule`, { templateId: String(draft._id) }, 400);
      await models.Student.updateOne({ _id: students['swap-a']._id }, { $set: { major: 'DMET' } }, { runValidators: true });
      try {
        await request('coordinator', 'PUT', `/coordinator/students/${students['swap-a'].studentId}/standard-schedule`, { templateId: String(templates.g1._id) }, 400);
      } finally {
        await models.Student.updateOne({ _id: students['swap-a']._id }, { $set: { major: 'CS' } }, { runValidators: true });
      }
      assert.ok(await models.Schedule.findById(schedules.extra._id));
    });
    await check(26, 'Admin deletes unassigned slot and offering; linked or assigned offering remains protected', '200/400/403; no orphaned records', async () => {
      disposableId = (await request('admin', 'POST', '/courses', courseBody('RQT 902'), 201)).course._id;
      const body = offeringBody(disposableId, term._id, [1, 2]);
      disposableOfferingId = (await request('admin', 'POST', '/course-offerings', body, 201)).offering.id;
      const row = await models.CourseOffering.findById(disposableOfferingId);
      const secondId = String(row.groups.find(group => group.groupNumber === 2)._id);
      await request('coordinator', 'DELETE', `/course-offerings/${disposableOfferingId}/groups/${secondId}`, undefined, 403);
      await request('admin', 'DELETE', `/course-offerings/${disposableOfferingId}/groups/${secondId}`, undefined, 400);
      await request('admin', 'PUT', `/course-offerings/${disposableOfferingId}`, {
        eligibleGroups: [{ major: 'CS', semester: 5, studyGroup: '1' }],
        groups: [slot(1)],
      }, 200);
      assert.equal((await models.CourseOffering.findById(disposableOfferingId)).groups.length, 1);
      await request('admin', 'DELETE', `/course-offerings/${env.fixtures.offerings.swap._id}`, undefined, 400);
      await request('admin', 'DELETE', `/course-offerings/${offeringId}`, undefined, 400);
      assert.ok(await models.CourseOffering.findById(offeringId));
      await request('admin', 'DELETE', `/course-offerings/${disposableOfferingId}`, undefined, 200);
      assert.equal(await models.CourseOffering.findById(disposableOfferingId), null);
    });
    await check(21, 'Admin deletes unreferenced course and removes prerequisite links', '200; no dangling prerequisite', async () => {
      dependentId = (await request('admin', 'POST', '/courses', { ...courseBody('RQT 903'), prerequisites: [disposableId] }, 201)).course._id;
      await request('admin', 'DELETE', `/courses/${disposableId}`, undefined, 200);
      assert.equal(await models.Course.findById(disposableId), null);
      assert.equal((await models.Course.findById(dependentId)).prerequisites.length, 0);
      await request('admin', 'DELETE', `/courses/${disposableId}`, undefined, 404);
    });
  } finally {
    fs.mkdirSync(path.dirname(output), { recursive: true });
    fs.writeFileSync(output, JSON.stringify({ database: env.dbName, results }, null, 2));
    await env.close();
  }
  if (results.some(row => row.status === 'FAIL')) process.exitCode = 1;
}
run().catch(error => { console.error(error); process.exitCode = 1; });
