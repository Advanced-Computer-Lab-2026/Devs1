const {
  verifyWholeScheduleSwapDeadline,
  verifyAdvisingDeadline,
  verifyRegistrationPeriod,
} = require("../services/deadlineService");

const enforceWholeScheduleSwapDeadline = async (req, res, next) => {
  try {
    const termId = req.body.academicTerm || req.query.academicTerm || req.params.academicTermId;
    const term = await verifyWholeScheduleSwapDeadline(termId);
    req.academicTerm = term;
    next();
  } catch (error) {
    res.status(error.statusCode || 403).json({
      message: error.message,
      code: error.code || "DEADLINE_PASSED",
      deadline: error.deadline,
    });
  }
};

const enforceAdvisingDeadline = async (req, res, next) => {
  try {
    const termId = req.body.academicTerm || req.query.academicTerm || req.params.academicTermId;
    const term = await verifyAdvisingDeadline(termId);
    req.academicTerm = term;
    next();
  } catch (error) {
    res.status(error.statusCode || 403).json({
      message: error.message,
      code: error.code || "DEADLINE_PASSED",
      deadline: error.deadline,
    });
  }
};

const enforceRegistrationPeriod = async (req, res, next) => {
  try {
    const termId = req.body.academicTerm || req.query.academicTerm || req.params.academicTermId;
    const term = await verifyRegistrationPeriod(termId);
    req.academicTerm = term;
    next();
  } catch (error) {
    res.status(error.statusCode || 403).json({
      message: error.message,
      code: error.code || "REGISTRATION_CLOSED",
      endDate: error.endDate,
    });
  }
};

module.exports = {
  enforceWholeScheduleSwapDeadline,
  enforceAdvisingDeadline,
  enforceRegistrationPeriod,
};
