// Settlement-state consistency only; cancellation eligibility is decided outside this action.
const availableFinancialActions = (record, request) => {
  if (!request || String(request._id) !== String(record.extraHoursRequest) ||
      String(request.student) !== String(record.student) || !Number.isFinite(record.amount) || record.amount <= 0 ||
      record.amount !== request.totalCost) return [];
  if (record.recordType === "CHARGE" && record.status === "PAID" &&
      ["WALLET", "GATEWAY"].includes(record.settlementOption) && request.settlementStatus === "PAID" &&
      (!request.settlementOption || request.settlementOption === record.settlementOption)) return ["REFUND"];
  if (record.recordType === "DEFERRED_CHARGE" && record.status === "OUTSTANDING" && record.settlementOption === "DEFERRED" &&
      request.settlementStatus === "DEFERRED_TO_NEXT_INSTALLMENT" && request.deferredCharge?.status === "OUTSTANDING" &&
      request.deferredCharge.amount === record.amount && record.deferredChargeReference &&
      request.deferredCharge.installmentReference === record.deferredChargeReference) return ["CANCEL_DEFERRED"];
  return [];
};

module.exports = { availableFinancialActions };
