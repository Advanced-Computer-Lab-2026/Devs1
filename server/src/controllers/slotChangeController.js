const {
  SlotChangeError,
  listSlotChangeRequests,
} = require("../services/slotChangeService");

const respondWithError = (res, error) => {
  if (!(error instanceof SlotChangeError)) {
    console.error("Slot change request failed:", error);
    return res.status(500).json({ message: "Something went wrong." });
  }

  return res.status(error.status).json({ message: error.message });
};

const list = async (req, res) => {
  try {
    const params = {
      user: req.user,
      ...(req.validated?.query || req.query || {}),
    };
    const result = await listSlotChangeRequests(params);
    res.status(200).json(result);
  } catch (error) {
    respondWithError(res, error);
  }
};

module.exports = {
  list,
};

