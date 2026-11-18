const AcademicTerm = require("../models/AcademicTerm");
const Schedule = require("../models/Schedule");
const Student = require("../models/Student");
const AdvisorAssignment = require("../models/AdvisorAssignment");
const User = require("../models/User");
const Notification = require("../models/Notification");
const { deriveWorkflow } = require("./advisingStudentService");

// Requirement 121: Advisors and Coordinators are reminded before the advising
// deadline about advising schedules that are still open (not processed).
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
// Reminder rounds, checked from the most urgent. Each round is sent once.
const REMINDER_WINDOWS = [
  { daysBefore: 1, type: "ADVISING_DEADLINE_REMINDER_1_DAY", label: "1 day" },
  { daysBefore: 3, type: "ADVISING_DEADLINE_REMINDER_3_DAYS", label: "3 days" },
];
const REMINDER_TYPES = REMINDER_WINDOWS.map((window) => window.type);

const formatDeadline = (date) => new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium", timeStyle: "short", hour12: true, timeZone: "Africa/Cairo",
}).format(new Date(date));
const termLabel = (term) => `${term.season.charAt(0)}${term.season.slice(1).toLowerCase()} ${term.academicYear}`;

// The most urgent round whose time has come. If the server was down for an
// earlier round, only the current one is sent, so nobody gets both at once.
const dueWindow = (deadline, now) => {
  const remaining = new Date(deadline).getTime() - now.getTime();
  if (remaining <= 0) return null;
  return REMINDER_WINDOWS.find((window) => remaining <= window.daysBefore * DAY) || null;
};

// One delivery = one reminder round, for one schedule (Advisor) or term
// (Coordinator summary), for one exact deadline, to one recipient. If the
// deadline is moved, the rounds for the new deadline are separate deliveries.
const deliveryKey = ({ window, entityType, entityId, deadline, recipient }) =>
  [window.type, `${entityType}:${entityId}`, `deadline:${new Date(deadline).toISOString()}`, `recipient:${recipient}`].join("|");

const DUPLICATE_KEY = 11000;

// Inserts the reminder. The unique index on dedupeKey makes MongoDB reject a
// second copy from any process at any time, which counts as "already sent".
const sendOnce = async ({ recipient, window, title, message, entityType, entityId, deadline }) => {
  try {
    await Notification.create({
      recipient,
      type: window.type,
      title,
      message,
      channels: ["IN_APP"],
      isRead: false,
      emailDeliveryStatus: "NOT_REQUIRED",
      relatedEntity: { entityType, entityId },
      dedupeKey: deliveryKey({ window, entityType, entityId, deadline, recipient }),
    });
    return true;
  } catch (error) {
    if (error.code === DUPLICATE_KEY) return false;
    throw error;
  }
};

// The once-only guarantee depends on the unique index, so make sure it exists
// before sending (idempotent). If it cannot be ensured, nothing is sent.
const ensureDeliveryIndex = () => Notification.createIndexes();

// Open advising schedules of active advising students in the term. Students
// without a schedule (not started) are not included.
const findOpenSchedules = async (term) => {
  const schedules = await Schedule.find({
    academicTerm: term._id,
    scheduleType: "ADVISING",
    status: { $ne: "PROCESSED" },
  }).lean();
  if (!schedules.length) return [];
  const students = await Student.find({
    _id: { $in: schedules.map((schedule) => schedule.student) },
    studentType: "ADVISING",
    enrollmentStatus: "ACTIVE",
  }).populate("user", "fullName accountStatus").lean();
  const studentById = new Map(students
    .filter((student) => student.user?.accountStatus === "ACTIVE")
    .map((student) => [String(student._id), student]));
  return schedules
    .filter((schedule) => studentById.has(String(schedule.student)))
    .map((schedule) => ({ schedule, student: studentById.get(String(schedule.student)) }))
    .sort((left, right) => left.student.studentId.localeCompare(right.student.studentId));
};

const describe = ({ schedule, student }) =>
  `${student.user.fullName} (${student.studentId}) · ${deriveWorkflow({ schedule }).label}`;

const remindTerm = async (term, now) => {
  const window = dueWindow(term.advisingDeadline, now);
  const sent = { advisor: 0, coordinator: 0 };
  if (!window) return sent;
  const open = await findOpenSchedules(term);
  if (!open.length) return sent;
  const deadline = formatDeadline(term.advisingDeadline);

  // Advisors: one reminder per open schedule of each actively assigned student.
  const assignments = await AdvisorAssignment.find({
    student: { $in: open.map((item) => item.student._id) },
    status: "ACTIVE",
  }).populate({ path: "advisor", select: "user advisingSystemStatus" }).lean();
  const advisorUserIds = assignments
    .filter((assignment) => assignment.advisor?.advisingSystemStatus === "ACTIVE")
    .map((assignment) => assignment.advisor.user);
  const activeAdvisorUsers = new Set((await User.find({
    _id: { $in: advisorUserIds }, role: "ADVISOR", accountStatus: "ACTIVE",
  }).select("_id").lean()).map((user) => String(user._id)));
  const assignmentByStudent = new Map(assignments.map((assignment) => [String(assignment.student), assignment]));

  for (const item of open) {
    const assignment = assignmentByStudent.get(String(item.student._id));
    const recipient = assignment?.advisor?.advisingSystemStatus === "ACTIVE" ? assignment.advisor.user : null;
    if (!recipient || !activeAdvisorUsers.has(String(recipient))) continue;
    const created = await sendOnce({
      recipient,
      window,
      title: `Advising deadline in ${window.label}`,
      message: `${describe(item)}. This schedule is still open and must be processed before the ` +
        `${termLabel(term)} advising deadline on ${deadline}.`,
      entityType: "Schedule",
      entityId: item.schedule._id,
      deadline: term.advisingDeadline,
    });
    if (created) sent.advisor += 1;
  }

  // Coordinators: one summary of every open schedule in the term.
  const coordinators = await User.find({ role: "COORDINATOR", accountStatus: "ACTIVE" }).select("_id").lean();
  const listed = open.slice(0, 20).map(describe).join("; ");
  const more = open.length > 20 ? `; and ${open.length - 20} more` : "";
  for (const coordinator of coordinators) {
    const created = await sendOnce({
      recipient: coordinator._id,
      window,
      title: `Advising deadline in ${window.label}: ${open.length} open schedule${open.length === 1 ? "" : "s"}`,
      message: `${open.length} advising schedule${open.length === 1 ? " is" : "s are"} still open before the ` +
        `${termLabel(term)} advising deadline on ${deadline}: ${listed}${more}.`,
      entityType: "AcademicTerm",
      entityId: term._id,
      deadline: term.advisingDeadline,
    });
    if (created) sent.coordinator += 1;
  }
  return sent;
};

// Sends every reminder that is due at `now`. Safe to run repeatedly.
const sendDueDeadlineReminders = async (now = new Date()) => {
  await ensureDeliveryIndex();
  const horizon = new Date(now.getTime() + Math.max(...REMINDER_WINDOWS.map((window) => window.daysBefore)) * DAY);
  const terms = await AcademicTerm.find({ advisingDeadline: { $gt: now, $lte: horizon } }).lean();
  const totals = { terms: terms.length, advisor: 0, coordinator: 0 };
  for (const term of terms) {
    const sent = await remindTerm(term, now);
    totals.advisor += sent.advisor;
    totals.coordinator += sent.coordinator;
  }
  return totals;
};

// Runs once at start-up and then every hour while the server is running. A run
// that is still in progress is not started again in this process (to save
// work); duplicates across restarts and server instances are prevented by the
// database's unique delivery key. A failed run is logged and retried next hour.
const startDeadlineReminderJob = ({ intervalMs = HOUR, logger = console } = {}) => {
  let running = false;
  const run = async () => {
    if (running) return null;
    running = true;
    try {
      const totals = await sendDueDeadlineReminders();
      if (totals.advisor || totals.coordinator) {
        logger.log(`Advising deadline reminders sent: ${totals.advisor} Advisor, ${totals.coordinator} Coordinator.`);
      }
      return totals;
    } catch (error) {
      logger.error("Advising deadline reminders failed:", error.message);
      return null;
    } finally {
      running = false;
    }
  };
  const first = run();
  const timer = setInterval(run, intervalMs);
  if (timer.unref) timer.unref();
  return { stop: () => clearInterval(timer), runNow: run, firstRun: first };
};

module.exports = {
  REMINDER_TYPES,
  REMINDER_WINDOWS,
  DAY,
  deliveryKey,
  formatDeadline,
  termLabel,
  sendDueDeadlineReminders,
  startDeadlineReminderJob,
};
