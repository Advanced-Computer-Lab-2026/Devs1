const {
  submitMandatoryCourseRemoval,
  listMandatoryCourseRemovalRequests,
  getMandatoryCourseRemovalRequest,
  decideMandatoryCourseRemoval,
} = require("../services/mandatoryCourseRemovalService");

// Requirement 64: acknowledge only a persisted pending request.
const createRemovalRequest = async (req, res) => {
  try {
    const request = await submitMandatoryCourseRemoval(req.user, req.params.studentId, req.validated.body);
    res.status(201).json({ message: "Removal request sent to the Coordinator.", request });
  } catch (error) {
    if (!error.statusCode) console.error("Failed to submit mandatory-course removal request:", error);
    res.status(error.statusCode || 500).json({
      message: error.statusCode ? error.message : "Unable to submit the removal request.",
    });
  }
};

// Requirements 65-67: the Coordinator's searchable, filterable request list.
// Express 5 keeps req.query read-only, so the validated (uppercased) copy is used.
const listRemovalRequests = async (req, res) => {
  try {
    const result = await listMandatoryCourseRemovalRequests(req.validated.query);
    res.status(200).json({ count: result.requests.length, ...result });
  } catch (error) {
    console.error("Failed to load mandatory-course removal requests:", error);
    res.status(500).json({ message: "Unable to load mandatory-course removal requests." });
  }
};

// Requirement 68: the details of one request selected from the list.
const getRemovalRequest = async (req, res) => {
  try {
    res.status(200).json({ request: await getMandatoryCourseRemovalRequest(req.params.requestId) });
  } catch (error) {
    if (!error.statusCode) console.error("Failed to load mandatory-course removal request:", error);
    res.status(error.statusCode || 500).json({
      message: error.statusCode ? error.message : "Unable to load the removal request.",
    });
  }
};

// Requirement 69: only a successful committed decision is returned to the UI.
const decideRemovalRequest = async (req, res) => {
  try {
    const decision = await decideMandatoryCourseRemoval(req.user, req.params.requestId, req.body);
    res.status(200).json({
      message: decision.status === "APPROVED"
        ? "Mandatory-course removal approved. Unprocessed drafts have been updated."
        : "Mandatory-course removal rejected. The course remains mandatory.",
      decision,
    });
  } catch (error) {
    if (!error.statusCode) console.error("Failed to decide mandatory-course removal:", error);
    res.status(error.statusCode || 500).json({
      message: error.statusCode ? error.message : "Unable to save the removal decision.",
    });
  }
};

module.exports = { createRemovalRequest, listRemovalRequests, getRemovalRequest, decideRemovalRequest };
