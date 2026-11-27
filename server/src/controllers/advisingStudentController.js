const Advisor = require("../models/Advisor");
const {
  listAdvisingStudents,
  getAdvisingStudentDetails,
  getAdvisingStudentSummary,
  createAdvisingDraft,
  getEligibleAdvisingCourses,
  getAdvisingCourseSlots,
  assignAdvisingCourseSlots,
  removeAdvisingCourseSlot,
  addEligibleAdvisingCourse,
  addMandatoryAdvisingCourse,
  removeAdvisingDraftCourse,
  submitExtraHoursRequest,
  addBachelorProject,
  removeBachelorProject,
  addBachelorOfferingToDraft,
  removeBachelorOfferingFromDraft,
  clearAdvisingDraft,
} = require("../services/advisingStudentService");
const { getAcademicHistory, getTranscriptForYear } = require("../services/academicHistoryService");
const { renderTranscriptPdf } = require("../services/transcriptPdfService");
const { getStudentWallet } = require("../services/walletService");
const {
  getSchedulingPreferences,
  submitSchedulingPreferences,
} = require("../services/schedulingPreferenceService");

  

  
const LIST_FILTERS = ["search", "advisor", "major", "advisingReason", "scheduleStatus", "pendingRequestType"];

// Requirements 50-52: the list, narrowed by the optional search and filters.
const getAdvisingStudents = async (req, res) => {
  try {
    const filters = Object.fromEntries(
      LIST_FILTERS.filter((key) => typeof req.query[key] === "string" && req.query[key].trim())
        .map((key) => [key, req.query[key].trim()])
    );
    const result = await listAdvisingStudents({ currentAdvisorId: req.advisor?._id, filters });
    res.status(200).json({ count: result.students.length, ...result });
  } catch (error) {
    console.error("Failed to list advising students:", error);
    res.status(500).json({ message: "Unable to load advising students." });
  }
};

// Requirement 53.
const getAdvisingStudent = async (req, res) => {
  try {
    const details = await getAdvisingStudentDetails(req.params.studentId, {
      currentAdvisorId: req.advisor?._id,
    });
    res.status(200).json(details);
  } catch (error) {
    if (!error.statusCode) console.error("Failed to load advising student:", error);
    res.status(error.statusCode || 500).json({
      message: error.statusCode ? error.message : "Unable to load the student's advising details.",
    });
  }
};

// Requirement 59: read-only advising summary for Advisors, Coordinators and
// Administrators.
const getAdvisingSummary = async (req, res) => {
  try {
    res.status(200).json(await getAdvisingStudentSummary(req.params.studentId, {
      currentAdvisorId: req.advisor?._id,
    }));
  } catch (error) {
    if (!error.statusCode) console.error("Failed to load advising summary:", error);
    res.status(error.statusCode || 500).json({
      message: error.statusCode ? error.message : "Unable to load the student's advising summary.",
    });
  }
};

// Requirement 62: return details only when they still describe the saved draft.
// A refresh failure or term change must still acknowledge successful creation.
const createStudentDraft = async (req, res) => {
  try {
    const draft = await createAdvisingDraft(req.user, req.params.studentId, req.body.academicTerm);
    let details;
    try {
      details = await getAdvisingStudentDetails(req.params.studentId, {
        currentAdvisorId: req.advisor?._id,
      });
    } catch (error) {
      console.error("Failed to refresh advising details after draft creation:", error);
    }
    const sameId = (left, right) => String(left).toLowerCase() === String(right).toLowerCase();
    if (
      !sameId(details?.academicTerm?.id, draft.academicTerm) ||
      !sameId(details?.student?.id, draft.student) ||
      details?.student?.studentId !== req.params.studentId ||
      !sameId(details?.student?.schedule?.scheduleId, draft._id)
    ) {
      return res.status(201).json({
        message: "Draft schedule created successfully. Reload the student's details to see the latest state.",
        schedule: {
          scheduleId: String(draft._id),
          scheduleType: draft.scheduleType,
          status: draft.status,
          registeredCreditHours: draft.registeredCreditHours,
        },
      });
    }
    res.status(201).json({ message: "Draft schedule created successfully.", ...details });
  } catch (error) {
    if (!error.statusCode) console.error("Failed to create advising draft:", error);
    res.status(error.statusCode || 500).json({
      message: error.statusCode ? error.message : "Unable to create the student's draft schedule.",
    });
  }
};

// Requirement 70: a separate read keeps eligible-course errors independent of
// the existing student details, preferences and draft-creation response.
const getStudentEligibleCourses = async (req, res) => {
  try {
    const result = await getEligibleAdvisingCourses(req.user, req.params.studentId, req.query.academicTerm);
    res.status(200).json(result);
  } catch (error) {
    if (!error.statusCode) console.error("Failed to load eligible advising courses:", error);
    res.status(error.statusCode || 500).json({
      message: error.statusCode ? error.message : "Unable to load the student's eligible courses.",
    });
  }
};

// Requirement 75: return only the selected student's published course slots.
const getStudentAdvisingCourseSlots = async (req, res) => {
  try {
    const result = await getAdvisingCourseSlots(
      req.user,
      req.params.studentId,
      req.query.academicTerm,
      req.params.courseOfferingId
    );
    res.status(200).json(result);
  } catch (error) {
    if (!error.statusCode) console.error("Failed to load advising course slots:", error);
    res.status(error.statusCode || 500).json({
      message: error.statusCode ? error.message : "Unable to load available course slots.",
    });
  }
};

// Requirements 76 and 77: return the committed slot selection and updated draft version.
const saveStudentDraftCourseSlots = async (req, res) => {
  try {
    const result = await assignAdvisingCourseSlots(
      req.user,
      req.params.studentId,
      req.params.courseId,
      req.body
    );
    res.status(200).json(result);
  } catch (error) {
    if (!error.statusCode) console.error("Failed to assign advising course slots:", error);
    res.status(error.statusCode || 500).json({
      message: error.statusCode ? error.message : "Unable to assign course slots.",
    });
  }
};

// Requirement 78: acknowledge removal after the draft and capacity update commit.
const removeStudentDraftCourseSlot = async (req, res) => {
  try {
    const result = await removeAdvisingCourseSlot(
      req.user,
      req.params.studentId,
      req.params.courseId,
      req.params.componentType,
      req.body
    );
    res.status(200).json(result);
  } catch (error) {
    if (!error.statusCode) console.error("Failed to remove an advising course slot:", error);
    res.status(error.statusCode || 500).json({
      message: error.statusCode ? error.message : "Unable to remove the assigned course slot.",
    });
  }
};

// Requirement 71: acknowledge the saved course directly. A later details
// refresh is independent and cannot turn a committed addition into a failure.
const addStudentDraftCourse = async (req, res) => {
  try {
    const result = await addEligibleAdvisingCourse(req.user, req.params.studentId, req.body);
    res.status(201).json({ message: "Course added to the draft schedule.", ...result });
  } catch (error) {
    if (!error.statusCode) console.error("Failed to add advising draft course:", error);
    res.status(error.statusCode || 500).json({
      message: error.statusCode ? error.message : "Unable to add the course to the draft schedule.",
    });
  }
};

// Requirement 63: acknowledge the saved mandatory course like requirement 71.
const addStudentDraftMandatoryCourse = async (req, res) => {
  try {
    const result = await addMandatoryAdvisingCourse(req.user, req.params.studentId, req.body);
    res.status(201).json({ message: "Mandatory course added to the draft schedule.", ...result });
  } catch (error) {
    if (!error.statusCode) console.error("Failed to add mandatory advising draft course:", error);
    res.status(error.statusCode || 500).json({
      message: error.statusCode ? error.message : "Unable to add the mandatory course to the draft schedule.",
    });
  }
};

// Requirement 72: acknowledge a committed removal independently of refreshes.
const removeStudentDraftCourse = async (req, res) => {
  try {
    const result = await removeAdvisingDraftCourse(req.user, req.params.studentId, {
      ...req.body,
      courseId: req.params.courseId,
    });
    res.status(200).json({ message: "Course removed from the draft schedule.", ...result });
  } catch (error) {
    if (!error.statusCode) console.error("Failed to remove course from advising draft:", error);
    res.status(error.statusCode || 500).json({
      message: error.statusCode ? error.message : "Unable to remove the course from the draft schedule.",
    });
  }
};

// Requirement 83.
const createExtraHoursRequest = async (req, res) => {
  try {
    const result = await submitExtraHoursRequest(req.user, req.params.studentId, req.body);
    res.status(201).json({ message: "Extra-hours request submitted for Coordinator review.", ...result });
  } catch (error) {
    if (!error.statusCode) console.error("Failed to submit extra-hours request:", error);
    res.status(error.statusCode || 500).json({
      message: error.statusCode ? error.message : "Unable to submit the extra-hours request.",
    });
  }
};

const seasonName = (season) => season.charAt(0) + season.slice(1).toLowerCase();

// Requirement 60: acknowledge a committed bachelor-project change directly.
const addStudentBachelorProject = async (req, res) => {
  try {
    const result = await addBachelorProject(req.user, req.params.studentId, req.body);
    const message = result.changedThisTerm
      ? "Bachelor project added to the draft schedule."
      : `Bachelor project planned for the next ${seasonName(result.season)} term.`;
    res.status(201).json({ message, ...result });
  } catch (error) {
    if (!error.statusCode) console.error("Failed to add the bachelor project:", error);
    res.status(error.statusCode || 500).json({
      message: error.statusCode ? error.message : "Unable to add the bachelor project to the draft schedule.",
    });
  }
};

const removeStudentBachelorProject = async (req, res) => {
  try {
    const result = await removeBachelorProject(req.user, req.params.studentId, req.body);
    const message = result.changedThisTerm
      ? "Bachelor project removed from the draft schedule."
      : `Bachelor project unplanned for the next ${seasonName(result.season)} term.`;
    res.status(200).json({ message, ...result });
  } catch (error) {
    if (!error.statusCode) console.error("Failed to remove the bachelor project:", error);
    res.status(error.statusCode || 500).json({
      message: error.statusCode ? error.message : "Unable to remove the bachelor project from the draft schedule.",
    });
  }
};

// Requirement 60: add or remove the bachelor offering like a course.
const addStudentBachelorOffering = async (req, res) => {
  try {
    const result = await addBachelorOfferingToDraft(req.user, req.params.studentId, req.body);
    res.status(201).json({ message: `Bachelor project ${result.offering.code} added to the draft schedule.`, ...result });
  } catch (error) {
    if (!error.statusCode) console.error("Failed to add the bachelor offering:", error);
    res.status(error.statusCode || 500).json({
      message: error.statusCode ? error.message : "Unable to add the bachelor project to the draft schedule.",
    });
  }
};

const removeStudentBachelorOffering = async (req, res) => {
  try {
    const result = await removeBachelorOfferingFromDraft(req.user, req.params.studentId, req.body);
    res.status(200).json({ message: "Bachelor project offering removed from the draft schedule.", ...result });
  } catch (error) {
    if (!error.statusCode) console.error("Failed to remove the bachelor offering:", error);
    res.status(error.statusCode || 500).json({
      message: error.statusCode ? error.message : "Unable to remove the bachelor project from the draft schedule.",
    });
  }
};

// Clear every course, assigned group and this term's bachelor project from an open draft.
const clearStudentDraft = async (req, res) => {
  try {
    const result = await clearAdvisingDraft(req.user, req.params.studentId, req.body);
    res.status(200).json({ message: "The draft schedule has been cleared.", ...result });
  } catch (error) {
    if (!error.statusCode) console.error("Failed to clear the advising draft:", error);
    res.status(error.statusCode || 500).json({
      message: error.statusCode ? error.message : "Unable to clear the draft schedule.",
    });
  }
};

// Requirement 54. Students reach this through /me; the ID in the path is only
// honoured for Advisors and Coordinators.
const getStudentAcademicHistory = async (req, res) => {
  try {
    const history = await getAcademicHistory(req.user, req.params.studentId);
    res.status(200).json(history);
  } catch (error) {
    if (!error.statusCode) console.error("Failed to load academic history:", error);
    res.status(error.statusCode || 500).json({
      message: error.statusCode ? error.message : "Unable to load the academic history.",
    });
  }
};

// Requirement 55. Same access rules as requirement 54: a student reaching this
// through /me always gets their own transcript.
const getStudentTranscript = async (req, res) => {
  try {
    const academicYear = typeof req.query.academicYear === "string" ? req.query.academicYear.trim() : "";
    const transcript = await getTranscriptForYear(req.user, req.params.studentId, academicYear);
    res.status(200).json(transcript);
  } catch (error) {
    if (!error.statusCode) console.error("Failed to load transcript:", error);
    res.status(error.statusCode || 500).json({
      message: error.statusCode ? error.message : "Unable to load the transcript.",
    });
  }
};

// Requirement 56. Uses the same access rules as requirement 54, so a student can
// only ever download their own transcript.
const downloadTranscriptPdf = async (req, res) => {
  try {
    const history = await getAcademicHistory(req.user, req.params.studentId);
    const pdf = await renderTranscriptPdf(history);

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="transcript-${history.student.studentId}.pdf"`
    );
    res.setHeader("Content-Length", pdf.length);
    res.status(200).send(pdf);
  } catch (error) {
    if (!error.statusCode) console.error("Failed to generate transcript PDF:", error);
    res.status(error.statusCode || 500).json({
      message: error.statusCode ? error.message : "Unable to generate the transcript PDF.",
    });
  }
};

// Requirement 89.
const getMyWallet = async (req, res) => {
  try {
    const wallet = await getStudentWallet(req.user);
    res.status(200).json(wallet);
  } catch (error) {
    if (!error.statusCode) console.error("Failed to load student wallet:", error);
    res.status(error.statusCode || 500).json({
      message: error.statusCode ? error.message : "Unable to load wallet information.",
    });
  }
};

// Requirement 57. Students reach this through /me; the ID in the path is only
// honoured for Advisors and Coordinators.
const getStudentSchedulingPreferences = async (req, res) => {
  try {
    const preferences = await getSchedulingPreferences(req.user, req.params.studentId);
    res.status(200).json(preferences);
  } catch (error) {
    if (!error.statusCode) console.error("Failed to load scheduling preferences:", error);
    res.status(error.statusCode || 500).json({
      message: error.statusCode ? error.message : "Unable to load scheduling preferences.",
    });
  }
};

// Requirement 57.
const updateStudentSchedulingPreferences = async (req, res) => {
  try {
    const { preferences, note } = req.body;
    const result = await submitSchedulingPreferences(
      req.user,
      preferences,
      note,
      req.params.studentId
    );
    res.status(200).json(result);
  } catch (error) {
    if (!error.statusCode) console.error("Failed to update scheduling preferences:", error);
    res.status(error.statusCode || 500).json({
      message: error.statusCode ? error.message : "Unable to update scheduling preferences.",
    });
  }
};

// An Advisor removed from the advising system (requirement 12) keeps their login
// but loses access to advising data.
const requireActiveAdvisor = async (req, res, next) => {
  if (req.user.role !== "ADVISOR") return next();

  try {
    const advisor = await Advisor.findOne({ user: req.user.id });
    if (!advisor || advisor.advisingSystemStatus !== "ACTIVE") {
      return res.status(403).json({
        message: "You are not currently part of the advising system.",
      });
    }
    req.advisor = advisor;
    next();
  } catch (error) {
    console.error("Failed to verify advisor:", error);
    res.status(500).json({ message: "Unable to verify advisor access." });
  }
};

module.exports = {
  getAdvisingStudents,
  getAdvisingStudent,
  getAdvisingSummary,
  createStudentDraft,
  getStudentAdvisingCourseSlots,
  saveStudentDraftCourseSlots,
  removeStudentDraftCourseSlot,
  getStudentEligibleCourses,
  addStudentDraftCourse,
  addStudentDraftMandatoryCourse,
  removeStudentDraftCourse,
  createExtraHoursRequest,
  addStudentBachelorProject,
  removeStudentBachelorProject,
  addStudentBachelorOffering,
  removeStudentBachelorOffering,
  clearStudentDraft,
  getStudentAcademicHistory,
  getStudentTranscript,
  downloadTranscriptPdf,
  getMyWallet,
  getStudentSchedulingPreferences,
  updateStudentSchedulingPreferences,
  requireActiveAdvisor,
};
