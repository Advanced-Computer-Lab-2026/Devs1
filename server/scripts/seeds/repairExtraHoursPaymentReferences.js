// Repair duplicate extra-hours payment references without changing payment state.
// Run from server: node scripts/seeds/repairExtraHoursPaymentReferences.js [--apply]
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const mongoose = require("mongoose");
const ExtraHoursRequest = require("../../src/models/ExtraHoursRequest");
const FinancialRecord = require("../../src/models/FinancialRecord");
const WalletTransaction = require("../../src/models/WalletTransaction");

const httpError = (message) => new Error(message);
const asId = (value) => String(value?._id || value);
const byDateThenId = (a, b, dateField) =>
  new Date(a[dateField] || 0) - new Date(b[dateField] || 0) || asId(a).localeCompare(asId(b));
const createReference = (reserved) => {
  let reference;
  do { reference = `GUC-EXTRA-HOURS-${randomUUID()}`; }
  while (reserved.has(reference));
  reserved.add(reference);
  return reference;
};

const ensureUniqueIndex = async (collection, key, name) => {
  const indexes = await collection.indexes();
  const sameKey = indexes.find((index) => JSON.stringify(index.key) === JSON.stringify(key));
  const options = {
    name,
    unique: true,
    partialFilterExpression: Object.fromEntries(Object.keys(key).map((field) => [field, { $type: "string" }])),
  };
  const alreadyCorrect = sameKey?.unique &&
    JSON.stringify(sameKey.partialFilterExpression) === JSON.stringify(options.partialFilterExpression);
  if (alreadyCorrect) return false;
  if (sameKey && sameKey.name !== "_id_") await collection.dropIndex(sameKey.name);
  await collection.createIndex(key, options);
  return true;
};

const buildRepairPlan = async () => {
  const [requests, records, walletTransactions] = await Promise.all([
    ExtraHoursRequest.find({ "paymentAttempts.transactionReference": { $type: "string" } })
      .select("paymentAttempts").lean(),
    FinancialRecord.find({ transactionReference: { $type: "string" } })
      .select("extraHoursRequest recordType amount transactionReference relevantDate createdAt").lean(),
    WalletTransaction.find({ reference: { $type: "string" } })
      .select("extraHoursRequest type amount reference transactionDate createdAt").lean(),
  ]);
  const reserved = new Set([
    ...requests.flatMap((request) => (request.paymentAttempts || []).map((attempt) => attempt.transactionReference).filter(Boolean)),
    ...records.map((record) => record.transactionReference).filter(Boolean),
    ...walletTransactions.map((transaction) => transaction.reference).filter(Boolean),
  ]);
  const occurrencesByReference = new Map();
  for (const request of requests) {
    (request.paymentAttempts || []).forEach((attempt, index) => {
      if (!attempt.transactionReference) return;
      const reference = attempt.transactionReference.trim();
      const occurrence = { request, attempt, index, reference };
      occurrencesByReference.set(reference, [...(occurrencesByReference.get(reference) || []), occurrence]);
    });
  }

  const requestUpdates = new Map();
  const recordUpdates = new Map();
  const walletUpdates = new Map();
  const repairs = [];
  const occurrenceComparator = (a, b) =>
    byDateThenId({ ...a.attempt, _id: `${asId(a.request)}:${a.index}` },
      { ...b.attempt, _id: `${asId(b.request)}:${b.index}` }, "attemptedAt");

  for (const [reference, occurrences] of occurrencesByReference) {
    occurrences.sort(occurrenceComparator);
    occurrences.forEach((occurrence, position) => {
      const uniqueReference = position === 0 ? reference : createReference(reserved);
      if (uniqueReference === reference) return;
      const requestId = asId(occurrence.request);
      requestUpdates.set(`${requestId}:${occurrence.index}`, { requestId, index: occurrence.index, reference: uniqueReference });
      repairs.push({ kind: "payment attempt", requestId, oldReference: reference, newReference: uniqueReference });
    });
  }

  // Keep successful charge records and wallet debits paired with their successful attempt.
  for (const request of requests) {
    const requestId = asId(request);
    const references = new Set((request.paymentAttempts || []).map((attempt) => attempt.transactionReference).filter(Boolean));
    for (const reference of references) {
      const attempts = (request.paymentAttempts || []).map((attempt, index) => ({
        attempt, index,
        reference: requestUpdates.get(`${requestId}:${index}`)?.reference || attempt.transactionReference?.trim(),
      })).filter((item) => item.attempt.transactionReference?.trim() === reference);
      const successful = attempts.filter((item) => item.attempt.status === "SUCCESS");
      const chargeRecords = records.filter((record) => asId(record.extraHoursRequest) === requestId &&
        record.recordType === "CHARGE" && record.transactionReference === reference)
        .sort((a, b) => byDateThenId(a, b, "relevantDate"));
      if (successful.length === 1 && chargeRecords.length === 1 && successful[0].reference !== reference) {
        recordUpdates.set(asId(chargeRecords[0]), successful[0].reference);
        repairs.push({ kind: "financial charge", recordId: asId(chargeRecords[0]), oldReference: reference, newReference: successful[0].reference });
      }

      const walletDebits = walletTransactions.filter((transaction) => asId(transaction.extraHoursRequest) === requestId &&
        transaction.type === "PAYMENT_DEBIT" && transaction.reference === reference)
        .sort((a, b) => byDateThenId(a, b, "transactionDate"));
      const walletAttempts = successful.filter((item) => item.attempt.method === "WALLET");
      if (walletAttempts.length === 1 && walletDebits.length === 1 && walletAttempts[0].reference !== reference) {
        walletUpdates.set(asId(walletDebits[0]), walletAttempts[0].reference);
        repairs.push({ kind: "wallet debit", transactionId: asId(walletDebits[0]), oldReference: reference, newReference: walletAttempts[0].reference });
      }
    }
  }

  // Repair remaining duplicate financial references, including historical adjustment records.
  const effectiveRecordReference = (record) => recordUpdates.get(asId(record)) || record.transactionReference;
  const recordGroups = new Map();
  for (const record of records) {
    const reference = effectiveRecordReference(record);
    recordGroups.set(reference, [...(recordGroups.get(reference) || []), record]);
  }
  for (const [reference, group] of recordGroups) {
    group.sort((a, b) => byDateThenId(a, b, "relevantDate"));
    for (const record of group.slice(1)) {
      const newReference = createReference(reserved);
      recordUpdates.set(asId(record), newReference);
      const walletType = record.recordType === "CHARGE" ? "PAYMENT_DEBIT"
        : record.recordType === "REFUND" ? "REFUND_CREDIT" : null;
      const walletCandidates = walletType ? walletTransactions.filter((transaction) =>
        asId(transaction.extraHoursRequest) === asId(record.extraHoursRequest) &&
        transaction.type === walletType && transaction.reference === record.transactionReference &&
        transaction.amount === record.amount && !walletUpdates.has(asId(transaction))) : [];
      if (walletCandidates.length === 1) walletUpdates.set(asId(walletCandidates[0]), newReference);
      repairs.push({ kind: "duplicate financial reference", recordId: asId(record), oldReference: reference, newReference });
    }
  }

  return { requestUpdates: [...requestUpdates.values()], recordUpdates, walletUpdates, repairs };
};

const applyRepairs = async (plan) => {
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const requestSets = new Map();
      for (const update of plan.requestUpdates) {
        const changes = requestSets.get(update.requestId) || {};
        changes[`paymentAttempts.${update.index}.transactionReference`] = update.reference;
        requestSets.set(update.requestId, changes);
      }
      for (const [requestId, fields] of requestSets) {
        const result = await ExtraHoursRequest.updateOne({ _id: requestId }, { $set: fields, $inc: { __v: 1 } }, { session });
        if (result.matchedCount !== 1) throw httpError(`Extra-hours request ${requestId} changed during repair.`);
      }
      for (const [recordId, transactionReference] of plan.recordUpdates) {
        const result = await FinancialRecord.updateOne({ _id: recordId }, { $set: { transactionReference } }, { session });
        if (result.matchedCount !== 1) throw httpError(`Financial record ${recordId} changed during repair.`);
      }
      for (const [transactionId, reference] of plan.walletUpdates) {
        const result = await WalletTransaction.updateOne({ _id: transactionId }, { $set: { reference } }, { session });
        if (result.matchedCount !== 1) throw httpError(`Wallet transaction ${transactionId} changed during repair.`);
      }
    });
  } finally {
    await session.endSession();
  }
};

const repairExtraHoursPaymentReferences = async ({ apply = false } = {}) => {
  if (!process.env.MONGODB_URI) throw httpError("MONGODB_URI is missing from server/.env.");
  const databaseName = new URL(process.env.MONGODB_URI).pathname.replace(/^\//, "");
  if (databaseName !== "devs1") throw httpError(`Refusing database ${databaseName || "(unknown)"}; this repair is scoped to devs1.`);

  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000, autoIndex: false });
  if (mongoose.connection.name !== "devs1") throw httpError("Refusing unexpected database connection.");
  const plan = await buildRepairPlan();
  console.log(`Found ${plan.repairs.length} payment-reference repairs.`);
  for (const repair of plan.repairs) console.log(JSON.stringify(repair));
  if (!apply) {
    console.log("Dry run only. Re-run with --apply to repair references and create unique indexes.");
    return { repairs: plan.repairs.length, applied: false };
  }

  await applyRepairs(plan);
  const requestIndexCreated = await ensureUniqueIndex(ExtraHoursRequest.collection,
    { "paymentAttempts.transactionReference": 1 }, "uniq_extra_hours_payment_attempt_reference");
  const financialIndexCreated = await ensureUniqueIndex(FinancialRecord.collection,
    { transactionReference: 1 }, "uniq_financial_transaction_reference");
  console.log(`Applied repairs. Created request index: ${requestIndexCreated}; financial index: ${financialIndexCreated}.`);
  return { repairs: plan.repairs.length, applied: true };
};

if (require.main === module) {
  require("dotenv").config({ path: path.resolve(__dirname, "../../.env"), quiet: true });
  require("node:dns").setServers(["8.8.8.8", "1.1.1.1"]);
  const args = process.argv.slice(2);
  if (args.length > 1 || (args.length === 1 && args[0] !== "--apply")) {
    console.error("Usage: node scripts/seeds/repairExtraHoursPaymentReferences.js [--apply]");
    process.exitCode = 1;
  } else {
    repairExtraHoursPaymentReferences({ apply: args.includes("--apply") })
      .catch((error) => { console.error(`Extra-hours payment-reference repair failed: ${error.message}`); process.exitCode = 1; })
      .finally(() => mongoose.disconnect());
  }
}

module.exports = { repairExtraHoursPaymentReferences };
