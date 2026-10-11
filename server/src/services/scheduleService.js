const Student = require("../models/Student");
const Schedule = require("../models/Schedule");
const Course = require("../models/Course");
const CourseOffering = require("../models/CourseOffering");
const StandardScheduleTemplate = require("../models/StandardScheduleTemplate");
const Advisor = require("../models/Advisor");
const AdvisorAssignment = require("../models/AdvisorAssignment");
const AcademicTerm = require("../models/AcademicTerm");
const { getCurrentActiveAcademicTerm } = require("./academicTermService");

const STUDENT_ID_PATTERN = /^\d{2}-\d{5}$/;

const httpError = (statusCode, message) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const groupBelongsToMajor = (group, major) => !group.major || group.major === major;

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
const buildWeeklySchedule = async (schedule) => {
  if (!schedule.entries || schedule.entries.length === 0) {
    return {
      scheduleId: String(schedule._id),
      studentId: String(schedule.student),
      status: schedule.status,
      type: schedule.scheduleType,
      academicTermId: String(schedule.academicTerm),
      registeredCreditHours: schedule.registeredCreditHours,
      courses: [],
      weeklyActivities: [],
      daysOff: [...DAY_NAMES],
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
  const scheduleMajor = scheduleStudent?.major;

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
      code: course.code,
      name: course.name,
      creditHours: entry.creditHours,
      isMandatory: entry.isMandatory,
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
          groupBelongsToMajor(g, scheduleMajor) &&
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
        });
      });
    }

    // Tutorial
    if (entry.tutorialGroupNumber && groupsByType.TUTORIAL) {
      const tutorialGroups = groupsByType.TUTORIAL.filter(
        (g) =>
          groupBelongsToMajor(g, scheduleMajor) &&
          Number(g.groupNumber) === Number(entry.tutorialGroupNumber) &&
          (g.lectureGroupNumber === undefined ||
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
        });
      });
    }

    // Lab
    if (entry.labGroupNumber && groupsByType.LAB) {
      const labGroups = groupsByType.LAB.filter(
        (g) =>
          groupBelongsToMajor(g, scheduleMajor) &&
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
      isMandatory: Boolean(entry.isMandatory),
    });
  }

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

  // Build groups data based on assigned group numbers
  const groupsByType = {};
  courseOffering.groups.forEach((group) => {
    if (!groupsByType[group.type]) groupsByType[group.type] = [];
    groupsByType[group.type].push(group);
  });

  const courseDetails = {
    courseId: String(course._id),
    code: course.code,
    name: course.name,
    creditHours: scheduleEntry.creditHours || course.creditHours || 0,
    lectureHours: course.lectureHours || 0,
    tutorialHours: course.tutorialHours || 0,
    labHours: course.labHours || 0,
    isMandatory: Boolean(scheduleEntry.isMandatory),
    lectures: [],
    tutorials: [],
    labs: [],
  };

  // Add lecture details. Preserve every lecture row, including a reserved
  // biweekly lecture with the same group number.
  if (scheduleEntry.lectureGroupNumber && groupsByType.LECTURE) {
    const lectureGroups = groupsByType.LECTURE.filter(
      (g) =>
        groupBelongsToMajor(g, student.major) &&
        Number(g.groupNumber) === Number(scheduleEntry.lectureGroupNumber)
    );
    lectureGroups.forEach((lectureGroup) => {
      courseDetails.lectures.push({
        groupNumber: lectureGroup.groupNumber,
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

  // Add tutorial details
  if (scheduleEntry.tutorialGroupNumber && groupsByType.TUTORIAL) {
    const tutorialGroups = groupsByType.TUTORIAL.filter(
      (g) =>
        groupBelongsToMajor(g, student.major) &&
        Number(g.groupNumber) === Number(scheduleEntry.tutorialGroupNumber) &&
        (g.lectureGroupNumber === undefined ||
          Number(g.lectureGroupNumber) === Number(scheduleEntry.lectureGroupNumber))
    );
    tutorialGroups.forEach((tutorialGroup) => {
      courseDetails.tutorials.push({
        groupNumber: tutorialGroup.groupNumber,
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
        groupBelongsToMajor(g, student.major) &&
        Number(g.groupNumber) === Number(scheduleEntry.labGroupNumber)
    );
    labGroups.forEach((labGroup) => {
      courseDetails.labs.push({
        groupNumber: labGroup.groupNumber,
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
      currentGroupNumber = currentTemplate.groupNumber;
    }
  }

  if (currentSchedule.scheduleType !== "STANDARD" || !currentTemplate) {
    return {
      studentId: String(student._id),
      studentGucId: student.studentId,
      academicTerm: {
        id: String(currentTerm._id),
        academicYear: currentTerm.academicYear,
        season: currentTerm.season,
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
    major: student.major,
    semester: student.currentSemester,
    publicationStatus: "PUBLISHED",
  }).lean();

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
      groupNumber: template.groupNumber,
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

  return {
    studentId: String(student._id),
    studentGucId: student.studentId,
    studentName: student.user.fullName,
    academicTerm: {
      id: String(currentTerm._id),
      academicYear: currentTerm.academicYear,
      season: currentTerm.season,
    },
    currentScheduleType: currentSchedule.scheduleType,
    currentGroupNumber,
    studentCourseCodeSet: currentCourseCodes,
    eligibleGroups,
  };
};

module.exports = {
  getStudentSchedule,
  getStudentRegisteredCourses,
  getStudentCourseDetails,
  getEligibleSwapGroups,
  getProcessedScheduleForDownload,
};
