// Requirements 51-58 through current HTTP routes and an isolated local MongoDB replica set.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { startWeek1 } = require('./helpers/week1Environment');
const { models, password } = require('./helpers/week1Fixtures');
const AcademicTerm = require('../../src/models/AcademicTerm');
const SchedulingPreference = require('../../src/models/SchedulingPreference');
const MandatoryCourseRemovalRequest = require('../../src/models/MandatoryCourseRemovalRequest');

const output = path.resolve(__dirname, '../../../docs/testing/requirements-51-58-results.json');
const results = [];

async function main() {
  const env = await startWeek1();
  const { accounts, students, courses, previous, term, advisor } = env.fixtures;
  const tokens = {};
  let observed = [];
  const call = async (actor, method, route, body, expected) => {
    const response = await fetch(`${env.api}/api${route}`, { method,
      headers: { ...(tokens[actor] ? { Authorization: `Bearer ${tokens[actor]}` } : {}),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const type = response.headers.get('content-type') || '';
    const data = type.includes('application/pdf') ? Buffer.from(await response.arrayBuffer()) : await response.json();
    observed.push({ actor, method, route, status: response.status });
    if (expected !== undefined) assert.equal(response.status, expected, JSON.stringify(data));
    return { data, headers: response.headers };
  };
  const check = async (id, scenario, fn) => {
    observed = [];
    try { await fn(); results.push({ id, scenario, actual: observed, status: 'PASS' }); }
    catch (error) { results.push({ id, scenario, actual: observed, status: 'FAIL', error: error.message }); }
    console.log(`${results.at(-1).status} ${id}: ${scenario}${results.at(-1).error ? ` - ${results.at(-1).error}` : ''}`);
  };
  const prefix = '/advising-students';
  const target = students.repeat.studentId;
  try {
    for (const key of ['advisor', 'advisor2', 'coordinator', 'admin', 'repeat', 'remove', 'swap-a']) {
      const login = await call(null, 'POST', '/auth/login', { email: accounts[key].email, password }, 200);
      tokens[key] = login.data.token;
    }
    // Add only the academic states absent from the baseline fixture.
    await models.Student.updateOne({ _id: students.probation._id },
      { $set: { major: 'DMET', advisingReasons: ['PROBATION'] } }, { runValidators: true });
    const oldTerm = previous.toObject();
    delete oldTerm._id; delete oldTerm.createdAt; delete oldTerm.updatedAt; delete oldTerm.__v;
    const spring = await AcademicTerm.create({ ...oldTerm, season: 'SPRING' });
    const summer = await AcademicTerm.create({ ...oldTerm, season: 'SUMMER' });
    await models.AcademicRecord.create([
      { student: students.repeat._id, course: courses.base1._id, academicTerm: previous._id,
        status: 'FAILED', grade: 'F', creditHours: 6, attemptType: 'REGULAR' },
      { student: students.repeat._id, course: courses.base1._id, academicTerm: previous._id,
        status: 'COMPLETED', grade: 'C', creditHours: 6, attemptType: 'FIRST_MAKEUP' },
      { student: students.repeat._id, course: courses.base2._id, academicTerm: spring._id,
        status: 'COMPLETED', grade: 'B', creditHours: 6, attemptType: 'REGULAR' },
      { student: students.repeat._id, course: courses.base3._id, academicTerm: summer._id,
        status: 'COMPLETED', grade: 'A', creditHours: 6, attemptType: 'REGULAR' },
      { student: students.repeat._id, course: courses.base4._id, academicTerm: summer._id,
        status: 'COMPLETED', grade: 'C', creditHours: 6, attemptType: 'SECOND_MAKEUP' },
      { student: students.repeat._id, course: courses.base5._id, academicTerm: term._id,
        status: 'CURRENT', creditHours: 6, attemptType: 'REGULAR' },
    ]);
    const prerequisite = await models.Course.findById(courses.new3._id);
    prerequisite.prerequisites = [courses.passed._id];
    await prerequisite.save();
    await MandatoryCourseRemovalRequest.create({ student: students.remove._id, advisor: advisor._id,
      course: courses.base2._id, reasonType: 'MAKEUP_ELIGIBILITY', reason: 'Check makeup eligibility', status: 'PENDING' });

    await check(51, 'Advisor searches all students by ID, name and GUC email; bad query rejected', async () => {
      for (const value of [target, accounts.repeat.email, 'Week1 repeat']) {
        const result = await call('advisor2', 'GET', `${prefix}?search=${encodeURIComponent(value)}`, undefined, 200);
        assert.deepEqual(result.data.students.map(row => row.studentId), [target]);
      }
      assert.equal((await call('advisor', 'GET', `${prefix}?search=absent`, undefined, 200)).data.count, 0);
      await call('advisor', 'GET', `${prefix}?search=${'x'.repeat(101)}`, undefined, 400);
      await call('swap-a', 'GET', prefix, undefined, 403);
    });
    await check(52, 'Advisor filters by assignee, major, reason, status and pending type; combines and clears', async () => {
      const all = (await call('advisor2', 'GET', prefix, undefined, 200)).data;
      const mine = (await call('advisor2', 'GET', `${prefix}?advisor=me`, undefined, 200)).data;
      assert.equal(mine.count, 0); assert.ok(all.count > 0);
      const assigned = (await call('advisor2', 'GET', `${prefix}?advisor=${advisor._id}`, undefined, 200)).data;
      assert.ok(assigned.count > 0 && assigned.students.every(row => row.advisor?.id === String(advisor._id)));
      const reason = (await call('advisor', 'GET', `${prefix}?major=DMET&advisingReason=PROBATION&scheduleStatus=DRAFT&pendingRequestType=NONE`, undefined, 200)).data;
      assert.deepEqual(reason.students.map(row => row.studentId), [students.probation.studentId]);
      const pending = (await call('advisor', 'GET', `${prefix}?pendingRequestType=MANDATORY_REMOVAL`, undefined, 200)).data;
      assert.ok(pending.students.some(row => row.studentId === students.remove.studentId));
      await call('advisor', 'GET', `${prefix}?major=BAD`, undefined, 400);
    });
    await check(53, 'Advisor opens student from search results; other Advisor can view details; malformed ID fails', async () => {
      const listing = (await call('advisor2', 'GET', `${prefix}?search=${target}`, undefined, 200)).data;
      assert.equal(listing.count, 1);
      const details = (await call('advisor2', 'GET', `${prefix}/${target}`, undefined, 200)).data;
      assert.equal(details.student.studentId, listing.students[0].studentId);
      assert.equal(details.student.advisor.id, listing.students[0].advisor.id);
      await call('advisor2', 'GET', `${prefix}/invalid`, undefined, 400);
      await call('swap-a', 'GET', `${prefix}/${target}`, undefined, 403);
    });
    await check(54, 'history includes completed grades, current and remaining, Advisor/GPA/hours/prerequisites/seasons; scopes access', async () => {
      const mine = (await call('repeat', 'GET', `${prefix}/me/academic-history`, undefined, 200)).data;
      assert.equal(mine.student.studentId, target);
      assert.ok(mine.student.advisor && mine.student.major && mine.student.gpa && mine.student.currentSemester);
      assert.ok(mine.student.completedHours > 0);
      assert.ok(mine.completedTerms.some(group => group.courses.some(course => course.grade)));
      assert.ok(mine.currentCourses.length > 0);
      assert.ok(mine.remainingCourses.every(course => course.creditHours > 0 && Array.isArray(course.prerequisites) && Array.isArray(course.offeringSeasons)));
      assert.ok(mine.remainingCourses.some(course => course.prerequisites.length > 0));
      const staff = (await call('advisor2', 'GET', `${prefix}/${target}/academic-history`, undefined, 200)).data;
      assert.equal(staff.student.studentId, target);
      await call('swap-a', 'GET', `${prefix}/me/academic-history`, undefined, 403);
      await call('admin', 'GET', `${prefix}/${target}/academic-history`, undefined, 403);
    });
    await check(55, 'transcript year includes Winter/Spring/Summer/first/second makeup; wrong year and role rejected', async () => {
      const route = `${prefix}/me/transcript?academicYear=2025%2F2026`;
      const mine = (await call('repeat', 'GET', route, undefined, 200)).data;
      assert.equal(mine.academicYear, '2025/2026');
      assert.deepEqual(mine.sections.map(section => section.key), ['WINTER', 'SPRING', 'SUMMER', 'FIRST_MAKEUP', 'SECOND_MAKEUP']);
      assert.ok(mine.sections.every(section => section.courses.length > 0));
      assert.equal((await call('advisor2', 'GET', `${prefix}/${target}/transcript?academicYear=2025%2F2026`, undefined, 200)).data.academicYear, mine.academicYear);
      await call('repeat', 'GET', `${prefix}/me/transcript?academicYear=2020%2F2021`, undefined, 404);
      await call('repeat', 'GET', `${prefix}/me/transcript?academicYear=bad`, undefined, 400);
      await call('swap-a', 'GET', route, undefined, 403);
    });
    await check(56, 'student and Advisor receive the correct PDF; normal, administrator and anonymous denied', async () => {
      for (const [actor, route] of [['repeat', `${prefix}/me/academic-history/pdf`], ['advisor2', `${prefix}/${target}/academic-history/pdf`]]) {
        const response = await call(actor, 'GET', route, undefined, 200);
        assert.equal(response.data.subarray(0, 5).toString(), '%PDF-');
        assert.match(response.headers.get('content-disposition'), new RegExp(`transcript-${target}`));
      }
      await call('swap-a', 'GET', `${prefix}/me/academic-history/pdf`, undefined, 403);
      await call('admin', 'GET', `${prefix}/${target}/academic-history/pdf`, undefined, 403);
      await call(null, 'GET', `${prefix}/me/academic-history/pdf`, undefined, 401);
    });
    await check(57, 'student saves, reprioritizes and updates preferences; bad inputs, wrong role and deadline rejected', async () => {
      const route = `${prefix}/me/scheduling-preferences`;
      const body = { preferences: [
        { type: 'AVOIDED_DAY', value: 'THURSDAY', priority: 2 },
        { type: 'PREFERRED_DAY', value: 'MONDAY', priority: 1 },
      ], note: 'Prefer Monday' };
      const saved = (await call('repeat', 'POST', route, body, 200)).data;
      assert.deepEqual(saved.preferences.map(row => row.priority), [1, 2]);
      assert.equal(saved.preferences[0].value, 'MONDAY');
      const allTypes = { preferences: [
        { type: 'PREFERRED_DAY', value: 'MONDAY', priority: 1 },
        { type: 'AVOIDED_DAY', value: 'TUESDAY', priority: 2 },
        { type: 'PREFERRED_TIME_RANGE', value: { start: '08:15', end: '13:15' }, priority: 3 },
        { type: 'AVOIDED_TIME_RANGE', value: { start: '15:45', end: '17:15' }, priority: 4 },
        { type: 'PREFERRED_GROUP', value: { courseCode: 'WONE 511', componentType: 'LECTURE', groupNumber: 1 }, priority: 5 },
        { type: 'DESIRED_DAY_OFF', value: 'FRIDAY', priority: 6 },
      ] };
      assert.equal((await call('repeat', 'PUT', route, allTypes, 200)).data.preferences.length, 6);
      const updated = (await call('repeat', 'PUT', route, { preferences: [{ type: 'DESIRED_DAY_OFF', value: 'FRIDAY', priority: 1 }], note: 'Friday off' }, 200)).data;
      assert.equal(updated.note, 'Friday off');
      assert.equal((await SchedulingPreference.countDocuments({ student: students.repeat._id, academicTerm: term._id })), 1);
      await call('repeat', 'POST', route, { preferences: [{ type: 'INVALID', value: 'MONDAY' }] }, 400);
      await call('repeat', 'POST', route, { preferences: [{ type: 'PREFERRED_DAY', value: '' }] }, 400);
      for (const preference of [
        { type: 'PREFERRED_DAY', value: 'NOT_A_DAY' },
        { type: 'AVOIDED_TIME_RANGE', value: { start: '17:15', end: '08:15' } },
        { type: 'PREFERRED_GROUP', value: { courseCode: 'WONE 511', componentType: 'LAB', groupNumber: 0 } },
        { type: 'PREFERRED_GROUP', value: { courseCode: 'WONE 511', componentType: 'LECTURE', groupNumber: 1, extra: true } },
      ]) await call('repeat', 'POST', route, { preferences: [preference] }, 400);
      await assert.rejects(() => new SchedulingPreference({ student: students.remove._id,
        academicTerm: term._id, preferences: [{ type: 'PREFERRED_DAY', value: 'NOT_A_DAY', priority: 1 }] }).validate());
      await call('swap-a', 'POST', route, body, 403);
      await call('advisor', 'POST', `${prefix}/${target}/scheduling-preferences`, body, 403);
      const original = term.advisingDeadline;
      await AcademicTerm.updateOne({ _id: term._id }, { $set: { advisingDeadline: new Date(Date.now() - 1000) } });
      await call('repeat', 'POST', route, body, 400);
      await AcademicTerm.updateOne({ _id: term._id }, { $set: { advisingDeadline: original } });
    });
    await check(58, 'staff see latest ranked preferences and timestamp in draft details; no preferences allowed', async () => {
      const staff = (await call('advisor2', 'GET', `${prefix}/${target}/scheduling-preferences`, undefined, 200)).data;
      assert.deepEqual(staff.preferences.map(row => row.value), ['FRIDAY']);
      assert.ok(staff.lastUpdatedAt);
      const details = (await call('advisor2', 'GET', `${prefix}/${target}`, undefined, 200)).data;
      assert.deepEqual(details.preferences.items.map(row => row.value), ['FRIDAY']);
      assert.ok(details.preferences.updatedAt);
      const empty = (await call('coordinator', 'GET', `${prefix}/${students.probation.studentId}`, undefined, 200)).data;
      assert.equal(empty.preferences, null);
    });
  } finally {
    fs.writeFileSync(output, `${JSON.stringify(results, null, 2)}\n`);
    await env.close();
  }
  if (results.some(row => row.status !== 'PASS')) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
