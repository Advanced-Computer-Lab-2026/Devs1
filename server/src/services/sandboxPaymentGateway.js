const { randomUUID } = require("crypto");

// The project uses a local gateway simulator. It accepts no payment credentials
// and returns a sandbox reference for the server-calculated amount only.
const createSandboxCharge = ({ amount }) => ({
  status: "SUCCESS",
  amount,
  transactionReference: `GUC-SANDBOX-${randomUUID()}`,
});

module.exports = { createSandboxCharge };
