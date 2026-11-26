require("dotenv").config();
const mongoose = require("mongoose");
const { cleanHistoricalAdminMessages } = require("../src/services/adminNotificationService");

(async () => {
  try {
    await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000 });
    const changed = await cleanHistoricalAdminMessages();
    console.log(`Updated ${changed} historical notification message(s). Dates and read states preserved.`);
  } finally { await mongoose.disconnect(); }
})().catch((error) => { console.error("Notification cleanup failed:", error.message); process.exitCode = 1; });
