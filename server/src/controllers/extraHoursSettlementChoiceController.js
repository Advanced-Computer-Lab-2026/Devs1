const {
  getMyExtraHoursRequestsAwaitingChoice,
  chooseExtraHoursSettlementIntent,
} = require("../services/extraHoursSettlementChoiceService");

const listMyExtraHoursRequestsAwaitingChoice = async (req, res) => {
  try {
    const requests = await getMyExtraHoursRequestsAwaitingChoice(req.user);
    res.status(200).json({ count: requests.length, requests });
  } catch (error) {
    if (!error.statusCode) console.error("Failed to load extra-hours requests awaiting student choice:", error);
    res.status(error.statusCode || 500).json({
      message: error.statusCode ? error.message : "Unable to load extra-hours requests awaiting your choice.",
    });
  }
};

const saveMyExtraHoursSettlementChoice = async (req, res) => {
  try {
    const request = await chooseExtraHoursSettlementIntent(
      req.user,
      req.params.requestId,
      req.body.settlementIntent
    );
    res.status(200).json({
      message: "Your settlement choice has been saved. The request remains awaiting confirmation.",
      request,
    });
  } catch (error) {
    if (!error.statusCode) console.error("Failed to save extra-hours settlement choice:", error);
    res.status(error.statusCode || 500).json({
      message: error.statusCode ? error.message : "Unable to save your settlement choice.",
    });
  }
};

module.exports = {
  listMyExtraHoursRequestsAwaitingChoice,
  saveMyExtraHoursSettlementChoice,
};
