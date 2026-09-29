const User = require("../models/User");
const {
  listStudents,
  getStudentDetails,
  getAdvisorByEmail,
  updateAdvisorMembership,
} = require("../services/coordinatorStudentService");

// Requirements 6-9: coordinators and administrators can search/filter the
// complete student index and open a selected student's summary.
const getStudents = async (req, res) => {
  try {
    res.status(200).json(await listStudents(req.query));
  } catch (error) {
    console.error("Failed to load students:", error);
    res.status(500).json({ message: "Unable to load students." });
  }
};

const getStudent = async (req, res) => {
  try {
    res.status(200).json(await getStudentDetails(req.params.studentId));
  } catch (error) {
    res.status(error.statusCode || 500).json({ message: error.statusCode ? error.message : "Unable to load the student." });
  }
};

const lookupAdvisor = async (req, res) => {
  try {
    res.status(200).json({ advisor: await getAdvisorByEmail(req.query.email) });
  } catch (error) {
    res.status(error.statusCode || 500).json({ message: error.statusCode ? error.message : "Unable to look up the advisor." });
  }
};

// Requirement 10 applies to user accounts generally, including staff accounts.
const updateUserAccountStatus = async (req, res) => {
  if (!["ACTIVE", "INACTIVE"].includes(req.body?.accountStatus)) {
    return res.status(400).json({ message: "Account status must be ACTIVE or INACTIVE." });
  }
  try {
    const user = await User.findByIdAndUpdate(
      req.params.userId,
      { $set: { accountStatus: req.body.accountStatus } },
      { new: true, runValidators: true, select: "fullName email role accountStatus" }
    );
    if (!user) return res.status(404).json({ message: "User not found." });
    res.status(200).json({ message: "Account status updated.", user });
  } catch (error) {
    res.status(500).json({ message: "Unable to update account status." });
  }
};

// Requirements 11-12.
const changeAdvisorMembership = async (req, res) => {
  try {
    const result = await updateAdvisorMembership(req.body?.email, req.params.action, req.user.id);
    res.status(200).json({ message: req.params.action === "add" ? "Advisor added." : "Advisor removed.", advisor: result });
  } catch (error) {
    res.status(error.statusCode || 500).json({ message: error.statusCode ? error.message : "Unable to update advisor membership." });
  }
};

module.exports = { getStudents, getStudent, lookupAdvisor, updateUserAccountStatus, changeAdvisorMembership };
