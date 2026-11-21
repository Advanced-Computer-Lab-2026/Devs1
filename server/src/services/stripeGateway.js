const { createHmac, timingSafeEqual } = require("node:crypto");

const httpError = (statusCode, message) => Object.assign(new Error(message), { statusCode });

const getStripeSecretKey = () => {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key || !key.startsWith("sk_test_")) {
    throw httpError(503, "Stripe test mode is not configured. Set a Stripe test secret key.");
  }
  return key;
};

const getStripeWebhookSecret = () => {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret || !secret.startsWith("whsec_")) {
    throw httpError(503, "Stripe webhook verification is not configured.");
  }
  return secret;
};

const ensureTestModeConfiguration = () => {
  getStripeSecretKey();
  getStripeWebhookSecret();
  clientOrigin();
};

const stripeRequest = async (path, { method = "GET", params, idempotencyKey } = {}) => {
  const headers = { Authorization: `Bearer ${getStripeSecretKey()}` };
  let body;
  if (params) {
    headers["Content-Type"] = "application/x-www-form-urlencoded";
    body = new URLSearchParams(params);
  }
  if (idempotencyKey) headers["Idempotency-Key"] = idempotencyKey;

  let response;
  try {
    response = await fetch(`https://api.stripe.com/v1/${path}`, {
      method,
      headers,
      body,
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    throw httpError(502, "Unable to connect to Stripe test mode. Please try again.");
  }

  let data;
  try {
    data = await response.json();
  } catch {
    throw httpError(502, "Stripe returned an unreadable response. Please try again.");
  }
  if (!response.ok) {
    const error = data?.error;
    console.error("Stripe API request rejected:", {
      status: response.status,
      type: error?.type,
      code: error?.code,
      param: error?.param,
      requestId: response.headers.get("request-id"),
      message: error?.message,
    });
    const message = error?.type === "card_error"
      ? "Stripe could not complete this test payment. Review the test card details and try again."
      : "Stripe could not start or update this test payment. Please try again.";
    throw httpError(response.status >= 500 ? 502 : 409, message);
  }
  return data;
};

const clientOrigin = () => {
  let parsed;
  try {
    parsed = new URL(process.env.CLIENT_ORIGIN || "http://localhost:5173");
  } catch {
    throw httpError(503, "The application client origin is not configured correctly.");
  }
  if (!["http:", "https:"].includes(parsed.protocol) || parsed.username || parsed.password) {
    throw httpError(503, "The application client origin is not configured correctly.");
  }
  return parsed.origin;
};

const createCheckoutSession = async ({ requestId, studentId, amount, attemptNumber }) => {
  if (!Number.isSafeInteger(amount) || amount <= 0 || amount > 999999) {
    throw httpError(409, "The approved request amount is outside Stripe's supported test range.");
  }
  const origin = clientOrigin();
  const page = `${origin}/my/extra-hours-payment/${encodeURIComponent(requestId)}`;
  const metadata = {
    "metadata[extra_hours_request_id]": requestId,
    "metadata[student_id]": studentId,
    "payment_intent_data[metadata][extra_hours_request_id]": requestId,
    "payment_intent_data[metadata][student_id]": studentId,
  };
  const params = {
    mode: "payment",
    "line_items[0][price_data][currency]": "egp",
    "line_items[0][price_data][unit_amount]": String(amount * 100),
    "line_items[0][price_data][product_data][name]": "Approved extra-hours request",
    "line_items[0][price_data][product_data][description]": `Request ${requestId}`,
    "line_items[0][quantity]": "1",
    client_reference_id: requestId,
    success_url: `${page}?stripe=success&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${page}?stripe=cancelled`,
    ...metadata,
  };
  return stripeRequest("checkout/sessions", {
    method: "POST",
    params,
    idempotencyKey: `extra-hours-${requestId}-${attemptNumber}`,
  });
};

const getCheckoutSession = (sessionId) => {
  if (typeof sessionId !== "string" || !/^cs_test_[A-Za-z0-9]+$/.test(sessionId)) {
    throw httpError(400, "A valid Stripe test checkout session is required.");
  }
  return stripeRequest(`checkout/sessions/${encodeURIComponent(sessionId)}`);
};

const expireCheckoutSession = (sessionId) => {
  if (typeof sessionId !== "string" || !/^cs_test_[A-Za-z0-9]+$/.test(sessionId)) {
    throw httpError(400, "A valid Stripe test checkout session is required.");
  }
  return stripeRequest(`checkout/sessions/${encodeURIComponent(sessionId)}/expire`, { method: "POST", params: {} });
};

const verifyWebhook = (rawBody, signatureHeader) => {
  if (!Buffer.isBuffer(rawBody) || typeof signatureHeader !== "string") {
    throw httpError(400, "Invalid Stripe webhook request.");
  }
  const fields = signatureHeader.split(",").map((part) => part.split("=", 2));
  const timestamp = fields.find(([key]) => key === "t")?.[1];
  const signatures = fields.filter(([key]) => key === "v1").map(([, value]) => value);
  const timestampSeconds = Number(timestamp);
  if (!timestamp || !Number.isSafeInteger(timestampSeconds) || !signatures.length ||
      Math.abs(Date.now() / 1000 - timestampSeconds) > 300) {
    throw httpError(400, "Invalid or expired Stripe webhook signature.");
  }
  const signedPayload = `${timestamp}.${rawBody.toString("utf8")}`;
  const digest = createHmac("sha256", getStripeWebhookSecret()).update(signedPayload, "utf8").digest();
  const valid = signatures.some((signature) => {
    if (!/^[a-f0-9]{64}$/i.test(signature)) return false;
    const provided = Buffer.from(signature, "hex");
    return provided.length === digest.length && timingSafeEqual(provided, digest);
  });
  if (!valid) throw httpError(400, "Invalid or expired Stripe webhook signature.");
  try {
    return JSON.parse(rawBody.toString("utf8"));
  } catch {
    throw httpError(400, "Invalid Stripe webhook payload.");
  }
};

module.exports = {
  ensureTestModeConfiguration,
  createCheckoutSession,
  getCheckoutSession,
  expireCheckoutSession,
  verifyWebhook,
};
