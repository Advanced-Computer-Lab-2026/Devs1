require("dotenv").config();
//console.log("MONGODB_URI =", process.env.MONGODB_URI);

const dns = require("node:dns");
dns.setServers(["8.8.8.8", "1.1.1.1"]);

const express = require("express");
const cors = require("cors");
const connectDB = require("./config/database");
const mountApiRoutes = require("./routes");
const { startDeadlineReminderJob } = require("./services/advisingDeadlineReminderService");
const { startSwapDeadlineJob } = require("./services/swapDeadlineService");
const { startProbationWarningJob } = require("./services/probationWarningService");
const { startAdminNotificationJob } = require("./services/adminNotificationService");
const { receiveStripeWebhook } = require("./controllers/extraHoursStripePaymentController");
const app = express();


app.use(cors(require("./middleware/corsOptions")));
// Stripe signs the exact request bytes; parse this endpoint before express.json.
app.post("/api/webhooks/stripe", express.raw({ type: "application/json", limit: "1mb" }), receiveStripeWebhook);
// The limit is raised above the 100kb default so a full course catalogue CSV
// (requirement 128) can be uploaded. CSV is sent as a JSON string, so the body
// is slightly larger than the file itself.
app.use(express.json({ limit: "5mb" }));
mountApiRoutes(app);

const PORT = process.env.PORT || 5000;

const startServer = async () => {
  await connectDB();
  startAdminNotificationJob();
  // Requirement 121: hourly advising-deadline reminders for open schedules.
  startDeadlineReminderJob();
  // Requirement 118: send a warning after two completed probation semesters.
  startProbationWarningJob();
  startSwapDeadlineJob();

  app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
  });
};

startServer().catch((error) => {
  console.error("Server startup failed:", error.message);
  process.exitCode = 1;
});
