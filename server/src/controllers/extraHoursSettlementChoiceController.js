const {
  getMyExtraHoursRequestsAwaitingChoice,
  getMyExtraHoursRequestForCheckout,
  chooseExtraHoursSettlementIntent,
  confirmExtraHoursDeferredCharge,
} = require("../services/extraHoursSettlementChoiceService");
const {
  payForExtraHoursRequest,
  simulateSandboxGatewayOutcome,
} = require("../services/extraHoursPaymentService");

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

const getMyExtraHoursRequestForCheckoutPage = async (req, res) => {
  try {
    const request = await getMyExtraHoursRequestForCheckout(req.user, req.params.requestId);
    return res.status(200).json({ request });
  } catch (error) {
    if (!error.statusCode) console.error("Failed to load extra-hours checkout request:", error);
    return res.status(error.statusCode || 500).json({
      message: error.statusCode ? error.message : "Unable to load this request for checkout.",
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

const confirmMyExtraHoursDeferredCharge = async (req, res) => {
  try {
    const deferredCharge = await confirmExtraHoursDeferredCharge(req.user, req.params.requestId);
    return res.status(200).json({
      message: deferredCharge.installment
        ? "The deferred charge was added to your next university installment and your approved extra hours are active."
        : "The deferred charge is recorded and will be added to your next university installment when it is created. Your approved extra hours are active.",
      deferredCharge,
    });
  } catch (error) {
    if (!error.statusCode) console.error("Failed to confirm extra-hours deferred charge:", error);
    return res.status(error.statusCode || 500).json({
      message: error.statusCode ? error.message : "Unable to add this charge to your next installment.",
    });
  }
};

const payMyExtraHoursRequest = async (req, res) => {
  try {
    const payment = await payForExtraHoursRequest(
      req.user,
      req.params.requestId,
      req.body.method
    );
    return res.status(200).json({
      message: payment.method === "WALLET"
        ? "The approved extra-hours request was paid from your wallet."
        : "The sandbox gateway confirmed payment. No payment credentials were collected or stored.",
      payment,
    });
  } catch (error) {
    if (!error.statusCode) console.error("Failed to pay extra-hours request:", error);
    return res.status(error.statusCode || 500).json({
      message: error.statusCode ? error.message : "Unable to complete the extra-hours payment.",
    });
  }
};

const simulateMyExtraHoursGatewayOutcome = async (req, res) => {
  try {
    const payment = await simulateSandboxGatewayOutcome(
      req.user,
      req.params.requestId,
      req.body.outcome,
      req.body.previousAttemptReference || null
    );
    return res.status(200).json({
      message: payment.outcome === "SUCCESS"
        ? "Local sandbox simulation succeeded. No card data was sent or stored."
        : payment.outcome === "FAILED"
          ? "Local sandbox simulation failed. You can retry this gateway payment."
          : "Local sandbox simulation was cancelled. You can retry this gateway payment.",
      payment,
    });
  } catch (error) {
    if (!error.statusCode) console.error("Failed to simulate extra-hours gateway outcome:", error);
    return res.status(error.statusCode || 500).json({
      message: error.statusCode ? error.message : "Unable to simulate the gateway payment.",
    });
  }
};

module.exports = {
  listMyExtraHoursRequestsAwaitingChoice,
  getMyExtraHoursRequestForCheckoutPage,
  saveMyExtraHoursSettlementChoice,
  confirmMyExtraHoursDeferredCharge,
  payMyExtraHoursRequest,
  simulateMyExtraHoursGatewayOutcome,
};
