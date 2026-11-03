const {
  SlotChangeError,
  listSlotChangeRequests,
  getMySlotChangeRequests,
  withdrawSlotChangeRequest,
  createSlotChangeRequest,
  decideSlotChangeRequest,
  getSlotChangeRequestDetails,
} = require("../services/slotChangeService");
const { compareSlotChangeRequest } = require("../services/slotComparisonService");

const respondWithError = (res, error) => {
  if (!(error instanceof SlotChangeError)) {
    console.error("Slot change request failed:", error);
    return res.status(500).json({ message: "Something went wrong." });
  }

  return res.status(error.status).json({
    message: error.message,
    ...(error.code ? { code: error.code } : {}),
  });
};

const list = async (req, res) => {
  try {
    const params = {
      ...(req.validated?.query || req.query || {}),
      user: req.user,
    };
    const result = await listSlotChangeRequests(params);
    res.status(200).json(result);
  } catch (error) {
    respondWithError(res, error);
  }
};

const listMy = async (req, res) => {
  try {
    const result = await getMySlotChangeRequests(req.user);
    res.status(200).json(result);
  } catch (error) {
    respondWithError(res, error);
  }
};

const create = async (req, res) => {
  try {
    const result = await createSlotChangeRequest(req.user, req.validated.body);
    res.status(201).json(result);
  } catch (error) {
    respondWithError(res, error);
  }
};

const details = async (req, res) => {
  try {
    const result = await getSlotChangeRequestDetails(req.user, req.validated.params.requestId);
    res.status(200).json(result);
  } catch (error) {
    respondWithError(res, error);
  }
};

const decide = async (req, res) => {
  try {
    const requestId = req.validated.params.requestId;
    const result = await decideSlotChangeRequest(req.user, requestId, req.validated.body);
    res.status(200).json(result);
  } catch (error) {
    respondWithError(res, error);
  }
};

const withdraw = async (req, res) => {
  try {
    const requestId = req.validated?.params?.requestId || req.params.requestId;
    const result = await withdrawSlotChangeRequest(req.user, requestId);
    res.status(200).json(result);
  } catch (error) {
    respondWithError(res, error);
  }
};

const compare = async (req, res) => {
  try {
    const result = await compareSlotChangeRequest(req.user, req.validated.params.requestId);
    res.status(200).json(result);
  } catch (error) {
    respondWithError(res, error);
  }
};

const create = async (req, res) => {
  try {
    const result = await createSlotChangeRequest(
      req.user,
      req.validated?.body || req.body
    );
    res.status(201).json(result);
  } catch (error) {
    respondWithError(res, error);
  }
};

const decide = async (req, res) => {
  try {
    const requestId = req.validated?.params?.requestId || req.params.requestId;
    const result = await decideSlotChangeRequest(
      req.user,
      requestId,
      req.validated?.body || req.body
    );
    res.status(200).json(result);
  } catch (error) {
    respondWithError(res, error);
  }
};

module.exports = {
  compare,
  withdraw,
  create,
  decide,
  list,
  listMy,
  details,
};

