// Controlled read regression. Models are projection/population-aware in-memory
// stubs; no configured database, credentials, seeds or index operations are used.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const mongoose = require("mongoose");
mongoose.connect = mongoose.createConnection = () => { throw new Error("Database access is forbidden."); };
const servicePath = path.resolve(__dirname, "../../src/services/advisingStudentService.js");
const goldenPath = path.join(__dirname, "fixtures/advisingReadContract.json");
const realRequire = Module.createRequire(servicePath);
const id = number => number.toString(16).padStart(24, "0");
const stamp = new Date("2026-11-10T12:00:00Z");
const term = { _id: id(1), academicYear: "2026/2027", season: "WINTER", advisingStartDate: new Date("2020-01-01"), advisingDeadline: new Date("2100-01-01") };
let activeTerm = term;
let termWait;
let documents;
let queries;
let populationReads;
let failingModel;

const matches = (record, filter) => Object.entries(filter).every(([key, value]) => {
  if (key === "$or") return value.some(part => matches(record, part));
  if (value && typeof value === "object" && "$in" in value) return value.$in.some(item => String(item) === String(record[key]));
  if (value && typeof value === "object" && "$nin" in value) return !value.$nin.some(item => String(item) === String(record[key]));
  return value === null ? record[key] == null : String(record[key]) === String(value);
});
const project = (record, fields) => {
  if (!fields) return structuredClone(record);
  const result = record._id === undefined ? {} : { _id: record._id };
  for (const field of fields.split(/\s+/).filter(Boolean)) if (field in record) result[field] = structuredClone(record[field]);
  return result;
};
const referenceModels = { user: "User", advisor: "Advisor", course: "Course", academicTerm: "AcademicTerm", bachelorProject: "BachelorProject" };
const populate = (rows, options) => {
  const spec = typeof options === "string" ? { path: options } : options;
  const modelName = referenceModels[spec.path];
  assert(modelName, `Unexpected population path: ${spec.path}`);
  const keys = [...new Set(rows.map(row => row[spec.path]).filter(Boolean).map(String))];
  if (keys.length) populationReads.push(modelName);
  let targets = (documents[modelName] || []).filter(row => keys.includes(String(row._id))).map(row => project(row, spec.select));
  if (spec.populate) targets = populate(targets, spec.populate);
  const lookup = new Map(targets.map(row => [String(row._id), row]));
  return rows.map(row => ({ ...row, [spec.path]: structuredClone(lookup.get(String(row[spec.path])) || null) }));
};
function query(model, filter = {}, single = false) {
  const entry = { model, filter: structuredClone(filter), select: null, populates: [], limit: null, sort: null };
  queries.push(entry);
  const read = {
    select(fields) { entry.select = fields; return read; },
    populate(options, fields) { entry.populates.push(typeof options === "string" ? { path: options, select: fields } : options); return read; },
    sort(order) { entry.sort = order; return read; },
    limit(count) { entry.limit = count; return read; },
    async lean() {
      if (failingModel === model) throw new Error(`Controlled ${model} read failure`);
      let rows = (documents[model] || []).filter(row => matches(row, filter));
      if (entry.sort) rows = [...rows].sort((left, right) => {
        for (const [key, direction] of Object.entries(entry.sort)) {
          if (left[key] < right[key]) return -direction;
          if (left[key] > right[key]) return direction;
        }
        return 0;
      });
      if (single) rows = rows.slice(0, 1);
      if (entry.limit !== null) rows = rows.slice(0, entry.limit);
      entry.rawBytes = Buffer.byteLength(JSON.stringify(rows));
      rows = rows.map(row => project(row, entry.select));
      for (const options of entry.populates) rows = populate(rows, options);
      entry.bytes = Buffer.byteLength(JSON.stringify(rows));
      entry.count = rows.length;
      return single ? rows[0] || null : rows;
    },
  };
  return read;
}
const models = new Map();
const serviceModule = new Module(servicePath);
serviceModule.filename = servicePath;
serviceModule.paths = Module._nodeModulePaths(path.dirname(servicePath));
serviceModule.require = request => {
  if (request.startsWith("../models/")) {
    const name = request.slice("../models/".length);
    if (!models.has(name)) models.set(name, new Proxy({
      find: filter => query(name, filter),
      findOne: filter => query(name, filter, true),
      findById: key => query(name, { _id: key }, true),
    }, { get(target, property) { if (property in target) return target[property]; throw new Error(`Unexpected model operation ${name}.${String(property)}`); } }));
    return models.get(name);
  }
  if (request === "./academicTermService") return { getCurrentActiveAcademicTerm: () => termWait || Promise.resolve(activeTerm) };
  return realRequire(request);
};
serviceModule._compile(fs.readFileSync(servicePath, "utf8"), servicePath);
const { listAdvisingStudents, getAdvisingStudentDetails, getAdvisingStudentSummary } = serviceModule.exports;

function fixture() {
  documents = Object.fromEntries(["Student", "User", "Advisor", "AdvisorAssignment", "Schedule", "SlotChangeRequest", "MandatoryCourseRemovalRequest", "ExtraHoursRequest", "AcademicRecord", "Course", "AcademicTerm", "SchedulingPreference", "BachelorOffering", "BachelorProject"].map(name => [name, []]));
  documents.AcademicTerm.push(term);
  for (let number = 1; number <= 7; number++) {
    if (number !== 5) documents.User.push({ _id: id(100 + number), fullName: `Student ${number}`, email: `student${number}@student.guc.edu.eg`, accountStatus: number === 4 ? "INACTIVE" : "ACTIVE" });
    documents.Student.push({ _id: id(200 + number), user: id(100 + number), studentId: `61-${String(number).padStart(5, "0")}`, studentType: number === 7 ? "NORMAL" : "ADVISING", enrollmentStatus: number === 4 ? "INACTIVE" : "ACTIVE", faculty: "MET", major: number % 2 ? "CS" : "DMET", currentSemester: 7, gpa: 2.1, academicStanding: "GOOD_ACADEMIC_STANDING", advisingReasons: [number === 1 ? "MORE_THAN_TWO_FAILED_COURSES" : "TRANSFER_STUDENT"], updatedAt: stamp });
  }
  for (let number = 1; number <= 3; number++) {
    documents.User.push({ _id: id(300 + number), fullName: `Advisor ${number}`, email: `advisor${number}@guc.edu.eg`, accountStatus: "ACTIVE" });
    documents.Advisor.push({ _id: id(400 + number), user: id(300 + number), advisingSystemStatus: number === 2 ? "REMOVED" : "ACTIVE" });
  }
  documents.Advisor.push({ _id: id(404), user: id(9999), advisingSystemStatus: "ACTIVE" });
  for (const number of [1, 2, 6]) documents.AdvisorAssignment.push({ _id: id(500 + number), student: id(200 + number), advisor: id(number === 6 ? 404 : 400 + number), status: "ACTIVE", assignedAt: stamp, updatedAt: stamp });
  for (const number of [1, 2, 4, 6]) documents.Schedule.push({ _id: id(600 + number), student: id(200 + number), academicTerm: term._id, scheduleType: "ADVISING", status: number === 2 ? "PROCESSED" : number === 6 ? "REOPENED" : "DRAFT", registeredCreditHours: 9, version: 4,
    entries: Array.from({ length: 240 }, () => ({ course: id(710), courseOffering: id(1710), creditHours: 3, lectureGroupNumber: 1, tutorialGroupNumber: 2, isMandatory: true })),
    ...(number === 6 ? { bachelorProject: { season: "SPRING", addedAt: stamp, addedBy: id(301) } } : {}), updatedAt: stamp });
  const codes = ["AS 102", "SM 101", "CPS 402", "RPW 401", "CSEN 101"];
  codes.forEach((code, index) => documents.Course.push({ _id: id(706 + index), code, name: index < 4 ? `English ${index + 1}` : "Programming", courseType: "CORE", faculty: "MET", majors: [], recommendedSemester: index < 4 ? 2 : 1, creditHours: 3, offeringSeasons: ["WINTER", "SPRING"] }));
  for (const student of [1, 2, 6]) for (const course of documents.Course) documents.AcademicRecord.push({ _id: id(800 + student * 10 + Number.parseInt(course._id, 16) - 706), student: id(200 + student), academicTerm: term._id, course: course._id, status: student === 1 && course.code === "CSEN 101" ? "FAILED" : "COMPLETED", grade: student === 1 && course.code === "CSEN 101" ? "F" : "B", creditHours: 3, attemptType: "REGULAR" });
  documents.SlotChangeRequest.push({ _id: id(901), student: id(201), schedule: id(601), status: "PENDING", course: id(710), componentType: "LECTURE", submittedAt: stamp, updatedAt: stamp });
  documents.MandatoryCourseRemovalRequest.push({ _id: id(902), student: id(201), course: id(710), status: "PENDING", reason: "Study plan review", submittedAt: stamp, updatedAt: stamp }, { _id: id(903), student: id(202), course: id(710), status: "APPROVED", reason: "Approved removal", decidedAt: stamp, submittedAt: stamp, updatedAt: stamp });
  documents.ExtraHoursRequest.push({ _id: id(904), student: id(201), academicTerm: term._id, requestStatus: "OPEN", decisionStatus: "PENDING", settlementStatus: "NONE", totalRequestedHours: 3, submittedAt: stamp, updatedAt: stamp, requestedItems: Array.from({ length: 50 }, () => ({ note: "Fixture payload ".repeat(30) })), eligibilitySnapshot: { fixture: "payload ".repeat(500) } }, { _id: id(905), student: id(203), academicTerm: term._id, requestStatus: "OPEN", decisionStatus: "APPROVED", settlementStatus: "AWAITING_PAYMENT_CHOICE", totalRequestedHours: 3, submittedAt: stamp, updatedAt: stamp });
  documents.SchedulingPreference.push({ _id: id(906), student: id(201), academicTerm: term._id, note: "Thursday preferred", preferences: [{ type: "DESIRED_DAY_OFF", value: "THURSDAY", priority: 1 }], lastSubmittedAt: stamp, lastUpdatedAt: stamp, updatedAt: stamp });
  activeTerm = term; termWait = undefined; failingModel = undefined; queries = []; populationReads = [];
}
const normalize = value => JSON.parse(JSON.stringify(value));
const metrics = () => ({ queries: queries.length, populations: populationReads.length, bytes: queries.reduce((sum, entry) => sum + entry.bytes, 0) });
async function contract() {
  fixture();
  const responses = {};
  const measurements = {};
  const capture = async (name, read) => {
    queries = []; populationReads = [];
    responses[name] = normalize(await read());
    measurements[name] = metrics();
  };
  const me = id(401);
  await capture("list", () => listAdvisingStudents({ currentAdvisorId: me }));
  await capture("listFilters", () => listAdvisingStudents({ currentAdvisorId: me, filters: { advisor: "me", search: "6100001", major: "CS", pendingRequestType: "MANDATORY_REMOVAL" } }));
  await capture("listNoRequests", () => listAdvisingStudents({ filters: { pendingRequestType: "NONE" } }));
  for (const number of [1, 2, 3, 4, 6]) {
    const studentId = `61-${String(number).padStart(5, "0")}`;
    await capture(`details${number}`, () => getAdvisingStudentDetails(studentId, { currentAdvisorId: me }));
    await capture(`summary${number}`, () => getAdvisingStudentSummary(studentId, { currentAdvisorId: me }));
  }
  activeTerm = null;
  await capture("noTermList", () => listAdvisingStudents({ currentAdvisorId: me }));
  await capture("noTermDetails", () => getAdvisingStudentDetails("61-00001", { currentAdvisorId: me }));
  await capture("noTermSummary", () => getAdvisingStudentSummary("61-00001", { currentAdvisorId: me }));
  documents.Student = [];
  await capture("emptyList", () => listAdvisingStudents());
  return { responses, measurements };
}

let passed = 0;
const test = async (name, run) => { await run(); passed++; console.log(`PASS ${name}`); };
(async () => {
  const baseline = JSON.parse(fs.readFileSync(goldenPath, "utf8"));
  let actual;
  await test("Public list/detail/summary JSON remains identical for all pre-change contract scenarios", async () => {
    actual = await contract();
    assert.deepEqual(actual.responses, baseline.responses);
  });
  await test("List reads omit unused course populations and reduce serialized fixture payload", async () => {
    fixture();
    await listAdvisingStudents({ currentAdvisorId: id(401) });
    assert(!populationReads.includes("Course"));
    const measured = metrics();
    assert.equal(measured.queries, baseline.measurements.list.queries);
    assert.equal(measured.populations, baseline.measurements.list.populations - 2);
    assert(measured.bytes < baseline.measurements.list.bytes / 3, JSON.stringify({ baseline: baseline.measurements.list, actual: measured }));
    for (const model of ["AdvisorAssignment", "Schedule", "SlotChangeRequest", "MandatoryCourseRemovalRequest", "ExtraHoursRequest"]) assert(queries.find(entry => entry.model === model).select, `${model} must project row fields`);
    assert(!queries.find(entry => entry.model === "Schedule").select.split(/\s+/).includes("entries"));
    console.log(`  Fixture read payload: ${baseline.measurements.list.bytes} -> ${measured.bytes} bytes; population batches: ${baseline.measurements.list.populations} -> ${measured.populations}`);
  });
  await test("Details retain course identity, request text, preferences, assignment date and workflow data", async () => {
    fixture();
    const result = await getAdvisingStudentDetails("61-00001", { currentAdvisorId: id(401) });
    assert.equal(result.student.pendingRequests.find(request => request.type === "SLOT_CHANGE").course.code, "CSEN 101");
    assert.equal(result.student.pendingRequests.find(request => request.type === "MANDATORY_REMOVAL").detail, "Study plan review");
    assert.equal(result.student.advisor.assignedAt.getTime(), stamp.getTime());
    assert.equal(result.preferences.items[0].value, "THURSDAY");
    assert.equal(result.student.workflow.waitingOn, "COORDINATOR");
    assert(actual.measurements.details1.bytes < baseline.measurements.details1.bytes);
    assert(actual.measurements.summary1.bytes < baseline.measurements.summary1.bytes);
  });
  await test("Missing course references remain honest null details without breaking request-type filters", async () => {
    fixture();
    documents.SlotChangeRequest[0].course = id(9998);
    documents.MandatoryCourseRemovalRequest[0].course = id(9999);
    const result = await getAdvisingStudentDetails("61-00001");
    for (const request of result.student.pendingRequests.filter(request => request.type !== "EXTRA_HOURS")) assert.equal(request.course, null);
    const filtered = await listAdvisingStudents({ filters: { pendingRequestType: "SLOT_CHANGE" } });
    assert.equal(filtered.students.length, 1);
    assert.equal(filtered.students[0].studentId, "61-00001");
  });
  await test("Global totals, advisor options and summary counts remain independent of result filters", async () => {
    const { list, listFilters } = actual.responses;
    assert.equal(list.total, 4);
    assert.equal(listFilters.students.length, 1);
    assert.equal(listFilters.total, list.total);
    assert.deepEqual(listFilters.summary, list.summary);
    assert.deepEqual(listFilters.filterOptions, list.filterOptions);
    assert(list.filterOptions.advisors.some(advisor => advisor.removed));
    assert(list.filterOptions.advisors.some(advisor => advisor.fullName === "Advisor 3"));
  });
  await test("Malformed/missing/orphaned/non-advising student failures are unchanged", async () => {
    fixture();
    for (const read of [getAdvisingStudentDetails, getAdvisingStudentSummary]) {
      queries = [];
      await assert.rejects(read("invalid"), error => error.statusCode === 400);
      assert.equal(queries.length, 0);
      for (const studentId of ["99-99999", "61-00005", "61-00007"]) await assert.rejects(read(studentId), error => error.statusCode === 404);
    }
  });
  await test("Term, Student and Advisor initial reads start independently", async () => {
    fixture();
    let release;
    termWait = new Promise(resolve => { release = resolve; });
    try {
      const pending = listAdvisingStudents();
      assert(queries.some(query => query.model === "Student"));
      assert(queries.some(query => query.model === "Advisor"));
      release(term);
      await pending;
    } finally { termWait = undefined; }
  });
  await test("Query batches stay constant as the advising student count grows", async () => {
    fixture();
    await listAdvisingStudents();
    const smallCount = queries.length;
    const template = documents.Student[0];
    for (let number = 20; number < 1020; number++) documents.Student.push({ ...template, _id: id(20000 + number), studentId: `62-${String(number).padStart(5, "0")}` });
    queries = []; populationReads = [];
    const result = await listAdvisingStudents();
    assert.equal(queries.length, smallCount);
    assert.equal(result.total, 1004);
  });
  await test("Database read failures still reject instead of silently returning partial rows", async () => {
    fixture(); failingModel = "Schedule";
    await assert.rejects(listAdvisingStudents(), /Controlled Schedule read failure/);
    await assert.rejects(getAdvisingStudentDetails("61-00001"), /Controlled Schedule read failure/);
  });
  console.log(`${passed} controlled advising read checks passed. No database or latency benchmark.`);
})().catch(error => { console.error(error); process.exitCode = 1; });
