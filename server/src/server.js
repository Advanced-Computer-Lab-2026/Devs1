require("dotenv").config();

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
const app = express();

app.use(cors());
app.use(express.json());
app.use("/api/auth", authRoutes);
app.use("/api/catalogue", catalogueRoutes);
app.use("/api/course-offerings", courseOfferingRoutes);
app.use("/api/academic-terms", academicTermRoutes);
app.use("/api/courses", courseRoutes);


const PORT = process.env.PORT || 5000;

const startServer = async () => {
  await connectDB();

  app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
  });
};

startServer();
