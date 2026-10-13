#!/usr/bin/env node
/* eslint-disable no-console */

const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const Course = require("../../src/models/Course");
const CourseOffering = require("../../src/models/CourseOffering");
const AcademicTerm = require("../../src/models/AcademicTerm");
const Schedule = require("../../src/models/Schedule");
const StandardScheduleTemplate = require("../../src/models/StandardScheduleTemplate");
const { validateTemplateBody } = require("../../src/validators/standardScheduleApiValidator");
const {
  validateStandardScheduleTemplateData,
} = require("../../src/validators/standardScheduleValidator");
const {
  createTemplate,
  updateTemplate,
} = require("../../src/services/standardScheduleService");

const termId = new mongoose.Types.ObjectId();
const otherTermId = new mongoose.Types.ObjectId();
const courseId = new mongoose.Types.ObjectId();
const otherCourseId = new mongoose.Types.ObjectId();
const offeringId = new mongoose.Types.ObjectId();
const otherOfferingId = new mongoose.Types.ObjectId();
const templateId = new mongoose.Types.ObjectId();

const course = {
  _id: courseId,
  code: "REQ2829",
  name: "Requirement 28/29 validation course",
  creditHours: 4,
  lectureHours: 2,
  tutorialHours: 0,
  labHours: 0,
  majors: ["CS"],
  offeringSeasons: [],
};

const offering = {
  _id: offeringId,
  course: courseId,
  academicTerm: termId,
  publicationStatus: "PUBLISHED",
  eligibleGroups: [{ major: "CS", semester: 7, studyGroup: "1" }],
  groups: [
    {
      type: "LECTURE",
      major: "CS",
      groupNumber: 1,
      frequency: "WEEKLY",
      day: "MONDAY",
      startTime: "09:00",
      endTime: "10:00",
      room: "TEST-101",
    },
  ],
};

const makePayload = (courseEntry = {}) => ({
  academicTerm: String(termId),
  major: "CS",
  semester: 7,
  groupNumber: 1,
  publicationStatus: "PUBLISHED",
  courses: [
    {
      courseOffering: String(offeringId),
      lectureGroupNumber: 1,
      ...courseEntry,
    },
  ],
});

const runValidationMiddleware = (middleware, body) => {
  let statusCode = 200;
  let responseBody;
  let nextCalled = false;
  const req = { body };
  const res = {
    status(code) {
      statusCode = code;
      return this;
    },
    json(value) {
      responseBody = value;
      return this;
    },
  };
  middleware(req, res, () => {
    nextCalled = true;
  });
  return { req, statusCode, responseBody, nextCalled };
};

const makePopulateQuery = (value) => ({
  populate() {
    return this;
  },
  then(resolve, reject) {
    return Promise.resolve(value).then(resolve, reject);
  },
});

const check = (name, fn) => {
  fn();
  console.log("PASS " + name);
};

const run = async () => {
  const originals = {
    courseFindById: Course.findById,
    offeringFindById: CourseOffering.findById,
    termFindById: AcademicTerm.findById,
    templateFindById: StandardScheduleTemplate.findById,
    templateFindOne: StandardScheduleTemplate.findOne,
    scheduleCountDocuments: Schedule.countDocuments,
    templateSave: StandardScheduleTemplate.prototype.save,
  };
  const courseLookups = [];

  Course.findById = async (id) => {
    courseLookups.push(String(id));
    return String(id) === String(courseId) ? course : null;
  };
  CourseOffering.findById = async (id) =>
    String(id) === String(offeringId) ? offering : null;
  AcademicTerm.findById = async (id) =>
    [termId, otherTermId].some((term) => String(term) === String(id))
      ? { _id: id, season: "SPRING" }
      : null;
  StandardScheduleTemplate.findOne = async () => null;

  try {
    const payload = makePayload();
    const bodyCheck = runValidationMiddleware(validateTemplateBody, payload);
    assert.equal(bodyCheck.nextCalled, true);
    assert.equal(bodyCheck.statusCode, 200);
    assert.equal("course" in bodyCheck.req.body.courses[0], false);
    assert.equal("studyGroup" in bodyCheck.req.body, false);
    console.log("PASS API accepts one canonical study group and courseOffering ID");

    const courseIdPayload = makePayload({ course: String(courseId) });
    const courseIdCheck = runValidationMiddleware(validateTemplateBody, courseIdPayload);
    assert.equal(courseIdCheck.nextCalled, false);
    assert.equal(courseIdCheck.statusCode, 400);
    console.log("PASS API rejects catalogue course IDs in template entries");

    const validated = await validateStandardScheduleTemplateData(payload);
    assert.equal(String(validated.courses[0].courseOffering), String(offeringId));
    assert.equal(String(validated.courses[0].course), String(courseId));
    assert.deepEqual(courseLookups, [String(courseId)]);
    console.log("PASS validator derives catalogue course data from the selected offering");

    const previousCourseFindById = Course.findById;
    const previousOfferingFindById = CourseOffering.findById;
    const courseWithAllComponents = {
      ...course,
      creditHours: 6,
      lectureHours: 2,
      tutorialHours: 2,
      labHours: 2,
    };
    const mongooseOffering = new CourseOffering({
      ...offering,
      eligibleGroups: [{ major: "CS", semester: 7, studyGroup: "1" }],
      groups: [
        { type: "LECTURE", major: "CS", groupNumber: 1, frequency: "WEEKLY", day: "MONDAY", startTime: "09:00", endTime: "10:00", room: "TEST-101", maximumCapacity: 100 },
        { type: "TUTORIAL", major: "CS", groupNumber: 1, lectureGroupNumber: 1, frequency: "WEEKLY", day: "TUESDAY", startTime: "09:00", endTime: "10:00", room: "TEST-102", maximumCapacity: 100 },
        { type: "LAB", major: "CS", groupNumber: 1, frequency: "WEEKLY", day: "WEDNESDAY", startTime: "09:00", endTime: "10:00", room: "TEST-103", maximumCapacity: 100 },
      ],
    });
    Course.findById = async () => courseWithAllComponents;
    CourseOffering.findById = async () => mongooseOffering;
    const mongooseSubdocumentResult = await validateStandardScheduleTemplateData(
      makePayload({ tutorialGroupNumber: 1, labGroupNumber: 1 })
    );
    assert.equal(String(mongooseSubdocumentResult.courses[0].courseOffering), String(offeringId));
    assert.equal(mongooseSubdocumentResult.courses[0].lectureGroupNumber, 1);
    assert.equal(mongooseSubdocumentResult.courses[0].tutorialGroupNumber, 1);
    assert.equal(mongooseSubdocumentResult.courses[0].labGroupNumber, 1);
    Course.findById = previousCourseFindById;
    CourseOffering.findById = previousOfferingFindById;
    console.log("PASS template validation reads Mongoose offering lecture, tutorial, and lab rows");

    StandardScheduleTemplate.findOne = async (query) =>
      query.groupNumber === 1 ? { _id: new mongoose.Types.ObjectId() } : null;
    await assert.rejects(
      validateStandardScheduleTemplateData(payload),
      /already exists for CS Semester 7 Study Group 1/i
    );
    StandardScheduleTemplate.findOne = async () => null;
    console.log("PASS template identity is unique by term, major, semester, and study group");

    const staleClientCoursePayload = makePayload({ course: String(otherCourseId) });
    const legacyValidated = await validateStandardScheduleTemplateData(staleClientCoursePayload);
    assert.equal(String(legacyValidated.courses[0].course), String(courseId));
    console.log("PASS validator always derives the internal catalogue course from the offering");

    await assert.rejects(
      validateStandardScheduleTemplateData({
        ...payload,
        courses: [payload.courses[0], payload.courses[0]],
      }),
      /same course offering is selected more than once/i
    );
    console.log("PASS duplicate template entries are detected by course offering ID");

    const allowedSameCourseDifferentOfferings = new StandardScheduleTemplate({
      academicTerm: termId,
      major: "CS",
      semester: 7,
      studyGroup: "1",
      groupNumber: 1,
      publicationStatus: "DRAFT",
      registeredCreditHours: 8,
      courses: [
        { course: courseId, courseOffering: offeringId, creditHours: 4 },
        { course: courseId, courseOffering: otherOfferingId, creditHours: 4 },
      ],
    });
    await allowedSameCourseDifferentOfferings.validate();

    const duplicateOffering = new StandardScheduleTemplate({
      academicTerm: termId,
      major: "CS",
      semester: 7,
      studyGroup: "1",
      groupNumber: 1,
      publicationStatus: "DRAFT",
      registeredCreditHours: 8,
      courses: [
        { course: courseId, courseOffering: offeringId, creditHours: 4 },
        { course: otherCourseId, courseOffering: offeringId, creditHours: 4 },
      ],
    });
    await assert.rejects(
      duplicateOffering.validate(),
      (error) => /same course offering/i.test(error.errors.courses.message)
    );
    console.log("PASS template model enforces uniqueness by offering ID");

    let createdTemplate;
    StandardScheduleTemplate.prototype.save = async function saveTemplate() {
      createdTemplate = this;
      return this;
    };
    StandardScheduleTemplate.findById = () => makePopulateQuery(createdTemplate);
    await createTemplate({ role: "COORDINATOR" }, payload);
    assert.ok(createdTemplate);
    assert.equal(String(createdTemplate.courses[0].courseOffering), String(offeringId));
    assert.equal(String(createdTemplate.courses[0].course), String(courseId));
    await createdTemplate.validate();
    console.log("PASS Req 28 creation persists the offering and its server-derived course link");

    const successfulSave = StandardScheduleTemplate.prototype.save;
    StandardScheduleTemplate.prototype.save = async function duplicateTemplate() {
      const error = new Error("duplicate template identity");
      error.code = 11000;
      throw error;
    };
    await assert.rejects(
      createTemplate({ role: "COORDINATOR" }, payload),
      (error) => error.statusCode === 409 && /template already exists/i.test(error.message)
    );
    StandardScheduleTemplate.prototype.save = successfulSave;
    console.log("PASS Req 28 duplicate-key races return a clear conflict instead of a server error");

    let updateSaved = false;
    const activeTemplate = {
      _id: templateId,
      academicTerm: termId,
      major: "CS",
      semester: 7,
      studyGroup: "1",
      groupNumber: 1,
      name: "Existing template",
      publicationStatus: "PUBLISHED",
      // Simulate a legacy course reference that differs from the offering.
      courses: [
        {
          course: otherCourseId,
          courseOffering: offeringId,
          lectureGroupNumber: 1,
          creditHours: 4,
        },
      ],
      async save() {
        updateSaved = true;
      },
    };
    let templateFindCalls = 0;
    StandardScheduleTemplate.findById = () => {
      templateFindCalls += 1;
      return templateFindCalls === 1
        ? Promise.resolve(activeTemplate)
        : makePopulateQuery(activeTemplate);
    };
    Schedule.countDocuments = async () => 1;

    await updateTemplate(
      { role: "COORDINATOR" },
      String(templateId),
      payload
    );
    assert.equal(updateSaved, true);
    assert.equal(String(activeTemplate.courses[0].courseOffering), String(offeringId));
    assert.equal(String(activeTemplate.courses[0].course), String(courseId));
    console.log("PASS Req 29 unchanged assigned template updates compare by offering ID");

    await assert.rejects(
      updateTemplate(
        { role: "COORDINATOR" },
        String(templateId),
        { ...payload, courses: [] }
      ),
      /published standard schedule template must contain at least one course offering/i
    );
    console.log("PASS Req 29 refuses an assigned template edit that removes its offering");

    templateFindCalls = 0;
    await assert.rejects(
      updateTemplate(
        { role: "COORDINATOR" },
        String(templateId),
        { ...payload, publicationStatus: "DRAFT" }
      ),
      (error) => error.statusCode === 409 && /assigned student/i.test(error.message)
    );
    console.log("PASS Req 29 locks publication status while students are assigned");

    const movableTemplate = {
      _id: templateId,
      academicTerm: termId,
      major: "CS",
      semester: 7,
      studyGroup: "1",
      groupNumber: 1,
      name: "Template before term change",
      publicationStatus: "PUBLISHED",
      courses: [{
        course: courseId,
        courseOffering: offeringId,
        lectureGroupNumber: 1,
        creditHours: 4,
      }],
      async save() {},
    };
    offering.academicTerm = otherTermId;
    templateFindCalls = 0;
    StandardScheduleTemplate.findById = () => {
      templateFindCalls += 1;
      return templateFindCalls === 1
        ? Promise.resolve(movableTemplate)
        : makePopulateQuery(movableTemplate);
    };
    Schedule.countDocuments = async () => 0;
    await updateTemplate(
      { role: "COORDINATOR" },
      String(templateId),
      { ...payload, academicTerm: String(otherTermId), name: "Template after term change" }
    );
    assert.equal(String(movableTemplate.academicTerm), String(otherTermId));
    console.log("PASS Req 29 persists an academic-term update for an unassigned template");
  } finally {
    Course.findById = originals.courseFindById;
    CourseOffering.findById = originals.offeringFindById;
    AcademicTerm.findById = originals.termFindById;
    StandardScheduleTemplate.findById = originals.templateFindById;
    StandardScheduleTemplate.findOne = originals.templateFindOne;
    Schedule.countDocuments = originals.scheduleCountDocuments;
    StandardScheduleTemplate.prototype.save = originals.templateSave;
  }
};

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
