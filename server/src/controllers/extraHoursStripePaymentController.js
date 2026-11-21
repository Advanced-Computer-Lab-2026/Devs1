const {
  createOrResumeStripeCheckout,
  cancelStripeCheckout,
  getStripePaymentStatus,
  processStripeWebhook,
} = require("../services/extraHoursStripePaymentService");
const stripeGateway = require("../services/stripeGateway");

const createMyExtraHoursStripeCheckout = async (req, res) => {
  try {
    const checkout = await createOrResumeStripeCheckout(req.user, req.params.requestId);
    return res.status(200).json({ checkout });
  } catch (error) {
    if (!error.statusCode) console.error("Unable to create Stripe test checkout:", error.message);
    return res.status(error.statusCode || 502).json({
      message: error.statusCode ? error.message : "Unable to start Stripe test checkout.",
    });
  }
};

const cancelMyExtraHoursStripeCheckout = async (req, res) => {
  try {
    const payment = await cancelStripeCheckout(req.user, req.params.requestId);
    return res.status(200).json({ payment });
  } catch (error) {
    if (!error.statusCode) console.error("Unable to cancel Stripe test checkout:", error.message);
    return res.status(error.statusCode || 502).json({
      message: error.statusCode ? error.message : "Unable to update the Stripe test payment status.",
    });
  }
};

const getMyExtraHoursStripePaymentStatus = async (req, res) => {
  try {
    const payment = await getStripePaymentStatus(req.user, req.params.requestId, req.query.sessionId);
    return res.status(200).json({ payment });
  } catch (error) {
    if (!error.statusCode) console.error("Unable to load Stripe test payment status:", error.message);
    return res.status(error.statusCode || 500).json({
      message: error.statusCode ? error.message : "Unable to load the Stripe payment status.",
    });
  }
};

const receiveStripeWebhook = async (req, res) => {
  try {
    const event = stripeGateway.verifyWebhook(req.body, req.headers["stripe-signature"]);
    const result = await processStripeWebhook(event);
    return res.status(200).json(result);
  } catch (error) {
    if (!error.statusCode) console.error("Stripe webhook processing failed:", error.message);
    const isMalformedWebhook = error.statusCode === 400;
    return res.status(isMalformedWebhook ? 400 : 500).json({
      message: isMalformedWebhook ? error.message : "Stripe webhook processing failed. Stripe may retry this event.",
    });
  }
};

module.exports = {
  createMyExtraHoursStripeCheckout,
  cancelMyExtraHoursStripeCheckout,
  getMyExtraHoursStripePaymentStatus,
  receiveStripeWebhook,
};
