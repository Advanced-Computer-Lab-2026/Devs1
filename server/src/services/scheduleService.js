const mongoose = require("mongoose");
const Student = require("../models/Student");
const Schedule = require("../models/Schedule");
const Course = require("../models/Course");
const CourseOffering = require("../models/CourseOffering");
const StandardScheduleTemplate = require("../models/StandardScheduleTemplate");
const WholeScheduleSwapRequest = require("../models/WholeScheduleSwapRequest");
const Advisor = require("../models/Advisor");
const AdvisorAssignment = require("../models/AdvisorAssignment");
const AcademicTerm = require("../models/AcademicTerm");
const BachelorOffering = require("../models/BachelorOffering");
const { getCurrentActiveAcademicTerm } = require("./academicTermService");
const { getScheduleMandatoryCourseIds } = require("./mandatoryCourseService");
const {
  notifyStudentOnOpenSwap,
  notifyStudentOnCompletedSwap,
  notifyStudentOnSwapEvent,
} = require("./notificationService");

const STUDENT_ID_PATTERN = /^\d{2}-\d{5}$/;

const httpError = (statusCode, message) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

const withSession = (query, session) => (session ? query.session(session) : query);

const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const groupBelongsToMajor = (group, major) => !group.major || group.major === major;
const getTemplateLectureGroupNumber = (template) => {
  const lectureGroupNumbers = [
    ...new Set(
      (template.courses || [])
        .map((entry) => Number(entry.lectureGroupNumber))
        .filter((groupNumber) => Number.isInteger(groupNumber))
    ),
  ];
  return lectureGroupNumbers.length === 1 ? lectureGroupNumbers[0] : null;
};
const sameLectureAndTutorialAssignments = (left, right) => {
  const leftEntries = new Map(
    (left.courses || []).map((entry) => [
      String(entry.course),
      `${entry.lectureGroupNumber ?? ""}|${entry.tutorialGroupNumber ?? ""}`,
    ])
  );
  const rightEntries = new Map(
    (right.courses || []).map((entry) => [
      String(entry.course),
      `${entry.lectureGroupNumber ?? ""}|${entry.tutorialGroupNumber ?? ""}`,
    ])
  );
  return (
    leftEntries.size === rightEntries.size &&
    [...leftEntries].every(([course, assignment]) => rightEntries.get(course) === assignment)
  );
};

const activityGroupNumbers = (entry, group, type, groups) => {
  const pairedTutorial = (groups || []).find(
    (candidate) =>
      candidate.type === "TUTORIAL" &&
      Number(candidate.groupNumber) === Number(
        type === "LAB" ? group.groupNumber : entry.tutorialGroupNumber
      ) &&
      (candidate.lectureGroupNumber === undefined ||
        Number(candidate.lectureGroupNumber) === Number(entry.lectureGroupNumber))
  );

  return {
    lectureGroupNumber:
      type === "LECTURE"
        ? group.groupNumber
        : type === "TUTORIAL"
          ? group.lectureGroupNumber ?? entry.lectureGroupNumber ?? null
          : pairedTutorial?.lectureGroupNumber ?? entry.lectureGroupNumber ?? group.groupNumber,
    tutorialGroupNumber:
      type === "TUTORIAL"
        ? group.groupNumber
        : entry.tutorialGroupNumber ?? (type === "LAB" ? group.groupNumber : null),
    labGroupNumber: entry.labGroupNumber ?? (type === "LAB" ? group.groupNumber : null),
  };
};

// Requirement 31: Access rules vary by role and schedule status.
// - Normal Students see only their own PROCESSED schedule
// - Advising Students see their own READY_FOR_STUDENT_REVIEW or PROCESSED schedules
// - Advisors/Coordinators see draft/ready/processed of assigned advising students
// - Administrators have read-only access to any schedule
const resolveStudentAndValidateAccess = async (viewer, studentId) => {
  let student;

  if (viewer.role === "STUDENT" || viewer.role === "ADMINISTRATOR") {
    // For STUDENT: ignores studentId and always gets their own
    // For ADMINISTRATOR: if studentId provided, use it; otherwise get their own (if they have a student profile)
    if (viewer.role === "STUDENT") {
      student = await Student.findOne({ user: viewer.id }).populate("user", "fullName email");
      if (!student) throw httpError(404, "No student profile is linked to this account.");
    } else {
      // ADMINISTRATOR viewing a specific student or their own
      if (studentId) {
        if (!STUDENT_ID_PATTERN.test(studentId)) {
          throw httpError(400, "Student IDs use the XX-XXXXX format, for example 64-12345.");
        }
        student = await Student.findOne({ studentId }).populate("user", "fullName email");
        if (!student) throw httpError(404, `No student with ID ${studentId} was found.`);
      } else {
        student = await Student.findOne({ user: viewer.id }).populate("user", "fullName email");
        if (!student) throw httpError(404, "No student profile is linked to this account.");
      }
    }

    return { student, canViewAllStatuses: viewer.role === "ADMINISTRATOR" };
  }

  // ADVISOR or COORDINATOR viewing a student's schedule
  if (!STUDENT_ID_PATTERN.test(studentId || "")) {
    throw httpError(400, "Student IDs use the XX-XXXXX format, for example 64-12345.");
  }

  student = await Student.findOne({ studentId }).populate("user", "fullName email");
  if (!student) throw httpError(404, `No student with ID ${studentId} was found.`);

  // Advisors can only view ADVISING students and must be active in the advising system.
  // Coordinators can view any student.
  if (viewer.role === "ADVISOR") {
    if (student.studentType !== "ADVISING") {
      throw httpError(403, "Advisors can only view advising students' schedules.");
    }

    const advisor = await Advisor.findOne({
      user: viewer.id,
      advisingSystemStatus: "ACTIVE",
    });
    if (!advisor) {
      throw httpError(403, "You are not currently part of the advising system.");
    }
  }

  return { student, canViewAllStatuses: true };
};

// Requirement 31: Determines which schedules the viewer can access based on their role
const canViewSchedule = (viewer, student, schedule) => {
  // ADMINISTRATOR has read-only access: can view draft, review-ready, or processed schedules
  if (viewer.role === "ADMINISTRATOR") {
    return ["DRAFT", "READY_FOR_STUDENT_REVIEW", "PROCESSED"].includes(schedule.status);
  }

  // For NORMAL STUDENT: can only view their own PROCESSED schedule
  if (viewer.role === "STUDENT" && student.studentType === "NORMAL") {
    return schedule.status === "PROCESSED";
  }

  // For ADVISING STUDENT: can only view their own READY_FOR_STUDENT_REVIEW or PROCESSED schedules
  if (viewer.role === "STUDENT" && student.studentType === "ADVISING") {
    return ["READY_FOR_STUDENT_REVIEW", "PROCESSED"].includes(schedule.status);
  }

  // ADVISOR and COORDINATOR can view draft, review-ready, or processed schedules
  if (["ADVISOR", "COORDINATOR"].includes(viewer.role)) {
    return ["DRAFT", "READY_FOR_STUDENT_REVIEW", "PROCESSED"].includes(schedule.status);
  }

  return false;
};

// Requirement 31: Transforms schedule entries and course offerings into a weekly calendar format
// Groups activities by day of week and time
const DAY_ORDER = { SUNDAY: 0, MONDAY: 1, TUESDAY: 2, WEDNESDAY: 3, THURSDAY: 4, FRIDAY: 5, SATURDAY: 6 };

// Requirement 60: the bachelor offering in a schedule is shown like a course,
// with weekly meetings with its supervisor instead of lectures, tutorials and
// labs. It uses the whole allowance, so it adds no registered hours itself.
const bachelorScheduleParts = async (schedule) => {
  const offeringId = schedule.bachelorProject?.offering;
  if (!offeringId) return null;
  const offering = await BachelorOffering.findById(offeringId).populate("bachelorProject").lean();
  if (!offering?.bachelorProject || String(offering.academicTerm) !== String(schedule.academicTerm)) {
    throw httpError(409, "This schedule's bachelor project offering no longer matches its academic term and must be repaired.");
  }
  const project = offering.bachelorProject;
  const supervisor = project.supervisor?.fullName || "";
  return {
    course: {
      courseId: String(offering._id),
      kind: "BACHELOR_PROJECT",
      code: project.code,
      name: project.title,
      creditHours: 0,
      isMandatory: false,
      supervisor,
      meetingsPerWeek: offering.meetings.length,
      lectureGroupNumber: null,
      tutorialGroupNumber: null,
      labGroupNumber: null,
    },
    activities: offering.meetings.map((meeting) => ({
      courseId: String(offering._id),
      kind: "BACHELOR_PROJECT",
      courseCode: project.code,
      courseName: project.title,
      type: "MEETING",
      frequency: "WEEKLY",
      day: meeting.day,
      dayIndex: DAY_ORDER[meeting.day] || 0,
      dayName: DAY_NAMES[DAY_ORDER[meeting.day] || 0],
      startTime: meeting.startTime,
      endTime: meeting.endTime,
      room: meeting.location || "To be arranged",
      supervisor,
      groupNumber: null,
    })),
  };
};

const buildWeeklySchedule = async (schedule) => {
  const bachelor = await bachelorScheduleParts(schedule);
  if (!schedule.entries || schedule.entries.length === 0) {
    const activities = bachelor ? [...bachelor.activities].sort((a, b) =>
      a.dayIndex - b.dayIndex || a.startTime.localeCompare(b.startTime)) : [];
    const busyDays = new Set(activities.map((activity) => activity.dayIndex));
    return {
      scheduleId: String(schedule._id),
      studentId: String(schedule.student),
      status: schedule.status,
      type: schedule.scheduleType,
      academicTermId: String(schedule.academicTerm),
      registeredCreditHours: schedule.registeredCreditHours,
      courses: bachelor ? [bachelor.course] : [],
      weeklyActivities: activities,
      daysOff: DAY_NAMES.filter((_, index) => !busyDays.has(index)),
    };
  }

  // Fetch all courses and course offerings referenced in this schedule
  const courseIds = [...new Set(schedule.entries.map((e) => String(e.course)))];
  const courses = await Course.find({ _id: { $in: courseIds } }).lean();
  const courseMap = new Map(courses.map((c) => [String(c._id), c]));

  // Resolve the exact offering stored on each schedule entry. Looking up the
  // first offering by course could display a different legacy offering when a
  // database contains historical data for the same course and term.
  const offeringIds = [
    ...new Set(schedule.entries.map((entry) => String(entry.courseOffering)).filter(Boolean)),
  ];
  const courseOfferings = await CourseOffering.find({ _id: { $in: offeringIds } }).lean();
  const offeringById = new Map(
    courseOfferings.map((offering) => [String(offering._id), offering])
  );
  const scheduleStudent = await Student.findById(
    schedule.student?._id || schedule.student
  )
    .select("major")
    .lean();
  const assignedTemplate = schedule.standardScheduleTemplate
    ? await StandardScheduleTemplate.findById(schedule.standardScheduleTemplate).select("major").lean() : null;
  const scheduleMajor = assignedTemplate?.major || scheduleStudent?.major;
  // Requirements 31 and 61: advising badges follow the same live academic
  // classification as the advising course panel; standard schedules keep
  // their stored flag.
  const mandatoryCourseIds = await getScheduleMandatoryCourseIds(schedule);

  const dayOrder = { SUNDAY: 0, MONDAY: 1, TUESDAY: 2, WEDNESDAY: 3, THURSDAY: 4, FRIDAY: 5, SATURDAY: 6 };
  const dayNames = DAY_NAMES;

  // Build courses summary and activities
  const coursesData = [];
  const activities = [];
  const invalidReferences = [];

  for (const entry of schedule.entries) {
    const course = courseMap.get(String(entry.course));
    const offering = offeringById.get(String(entry.courseOffering));

    if (
      !course ||
      !offering ||
      String(offering.course) !== String(entry.course) ||
      String(offering.academicTerm) !== String(schedule.academicTerm)
    ) {
      invalidReferences.push(String(entry.course));
      continue;
    }

    // Add course summary
    coursesData.push({
      courseId: String(entry.course),
      // Requirement 40: a slot-change request identifies the assigned offering.
      courseOfferingId: String(entry.courseOffering),
      code: course.code,
      name: course.name,
      creditHours: entry.creditHours,
      isMandatory: mandatoryCourseIds ? mandatoryCourseIds.has(String(entry.course)) : entry.isMandatory,
      lectureGroupNumber: entry.lectureGroupNumber || null,
      tutorialGroupNumber: entry.tutorialGroupNumber || null,
      labGroupNumber: entry.labGroupNumber || null,
    });

    // Add activities for each group type
    const groupsByType = {};
    offering.groups.forEach((group) => {
      if (!groupsByType[group.type]) groupsByType[group.type] = [];
      groupsByType[group.type].push(group);
    });

    // Lecture. A 3-hour lecture course can have one weekly and one biweekly
    // row with the same group number; render every selected lecture row.
    if (entry.lectureGroupNumber && groupsByType.LECTURE) {
      const lectureGroups = groupsByType.LECTURE.filter(
        (g) =>
          groupBelongsToMajor(g, entry.groupMajor || scheduleMajor) &&
          Number(g.groupNumber) === Number(entry.lectureGroupNumber)
      );
      lectureGroups.forEach((lectureGroup) => {
        activities.push({
          courseId: String(entry.course),
          courseCode: course.code,
          courseName: course.name,
          type: "LECTURE",
          frequency: lectureGroup.frequency || "WEEKLY",
          day: lectureGroup.day,
          dayIndex: dayOrder[lectureGroup.day] || 0,
          dayName: dayNames[dayOrder[lectureGroup.day] || 0],
          startTime: lectureGroup.startTime,
          endTime: lectureGroup.endTime,
          room: lectureGroup.room,
          groupNumber: lectureGroup.groupNumber,
          ...activityGroupNumbers(entry, lectureGroup, "LECTURE", offering.groups),
        });
      });
    }

    // Advising slot changes assign each component independently. A retained
    // tutorial must remain visible even if its parent lecture differs.
    if (entry.tutorialGroupNumber && groupsByType.TUTORIAL) {
      const tutorialGroups = groupsByType.TUTORIAL.filter(
        (g) =>
          groupBelongsToMajor(g, entry.groupMajor || scheduleMajor) &&
          Number(g.groupNumber) === Number(entry.tutorialGroupNumber) &&
          (schedule.scheduleType === "ADVISING" || g.lectureGroupNumber === undefined ||
            Number(g.lectureGroupNumber) === Number(entry.lectureGroupNumber))
      );
      tutorialGroups.forEach((tutorialGroup) => {
        activities.push({
          courseId: String(entry.course),
          courseCode: course.code,
          courseName: course.name,
          type: "TUTORIAL",
          frequency: tutorialGroup.frequency || "WEEKLY",
          day: tutorialGroup.day,
          dayIndex: dayOrder[tutorialGroup.day] || 0,
          dayName: dayNames[dayOrder[tutorialGroup.day] || 0],
          startTime: tutorialGroup.startTime,
          endTime: tutorialGroup.endTime,
          room: tutorialGroup.room,
          groupNumber: tutorialGroup.groupNumber,
          ...activityGroupNumbers(entry, tutorialGroup, "TUTORIAL", offering.groups),
        });
      });
    }

    // Lab
    if (entry.labGroupNumber && groupsByType.LAB) {
      const labGroups = groupsByType.LAB.filter(
        (g) =>
          groupBelongsToMajor(g, entry.groupMajor || scheduleMajor) &&
          Number(g.groupNumber) === Number(entry.labGroupNumber)
      );
      labGroups.forEach((labGroup) => {
        activities.push({
          courseId: String(entry.course),
          courseCode: course.code,
          courseName: course.name,
          type: "LAB",
          frequency: labGroup.frequency || "WEEKLY",
          day: labGroup.day,
          dayIndex: dayOrder[labGroup.day] || 0,
          dayName: dayNames[dayOrder[labGroup.day] || 0],
          startTime: labGroup.startTime,
          endTime: labGroup.endTime,
          room: labGroup.room,
          groupNumber: labGroup.groupNumber,
          ...activityGroupNumbers(entry, labGroup, "LAB", offering.groups),
        });
      });
    }
  }

  if (invalidReferences.length > 0) {
    throw httpError(
      409,
      "This schedule contains a course or offering reference that no longer matches the selected academic term. It must be repaired before it can be displayed."
    );
  }

  if (bachelor) {
    coursesData.unshift(bachelor.course);
    activities.push(...bachelor.activities);
  }

  // Sort activities by day and then by start time
  activities.sort((a, b) => {
    if (a.dayIndex !== b.dayIndex) return a.dayIndex - b.dayIndex;
    return a.startTime.localeCompare(b.startTime);
  });

  // Days off are those with no activities
  const daysWithActivities = new Set(activities.map((a) => a.dayIndex));
  const daysOff = dayNames
    .map((name, index) => ({ name, index }))
    .filter((day) => !daysWithActivities.has(day.index))
    .map((day) => day.name);

  return {
    scheduleId: String(schedule._id),
    studentId: String(schedule.student),
    status: schedule.status,
    type: schedule.scheduleType,
    academicTermId: String(schedule.academicTerm),
    registeredCreditHours: schedule.registeredCreditHours,
    courses: coursesData,
    weeklyActivities: activities,
    daysOff: daysOff,
  };
};

// Requirement 31: Get a student's schedule for the current academic term
const getStudentSchedule = async (viewer, studentId) => {
  const { student, canViewAllStatuses } = await resolveStudentAndValidateAccess(viewer, studentId);
  const currentTerm = await getCurrentActiveAcademicTerm();

  if (!currentTerm) {
    throw httpError(503, "No active academic term is currently set. Please contact administration.");
  }

  const schedule = await Schedule.findOne({
    student: student._id,
    academicTerm: currentTerm._id,
  });

  if (!schedule) {
    // Return a placeholder indicating no schedule exists
    return {
      scheduleId: null,
      studentId: String(student._id),
      studentGucId: student.studentId,
      studentName: student.user.fullName,
      status: "NOT_STARTED",
      type: null,
      academicTermId: String(currentTerm._id),
      registeredCreditHours: 0,
      courses: [],
      weeklyActivities: [],
      daysOff: [...DAY_NAMES],
      message: "No schedule assigned for the current academic term.",
    };
  }

  // Check access permissions
  if (!canViewSchedule(viewer, student, schedule)) {
    throw httpError(403, "You do not have permission to view this schedule.");
  }

  const weeklySchedule = await buildWeeklySchedule(schedule);

  return {
    ...weeklySchedule,
    // Requirement 80: order refreshed views against confirmed transitions.
    version: schedule.version,
    studentGucId: student.studentId,
    studentName: student.user.fullName,
  };
};

// Requirement 49: the signed-in student's own schedule for download or print.
// Uses the same access rules as requirement 31 and only allows a schedule that
// has been processed.
const getProcessedScheduleForDownload = async (viewer) => {
  const schedule = await getStudentSchedule(viewer);
  if (schedule.status !== "PROCESSED") {
    throw httpError(409, "Only a processed schedule can be downloaded or printed.");
  }
  const term = await AcademicTerm.findById(schedule.academicTermId).lean();
  return {
    ...schedule,
    academicTerm: term ? { academicYear: term.academicYear, season: term.season } : null,
  };
};

// Requirement 32: Student views registered courses and credit hours
// Roles: NORMAL STUDENT and ADVISING STUDENT (plus authorized advisors/administrators)
const getStudentRegisteredCourses = async (viewer, studentId) => {
  const { student } = await resolveStudentAndValidateAccess(viewer, studentId);
  const currentTerm = await getCurrentActiveAcademicTerm();

  if (!currentTerm) {
    throw httpError(503, "No active academic term is currently set. Please contact administration.");
  }

  const schedule = await Schedule.findOne({
    student: student._id,
    academicTerm: currentTerm._id,
  });

  if (!schedule) {
    return {
      scheduleId: null,
      studentId: String(student._id),
      studentGucId: student.studentId,
      studentName: student.user?.fullName || "",
      academicTerm: {
        id: String(currentTerm._id),
        academicYear: currentTerm.academicYear,
        season: currentTerm.season,
      },
      status: "NOT_STARTED",
      scheduleType: null,
      courses: [],
      totalRegisteredCreditHours: 0,
      registeredCreditHours: 0,
      message: "No registered schedule found for the current academic term.",
    };
  }

  // Check access permissions using same visibility rules as Requirement 31
  if (!canViewSchedule(viewer, student, schedule)) {
    throw httpError(403, "You do not have permission to view this schedule.");
  }

  const courseIds = [...new Set(schedule.entries.map((e) => String(e.course)))];
  const courses = await Course.find({ _id: { $in: courseIds } }).lean();
  const courseMap = new Map(courses.map((c) => [String(c._id), c]));

  const coursesData = [];
  let calculatedTotalHours = 0;
  const mandatoryCourseIds = await getScheduleMandatoryCourseIds(schedule);

  for (const entry of schedule.entries) {
    const course = courseMap.get(String(entry.course));
    if (!course) continue;

    const creditHours = Number(entry.creditHours ?? course.creditHours ?? 0);
    calculatedTotalHours += creditHours;

    coursesData.push({
      courseId: String(entry.course),
      code: course.code,
      name: course.name,
      creditHours,
      lectureGroupNumber: entry.lectureGroupNumber || null,
      tutorialGroupNumber: entry.tutorialGroupNumber || null,
      labGroupNumber: entry.labGroupNumber || null,
      isMandatory: mandatoryCourseIds ? mandatoryCourseIds.has(String(entry.course)) : Boolean(entry.isMandatory),
    });
  }

  const bachelor = await bachelorScheduleParts(schedule);
  if (bachelor) coursesData.unshift(bachelor.course);
  return {
    scheduleId: String(schedule._id),
    studentId: String(student._id),
    studentGucId: student.studentId,
    studentName: student.user?.fullName || "",
    academicTerm: {
      id: String(currentTerm._id),
      academicYear: currentTerm.academicYear,
      season: currentTerm.season,
    },
    status: schedule.status,
    scheduleType: schedule.scheduleType,
    courses: coursesData,
    totalRegisteredCreditHours: calculatedTotalHours,
    registeredCreditHours: calculatedTotalHours,
  };
};

// Requirement 33: Student views lecture, tutorial, and lab details for a registered course
// This endpoint allows a student to view the assigned groups for a course they're registered with
const getStudentCourseDetails = async (viewer, courseId, studentId) => {
  const { student } = await resolveStudentAndValidateAccess(viewer, studentId);
  const currentTerm = await getCurrentActiveAcademicTerm();

  if (!currentTerm) {
    throw httpError(503, "No active academic term is currently set. Please contact administration.");
  }

  const schedule = await Schedule.findOne({
    student: student._id,
    academicTerm: currentTerm._id,
  });

  if (!schedule) {
    throw httpError(404, "No schedule found for this student in the current academic term.");
  }

  // Check access permissions using same visibility rules as Requirement 31
  if (!canViewSchedule(viewer, student, schedule)) {
    throw httpError(403, "You do not have permission to view this schedule.");
  }

  // Verify student is registered for this course
  const scheduleEntry = schedule.entries.find((e) => String(e.course) === String(courseId));
  if (!scheduleEntry) {
    throw httpError(404, "This student is not registered for this course.");
  }

  // Fetch course details
  const course = await Course.findById(courseId);
  if (!course) {
    throw httpError(404, "Course not found.");
  }

  // Resolve the exact offering stored on the student's schedule entry. This
  // preserves historical schedules if another offering for the same course is
  // ever present in the database.
  const courseOffering = await CourseOffering.findById(scheduleEntry.courseOffering).lean();

  if (
    !courseOffering ||
    String(courseOffering.course) !== String(courseId) ||
    String(courseOffering.academicTerm) !== String(currentTerm._id)
  ) {
    throw httpError(404, "No offering found for this course in the current academic term.");
  }

  const assignedTemplate = schedule.standardScheduleTemplate
    ? await StandardScheduleTemplate.findById(schedule.standardScheduleTemplate).select("major").lean() : null;
  const scheduleMajor = assignedTemplate?.major || student.major;

  // Build groups data based on assigned group numbers
  const groupsByType = {};
  courseOffering.groups.forEach((group) => {
    if (!groupsByType[group.type]) groupsByType[group.type] = [];
    groupsByType[group.type].push(group);
  });

  const mandatoryCourseIds = await getScheduleMandatoryCourseIds(schedule);
  const courseDetails = {
    courseId: String(course._id),
    code: course.code,
    name: course.name,
    creditHours: scheduleEntry.creditHours || course.creditHours || 0,
    lectureHours: course.lectureHours || 0,
    tutorialHours: course.tutorialHours || 0,
    labHours: course.labHours || 0,
    isMandatory: mandatoryCourseIds ? mandatoryCourseIds.has(String(scheduleEntry.course)) : Boolean(scheduleEntry.isMandatory),
    lectures: [],
    tutorials: [],
    labs: [],
  };

  // Add lecture details. Preserve every lecture row, including a reserved
  // biweekly lecture with the same group number.
  if (scheduleEntry.lectureGroupNumber && groupsByType.LECTURE) {
    const lectureGroups = groupsByType.LECTURE.filter(
      (g) =>
        groupBelongsToMajor(g, scheduleMajor) &&
        Number(g.groupNumber) === Number(scheduleEntry.lectureGroupNumber)
    );
    lectureGroups.forEach((lectureGroup) => {
      courseDetails.lectures.push({
        groupNumber: lectureGroup.groupNumber,
        lectureGroupNumber: lectureGroup.groupNumber,
        tutorialGroupNumber: scheduleEntry.tutorialGroupNumber || null,
        labGroupNumber: scheduleEntry.labGroupNumber || null,
        frequency: lectureGroup.frequency || "WEEKLY",
        day: lectureGroup.day,
        startTime: lectureGroup.startTime,
        endTime: lectureGroup.endTime,
        room: lectureGroup.room,
        maximumCapacity: lectureGroup.maximumCapacity,
        assignedStudentCount: lectureGroup.assignedStudentCount,
      });
    });
  }

  // Match the weekly timetable: advising students retain independently
  // assigned tutorials when only their lecture slot changes.
  if (scheduleEntry.tutorialGroupNumber && groupsByType.TUTORIAL) {
    const tutorialGroups = groupsByType.TUTORIAL.filter(
      (g) =>
        groupBelongsToMajor(g, scheduleMajor) &&
        Number(g.groupNumber) === Number(scheduleEntry.tutorialGroupNumber) &&
        (schedule.scheduleType === "ADVISING" || g.lectureGroupNumber === undefined ||
          Number(g.lectureGroupNumber) === Number(scheduleEntry.lectureGroupNumber))
    );
    tutorialGroups.forEach((tutorialGroup) => {
      courseDetails.tutorials.push({
        groupNumber: tutorialGroup.groupNumber,
        lectureGroupNumber: tutorialGroup.lectureGroupNumber || scheduleEntry.lectureGroupNumber || null,
        tutorialGroupNumber: tutorialGroup.groupNumber,
        labGroupNumber: scheduleEntry.labGroupNumber || null,
        frequency: tutorialGroup.frequency || "WEEKLY",
        day: tutorialGroup.day,
        startTime: tutorialGroup.startTime,
        endTime: tutorialGroup.endTime,
        room: tutorialGroup.room,
        maximumCapacity: tutorialGroup.maximumCapacity,
        assignedStudentCount: tutorialGroup.assignedStudentCount,
      });
    });
  }

  // Add lab details
  if (scheduleEntry.labGroupNumber && groupsByType.LAB) {
    const labGroups = groupsByType.LAB.filter(
      (g) =>
        groupBelongsToMajor(g, scheduleMajor) &&
        Number(g.groupNumber) === Number(scheduleEntry.labGroupNumber)
    );
    labGroups.forEach((labGroup) => {
      courseDetails.labs.push({
        groupNumber: labGroup.groupNumber,
        ...activityGroupNumbers(scheduleEntry, labGroup, "LAB", courseOffering.groups),
        frequency: labGroup.frequency || "WEEKLY",
        day: labGroup.day,
        startTime: labGroup.startTime,
        endTime: labGroup.endTime,
        room: labGroup.room,
        maximumCapacity: labGroup.maximumCapacity,
        assignedStudentCount: labGroup.assignedStudentCount,
      });
    });
  }

  return courseDetails;
};

// Requirement 34: Normal student views eligible destination groups for whole-schedule swap
// Shows only standard schedule groups for the same term whose course-code set exactly matches
const getEligibleSwapGroups = async (viewer, studentId) => {
  // Only normal students can view eligible swap groups
  if (viewer.role !== "STUDENT") {
    throw httpError(403, "Only students can view eligible swap groups.");
  }

  let student;
  if (studentId) {
    throw httpError(400, "Students can only view their own eligible swap groups.");
  }

  student = await Student.findOne({ user: viewer.id }).populate("user", "fullName email");
  if (!student) {
    throw httpError(404, "No student profile is linked to this account.");
  }

  if (student.studentType !== "NORMAL") {
    throw httpError(403, "Only normal students can perform schedule swaps.");
  }

  const currentTerm = await getCurrentActiveAcademicTerm();
  if (!currentTerm) {
    throw httpError(503, "No active academic term is currently set. Please contact administration.");
  }

  // Get student's current schedule
  const currentSchedule = await Schedule.findOne({
    student: student._id,
    academicTerm: currentTerm._id,
  }).lean();

  if (!currentSchedule) {
    return {
      studentId: String(student._id),
      studentGucId: student.studentId,
      academicTerm: {
        id: String(currentTerm._id),
        academicYear: currentTerm.academicYear,
        season: currentTerm.season,
        wholeScheduleSwapDeadline: currentTerm.wholeScheduleSwapDeadline,
      },
      currentScheduleType: null,
      currentGroupNumber: null,
      studentCourseCodeSet: [],
      eligibleGroups: [],
      message: "No schedule found. Cannot determine eligible swap groups.",
    };
  }

  // Only PROCESSED schedules can be swapped
  if (currentSchedule.status !== "PROCESSED") {
    return {
      studentId: String(student._id),
      studentGucId: student.studentId,
      academicTerm: {
        id: String(currentTerm._id),
        academicYear: currentTerm.academicYear,
        season: currentTerm.season,
        wholeScheduleSwapDeadline: currentTerm.wholeScheduleSwapDeadline,
      },
      currentScheduleType: currentSchedule.scheduleType,
      currentGroupNumber: null,
      studentCourseCodeSet: [],
      eligibleGroups: [],
      message: "Only processed schedules can be swapped. Your schedule is not ready for swap.",
    };
  }

  // Extract current course IDs. Candidate-template course IDs are added after
  // loading the templates so code-set comparisons include different subjects.
  const currentCourseIds = currentSchedule.entries.map((e) => String(e.course));

  // Determine current group number if schedule is standard
  let currentGroupNumber = null;
  let currentTemplate = null;
  if (currentSchedule.scheduleType === "STANDARD") {
    // The schedule stores the exact template used for this student. Looking
    // up an arbitrary template for the same cohort can report the wrong group.
    currentTemplate = currentSchedule.standardScheduleTemplate
      ? await StandardScheduleTemplate.findById(
          currentSchedule.standardScheduleTemplate
        ).lean()
      : null;
    if (currentTemplate) {
      currentGroupNumber = getTemplateLectureGroupNumber(currentTemplate);
    }
  }

  if (currentSchedule.bachelorProject || currentSchedule.scheduleType !== "STANDARD" || !currentTemplate) {
    return {
      studentId: String(student._id),
      studentGucId: student.studentId,
      academicTerm: {
        id: String(currentTerm._id),
        academicYear: currentTerm.academicYear,
        season: currentTerm.season,
        wholeScheduleSwapDeadline: currentTerm.wholeScheduleSwapDeadline,
      },
      currentScheduleType: currentSchedule.scheduleType,
      currentGroupNumber,
      studentCourseCodeSet: [],
      eligibleGroups: [],
      message:
        "Only a processed standard schedule with an assigned published template can be used for whole-schedule swaps.",
    };
  }

  // Find all published standard schedule templates for same term/major/semester
  const allTemplates = await StandardScheduleTemplate.find({
    academicTerm: currentTerm._id,
    major: currentTemplate.major,
    semester: currentTemplate.semester,
    publicationStatus: "PUBLISHED",
  }).lean();

  // A whole-schedule swap needs a real counterpart. Published templates that
  // are not currently assigned to another normal student's processed standard
  // schedule remain valid administrative templates, but are not actionable
  // swap destinations.
  const eligibleCounterparts = await Student.find({
    _id: { $ne: student._id },
    studentType: "NORMAL",
    enrollmentStatus: "ACTIVE",
  }).select("_id").lean();
  const assignedSchedules = await Schedule.find({
    academicTerm: currentTerm._id,
    student: { $in: eligibleCounterparts.map((counterpart) => counterpart._id) },
    scheduleType: "STANDARD",
    status: "PROCESSED",
    standardScheduleTemplate: { $ne: null },
  }).select("standardScheduleTemplate").lean();
  const assignedTemplateIds = new Set(
    assignedSchedules.map((schedule) => String(schedule.standardScheduleTemplate))
  );

  const templateCourseIds = allTemplates.flatMap((template) =>
    template.courses.map((entry) => String(entry.course))
  );
  const courseIds = [...new Set([...currentCourseIds, ...templateCourseIds])];
  const courses = await Course.find({ _id: { $in: courseIds } }).lean();
  const courseMap = new Map(courses.map((c) => [String(c._id), c]));
  const currentCourseCodes = currentCourseIds
    .map((cid) => courseMap.get(cid)?.code || "")
    .filter(Boolean)
    .sort();
  const currentCourseCodeSet = new Set(currentCourseCodes);

  if (allTemplates.length === 0) {
    return {
      studentId: String(student._id),
      studentGucId: student.studentId,
      academicTerm: {
        id: String(currentTerm._id),
        academicYear: currentTerm.academicYear,
        season: currentTerm.season,
        wholeScheduleSwapDeadline: currentTerm.wholeScheduleSwapDeadline,
      },
      currentScheduleType: currentSchedule.scheduleType,
      currentGroupNumber,
      studentCourseCodeSet: currentCourseCodes,
      eligibleGroups: [],
      message: "No standard schedule templates available for your program.",
    };
  }

  // Filter templates with exact same course code set. A different template
  // can intentionally use the same lecture/study group with another tutorial
  // group, so exclude only the student's current template itself.
  const eligibleTemplates = [];
  for (const template of allTemplates) {
    if (currentTemplate && String(template._id) === String(currentTemplate._id)) {
      continue;
    }
    if (!assignedTemplateIds.has(String(template._id))) continue;
    const templateLectureGroupNumber = getTemplateLectureGroupNumber(template);
    if (
      templateLectureGroupNumber === null ||
      sameLectureAndTutorialAssignments(currentTemplate, template)
    ) {
      continue;
    }

    // Extract course codes from template
    const templateCourseCodes = template.courses
      .map((c) => courseMap.get(String(c.course))?.code || "")
      .filter((code) => code)
      .sort();
    const templateCourseCodeSet = new Set(templateCourseCodes);

    // Check for exact match
    if (
      templateCourseCodes.length === currentCourseCodes.length &&
      templateCourseCodeSet.size === templateCourseCodes.length &&
      templateCourseCodeSet.size === currentCourseCodeSet.size &&
      templateCourseCodes.every((code) => currentCourseCodeSet.has(code))
    ) {
      eligibleTemplates.push(template);
    }
  }

  // Build complete weekly schedule for each eligible group
  const eligibleGroups = [];

  for (const template of eligibleTemplates) {
    // Fetch offering and course details for this template
    const offeringIds = template.courses.map((c) => String(c.courseOffering));
    const offerings = await CourseOffering.find({ _id: { $in: offeringIds } }).lean();
    const offeringMap = new Map(offerings.map((o) => [String(o._id), o]));

    // Build activities for this group
    const activities = [];
    let complete = true;
    const dayOrder = { SUNDAY: 0, MONDAY: 1, TUESDAY: 2, WEDNESDAY: 3, THURSDAY: 4, FRIDAY: 5, SATURDAY: 6 };
    const dayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

    for (const entry of template.courses) {
      const course = courseMap.get(String(entry.course));
      const offering = offeringMap.get(String(entry.courseOffering));

      const seasonAllowed =
        !course?.offeringSeasons?.length ||
        course.offeringSeasons.includes(currentTerm.season);

      if (
        !course ||
        !offering ||
        offering.publicationStatus !== "PUBLISHED" ||
        String(offering.academicTerm) !== String(currentTerm._id) ||
        !seasonAllowed
      ) {
        complete = false;
        continue;
      }

      // Build groups index
      const groupsByType = {};
      offering.groups.forEach((group) => {
        if (!groupsByType[group.type]) groupsByType[group.type] = [];
        groupsByType[group.type].push(group);
      });

      const selectedGroupExists = (type, groupNumber) =>
        offering.groups.some(
          (group) =>
            group.type === type &&
            groupBelongsToMajor(group, template.major) &&
            Number(group.groupNumber) === Number(groupNumber)
        );
      const selectedTutorialMatchesLecture = offering.groups.some(
        (group) =>
          group.type === "TUTORIAL" &&
          groupBelongsToMajor(group, template.major) &&
          Number(group.groupNumber) === Number(entry.tutorialGroupNumber) &&
          (group.lectureGroupNumber === undefined ||
            Number(group.lectureGroupNumber) === Number(entry.lectureGroupNumber))
      );

      if (course.lectureHours > 0 && !selectedGroupExists("LECTURE", entry.lectureGroupNumber)) complete = false;
      if (course.tutorialHours > 0 && !selectedGroupExists("TUTORIAL", entry.tutorialGroupNumber)) complete = false;
      if (course.tutorialHours > 0 && !selectedTutorialMatchesLecture) complete = false;
      if (course.labHours > 0 && !selectedGroupExists("LAB", entry.labGroupNumber)) complete = false;

      // Add every lecture activity, including a weekly + biweekly pair.
      if (entry.lectureGroupNumber && groupsByType.LECTURE) {
        const lectureGroups = groupsByType.LECTURE.filter(
          (g) =>
            groupBelongsToMajor(g, template.major) &&
            Number(g.groupNumber) === Number(entry.lectureGroupNumber)
        );
        lectureGroups.forEach((lectureGroup) => {
          activities.push({
            courseCode: course.code,
            courseName: course.name,
            type: "LECTURE",
            frequency: lectureGroup.frequency || "WEEKLY",
            day: lectureGroup.day,
            dayIndex: dayOrder[lectureGroup.day] || 0,
            dayName: dayNames[dayOrder[lectureGroup.day] || 0],
            startTime: lectureGroup.startTime,
            endTime: lectureGroup.endTime,
            room: lectureGroup.room,
            groupNumber: lectureGroup.groupNumber,
            ...activityGroupNumbers(entry, lectureGroup, "LECTURE", offering.groups),
          });
        });
      }

      // Add tutorial activities
      if (entry.tutorialGroupNumber && groupsByType.TUTORIAL) {
        const tutorialGroups = groupsByType.TUTORIAL.filter(
          (g) =>
            groupBelongsToMajor(g, template.major) &&
            Number(g.groupNumber) === Number(entry.tutorialGroupNumber) &&
            (g.lectureGroupNumber === undefined ||
              Number(g.lectureGroupNumber) === Number(entry.lectureGroupNumber))
        );
        tutorialGroups.forEach((tutorialGroup) => {
          activities.push({
            courseCode: course.code,
            courseName: course.name,
            type: "TUTORIAL",
            frequency: tutorialGroup.frequency || "WEEKLY",
            day: tutorialGroup.day,
            dayIndex: dayOrder[tutorialGroup.day] || 0,
            dayName: dayNames[dayOrder[tutorialGroup.day] || 0],
            startTime: tutorialGroup.startTime,
            endTime: tutorialGroup.endTime,
            room: tutorialGroup.room,
            groupNumber: tutorialGroup.groupNumber,
            ...activityGroupNumbers(entry, tutorialGroup, "TUTORIAL", offering.groups),
          });
        });
      }

      // Add lab activities
      if (entry.labGroupNumber && groupsByType.LAB) {
        const labGroups = groupsByType.LAB.filter(
          (g) =>
            groupBelongsToMajor(g, template.major) &&
            Number(g.groupNumber) === Number(entry.labGroupNumber)
        );
        labGroups.forEach((labGroup) => {
          activities.push({
            courseCode: course.code,
            courseName: course.name,
            type: "LAB",
            frequency: labGroup.frequency || "WEEKLY",
            day: labGroup.day,
            dayIndex: dayOrder[labGroup.day] || 0,
            dayName: dayNames[dayOrder[labGroup.day] || 0],
            startTime: labGroup.startTime,
            endTime: labGroup.endTime,
            room: labGroup.room,
            groupNumber: labGroup.groupNumber,
            ...activityGroupNumbers(entry, labGroup, "LAB", offering.groups),
          });
        });
      }
    }

    // Sort activities by day and time
    activities.sort((a, b) => {
      if (a.dayIndex !== b.dayIndex) return a.dayIndex - b.dayIndex;
      return a.startTime.localeCompare(b.startTime);
    });

    if (!complete) continue;

    eligibleGroups.push({
      templateId: String(template._id),
      groupNumber: getTemplateLectureGroupNumber(template),
      lectureGroupNumber: getTemplateLectureGroupNumber(template),
      studyGroup: template.studyGroup,
      coursesCount: template.courses.length,
      registeredCreditHours: template.registeredCreditHours,
      selectedGroups: template.courses.map((entry) => ({
        courseCode: courseMap.get(String(entry.course))?.code || "",
        lectureGroupNumber: entry.lectureGroupNumber ?? null,
        tutorialGroupNumber: entry.tutorialGroupNumber ?? null,
        labGroupNumber: entry.labGroupNumber ?? null,
      })),
      weeklyActivities: activities,
    });
  }

  // Sort by study group, then by selected component groups so same-numbered
  // destinations remain visibly distinct.
  eligibleGroups.sort((a, b) => {
    const groupDifference = a.groupNumber - b.groupNumber;
    if (groupDifference !== 0) return groupDifference;
    return JSON.stringify(a.selectedGroups).localeCompare(JSON.stringify(b.selectedGroups));
  });

  // Collapse duplicate templates with the same complete component assignment
  // into one selectable option. Every holder of any compatible template will
  // still receive the request.
  const distinctEligibleGroups = [];
  const optionBySignature = new Map();
  for (const group of eligibleGroups) {
    const signature = JSON.stringify(
      group.selectedGroups
        .map((selection) => ({
          courseCode: selection.courseCode,
          lectureGroupNumber: selection.lectureGroupNumber,
          tutorialGroupNumber: selection.tutorialGroupNumber,
          labGroupNumber: selection.labGroupNumber,
        }))
        .sort((left, right) => left.courseCode.localeCompare(right.courseCode))
    );
    const existing = optionBySignature.get(signature);
    if (existing) {
      existing.compatibleTemplateIds.push(group.templateId);
      continue;
    }
    const option = { ...group, compatibleTemplateIds: [group.templateId] };
    optionBySignature.set(signature, option);
    distinctEligibleGroups.push(option);
  }

  return {
    studentId: String(student._id),
    studentGucId: student.studentId,
    studentName: student.user.fullName,
    academicTerm: {
      id: String(currentTerm._id),
      academicYear: currentTerm.academicYear,
      season: currentTerm.season,
      wholeScheduleSwapDeadline: currentTerm.wholeScheduleSwapDeadline,
    },
    currentScheduleType: currentSchedule.scheduleType,
    currentGroupNumber,
    studentCourseCodeSet: currentCourseCodes,
    eligibleGroups: distinctEligibleGroups,
  };
};

// Requirement 37: show open swap requests that the signed-in normal student
// can complete. The requester is deliberately represented only by schedule
// data; identity fields are never returned.
const requireNormalStudent = async (viewer, session) => {
  if (viewer?.role !== "STUDENT") throw httpError(403, "Only normal students can use whole-schedule swaps.");
  const student = await withSession(Student.findOne({ user: viewer.id }), session);
  if (!student || student.studentType !== "NORMAL") {
    throw httpError(403, "Only normal students can use whole-schedule swaps.");
  }
  return student;
};

const ensureSwapDeadlineOpen = (term, now = new Date()) => {
  if (now > new Date(term.wholeScheduleSwapDeadline)) {
    throw httpError(403, "The whole-schedule swap deadline has passed.");
  }
};

const syncSwapRequestDeadlineStatuses = async (term, requester = null) => {
  const scope = { academicTerm: term._id, ...(requester ? { requester } : {}) };
  const now = new Date();
  if (now > new Date(term.wholeScheduleSwapDeadline)) {
    await WholeScheduleSwapRequest.updateMany(
      { ...scope, status: "OPEN" },
      { $set: { status: "EXPIRED", expiredAt: now } },
      { runValidators: true }
    );
    return;
  }

  const expired = await WholeScheduleSwapRequest.find({ ...scope, status: "EXPIRED", invalidatedAt: { $exists: false } })
    .sort({ submittedAt: -1, _id: -1 })
    .select("_id requester")
    .lean();
  if (!expired.length) return;
  const open = await WholeScheduleSwapRequest.find({
    academicTerm: term._id,
    status: "OPEN",
    requester: { $in: expired.map((request) => request.requester) },
  }).select("requester").lean();
  const activeRequesters = new Set(open.map((request) => String(request.requester)));
  for (const request of expired) {
    const studentId = String(request.requester);
    if (activeRequesters.has(studentId)) continue;
    const revived = await WholeScheduleSwapRequest.updateOne(
      { _id: request._id, status: "EXPIRED", invalidatedAt: { $exists: false } },
      { $set: { status: "OPEN" }, $unset: { expiredAt: "" } },
      { runValidators: true }
    );
    if (revived.modifiedCount) activeRequesters.add(studentId);
  }
};

const getProcessedStandardSwapContext = async (student, term, session) => {
  const schedule = await withSession(
    Schedule.findOne({ student: student._id, academicTerm: term._id }).lean(),
    session
  );
  if (
    !schedule || schedule.status !== "PROCESSED" || schedule.scheduleType !== "STANDARD" ||
    schedule.bachelorProject || !schedule.standardScheduleTemplate || !schedule.entries?.length
  ) return null;

  const template = await withSession(
    StandardScheduleTemplate.findById(schedule.standardScheduleTemplate).lean(),
    session
  );
  if (
    !template || template.publicationStatus !== "PUBLISHED" ||
    String(template.academicTerm) !== String(term._id)
  ) return null;

  const scheduleCourseIds = schedule.entries.map((entry) => String(entry.course));
  const templateCourseIds = template.courses.map((entry) => String(entry.course));
  const uniqueScheduleIds = [...new Set(scheduleCourseIds)];
  const uniqueTemplateIds = [...new Set(templateCourseIds)];
  if (
    scheduleCourseIds.length !== uniqueScheduleIds.length ||
    templateCourseIds.length !== uniqueTemplateIds.length ||
    uniqueScheduleIds.length !== uniqueTemplateIds.length ||
    uniqueScheduleIds.some((id) => !uniqueTemplateIds.includes(id))
  ) return null;

  const courses = await withSession(
    Course.find({ _id: { $in: uniqueScheduleIds } }).select("code").lean(),
    session
  );
  if (courses.length !== uniqueScheduleIds.length) return null;
  const courseCodes = courses.map((course) => String(course.code).trim().toUpperCase()).sort();
  const groupNumber = getTemplateLectureGroupNumber(template);
  if (groupNumber === null) return null;
  return { student, schedule, template, groupNumber, courseCodes };
};

const buildSwapScheduleView = async (context) => {
  if (!context) return null;
  return buildWeeklySchedule(context.schedule);
};

const snapshotScheduleEntries = async (schedule, session = null) => {
  const template = schedule.standardScheduleTemplate
    ? await withSession(StandardScheduleTemplate.findById(schedule.standardScheduleTemplate).select("major").lean(), session) : null;
  const groupMajor = schedule.groupMajor || template?.major;
  const ids = [...new Set(schedule.entries.map((entry) => String(entry.course)))];
  const courses = await withSession(
    Course.find({ _id: { $in: ids } }).select("code name").lean(),
    session
  );
  const courseMap = new Map(courses.map((course) => [String(course._id), course]));
  if (courses.length !== ids.length) throw httpError(409, "A scheduled course is no longer available.");
  return schedule.entries.map((entry) => {
    const course = courseMap.get(String(entry.course));
    return {
      course: entry.course,
      courseCode: course.code,
      courseName: course.name,
      groupMajor,
      courseOffering: entry.courseOffering,
      lectureGroupNumber: entry.lectureGroupNumber,
      tutorialGroupNumber: entry.tutorialGroupNumber,
      labGroupNumber: entry.labGroupNumber,
      creditHours: entry.creditHours,
      isMandatory: Boolean(entry.isMandatory),
      addedThroughExtraHours: Boolean(entry.addedThroughExtraHours),
    };
  });
};

const scheduleEntriesMatchSnapshot = (snapshot, entries) => {
  const signature = (entry) => [
    String(entry.course),
    String(entry.courseOffering),
    entry.lectureGroupNumber ?? null,
    entry.tutorialGroupNumber ?? null,
    entry.labGroupNumber ?? null,
    Number(entry.creditHours || 0),
  ].join("|");
  const snapshotSignatures = (snapshot || []).map(signature).sort();
  const currentSignatures = (entries || []).map(signature).sort();
  return snapshotSignatures.length > 0 &&
    snapshotSignatures.length === currentSignatures.length &&
    snapshotSignatures.every((value, index) => value === currentSignatures[index]);
};

const scheduleOptionLabel = require("./swapOptionLabel");

const getNormalStudentHolders = async (templateIds, academicTerm, excludedStudentIds = []) => {
  const schedules = await Schedule.find({
    academicTerm,
    scheduleType: "STANDARD",
    status: "PROCESSED",
    standardScheduleTemplate: { $in: templateIds },
    student: { $nin: excludedStudentIds },
  }).select("student").lean();
  const students = await Student.find({
    _id: { $in: schedules.map((schedule) => schedule.student) },
    studentType: "NORMAL",
    enrollmentStatus: "ACTIVE",
  }).select("_id").lean();
  return students.map((candidate) => candidate._id);
};

const createSwapRequest = async (viewer, data) => {
  const student = await requireNormalStudent(viewer);
  const currentTerm = await getCurrentActiveAcademicTerm();
  if (!currentTerm) throw httpError(503, "No active academic term is currently set. Please contact administration.");
  ensureSwapDeadlineOpen(currentTerm);

  await syncSwapRequestDeadlineStatuses(currentTerm, student._id);

  const existingOpenRequest = await WholeScheduleSwapRequest.findOne({ requester: student._id, status: "OPEN" }).lean();
  if (existingOpenRequest) throw httpError(409, "You already have an active whole-schedule swap request.");

  const context = await getProcessedStandardSwapContext(student, currentTerm);
  if (!context) throw httpError(409, "A processed standard schedule is required to submit a swap request.");

  const eligible = await getEligibleSwapGroups(viewer);
  const requestedTemplateIds = (data.desiredTemplateIds || []).map(String);
  const selectedEligibleTemplates = requestedTemplateIds.length
    ? eligible.eligibleGroups.filter((group) => requestedTemplateIds.includes(String(group.templateId)))
    : eligible.eligibleGroups.filter((group) =>
      (data.desiredGroupNumbers || []).map(Number).includes(Number(group.groupNumber))
    );
  if (requestedTemplateIds.length && selectedEligibleTemplates.length !== requestedTemplateIds.length) {
    throw httpError(400, "One or more selected destination schedules are not eligible for your current schedule.");
  }
  const desiredGroupNumbers = [...new Set(selectedEligibleTemplates.map((group) => Number(group.groupNumber)))]
    .sort((a, b) => a - b);
  if (!desiredGroupNumbers.length) throw httpError(400, "Select at least one eligible destination schedule.");
  const eligibleGroupNumbers = new Set(
    eligible.eligibleGroups.map((group) => Number(group.groupNumber))
  );
  const invalidGroups = desiredGroupNumbers.filter((group) => !eligibleGroupNumbers.has(group));
  if (invalidGroups.length) {
    throw httpError(400, `These destination groups are not eligible for your schedule: ${invalidGroups.join(", ")}.`);
  }

  const currentScheduleSnapshot = await snapshotScheduleEntries(context.schedule);
  const desiredScheduleSnapshots = [];
  const selectedTemplateIds = [...new Set(selectedEligibleTemplates.map((group) => group.templateId))];
  const selectedTemplates = await StandardScheduleTemplate.find({
    _id: { $in: selectedTemplateIds },
    academicTerm: currentTerm._id,
    publicationStatus: "PUBLISHED",
  }).lean();
  for (const template of selectedTemplates) {
    const groupNumber = getTemplateLectureGroupNumber(template);
    if (groupNumber === null || !desiredGroupNumbers.includes(groupNumber)) continue;
    desiredScheduleSnapshots.push({
      groupNumber,
      template: template._id,
      compatibleTemplates: selectedEligibleTemplates.find((group) =>
        String(group.templateId) === String(template._id)
      )?.compatibleTemplateIds || [template._id],
      entries: await snapshotScheduleEntries({ entries: template.courses, groupMajor: template.major }),
      status: "OPEN",
    });
  }
  if (desiredGroupNumbers.some((group) =>
    !desiredScheduleSnapshots.some((snapshot) => snapshot.groupNumber === group)
  )) {
    throw httpError(409, "A selected destination schedule is no longer available. Reload the eligible groups.");
  }
  try {
    const request = await WholeScheduleSwapRequest.create({
      requester: student._id,
      academicTerm: currentTerm._id,
      currentTemplate: context.template._id,
      currentGroupNumber: context.groupNumber,
      desiredGroupNumbers,
      currentScheduleSnapshot,
      desiredScheduleSnapshots,
      status: "OPEN",
      submittedAt: new Date(),
    });

    // Requirement 117: Student receives notification when a group schedule swap request is opened.
    try {
      await notifyStudentOnOpenSwap({
        studentUserId: viewer.id,
        studentObjectId: student._id,
        requestId: request._id,
        groupNumber: request.currentGroupNumber,
        desiredGroups: request.desiredGroupNumbers,
        sourceOptionLabel: scheduleOptionLabel(currentScheduleSnapshot, context.groupNumber),
        desiredOptionLabels: desiredScheduleSnapshots.map((option) => scheduleOptionLabel(option.entries, option.groupNumber)),
      });
      const receiverIds = await getNormalStudentHolders(
        desiredScheduleSnapshots.flatMap((option) => option.compatibleTemplates),
        currentTerm._id,
        [student._id]
      );
      await Promise.all(receiverIds.map((studentObjectId) => notifyStudentOnSwapEvent({
        studentObjectId,
        requestId: request._id,
        type: "SWAP_REQUEST_RECEIVED",
        title: "New Schedule Swap Request",
        message: `A new whole-schedule swap request selected ${desiredScheduleSnapshots.map((option) => scheduleOptionLabel(option.entries, option.groupNumber)).join(" or ")} and is available to complete.`,
      })));
    } catch (notifErr) {
      console.error("Failed to notify student on open swap:", notifErr);
    }

    return {
      requestId: String(request._id),
      status: request.status,
      currentGroupNumber: request.currentGroupNumber,
      desiredGroupNumbers: request.desiredGroupNumbers,
      currentOptionLabel: scheduleOptionLabel(request.currentScheduleSnapshot, request.currentGroupNumber),
      desiredOptionLabels: request.desiredScheduleSnapshots.map((option) => scheduleOptionLabel(option.entries, option.groupNumber)),
      desiredTemplateIds: request.desiredScheduleSnapshots.map((snapshot) => String(snapshot.template)),
      submittedAt: request.submittedAt,
      academicTerm: { id: String(currentTerm._id), academicYear: currentTerm.academicYear, season: currentTerm.season },
    };
  } catch (error) {
    if (error?.code === 11000) throw httpError(409, "You already have an active whole-schedule swap request.");
    throw error;
  }
};

const completeSwapRequest = async (viewer, requestId) => {
  const student = await requireNormalStudent(viewer);
  const currentTerm = await getCurrentActiveAcademicTerm();
  if (!currentTerm) throw httpError(503, "No active academic term is currently set. Please contact administration.");
  if (new Date() <= new Date(currentTerm.wholeScheduleSwapDeadline)) {
    await syncSwapRequestDeadlineStatuses(currentTerm);
  }
  const session = await mongoose.startSession();
  let result;
  let deadlineFailure = null;
  let requesterStudentId = null;
  let nonWinningStudentIds = [];
  try {
    await session.withTransaction(async () => {
      const term = await getCurrentActiveAcademicTerm();
      if (!term) throw httpError(503, "No active academic term is currently set. Please contact administration.");
      const now = new Date();
      const request = await WholeScheduleSwapRequest.findById(requestId).session(session);
      if (!request) throw httpError(404, "Whole-schedule swap request not found.");
      requesterStudentId = request.requester;
      if (request.status !== "OPEN") throw httpError(409, `This swap request is ${request.status.toLowerCase()} and cannot be completed.`);
      if (now > new Date(term.wholeScheduleSwapDeadline)) {
        request.status = "EXPIRED";
        request.expiredAt = now;
        await request.save({ session });
        deadlineFailure = httpError(403, "The whole-schedule swap deadline has passed; the request has expired.");
        return;
      }
      if (String(request.academicTerm) !== String(term._id)) throw httpError(409, "This request does not belong to the active academic term.");
      if (String(request.requester) === String(student._id)) throw httpError(400, "You cannot complete your own swap request.");

      const completingStudent = await Student.findById(student._id).session(session);
      if (!completingStudent || completingStudent.studentType !== "NORMAL") throw httpError(403, "Only normal students can complete a swap request.");
      const requester = await Student.findById(request.requester).session(session);
      if (!requester || requester.studentType !== "NORMAL") throw httpError(409, "The requester is no longer eligible for a normal-student swap.");
      const requesterContext = await getProcessedStandardSwapContext(requester, term, session);
      const completingContext = await getProcessedStandardSwapContext(completingStudent, term, session);
      if (!requesterContext || !completingContext) throw httpError(409, "Both students must still have processed standard schedules in this term.");
      if (
        String(request.currentTemplate) !== String(requesterContext.template._id) ||
        Number(request.currentGroupNumber) !== requesterContext.groupNumber
      ) throw httpError(409, "The requester's current schedule changed after the request was submitted.");
      if (!scheduleEntriesMatchSnapshot(request.currentScheduleSnapshot, requesterContext.schedule.entries) ||
          request.currentScheduleSnapshot.some((entry) => entry.groupMajor && entry.groupMajor !== requesterContext.template.major)) {
        throw httpError(409, "The requester's course or component assignments changed after the request was submitted.");
      }
      if (!sameCourseCodeSet(requesterContext.courseCodes, completingContext.courseCodes)) {
        throw httpError(409, "The students' registered course-code sets no longer match exactly.");
      }
      const matchingDestinationOption = request.desiredScheduleSnapshots.find((option) => {
        const compatibleTemplates = option.compatibleTemplates?.length
          ? option.compatibleTemplates
          : [option.template];
        return compatibleTemplates.some((templateId) =>
          String(templateId) === String(completingContext.template._id)
        );
      });
      if (request.desiredScheduleSnapshots.length && !matchingDestinationOption) {
        throw httpError(403, "Your exact lecture, tutorial and lab schedule was not selected for this request.");
      }
      if (matchingDestinationOption && (matchingDestinationOption.status !== "OPEN" ||
          !scheduleEntriesMatchSnapshot(matchingDestinationOption.entries, completingContext.schedule.entries) ||
          matchingDestinationOption.entries.some((entry) => entry.groupMajor && entry.groupMajor !== completingContext.template.major))) {
        throw httpError(409, "The selected destination schedule changed. Submit a new swap request.");
      }
      if (!request.desiredScheduleSnapshots.length && !request.desiredGroupNumbers.includes(completingContext.groupNumber)) {
        throw httpError(403, "Your current group is not one of this requester's desired groups.");
      }
      const requesterSchedule = await Schedule.findById(requesterContext.schedule._id).session(session);
      const completingSchedule = await Schedule.findById(completingContext.schedule._id).session(session);
      const resultingScheduleSnapshot = await snapshotScheduleEntries(completingSchedule, session);
      const cloneEntry = (entry) => (typeof entry.toObject === "function" ? entry.toObject() : { ...entry });
      const requesterEntries = requesterSchedule.entries.map(cloneEntry);
      const completingEntries = completingSchedule.entries.map(cloneEntry);
      requesterSchedule.entries = completingEntries;
      requesterSchedule.standardScheduleTemplate = completingContext.template._id;
      requesterSchedule.registeredCreditHours = completingSchedule.registeredCreditHours;
      requesterSchedule.version = Number(requesterSchedule.version || 1) + 1;
      requesterSchedule.lastUpdatedBy = viewer.id;
      completingSchedule.entries = requesterEntries;
      completingSchedule.standardScheduleTemplate = requesterContext.template._id;
      completingSchedule.registeredCreditHours = requesterContext.schedule.registeredCreditHours;
      completingSchedule.version = Number(completingSchedule.version || 1) + 1;
      completingSchedule.lastUpdatedBy = viewer.id;
      await requesterSchedule.save({ session, validateBeforeSave: true });
      await completingSchedule.save({ session, validateBeforeSave: true });

      // The assigned schedule templates are the source of truth for a normal
      // student's group. Derive both profile values from the same contexts used
      // for the atomic schedule exchange instead of swapping possibly stale
      // Student.studyGroup strings.
      requester.studyGroup = String(completingContext.groupNumber);
      completingStudent.studyGroup = String(requesterContext.groupNumber);
      await requester.save({ session, validateBeforeSave: true });
      await completingStudent.save({ session, validateBeforeSave: true });

      // Backfill destination options for legacy open requests so they receive
      // the same exact-template outcome tracking as newly submitted requests.
      let destinationOptions = request.desiredScheduleSnapshots.map((option) => option.toObject());
      if (!destinationOptions.length) {
        const sourceCourseIds = [...new Set(request.currentScheduleSnapshot.map((entry) => String(entry.course)))].sort();
        const candidates = await StandardScheduleTemplate.find({
          academicTerm: term._id,
          major: requesterContext.template.major,
          semester: requesterContext.template.semester,
          publicationStatus: "PUBLISHED",
        }).session(session).lean();
        const matching = candidates.filter((template) => {
          const groupNumber = getTemplateLectureGroupNumber(template);
          const courseIds = [...new Set(template.courses.map((entry) => String(entry.course)))].sort();
          return request.desiredGroupNumbers.includes(groupNumber) &&
            courseIds.length === sourceCourseIds.length &&
            courseIds.every((courseId, index) => courseId === sourceCourseIds[index]);
        });
        destinationOptions = await Promise.all(matching.map(async (template) => ({
          groupNumber: getTemplateLectureGroupNumber(template),
          template: template._id,
          entries: await snapshotScheduleEntries({ entries: template.courses, groupMajor: template.major }, session),
          status: "OPEN",
        })));
      }

      const completed = await WholeScheduleSwapRequest.findOneAndUpdate(
        { _id: request._id, status: "OPEN" },
        {
          $set: {
            status: "COMPLETED",
            completedByStudent: student._id,
            completedAt: now,
            resultingGroupNumber: completingContext.groupNumber,
            resultingTemplate: completingContext.template._id,
            resultingScheduleSnapshot,
            desiredScheduleSnapshots: destinationOptions.map((option) => {
              // Multiple destination templates may share the same lecture group
              // while using different tutorial/lab groups. Resolve the exact
              // accepted template and withdraw every other option.
              const compatibleTemplates = option.compatibleTemplates?.length
                ? option.compatibleTemplates
                : [option.template];
              const selected = compatibleTemplates.some((templateId) =>
                String(templateId) === String(completingContext.template._id)
              );
              return {
                ...option,
                status: selected ? "COMPLETED" : "WITHDRAWN",
                resolutionNote: selected
                  ? "This schedule option was selected to complete the swap."
                  : "Withdrawn because another schedule in this request was selected.",
                resolvedAt: now,
              };
            }),
          },
        },
        { returnDocument: "after", runValidators: true, session }
      );
      if (!completed) throw httpError(409, "This request was completed or changed by another student.");

      nonWinningStudentIds = await getNormalStudentHolders(
        destinationOptions.flatMap((option) => option.compatibleTemplates?.length ? option.compatibleTemplates : [option.template]),
        term._id,
        [student._id, request.requester]
      );

      result = {
        requestId: String(completed._id),
        status: completed.status,
        yourPreviousGroupNumber: completingContext.groupNumber,
        yourNewGroupNumber: requesterContext.groupNumber,
        requesterNewGroupNumber: completingContext.groupNumber,
        yourPreviousOptionLabel: scheduleOptionLabel(completingEntries, completingContext.groupNumber),
        yourNewOptionLabel: scheduleOptionLabel(requesterEntries, requesterContext.groupNumber),
        requesterPreviousOptionLabel: scheduleOptionLabel(requesterEntries, requesterContext.groupNumber),
        requesterNewOptionLabel: scheduleOptionLabel(completingEntries, completingContext.groupNumber),
        completedAt: completed.completedAt,
      };
    });
  } finally {
    await session.endSession();
  }
  if (deadlineFailure) throw deadlineFailure;

  // Requirement 117: Student receives notification when a group schedule swap is completed
  if (result) {
    try {
      await notifyStudentOnCompletedSwap({
        studentUserId: viewer.id,
        oldGroupNumber: result.yourPreviousGroupNumber,
        newGroupNumber: result.yourNewGroupNumber,
        requestId: result.requestId,
        oldOptionLabel: result.yourPreviousOptionLabel,
        newOptionLabel: result.yourNewOptionLabel,
      });
      if (requesterStudentId) {
        await notifyStudentOnCompletedSwap({
          studentObjectId: requesterStudentId,
          oldGroupNumber: result.yourNewGroupNumber,
          newGroupNumber: result.requesterNewGroupNumber,
          requestId: result.requestId,
          oldOptionLabel: result.requesterPreviousOptionLabel,
          newOptionLabel: result.requesterNewOptionLabel,
        });
      }
      await Promise.all(nonWinningStudentIds.map((studentObjectId) => notifyStudentOnSwapEvent({
        studentObjectId,
        requestId: result.requestId,
        type: "SWAP_REQUEST_NO_LONGER_AVAILABLE",
        title: "Schedule Swap No Longer Available",
        message: `Another eligible student completed this swap first, so the selected ${result.requesterNewOptionLabel} option is no longer available.`,
      })));
    } catch (notifErr) {
      console.error("Failed to notify students on completed swap:", notifErr);
    }
  }

  return result;
};

const withdrawSwapRequest = async (viewer, requestId) => {
  const student = await requireNormalStudent(viewer);
  const term = await getCurrentActiveAcademicTerm();
  if (!term) throw httpError(503, "No active academic term is currently set. Please contact administration.");
  await syncSwapRequestDeadlineStatuses(term, student._id);
  const request = await WholeScheduleSwapRequest.findOne({
    _id: requestId, requester: student._id, academicTerm: term._id, status: "OPEN",
  });
  if (!request) throw httpError(404, "No open swap request belonging to you was found for the active term.");
  const now = new Date();
  request.status = "WITHDRAWN";
  request.withdrawnAt = now;
  request.desiredScheduleSnapshots.forEach((option) => {
    option.status = "WITHDRAWN";
    option.resolutionNote = "Withdrawn when the student withdrew the whole swap request.";
    option.resolvedAt = now;
  });
  await request.save({ runValidators: true });
  try {
    const receiverIds = await getNormalStudentHolders(
      request.desiredScheduleSnapshots.flatMap((option) => option.compatibleTemplates?.length ? option.compatibleTemplates : [option.template]),
      term._id,
      [student._id]
    );
    await Promise.all(receiverIds.map((studentObjectId) => notifyStudentOnSwapEvent({
      studentObjectId,
      requestId: request._id,
      type: "SWAP_REQUEST_WITHDRAWN",
      title: "Schedule Swap Request Withdrawn",
      message: `A whole-schedule swap request for ${request.desiredScheduleSnapshots.map((option) => scheduleOptionLabel(option.entries, option.groupNumber)).join(" or ")} was withdrawn by its requester.`,
    })));
  } catch (notifErr) {
    console.error("Failed to notify students about withdrawn swap:", notifErr);
  }
  return { requestId: String(request._id), status: request.status, withdrawnAt: request.withdrawnAt };
};

const getOpenEligibleSwapRequests = async (viewer) => {
  const viewerStudent = await requireNormalStudent(viewer);

  const currentTerm = await getCurrentActiveAcademicTerm();
  if (!currentTerm) throw httpError(503, "No active academic term is currently set. Please contact administration.");

  await syncSwapRequestDeadlineStatuses(currentTerm);
  const viewerContext = await getProcessedStandardSwapContext(viewerStudent, currentTerm);
  if (!viewerContext) return { requests: [], message: "Only processed standard schedules can complete swaps." };

  const requests = await WholeScheduleSwapRequest.find({
    academicTerm: currentTerm._id,
    status: "OPEN",
    requester: { $ne: viewerStudent._id },
    desiredGroupNumbers: viewerContext.groupNumber,
  }).lean();

  const visible = [];
  for (const request of requests) {
    if (request.desiredScheduleSnapshots?.length) {
      const exactOptionSelected = request.desiredScheduleSnapshots.some((option) => {
        const compatibleTemplates = option.compatibleTemplates?.length
          ? option.compatibleTemplates
          : [option.template];
        return compatibleTemplates.some((templateId) =>
          String(templateId) === String(viewerContext.template._id)
        );
      });
      if (!exactOptionSelected) continue;
    }
    const requester = await Student.findById(request.requester).lean();
    if (!requester || requester.studentType !== "NORMAL") continue;
    const requesterContext = await getProcessedStandardSwapContext(requester, currentTerm);
    if (
      !requesterContext ||
      !scheduleEntriesMatchSnapshot(request.currentScheduleSnapshot, requesterContext.schedule.entries) ||
      !sameCourseCodeSet(viewerContext.courseCodes, requesterContext.courseCodes)
    ) continue;

    visible.push({
      requestId: String(request._id),
      currentGroupNumber: requesterContext.groupNumber,
      desiredGroupNumbers: request.desiredGroupNumbers,
      currentOptionLabel: scheduleOptionLabel(request.currentScheduleSnapshot, request.currentGroupNumber),
      submittedAt: request.submittedAt,
      academicTerm: {
        id: String(currentTerm._id),
        academicYear: currentTerm.academicYear,
        season: currentTerm.season,
      },
      schedule: stripStudentIdentity(await buildSwapScheduleView(requesterContext)),
      desiredOptions: (request.desiredScheduleSnapshots || []).map((option) => ({
        groupNumber: option.groupNumber,
        selectedGroups: option.entries.map((entry) => ({
          courseCode: entry.courseCode,
          lectureGroupNumber: entry.lectureGroupNumber ?? null,
          tutorialGroupNumber: entry.tutorialGroupNumber ?? null,
          labGroupNumber: entry.labGroupNumber ?? null,
        })),
      })),
    });
  }

  return {
    currentGroupNumber: viewerContext.groupNumber,
    academicTerm: { id: String(currentTerm._id), academicYear: currentTerm.academicYear, season: currentTerm.season },
    requests: visible,
  };
};

const snapshotScheduleView = async ({ request, student, entries, groupNumber, template }) => {
  if (!entries?.length || !Number.isInteger(Number(groupNumber))) return null;
  const snapshotSchedule = {
    _id: request._id,
    student: student._id,
    academicTerm: request.academicTerm,
    scheduleType: "STANDARD",
    status: "PROCESSED",
    standardScheduleTemplate: template || undefined,
    registeredCreditHours: entries.reduce((total, entry) => total + Number(entry.creditHours || 0), 0),
    entries,
  };
  return {
    groupNumber: Number(groupNumber),
    templateId: template ? String(template) : null,
    optionLabel: scheduleOptionLabel(entries, Number(groupNumber)),
    schedule: stripStudentIdentity(await buildWeeklySchedule(snapshotSchedule)),
  };
};

const buildDesiredScheduleViews = async (request, student, term) => {
  if (request.desiredScheduleSnapshots?.length) {
    return Promise.all(request.desiredScheduleSnapshots.map(async (snapshot) => ({
      ...await snapshotScheduleView({
        request,
        student,
        entries: snapshot.entries,
        groupNumber: snapshot.groupNumber,
        template: snapshot.template,
      }),
      optionStatus: snapshot.status || (request.status === "OPEN" ? "OPEN" : request.status),
      resolutionNote: snapshot.resolutionNote || null,
      resolvedAt: snapshot.resolvedAt || null,
    })));
  }

  // Legacy requests created before destination snapshots were stored: derive
  // matching published templates without changing the historical request.
  const sourceTemplate = await StandardScheduleTemplate.findById(request.currentTemplate).lean();
  if (!sourceTemplate || !term) return [];
  const sourceCourseIds = [...new Set(request.currentScheduleSnapshot.map((entry) => String(entry.course)))].sort();
  const candidates = await StandardScheduleTemplate.find({
    academicTerm: term._id,
    major: sourceTemplate.major,
    semester: sourceTemplate.semester,
    publicationStatus: "PUBLISHED",
  }).lean();
  const matching = candidates.filter((template) => {
    const groupNumber = getTemplateLectureGroupNumber(template);
    const courseIds = [...new Set(template.courses.map((entry) => String(entry.course)))].sort();
    return request.desiredGroupNumbers.includes(groupNumber) &&
      courseIds.length === sourceCourseIds.length &&
      courseIds.every((courseId, index) => courseId === sourceCourseIds[index]);
  });
  return Promise.all(matching.map(async (template) => snapshotScheduleView({
    request,
    student,
    entries: await snapshotScheduleEntries({ entries: template.courses, groupMajor: template.major }),
    groupNumber: getTemplateLectureGroupNumber(template),
    template: template._id,
  })));
};

// Requirement 39: show only the signed-in student's own submitted requests.
const getMySwapRequests = async (viewer) => {
  const student = await requireNormalStudent(viewer);
  const currentTerm = await getCurrentActiveAcademicTerm();
  if (!currentTerm) throw httpError(503, "No active academic term is currently set. Please contact administration.");

  await syncSwapRequestDeadlineStatuses(currentTerm, student._id);

  const viewerContext = await getProcessedStandardSwapContext(student, currentTerm);
  const viewerTemplateId = viewerContext ? String(viewerContext.template._id) : null;
  const visibility = [{ requester: student._id }, { completedByStudent: student._id }];

  const requests = await WholeScheduleSwapRequest.find({
    $or: visibility,
  })
    .sort({ submittedAt: -1 })
    .lean();
  const requestedTerms = await AcademicTerm.find({ _id: { $in: requests.map((request) => request.academicTerm) } }).lean();
  const termMap = new Map(requestedTerms.map((term) => [String(term._id), term]));
  const termIdsToExpire = requestedTerms.filter((term) => new Date() > new Date(term.wholeScheduleSwapDeadline)).map((term) => term._id);
  if (termIdsToExpire.length) {
    const expiringRequests = requests.filter((request) => request.status === "OPEN" &&
      termIdsToExpire.some((id) => String(id) === String(request.academicTerm)));
    await WholeScheduleSwapRequest.updateMany(
      { requester: student._id, academicTerm: { $in: termIdsToExpire }, status: "OPEN" },
      { $set: { status: "EXPIRED", expiredAt: new Date() } },
      { runValidators: true }
    );
    const savedStates = await WholeScheduleSwapRequest.find({
      _id: { $in: expiringRequests.map((request) => request._id) },
    }).lean();
    const stateById = new Map(savedStates.map((request) => [String(request._id), request]));
    expiringRequests.forEach((request) => {
      const saved = stateById.get(String(request._id));
      if (saved) Object.assign(request, saved);
    });
  }

  return {
    academicTerm: { id: String(currentTerm._id), academicYear: currentTerm.academicYear, season: currentTerm.season },
    requests: await Promise.all(requests.map(async (request) => {
      const term = termMap.get(String(request.academicTerm));
      const submittedByMe = String(request.requester) === String(student._id);
      const completedByMe = String(request.completedByStudent || "") === String(student._id);
      const optionMatchesViewer = (option) => viewerTemplateId && [
        option.template,
        ...(option.compatibleTemplates || []),
      ].some((templateId) => String(templateId) === viewerTemplateId);
      const affectedOption = request.desiredScheduleSnapshots?.find(optionMatchesViewer) || null;
      const affectedByRequest = !submittedByMe && !completedByMe && Boolean(affectedOption);
      const noLongerAvailableForMe = affectedByRequest && request.status === "COMPLETED";
      const sourceSchedule = await snapshotScheduleView({
        request,
        student,
        entries: request.currentScheduleSnapshot,
        groupNumber: request.currentGroupNumber,
        template: request.currentTemplate,
      });
      const allDesiredSchedules = submittedByMe || affectedByRequest
        ? (await buildDesiredScheduleViews(request, student, term)).filter(Boolean)
        : [];
      const desiredSchedules = affectedByRequest
        ? allDesiredSchedules.filter((destination) =>
          String(destination.templateId) === String(affectedOption.template)
        )
        : allDesiredSchedules;
      const resultingSchedule = submittedByMe && request.status === "COMPLETED" &&
          request.resultingScheduleSnapshot?.length
        ? await snapshotScheduleView({
          request,
          student,
          entries: request.resultingScheduleSnapshot,
          groupNumber: request.resultingGroupNumber,
          template: request.resultingTemplate,
        })
        : null;
      const completedDestinationSchedules = resultingSchedule
        ? [{
          ...resultingSchedule,
          optionStatus: "COMPLETED",
          resolutionNote: "You selected this schedule, and the swap was completed with it.",
          description: `Schedule selected and received · ${resultingSchedule.optionLabel}`,
        }]
        : [];
      const displaySchedules = completedDestinationSchedules.length
        ? completedDestinationSchedules
        : completedByMe
          ? [{ ...sourceSchedule, description: "Schedule you received" }]
          : affectedByRequest
            ? desiredSchedules.map((destination) => ({
              ...destination,
              description: `Schedule option no longer available · Group ${destination.groupNumber}`,
              resolutionNote: noLongerAvailableForMe
                ? "Another selected schedule was accepted first, so this option can no longer be completed."
                : destination.resolutionNote,
            }))
          : desiredSchedules.map((destination) => ({
            ...destination,
            description: `Requested destination · ${destination.optionLabel}`,
          }));
      return {
        requestId: String(request._id),
        status: request.status,
        submittedByMe,
        completedByMe,
        affectedByRequest,
        withdrawnForMe: noLongerAvailableForMe,
        viewerOutcome: noLongerAvailableForMe
          ? "NO_LONGER_AVAILABLE"
          : null,
        currentGroupNumber: request.currentGroupNumber,
        desiredGroupNumbers: request.desiredGroupNumbers,
        currentOptionLabel: scheduleOptionLabel(request.currentScheduleSnapshot, request.currentGroupNumber),
        desiredOptionLabels: request.desiredScheduleSnapshots?.length
          ? request.desiredScheduleSnapshots.map((option) => scheduleOptionLabel(option.entries, option.groupNumber))
          : desiredSchedules.map((option) => option.optionLabel),
        completedOptionLabel: request.status === "COMPLETED" && request.resultingGroupNumber
          ? scheduleOptionLabel(request.resultingScheduleSnapshot, request.resultingGroupNumber)
          : null,
        resultingGroupNumber: request.resultingGroupNumber || null,
        myResultingGroupNumber: completedByMe
          ? request.currentGroupNumber
          : submittedByMe
            ? request.resultingGroupNumber || null
            : null,
        myResultingOptionLabel: completedByMe
          ? scheduleOptionLabel(request.currentScheduleSnapshot, request.currentGroupNumber)
          : submittedByMe && request.resultingGroupNumber
            ? scheduleOptionLabel(request.resultingScheduleSnapshot, request.resultingGroupNumber)
            : null,
        submittedAt: request.submittedAt,
        completedAt: request.completedAt || null,
        withdrawnAt: request.withdrawnAt || null,
        expiredAt: request.expiredAt || null,
        academicTerm: term ? { id: String(term._id), academicYear: term.academicYear, season: term.season } : null,
        displaySchedules,
        // Keep the first display schedule for older clients. Open requests
        // expose all choices; completed requests expose only the accepted one.
        schedule: displaySchedules[0]?.schedule || sourceSchedule?.schedule || null,
      };
    })),
  };
};

const sameCourseCodeSet = (left, right) =>
  left.length === right.length && left.every((code, index) => code === right[index]);

const stripStudentIdentity = (schedule) => {
  if (!schedule) return null;
  const { studentName, studentGucId, studentId, scheduleId, ...safeSchedule } = schedule;
  return safeSchedule;
};

module.exports = {
  getStudentSchedule,
  getStudentRegisteredCourses,
  getStudentCourseDetails,
  getEligibleSwapGroups,
  getOpenEligibleSwapRequests,
  getMySwapRequests,
  createSwapRequest,
  completeSwapRequest,
  withdrawSwapRequest,
  getProcessedScheduleForDownload,
};
