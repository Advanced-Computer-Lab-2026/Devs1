const { listStudents } = require("../services/coordinatorStudentService");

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

module.exports = { getStudents };
