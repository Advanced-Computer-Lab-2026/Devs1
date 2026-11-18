const AcademicTerm = require("../models/AcademicTerm");
const { getCurrentActiveAcademicTerm } = require("./academicTermService");

const getDeadlineStatus = (term, referenceDate = new Date()) => {
  const now = new Date(referenceDate);

  const isRegistrationOpen =
    now >= new Date(term.registrationStartDate) &&
    now <= new Date(term.registrationEndDate);

  const isRegistrationPassed = now > new Date(term.registrationEndDate);
  const isAdvisingPassed = now > new Date(term.advisingDeadline);
  const isWholeScheduleSwapPassed =
    now > new Date(term.wholeScheduleSwapDeadline);
  const isTeachingEnded = now > new Date(term.teachingEndDate);
  const isTermEnded = now > new Date(term.termEndDate);

  return {
    referenceDate: now,
    registration: {
      startDate: term.registrationStartDate,
      endDate: term.registrationEndDate,
      isOpen: isRegistrationOpen,
      isPassed: isRegistrationPassed,
    },
    advising: {
      startDate: term.advisingStartDate || null,
      deadline: term.advisingDeadline,
      isPassed: isAdvisingPassed,
      isOpen: !isAdvisingPassed && (!term.advisingStartDate || now >= new Date(term.advisingStartDate)),
    },
    wholeScheduleSwap: {
      deadline: term.wholeScheduleSwapDeadline,
      isPassed: isWholeScheduleSwapPassed,
      isOpen: !isWholeScheduleSwapPassed,
    },
    teaching: {
      startDate: term.teachingStartDate,
      endDate: term.teachingEndDate,
      isPassed: isTeachingEnded,
    },
    term: {
      startDate: term.termStartDate,
      endDate: term.termEndDate,
      isPassed: isTermEnded,
    },
  };
};

const resolveTerm = async (termId) => {
  if (termId) {
    const term = await AcademicTerm.findById(termId);
    if (!term) {
      const err = new Error("Academic term not found.");
      err.statusCode = 404;
      throw err;
    }
    return term;
  }
  const activeTerm = await getCurrentActiveAcademicTerm();
  if (!activeTerm) {
    const err = new Error("No active academic term configured in the system.");
    err.statusCode = 400;
    throw err;
  }
  return activeTerm;
};

const verifyWholeScheduleSwapDeadline = async (termId, referenceDate = new Date()) => {
  const term = await resolveTerm(termId);
  const now = new Date(referenceDate);

  if (now > new Date(term.wholeScheduleSwapDeadline)) {
    const error = new Error(
      `Whole-schedule swap deadline (${new Date(term.wholeScheduleSwapDeadline).toLocaleString("en-US", { hour12: true })}) has passed for this academic term.`
    );
    error.statusCode = 403;
    error.code = "DEADLINE_PASSED";
    error.deadline = term.wholeScheduleSwapDeadline;
    throw error;
  }
  return term;
};

const verifyAdvisingDeadline = async (termId, referenceDate = new Date()) => {
  const term = await resolveTerm(termId);
  const now = new Date(referenceDate);

  if (term.advisingStartDate && now < new Date(term.advisingStartDate)) {
    const error = new Error(
      `Advising period has not started yet. Starts on: ${new Date(term.advisingStartDate).toLocaleString("en-US", { hour12: true })}.`
    );
    error.statusCode = 403;
    error.code = "PERIOD_NOT_STARTED";
    error.startDate = term.advisingStartDate;
    throw error;
  }

  if (now > new Date(term.advisingDeadline)) {
    const error = new Error(
      `Advising deadline (${new Date(term.advisingDeadline).toLocaleString("en-US", { hour12: true })}) has passed for this academic term.`
    );
    error.statusCode = 403;
    error.code = "DEADLINE_PASSED";
    error.deadline = term.advisingDeadline;
    throw error;
  }
  return term;
};

const verifyRegistrationPeriod = async (termId, referenceDate = new Date()) => {
  const term = await resolveTerm(termId);
  const now = new Date(referenceDate);

  if (now < new Date(term.registrationStartDate)) {
    const error = new Error(
      `Course registration has not started yet. Opens on: ${new Date(term.registrationStartDate).toLocaleString("en-US", { hour12: true })}.`
    );
    error.statusCode = 403;
    error.code = "REGISTRATION_NOT_STARTED";
    error.startDate = term.registrationStartDate;
    throw error;
  }

  if (now > new Date(term.registrationEndDate)) {
    const error = new Error(
      `Course registration deadline (${new Date(term.registrationEndDate).toLocaleString("en-US", { hour12: true })}) has passed.`
    );
    error.statusCode = 403;
    error.code = "REGISTRATION_CLOSED";
    error.endDate = term.registrationEndDate;
    throw error;
  }
  return term;
};

module.exports = {
  getDeadlineStatus,
  resolveTerm,
  verifyWholeScheduleSwapDeadline,
  verifyAdvisingDeadline,
  verifyRegistrationPeriod,
};
