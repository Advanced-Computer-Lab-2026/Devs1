// Real routes, validators, transactions and persistence against local disposable MongoDB only.
const assert = require("node:assert/strict");
const { pathToFileURL } = require("node:url");
const path = require("node:path");
const request = require("supertest");
const mongoose = require("mongoose");
const { startDb, stopDb, seed, buildApp, bearer } = require("./helpers/bachelorStudentDetailsFixtures");
const Student = require("../../src/models/Student");
const User = require("../../src/models/User");
const Course = require("../../src/models/Course");
const CourseOffering = require("../../src/models/CourseOffering");
const AcademicRecord = require("../../src/models/AcademicRecord");
const AcademicTerm = require("../../src/models/AcademicTerm");
const Schedule = require("../../src/models/Schedule");
const ScheduleActivity = require("../../src/models/ScheduleActivity");
const BachelorProject = require("../../src/models/BachelorProject");
const BachelorOffering = require("../../src/models/BachelorOffering");
const StandardScheduleTemplate = require("../../src/models/StandardScheduleTemplate");
const WholeScheduleSwapRequest = require("../../src/models/WholeScheduleSwapRequest");
const { createTemplate, assignNormalStudent, deleteTemplate } = require("../../src/services/standardScheduleService");

let passed = 0;
const check = async (label, run) => { await run(); console.log(`PASS ${label}`); passed += 1; };

(async () => {
  await startDb();
  let httpServer;
  try {
    const fixture = await seed();
    const day = 86400000;
    const springStart = new Date(fixture.term.termEndDate).getTime() + day;
    const spring = await AcademicTerm.create({ academicYear: fixture.term.academicYear, season: "SPRING",
      termStartDate: new Date(springStart), termEndDate: new Date(springStart + 150 * day),
      teachingStartDate: new Date(springStart + 7 * day), teachingEndDate: new Date(springStart + 130 * day),
      registrationStartDate: new Date(springStart - 20 * day), registrationEndDate: new Date(springStart + 5 * day),
      advisingStartDate: new Date(springStart - 10 * day), advisingDeadline: new Date(springStart + 15 * day),
      wholeScheduleSwapDeadline: new Date(springStart + 20 * day) });
    const app = buildApp();
    const { coordinator, advisor, admin, student1 } = fixture.viewers;
    const id = () => String(new mongoose.Types.ObjectId());
    const api = (method, url, actor = coordinator, body) => {
      const call = request(app)[method](url);
      if (actor) call.set("Authorization", bearer(actor));
      return body === undefined ? call : call.send(body);
    };
    for (const [index, code] of ["AS 102", "SM 101", "CPS 402", "RPW 401"].entries()) {
      await Course.create({ code, name: `Required English ${index}`, creditHours: 2, lectureHours: 2, courseType: "HUMA",
        faculty: "MET", majors: ["CS", "DMET"], recommendedSemester: index + 1 });
    }
    const catalogue = await Course.find().lean();
    let number = 0;
    const normalStudent = async (extra = {}, eligible = true) => {
      const index = ++number;
      const user = await User.create({ username: `normal-bachelor-${index}`, fullName: `Normal Bachelor ${index}`,
        email: `normal.bachelor.${index}@student.guc.edu.eg`, passwordHash: "test-only", role: "STUDENT" });
      const student = await Student.create({ user: user._id, studentId: `77-${String(index).padStart(5, "0")}`,
        studentType: "NORMAL", major: "CS", gpa: 2, currentSemester: 7,
        academicStanding: "GOOD_ACADEMIC_STANDING", ...extra });
      if (eligible) await AcademicRecord.insertMany(catalogue.map((course) => ({ student: student._id, course: course._id,
        academicTerm: fixture.term._id, status: "COMPLETED", grade: "C", creditHours: course.creditHours })));
      return { student, user, viewer: { id: String(user._id), role: "STUDENT" } };
    };
    let projectNumber = 0;
    const offering = async (extra = {}, majors = ["CS"]) => {
      projectNumber += 1;
      const project = await BachelorProject.create({ code: `BP-${String(projectNumber).padStart(3, "0")}`,
        title: `Bachelor Research ${projectNumber}`, description: "Research university scheduling systems.",
        supervisor: { fullName: "Dr Project Supervisor", email: "project@guc.edu.eg" }, majors });
      return BachelorOffering.create({ bachelorProject: project._id, academicTerm: fixture.term._id,
        publicationStatus: "PUBLISHED", meetings: [{ day: "MONDAY", startTime: "08:15", endTime: "09:45", location: "C2.101" }], ...extra });
    };
    const endpoint = (student) => `/api/coordinator/students/${student.studentId}/bachelor-project`;
    const body = (offer, version = 0) => ({ academicTerm: String(fixture.term._id), bachelorOffering: String(offer._id), version });
    const details = async (student, actor = coordinator) => {
      const result = await api("get", `/api/coordinator/students/${student.studentId}`, actor);
      assert.equal(result.status, 200, JSON.stringify(result.body));
      return result.body.bachelorProject;
    };
    const normal = await normalStudent();
    const published = await offering();
    const springPublished = await offering({ academicTerm: spring._id });

    await check("Normal details and both student profiles calculate eligibility from the existing rules", async () => {
      const summary = await details(normal.student);
      assert.equal(summary.eligible, true);
      assert.equal(summary.canAdd, true);
      assert.equal(summary.version, 0);
      assert.equal(summary.offerings[0].id, String(published._id));
      assert.deepEqual(summary.seasonOptions.map((option) => option.season), ["WINTER", "SPRING"]);
      const springOption = summary.seasonOptions.find((option) => option.season === "SPRING");
      assert.equal(springOption.academicTerm.id, String(spring._id));
      assert.deepEqual(springOption.offerings.map((item) => item.id), [String(springPublished._id)]);
      for (const [actor, eligible] of [[normal.viewer, true], [student1, false]]) {
        const profile = await api("get", "/api/profile/me", actor);
        assert.equal(profile.status, 200);
        assert.equal(profile.body.student.bachelorProject.eligible, eligible);
      }
      assert.equal((await details(normal.student, admin)).eligible, true);
    });
    await check("Normal semester 9+ students have completed the project and cannot be assigned another", async () => {
      for (const currentSemester of [9, 10]) {
        // Completion follows semester progression even without transcript records.
        const completed = await normalStudent({ currentSemester }, false);
        const summary = await details(completed.student);
        assert.equal(summary.status, "DONE");
        assert.equal(summary.eligible, false);
        assert.ok(summary.seasonOptions.every((option) => option.status === "DONE" && !option.canAdd && !option.canRemove));
        const profile = await api("get", "/api/profile/me", completed.viewer);
        assert.equal(profile.status, 200);
        assert.equal(profile.body.student.bachelorProject.status, "DONE");
        const assignment = await api("post", endpoint(completed.student), coordinator, body(published));
        assert.equal(assignment.status, 409);
        assert.match(assignment.body.message, /already completed/i);
        assert.equal(await Schedule.countDocuments({ student: completed.student._id }), 0);
        assert.equal((await BachelorOffering.findById(published._id)).assignedStudent, null);
        await Student.deleteOne({ _id: completed.student._id });
        await User.deleteOne({ _id: completed.user._id });
      }
      const eighthSemester = await normalStudent({ currentSemester: 8 });
      assert.equal((await details(eighthSemester.student)).status, "ELIGIBLE");
      await AcademicRecord.deleteMany({ student: eighthSemester.student._id });
      await Student.deleteOne({ _id: eighthSemester.student._id });
      await User.deleteOne({ _id: eighthSemester.user._id });
      const { evaluateBachelorEligibility } = require("../../src/services/bachelorProjectService");
      assert.equal(evaluateBachelorEligibility({ student: { studentType: "ADVISING", currentSemester: 9 },
        records: [], catalogue: [] }).status, "NOT_ELIGIBLE");
    });
    await check("Early-semester normal and advising students show one reason while semester 6 retains details", async () => {
      const { evaluateBachelorEligibility } = require("../../src/services/bachelorProjectService");
      const expected = ["The bachelor project becomes available after semester 6, subject to the completion requirements for semesters 1-6 and all English courses."];
      for (const studentType of ["NORMAL", "ADVISING"]) {
        for (const currentSemester of [1, 2, 3, 4, 5, 6]) {
          const result = evaluateBachelorEligibility({
            student: { studentType, currentSemester, faculty: "MET", major: "CS" }, records: [], catalogue,
          });
          assert.equal(result.eligible, false);
          if (currentSemester <= 5) assert.deepEqual(result.reasons, expected);
          else assert.ok(result.reasons.some((reason) => reason.includes("English courses not completed:")));
        }
        const candidate = await normalStudent({ studentType, currentSemester: 5 }, false);
        const profile = await api("get", "/api/profile/me", candidate.viewer);
        assert.equal(profile.status, 200);
        assert.deepEqual(profile.body.student.bachelorProject.reasons, expected);
        const summary = await api("get", studentType === "NORMAL"
          ? `/api/coordinator/students/${candidate.student.studentId}`
          : `/api/advising-students/${candidate.student.studentId}/advising-summary`, coordinator);
        assert.equal(summary.status, 200);
        assert.deepEqual(summary.body.bachelorProject.reasons, expected);
        await Student.deleteOne({ _id: candidate.student._id });
        await User.deleteOne({ _id: candidate.user._id });
      }
    });
    await check("Authentication and coordinator-only writes reject advisors, administrators and students", async () => {
      for (const actor of [null, advisor, admin, normal.viewer]) {
        const expected = actor ? 403 : 401;
        assert.equal((await api("post", endpoint(normal.student), actor, body(published))).status, expected);
        assert.equal((await api("post", endpoint(normal.student), actor,
          { ...body(springPublished), academicTerm: String(spring._id) })).status, expected);
        assert.equal((await api("delete", endpoint(normal.student), actor,
          { academicTerm: String(fixture.term._id), version: 1 })).status, expected);
      }
      assert.equal(await Schedule.countDocuments({ student: normal.student._id }), 0);
    });
    await check("Joi rejects missing, malformed, null, coerced and unexpected assignment fields", async () => {
      for (const invalid of [{}, { ...body(published), version: "0" }, { ...body(published), version: -1 },
        { ...body(published), version: 0.5 }, { ...body(published), bachelorOffering: "bad" },
        { ...body(published), academicTerm: null }, { ...body(published), assignedStudent: id() },
        { ...body(published), season: "SUMMER" }]) {
        const result = await api("post", endpoint(normal.student), coordinator, invalid);
        assert.equal(result.status, 400, JSON.stringify(result.body));
        assert.ok(result.body.errors.length);
      }
      assert.equal((await api("post", "/api/coordinator/students/bad/bachelor-project", coordinator, body(published))).status, 400);
    });
    await check("Normal eligibility rejects early semesters, missing English, missing curriculum, and too many failures", async () => {
      const early = await normalStudent({ currentSemester: 6 });
      const missing = await normalStudent({}, false);
      const missingEnglish = await normalStudent();
      const rpw = catalogue.find((course) => course.code === "RPW 401");
      await AcademicRecord.deleteOne({ student: missingEnglish.student._id, course: rpw._id });
      const failed = await normalStudent();
      const core = catalogue.filter((course) => course.courseType === "CORE").slice(0, 3);
      await AcademicRecord.updateMany({ student: failed.student._id, course: { $in: core.map((course) => course._id) } },
        { $set: { status: "FAILED", grade: "F" } }, { runValidators: true });
      for (const fixtureStudent of [early, missing, missingEnglish, failed]) {
        assert.equal((await details(fixtureStudent.student)).eligible, false);
        assert.equal((await api("post", endpoint(fixtureStudent.student), coordinator, body(published))).status, 409);
      }
      const tolerated = await normalStudent();
      await AcademicRecord.updateMany({ student: tolerated.student._id, course: { $in: core.slice(0, 2).map((course) => course._id) } },
        { $set: { status: "FAILED", grade: "F" } }, { runValidators: true });
      assert.equal((await details(tolerated.student)).eligible, true);
    });
    await check("Assignment rejects nonexistent students, advising students, offerings and wrong terms", async () => {
      assert.equal((await api("post", "/api/coordinator/students/99-99999/bachelor-project", coordinator, body(published))).status, 404);
      assert.equal((await api("post", endpoint(fixture.students.s1), coordinator, body(published))).status, 404);
      assert.equal((await api("post", endpoint(normal.student), coordinator, { ...body(published), bachelorOffering: id() })).status, 404);
      assert.equal((await api("post", endpoint(normal.student), coordinator, { ...body(published), academicTerm: id() })).status, 409);
    });
    await check("Unpublished, other-major and other-term offerings are hidden and cannot be assigned directly", async () => {
      const draft = await offering({ publicationStatus: "DRAFT" });
      const otherMajor = await offering({}, ["DMET"]);
      const laterTerm = await AcademicTerm.create({ ...fixture.term.toObject(), _id: new mongoose.Types.ObjectId(),
        academicYear: "2030/2031", termStartDate: new Date(Date.now() + 100 * 86400000),
        termEndDate: new Date(Date.now() + 300 * 86400000), teachingStartDate: new Date(Date.now() + 110 * 86400000),
        teachingEndDate: new Date(Date.now() + 250 * 86400000) });
      const otherTerm = await offering({ academicTerm: laterTerm._id });
      const visible = (await details(normal.student)).offerings.map((item) => item.id);
      for (const invalid of [draft, otherMajor, otherTerm]) {
        assert.equal(visible.includes(String(invalid._id)), false);
        assert.equal((await api("post", endpoint(normal.student), coordinator, body(invalid))).status, 409);
      }
    });
    await check("Existing course schedules and inactive students cannot receive a bachelor project", async () => {
      const occupied = await normalStudent();
      await Schedule.create({ student: occupied.student._id, academicTerm: fixture.term._id, scheduleType: "STANDARD",
        status: "PROCESSED", standardScheduleTemplate: new mongoose.Types.ObjectId(),
        entries: fixture.schedules.sch1.entries, registeredCreditHours: 16 });
      assert.match((await details(occupied.student)).message, /must be empty/);
      const snapshot = (await Schedule.findOne({ student: occupied.student._id }).lean()).entries;
      assert.equal((await api("post", endpoint(occupied.student), coordinator, body(published, 1))).status, 409);
      assert.deepEqual((await Schedule.findOne({ student: occupied.student._id }).lean()).entries, snapshot);
      const inactive = await normalStudent({ enrollmentStatus: "INACTIVE" });
      assert.equal((await details(inactive.student)).canAdd, false);
      assert.equal((await api("post", endpoint(inactive.student), coordinator, body(published))).status, 409);
      const disabled = await normalStudent();
      await User.updateOne({ _id: disabled.user._id }, { $set: { accountStatus: "INACTIVE" } }, { runValidators: true });
      assert.equal((await api("post", endpoint(disabled.student), coordinator, body(published))).status, 409);
    });
    await check("Coordinator assigns a project and meetings atomically; schedule and references persist after reload", async () => {
      const result = await api("post", endpoint(normal.student), coordinator, body(published));
      assert.equal(result.status, 200, JSON.stringify(result.body));
      const schedule = await Schedule.findOne({ student: normal.student._id }).lean();
      assert.equal(schedule.scheduleType, "STANDARD");
      assert.equal(schedule.status, "PROCESSED");
      assert.equal(schedule.entries.length, 0);
      assert.equal(schedule.registeredCreditHours, 0);
      assert.equal(String(schedule.bachelorProject.offering), String(published._id));
      assert.equal(String(schedule.bachelorProject.addedBy), coordinator.id);
      const activity = await ScheduleActivity.findOne({ schedule: schedule._id, action: "PROCESSED" }).lean();
      assert.equal(String(activity.staff.user), coordinator.id);
      assert.equal(activity.scheduleVersion, schedule.version);
      assert.equal(String((await BachelorOffering.findById(published._id)).assignedStudent), String(normal.student._id));
      assert.equal((await details(normal.student)).selected.id, String(published._id));
      const ownSchedule = await api("get", "/api/schedules/me/current", normal.viewer);
      assert.equal(ownSchedule.status, 200);
      assert.equal(ownSchedule.body.courses[0].kind, "BACHELOR_PROJECT");
      assert.equal(ownSchedule.body.weeklyActivities[0].type, "MEETING");
      const courses = await api("get", "/api/schedules/me/registered-courses", normal.viewer);
      assert.equal(courses.body.courses[0].kind, "BACHELOR_PROJECT");
      assert.equal(courses.body.totalRegisteredCreditHours, 0);
      assert.equal((await api("get", "/api/schedules/me/swap-groups", normal.viewer)).body.eligibleGroups.length, 0);
    });
    await check("Duplicates, stale versions and taken offerings are rejected without partial writes", async () => {
      assert.equal((await api("post", endpoint(normal.student), coordinator, body(published, 1))).status, 409);
      const second = await normalStudent();
      assert.equal((await api("post", endpoint(second.student), coordinator, body(published))).status, 409);
      assert.equal(await Schedule.countDocuments({ student: second.student._id }), 0);
      const free = await offering();
      assert.equal((await api("post", endpoint(second.student), coordinator, body(free, 8))).status, 409);
      assert.equal((await BachelorOffering.findById(free._id)).assignedStudent, null);
    });
    await check("Concurrent students can reserve one offering only once", async () => {
      const [first, second, shared] = await Promise.all([normalStudent(), normalStudent(), offering()]);
      const results = await Promise.all([first, second].map((item) => api("post", endpoint(item.student), coordinator, body(shared))));
      assert.deepEqual(results.map((item) => item.status).sort(), [200, 409]);
      assert.equal(await Schedule.countDocuments({ "bachelorProject.offering": shared._id }), 1);
    });
    await check("Concurrent assignments to one student leave exactly one schedule and one reserved project", async () => {
      const candidate = await normalStudent();
      const projects = await Promise.all([offering(), offering()]);
      const results = await Promise.all(projects.map((item) => api("post", endpoint(candidate.student), coordinator, body(item))));
      assert.deepEqual(results.map((item) => item.status).sort(), [200, 409]);
      assert.equal(await BachelorOffering.countDocuments({ assignedStudent: candidate.student._id }), 1);
    });
    await check("Removal validates version, releases the seat and removes a project-only schedule", async () => {
      const removal = { academicTerm: String(fixture.term._id), version: 1 };
      assert.equal((await api("delete", endpoint(normal.student), coordinator, { ...removal, version: "1" })).status, 400);
      assert.equal((await api("delete", endpoint(normal.student), coordinator, { ...removal, version: 0 })).status, 400);
      assert.equal((await api("delete", endpoint(normal.student), coordinator, { ...removal, version: 2 })).status, 409);
      assert.equal((await api("delete", endpoint(normal.student), coordinator, removal)).status, 200);
      assert.equal(await Schedule.countDocuments({ student: normal.student._id }), 0);
      assert.equal((await BachelorOffering.findById(published._id)).assignedStudent, null);
    });
    await check("Mongoose rejects bachelor-only schedules with courses, hours, missing offering or assignment audit", async () => {
      const base = { student: normal.student._id, academicTerm: fixture.term._id, scheduleType: "STANDARD", status: "PROCESSED",
        bachelorProject: { season: "WINTER", addedBy: coordinator.id, addedAt: new Date(),
          offering: published._id, offeringAddedBy: coordinator.id, offeringAddedAt: new Date() } };
      for (const invalid of [{ ...base, entries: fixture.schedules.sch1.entries }, { ...base, registeredCreditHours: 1 },
        { ...base, bachelorProject: { ...base.bachelorProject, offering: undefined } },
        { ...base, bachelorProject: { ...base.bachelorProject, offeringAddedBy: undefined } }]) {
        await assert.rejects(new Schedule(invalid).validate(), /bachelorProject/);
      }
      await new Schedule(base).validate();
    });
    await check("Advising details still expose eligibility, both seasons and their original add endpoint", async () => {
      const advising = fixture.students.s1;
      await Student.updateOne({ _id: advising._id }, { $set: { currentSemester: 7 } }, { runValidators: true });
      await AcademicRecord.insertMany(catalogue.map((course) => ({ student: advising._id, course: course._id,
        academicTerm: fixture.term._id, status: "COMPLETED", grade: "C", creditHours: course.creditHours })));
      await Schedule.updateOne({ _id: fixture.schedules.sch1._id }, { $set: { entries: [], registeredCreditHours: 0, status: "DRAFT" } }, { runValidators: true });
      const result = await api("get", `/api/advising-students/${advising.studentId}`, advisor);
      assert.equal(result.status, 200, JSON.stringify(result.body));
      assert.equal(result.body.bachelorProject.eligible, true);
      assert.deepEqual(result.body.bachelorProject.seasonOptions.map((item) => item.season), ["WINTER", "SPRING"]);
      const added = await api("post", `/api/advising-students/${advising.studentId}/draft-schedule/bachelor-project`, advisor,
        { academicTerm: String(fixture.term._id), season: "SPRING", version: 1 });
      assert.equal(added.status, 201, JSON.stringify(added.body));
      const removed = await api("delete", `/api/advising-students/${advising.studentId}/draft-schedule/bachelor-project`, advisor,
        { academicTerm: String(fixture.term._id), version: 1 });
      assert.equal(removed.status, 200);
    });
    await check("Summer cannot be the assignment target and broken transcript references block eligibility", async () => {
      fixture.term.season = "SUMMER";
      await fixture.term.save();
      assert.equal((await details(normal.student)).seasonOptions.some((option) => option.season === "SUMMER"), false);
      assert.equal((await api("post", endpoint(normal.student), coordinator, body(published))).status, 409);
      fixture.term.season = "WINTER";
      await fixture.term.save();
      const hidden = await normalStudent();
      await AcademicRecord.create({ student: hidden.student._id, course: new mongoose.Types.ObjectId(),
        academicTerm: fixture.term._id, status: "COMPLETED", creditHours: 4 });
      assert.equal((await details(hidden.student)).eligible, false);
      assert.equal((await api("get", "/api/profile/me", hidden.viewer)).body.student.bachelorProject.eligible, false);
    });

    await check("Coordinator reserves a published Spring project while Winter remains the current term", async () => {
      const candidate = await normalStudent();
      const project = await offering({ academicTerm: spring._id });
      const springBody = { ...body(project), academicTerm: String(spring._id) };
      assert.equal((await api("post", endpoint(candidate.student), coordinator, springBody)).status, 200);
      const schedule = await Schedule.findOne({ student: candidate.student._id });
      assert.equal(schedule.bachelorProject.season, "SPRING");
      assert.equal(String(schedule.academicTerm), String(spring._id));
      assert.equal(String((await BachelorOffering.findById(project._id)).assignedStudent), String(candidate.student._id));
      const state = await details(candidate.student);
      assert.equal(state.academicTerm.season, "WINTER");
      assert.equal(state.canAdd, false, "A Spring reservation blocks a second Winter project");
      assert.equal(state.seasonOptions.find((option) => option.season === "SPRING").selected.id, String(project._id));
      assert.equal((await api("post", endpoint(candidate.student), coordinator, body(published))).status, 409);
    });
    let courseTemplate;
    await check("Normal course scheduling still works and cannot overwrite an assigned bachelor project", async () => {
      const course = await Course.create({ code: "BTEST 701", name: "Semester seven regression", courseType: "CORE",
        creditHours: 2, lectureHours: 2, majors: ["CS"], recommendedSemester: 7, offeringSeasons: ["WINTER"] });
      const courseOffering = await CourseOffering.create({ course: course._id, academicTerm: fixture.term._id,
        publicationStatus: "PUBLISHED", eligibleGroups: [{ major: "CS", semester: 7, studyGroup: "1" }],
        groups: [{ type: "LECTURE", major: "CS", groupNumber: 1, day: "SUNDAY", startTime: "08:15", endTime: "09:45",
          room: "H1", maximumCapacity: 20, assignedStudentCount: 0 }] });
      courseTemplate = await createTemplate(coordinator, { academicTerm: String(fixture.term._id), major: "CS", semester: 7,
        groupNumber: 1, publicationStatus: "PUBLISHED", courses: [{ courseOffering: String(courseOffering._id), lectureGroupNumber: 1 }] });
      const standard = await normalStudent();
      const assigned = await assignNormalStudent(coordinator, standard.student.studentId, String(courseTemplate._id));
      assert.equal(assigned.registeredCreditHours, 2);
      const bachelor = await normalStudent();
      const project = await offering();
      assert.equal((await api("post", endpoint(bachelor.student), coordinator, body(project))).status, 200);
      await assert.rejects(assignNormalStudent(coordinator, bachelor.student.studentId, String(courseTemplate._id)),
        (error) => error.statusCode === 409 && /bachelor project/.test(error.message));
      assert.equal(String((await BachelorOffering.findById(project._id)).assignedStudent), String(bachelor.student._id));
    });
    await check("Spring assignment and removal preserve a student's occupied Winter schedule", async () => {
      const candidate = await normalStudent();
      await assignNormalStudent(coordinator, candidate.student.studentId, String(courseTemplate._id));
      const winter = await Schedule.findOne({ student: candidate.student._id, academicTerm: fixture.term._id }).lean();
      const state = await details(candidate.student);
      assert.equal(state.canAdd, false);
      assert.equal(state.seasonOptions.find((option) => option.season === "SPRING").canAdd, true);
      assert.equal((await api("post", endpoint(candidate.student), coordinator,
        { ...body(published), academicTerm: String(spring._id) })).status, 409, "Winter offering cannot be booked for Spring");
      const project = await offering({ academicTerm: spring._id });
      const input = { ...body(project), academicTerm: String(spring._id) };
      assert.equal((await api("post", endpoint(candidate.student), coordinator, input)).status, 200);
      assert.deepEqual(await Schedule.findById(winter._id).lean(), winter);
      assert.equal((await api("delete", endpoint(candidate.student), coordinator,
        { academicTerm: String(spring._id), version: 1 })).status, 200);
      assert.deepEqual(await Schedule.findById(winter._id).lean(), winter);
      assert.equal(await Schedule.countDocuments({ student: candidate.student._id, academicTerm: spring._id }), 0);
      assert.equal((await BachelorOffering.findById(project._id)).assignedStudent, null);
    });
    await check("An occupied Spring schedule blocks Spring assignment and retains its course seats", async () => {
      const candidate = await normalStudent();
      const course = await Course.create({ code: "BTEST 702", name: "Spring regression course", courseType: "CORE",
        creditHours: 2, lectureHours: 2, majors: ["CS"], recommendedSemester: 7, offeringSeasons: ["SPRING"] });
      const courseOffering = await CourseOffering.create({ course: course._id, academicTerm: spring._id,
        publicationStatus: "PUBLISHED", eligibleGroups: [{ major: "CS", semester: 7, studyGroup: "1" }],
        groups: [{ type: "LECTURE", major: "CS", groupNumber: 1, day: "SUNDAY", startTime: "08:15", endTime: "09:45",
          room: "H1", maximumCapacity: 20, assignedStudentCount: 1 }] });
      const template = await createTemplate(coordinator, { academicTerm: String(spring._id), major: "CS", semester: 7,
        groupNumber: 1, publicationStatus: "PUBLISHED", courses: [{ courseOffering: String(courseOffering._id), lectureGroupNumber: 1 }] });
      const target = await Schedule.create({ student: candidate.student._id, academicTerm: spring._id,
        scheduleType: "STANDARD", status: "PROCESSED", standardScheduleTemplate: template._id,
        entries: [{ course: course._id, courseOffering: courseOffering._id, lectureGroupNumber: 1, creditHours: 2 }], registeredCreditHours: 2 });
      const snapshot = await Schedule.findById(target._id).lean();
      const option = (await details(candidate.student)).seasonOptions.find((item) => item.season === "SPRING");
      assert.equal(option.canAdd, false);
      assert.match(option.message, /must be empty/);
      assert.equal((await api("post", endpoint(candidate.student), coordinator,
        { ...body(springPublished, 1), academicTerm: String(spring._id) })).status, 409);
      assert.deepEqual(await Schedule.findById(target._id).lean(), snapshot);
      assert.equal((await CourseOffering.findById(courseOffering._id)).groups[0].assignedStudentCount, 1);
    });
    await check("Concurrent Winter and Spring requests reserve just one project for the student", async () => {
      const candidate = await normalStudent();
      const winterProject = await offering();
      const springProject = await offering({ academicTerm: spring._id });
      const results = await Promise.all([
        api("post", endpoint(candidate.student), coordinator, body(winterProject)),
        api("post", endpoint(candidate.student), coordinator, { ...body(springProject), academicTerm: String(spring._id) }),
      ]);
      assert.deepEqual(results.map((result) => result.status).sort(), [200, 409]);
      assert.equal(await BachelorOffering.countDocuments({ assignedStudent: candidate.student._id }), 1);
      assert.equal(await Schedule.countDocuments({ student: candidate.student._id }), 1);
    });
    await check("An unconfigured Spring term is explained and cannot be assigned through a stale request", async () => {
      const termData = spring.toObject();
      await AcademicTerm.deleteOne({ _id: spring._id });
      try {
        const state = (await details(normal.student)).seasonOptions.find((option) => option.season === "SPRING");
        assert.equal(state.academicTerm, null);
        assert.equal(state.canAdd, false);
        assert.match(state.message, /not been configured/);
        assert.equal((await api("post", endpoint(normal.student), coordinator,
          { ...body(springPublished), academicTerm: String(spring._id) })).status, 409);
      } finally { await AcademicTerm.create(termData); }
    });
    await check("An open swap request blocks project assignment without reserving its seat", async () => {
      const candidate = await normalStudent();
      await WholeScheduleSwapRequest.create({ requester: candidate.student._id, academicTerm: fixture.term._id,
        currentTemplate: courseTemplate._id, currentGroupNumber: 1,
        currentScheduleSnapshot: courseTemplate.courses.map((entry) => ({
          course: entry.course._id, courseOffering: entry.courseOffering._id, courseCode: entry.course.code,
          courseName: entry.course.name, creditHours: entry.creditHours, lectureGroupNumber: 1,
        })),
        desiredGroupNumbers: [2] });
      assert.match((await details(candidate.student)).message, /swap/);
      assert.equal((await api("post", endpoint(candidate.student), coordinator, body(published))).status, 409);
      assert.equal((await BachelorOffering.findById(published._id)).assignedStudent, null);
    });
    await check("A schedule write failure rolls back the offering reservation and returns a safe error", async () => {
      const candidate = await normalStudent();
      const save = Schedule.prototype.save;
      Schedule.prototype.save = function (...args) {
        if (String(this.student) === String(candidate.student._id)) throw new Error("Private test failure");
        return save.apply(this, args);
      };
      try {
        const failed = await api("post", endpoint(candidate.student), coordinator, body(published));
        assert.equal(failed.status, 500);
        assert.equal(JSON.stringify(failed.body).includes("Private test failure"), false);
        assert.equal((await BachelorOffering.findById(published._id)).assignedStudent, null);
        assert.equal(await Schedule.countDocuments({ student: candidate.student._id }), 0);
      } finally { Schedule.prototype.save = save; }
    });
    await check("Template deletion cannot orphan a linked normal-student bachelor reservation", async () => {
      const candidate = await normalStudent();
      const project = await offering();
      // A legacy empty assigned schedule: the template remains linked for history.
      const template = courseTemplate;
      const schedule = await Schedule.create({ student: candidate.student._id, academicTerm: fixture.term._id,
        scheduleType: "STANDARD", status: "PROCESSED", standardScheduleTemplate: template._id, entries: [] });
      assert.equal((await api("post", endpoint(candidate.student), coordinator, body(project, schedule.version))).status, 200);
      await assert.rejects(deleteTemplate(coordinator, String(template._id)), /Remove assigned bachelor projects/);
      assert.ok(await Schedule.findById(schedule._id));
      const removed = await api("delete", endpoint(candidate.student), coordinator,
        { academicTerm: String(fixture.term._id), version: 2 });
      assert.equal(removed.status, 200);
      const restored = await Schedule.findById(schedule._id);
      assert.equal(String(restored.standardScheduleTemplate), String(template._id));
      assert.equal(restored.bachelorProject, undefined);
    });
    await check("No academic term disables assignment and returns an explanatory state", async () => {
      const terms = await AcademicTerm.find().lean();
      await AcademicTerm.deleteMany({});
      try {
        const state = await details(normal.student);
        assert.equal(state.academicTerm, null);
        assert.equal(state.canAdd, false);
        assert.match(state.message, /academic term/);
        assert.equal((await api("post", endpoint(normal.student), coordinator, body(published))).status, 409);
      } finally { await AcademicTerm.insertMany(terms); }
    });

    if (process.argv.includes("--ui")) {
      httpServer = await new Promise((resolve) => {
        const server = app.listen(0, "127.0.0.1", () => resolve(server));
      });
      const { runBachelorDetailsUi } = await import(pathToFileURL(path.resolve(__dirname, "../../../client/testSuiteBachelorStudentDetails.mjs")).href);
      const seasonal = await normalStudent();
      await assignNormalStudent(coordinator, seasonal.student.studentId, String(courseTemplate._id));
      await runBachelorDetailsUi({ baseUrl: `http://127.0.0.1:${httpServer.address().port}`, fixture, normal,
        blocked: await normalStudent({ currentSemester: 5 }, false),
        earlyAdvising: await normalStudent({ studentType: "ADVISING", currentSemester: 5 }, false), published, springPublished, spring,
        completed: await normalStudent({ currentSemester: 9 }, false), seasonal, bearer, check });
    }

    console.log(`Bachelor student details: ${passed} checks passed.`);
  } finally {
    if (httpServer) await new Promise((resolve) => httpServer.close(resolve));
    await stopDb();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
