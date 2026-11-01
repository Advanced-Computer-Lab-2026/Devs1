// No third-party sandbox is configured in this project yet. Fail closed rather
// than treating a student request as proof that a gateway payment succeeded.
const createSandboxCharge = async () => ({ status: "UNAVAILABLE" });

module.exports = { createSandboxCharge };
