// Backfill and de-duplicate per-financial-record payment request IDs.
// Run from server: node scripts/seeds/repairExtraHoursPaymentRequestIds.js [--apply]
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const mongoose = require("mongoose");
const FinancialRecord = require("../../src/models/FinancialRecord");

const makeId = (reserved) => {
  let id;
  do { id = `EHP-${randomUUID()}`; } while (reserved.has(id));
  reserved.add(id);
  return id;
};

const planRepairs = async () => {
  const records = await FinancialRecord.find({})
    .select("paymentRequestId createdAt").sort({ createdAt: 1, _id: 1 }).lean();
  const reserved = new Set(records.map((record) => record.paymentRequestId).filter(Boolean));
  const seen = new Set();
  const repairs = [];
  for (const record of records) {
    const current = typeof record.paymentRequestId === "string" ? record.paymentRequestId.trim() : "";
    if (!current || seen.has(current)) {
      const paymentRequestId = makeId(reserved);
      repairs.push({ recordId: String(record._id), oldId: current || null, paymentRequestId });
      seen.add(paymentRequestId);
    } else {
      seen.add(current);
    }
  }
  return repairs;
};

const ensureUniqueIndex = async () => {
  const collection = FinancialRecord.collection;
  const key = { paymentRequestId: 1 };
  const indexes = await collection.indexes();
  const existing = indexes.find((index) => JSON.stringify(index.key) === JSON.stringify(key));
  if (existing?.unique && existing.partialFilterExpression?.paymentRequestId?.$type === "string") return false;
  if (existing && existing.name !== "_id_") await collection.dropIndex(existing.name);
  await collection.createIndex(key, {
    name: "uniq_financial_payment_request_id",
    unique: true,
    partialFilterExpression: { paymentRequestId: { $type: "string" } },
  });
  return true;
};

const repairExtraHoursPaymentRequestIds = async ({ apply = false } = {}) => {
  if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI is missing from server/.env.");
  const databaseName = new URL(process.env.MONGODB_URI).pathname.replace(/^\//, "");
  if (databaseName !== "devs1") throw new Error(`Refusing database ${databaseName || "(unknown)"}; this repair is scoped to devs1.`);
  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000, autoIndex: false });
  if (mongoose.connection.name !== "devs1") throw new Error("Refusing unexpected database connection.");

  const repairs = await planRepairs();
  console.log(`Found ${repairs.length} missing or duplicate payment request IDs.`);
  for (const repair of repairs) console.log(JSON.stringify(repair));
  if (!apply) {
    console.log("Dry run only. Re-run with --apply to repair IDs and create the unique index.");
    return { repairs: repairs.length, applied: false };
  }

  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      for (const repair of repairs) {
        const result = await FinancialRecord.updateOne(
          { _id: repair.recordId },
          { $set: { paymentRequestId: repair.paymentRequestId } },
          { session, runValidators: true }
        );
        if (result.matchedCount !== 1) throw new Error(`Financial record ${repair.recordId} changed during repair.`);
      }
    });
  } finally {
    await session.endSession();
  }

  const indexCreated = await ensureUniqueIndex();
  console.log(`Applied repairs. Unique index created: ${indexCreated}.`);
  return { repairs: repairs.length, applied: true };
};

if (require.main === module) {
  require("dotenv").config({ path: path.resolve(__dirname, "../../.env"), quiet: true });
  require("node:dns").setServers(["8.8.8.8", "1.1.1.1"]);
  const args = process.argv.slice(2);
  if (args.length > 1 || (args.length === 1 && args[0] !== "--apply")) {
    console.error("Usage: node scripts/seeds/repairExtraHoursPaymentRequestIds.js [--apply]");
    process.exitCode = 1;
  } else {
    repairExtraHoursPaymentRequestIds({ apply: args.includes("--apply") })
      .catch((error) => { console.error(`Payment request ID repair failed: ${error.message}`); process.exitCode = 1; })
      .finally(() => mongoose.disconnect());
  }
}

module.exports = { repairExtraHoursPaymentRequestIds };
