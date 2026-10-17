const { listFinancialRecords, getFinancialRecord } = require("../services/financialRecordService");
const { adjustFinancialRecord } = require("../services/financialAdjustmentService");

const handle = (action, message) => async (req, res) => {
  try { res.status(200).json(await action(req)); }
  catch (error) {
    if (!error.statusCode) console.error(message, error);
    res.status(error.statusCode || 500).json({ message: error.statusCode ? error.message : message });
  }
};

module.exports = {
  refundFinancialRecord: handle((req) => adjustFinancialRecord(req.user, req.params.recordId, "REFUND", req.body.reason), "Unable to refund this charge."),
  cancelDeferredCharge: handle((req) => adjustFinancialRecord(req.user, req.params.recordId, "CANCEL_DEFERRED", req.body.reason), "Unable to cancel this deferred charge."),
  listFinancialRecords: handle((req) => listFinancialRecords(req.user, req.validated.query), "Unable to load financial records."),
  getFinancialRecord: handle((req) => getFinancialRecord(req.user, req.params.recordId), "Unable to load this financial record."),
};
