const { getMyPaymentHistory } = require("../services/paymentHistoryService");

const listMyPaymentHistory = async (req, res) => {
  try {
    res.status(200).json(await getMyPaymentHistory(req.user));
  } catch (error) {
    if (!error.statusCode) console.error("Failed to load payment history:", error);
    res.status(error.statusCode || 500).json({
      message: error.statusCode ? error.message : "Unable to load your payment and deferred-charge history.",
    });
  }
};

module.exports = { listMyPaymentHistory };
