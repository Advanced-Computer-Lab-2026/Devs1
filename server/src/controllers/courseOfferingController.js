const {
  OfferingError,
  createCourseOffering,
  listCourseOfferings,
  getCourseOfferingById,
  updateCourseOffering,
  upsertCourseOfferingGroup,
  deleteCourseOfferingGroup,
  deleteCourseOffering,
  duplicateCourseOfferings,
} = require("../services/courseOfferingService");

// Domain failures carry their own HTTP status. Anything else is unexpected, so
// it is logged server side and reported to the client without leaking internals.
const respondWithError = (res, error) => {
  if (!(error instanceof OfferingError)) {
    console.error("Course offering request failed:", error);
    return res.status(500).json({ message: "Something went wrong." });
  }

  return res.status(error.status).json({ message: error.message });
};

const create = async (req, res) => {
  try {
    const offering = await createCourseOffering(req.validated.body);
    res.status(201).json({
      message: "Course offering created successfully.",
      offering,
    });
  } catch (error) {
    respondWithError(res, error);
  }
};

const list = async (req, res) => {
  try {
    const offerings = await listCourseOfferings(req.validated.query);
    res.status(200).json({ count: offerings.length, offerings });
  } catch (error) {
    respondWithError(res, error);
  }
};

const getById = async (req, res) => {
  try {
    const offering = await getCourseOfferingById(
      req.validated.params.offeringId
    );
    res.status(200).json({ offering });
  } catch (error) {
    respondWithError(res, error);
  }
};

const update = async (req, res) => {
  try {
    const offering = await updateCourseOffering(
      req.validated.params.offeringId,
      req.validated.body
    );
    res.status(200).json({
      message: "Course offering updated successfully.",
      offering,
    });
  } catch (error) {
    respondWithError(res, error);
  }
};

const remove = async (req, res) => {
  try {
    const result = await deleteCourseOffering(req.validated.params.offeringId);
    res.status(200).json({
      message: result.message || "Course offering deleted successfully.",
      id: result.id,
    });
  } catch (error) {
    respondWithError(res, error);
  }
};

const upsertGroup = async (req, res) => {
  try {
    const offering = await upsertCourseOfferingGroup(
      req.validated.params.offeringId,
      req.validated.body
    );
    res.status(200).json({
      message: "Lecture, tutorial and lab slot saved successfully.",
      offering,
    });
  } catch (error) {
    respondWithError(res, error);
  }
};

const removeGroup = async (req, res) => {
  try {
    const offering = await deleteCourseOfferingGroup(
      req.validated.params.offeringId,
      req.validated.params.groupId
    );
    res.status(200).json({
      message: "Slot removed successfully.",
      offering,
    });
  } catch (error) {
    respondWithError(res, error);
  }
};

const duplicate = async (req, res) => {
  try {
    const result = await duplicateCourseOfferings(req.validated.body);
    res.status(201).json(result);
  } catch (error) {
    respondWithError(res, error);
  }
};

module.exports = {
  create,
  list,
  getById,
  update,
  remove,
  upsertGroup,
  removeGroup,
  duplicate,
};
