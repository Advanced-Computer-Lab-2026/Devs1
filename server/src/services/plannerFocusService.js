const mongoose = require("mongoose");
const { DateTime } = require("luxon");
const Session = require("../models/PlannerFocusSession");
const Task = require("../models/PlannerTask");
const ZONE = "Africa/Cairo";
const now = () => DateTime.now().toJSDate();
const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const taskDTO = task => task && ({ ...task, id: String(task._id), category: task.category ? String(task.category) : null, owner: undefined, requestId: undefined, __v: undefined });
const progress = (session, time) => {
  const spent = session.status === "RUNNING" ? Math.min(session.remainingMs, Math.max(0, time - new Date(session.runStartedAt))) : 0;
  return { remainingMs: session.remainingMs - spent, elapsedMs: session.elapsedMs + spent };
};
const settle = (session, time) => Object.assign(session, progress(session, time), { runStartedAt: null });
async function serialize(session, time = now(), knownTask) {
  if (!session) return null;
  const value = session.toObject ? session.toObject() : session;
  const task = knownTask === undefined ? await Task.findOne({ _id: value.task, owner: value.owner }).lean() : knownTask;
  return { id: String(value._id), taskId: String(value.task), taskTitle: value.taskTitle, task: taskDTO(task),
    status: value.status, durationMinutes: value.durationMinutes,
    workMinutes: value.workMinutes ?? value.durationMinutes, breakMinutes: value.breakMinutes ?? 0,
    totalBreakMinutes: value.totalBreakMinutes ?? null, breakCount: value.breakCount ?? null, ...progress(value, time),
    deadline: value.status === "RUNNING" ? new Date(new Date(value.runStartedAt).getTime() + value.remainingMs).toISOString() : null,
    createdAt: value.createdAt, endedAt: value.endedAt, outcome: value.outcome, revision: value.revision, serverNow: time.toISOString() };
}
async function expire(owner) {
  const active = await Session.findOne({ owner, open: true });
  const time = now();
  if (active?.status === "RUNNING" && progress(active, time).remainingMs === 0) {
    const endedAt = new Date(active.runStartedAt.getTime() + active.remainingMs);
    settle(active, time);
    await Session.updateOne({ _id: active._id, owner, revision: active.revision, status: "RUNNING" },
      { $set: { remainingMs: active.remainingMs, elapsedMs: active.elapsedMs, runStartedAt: null, status: "REVIEW", endedAt }, $inc: { revision: 1 } }, { runValidators: true });
  }
}
async function state(owner) {
  await expire(owner);
  const today = DateTime.now().setZone(ZONE).startOf("day");
  const [active, recent] = await Promise.all([
    Session.findOne({ owner, open: true }),
    Session.find({ owner, open: false, endedAt: { $gte: today.toJSDate(), $lt: today.plus({ days: 1 }).toJSDate() } }).sort({ endedAt: -1, _id: -1 }),
  ]);
  return { session: await serialize(active), recentSessions: await Promise.all(recent.map(item => serialize(item))) };
}
async function todayTasks(owner, page, date, all = false) {
  const today = date ? DateTime.fromISO(date, { zone: ZONE }).startOf("day") : DateTime.now().setZone(ZONE).startOf("day");
  if (!today.isValid) throw fail(400, "Choose a valid task date.");
  const filter = { owner, $or: [
    { scheduledDate: today.toISODate() },
    { scheduledDate: null, scheduledStart: { $gte: today.toJSDate(), $lt: today.plus({ days: 1 }).toJSDate() } },
  ] };
  const [tasks, total] = await Promise.all([
    Task.aggregate([{ $match: { ...filter, owner: new mongoose.Types.ObjectId(owner) } },
      { $set: { _untimed: { $cond: [{ $ifNull: ["$scheduledStart", false] }, 0, 1] } } },
      { $sort: { _untimed: 1, scheduledStart: 1, createdAt: 1, _id: 1 } }, ...(all ? [] : [{ $skip: (page - 1) * 50 }, { $limit: 50 }]), { $project: { _untimed: 0 } }]),
    Task.countDocuments(filter),
  ]);
  return { tasks: tasks.map(taskDTO), total, page, pageSize: 50, date: today.toISODate() };
}
async function history(owner, { date, page }) {
  const today = DateTime.now().setZone(ZONE).startOf("day");
  const day = date ? DateTime.fromISO(date, { zone: ZONE }).startOf("day") : today;
  if (!day.isValid || day > today) throw fail(400, "Choose today or an earlier date.");
  const filter = { owner, open: false, endedAt: { $gte: day.toJSDate(), $lt: day.plus({ days: 1 }).toJSDate() } };
  const [sessions, total] = await Promise.all([
    Session.find(filter).sort({ endedAt: -1, _id: -1 }).skip((page - 1) * 50).limit(50),
    Session.countDocuments(filter),
  ]);
  return { sessions: await Promise.all(sessions.map(item => serialize(item))), total, page, pageSize: 50, date: day.toISODate() };
}
async function taskHistory(owner, taskId, page) {
  const task = await Task.findOne({ _id: taskId, owner }).lean();
  if (!task) throw fail(404, "Task not found.");
  await expire(owner);
  const filter = { owner, task: taskId };
  const [sessions, total] = await Promise.all([
    Session.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * 50).limit(50),
    Session.countDocuments(filter),
  ]);
  const time = now();
  return { sessions: await Promise.all(sessions.map(item => serialize(item, time, task))), total, page, pageSize: 50 };
}
async function removeHistory(owner, id, revision) {
  const session = await Session.findOne({ _id: id, owner });
  if (!session) throw fail(404, "Session not found.");
  if (session.open || session.status !== "FINISHED") throw fail(409, "End and review this session before deleting it.");
  if (session.revision !== revision) throw fail(409, "This session changed. Refresh your history and try again.");
  const removed = await Session.findOneAndDelete({ _id: id, owner, open: false, status: "FINISHED", revision });
  if (!removed) throw fail(409, "This session changed. Refresh your history and try again.");
  return { id, deleted: true };
}
async function start(owner, body) {
  const ratioMode = body.breakCount !== undefined;
  const requestWork = duration => body.workMinutes ?? (duration === 15 || body.breakMinutes === 0 ? duration : 25);
  const requestBreak = duration => body.breakMinutes ?? (duration === 15 ? 0 : 5);
  const matchesRequest = session => String(session.task) === body.taskId && (ratioMode
    ? session.breakCount === body.breakCount && session.totalBreakMinutes === body.totalBreakMinutes
    : session.breakCount == null && (session.workMinutes ?? 25) === requestWork(session.durationMinutes) && (session.breakMinutes ?? 5) === requestBreak(session.durationMinutes));
  const previous = await Session.findOne({ owner, requestId: body.requestId });
  if (previous) {
    if (!matchesRequest(previous)) throw fail(409, "This session request was already used. Refresh and try again.");
    return { session: await serialize(previous) };
  }
  const task = await Task.findOne({ _id: body.taskId, owner }).lean();
  if (!task) throw fail(404, "Task not found.");
  if (task.completed) throw fail(409, "Choose an unfinished task to focus on.");
  const durationMinutes = task.durationMinutes;
  if (!Number.isInteger(durationMinutes) || durationMinutes < 15 || durationMinutes > 1440 || durationMinutes % 15 !== 0) throw fail(409, "Set a planned duration for this task before starting focus.");
  const workMinutes = requestWork(durationMinutes), breakMinutes = requestBreak(durationMinutes);
  if (ratioMode) {
    const { ratioSegments } = await import("../../../shared/pomodoroPlan.mjs");
    const plan = ratioSegments(durationMinutes, body.totalBreakMinutes, body.breakCount);
    if (!plan.length || (durationMinutes === 15 ? body.breakCount !== 0 : plan.some(segment => segment.kind === "WORK" && segment.endMs - segment.startMs < 25 * 60000))) throw fail(400, "15-minute tasks have no breaks. Longer tasks need at least 25 minutes per work period.");
  } else {
    if (durationMinutes === 15 && (workMinutes !== 15 || breakMinutes !== 0)) throw fail(400, "15-minute tasks use a continuous timer with no breaks.");
    if (durationMinutes > 15 && workMinutes < 25) throw fail(400, "Work periods must be at least 25 minutes.");
    if (breakMinutes === 0 && workMinutes !== durationMinutes) throw fail(400, "With no breaks, work time must equal the full task duration.");
    if (workMinutes + breakMinutes > durationMinutes) throw fail(400, `Work and break times together cannot exceed the task duration (${durationMinutes} minutes).`);
  }
  try {
    const transaction = await mongoose.startSession();
    try {
      let session;
      await transaction.withTransaction(async () => {
        // Share a task write with completion so concurrent starts cannot bypass its active-session guard.
        const locked = await Task.updateOne({ _id: task._id, owner, completed: false, revision: task.revision },
          { $inc: { __v: 1 } }, { session: transaction, runValidators: true, timestamps: false });
        if (!locked.matchedCount) throw fail(409, "This task changed. Select it again before starting focus.");
        [session] = await Session.create([{ owner, task: task._id, taskTitle: task.title, requestId: body.requestId,
          durationMinutes, workMinutes: ratioMode ? null : workMinutes, breakMinutes: ratioMode ? null : breakMinutes,
          totalBreakMinutes: ratioMode ? body.totalBreakMinutes : null, breakCount: ratioMode ? body.breakCount : null,
          remainingMs: durationMinutes * 60000, runStartedAt: now() }], { session: transaction });
      });
      return { session: await serialize(session) };
    } finally { await transaction.endSession(); }
  } catch (error) {
    if (error.code === 11000) {
      const retried = await Session.findOne({ owner, requestId: body.requestId });
      if (retried && matchesRequest(retried)) return { session: await serialize(retried) };
      throw fail(409, "Finish reviewing your current session before starting another.");
    }
    throw error;
  }
}
async function action(owner, id, body) {
  const transaction = await mongoose.startSession();
  let saved;
  try {
    await transaction.withTransaction(async () => {
      const session = await Session.findOne({ _id: id, owner }).session(transaction);
      if (!session) throw fail(404, "Focus session not found.");
      if (session.revision !== body.revision || !session.open) throw fail(409, "This focus session changed in another window. Refresh and try again.");
      const time = now();
      if (session.status === "RUNNING" && progress(session, time).remainingMs === 0) {
        const endedAt = new Date(session.runStartedAt.getTime() + session.remainingMs);
        settle(session, time); session.status = "REVIEW"; session.endedAt = endedAt;
      }
      if (body.action === "pause" && session.status === "RUNNING") { settle(session, time); session.status = "PAUSED"; }
      else if (body.action === "resume" && session.status === "PAUSED") { session.runStartedAt = time; session.status = "RUNNING"; }
      else if (body.action === "end" && ["RUNNING", "PAUSED"].includes(session.status)) { settle(session, time); session.status = "REVIEW"; session.endedAt = time; }
      else if (body.action === "review" && session.status === "REVIEW") {
        if (body.outcome === "COMPLETE") {
          const task = await Task.findOne({ _id: session.task, owner }).session(transaction);
          if (!task) throw fail(404, "This task was deleted. Choose Continue later to save the session.");
          if (!task.completed) { task.completed = true; task.revision++; await task.save({ session: transaction }); }
        }
        session.status = "FINISHED"; session.open = false; session.outcome = body.outcome;
      } else if (!(session.status === "REVIEW" && ["end", "pause"].includes(body.action))) throw fail(409, "That action is unavailable for this focus session. Refresh and try again.");
      session.revision++;
      await session.save({ session: transaction }); saved = session;
    });
  } finally { await transaction.endSession(); }
  return { session: await serialize(saved) };
}
module.exports = { state, todayTasks, history, taskHistory, removeHistory, start, action };
