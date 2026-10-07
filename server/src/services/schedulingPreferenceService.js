const Student = require("../models/Student");
const SchedulingPreference = require("../models/SchedulingPreference");
const AcademicTerm = require("../models/AcademicTerm");
const { getCurrentActiveAcademicTerm } = require("./academicTermService");
const { getDeadlineStatus } = require("./deadlineService");

const httpError = (statusCode, message) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

// Requirement 57: Get scheduling preferences for an advising student
const getSchedulingPreferences = async (viewer, studentId) => {
  let student;

  if (viewer.role === "STUDENT") {
    // Students viewing their own preferences
    if (studentId) {
      throw httpError(400, "Students can only view their own scheduling preferences.");
    }
    student = await Student.findOne({ user: viewer.id }).populate("user", "fullName email");
    if (!student) throw httpError(404, "No student profile is linked to this account.");
  } else if (viewer.role === "ADVISOR" || viewer.role === "COORDINATOR") {
    // Advisors/Coordinators viewing assigned advising student's preferences
    if (!studentId) throw httpError(400, "Student ID is required.");
    const STUDENT_ID_PATTERN = /^\d{2}-\d{5}$/;
    if (!STUDENT_ID_PATTERN.test(studentId)) {
      throw httpError(400, "Student IDs use the XX-XXXXX format, for example 64-12345.");
    }
    student = await Student.findOne({ studentId }).populate("user", "fullName email");
    if (!student) throw httpError(404, `No student with ID ${studentId} was found.`);
    if (student.studentType !== "ADVISING") {
      throw httpError(403, "Only advising students have scheduling preferences.");
    }
  } else {
    throw httpError(403, "You do not have permission to view scheduling preferences.");
  }

  const currentTerm = await getCurrentActiveAcademicTerm();
  if (!currentTerm) {
    throw httpError(503, "No active academic term is currently set. Please contact administration.");
  }

  // Get advising deadline status
  const deadlineStatus = await getDeadlineStatus(currentTerm);

  const preferences = await SchedulingPreference.findOne({
    student: student._id,
    academicTerm: currentTerm._id,
  }).lean();

  return {
    studentId: String(student._id),
    studentGucId: student.studentId,
    studentName: student.user.fullName,
    academicTerm: {
      id: String(currentTerm._id),
      academicYear: currentTerm.academicYear,
      season: currentTerm.season,
    },
    advisingDeadline: deadlineStatus?.advising?.deadline || null,
    advisingDeadlineStatus: deadlineStatus?.advising?.state || "UNKNOWN",
    preferences: preferences?.preferences || [],
    note: preferences?.note || "",
    lastSubmittedAt: preferences?.lastSubmittedAt || null,
  };
};

// Requirement 57: Submit or update scheduling preferences for an advising student
const submitSchedulingPreferences = async (viewer, preferences, note, studentId) => {
  // Only students (viewing their own) or advisors/coordinators can submit
  let student;

  if (viewer.role === "STUDENT") {
    if (studentId) {
      throw httpError(400, "Students can only submit their own scheduling preferences.");
    }
    student = await Student.findOne({ user: viewer.id }).populate("user", "fullName email");
    if (!student) throw httpError(404, "No student profile is linked to this account.");
  } else if (viewer.role === "ADVISOR" || viewer.role === "COORDINATOR") {
    if (!studentId) throw httpError(400, "Student ID is required.");
    const STUDENT_ID_PATTERN = /^\d{2}-\d{5}$/;
    if (!STUDENT_ID_PATTERN.test(studentId)) {
      throw httpError(400, "Student IDs use the XX-XXXXX format, for example 64-12345.");
    }
    student = await Student.findOne({ studentId }).populate("user", "fullName email");
    if (!student) throw httpError(404, `No student with ID ${studentId} was found.`);
    if (student.studentType !== "ADVISING") {
      throw httpError(403, "Only advising students can have scheduling preferences.");
    }
  } else {
    throw httpError(403, "You do not have permission to submit scheduling preferences.");
  }

  const currentTerm = await getCurrentActiveAcademicTerm();
  if (!currentTerm) {
    throw httpError(503, "No active academic term is currently set. Please contact administration.");
  }

  // Check advising deadline
  const deadlineStatus = await getDeadlineStatus(currentTerm);
  if (!deadlineStatus?.advising?.isOpen) {
    throw httpError(400, "The advising deadline has passed. You cannot submit scheduling preferences now.");
  }

  // Validate preferences
  if (!Array.isArray(preferences)) {
    throw httpError(400, "Preferences must be an array.");
  }

  const validTypes = [
    "PREFERRED_DAY",
    "AVOIDED_DAY",
    "PREFERRED_TIME_RANGE",
    "AVOIDED_TIME_RANGE",
    "PREFERRED_GROUP",
    "DESIRED_DAY_OFF",
  ];

  for (const pref of preferences) {
    if (!pref.type || !validTypes.includes(pref.type)) {
      throw httpError(400, `Invalid preference type: ${pref.type}`);
    }
    if (!pref.value) {
      throw httpError(400, "Preference value is required.");
    }
    if (!pref.priority || pref.priority < 1) {
      throw httpError(400, "Preference priority must be a positive integer.");
    }
  }

  // Validate note
  if (note && typeof note !== "string") {
    throw httpError(400, "Note must be a string.");
  }

  // Sort preferences by priority
  const sortedPreferences = [...preferences].sort((a, b) => a.priority - b.priority);

  // Find or create preference record
  let prefRecord = await SchedulingPreference.findOne({
    student: student._id,
    academicTerm: currentTerm._id,
  });

  if (!prefRecord) {
    prefRecord = new SchedulingPreference({
      student: student._id,
      academicTerm: currentTerm._id,
      preferences: sortedPreferences,
      note: note || "",
      lastSubmittedAt: new Date(),
    });
  } else {
    prefRecord.preferences = sortedPreferences;
    prefRecord.note = note || "";
    prefRecord.lastSubmittedAt = new Date();
    prefRecord.lastUpdatedAt = new Date();
  }

  await prefRecord.save();

  return {
    studentId: String(student._id),
    studentGucId: student.studentId,
    studentName: student.user.fullName,
    academicTerm: {
      id: String(currentTerm._id),
      academicYear: currentTerm.academicYear,
      season: currentTerm.season,
    },
    preferences: prefRecord.preferences,
    note: prefRecord.note,
    lastSubmittedAt: prefRecord.lastSubmittedAt,
    message: "Scheduling preferences submitted successfully.",
  };
};

module.exports = {
  getSchedulingPreferences,
  submitSchedulingPreferences,
};
