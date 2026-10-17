const { getExtraHoursRequests } = require("../services/coordinatorExtraHoursService");

// Requirement 86: return the extra-hours requests matching the Coordinator's filters.
const listExtraHoursRequests = async (req, res) => {
  try {
    const requests = await getExtraHoursRequests(req.query);
    return res.status(200).json({ requests });
  } catch (error) {
    console.error("Failed to load extra-hours requests:", error);
    return res.status(500).json({ message: "Unable to load extra-hours requests." });
  }
};

module.exports = { listExtraHoursRequests };
