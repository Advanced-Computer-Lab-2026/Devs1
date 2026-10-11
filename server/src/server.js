require("dotenv").config();
//console.log("MONGODB_URI =", process.env.MONGODB_URI);

const dns = require("dns");
dns.setServers(["8.8.8.8", "1.1.1.1"]); //bypasses any dns blocking to be able to connect to the mongo database
const express = require("express");
const cors = require("cors");
const connectDB = require("./config/database");
const authRoutes = require("./routes/authRoutes");
const catalogueRoutes = require("./routes/catalogueRoutes");
const courseOfferingRoutes = require("./routes/courseOfferingRoutes");
const academicTermRoutes = require("./routes/academicTermRoutes");
const courseRoutes = require("./routes/courseRoutes");
const advisingStudentRoutes = require("./routes/advisingStudentRoutes");
const coordinatorRoutes = require("./routes/coordinatorRoutes");
const scheduleRoutes = require("./routes/scheduleRoutes");
const standardScheduleRoutes = require("./routes/standardScheduleRoutes");
const profileRoutes = require("./routes/profileRoutes");
const notificationRoutes = require("./routes/notificationRoutes");
const app = express();


app.use(cors());
// The limit is raised above the 100kb default so a full course catalogue CSV
// (requirement 128) can be uploaded. CSV is sent as a JSON string, so the body
// is slightly larger than the file itself.
app.use(express.json({ limit: "5mb" }));
app.use("/api/auth", authRoutes);
app.use("/api/catalogue", catalogueRoutes);
app.use("/api/course-offerings", courseOfferingRoutes);
app.use("/api/academic-terms", academicTermRoutes);
app.use("/api/courses", courseRoutes);
app.use("/api/advising-students", advisingStudentRoutes);
app.use("/api/coordinator", coordinatorRoutes);
app.use("/api/schedules", scheduleRoutes);
app.use("/api/standard-schedules", standardScheduleRoutes);
app.use("/api/profile", profileRoutes);
app.use("/api/notifications", notificationRoutes);

const PORT = process.env.PORT || 5000;

const startServer = async () => {
  await connectDB();

  app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
  });
};

startServer().catch((error) => {
  console.error("Server startup failed:", error.message);
  process.exitCode = 1;
});
