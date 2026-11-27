const { listFinancialRecords, exportFinancialRecords: exportCsv, getFinancialRecord, getFinancialAdjustmentCounts } = require("../services/financialRecordService");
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
  getFinancialAdjustmentCounts: handle((req) => getFinancialAdjustmentCounts(req.user), "Unable to load financial adjustment counts."),
  getFinancialRecord: handle((req) => getFinancialRecord(req.user, req.params.recordId), "Unable to load this financial record."),
  exportFinancialRecords: async (req, res) => {
    try {
      const csv = await exportCsv(req.user, req.validated.query);
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", 'attachment; filename="extra-hours-financial-records.csv"');
      return res.status(200).send(csv);
    } catch (error) {
      if (!error.statusCode) console.error("Unable to export financial records:", error);
      return res.status(error.statusCode || 500).json({
        message: error.statusCode ? error.message : "Unable to export financial records.",
      });
    }
  },
};
