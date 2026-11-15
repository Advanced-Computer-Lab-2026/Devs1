const mongoose = require("mongoose");
const FinancialRecord = require("../models/FinancialRecord");
const ExtraHoursRequest = require("../models/ExtraHoursRequest");
const Installment = require("../models/Installment");
const Student = require("../models/Student");
const Advisor = require("../models/Advisor");
const Schedule = require("../models/Schedule");
const WalletTransaction = require("../models/WalletTransaction");
const { requireActiveFinancialStaff } = require("./financialRecordService");
const { availableFinancialActions } = require("./financialAdjustmentRules");
const { activatedExtraHoursByCourse } = require("./advisingStudentService");
const { notifyStudentOnRefund, notifyCoordinatorsOnFinancialReversal, notifyAffectedUsers } = require("./notificationService");
const httpError = (statusCode, message) => Object.assign(new Error(message), { statusCode });

const removeUnappliedAdditions = async (request, actorId, session) => {
  const schedule = await Schedule.findOne({ student: request.student, academicTerm: request.academicTerm, scheduleType: "ADVISING" }).session(session).lean();
  if (!schedule || schedule.status === "PROCESSED") return [];
  const otherApprovals = await ExtraHoursRequest.find({ student: request.student, academicTerm: request.academicTerm,
    _id: { $ne: request._id }, requestStatus: "OPEN", decisionStatus: "APPROVED" }).session(session).lean();
  const survivingGrants = activatedExtraHoursByCourse(otherApprovals, {
    hours: request.standardCreditHourAllowance, probation: false, bachelorProject: Boolean(request.bachelorProjectCompanion),
  });
  const itemMap = new Map(request.requestedItems.map((item) => [String(item.course), item]));
  const removed = [];
  const entries = [];
  let hours = 0;
  for (const entry of schedule.entries) {
    const item = itemMap.get(String(entry.course));
    const linked = entry.extraHoursRequest ? String(entry.extraHoursRequest) === String(request._id)
      : entry.addedThroughExtraHours && Boolean(item);
    if (linked) {
      const replacement = (survivingGrants.get(String(entry.course)) || []).find((grant) =>
        grant.hours >= Math.min(entry.creditHours, item?.requestedHours || entry.creditHours) && grant.totalAllowed >= hours + entry.creditHours);
      if (!replacement) { removed.push(String(entry.course)); continue; }
      entries.push({ ...entry, extraHoursRequest: replacement.requestId });
    } else entries.push(entry);
    hours += entry.creditHours;
  }
  // Advance the version even without removals, so a draft edit based on the old approval cannot commit later.
  const changed = removed.length > 0;
  const update = { entries, registeredCreditHours: hours, lastUpdatedBy: actorId,
    ...(changed ? { status: "DRAFT" } : {}) };
  await new Schedule({ ...schedule, ...update, version: schedule.version + 1 }).validate();
  const result = await Schedule.updateOne({ _id: schedule._id, version: schedule.version }, {
    $set: update, $inc: { version: 1 }, ...(changed ? { $unset: { readyForStudentReviewAt: 1 } } : {}),
  }, { session, runValidators: true });
  if (result.modifiedCount !== 1) throw httpError(409, "The schedule changed. Reload the financial record and try again.");
  return removed;
};

const adjustFinancialRecord = async (viewer, recordId, action, reason) => {
  if (!/^[a-fA-F0-9]{24}$/.test(recordId || "") || !["REFUND", "CANCEL_DEFERRED"].includes(action) ||
      typeof reason !== "string" || !reason.trim() || reason.trim().length > 2000) {
    throw httpError(400, "A valid financial record, action and reason are required.");
  }
  const session = await mongoose.startSession();
  let outcome;
  let studentId = null;
  try {
    await session.withTransaction(async () => {
      await requireActiveFinancialStaff(viewer, session);
      const record = await FinancialRecord.findById(recordId).session(session).lean();
      if (!record) throw httpError(404, "Financial record not found.");
      studentId = record.student;
      const request = await ExtraHoursRequest.findById(record.extraHoursRequest).session(session).lean();
      if (!availableFinancialActions(record, request).includes(action)) {
        throw httpError(409, "This record is already adjusted or its settlement details do not support this action.");
      }
      if (await FinancialRecord.exists({ reversedFrom: record._id, recordType: { $in: ["REFUND", "REVERSAL"] } }).session(session)) {
        throw httpError(409, "This charge already has a refund or cancellation record.");
      }
      const student = await Student.findById(record.student).session(session).lean();
      if (!student || student.studentType !== "ADVISING") throw httpError(409, "The related advising student profile is unavailable.");
      const refund = action === "REFUND";
      const status = refund ? "REFUNDED" : "CANCELLED";
      const source = await FinancialRecord.updateOne({ _id: record._id, status: record.status }, { $set: { status } }, { session, runValidators: true });
      if (source.modifiedCount !== 1) throw httpError(409, "This charge has already been adjusted.");
      const requestUpdate = await ExtraHoursRequest.updateOne({ _id: request._id, settlementStatus: request.settlementStatus }, {
        $set: { settlementStatus: status, ...(!refund ? { "deferredCharge.status": "REMOVED" } : {}) }, $inc: { __v: 1 },
      }, { session, runValidators: true });
      if (requestUpdate.modifiedCount !== 1) throw httpError(409, "The request settlement changed. Reload and try again.");
      const reference = `${refund ? "REFUND" : "CANCEL"}-${record._id}`;
      const now = new Date();
      let balance = null;
      if (refund) {
        const updated = await Student.findOneAndUpdate({ _id: student._id }, { $inc: { walletBalance: record.amount } },
          { session, new: true, runValidators: true });
        balance = updated.walletBalance;
        const transaction = new WalletTransaction({ student: student._id, type: "REFUND_CREDIT", amount: record.amount,
          balanceAfterTransaction: balance, extraHoursRequest: request._id, reference,
          description: `Extra-hours refund: ${reason.trim()}`, transactionDate: now });
        await transaction.save({ session });
      } else {
        if (record.deferredChargeReference) {
          const installment = await Installment.findOne({
            student: student._id,
            reference: record.deferredChargeReference,
            "deferredCharges.financialRecord": record._id,
          }).session(session);
          if (!installment) {
            throw httpError(409, "The outstanding deferred charge is not linked to its installment and cannot be cancelled safely.");
          }
          const linkedIndex = installment.deferredCharges.findIndex((charge) =>
            String(charge.financialRecord) === String(record._id));
          const linkedCharge = installment.deferredCharges[linkedIndex];
          if (!linkedCharge || String(linkedCharge.extraHoursRequest) !== String(request._id) || linkedCharge.amount !== record.amount) {
            throw httpError(409, "The installment entry does not match this deferred financial record.");
          }
          installment.deferredCharges.splice(linkedIndex, 1);
          await installment.save({ session });
        } else if (await Installment.exists({ student: student._id,
          "deferredCharges.financialRecord": record._id }).session(session)) {
          throw httpError(409, "The deferred charge is linked to an installment but has no matching installment reference.");
        }
      }
      const audit = new FinancialRecord({ student: student._id, extraHoursRequest: request._id,
        recordType: refund ? "REFUND" : "REVERSAL", amount: record.amount, settlementOption: refund ? "WALLET" : "DEFERRED",
        status, transactionReference: reference,
        ...(!refund && record.deferredChargeReference ? { deferredChargeReference: record.deferredChargeReference } : {}),
        relevantDate: now, reversedFrom: record._id, reversalReason: reason.trim(), createdBy: viewer.id });
      await audit.save({ session });
      const removedCourseIds = await removeUnappliedAdditions(request, viewer.id, session);
      outcome = { recordId: String(record._id), adjustmentId: String(audit._id), status, amount: record.amount,
        walletBalance: balance, removedCourseIds,
        message: refund ? "The charge was refunded to the student's wallet."
          : record.deferredChargeReference
            ? "The unpaid deferred charge was removed from the next installment."
            : "The unassigned deferred charge was removed before the next installment was created." };
    });
  } finally {
    await session.endSession();
  }

  // Requirement 117: Student receives notification on refund
  if (outcome && action === "REFUND" && studentId) {
    try {
      await notifyStudentOnRefund({
        studentObjectId: studentId,
        amount: outcome.amount,
        recordId: outcome.adjustmentId,
      });
    } catch (notifErr) {
      console.error("Failed to notify student on refund:", notifErr);
    }
  }

  // Requirement 120: Coordinator receives notification on financial reversal / refund
  if (outcome && studentId) {
    try {
      const studentDoc = await Student.findById(studentId).populate("user", "fullName").lean();
      await notifyCoordinatorsOnFinancialReversal({
        studentId: studentDoc?.studentId || "Student",
        studentName: studentDoc?.user?.fullName,
        recordId: outcome.adjustmentId || outcome.recordId,
      });
    } catch (coordErr) {
      console.error("Failed to notify coordinators on financial reversal:", coordErr);
    }
  }

  if (outcome && studentId) {
    try {
      const [student, record] = await Promise.all([
        Student.findById(studentId).select("user").lean(),
        FinancialRecord.findById(recordId).select("extraHoursRequest").lean(),
      ]);
      const request = record ? await ExtraHoursRequest.findById(record.extraHoursRequest).select("requestingAdvisor").lean() : null;
      const advisor = request ? await Advisor.findById(request.requestingAdvisor).select("user").lean() : null;
      await notifyAffectedUsers({ actorUserId: viewer.id,
        recipientUserIds: [advisor?.user, ...(action === "CANCEL_DEFERRED" ? [student?.user] : [])],
        type: action === "REFUND" ? "EXTRA_HOURS_REFUNDED_ADVISOR" : "DEFERRED_CHARGE_CANCELLED",
        title: action === "REFUND" ? "Extra-hours charge refunded" : "Deferred charge cancelled",
        message: action === "REFUND" ? "An extra-hours charge was refunded to the student's wallet."
          : "An unpaid extra-hours deferred charge was removed.",
        relatedEntity: { entityType: "FinancialRecord", entityId: outcome.adjustmentId } });
    } catch (error) { console.error("Failed to announce financial adjustment:", error); }
  }

  return outcome;
};

module.exports = { adjustFinancialRecord };
