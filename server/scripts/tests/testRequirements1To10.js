// Functional regression coverage for requirements 1-10. Uses an ephemeral local replica set.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { startWeek1 } = require('./helpers/week1Environment');
const { models, password } = require('./helpers/week1Fixtures');
const Notification = require('../../src/models/Notification');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

const results = [];
const output = path.resolve(__dirname, '../../../docs/testing/requirements-1-10-results.json');

async function run() {
  const env = await startWeek1();
  const { accounts, students, schedules } = env.fixtures;
  // The shared Week 1 fixture has no unassigned/inactive student or a student
  // without a current schedule. Add the missing directory states locally.
  const directoryUser = await models.User.create({
    username: 'requirements1to10.unassigned', fullName: 'Directory Unassigned Student',
    email: 'directory.unassigned@student.guc.edu.eg', passwordHash: await bcrypt.hash(password, 10),
    role: 'STUDENT', accountStatus: 'INACTIVE',
  });
  const directoryStudent = await models.Student.create({
    user: directoryUser._id, studentId: '98-19999', studentType: 'NORMAL',
    major: 'DMET', currentSemester: 7, gpa: 2, academicStanding: 'GOOD_ACADEMIC_STANDING',
  });
  const tokens = {};
  let observed = [];
  const request = async (actor, method, route, body, expected) => {
    const response = await fetch(`${env.api}/api${route}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...(tokens[actor] ? { Authorization: `Bearer ${tokens[actor]}` } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const data = await response.json();
    observed.push({ actor, method, route, status: response.status });
    if (expected !== undefined) assert.equal(response.status, expected, JSON.stringify(data));
    return data;
  };
  const login = async key => {
    const data = await request(null, 'POST', '/auth/login', { email: accounts[key].email, password }, 200);
    tokens[key] = data.token;
    return data;
  };
  const check = async (id, scenario, expected, fn) => {
    observed = [];
    try {
      await fn();
      results.push({ id, scenario, expected, actual: observed, status: 'PASS' });
    } catch (error) {
      results.push({ id, scenario, expected, actual: observed, error: error.message, status: 'FAIL' });
    }
    console.log(`${results.at(-1).status} ${id}: ${scenario}${results.at(-1).error ? ` — ${results.at(-1).error}` : ''}`);
  };
  try {
    await check(1, 'All five roles can log in with pre-existing active credentials', '200, role and student subtype match', async () => {
      for (const [key, role, type] of [['admin','ADMINISTRATOR'],['coordinator','COORDINATOR'],['advisor','ADVISOR'],['swap-a','STUDENT','NORMAL'],['extra','STUDENT','ADVISING']]) {
        const data = await login(key);
        assert.equal(data.user.role, role);
        if (type) assert.equal(data.user.studentType, type);
        assert.ok(data.token);
        assert.equal(data.user.passwordHash, undefined);
      }
    });
    await check(1, 'Invalid login, unknown email, foreign domain and unknown fields', '401 or Joi 400; no token', async () => {
      for (const [body, status] of [
        [{ email: accounts.admin.email, password: 'WrongPassword1!' }, 401],
        [{ email: 'missing@guc.edu.eg', password }, 401],
        [{ email: 'person@example.com', password }, 400],
        [{ email: accounts.admin.email, password, role: 'ADMINISTRATOR' }, 400],
        [{ email: accounts.admin.email }, 400],
      ]) assert.equal((await request(null, 'POST', '/auth/login', body, status)).token, undefined);
    });
    await check(1, 'Protected API rejects forged role, missing user and malformed identity', '401 without account data', async () => {
      for (const claims of [
        { id: accounts['swap-a'].userId, role: 'ADMINISTRATOR' },
        { id: '000000000000000000000000', role: 'STUDENT' },
        { id: 'not-an-object-id', role: 'STUDENT' },
      ]) {
        const token = jwt.sign(claims, process.env.JWT_SECRET);
        const response = await fetch(`${env.api}/api/profile/me`, { headers: { Authorization: `Bearer ${token}` } });
        observed.push({ actor: 'forged', method: 'GET', route: '/profile/me', status: response.status });
        assert.equal(response.status, 401);
      }
    });
    await check(2, 'OTP issuance, wrong code, reset, reuse and old password', 'OTP is one-time; only new password logs in', async () => {
      const key = 'advisor2', email = accounts[key].email;
      let otp;
      const originalLog = console.log;
      console.log = (...args) => {
        const match = String(args[0]).match(/^Password reset OTP for .*: (\d{6})$/);
        if (match) otp = match[1]; else originalLog(...args);
      };
      try { await request(null, 'POST', '/auth/forgot-password', { email }, 200); }
      finally { console.log = originalLog; }
      assert.match(otp, /^\d{6}$/);
      const reset = (code, newPassword) => request(null, 'POST', '/auth/reset-password', { email, otp: code, newPassword });
      assert.equal((await request(null, 'POST', '/auth/reset-password', { email, otp: 'bad', newPassword: 'NewPassword123!' }, 400)).message, 'Invalid request.');
      await request(null, 'POST', '/auth/reset-password', { email, otp: otp === '000000' ? '111111' : '000000', newPassword: 'NewPassword123!' }, 400);
      await request(null, 'POST', '/auth/reset-password', { email, otp, newPassword: 'short' }, 400);
      assert.equal((await reset(otp, 'NewPassword123!')).message, 'Password reset successful.');
      await request(null, 'POST', '/auth/reset-password', { email, otp, newPassword: 'AnotherPassword123!' }, 400);
      await request(null, 'POST', '/auth/login', { email, password }, 401);
      const changed = await request(null, 'POST', '/auth/login', { email, password: 'NewPassword123!' }, 200);
      tokens[key] = changed.token;
      assert.ok((await models.User.findById(accounts[key].userId)).passwordChangedAt);
    });
    await check(2, 'Expired OTP and malformed or unknown reset requests', '400 and existing password retained', async () => {
      const email = accounts.advisor2.email;
      const originalLog = console.log;
      console.log = (...args) => { if (!String(args[0]).startsWith('Password reset OTP for ')) originalLog(...args); };
      try { await request(null, 'POST', '/auth/forgot-password', { email }, 200); }
      finally { console.log = originalLog; }
      await models.User.updateOne({ _id: accounts.advisor2.userId }, { $set: { 'passwordReset.expiresAt': new Date(Date.now() - 1000) } });
      await request(null, 'POST', '/auth/reset-password', { email, otp: '123456', newPassword: 'AnotherPassword123!' }, 400);
      await request(null, 'POST', '/auth/forgot-password', { email: 'unknown@guc.edu.eg' }, 404);
      await request(null, 'POST', '/auth/forgot-password', { email, extra: true }, 400);
      await request(null, 'POST', '/auth/login', { email, password: 'NewPassword123!' }, 200);
    });
    await check(3, 'Logout endpoint and anonymous rejection', '200 for session; 401 anonymous', async () => {
      await request('admin', 'POST', '/auth/logout', undefined, 200);
      await request(null, 'POST', '/auth/logout', undefined, 401);
    });
    await check(4, 'Every role sees own profile; student role-specific fields and advisor', '200; only own data returned', async () => {
      for (const key of ['admin','coordinator','advisor','swap-a','extra']) {
        const profile = await request(key, 'GET', '/profile/me', undefined, 200);
        assert.equal(profile.email, accounts[key].email);
        assert.equal(profile.role, accounts[key].role);
        assert.ok(profile.fullName);
        assert.equal(profile.passwordHash, undefined);
        if (key === 'extra') {
          assert.equal(profile.student.studentId, accounts[key].studentId);
          assert.equal(profile.student.studentType, 'ADVISING');
          assert.equal(profile.student.scheduleStatus, 'DRAFT');
          assert.equal(profile.student.advisor.email, accounts.advisor.email);
        } else if (key === 'swap-a') {
          assert.equal(profile.student.studentType, 'NORMAL');
          assert.equal(profile.student.scheduleStatus, 'PROCESSED');
        } else assert.equal(profile.student, null);
      }
      await request(null, 'GET', '/profile/me', undefined, 401);
    });
    await check(5, 'Notifications are private, read state persists and bad IDs fail', 'only recipient sees notice; owner marks read', async () => {
      const mine = await Notification.create({ recipient: accounts['swap-a'].userId, type: 'TEST', title: 'Private notice', message: 'Owner only', channels: ['IN_APP'] });
      const emailOnly = await Notification.create({ recipient: accounts['swap-a'].userId, type: 'TEST', title: 'Email only', message: 'Not in-app', channels: ['EMAIL'] });
      const own = await request('swap-a', 'GET', '/notifications', undefined, 200);
      assert.ok(own.notifications.some(n => String(n._id) === String(mine._id)));
      assert.ok(!own.notifications.some(n => String(n._id) === String(emailOnly._id)));
      assert.ok(!(await request('extra', 'GET', '/notifications', undefined, 200)).notifications.some(n => String(n._id) === String(mine._id)));
      await request('extra', 'PATCH', `/notifications/${mine.id}/read`, undefined, 404);
      await request('swap-a', 'PATCH', '/notifications/not-an-id/read', undefined, 400);
      await request('swap-a', 'PATCH', `/notifications/${emailOnly.id}/read`, undefined, 404);
      const read = await request('swap-a', 'PATCH', `/notifications/${mine.id}/read`, undefined, 200);
      assert.equal(read.notification.isRead, true);
      assert.ok(read.notification.readAt);
      assert.equal((await Notification.findById(mine.id)).isRead, true);
      await request(null, 'GET', '/notifications', undefined, 401);
    });
    await check(6, 'Directory includes both student types and derived workflow', 'all fixture students, expected labels, blocker and timestamps', async () => {
      const list = await request('coordinator', 'GET', '/coordinator/students', undefined, 200);
      assert.equal(list.count, Object.keys(students).length + 1);
      const normal = list.students.find(s => s.studentId === accounts['swap-a'].studentId);
      const advising = list.students.find(s => s.studentId === accounts.extra.studentId);
      assert.equal(normal.workflow.label, 'Schedule Assigned');
      assert.equal(normal.schedule.status, 'PROCESSED');
      assert.equal(advising.workflow.label, 'Draft');
      assert.equal(advising.advisor.email, accounts.advisor.email);
      const unassigned = list.students.find(s => s.studentId === directoryStudent.studentId);
      assert.equal(unassigned.workflow.label, 'Not Started');
      assert.match(unassigned.workflow.blockingStep, /Coordinator/);
      for (const row of list.students) {
        for (const field of ['fullName','email','studentId','studentType','major','currentSemester','accountStatus','workflow','lastUpdatedAt']) assert.notEqual(row[field], undefined, field);
      }
      const admin = await request('admin', 'GET', '/coordinator/students', undefined, 200);
      assert.equal(admin.count, list.count);
      await request('advisor', 'GET', '/coordinator/students', undefined, 403);
      await request('swap-a', 'GET', '/coordinator/students', undefined, 403);
      await request(null, 'GET', '/coordinator/students', undefined, 401);
    });
    await check(6, 'Workflow label follows a submitted and withdrawn swap', 'Schedule Assigned → Swap Request Open → Swap Withdrawn', async () => {
      const route = '/schedules/me/swap-requests';
      const created = await request('swap-a', 'POST', route, { desiredTemplateIds: [String(env.fixtures.templates.g2._id)] }, 201);
      const row = async () => (await request('admin', 'GET', `/coordinator/students?search=${accounts['swap-a'].studentId}`, undefined, 200)).students[0];
      assert.equal((await row()).workflow.label, 'Swap Request Open');
      await request('swap-a', 'DELETE', `${route}/${created.requestId}`, undefined, 200);
      assert.equal((await row()).workflow.label, 'Swap Withdrawn');
    });
    await check(7, 'Search student ID, full name, email, partial case and no match', 'correct matching rows only', async () => {
      const target = accounts.extra;
      for (const search of [target.studentId, target.email.toUpperCase(), 'Week1 extra', 'extra@student.guc']) {
        const data = await request('admin', 'GET', `/coordinator/students?search=${encodeURIComponent(search)}`, undefined, 200);
        assert.ok(data.students.some(s => s.studentId === target.studentId), search);
      }
      assert.equal((await request('admin', 'GET', '/coordinator/students?search=does-not-exist', undefined, 200)).count, 0);
      await request('admin', 'GET', '/coordinator/students?search=x&unsupported=1', undefined, 400);
    });
    await check(8, 'All eight filters, intersections, invalid values and empty results', 'every row satisfies the filter; invalid query 400', async () => {
      const cases = [
        ['studentType=ADVISING', r => r.studentType === 'ADVISING'],
        [`advisor=${encodeURIComponent(accounts.advisor.email)}`, r => r.advisor?.email === accounts.advisor.email],
        ['advisor=unassigned', r => !r.advisor],
        ['major=CS', r => r.major === 'CS'],
        ['major=DMET', r => r.major === 'DMET'],
        ['currentSemester=5', r => r.currentSemester === 5],
        ['currentSemester=7', r => r.currentSemester === 7],
        ['academicStanding=PROBATION', r => r.academicStanding === 'PROBATION'],
        ['workflowStatus=Draft', r => r.workflow.label === 'Draft'],
        ['workflowStatus=Not%20Started', r => r.workflow.label === 'Not Started'],
        ['blockingStep=coordinator', r => String(r.workflow.blockingStep || '').toLowerCase().includes('coordinator')],
        ['accountStatus=ACTIVE', r => r.accountStatus === 'ACTIVE'],
        ['accountStatus=INACTIVE', r => r.accountStatus === 'INACTIVE'],
      ];
      for (const [query, predicate] of cases) {
        const data = await request('coordinator', 'GET', `/coordinator/students?${query}`, undefined, 200);
        assert.ok(data.count > 0, query);
        assert.ok(data.students.every(predicate), query);
      }
      const combined = await request('coordinator', 'GET', '/coordinator/students?studentType=ADVISING&academicStanding=PROBATION&major=CS', undefined, 200);
      assert.equal(combined.count, 1);
      assert.equal(combined.students[0].studentId, accounts.probation.studentId);
      assert.equal((await request('coordinator', 'GET', '/coordinator/students?studentType=NORMAL&academicStanding=PROBATION', undefined, 200)).count, 0);
      for (const query of ['studentType=INVALID','currentSemester=11','accountStatus=DISABLED','unexpected=1']) await request('coordinator', 'GET', `/coordinator/students?${query}`, undefined, 400);
    });
    await check(8, 'Blocking-step search is case-insensitive like student search', 'mixed-case query returns matching rows', async () => {
      const data = await request('coordinator', 'GET', '/coordinator/students?blockingStep=Coordinator', undefined, 200);
      assert.ok(data.count > 0, 'mixed-case blocking-step search returned no rows');
      assert.ok(data.students.every(r => String(r.workflow.blockingStep || '').toLowerCase().includes('coordinator')));
    });
    await check(9, 'Open selected result, malformed/nonexistent IDs and role guards', 'detail matches result; 400/404/403/401', async () => {
      const target = accounts.extra.studentId;
      const searched = await request('admin', 'GET', `/coordinator/students?search=${target}`, undefined, 200);
      const detail = await request('admin', 'GET', `/coordinator/students/${target}`, undefined, 200);
      assert.equal(detail.studentId, searched.students[0].studentId);
      assert.equal(detail.workflow.label, searched.students[0].workflow.label);
      await request('coordinator', 'GET', `/coordinator/students/${target}`, undefined, 200);
      await request('admin', 'GET', '/coordinator/students/bad-id', undefined, 400);
      await request('admin', 'GET', '/coordinator/students/99-99999', undefined, 404);
      await request('advisor', 'GET', `/coordinator/students/${target}`, undefined, 403);
      await request(null, 'GET', `/coordinator/students/${target}`, undefined, 401);
    });
    await check(10, 'Admin deactivates and reactivates while preserving related records', 'status persists; inactive login 403; records remain', async () => {
      const key = 'swap-b', userId = accounts[key].userId;
      const route = `/coordinator/users/${userId}/account-status`;
      const beforeSchedule = await models.Schedule.findById(schedules[key]._id).lean();
      await request('coordinator', 'PATCH', route, { accountStatus: 'INACTIVE' }, 403);
      await request('admin', 'PATCH', route, { accountStatus: 'INVALID' }, 400);
      await request('admin', 'PATCH', route, { accountStatus: 'INACTIVE', role: 'ADMINISTRATOR' }, 400);
      await request('admin', 'PATCH', '/coordinator/users/not-an-id/account-status', { accountStatus: 'INACTIVE' }, 400);
      await request('admin', 'PATCH', '/coordinator/users/000000000000000000000000/account-status', { accountStatus: 'INACTIVE' }, 404);
      await request('admin', 'PATCH', route, { accountStatus: 'INACTIVE' }, 200);
      assert.equal((await models.User.findById(userId)).accountStatus, 'INACTIVE');
      await request(null, 'POST', '/auth/login', { email: accounts[key].email, password }, 403);
      assert.equal((await request('admin', 'GET', `/coordinator/students?search=${accounts[key].studentId}`, undefined, 200)).students[0].accountStatus, 'INACTIVE');
      assert.equal(String((await models.Schedule.findById(schedules[key]._id)).student), String(beforeSchedule.student));
      await request('admin', 'PATCH', route, { accountStatus: 'ACTIVE' }, 200);
      await login(key);
      assert.equal((await models.User.findById(userId)).accountStatus, 'ACTIVE');
    });
    await check(10, 'Deactivated account cannot use its previously issued token', '401 or 403 after deactivation', async () => {
      const key = 'swap-b', route = `/coordinator/users/${accounts[key].userId}/account-status`;
      await request('admin', 'PATCH', route, { accountStatus: 'INACTIVE' }, 200);
      try {
        const response = await fetch(`${env.api}/api/profile/me`, { headers: { Authorization: `Bearer ${tokens[key]}` } });
        observed.push({ actor: key, method: 'GET', route: '/profile/me', status: response.status });
        assert.ok([401, 403].includes(response.status), `existing token returned ${response.status}`);
      } finally { await request('admin', 'PATCH', route, { accountStatus: 'ACTIVE' }, 200); }
    });
  } finally {
    fs.writeFileSync(output, JSON.stringify({ database: env.dbName, isolated: true, results }, null, 2));
    await env.close();
  }
  const failed = results.filter(result => result.status === 'FAIL').length;
  console.log(`${results.length - failed}/${results.length} checks passed. Results: ${output}`);
  if (failed) process.exitCode = 1;
}

run().catch(error => { console.error(error); process.exitCode = 1; });
