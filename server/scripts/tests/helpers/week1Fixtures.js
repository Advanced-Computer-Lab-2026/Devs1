// Week 1 only. Insert-only fixtures; never connects to the configured application DB.
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const models = Object.fromEntries(['User', 'Student', 'Advisor', 'AdvisorAssignment', 'AcademicTerm', 'Course',
  'CourseOffering', 'StandardScheduleTemplate', 'Schedule', 'AcademicRecord', 'GraduationPlan',
  'ExtraHoursRequest', 'WholeScheduleSwapRequest', 'FinancialRecord', 'Installment', 'WalletTransaction'].map(name => [name, require(`../../../src/models/${name}`)]));
const id = name => createHash('sha256').update(`devs1-week1-v1:${name}`).digest('hex').slice(0, 24);
const password = 'Test1234!';

async function seedWeek1() {
  assert.match(mongoose.connection.name, /^devs1_week1_(test|manual)(_[a-z0-9]+)?$/);
  const created = [];
  async function put(name, key, data) {
    const Model = models[name];
    const existing = await Model.findById(id(key));
    if (existing) return existing;
    const document = await Model.create({ _id: id(key), ...data });
    created.push({ model: name, key, id: String(document._id) });
    return document;
  }
  const now = Date.now(), day = 86400000;
  const dates = offset => ({ termStartDate: new Date(now + (offset - 10) * day), termEndDate: new Date(now + (offset + 120) * day),
    teachingStartDate: new Date(now + (offset - 5) * day), teachingEndDate: new Date(now + (offset + 100) * day),
    registrationStartDate: new Date(now + (offset - 20) * day), registrationEndDate: new Date(now + (offset + 20) * day),
    advisingStartDate: new Date(now + (offset - 10) * day), advisingDeadline: new Date(now + (offset + 20) * day),
    wholeScheduleSwapDeadline: new Date(now + (offset + 20) * day) });
  const term = await put('AcademicTerm', 'term', { academicYear: '2026/2027', season: 'WINTER', ...dates(0) });
  const previous = await put('AcademicTerm', 'previous', { academicYear: '2025/2026', season: 'WINTER', ...dates(-370) });
  const accounts = {};
  const hash = await bcrypt.hash(password, 10);
  async function user(key, role) {
    const email = `week1.${key}@${role === 'STUDENT' ? 'student.guc.edu.eg' : 'guc.edu.eg'}`;
    const result = await put('User', `user:${key}`, { username: `week1.${key}`, fullName: `Week1 ${key}`, email, passwordHash: hash, role });
    accounts[key] = { email, role, userId: String(result._id) };
    return result;
  }
  const coordinator = await user('coordinator', 'COORDINATOR');
  await user('admin', 'ADMINISTRATOR');
  const advisorUser = await user('advisor', 'ADVISOR');
  const advisor = await put('Advisor', 'advisor', { user: advisorUser._id });
  const advisor2User = await user('advisor2', 'ADVISOR');
  const advisor2 = await put('Advisor', 'advisor2', { user: advisor2User._id });
  const courses = {}, offerings = {};
  const defs = [ ['swap', 'WONE 501', 6, true], ['different', 'WONE 502', 6, true],
    ...[1,2,3,4,5].map(n => [`base${n}`, `WONE ${510+n}`, 6, false]),
    ['new3', 'WONE 521', 3, false], ['new4', 'WONE 522', 4, false], ['new5', 'WONE 523', 5, false],
    ['repeat', 'WONE 524', 3, false], ['passed', 'WONE 525', 6, false] ];
  for (const [key, code, hours, components] of defs) {
    const course = await put('Course', `course:${key}`, { code, name: `Week1 ${key}`, creditHours: hours,
      lectureHours: components ? 2 : hours, tutorialHours: components ? 2 : 0, labHours: components ? 2 : 0,
      courseType: 'CORE', faculty: 'MET', majors: ['CS'], recommendedSemester: 5, offeringSeasons: ['WINTER'] });
    courses[key] = course;
    const groups = [];
    for (const group of components ? [1,2,3] : [1]) {
      for (const [index, type] of (components ? ['LECTURE','TUTORIAL','LAB'] : Array(Math.ceil(hours/2)).fill('LECTURE')).entries()) {
        groups.push({ type, major: 'CS', groupNumber: group, ...(type === 'TUTORIAL' ? { lectureGroupNumber: group } : {}),
          day: ['SUNDAY','MONDAY','TUESDAY'][index], startTime: ['08:15','10:00','11:45'][group-1],
          endTime: ['09:45','11:30','13:15'][group-1], room: type === 'LECTURE' ? 'H1' : 'c2.101',
          frequency: !components && hours % 2 && index === Math.ceil(hours/2)-1 ? 'BIWEEKLY' : 'WEEKLY',
          maximumCapacity: 50, assignedStudentCount: key === 'base1' ? 1 : key === 'swap' ? (group === 1 ? 2 : group === 2 ? 3 : 0) : key === 'different' && group === 2 ? 1 : 0 });
      }
    }
    offerings[key] = await put('CourseOffering', `offering:${key}`, { course: course._id, academicTerm: term._id,
      publicationStatus: 'PUBLISHED', instructors: [{ fullName: 'Week1 Instructor', email: 'week1.instructor@guc.edu.eg', role: 'DOCTOR' }],
      eligibleGroups: (components ? [1,2,3] : [1]).map(group => ({ major: 'CS', semester: 5, studyGroup: String(group) })), groups });
    assert.deepEqual(require('../../../src/services/courseOfferingService').buildCurriculumWarnings(course, offerings[key].groups, offerings[key].eligibleGroups), [], `Published offering ${code} must satisfy curriculum rules`);
  }
  const entry = (key, group) => ({ course: courses[key]._id, courseOffering: offerings[key]._id, creditHours: courses[key].creditHours,
    ...(group ? { lectureGroupNumber: group, tutorialGroupNumber: group, labGroupNumber: group } : {}) });
  const templates = {};
  for (const [key, group, course] of [['g1',1,'swap'],['g2',2,'swap'],['g3',3,'swap'],['mismatch',2,'different']]) {
    templates[key] = await put('StandardScheduleTemplate', `template:${key}`, { academicTerm: term._id,
      major: 'CS', semester: 5, studyGroup: String(group), groupNumber: group, name: `Week1 ${key}`,
      courses: [entry(course, group)], registeredCreditHours: 6, publicationStatus: 'PUBLISHED' });
  }
  const oldOffering = await put('CourseOffering', 'offering:old', { ...offerings.swap.toObject(), _id: id('offering:old'), academicTerm: previous._id,
    groups: offerings.swap.groups.map(row => ({...row.toObject(),assignedStudentCount:row.groupNumber === 2 ? 1 : 0})) });
  templates.old = await put('StandardScheduleTemplate', 'template:old', { ...templates.g2.toObject(), _id: id('template:old'),
    academicTerm: previous._id, courses: [{ ...entry('swap', 2), courseOffering: oldOffering._id }], name: 'Week1 old term' });
  const students = {}, schedules = {};
  let number = 10000;
  async function student(key, type, input = {}) {
    const u = await user(key, 'STUDENT');
    const s = await put('Student', `student:${key}`, { user: u._id, studentId: `98-${++number}`, studentType: type,
      major: 'CS', currentSemester: 5, gpa: 2, academicStanding: 'GOOD_ACADEMIC_STANDING', ...input });
    students[key] = s;
    Object.assign(accounts[key], { studentId: s.studentId, studentObjectId: String(s._id) });
    return s;
  }
  for (const [key, templateKey, status] of [['swap-a','g1','PROCESSED'],['swap-b','g2','PROCESSED'],['swap-c','g2','PROCESSED'],['swap-option','g3','PROCESSED'],
    ['swap-same','g1','PROCESSED'],['swap-mismatch','mismatch','PROCESSED'],['swap-draft','g2','DRAFT'],['swap-old','old','PROCESSED']]) {
    const template = templates[templateKey];
    const s = await student(key, 'NORMAL', { studyGroup: template.studyGroup });
    schedules[key] = await put('Schedule', `schedule:${key}`, { student: s._id, academicTerm: key === 'swap-old' ? previous._id : term._id,
      scheduleType: 'STANDARD', status, standardScheduleTemplate: template._id, entries: template.courses.toObject(),
      registeredCreditHours: 6, processedAt: status === 'PROCESSED' ? new Date() : undefined });
  }
  for (const key of ['remove','remove-coordinator','extra','repeat','graduate','probation','reject','ui-extra','ui-remove']) {
    const s = await student(key, 'ADVISING', key === 'probation' ? { academicStanding: 'PROBATION', gpa: 4 } : {});
    await put('AdvisorAssignment', `assignment:${key}`, { student: s._id, advisor: advisor._id, assignedBy: coordinator._id });
    const removal = key.includes('remove');
    const entries = (removal ? ['base1','base2'] : ['base1','base2','base3','base4','base5']).map(k => entry(k));
    if (removal) entries[1].isMandatory = true;
    if (key === 'remove-coordinator') entries[0].lectureGroupNumber = 1;
    schedules[key] = await put('Schedule', `schedule:${key}`, { student: s._id, academicTerm: term._id,
      scheduleType: 'ADVISING', status: 'DRAFT', entries, registeredCreditHours: removal ? 12 : 30 });
    if (removal) {
      await put('AcademicRecord', `failed:${key}`, { student: s._id, course: courses.base2._id, academicTerm: previous._id, status: 'FAILED', grade: 'F', creditHours: 6 });
      await put('AcademicRecord', `passed:${key}`, { student: s._id, course: courses.passed._id, academicTerm: previous._id, status: 'COMPLETED', grade: 'A', creditHours: 6 });
    }
    if (key === 'repeat') {
      await put('AcademicRecord', 'failed', { student: s._id, course: courses.repeat._id, academicTerm: previous._id, status: 'FAILED', grade: 'F', creditHours: 3 });
      await put('AcademicRecord', 'passed', { student: s._id, course: courses.passed._id, academicTerm: previous._id, status: 'COMPLETED', grade: 'A', creditHours: 6 });
    }
    if (key === 'graduate') await put('GraduationPlan', 'graduate-plan', { student: s._id, createdByAdvisor: advisor._id, status: 'ACCEPTED',
      terms: [{ academicTerm: term._id, totalCreditHours: 4, courses: [{ course: courses.new4._id, academicTerm: term._id, creditHours: 4 }] }],
      responseNote: 'Week1 synthetic accepted-plan fixture', decidedBy: coordinator._id, decidedAt: new Date() });
  }
  // Filter coverage is historical synthetic data, not a claim that Week 2 payment workflows ran.
  const filterRequests = {};
  for (const [key, decision, option, status] of [['pending','PENDING',null,'NONE'], ['approved','APPROVED',null,'AWAITING_PAYMENT_CHOICE'],
    ['rejected','REJECTED',null,'NONE'], ['wallet','APPROVED','WALLET','PAID'], ['gateway','APPROVED','GATEWAY','FAILED'],
    ['deferred','APPROVED','DEFERRED','DEFERRED_TO_NEXT_INSTALLMENT']]) {
    const filterCourse = await put('Course', `filter-course:${key}`, { code: `WONE ${530 + Object.keys(filterRequests).length}`,
      name: `Week1 filter ${key}`, creditHours: 3, lectureHours: 3, tutorialHours: 0, labHours: 0,
      courseType: 'CORE', faculty: 'MET', majors: ['CS'], recommendedSemester: 5, offeringSeasons: ['WINTER'] });
    filterRequests[key] = await put('ExtraHoursRequest', `filter:${key}`, { student: students.extra._id,
      requestingAdvisor: key === 'rejected' ? advisor2._id : advisor._id, academicTerm: previous._id,
      requestedItems: [{ course: filterCourse._id, requestedHours: 3, pricingCategory: 'NEW_COURSE', pricePerHour: 800, subtotal: 2400 }],
      totalRequestedHours: 3, standardCreditHourAllowance: 30, totalAllowedCreditHours: 33, totalCost: 2400,
      eligibilitySnapshot: { probationStudent: false, graduatingWithinOneYear: false, currentCreditHours: 30, resultingCreditHours: 33, maximumCreditHours: 33, eligible: true },
      decisionStatus: decision, settlementStatus: status, ...(option ? { settlementOption: option } : {}),
      ...(decision !== 'PENDING' ? { decisionNote: `Week1 synthetic filter ${key}`, decidedBy: coordinator._id, decidedAt: new Date() } : {}) });
  }
  await put('WalletTransaction', 'wallet:refund', { student: students.extra._id, type: 'REFUND_CREDIT', amount: 700,
    balanceAfterTransaction: 700, extraHoursRequest: filterRequests.wallet._id, reference: 'week1-refund',
    transactionDate: new Date('2026-09-01T10:00:00Z') });
  await put('WalletTransaction', 'wallet:payment', { student: students.extra._id, type: 'PAYMENT_DEBIT', amount: 200,
    balanceAfterTransaction: 500, extraHoursRequest: filterRequests.wallet._id, reference: 'week1-payment',
    transactionDate: new Date('2026-09-02T10:00:00Z') });
  if (students.extra.walletBalance !== 500) {
    await models.Student.updateOne({ _id: students.extra._id }, { $set: { walletBalance: 500 } }, { runValidators: true });
    students.extra.walletBalance = 500;
  }
  // Verify every model reference resolves, including arrays and nested subdocuments.
  for (const Model of Object.values(models)) {
    for (const doc of await Model.find()) {
      await doc.validate();
      async function refs(schema, value) {
        for (const [key, path] of Object.entries(schema.paths)) {
          const v = value?.[key];
          if (path.options.ref && v != null) assert.ok(await mongoose.model(path.options.ref).exists({ _id: v }), `${Model.modelName}.${key} reference`);
          if (path.schema && v) for (const sub of Array.isArray(v) ? v : [v]) await refs(path.schema, sub);
        }
      }
      await refs(Model.schema, doc);
    }
  }
  return { term, previous, accounts, advisor, advisor2, students, schedules, courses, offerings, templates, filterRequests, created };
}
module.exports = { seedWeek1, models, id, password };
