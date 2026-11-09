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
const {
  notifyStudentOnOpenSwap,
  notifyStudentOnCompletedSwap,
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
      // Requirement 40: a slot-change request identifies the assigned offering.
      courseOfferingId: String(entry.courseOffering),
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
          ...activityGroupNumbers(entry, lectureGroup, "LECTURE", offering.groups),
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
          ...activityGroupNumbers(entry, tutorialGroup, "TUTORIAL", offering.groups),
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
        groupBelongsToMajor(g, student.major) &&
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
    if (currentGroupNumber !== null && Number(template.groupNumber) === Number(currentGroupNumber)) {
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

const getProcessedStandardSwapContext = async (student, term, session) => {
  const schedule = await withSession(
    Schedule.findOne({ student: student._id, academicTerm: term._id }).lean(),
    session
  );
  if (
    !schedule || schedule.status !== "PROCESSED" || schedule.scheduleType !== "STANDARD" ||
    !schedule.standardScheduleTemplate || !schedule.entries?.length
  ) return null;

  const template = await withSession(
    StandardScheduleTemplate.findById(schedule.standardScheduleTemplate).lean(),
    session
  );
  if (
    !template || template.publicationStatus !== "PUBLISHED" ||
    String(template.academicTerm) !== String(term._id) ||
    template.major !== student.major || Number(template.semester) !== Number(student.currentSemester)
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
  return { student, schedule, template, groupNumber: Number(template.groupNumber), courseCodes };
};

const buildSwapScheduleView = async (context) => {
  if (!context) return null;
  return buildWeeklySchedule(context.schedule);
};

const snapshotScheduleEntries = async (schedule) => {
  const ids = [...new Set(schedule.entries.map((entry) => String(entry.course)))];
  const courses = await Course.find({ _id: { $in: ids } }).select("code name").lean();
  const courseMap = new Map(courses.map((course) => [String(course._id), course]));
  if (courses.length !== ids.length) throw httpError(409, "A scheduled course is no longer available.");
  return schedule.entries.map((entry) => {
    const course = courseMap.get(String(entry.course));
    return {
      course: entry.course,
      courseCode: course.code,
      courseName: course.name,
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

const createSwapRequest = async (viewer, data) => {
  const student = await requireNormalStudent(viewer);
  const currentTerm = await getCurrentActiveAcademicTerm();
  if (!currentTerm) throw httpError(503, "No active academic term is currently set. Please contact administration.");
  ensureSwapDeadlineOpen(currentTerm);

  const desiredGroupNumbers = [...new Set(data.desiredGroupNumbers.map(Number))].sort((a, b) => a - b);
  if (!desiredGroupNumbers.length) throw httpError(400, "Select at least one desired group.");

  const existingOpenRequest = await WholeScheduleSwapRequest.findOne({ requester: student._id, status: "OPEN" }).lean();
  if (existingOpenRequest) throw httpError(409, "You already have an active whole-schedule swap request.");

  const context = await getProcessedStandardSwapContext(student, currentTerm);
  if (!context) throw httpError(409, "A processed standard schedule is required to submit a swap request.");

  const eligible = await getEligibleSwapGroups(viewer);
  const eligibleGroupNumbers = new Set(
    eligible.eligibleGroups.map((group) => Number(group.groupNumber)).filter((group) => group !== context.groupNumber)
  );
  const invalidGroups = desiredGroupNumbers.filter((group) => !eligibleGroupNumbers.has(group));
  if (invalidGroups.length) {
    throw httpError(400, `These destination groups are not eligible for your schedule: ${invalidGroups.join(", ")}.`);
  }

  const currentScheduleSnapshot = await snapshotScheduleEntries(context.schedule);
  try {
    const request = await WholeScheduleSwapRequest.create({
      requester: student._id,
      academicTerm: currentTerm._id,
      currentTemplate: context.template._id,
      currentGroupNumber: context.groupNumber,
      desiredGroupNumbers,
      currentScheduleSnapshot,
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
      });
    } catch (notifErr) {
      console.error("Failed to notify student on open swap:", notifErr);
    }

    return {
      requestId: String(request._id),
      status: request.status,
      currentGroupNumber: request.currentGroupNumber,
      desiredGroupNumbers: request.desiredGroupNumbers,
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
  const session = await mongoose.startSession();
  let result;
  let deadlineFailure = null;
  let requesterStudentId = null;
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
      if (!scheduleEntriesMatchSnapshot(request.currentScheduleSnapshot, requesterContext.schedule.entries)) {
        throw httpError(409, "The requester's course or component assignments changed after the request was submitted.");
      }
      if (!request.desiredGroupNumbers.includes(completingContext.groupNumber)) {
        throw httpError(403, "Your current group is not one of this requester's desired groups.");
      }
      if (!sameCourseCodeSet(requesterContext.courseCodes, completingContext.courseCodes)) {
        throw httpError(409, "The students' registered course-code sets no longer match exactly.");
      }

      const requesterSchedule = await Schedule.findById(requesterContext.schedule._id).session(session);
      const completingSchedule = await Schedule.findById(completingContext.schedule._id).session(session);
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

      const requesterStudyGroup = requester.studyGroup;
      requester.studyGroup = completingStudent.studyGroup;
      completingStudent.studyGroup = requesterStudyGroup;
      await requester.save({ session, validateBeforeSave: true });
      await completingStudent.save({ session, validateBeforeSave: true });

      const completed = await WholeScheduleSwapRequest.findOneAndUpdate(
        { _id: request._id, status: "OPEN" },
        {
          $set: {
            status: "COMPLETED",
            completedByStudent: student._id,
            completedAt: now,
            resultingGroupNumber: completingContext.groupNumber,
          },
        },
        { returnDocument: "after", runValidators: true, session }
      );
      if (!completed) throw httpError(409, "This request was completed or changed by another student.");

      result = {
        requestId: String(completed._id),
        status: completed.status,
        yourPreviousGroupNumber: completingContext.groupNumber,
        yourNewGroupNumber: requesterContext.groupNumber,
        requesterNewGroupNumber: completingContext.groupNumber,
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
      });
      if (requesterStudentId) {
        await notifyStudentOnCompletedSwap({
          studentObjectId: requesterStudentId,
          oldGroupNumber: result.yourNewGroupNumber,
          newGroupNumber: result.requesterNewGroupNumber,
          requestId: result.requestId,
        });
      }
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
  await expireOpenSwapRequests(term);
  const request = await WholeScheduleSwapRequest.findOneAndUpdate(
    { _id: requestId, requester: student._id, academicTerm: term._id, status: "OPEN" },
    { $set: { status: "WITHDRAWN", withdrawnAt: new Date() } },
    { returnDocument: "after", runValidators: true }
  );
  if (!request) throw httpError(404, "No open swap request belonging to you was found for the active term.");
  return { requestId: String(request._id), status: request.status, withdrawnAt: request.withdrawnAt };
};

const getOpenEligibleSwapRequests = async (viewer) => {
  const viewerStudent = await requireNormalStudent(viewer);

  const currentTerm = await getCurrentActiveAcademicTerm();
  if (!currentTerm) throw httpError(503, "No active academic term is currently set. Please contact administration.");

  await expireOpenSwapRequests(currentTerm);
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
      submittedAt: request.submittedAt,
      academicTerm: {
        id: String(currentTerm._id),
        academicYear: currentTerm.academicYear,
        season: currentTerm.season,
      },
      schedule: stripStudentIdentity(await buildSwapScheduleView(requesterContext)),
    });
  }

  return {
    currentGroupNumber: viewerContext.groupNumber,
    academicTerm: { id: String(currentTerm._id), academicYear: currentTerm.academicYear, season: currentTerm.season },
    requests: visible,
  };
};

// Requirement 39: show only the signed-in student's own submitted requests.
const getMySwapRequests = async (viewer) => {
  const student = await requireNormalStudent(viewer);
  const currentTerm = await getCurrentActiveAcademicTerm();
  if (!currentTerm) throw httpError(503, "No active academic term is currently set. Please contact administration.");

  const requests = await WholeScheduleSwapRequest.find({
    $or: [{ requester: student._id }, { completedByStudent: student._id }],
  })
    .sort({ submittedAt: -1 })
    .lean();
  const requestedTerms = await AcademicTerm.find({ _id: { $in: requests.map((request) => request.academicTerm) } }).lean();
  const termMap = new Map(requestedTerms.map((term) => [String(term._id), term]));
  const termIdsToExpire = requestedTerms.filter((term) => new Date() > new Date(term.wholeScheduleSwapDeadline)).map((term) => term._id);
  if (termIdsToExpire.length) {
    await WholeScheduleSwapRequest.updateMany(
      { requester: student._id, academicTerm: { $in: termIdsToExpire }, status: "OPEN" },
      { $set: { status: "EXPIRED", expiredAt: new Date() } }
    );
    requests.forEach((request) => {
      if (request.status === "OPEN" && termIdsToExpire.some((id) => String(id) === String(request.academicTerm))) request.status = "EXPIRED";
    });
  }

  return {
    academicTerm: { id: String(currentTerm._id), academicYear: currentTerm.academicYear, season: currentTerm.season },
    requests: await Promise.all(requests.map(async (request) => {
      const term = termMap.get(String(request.academicTerm));
      const snapshotSchedule = {
        _id: request._id,
        student: student._id,
        academicTerm: request.academicTerm,
        scheduleType: "STANDARD",
        status: "PROCESSED",
        registeredCreditHours: request.currentScheduleSnapshot.reduce((total, entry) => total + Number(entry.creditHours || 0), 0),
        entries: request.currentScheduleSnapshot,
      };
      return {
        requestId: String(request._id),
        status: request.status,
        submittedByMe: String(request.requester) === String(student._id),
        completedByMe: String(request.completedByStudent || "") === String(student._id),
        currentGroupNumber: request.currentGroupNumber,
        desiredGroupNumbers: request.desiredGroupNumbers,
        resultingGroupNumber: request.resultingGroupNumber || null,
        myResultingGroupNumber:
          String(request.completedByStudent || "") === String(student._id)
            ? request.currentGroupNumber
            : request.resultingGroupNumber || null,
        submittedAt: request.submittedAt,
        completedAt: request.completedAt || null,
        withdrawnAt: request.withdrawnAt || null,
        expiredAt: request.expiredAt || null,
        academicTerm: term ? { id: String(term._id), academicYear: term.academicYear, season: term.season } : null,
        schedule: stripStudentIdentity(await buildWeeklySchedule(snapshotSchedule)),
      };
    })),
  };
};

const expireOpenSwapRequests = async (term) => {
  if (new Date() <= new Date(term.wholeScheduleSwapDeadline)) return;
  await WholeScheduleSwapRequest.updateMany(
    { academicTerm: term._id, status: "OPEN" },
    { $set: { status: "EXPIRED", expiredAt: new Date() } }
  );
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
