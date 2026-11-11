// Controlled read-scope regression. No environment/configured database is read;
// model queries are in-memory stubs and all unexpected writes fail immediately.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const mongoose = require("mongoose");
mongoose.connect = mongoose.createConnection = () => { throw new Error("Database connections are forbidden in this test."); };
const { deriveWorkflow } = require("../../src/services/advisingStudentService");

const objectId = number => number.toString(16).padStart(24, "0");
const term = { _id: objectId(1), academicYear: "2026/2027", season: "WINTER" };
const now = new Date("2026-11-10T12:00:00Z");
let activeTerm = term;
let termWait;
let documents = {};
let queries = [];
const matches = (record, filter) => Object.entries(filter).every(([key, value]) => {
  if (key === "$or") return value.some(part => matches(record, part));
  if (value && typeof value === "object" && "$in" in value) return value.$in.some(id => String(id) === String(record[key]));
  return String(record[key]) === String(value);
});
const model = name => ({
  find(filter = {}) {
    const entry = { model: name, filter: structuredClone(filter), populate: [], sort: null, returned: 0 };
    queries.push(entry);
    const query = {
      populate(...args) { entry.populate.push(args); return query; },
      sort(order) { entry.sort = order; return query; },
      async lean() {
        let rows = (documents[name] || []).filter(record => matches(record, filter));
        if (entry.sort) {
          const [key, direction] = Object.entries(entry.sort)[0];
          rows = [...rows].sort((a, b) => (a[key] < b[key] ? -1 : a[key] > b[key] ? 1 : 0) * direction);
        }
        entry.returned = rows.length;
        return structuredClone(rows);
      },
    };
    return query;
  },
});
const sourcePath = path.resolve(__dirname, "../../src/services/coordinatorStudentService.js");
const realRequire = Module.createRequire(sourcePath);
const serviceModule = new Module(sourcePath);
serviceModule.filename = sourcePath;
serviceModule.paths = Module._nodeModulePaths(path.dirname(sourcePath));
serviceModule.require = request => {
  if (request.startsWith("../models/")) return model(request.slice("../models/".length));
  if (request === "./academicTermService") return { getCurrentActiveAcademicTerm: () => termWait || Promise.resolve(activeTerm) };
  if (request === "./advisingStudentService") return { deriveWorkflow };
  if (["./emailService", "./notificationService"].includes(request)) return new Proxy({}, { get() { return () => { throw new Error("Notifications are forbidden in a read test."); }; } });
  return realRequire(request);
};
serviceModule._compile(fs.readFileSync(sourcePath, "utf8"), sourcePath);
const { listStudents, getStudentDetails } = serviceModule.exports;

function fixture() {
  documents = Object.fromEntries(["Student", "AdvisorAssignment", "Schedule", "WholeScheduleSwapRequest", "SlotChangeRequest", "MandatoryCourseRemovalRequest", "ExtraHoursRequest"].map(name => [name, []]));
  const addStudent = (index, type = "ADVISING", status) => {
    const student = { _id: objectId(100 + index), studentId: `61-${String(index).padStart(5, "0")}`, studentType: type, major: index % 2 ? "CS" : "DMET", currentSemester: 7, academicStanding: "GOOD_ACADEMIC_STANDING", updatedAt: now,
      user: { _id: objectId(2000 + index), fullName: `Student ${index}`, email: `student${index}@student.guc.edu.eg`, accountStatus: "ACTIVE" } };
    documents.Student.push(student);
    if (status) documents.Schedule.push({ _id: objectId(3000 + index), student: student._id, academicTerm: term._id, scheduleType: type, status, studyGroup: 2, registeredCreditHours: 18, standardScheduleTemplate: type === "NORMAL" ? objectId(4000 + index) : null, updatedAt: now });
    return student;
  };
  const students = [addStudent(1, "NORMAL"), addStudent(2, "NORMAL", "PROCESSED"), addStudent(3, "NORMAL", "PROCESSED"), addStudent(4, "NORMAL", "PROCESSED"), addStudent(5), addStudent(6, "ADVISING", "DRAFT"), addStudent(7, "ADVISING", "READY_FOR_STUDENT_REVIEW"), addStudent(8, "ADVISING", "DRAFT"), addStudent(9, "ADVISING", "DRAFT"), addStudent(10, "ADVISING", "DRAFT"), addStudent(11, "ADVISING", "DRAFT"), addStudent(12, "ADVISING", "PROCESSED"), addStudent(13, "ADVISING", "DRAFT")];
  documents.WholeScheduleSwapRequest.push(
    { requester: students[2]._id, academicTerm: term._id, status: "OPEN", updatedAt: new Date(now.getTime() + 100) },
    { requester: students[2]._id, academicTerm: term._id, status: "WITHDRAWN", updatedAt: new Date(now.getTime() - 100) },
    { requester: objectId(9000), completedByStudent: students[3]._id, academicTerm: term._id, status: "COMPLETED", updatedAt: now },
  );
  documents.MandatoryCourseRemovalRequest.push({ student: students[7]._id, status: "PENDING", updatedAt: now });
  documents.ExtraHoursRequest.push(
    { student: students[8]._id, academicTerm: term._id, requestStatus: "OPEN", decisionStatus: "PENDING", settlementStatus: "NONE", updatedAt: now },
    { student: students[9]._id, academicTerm: term._id, requestStatus: "OPEN", decisionStatus: "APPROVED", settlementStatus: "AWAITING_PAYMENT_CHOICE", updatedAt: now },
  );
  documents.SlotChangeRequest.push(
    { student: students[10]._id, schedule: objectId(3011), status: "PENDING", updatedAt: now },
    { student: students[11]._id, schedule: objectId(3012), status: "PENDING", updatedAt: now },
    // Old/discarded schedule requests must not block the current draft.
    { student: students[12]._id, schedule: objectId(9999), status: "PENDING", updatedAt: now },
  );
  documents.AdvisorAssignment.push({ student: students[5]._id, status: "ACTIVE", updatedAt: now,
    advisor: { _id: objectId(6000), user: { fullName: "Advisor Example", email: "advisor@guc.edu.eg" } } });
  activeTerm = term;
  queries = [];
  return students;
}

let passed = 0;
const test = async (name, run) => { await run(); passed++; console.log(`PASS ${name}`); };
(async () => {
  await test("Narrow details exactly match directory rows across normal and advising workflow states", async () => {
    const students = fixture();
    const directory = await listStudents();
    assert.equal(directory.count, 13);
    for (const student of students) assert.deepEqual(await getStudentDetails(student.studentId), directory.students.find(row => row.studentId === student.studentId));
    const status = index => directory.students.find(row => row.studentId === students[index - 1].studentId).workflow.status;
    assert.equal(status(1), "NOT_STARTED"); assert.equal(status(2), "Schedule Assigned");
    assert.equal(status(3), "Swap Request Open"); assert.equal(status(4), "Swap Completed");
    assert.equal(status(5), "NOT_STARTED"); assert.equal(status(6), "DRAFT");
    assert.equal(status(7), "READY_FOR_STUDENT_REVIEW"); assert.equal(status(8), "DRAFT");
    assert.equal(status(9), "PENDING_APPROVAL"); assert.equal(status(10), "AWAITING_PAYMENT_CHOICE");
    assert.equal(status(11), "CHANGE_REQUEST_PENDING"); assert.equal(status(12), "PROCESSED"); assert.equal(status(13), "DRAFT");
  });

  await test("Every detail query is limited to the selected student, including both swap participants", async () => {
    const students = fixture();
    const target = students[3];
    await getStudentDetails(target.studentId);
    assert.equal(queries.length, 7);
    assert.deepEqual(queries[0].filter, { studentId: target.studentId });
    assert.equal(queries[0].returned, 1);
    assert.deepEqual(queries[0].populate, [["user", "fullName email accountStatus"]]);
    for (const entry of queries.slice(1)) {
      if (entry.model === "WholeScheduleSwapRequest") assert.deepEqual(entry.filter.$or, [{ requester: { $in: [target._id] } }, { completedByStudent: { $in: [target._id] } }]);
      else assert.deepEqual(entry.filter.student, { $in: [target._id] }, entry.model);
    }
    assert.equal(queries.find(entry => entry.model === "WholeScheduleSwapRequest").sort.updatedAt, -1);
    assert.equal(queries.find(entry => entry.model === "AdvisorAssignment").filter.status, "ACTIVE");
    for (const name of ["Schedule", "ExtraHoursRequest", "WholeScheduleSwapRequest"]) assert.equal(queries.find(entry => entry.model === name).filter.academicTerm, term._id);
  });

  await test("Detail reads stay at one student when the directory contains one thousand rows", async () => {
    const [target] = fixture();
    const prototype = structuredClone(target);
    for (let index = 20; index < 1007; index++) documents.Student.push({ ...prototype, _id: objectId(20000 + index), studentId: `62-${String(index).padStart(5, "0")}` });
    await listStudents();
    assert.equal(queries[0].returned, 1000);
    queries = [];
    await getStudentDetails(target.studentId);
    assert.equal(queries[0].returned, 1);
    assert.equal(queries.find(entry => entry.model === "Schedule").filter.student.$in.length, 1);
  });

  await test("Missing student and orphaned user retain the same 404 contract", async () => {
    const [target] = fixture();
    await assert.rejects(getStudentDetails("99-99999"), error => error.statusCode === 404 && error.message === "Student not found.");
    target.user = null;
    await assert.rejects(getStudentDetails(target.studentId), error => error.statusCode === 404 && error.message === "Student not found.");
  });

  await test("No-current-term details retain list parity and skip term-dependent queries", async () => {
    const students = fixture();
    activeTerm = null;
    const directory = await listStudents();
    assert.equal(directory.academicTerm, null);
    queries = [];
    assert.deepEqual(await getStudentDetails(students[5].studentId), directory.students.find(row => row.studentId === students[5].studentId));
    for (const name of ["Schedule", "ExtraHoursRequest", "WholeScheduleSwapRequest"]) assert(!queries.some(entry => entry.model === name));
  });

  await test("Directory search/filter behavior still uses all rows and unchanged response fields", async () => {
    fixture();
    const result = await listStudents({ search: "Student 6", studentType: "ADVISING", major: "DMET", currentSemester: 7, accountStatus: "ACTIVE" });
    assert.deepEqual(Object.keys(result), ["academicTerm", "count", "students"]);
    assert.equal(result.count, 1);
    assert.equal(result.students[0].studentId, "61-00006");
    assert.equal(result.students[0].advisor.fullName, "Advisor Example");
    assert.deepEqual(queries[0].filter, { studentType: "ADVISING", major: "DMET", currentSemester: 7 });
    assert.equal(queries[0].returned, 4);
  });

  await test("Reopened/settlement-ready states and withdrawn/expired swaps retain detail parity", async () => {
    const students = fixture();
    for (const status of ["REOPENED", "DEFERRED_TO_NEXT_INSTALLMENT", "READY_TO_PROCESS"]) {
      documents.Schedule.find(schedule => schedule.student === students[5]._id).status = status;
      const directory = await listStudents();
      const detail = await getStudentDetails(students[5].studentId);
      assert.deepEqual(detail, directory.students.find(row => row.studentId === students[5].studentId));
      assert.equal(detail.workflow.status, status);
    }
    for (const status of ["WITHDRAWN", "EXPIRED"]) {
      documents.WholeScheduleSwapRequest[0].status = status;
      const directory = await listStudents();
      const detail = await getStudentDetails(students[2].studentId);
      assert.deepEqual(detail, directory.students.find(row => row.studentId === students[2].studentId));
      assert.equal(detail.workflow.label, status === "WITHDRAWN" ? "Swap Withdrawn" : "Swap Expired");
    }
  });

  await test("Student-field filters preserve result parity while narrowing every related query", async () => {
    const students = fixture();
    students[4].currentSemester = 5;
    students[4].academicStanding = "PROBATION";
    students[6].user.accountStatus = "INACTIVE";
    const all = await listStudents();
    const allIndexes = Array.from({ length: 13 }, (_, index) => index + 1);
    const cases = [
      { filters: { studentType: "normal" }, query: { studentType: "NORMAL" }, matches: [1, 2, 3, 4] },
      { filters: { major: "cS" }, query: { major: "CS" }, matches: [1, 3, 5, 7, 9, 11, 13] },
      { filters: { currentSemester: "5" }, query: { currentSemester: 5 }, matches: [5] },
      { filters: { academicStanding: "probation" }, query: { academicStanding: "PROBATION" }, matches: [5] },
      { filters: { studentType: "advising", major: "dmet", currentSemester: "07", academicStanding: "good_academic_standing" }, query: { studentType: "ADVISING", major: "DMET", academicStanding: "GOOD_ACADEMIC_STANDING", currentSemester: 7 }, matches: [6, 8, 10, 12] },
      { filters: { currentSemester: 9 }, query: { currentSemester: 9 }, matches: [] },
      // The HTTP validator trims input. Direct service calls preserve the old
      // post-filter's untrimmed semantics rather than silently changing them.
      { filters: { studentType: " advising " }, query: { studentType: " ADVISING " }, matches: [] },
      { filters: { studentType: "", major: null, currentSemester: 0, academicStanding: undefined }, query: {}, matches: allIndexes },
      { filters: { currentSemester: "invalid-number" }, query: {}, matches: [], scoped: allIndexes },
      { filters: { search: "Student 6", major: "dmet" }, query: { major: "DMET" }, matches: [6], scoped: [2, 4, 6, 8, 10, 12] },
      { filters: { accountStatus: "inactive" }, query: {}, matches: [7], scoped: allIndexes },
    ];
    for (const example of cases) {
      queries = [];
      const result = await listStudents(example.filters);
      const expectedIds = example.matches.map(index => students[index - 1].studentId);
      assert.deepEqual(result.students, all.students.filter(row => expectedIds.includes(row.studentId)), JSON.stringify(example.filters));
      assert.equal(result.count, expectedIds.length);
      assert.deepEqual(queries[0].filter, example.query);
      const scoped = (example.scoped || example.matches).map(index => students[index - 1]._id);
      for (const query of queries.slice(1)) {
        if (query.model === "WholeScheduleSwapRequest") {
          assert.deepEqual(query.filter.$or, [{ requester: { $in: scoped } }, { completedByStudent: { $in: scoped } }]);
        } else assert.deepEqual(query.filter.student, { $in: scoped }, query.model);
      }
    }
  });

  await test("Independent Student read starts before academic-term lookup resolves", async () => {
    fixture();
    let release;
    termWait = new Promise(resolve => { release = resolve; });
    try {
      const pendingRead = listStudents();
      assert(queries.some(query => query.model === "Student"), "Student query must not wait for term lookup");
      release(term);
      const result = await pendingRead;
      assert.equal(result.count, 13);
    } finally { termWait = undefined; }
  });
  console.log(`${passed} controlled student-read scope/parity checks passed. No database or timings used.`);
})().catch(error => { console.error(error); process.exitCode = 1; });
