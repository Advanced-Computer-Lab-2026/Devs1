const Student = require("../models/Student");
const SchedulingPreference = require("../models/SchedulingPreference");
const AcademicTerm = require("../models/AcademicTerm");
const AdvisorAssignment = require("../models/AdvisorAssignment");
const Advisor = require("../models/Advisor");
const { notifyAffectedUsers } = require("./notificationService");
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
    if (student.studentType !== "ADVISING") {
      throw httpError(403, "Scheduling preferences are only available for advising students.");
    }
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

  const now = new Date();
  const deadline = currentTerm.advisingDeadline ? new Date(currentTerm.advisingDeadline) : null;
  const isDeadlinePassed = deadline ? now > deadline : false;
  const isDeadlineOpen = !isDeadlinePassed;

  const preferences = await SchedulingPreference.findOne({
    student: student._id,
    academicTerm: currentTerm._id,
  }).lean();

  const sortedPreferences = [...(preferences?.preferences || [])].sort(
    (a, b) => (Number(a.priority) || 1) - (Number(b.priority) || 1)
  );

  return {
    studentId: String(student._id),
    studentGucId: student.studentId,
    studentName: student.user?.fullName || "",
    academicTerm: {
      id: String(currentTerm._id),
      academicYear: currentTerm.academicYear,
      season: currentTerm.season,
    },
    advisingDeadline: currentTerm.advisingDeadline || null,
    advisingDeadlineStatus: isDeadlineOpen ? "OPEN" : "PASSED",
    isDeadlineOpen,
    isDeadlinePassed,
    preferences: sortedPreferences,
    note: preferences?.note || "",
    lastSubmittedAt: preferences?.lastSubmittedAt || null,
    lastUpdatedAt: preferences?.lastUpdatedAt || null,
  };
};

// Requirement 57: Submit or update scheduling preferences for an advising student
const submitSchedulingPreferences = async (viewer, preferences, note, studentId) => {
  let student;

  if (viewer.role === "STUDENT") {
    if (studentId) {
      throw httpError(400, "Students can only submit their own scheduling preferences.");
    }
    student = await Student.findOne({ user: viewer.id }).populate("user", "fullName email");
    if (!student) throw httpError(404, "No student profile is linked to this account.");
    if (student.studentType !== "ADVISING") {
      throw httpError(403, "Only advising students can submit scheduling preferences.");
    }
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

  // Requirement 57: Before the advising deadline
  const now = new Date();
  if (currentTerm.advisingDeadline && now > new Date(currentTerm.advisingDeadline)) {
    const formattedDeadline = new Date(currentTerm.advisingDeadline).toLocaleDateString();
    throw httpError(
      400,
      `The advising deadline (${formattedDeadline}) has passed. You cannot submit or update scheduling preferences now.`
    );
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
    if (pref.value === undefined || pref.value === null || pref.value === "") {
      throw httpError(400, "Preference value is required.");
    }
  }

  // Validate note
  if (note && typeof note !== "string") {
    throw httpError(400, "Note must be a string.");
  }

  // Sort and re-index preferences strictly by priority: 1, 2, 3...
  const sortedPreferences = [...preferences]
    .sort((a, b) => (Number(a.priority) || 1) - (Number(b.priority) || 1))
    .map((pref, idx) => ({
      type: pref.type,
      value: pref.value,
      priority: idx + 1,
    }));

  // Find or create preference record
  let prefRecord = await SchedulingPreference.findOne({
    student: student._id,
    academicTerm: currentTerm._id,
  });

  const nowTime = new Date();
  if (!prefRecord) {
    prefRecord = new SchedulingPreference({
      student: student._id,
      academicTerm: currentTerm._id,
      preferences: sortedPreferences,
      note: (note || "").trim(),
      lastSubmittedAt: nowTime,
      lastUpdatedAt: nowTime,
    });
  } else {
    prefRecord.preferences = sortedPreferences;
    prefRecord.note = (note || "").trim();
    if (!prefRecord.lastSubmittedAt) {
      prefRecord.lastSubmittedAt = nowTime;
    }
    prefRecord.lastUpdatedAt = nowTime;
  }

  await prefRecord.save();

  try {
    const assignment = await AdvisorAssignment.findOne({ student: student._id, status: "ACTIVE" }).select("advisor").lean();
    const advisor = assignment ? await Advisor.findById(assignment.advisor).select("user").lean() : null;
    await notifyAffectedUsers({ actorUserId: viewer.id,
      recipientUserIds: [student.user?._id || student.user, advisor?.user],
      type: "SCHEDULING_PREFERENCES_UPDATED", title: "Scheduling preferences updated",
      message: `Scheduling preferences for student ${student.studentId} were updated.`,
      relatedEntity: { entityType: "SchedulingPreference", entityId: prefRecord._id } });
  } catch (error) {
    console.error("Failed to announce scheduling preference change:", error);
  }

  return {
    studentId: String(student._id),
    studentGucId: student.studentId,
    studentName: student.user?.fullName || "",
    academicTerm: {
      id: String(currentTerm._id),
      academicYear: currentTerm.academicYear,
      season: currentTerm.season,
    },
    preferences: prefRecord.preferences,
    note: prefRecord.note,
    lastSubmittedAt: prefRecord.lastSubmittedAt,
    lastUpdatedAt: prefRecord.lastUpdatedAt,
    message: "Scheduling preferences submitted successfully.",
  };
};

module.exports = {
  getSchedulingPreferences,
  submitSchedulingPreferences,
};
