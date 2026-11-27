const FinancialRecord = require("../models/FinancialRecord");
const ExtraHoursRequest = require("../models/ExtraHoursRequest");
const Student = require("../models/Student");
const User = require("../models/User");
const Installment = require("../models/Installment");
require("../models/AcademicTerm");
require("../models/Course");
const { availableFinancialActions } = require("./financialAdjustmentRules");

const httpError = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const dateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit",
});
const cairoDate = (time) => {
  const parts = Object.fromEntries(dateFormatter.formatToParts(time).map(({ type, value }) => [type, value]));
  return Number(parts.year) * 10000 + Number(parts.month) * 100 + Number(parts.day);
};

// Find the first instant of the local date, including days with midnight DST changes.
const startOfCairoDay = (date) => {
  const center = Date.parse(`${date}T00:00:00Z`);
  const [year, month, day] = date.split("-").map(Number);
  const target = year * 10000 + month * 100 + day;
  let low = center - 36 * 3600000;
  let high = center + 36 * 3600000;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (cairoDate(middle) < target) low = middle + 1;
    else high = middle;
  }
  return new Date(low);
};
const followingDate = (date) => {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + 1);
  return value.toISOString().split("T")[0];
};

const FILTER_FIELDS = ["search", "dateFrom", "dateTo", "settlementOption", "status"];

const buildFinancialRecordQuery = async (filters) => {
  const query = {};
  if (filters.search) {
    const expression = new RegExp(escapeRegex(filters.search), "i");
    const students = await Student.find({ studentId: expression }).select("_id").lean();
    query.$or = [
      { student: { $in: students.map((student) => student._id) } },
      { paymentRequestId: expression }, { transactionReference: expression }, { deferredChargeReference: expression },
      ...(/^[a-fA-F0-9]{24}$/.test(filters.search) ? [{ extraHoursRequest: filters.search }] : []),
    ];
  }
  if (filters.settlementOption) query.settlementOption = filters.settlementOption;
  if (filters.status) query.status = filters.status;
  if (filters.dateFrom || filters.dateTo) {
    query.relevantDate = {
      ...(filters.dateFrom ? { $gte: startOfCairoDay(filters.dateFrom) } : {}),
      ...(filters.dateTo ? { $lt: startOfCairoDay(followingDate(filters.dateTo)) } : {}),
    };
  }
  return query;
};

const csvCell = (value) => {
  let text = value == null ? "" : String(value);
  if (/^[\u0000-\u0020]*[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
};

const FINANCIAL_RECORD_CSV_HEADERS = [
  "Record ID", "Student name", "Student ID", "Payment Request ID", "Record type", "Amount (EGP)",
  "Settlement option", "Transaction reference", "Deferred-charge reference", "Relevant date (UTC)", "Status",
];

const toFinancialRecordCsv = (records) => [
  FINANCIAL_RECORD_CSV_HEADERS.map(csvCell).join(","),
  ...records.map((record) => [
    record.id,
    record.student?.fullName,
    record.student?.studentId,
    record.paymentRequestId,
    record.recordType,
    Number(record.amount).toFixed(2),
    record.settlementOption,
    record.transactionReference,
    record.deferredChargeReference,
    record.relevantDate ? new Date(record.relevantDate).toISOString() : "",
    record.status,
  ].map(csvCell).join(",")),
].join("\r\n");

const requireActiveFinancialStaff = async (viewer, session) => {
  const roles = ["COORDINATOR", "ADMINISTRATOR"];
  if (!roles.includes(viewer?.role)) throw httpError(403, "Financial records are available to Coordinators and Administrators only.");
  const query = User.findById(viewer.id).select("role accountStatus");
  if (session) query.session(session);
  const user = await query.lean();
  if (!user || !roles.includes(user.role) || user.accountStatus !== "ACTIVE") {
    throw httpError(403, "An active Coordinator or Administrator account is required.");
  }
  return user;
};

const enrichRecords = async (records, includeDetails = false) => {
  if (!records.length) return [];
  const requestQuery = ExtraHoursRequest.find({ _id: { $in: records.map((record) => record.extraHoursRequest) } })
    .select(includeDetails
        ? "student academicTerm requestedItems totalRequestedHours totalCost decisionStatus settlementStatus requestStatus settlementOption deferredCharge"
      : "student academicTerm")
    .populate("academicTerm", "academicYear season");
  if (includeDetails) requestQuery.populate({ path: "requestedItems.course", select: "code name" });
  const [students, requests] = await Promise.all([
    Student.find({ _id: { $in: records.map((record) => record.student) } })
      .select("studentId user major studentType")
      .populate("user", "fullName email").lean(),
    requestQuery.lean(),
  ]);
  const studentMap = new Map(students.map((student) => [String(student._id), student]));
  const requestMap = new Map(requests.map((request) => [String(request._id), request]));
  return records.map((record) => {
    const student = studentMap.get(String(record.student));
    const related = requestMap.get(String(record.extraHoursRequest));
    const request = related && String(related.student) === String(record.student) ? related : null;
    return {
      id: String(record._id),
      paymentRequestId: record.paymentRequestId || `EHP-${String(record._id)}`,
      student: student ? { studentId: student.studentId, fullName: student.user?.fullName || "Unavailable",
        ...(includeDetails ? { email: student.user?.email || null, major: student.major } : {}) } : null,
      requestId: String(record.extraHoursRequest),
      academicTerm: request?.academicTerm ? { academicYear: request.academicTerm.academicYear, season: request.academicTerm.season } : null,
      recordType: record.recordType, amount: record.amount,
      settlementOption: record.settlementOption, status: record.status,
      transactionReference: record.transactionReference || null,
      deferredChargeReference: record.deferredChargeReference || null,
      relevantDate: record.relevantDate,
      ...(includeDetails ? {
        createdAt: record.createdAt || null, updatedAt: record.updatedAt || null,
        reversalReason: record.reversalReason || null,
        request: request ? {
          requestStatus: request.requestStatus, decisionStatus: request.decisionStatus, settlementStatus: request.settlementStatus,
          totalRequestedHours: request.totalRequestedHours, totalCost: request.totalCost,
          items: (request.requestedItems || []).map((item) => ({
            code: item.course?.code || "Unavailable", name: item.course?.name || "",
            requestedHours: item.requestedHours, pricePerHour: item.pricePerHour, subtotal: item.subtotal,
          })),
        } : null,
      } : {}),
    };
  });
};

const listFinancialRecords = async (viewer, filters) => {
  await requireActiveFinancialStaff(viewer);
  const query = await buildFinancialRecordQuery(filters);
  const { page, pageSize } = filters;
  const [records, total] = await Promise.all([
    FinancialRecord.find(query).sort({ relevantDate: -1, _id: -1 }).skip((page - 1) * pageSize).limit(pageSize).lean(),
    FinancialRecord.countDocuments(query),
  ]);
  return { records: await enrichRecords(records), total, page, pageSize, totalPages: Math.ceil(total / pageSize) };
};

const getFinancialAdjustmentCounts = async (viewer) => {
  const user = await requireActiveFinancialStaff(viewer);
  if (user.role !== "ADMINISTRATOR") throw httpError(403, "This overview requires an active Administrator.");
  const candidates = await FinancialRecord.find({ $or: [
    { recordType: "CHARGE", status: "PAID", settlementOption: { $in: ["WALLET", "GATEWAY"] } },
    { recordType: "DEFERRED_CHARGE", status: "OUTSTANDING", settlementOption: "DEFERRED" },
  ] }).select("recordType status settlementOption amount student extraHoursRequest deferredChargeReference").lean();
  const linkedDeferredCharges = candidates.filter((record) => record.recordType === "DEFERRED_CHARGE" && record.deferredChargeReference);
  const [requests, students, adjustments, installments] = await Promise.all([
    ExtraHoursRequest.find({ _id: { $in: candidates.map(({ extraHoursRequest }) => extraHoursRequest) } })
      .select("student totalCost settlementStatus settlementOption deferredCharge").lean(),
    Student.find({ _id: { $in: candidates.map(({ student }) => student) }, studentType: "ADVISING" }).distinct("_id"),
    FinancialRecord.find({ reversedFrom: { $in: candidates.map(({ _id }) => _id) }, recordType: { $in: ["REFUND", "REVERSAL"] } })
      .distinct("reversedFrom"),
    linkedDeferredCharges.length ? Installment.find({
      "deferredCharges.financialRecord": { $in: linkedDeferredCharges.map(({ _id }) => _id) },
    }).select("student reference deferredCharges.financialRecord").lean() : [],
  ]);
  const requestsById = new Map(requests.map((request) => [String(request._id), request]));
  const advisingStudents = new Set(students.map(String));
  const adjustedRecords = new Set(adjustments.map(String));
  const linkedInstallments = new Set(installments.flatMap(({ student, reference, deferredCharges }) =>
    deferredCharges.map(({ financialRecord }) => `${student}|${reference}|${financialRecord}`)));
  const counts = { refunds: 0, deferredCancellations: 0 };
  for (const record of candidates) {
    if (!advisingStudents.has(String(record.student)) || adjustedRecords.has(String(record._id))) continue;
    const [action] = availableFinancialActions(record, requestsById.get(String(record.extraHoursRequest)));
    const canCancel = action === "CANCEL_DEFERRED" && (!record.deferredChargeReference ||
      linkedInstallments.has(`${record.student}|${record.deferredChargeReference}|${record._id}`));
    if (action === "REFUND") counts.refunds += 1;
    if (canCancel) counts.deferredCancellations += 1;
  }
  return counts;
};

const exportFinancialRecords = async (viewer, filters) => {
  await requireActiveFinancialStaff(viewer);
  const queryFilters = Object.fromEntries(FILTER_FIELDS.filter((field) => filters[field] !== undefined)
    .map((field) => [field, filters[field]]));
  const query = await buildFinancialRecordQuery(queryFilters);
  const records = await FinancialRecord.find(query).sort({ relevantDate: -1, _id: -1 }).lean();
  const enriched = await enrichRecords(records);
  return toFinancialRecordCsv(enriched);
};

const getFinancialRecord = async (viewer, recordId) => {
  await requireActiveFinancialStaff(viewer);
  const record = await FinancialRecord.findById(recordId).lean();
  if (!record) throw httpError(404, "Financial record not found.");
  const [result] = await enrichRecords([record], true);
  const [creator, reversedFrom, adjustments, request] = await Promise.all([
    record.createdBy ? User.findById(record.createdBy).select("fullName").lean() : null,
    record.reversedFrom ? FinancialRecord.findById(record.reversedFrom).select("recordType amount status").lean() : null,
    FinancialRecord.find({ reversedFrom: record._id }).select("recordType amount status settlementOption relevantDate reversalReason createdBy")
      .populate("createdBy", "fullName").sort({ relevantDate: -1, _id: -1 }).lean(),
    ExtraHoursRequest.findById(record.extraHoursRequest).lean(),
  ]);
  return { ...result, availableActions: adjustments.length ? [] : availableFinancialActions(record, request),
    adjustments: adjustments.map((entry) => ({ id: String(entry._id), recordType: entry.recordType,
      amount: entry.amount, status: entry.status, settlementOption: entry.settlementOption,
      date: entry.relevantDate, reason: entry.reversalReason || null, createdBy: entry.createdBy?.fullName || null })),
    createdBy: creator?.fullName || null,
    reversedFrom: reversedFrom ? { id: String(reversedFrom._id), recordType: reversedFrom.recordType,
      amount: reversedFrom.amount, status: reversedFrom.status } : null };
};

module.exports = {
  listFinancialRecords,
  getFinancialAdjustmentCounts,
  exportFinancialRecords,
  getFinancialRecord,
  startOfCairoDay,
  requireActiveFinancialStaff,
  toFinancialRecordCsv,
};
