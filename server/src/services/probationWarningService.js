const AcademicRecord = require("../models/AcademicRecord");
const AcademicTerm = require("../models/AcademicTerm");
const Notification = require("../models/Notification");
const Student = require("../models/Student");
const User = require("../models/User");
const { GRADE_POINTS, calculateGpa, standingForGpa } = require("./gpaService");
const { sendProbationWarningEmail } = require("./emailService");
const { randomUUID } = require("node:crypto");

const WARNING_TYPE = "PROBATION_WARNING_EMAIL";
const SENT_WARNING_TYPE = "PROBATION_WARNING_EMAIL_SENT";
const IN_APP_WARNING_TYPE = "PROBATION_WARNING";
const emailsEnabled = () => process.env.PROBATION_WARNING_EMAIL_ENABLED === "true";
const SENT_WARNING_MESSAGE = "A warning email regarding your academic standing has been sent to your GUC email address. Please check your inbox and contact your academic advisor for guidance.";
const HOUR = 60 * 60 * 1000;
const EMAIL_LOCK_MS = 10 * 60 * 1000;
const EMAIL_RETRY_MS = HOUR;
const SEASON_ORDER = { WINTER: 0, SPRING: 1, SUMMER: 2 };

const compareTerms = (left, right) => {
  if (left.academicYear !== right.academicYear) return left.academicYear < right.academicYear ? -1 : 1;
  return SEASON_ORDER[left.season] - SEASON_ORDER[right.season];
};

const termLabel = (term) => `${term.season.charAt(0)}${term.season.slice(1).toLowerCase()} ${term.academicYear}`;

const warningMessage = (studentName, firstTerm, secondTerm) =>
  `Dear ${studentName || "student"}, you have remained on academic probation for two consecutive semesters ` +
  `(${termLabel(firstTerm)} and ${termLabel(secondTerm)}). If you do not leave probation in the following semester, ` +
  "you may be exposed to termination from the university. Please contact your academic advisor for guidance.";

const deliveryKey = (studentId, secondTermId, recipientId) =>
  `${WARNING_TYPE}|Student:${studentId}|AcademicTerm:${secondTermId}|recipient:${recipientId}`;

const findWarningEvents = async (now, { userId, onLogin = false } = {}) => {
  const [allTerms, students] = await Promise.all([
    AcademicTerm.find({}).select("academicYear season termEndDate").lean(),
    Student.find({ studentType: "ADVISING", enrollmentStatus: "ACTIVE",
      ...(userId ? { user: userId } : {}),
      ...(onLogin ? { academicStanding: "PROBATION" } : {}),
    }).select("studentId user").lean(),
  ]);
  const orderedTerms = [...allTerms].sort(compareTerms);
  const terms = orderedTerms.filter((term) => term.termEndDate <= now);
  if (!terms.length || !students.length) return [];

  const users = await User.find({
    _id: { $in: students.map((student) => student.user) }, role: "STUDENT", accountStatus: "ACTIVE",
  }).select("_id fullName email").lean();
  const userById = new Map(users.map((user) => [String(user._id), user]));
  const eligibleStudents = students.filter((student) => {
    const user = userById.get(String(student.user));
    return user?.email?.endsWith("@student.guc.edu.eg");
  });
  if (!eligibleStudents.length) return [];

  const termById = new Map(terms.map((term) => [String(term._id), term]));
  const records = await AcademicRecord.find({
    student: { $in: eligibleStudents.map((student) => student._id) },
    academicTerm: { $in: terms.map((term) => term._id) },
    status: { $ne: "CURRENT" },
  }).select("student course academicTerm grade creditHours attemptType status").lean();

  const recordsByStudent = new Map();
  for (const record of records) {
    const studentId = String(record.student);
    const termId = String(record.academicTerm);
    if (!termById.has(termId)) continue;
    if (!recordsByStudent.has(studentId)) recordsByStudent.set(studentId, new Map());
    const byTerm = recordsByStudent.get(studentId);
    if (!byTerm.has(termId)) byTerm.set(termId, []);
    byTerm.get(termId).push(record);
  }

  const termIndexById = new Map(orderedTerms.map((term, index) => [String(term._id), index]));
  const events = [];
  for (const student of eligibleStudents) {
    const user = userById.get(String(student.user));
    const recordsByTerm = recordsByStudent.get(String(student._id));
    if (!recordsByTerm) continue;

    const cumulativeAttempts = [];
    let consecutiveProbationTerms = 0;
    let previousProbationTerm = null;
    let latestLoginEvent = null;
    for (const term of orderedTerms) {
      const termRecords = recordsByTerm.get(String(term._id)) || [];
      const hasGradedResult = termRecords.some((record) => Object.hasOwn(GRADE_POINTS, record.grade));
      if (!hasGradedResult) continue;

      cumulativeAttempts.push(...termRecords.map((record) => ({
        courseKey: String(record.course),
        grade: record.grade,
        creditHours: record.creditHours,
        academicYear: term.academicYear,
        season: term.season,
        attemptType: record.attemptType,
      })));

      const gpa = calculateGpa(cumulativeAttempts);
      if (standingForGpa(gpa) === "PROBATION") {
        consecutiveProbationTerms += 1;
        if (consecutiveProbationTerms === 2 || (onLogin && consecutiveProbationTerms > 2)) {
          const nextTermIndex = termIndexById.get(String(term._id)) + 1;
          const event = {
            student,
            user,
            firstTerm: previousProbationTerm,
            secondTerm: term,
            followingTerm: orderedTerms[nextTermIndex] || null,
            message: warningMessage(user.fullName, previousProbationTerm, term),
          };
          if (onLogin) latestLoginEvent = event;
          else events.push(event);
        }
        previousProbationTerm = term;
      } else {
        consecutiveProbationTerms = 0;
        previousProbationTerm = null;
      }
    }
    if (onLogin && consecutiveProbationTerms >= 2 && latestLoginEvent) events.push(latestLoginEvent);
  }
  // Keep the warning timely: if the following academic term has already ended,
  // the student has passed the period the email is meant to warn about.
  return onLogin ? events : events.filter((event) => !event.followingTerm || event.followingTerm.termEndDate > now);
};

const queueWarning = async (event, loginId) => {
  const key = deliveryKey(event.student._id, event.secondTerm._id, event.user._id) + (loginId ? `|Login:${loginId}` : "");
  try {
    return await Notification.create({
      recipient: event.user._id,
      type: WARNING_TYPE,
      title: "Academic probation warning",
      message: event.message,
      channels: ["EMAIL"],
      emailDeliveryStatus: "PENDING",
      relatedEntity: { entityType: "AcademicTerm", entityId: event.secondTerm._id },
      dedupeKey: key,
    });
  } catch (error) {
    if (error.code === 11000) return false;
    throw error;
  }
};

const claimPendingEmail = (now, notificationId) => Notification.findOneAndUpdate(
  {
    type: WARNING_TYPE,
    ...(notificationId ? { _id: notificationId } : {}),
    $or: [
      { emailDeliveryStatus: "PENDING" },
      { emailDeliveryStatus: "FAILED", emailDeliveryRetryAt: { $lte: now } },
      { emailDeliveryStatus: "SENDING", emailDeliveryLockExpiresAt: { $lte: now } },
    ],
  },
  {
    $set: { emailDeliveryStatus: "SENDING", emailDeliveryLockExpiresAt: new Date(now.getTime() + EMAIL_LOCK_MS) },
    $unset: { emailDeliveryRetryAt: 1 },
    $inc: { emailDeliveryAttempts: 1 },
  },
  { returnDocument: "after", sort: { createdAt: 1, _id: 1 }, runValidators: true }
);

const sendPendingEmails = async ({ now, emailSender, logger, notificationId }) => {
  const totals = { sent: 0, failed: 0 };
  while (true) {
    const notification = await claimPendingEmail(now, notificationId);
    if (!notification) break;
    try {
      const recipient = await User.findOne({ _id: notification.recipient, role: "STUDENT", accountStatus: "ACTIVE" })
        .select("email").lean();
      logger.log("Academic probation warning (server copy)", {
        warningId: String(notification._id),
        recipient: recipient?.email || String(notification.recipient),
        message: notification.message,
      });
      if (!recipient?.email?.endsWith("@student.guc.edu.eg")) {
        throw new Error("The active student's GUC email address is unavailable.");
      }
      await emailSender(recipient.email, notification.message);
      await Notification.findOneAndUpdate(
        { dedupeKey: `${SENT_WARNING_TYPE}|Email:${notification._id}` },
        { $setOnInsert: {
          recipient: notification.recipient,
          type: SENT_WARNING_TYPE,
          title: "Academic standing warning",
          message: SENT_WARNING_MESSAGE,
          channels: ["IN_APP"],
          relatedEntity: notification.relatedEntity,
        } },
        { upsert: true, returnDocument: "after", runValidators: true }
      );
      await Notification.updateOne(
        { _id: notification._id, emailDeliveryStatus: "SENDING" },
        { $set: { emailDeliveryStatus: "SENT", emailSentAt: new Date() }, $unset: { emailDeliveryLockExpiresAt: 1 } },
        { runValidators: true }
      );
      totals.sent += 1;
    } catch (error) {
      await Notification.updateOne(
        { _id: notification._id, emailDeliveryStatus: "SENDING" },
        {
          $set: { emailDeliveryStatus: "FAILED", emailDeliveryRetryAt: new Date(now.getTime() + EMAIL_RETRY_MS) },
          $unset: { emailDeliveryLockExpiresAt: 1 },
        },
        { runValidators: true }
      );
      totals.failed += 1;
      logger.error("Probation warning email delivery failed:", error.message);
    }
  }
  return totals;
};

const sendDueProbationWarnings = async ({ now = new Date(), emailSender = sendProbationWarningEmail, logger = console } = {}) => {
  if (!emailsEnabled()) return { eligibleWarnings: 0, sent: 0, failed: 0 };
  await Notification.createIndexes();
  const events = await findWarningEvents(now);
  for (const event of events) await queueWarning(event);
  const delivery = await sendPendingEmails({ now, emailSender, logger });
  return { eligibleWarnings: events.length, ...delivery };
};

const sendLoginProbationWarning = async (userId, { now = new Date(), emailSender = sendProbationWarningEmail, logger = console } = {}) => {
  const events = await findWarningEvents(now, { userId, onLogin: true });
  if (!events.length) return { eligibleWarnings: 0, sent: 0, failed: 0 };
  if (!emailsEnabled()) {
    const event = events[0];
    const notice = await Notification.create({
      recipient: event.user._id,
      type: IN_APP_WARNING_TYPE,
      title: "Academic standing warning",
      message: event.message,
      channels: ["IN_APP"],
      relatedEntity: { entityType: "AcademicTerm", entityId: event.secondTerm._id },
    });
    return { eligibleWarnings: 1, sent: 0, failed: 0,
      notification: { id: String(notice._id), title: notice.title, message: notice.message },
    };
  }
  // Separate logins intentionally have separate outbox entries. The existing
  // atomic email claim still prevents two workers sending the same entry.
  const notification = await queueWarning(events[0], randomUUID());
  if (!notification) return { eligibleWarnings: 1, sent: 0, failed: 0 };
  const delivery = await sendPendingEmails({ now, emailSender, logger, notificationId: notification._id });
  const confirmation = await Notification.findOne({
    recipient: userId, dedupeKey: `${SENT_WARNING_TYPE}|Email:${notification._id}`, channels: "IN_APP",
  }).select("title message").lean();
  return { eligibleWarnings: 1, ...delivery,
    ...(confirmation ? { notification: { id: String(confirmation._id), title: confirmation.title, message: confirmation.message } } : {}),
  };
};

const startProbationWarningJob = ({ intervalMs = HOUR, logger = console, emailSender = sendProbationWarningEmail } = {}) => {
  let running = false;
  const run = async () => {
    if (running) return null;
    running = true;
    try {
      const totals = await sendDueProbationWarnings({ emailSender, logger });
      if (totals.sent || totals.failed) {
        logger.log(`Probation warning emails: ${totals.sent} sent, ${totals.failed} failed.`);
      }
      return totals;
    } catch (error) {
      logger.error("Probation warning job failed:", error.message);
      return null;
    } finally {
      running = false;
    }
  };
  const firstRun = run();
  const timer = setInterval(run, intervalMs);
  if (timer.unref) timer.unref();
  return { stop: () => clearInterval(timer), runNow: run, firstRun };
};

module.exports = { WARNING_TYPE, deliveryKey, warningMessage, sendDueProbationWarnings, startProbationWarningJob, sendLoginProbationWarning };
