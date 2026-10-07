const Student = require("../models/Student");
const Schedule = require("../models/Schedule");
const Course = require("../models/Course");
const CourseOffering = require("../models/CourseOffering");
const AdvisorAssignment = require("../models/AdvisorAssignment");
const AcademicTerm = require("../models/AcademicTerm");
const { getCurrentActiveAcademicTerm } = require("./academicTermService");

const STUDENT_ID_PATTERN = /^\d{2}-\d{5}$/;

const httpError = (statusCode, message) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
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

  // ADVISOR or COORDINATOR viewing an advising student
  if (!STUDENT_ID_PATTERN.test(studentId || "")) {
    throw httpError(400, "Student IDs use the XX-XXXXX format, for example 64-12345.");
  }

  student = await Student.findOne({ studentId }).populate("user", "fullName email");
  if (!student) throw httpError(404, `No student with ID ${studentId} was found.`);

  if (student.studentType !== "ADVISING") {
    throw httpError(403, "Only advising students' schedules can be viewed.");
  }

  // Verify the advisor is assigned to this student
  if (viewer.role === "ADVISOR") {
    const assignment = await AdvisorAssignment.findOne({
      advisor: viewer.id,
      student: student._id,
      status: "ACTIVE",
    });
    if (!assignment) {
      throw httpError(403, "You are not assigned to this student.");
    }
  }

  return { student, canViewAllStatuses: true };
};

// Requirement 31: Determines which schedules the viewer can access based on their role
const canViewSchedule = (viewer, student, schedule) => {
  // ADMINISTRATOR can view any schedule (read-only)
  if (viewer.role === "ADMINISTRATOR") return true;

  // For NORMAL STUDENT: can only view their own PROCESSED schedule
  if (viewer.role === "STUDENT" && student.studentType === "NORMAL") {
    return schedule.status === "PROCESSED";
  }

  // For ADVISING STUDENT: can only view their own READY_FOR_STUDENT_REVIEW or PROCESSED schedules
  if (viewer.role === "STUDENT" && student.studentType === "ADVISING") {
    return ["READY_FOR_STUDENT_REVIEW", "PROCESSED"].includes(schedule.status);
  }

  // ADVISOR and COORDINATOR can view any status of assigned advising students
  if (["ADVISOR", "COORDINATOR"].includes(viewer.role)) {
    return true;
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
      daysOff: [],
    };
  }

  // Fetch all courses and course offerings referenced in this schedule
  const courseIds = [...new Set(schedule.entries.map((e) => String(e.course)))];
  const courses = await Course.find({ _id: { $in: courseIds } }).lean();
  const courseMap = new Map(courses.map((c) => [String(c._id), c]));

  // Fetch all course offerings for these courses in this term
  const courseOfferings = await CourseOffering.find({
    course: { $in: courseIds },
    academicTerm: schedule.academicTerm,
  }).lean();

  // Index offerings by course for quick lookup
  const offeringsByCourseCached = new Map();
  courseOfferings.forEach((offering) => {
    const courseId = String(offering.course);
    if (!offeringsByCourseCached.has(courseId)) {
      offeringsByCourseCached.set(courseId, offering);
    }
  });

  const dayOrder = { SUNDAY: 0, MONDAY: 1, TUESDAY: 2, WEDNESDAY: 3, THURSDAY: 4, FRIDAY: 5, SATURDAY: 6 };
  const dayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

  // Build courses summary and activities
  const coursesData = [];
  const activities = [];

  for (const entry of schedule.entries) {
    const course = courseMap.get(String(entry.course));
    const offering = offeringsByCourseCached.get(String(entry.course));

    if (!course || !offering) continue;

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

    // Lecture
    if (entry.lectureGroupNumber && groupsByType.LECTURE) {
      const lectureGroup = groupsByType.LECTURE.find((g) => g.groupNumber === entry.lectureGroupNumber);
      if (lectureGroup) {
        activities.push({
          courseCode: course.code,
          courseName: course.name,
          type: "LECTURE",
          day: lectureGroup.day,
          dayIndex: dayOrder[lectureGroup.day] || 0,
          dayName: dayNames[dayOrder[lectureGroup.day] || 0],
          startTime: lectureGroup.startTime,
          endTime: lectureGroup.endTime,
          room: lectureGroup.room,
          groupNumber: lectureGroup.groupNumber,
        });
      }
    }

    // Tutorial
    if (entry.tutorialGroupNumber && groupsByType.TUTORIAL) {
      const tutorialGroup = groupsByType.TUTORIAL.find((g) => g.groupNumber === entry.tutorialGroupNumber);
      if (tutorialGroup) {
        activities.push({
          courseCode: course.code,
          courseName: course.name,
          type: "TUTORIAL",
          day: tutorialGroup.day,
          dayIndex: dayOrder[tutorialGroup.day] || 0,
          dayName: dayNames[dayOrder[tutorialGroup.day] || 0],
          startTime: tutorialGroup.startTime,
          endTime: tutorialGroup.endTime,
          room: tutorialGroup.room,
          groupNumber: tutorialGroup.groupNumber,
        });
      }
    }

    // Lab
    if (entry.labGroupNumber && groupsByType.LAB) {
      const labGroup = groupsByType.LAB.find((g) => g.groupNumber === entry.labGroupNumber);
      if (labGroup) {
        activities.push({
          courseCode: course.code,
          courseName: course.name,
          type: "LAB",
          day: labGroup.day,
          dayIndex: dayOrder[labGroup.day] || 0,
          dayName: dayNames[dayOrder[labGroup.day] || 0],
          startTime: labGroup.startTime,
          endTime: labGroup.endTime,
          room: labGroup.room,
          groupNumber: labGroup.groupNumber,
        });
      }
    }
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
      daysOff: [],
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

module.exports = {
  getStudentSchedule,
  getStudentRegisteredCourses,
  getProcessedScheduleForDownload,
};
