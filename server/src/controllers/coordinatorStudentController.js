const {
  getUserByUsername,
  listStudents,
  getStudentDetails,
  updateUserAccountStatus,
  getAdvisorByEmail,
  assignAdvisorToStudent: assignAdvisorToStudentService,
  updateAdvisorMembership,
} = require("../services/coordinatorStudentService");

// Requirements 6-8: coordinators and administrators can list, search, and filter
// all GUC students by their current scheduling workflow.
const getStudents = async (req, res) => {
  try {
    res.status(200).json(await listStudents(req.query));
  } catch (error) {
    console.error("Failed to load students:", error);
    res.status(500).json({ message: "Unable to load students." });
  }
};

// Requirement 9: return the selected student's directory summary.
const getStudent = async (req, res) => {
  try {
    res.status(200).json(await getStudentDetails(req.params.studentId));
  } catch (error) {
    res.status(error.statusCode || 500).json({
      message: error.statusCode ? error.message : "Unable to load the student.",
    });
  }
};

// Requirement 10: administrators can activate or deactivate an account.
const updateUserAccount = async (req, res) => {
  const { accountStatus } = req.body || {};
  if (!["ACTIVE", "INACTIVE"].includes(accountStatus)) {
    return res.status(400).json({ message: "Account status must be ACTIVE or INACTIVE." });
  }

  try {
    const user = await updateUserAccountStatus(req.params.userId, accountStatus, req.user.id);
    if (!user) return res.status(404).json({ message: "User not found." });
    return res.status(200).json({ message: "Account status updated.", user });
  } catch (error) {
    console.error("Failed to update account status:", error);
    return res.status(500).json({ message: "Unable to update account status." });
  }
};

// Requirement 11: look up an advisor by GUC email before adding or removing them.
const lookupAdvisor = async (req, res) => {
  try {
    return res.status(200).json({ advisor: await getAdvisorByEmail(req.query.email) });
  } catch (error) {
    return res.status(error.statusCode || 500).json({
      message: error.statusCode ? error.message : "Unable to look up the advisor.",
    });
  }
};

// Requirement 14: assign or reassign an Advisor without changing the student's
// schedules, requests, plans, or previous advisor-assignment records.
const assignAdvisorToStudent = async (req, res) => {
  try {
    const result = await assignAdvisorToStudentService(
      req.params.studentId,
      req.body?.email,
      req.user.id
    );
    return res.status(200).json({ message: "Advisor assignment updated.", ...result });
  } catch (error) {
    return res.status(error.statusCode || 500).json({
      message: error.statusCode ? error.message : "Unable to assign the advisor.",
    });
  }
};

// Requirements 11-12: coordinator actions add or soft-remove advisor membership.
const changeAdvisorMembership = async (req, res) => {
  const action = req.params.action;
  try {
    const advisor = await updateAdvisorMembership(req.body?.email, action, req.user.id);
    return res.status(200).json({
      message: action === "add" ? "Advisor added." : "Advisor removed.",
      advisor,
    });
  } catch (error) {
    return res.status(error.statusCode || 500).json({
      message: error.statusCode ? error.message : "Unable to update advisor membership.",
    });
  }
};

const { assignNormalStudent } = require("../services/standardScheduleService");

// Requirement 30: Coordinator assigns or reassigns a standard schedule template to a normal student.
const assignStandardScheduleToStudent = async (req, res) => {
  try {
    const result = await assignNormalStudent(
      req.user,
      req.params.studentId,
      req.body?.templateId
    );
    return res.status(200).json({
      message: `Normal student assigned to standard schedule group ${result.studyGroup} successfully.`,
      result,
    });
  } catch (error) {
    if (!error.statusCode) console.error("Failed to assign standard schedule:", error);
    return res.status(error.statusCode || 500).json({
      message: error.statusCode ? error.message : "Unable to assign standard schedule.",
    });
  }
};

const changeNormalBachelorProject = (removing) => async (req, res) => {
  try {
    await require("../services/normalBachelorProjectService").changeNormalBachelorProject(
      req.user, req.params.studentId, req.body, { removing });
    res.status(200).json({ message: removing ? "Bachelor project removed." : "Bachelor project assigned." });
  } catch (error) {
    if (!error.statusCode) console.error("Failed to update bachelor assignment:", error);
    res.status(error.statusCode || 500).json({ message: error.statusCode ? error.message : "Unable to update the bachelor project." });
  }
};

const lookupUser = async (req, res) => {
  try {
    res.status(200).json({ user: await getUserByUsername(req.query.username) });
  } catch (error) {
    res.status(error.statusCode || 500).json({ message: error.statusCode ? error.message : "Unable to look up the user." });
  }
};

module.exports = {
  lookupUser,
  assignNormalBachelorProject: changeNormalBachelorProject(false),
  removeNormalBachelorProject: changeNormalBachelorProject(true),
  getStudents,
  getStudent,
  updateUserAccount,
  lookupAdvisor,
  assignAdvisorToStudent,
  assignStandardScheduleToStudent,
  changeAdvisorMembership,
};
