// Adds genuine saved-record summaries/audit events only. Does not edit users,
// schedules, offerings, capacities, financial records or existing notifications.
require("dotenv").config();
const mongoose = require("mongoose");
const Notification = require("../src/models/Notification");
const { backfillAdminNotifications } = require("../src/services/adminNotificationService");
const User = require("../src/models/User");

(async () => {
  try {
    await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000 });
    await Notification.init();
    const admins = await User.find({ role: "ADMINISTRATOR", accountStatus: "ACTIVE" }).select("_id").lean();
    for (const admin of admins) {
      const before = await Notification.countDocuments({ recipient: admin._id, channels: "IN_APP" });
      await backfillAdminNotifications(admin._id);
      const after = await Notification.countDocuments({ recipient: admin._id, channels: "IN_APP" });
      console.log(`Administrator ${admin._id}: ${before} -> ${after} persistent notifications.`);
    }
    console.log(`Backfill complete for ${admins.length} active administrator(s). No academic or account records modified.`);
  } finally { await mongoose.disconnect(); }
})().catch((error) => { console.error("Backfill failed:", error.message); process.exitCode = 1; });
