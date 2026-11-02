/* eslint-disable no-console */
// A separate "server instance" for the Requirement 121 suite: connects to the
// given MongoDB address, waits for the shared start signal, sends due reminders
// once and prints the totals as JSON. Usage: node reminderInstance.js <uri> <startAtMs>
const mongoose = require("mongoose");
const { sendDueDeadlineReminders } = require("../../../src/services/advisingDeadlineReminderService");

(async () => {
  const [uri, startAt] = process.argv.slice(2);
  await mongoose.connect(uri);
  const wait = Number(startAt) - Date.now();
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  const totals = await sendDueDeadlineReminders();
  console.log(JSON.stringify(totals));
  await mongoose.disconnect();
})().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
