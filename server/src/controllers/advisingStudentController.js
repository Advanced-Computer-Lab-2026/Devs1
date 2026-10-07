const Advisor = require("../models/Advisor");
const { listAdvisingStudents } = require("../services/advisingStudentService");
const { getAcademicHistory } = require("../services/academicHistoryService");
const { renderTranscriptPdf } = require("../services/transcriptPdfService");
const { getStudentWallet } = require("../services/walletService");
const {
  getSchedulingPreferences,
  submitSchedulingPreferences,
} = require("../services/schedulingPreferenceService");

  

  
// Requirement 50.
const getAdvisingStudents = async (req, res) => {
  try {
    const result = await listAdvisingStudents({ currentAdvisorId: req.advisor?._id });
    res.status(200).json({ count: result.students.length, ...result });
  } catch (error) {
    console.error("Failed to list advising students:", error);
    res.status(500).json({ message: "Unable to load advising students." });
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
  getStudentAcademicHistory,
  downloadTranscriptPdf,
  getMyWallet,
  getStudentSchedulingPreferences,
  updateStudentSchedulingPreferences,
  requireActiveAdvisor,
};
