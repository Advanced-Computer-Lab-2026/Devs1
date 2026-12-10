const { simulateGpaWhatIf } = require("../services/gpaWhatIfService");

// Extra feature: GPA what-if simulator. Read-only; the POST body only carries
// the hypothetical grades. Students reach it through /me and always get their
// own record; Advisors and Coordinators pass a GUC student ID.
const simulateStudentGpaWhatIf = async (req, res) => {
  try {
    const result = await simulateGpaWhatIf(req.user, req.params.studentId, req.body);
    res.status(200).json(result);
  } catch (error) {
    if (!error.statusCode) console.error("Failed to simulate GPA:", error);
    res.status(error.statusCode || 500).json({
      message: error.statusCode ? error.message : "Unable to simulate the GPA.",
    });
  }
};

module.exports = { simulateStudentGpaWhatIf };
