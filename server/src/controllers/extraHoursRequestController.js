const {
  getMyExtraHoursRequestHistory,
  getAdvisingStudentExtraHoursRequestHistory,
  withdrawExtraHoursRequest: withdrawExtraHoursRequestService,
} = require("../services/extraHoursRequestHistoryService");
const { getMyExtraHoursReceipt } = require("../services/extraHoursReceiptService");
const { renderExtraHoursReceiptPdf } = require("../services/extraHoursReceiptPdfService");

const respondError = (res, error, fallback) => {
  if (!error.statusCode) console.error(fallback, error);
  return res.status(error.statusCode || 500).json({
    message: error.statusCode ? error.message : fallback,
  });
};

const listMyExtraHoursRequestHistory = async (req, res) => {
  try {
    const requests = await getMyExtraHoursRequestHistory(req.user);
    return res.status(200).json({ count: requests.length, requests });
  } catch (error) {
    return respondError(res, error, "Unable to load your extra-hours request history.");
  }
};

const listAdvisingStudentExtraHoursRequestHistory = async (req, res) => {
  try {
    const requests = await getAdvisingStudentExtraHoursRequestHistory(req.user, req.params.studentId);
    return res.status(200).json({ count: requests.length, requests });
  } catch (error) {
    return respondError(res, error, "Unable to load this student's extra-hours request history.");
  }
};

const withdrawExtraHoursRequest = async (req, res) => {
  try {
    const result = await withdrawExtraHoursRequestService(
      req.user,
      req.params.studentId,
      req.params.requestId
    );
    return res.status(200).json({
      message: "The pending extra-hours request was withdrawn.",
      request: result,
    });
  } catch (error) {
    return respondError(res, error, "Unable to withdraw this extra-hours request.");
  }
};

const getMyExtraHoursReceiptPage = async (req, res) => {
  try {
    const receipt = await getMyExtraHoursReceipt(req.user, req.params.requestId);
    return res.status(200).json({ receipt });
  } catch (error) {
    return respondError(res, error, "Unable to load this extra-hours receipt or confirmation.");
  }
};

const downloadMyExtraHoursReceipt = async (req, res) => {
  try {
    const receipt = await getMyExtraHoursReceipt(req.user, req.params.requestId);
    const pdf = await renderExtraHoursReceiptPdf(receipt);
    const filePrefix = receipt.documentType === "PAYMENT_RECEIPT" ? "payment-receipt" : "deferred-payment-confirmation";
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${filePrefix}-${receipt.requestId}.pdf"`);
    res.setHeader("Content-Length", pdf.length);
    return res.status(200).send(pdf);
  } catch (error) {
    return respondError(res, error, "Unable to generate this extra-hours receipt or confirmation.");
  }
};

module.exports = {
  listMyExtraHoursRequestHistory,
  listAdvisingStudentExtraHoursRequestHistory,
  withdrawExtraHoursRequest,
  getMyExtraHoursReceiptPage,
  downloadMyExtraHoursReceipt,
};
