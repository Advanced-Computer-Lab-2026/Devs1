require("dotenv").config();
//console.log("MONGODB_URI =", process.env.MONGODB_URI);

const dns = require("dns");
dns.setServers(["8.8.8.8", "1.1.1.1"]); //bypasses any dns blocking to be able to connect to the mongo database
const express = require("express");
const cors = require("cors");
const connectDB = require("./config/database");
const mountApiRoutes = require("./routes");
const { startDeadlineReminderJob } = require("./services/advisingDeadlineReminderService");
const { startProbationWarningJob } = require("./services/probationWarningService");
const app = express();


app.use(cors());
// The limit is raised above the 100kb default so a full course catalogue CSV
// (requirement 128) can be uploaded. CSV is sent as a JSON string, so the body
// is slightly larger than the file itself.
app.use(express.json({ limit: "5mb" }));
mountApiRoutes(app);

const PORT = process.env.PORT || 5000;

const startServer = async () => {
  await connectDB();
  // Requirement 121: hourly advising-deadline reminders for open schedules.
  startDeadlineReminderJob();
  // Requirement 118: send a warning after two completed probation semesters.
  startProbationWarningJob();

  app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
  });
};

startServer().catch((error) => {
  console.error("Server startup failed:", error.message);
  process.exitCode = 1;
});
