const { getPendingWorkDashboard } = require("../services/pendingWorkDashboardService");

// Requirement 122: the Coordinator's read-only pending-work dashboard.
const getDashboard = async (req, res) => {
  try {
    res.status(200).json(await getPendingWorkDashboard());
  } catch (error) {
    console.error("Failed to load the pending-work dashboard:", error);
    res.status(500).json({ message: "Unable to load the pending-work dashboard." });
  }
};

module.exports = { getDashboard };
