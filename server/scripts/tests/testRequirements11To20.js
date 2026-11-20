// Requirements 11-20: isolated route, persistence, authorization, and deadline checks.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { startWeek1 } = require('./helpers/week1Environment');
const { models, password } = require('./helpers/week1Fixtures');
const ScheduleActivity = require('../../src/models/ScheduleActivity');
const { verifyAdvisingDeadline, verifyRegistrationPeriod, verifyWholeScheduleSwapDeadline } = require('../../src/services/deadlineService');

const output = path.resolve(__dirname, '../../../docs/testing/requirements-11-20-results.json');
const results = [];

async function run() {
  const env = await startWeek1();
  const { accounts, advisor, advisor2, students, schedules, courses, term } = env.fixtures;
  const tokens = {};
  let observed = [];
  const request = async (actor, method, route, body, expected) => {
    const response = await fetch(`${env.api}/api${route}`, { method,
      headers: { 'Content-Type': 'application/json', ...(tokens[actor] ? { Authorization: `Bearer ${tokens[actor]}` } : {}) },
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
  const advisorBody = { email: accounts.advisor2.email };
  const assignmentRoute = key => `/coordinator/students/${students[key].studentId}/advisor-assignment`;
  const courseInput = { code: 'RQT 801', name: 'Requirement Test Elective', creditHours: 3, courseType: 'ELECTIVE', faculty: 'MET', majors: ['CS'], recommendedSemester: 7,
    offeringSeasons: ['WINTER', 'SPRING'], lectureHours: 2, tutorialHours: 1, labHours: 0, prerequisites: [String(courses.passed._id)] };
  const date = days => new Date(Date.now() + days * 86400000).toISOString();
  const termInput = { academicYear: '2030/2031', season: 'WINTER', termStartDate: date(-10), termEndDate: date(120),
    teachingStartDate: date(-5), teachingEndDate: date(100), registrationStartDate: date(-20), registrationEndDate: date(20),
    advisingStartDate: date(-10), advisingDeadline: date(20), wholeScheduleSwapDeadline: date(20) };
  let createdCourse, createdTerm;
  try {
    for (const key of ['admin', 'coordinator', 'advisor', 'advisor2', 'extra', 'graduate']) {
      const data = await request(null, 'POST', '/auth/login', { email: accounts[key].email, password }, 200);
      tokens[key] = data.token;
    }
    await check(11, 'Advisor lookup returns full name for a valid GUC advisor email', '200 and matching name', async () => {
      const data = await request('coordinator', 'GET', `/coordinator/advisors/lookup?email=${encodeURIComponent(accounts.advisor2.email)}`, undefined, 200);
      assert.equal(data.advisor.email, accounts.advisor2.email); assert.equal(data.advisor.fullName, 'Week1 advisor2');
    });
    await check(11, 'Advisor lookup rejects nonadvisor, foreign, malformed, and unauthorized lookup', '400/403/404', async () => {
      await request('coordinator', 'GET', `/coordinator/advisors/lookup?email=${encodeURIComponent(accounts.admin.email)}`, undefined, 404);
      await request('coordinator', 'GET', '/coordinator/advisors/lookup?email=person%40example.com', undefined, 400);
      await request('coordinator', 'GET', '/coordinator/advisors/lookup', undefined, 400);
      await request('admin', 'GET', `/coordinator/advisors/lookup?email=${encodeURIComponent(accounts.advisor.email)}`, undefined, 403);
    });
    await check(12, 'Removing advisor retains schedule activity and assignment history', 'Soft removal; references unchanged', async () => {
      const activity = await ScheduleActivity.create({ student: students.extra._id, schedule: schedules.extra._id, action: 'PROCESSED', scheduleVersion: 1,
        staff: { user: accounts.advisor2.userId, fullName: 'Week1 advisor2', email: accounts.advisor2.email, role: 'ADVISOR' } });
      await request('coordinator', 'DELETE', '/coordinator/advisors', advisorBody, 200);
      assert.equal((await models.Advisor.findById(advisor2._id)).advisingSystemStatus, 'REMOVED');
      assert.ok(await ScheduleActivity.findById(activity._id));
      assert.ok(await models.Schedule.findById(schedules.extra._id));
      assert.equal(await models.AdvisorAssignment.countDocuments({ advisor: advisor._id, status: 'ACTIVE' }) > 0, true);
    });
    await check(12, 'Repeat removal and forbidden removal are rejected', '404/403; no additional change', async () => {
      await request('coordinator', 'DELETE', '/coordinator/advisors', advisorBody, 404);
      await request('advisor', 'DELETE', '/coordinator/advisors', advisorBody, 403);
      assert.equal((await models.Advisor.findById(advisor2._id)).advisingSystemStatus, 'REMOVED');
    });
    await check(13, 'Membership removal and addition produce addressed email notifications', 'Console email in test mode', async () => {
      const messages = []; const original = console.log;
      console.log = (...args) => { if (String(args[0]).startsWith('Advisor membership notification')) messages.push(String(args[0])); else original(...args); };
      try {
        await request('coordinator', 'POST', '/coordinator/advisors', advisorBody, 200);
        await request('coordinator', 'DELETE', '/coordinator/advisors', advisorBody, 200);
      } finally { console.log = original; }
      assert.equal(messages.length, 2); assert.ok(messages.every(message => message.includes(accounts.advisor2.email)));
      assert.match(messages[0], /added to/); assert.match(messages[1], /removed from/);
    });
    await check(11, 'Adding removed advisor restores active membership; repeated add is idempotent', 'ACTIVE without duplicate Advisor', async () => {
      await request('coordinator', 'POST', '/coordinator/advisors', advisorBody, 200);
      await request('coordinator', 'POST', '/coordinator/advisors', advisorBody, 200);
      assert.equal(await models.Advisor.countDocuments({ user: accounts.advisor2.userId }), 1);
    });
    await check(14, 'Reassign student while preserving schedule, requests, and assignment history', 'One ACTIVE and previous ENDED', async () => {
      await request('coordinator', 'PUT', assignmentRoute('extra'), advisorBody, 200);
      const assignments = await models.AdvisorAssignment.find({ student: students.extra._id });
      assert.equal(assignments.length, 2); assert.equal(assignments.filter(a => a.status === 'ACTIVE').length, 1);
      assert.equal(String(assignments.find(a => a.status === 'ACTIVE').advisor), String(advisor2._id));
      assert.ok(await models.Schedule.findById(schedules.extra._id));
      assert.equal(await models.ExtraHoursRequest.countDocuments({ student: students.extra._id }), 6);
    });
    await check(14, 'Graduation plan persists across advisor reassignment; duplicate selection is a no-op', 'Plan remains; two assignments', async () => {
      const before = await models.GraduationPlan.countDocuments({ student: students.graduate._id });
      await request('coordinator', 'PUT', assignmentRoute('graduate'), advisorBody, 200);
      await request('coordinator', 'PUT', assignmentRoute('graduate'), advisorBody, 200);
      assert.equal(await models.GraduationPlan.countDocuments({ student: students.graduate._id }), before);
      assert.equal(await models.AdvisorAssignment.countDocuments({ student: students.graduate._id }), 2);
    });
    await check(14, 'Inactive advisor, normal student, unknown advisor, malformed ID, and wrong role are rejected', '409/404/400/403', async () => {
      await request('coordinator', 'DELETE', '/coordinator/advisors', advisorBody, 200);
      await request('coordinator', 'PUT', assignmentRoute('extra'), advisorBody, 409);
      await request('coordinator', 'PUT', assignmentRoute('swap-a'), advisorBody, 404);
      await request('coordinator', 'PUT', assignmentRoute('extra'), { email: 'missing@guc.edu.eg' }, 404);
      await request('coordinator', 'PUT', '/coordinator/students/bad-id/advisor-assignment', advisorBody, 400);
      await request('advisor', 'PUT', assignmentRoute('extra'), advisorBody, 403);
      await request('coordinator', 'POST', '/coordinator/advisors', advisorBody, 200);
    });
    await check(15, 'Advising student profile displays assigned advisor name and email after reassignment', '200 and current advisor', async () => {
      const data = await request('extra', 'GET', '/profile/me', undefined, 200);
      assert.equal(data.student.advisor.fullName, 'Week1 advisor2');
      assert.equal(data.student.advisor.email, accounts.advisor2.email);
    });
    await check(16, 'Admin creates complete academic term; others cannot; duplicate and invalid dates rejected', '201/403/409/400', async () => {
      await request('coordinator', 'POST', '/academic-terms', termInput, 403);
      const data = await request('admin', 'POST', '/academic-terms', termInput, 201);
      createdTerm = data.term._id; assert.equal(data.deadlineStatus.registration.isOpen, true);
      assert.ok(await models.AcademicTerm.findById(createdTerm));
      await request('admin', 'POST', '/academic-terms', termInput, 409);
      await request('admin', 'POST', '/academic-terms', { ...termInput, teachingEndDate: date(150) }, 400);
      await request('admin', 'POST', '/academic-terms', { ...termInput, advisingDeadline: undefined }, 400);
    });
    await check(16, 'Deadline checks allow before deadline and reject after it', '403 for expired registration, advising and swap', async () => {
      const instant = new Date();
      await verifyRegistrationPeriod(createdTerm, instant); await verifyAdvisingDeadline(createdTerm, instant); await verifyWholeScheduleSwapDeadline(createdTerm, instant);
      const late = new Date(Date.now() + 30 * 86400000);
      for (const fn of [verifyRegistrationPeriod, verifyAdvisingDeadline, verifyWholeScheduleSwapDeadline]) {
        await assert.rejects(fn(createdTerm, late), error => error.statusCode === 403);
      }
    });
    await check(17, 'Admin updates term deadline and persisted status changes; invalid/forbidden updates rejected', '200, then deadline 403', async () => {
      await request('coordinator', 'PUT', `/academic-terms/${createdTerm}`, { season: 'SPRING' }, 403);
      await request('admin', 'PUT', `/academic-terms/${createdTerm}`, { termEndDate: date(-30) }, 400);
      const data = await request('admin', 'PUT', `/academic-terms/${createdTerm}`, { advisingDeadline: date(-1), wholeScheduleSwapDeadline: date(-1), registrationEndDate: date(-1) }, 200);
      assert.equal(data.deadlineStatus.advising.isPassed, true);
      assert.equal((await models.AcademicTerm.findById(createdTerm)).advisingDeadline.toISOString(), new Date(data.term.advisingDeadline).toISOString());
      for (const fn of [verifyRegistrationPeriod, verifyAdvisingDeadline, verifyWholeScheduleSwapDeadline]) {
        await assert.rejects(fn(createdTerm), error => error.statusCode === 403);
      }
    });
    await check(17, 'Admin updates year and season; malformed, duplicate, and incompatible linked-offering changes are rejected', '200/400/409 with persisted identity', async () => {
      const route = `/academic-terms/${createdTerm}`;
      await request('admin', 'PUT', route, { academicYear: '2031-2032' }, 400);
      await request('admin', 'PUT', route, { season: 'AUTUMN' }, 400);
      await request('admin', 'PUT', route, { academicYear: term.academicYear, season: term.season }, 409);
      const before = await models.AcademicTerm.findById(createdTerm);
      assert.equal(before.academicYear, termInput.academicYear);
      assert.equal(before.season, termInput.season);
      const updated = await request('admin', 'PUT', route, { academicYear: '2031/2032', season: 'SPRING' }, 200);
      assert.equal(updated.term.academicYear, '2031/2032');
      assert.equal(updated.term.season, 'SPRING');
      const persisted = await models.AcademicTerm.findById(createdTerm);
      assert.equal(persisted.academicYear, '2031/2032');
      assert.equal(persisted.season, 'SPRING');
      persisted.academicYear = 'invalid';
      await assert.rejects(persisted.validate(), /academicYear/);
      await request('admin', 'PUT', `/academic-terms/${term._id}`, { season: 'SPRING' }, 409);
      assert.equal((await models.AcademicTerm.findById(term._id)).season, 'WINTER');
    });
    await check(18, 'Admin creates elective with prerequisite and full metadata', '201 and persisted relationship', async () => {
      await request('coordinator', 'POST', '/courses', courseInput, 403);
      const data = await request('admin', 'POST', '/courses', courseInput, 201);
      createdCourse = data.course._id; assert.equal(data.course.courseType, 'ELECTIVE');
      assert.equal(String(data.course.prerequisites[0]._id), String(courses.passed._id));
      assert.deepEqual((await models.Course.findById(createdCourse)).offeringSeasons, ['WINTER', 'SPRING']);
    });
    await check(18, 'Course duplicate, invalid type, inconsistent hours, and unknown prerequisite rejected', '409/400, no invalid record', async () => {
      await request('admin', 'POST', '/courses', courseInput, 409);
      await request('admin', 'POST', '/courses', { ...courseInput, code: 'RQT 802', courseType: 'WRONG' }, 400);
      await request('admin', 'POST', '/courses', { ...courseInput, code: 'RQT 802', creditHours: 4 }, 400);
      await request('admin', 'POST', '/courses', { ...courseInput, code: 'RQT 802', prerequisites: ['000000000000000000000000'] }, 400);
      assert.equal(await models.Course.countDocuments({ code: 'RQT 802' }), 0);
    });
    await check(19, 'Authenticated users list electives and see prerequisite details; invalid query rejected', '200/400/401', async () => {
      const list = await request('extra', 'GET', '/courses?courseType=ELECTIVE', undefined, 200);
      assert.ok(list.courses.some(course => course._id === createdCourse));
      const detail = await request('advisor', 'GET', `/courses/${createdCourse}`, undefined, 200);
      assert.equal(detail.course.prerequisites[0].code, courses.passed.code);
      await request('extra', 'GET', '/courses?courseType=INVALID', undefined, 400);
      await request(null, 'GET', '/courses', undefined, 401);
    });
    await check(20, 'Admin updates course and persists metadata; invalid updates leave it intact', '200/403/400/409', async () => {
      await request('coordinator', 'PUT', `/courses/${createdCourse}`, { creditHours: 3, name: 'Forbidden' }, 403);
      await request('admin', 'PUT', `/courses/${createdCourse}`, { offeringSeasons: ['AUTUMN'] }, 400);
      await request('admin', 'PUT', `/courses/${createdCourse}`, { name: 'Renamed Elective' }, 200);
      const data = await request('admin', 'PUT', `/courses/${createdCourse}`, { creditHours: 4, lectureHours: 3, name: 'Updated Elective', offeringSeasons: ['WINTER'] }, 200);
      assert.equal(data.course.creditHours, 4);
      assert.equal((await models.Course.findById(createdCourse)).name, 'Updated Elective');
      await request('admin', 'PUT', `/courses/${createdCourse}`, { code: courses.passed.code, creditHours: 4 }, 409);
      await request('admin', 'PUT', `/courses/${createdCourse}`, { prerequisites: [createdCourse], creditHours: 4 }, 400);
      await request('admin', 'PUT', `/courses/${createdCourse}`, { prerequisites: ['000000000000000000000000'], creditHours: 4 }, 400);
      assert.equal((await models.Course.findById(createdCourse)).name, 'Updated Elective');
    });
  } finally {
    fs.mkdirSync(path.dirname(output), { recursive: true });
    fs.writeFileSync(output, JSON.stringify({ database: env.dbName, results }, null, 2));
    await env.close();
  }
  if (results.some(result => result.status === 'FAIL')) process.exitCode = 1;
}
run().catch(error => { console.error(error); process.exitCode = 1; });
