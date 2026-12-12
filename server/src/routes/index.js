const authRoutes = require("./authRoutes");
const catalogueRoutes = require("./catalogueRoutes");
const courseOfferingRoutes = require("./courseOfferingRoutes");
const academicTermRoutes = require("./academicTermRoutes");
const courseRoutes = require("./courseRoutes");
const advisingStudentRoutes = require("./advisingStudentRoutes");
const coordinatorRoutes = require("./coordinatorRoutes");
const scheduleRoutes = require("./scheduleRoutes");
const standardScheduleRoutes = require("./standardScheduleRoutes");
const profileRoutes = require("./profileRoutes");
const notificationRoutes = require("./notificationRoutes");
const financialRecordRoutes = require("./financialRecordRoutes");
const bachelorProjectRoutes = require("./bachelorProjectRoutes");
const bachelorOfferingRoutes = require("./bachelorOfferingRoutes");
const slotChangeRoutes = require("./slotChangeRoutes");
const scheduleActivityRoutes = require("./scheduleActivityRoutes");
const studentEventRoutes = require("./studentEventRoutes");
const cvDraftRoutes = require("./cvDraftRoutes");

const apiRoutes = [
  ["/api/rooms", require("./roomRoutes")],
  ["/api/room-reservations", require("./roomReservationRoutes")],
  ["/api/room-closures", require("./roomClosureRoutes")],
  ["/api/planner", require("./plannerRoutes")],
  ["/api/schedule-activities", scheduleActivityRoutes],
  ["/api/cv-drafts", cvDraftRoutes],
  ["/api/calendar", require("./calendarRoutes")],
  ["/api/events", studentEventRoutes],
  ["/api/slot-change-requests", slotChangeRoutes],
  ["/api/financial-records", financialRecordRoutes],
  ["/api/auth", authRoutes],
  ["/api/catalogue", catalogueRoutes],
  ["/api/course-offerings", courseOfferingRoutes],
  ["/api/academic-terms", academicTermRoutes],
  ["/api/courses", courseRoutes],
  ["/api/advising-students", advisingStudentRoutes],
  ["/api/coordinator", coordinatorRoutes],
  ["/api/schedules", scheduleRoutes],
  ["/api/standard-schedules", standardScheduleRoutes],
  ["/api/profile", profileRoutes],
  ["/api/notifications", notificationRoutes],
  ["/api/bachelor-projects", bachelorProjectRoutes],
  ["/api/bachelor-offerings", bachelorOfferingRoutes],
  ["/api/demand-oracle", require("./demandOracleRoutes")],
];

const mountApiRoutes = (app) => {
  apiRoutes.forEach(([path, router]) => app.use(path, router));
};

module.exports = mountApiRoutes;
