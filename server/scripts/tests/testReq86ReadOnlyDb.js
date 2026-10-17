const assert = require("node:assert/strict");
const path = require("node:path");
const dotenv = require("dotenv");
const mongoose = require("mongoose");

dotenv.config({ path: path.resolve(__dirname, "../../../.env") });

const assertAll = (rows, predicate, description) => {
  assert.ok(rows.every(predicate), `A result did not match the ${description} filter.`);
};

const run = async () => {
  if (process.env.RUN_REQ86_READONLY_DB_TEST !== "1") {
    throw new Error("Set RUN_REQ86_READONLY_DB_TEST=1 to opt in to this read-only database check.");
  }
  const mongoUri = process.env.REQ86_MONGODB_URI || process.env.MONGODB_URI;
  if (!mongoUri) throw new Error("Provide REQ86_MONGODB_URI or MONGODB_URI for this read-only check.");

  // Prevent connection-time schema/index creation. This check performs reads only.
  mongoose.set("autoIndex", false);
  mongoose.set("autoCreate", false);

  try {
    await mongoose.connect(mongoUri, {
      serverSelectionTimeoutMS: 10000,
      connectTimeoutMS: 10000,
      autoIndex: false,
      autoCreate: false,
      readPreference: "secondaryPreferred",
    });
    assert.equal(mongoose.connection.name, "devs1", "Refusing to query an unexpected database.");

    const { getExtraHoursRequests } = require("../../src/services/coordinatorExtraHoursService");
    const User = require("../../src/models/User");
    const allRequests = await getExtraHoursRequests({});

    const decisionStatuses = new Set(["PENDING", "APPROVED", "REJECTED"]);
    const settlementStatuses = new Set([
      "NONE",
      "AWAITING_PAYMENT_CHOICE",
      "PAID",
      "DEFERRED_TO_NEXT_INSTALLMENT",
      "FAILED",
      "CANCELLED",
      "REFUNDED",
    ]);
    const settlementOptions = new Set(["NOT_SELECTED", "WALLET", "GATEWAY", "DEFERRED"]);
    allRequests.forEach((request) => {
      decisionStatuses.add(request.decisionStatus);
      settlementStatuses.add(request.settlementStatus);
      settlementOptions.add(request.settlementOption || "NOT_SELECTED");
    });

    for (const status of decisionStatuses) {
      const results = await getExtraHoursRequests({ decisionStatus: status });
      assertAll(results, (request) => request.decisionStatus === status, "decision status");
    }

    for (const status of settlementStatuses) {
      const results = await getExtraHoursRequests({ settlementStatus: status });
      assertAll(results, (request) => request.settlementStatus === status, "settlement status");
    }

    for (const option of settlementOptions) {
      const results = await getExtraHoursRequests({ settlementOption: option });
      assertAll(
        results,
        (request) => (request.settlementOption || "NOT_SELECTED") === option,
        "settlement option"
      );
    }

    const sampleAdvisorRequest = allRequests.find((request) => request.requestingAdvisor?.fullName);
    const sampleAdvisor = sampleAdvisorRequest?.requestingAdvisor || await User.findOne({ role: "ADVISOR" }).select("fullName").lean();
    if (sampleAdvisor?.fullName) {
      const search = sampleAdvisor.fullName.split(/\s+/)[0];
      const results = await getExtraHoursRequests({ requestingAdvisor: search });
      if (sampleAdvisorRequest) assert.ok(results.some((request) => request.id === sampleAdvisorRequest.id));
      assertAll(
        results,
        (request) => request.requestingAdvisor?.fullName.toLowerCase().includes(search.toLowerCase()) ||
          request.requestingAdvisor?.email.toLowerCase().includes(search.toLowerCase()),
        "requesting Advisor"
      );
      const combinedResults = await getExtraHoursRequests({
        requestingAdvisor: search,
        decisionStatus: "PENDING",
        settlementOption: "NOT_SELECTED",
        settlementStatus: "NONE",
      });
      assertAll(combinedResults, (request) => request.decisionStatus === "PENDING", "combined decision status");
      assertAll(combinedResults, (request) => request.settlementStatus === "NONE", "combined settlement status");
    }

    if (allRequests.length === 0) {
      console.log("The live database currently has no extra-hours request records; live queries ran for every supported decision/settlement value, but row matching was validated by the mocked tests.");
    }

    console.log(`Read-only Requirement 86 database check passed: ${allRequests.length} existing requests in ${mongoose.connection.name}.`);
  } finally {
    if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
  }
};

run().catch((error) => {
  console.error(`Read-only Requirement 86 database check failed: ${error.message}`);
  process.exitCode = 1;
});
