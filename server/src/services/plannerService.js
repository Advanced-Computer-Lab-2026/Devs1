const mongoose = require("mongoose");
const { DateTime } = require("luxon");
const Student = require("../models/Student");
const Task = require("../models/PlannerTask");
const FocusSession = require("../models/PlannerFocusSession");
const Category = require("../models/PlannerCategory");
const AcademicTerm = require("../models/AcademicTerm");
const { getProcessedScheduleForDownload } = require("./scheduleService");
const { buildCalendarEvents, TIME_ZONE } = require("./calendarEvents");
const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });

async function requirePlannerStudent(req, res, next) {
  try {
    const student = req.user.role === "STUDENT" && await Student.findOne({ user: req.user.id, studentType: { $in: ["NORMAL", "ADVISING"] } }).select("_id").lean();
    if (!student) return res.status(403).json({ message: "Planner is available to students only." });
    req.plannerOwner = student._id;
    next();
  } catch (error) { next(error); }
}
const bucket = task => task.completed ? "done" : task.scheduledStart ? "todo" : "pending";
const serialize = task => ({ ...task, id: String(task._id), category: task.category ? String(task.category) : null, bucket: bucket(task), owner: undefined, requestId: undefined, __v: undefined });
const bucketFilter = value => value === "done" ? { completed: true } : { completed: false, scheduledStart: value === "pending" ? null : { $ne: null } };

function buildTaskFilter(owner, query) {
  const filter = { owner };
  const categoryIds = query.categories?.length ? query.categories : query.category ? [query.category] : [];
  if (categoryIds.length) filter.category = { $in: categoryIds.map(id => id === "none" ? null : new mongoose.Types.ObjectId(id)) };
  if (query.search) filter.title = { $regex: query.search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" };
  const today = DateTime.now().setZone(TIME_ZONE).startOf("day");
  const weekStart = today.minus({ days: today.weekday % 7 });
  const taskDate = { $ifNull: ["$scheduledDate", { $dateToString: { date: "$scheduledStart", format: "%Y-%m-%d", timezone: TIME_ZONE, onNull: null } }] };
  const ranges = {
    today: [today.toISODate(), today.toISODate()],
    tomorrow: [today.plus({ days: 1 }).toISODate(), today.plus({ days: 1 }).toISODate()],
    week: [weekStart.toISODate(), weekStart.plus({ days: 6 }).toISODate()],
    custom: [query.dateFrom, query.dateTo],
  };
  if (query.dateFilter === "none") filter.$expr = { $eq: [taskDate, null] };
  else if (ranges[query.dateFilter]) {
    const [from, to] = ranges[query.dateFilter];
    filter.$expr = { $and: [{ $gte: [taskDate, from] }, { $lte: [taskDate, to] }] };
  }
  const completionRanges = { ...ranges, yesterday: [today.minus({ days: 1 }).toISODate(), today.minus({ days: 1 }).toISODate()], custom: [query.completionFrom, query.completionTo] };
  if (query.completionFilter === "none") filter.completedAt = null;
  else if (completionRanges[query.completionFilter]) {
    const [from, to] = completionRanges[query.completionFilter];
    filter.completedAt = { $gte: DateTime.fromISO(from, { zone: TIME_ZONE }).startOf("day").toJSDate(), $lt: DateTime.fromISO(to, { zone: TIME_ZONE }).startOf("day").plus({ days: 1 }).toJSDate() };
  }
  if (query.dueFilter === "none") filter.dueDate = null;
  else if (query.dueFilter === "overdue") filter.dueDate = { $lt: today.toISODate(), $ne: null };
  else if (["today", "week"].includes(query.dueFilter)) {
    const [from, to] = ranges[query.dueFilter];
    filter.dueDate = { $gte: from, $lte: to };
  }
  if (query.durationFilter === "none") filter.durationMinutes = null;
  else if (query.durationFilter === "short") filter.durationMinutes = { $gt: 0, $lte: 30 };
  else if (query.durationFilter === "medium") filter.durationMinutes = { $gt: 30, $lte: 60 };
  else if (query.durationFilter === "long") filter.durationMinutes = { $gt: 60 };
  return filter;
}
async function listTasks(owner, query) {
  const filter = buildTaskFilter(owner, query);
  const taskDate = { $ifNull: ["$scheduledDate", { $dateToString: { date: "$scheduledStart", format: "%Y-%m-%d", timezone: TIME_ZONE, onNull: null } }] };
  const selected = { ...filter, ...bucketFilter(query.bucket) };
  const sortValue = { date: taskDate, dueDate: "$dueDate", duration: "$durationMinutes" }[query.sort || "dueDate"];
  const match = { ...selected, owner: new mongoose.Types.ObjectId(owner) };
  const pipeline = [{ $match: match }];
  if (sortValue) pipeline.push(
    { $set: { _sortValue: { $ifNull: [sortValue, null] } } },
    { $set: { _sortMissing: { $cond: [{ $eq: ["$_sortValue", null] }, 1, 0] } } },
    { $sort: { _sortMissing: 1, _sortValue: 1, createdAt: -1, _id: 1 } },
  );
  else pipeline.push({ $sort: { createdAt: -1, _id: 1 } });
  pipeline.push({ $skip: (query.page - 1) * 50 }, { $limit: 50 }, { $project: { _sortValue: 0, _sortMissing: 0 } });
  const [tasks, total, pending, todo, done] = await Promise.all([
    Task.aggregate(pipeline),
    Task.countDocuments(selected), ...["pending", "todo", "done"].map(value => Task.countDocuments({ ...filter, ...bucketFilter(value) })),
  ]);
  return { tasks: tasks.map(serialize), total, page: query.page, pageSize: 50, counts: { pending, todo, done } };
}
const categories = owner => Category.find({ owner }).sort({ name: 1 }).lean();

async function saveTask(owner, id, body) {
  const session = await mongoose.startSession();
  let saved;
  try {
    await session.withTransaction(async () => {
      const task = id ? await Task.findOne({ _id: id, owner }).session(session) : await Task.findOne({ owner, requestId: body.requestId }).session(session);
      if (!id && task) { saved = task; return; }
      if (id && !task) throw fail(404, "Task not found.");
      if (id && task.revision !== body.revision) throw fail(409, "This task changed in another window. Refresh and try again.");
      if (task && !task.completed && body.completed === true && await FocusSession.exists({ owner, task: task._id, open: true, status: { $in: ["RUNNING", "PAUSED"] } }).session(session)) {
        throw Object.assign(fail(409, "End this task's Focus session before marking it done."), { code: "FOCUS_SESSION_ACTIVE" });
      }
      const values = { ...body };
      if ("completedAt" in values && !(body.completed ?? task?.completed)) throw fail(400, "Only done tasks can have a completion date and time.");
      const separateTiming = "scheduledDate" in body || "scheduledTime" in body;
      if (separateTiming && "scheduledStart" in body) throw fail(400, "Choose either separate date/time fields or a scheduled start.");
      if (separateTiming) {
        const previous = task?.scheduledStart && DateTime.fromJSDate(task.scheduledStart, { zone: TIME_ZONE });
        values.scheduledDate = "scheduledDate" in body ? body.scheduledDate : task?.scheduledDate || previous?.toISODate() || null;
        values.scheduledTime = "scheduledTime" in body ? body.scheduledTime : task?.scheduledTime || previous?.toFormat("HH:mm") || null;
        const local = values.scheduledDate && values.scheduledTime ? `${values.scheduledDate}T${values.scheduledTime}` : null;
        const start = local && DateTime.fromISO(local, { zone: TIME_ZONE });
        if (start && (!start.isValid || start.toFormat("yyyy-LL-dd'T'HH:mm") !== local)) throw fail(400, "Choose a valid Cairo date and time.");
        values.scheduledStart = start ? start.toUTC().toJSDate() : null;
      } else if ("scheduledStart" in body) {
        const start = body.scheduledStart && DateTime.fromISO(body.scheduledStart, { zone: TIME_ZONE });
        values.scheduledDate = start ? start.toISODate() : null;
        values.scheduledTime = start ? start.toFormat("HH:mm") : null;
      }
      if (task?.completed && body.completed !== false) {
        const previousStart = task.scheduledStart && DateTime.fromJSDate(task.scheduledStart, { zone: TIME_ZONE });
        const previous = { scheduledDate: task.scheduledDate || previousStart?.toISODate() || null, scheduledTime: task.scheduledTime || previousStart?.toFormat("HH:mm") || null, durationMinutes: task.durationMinutes };
        const timeChanged = Object.keys(previous).some(field => field in values && values[field] !== previous[field]) ||
          ("scheduledStart" in values && (values.scheduledStart ? new Date(values.scheduledStart).getTime() : null) !== (task.scheduledStart?.getTime() ?? null));
        if (timeChanged) throw fail(409, "Reopen this task before changing its scheduled date, time or duration.");
      }
      delete values.revision;
      if (id) delete values.requestId;
      if (values.category) {
        // Serialize assignments with category deletion so a task cannot gain a deleted category.
        const exists = await Category.findOneAndUpdate({ _id: values.category, owner }, { $inc: { assignmentVersion: 1 } }, { session, runValidators: true });
        if (!exists) throw fail(400, "Choose one of your existing categories.");
      }
      if (id) {
        Object.assign(task, values);
        task.revision++;
        await task.save({ session });
        saved = task;
      } else {
        [saved] = await Task.create([{ ...values, owner }], { session });
      }
    });
    return { task: serialize(saved.toObject()) };
  } catch (error) {
    if (!id && error.code === 11000) {
      const existing = await Task.findOne({ owner, requestId: body.requestId }).lean();
      if (existing) return { task: serialize(existing) };
    }
    throw error;
  } finally { await session.endSession(); }
}
async function removeTask(owner, id, revision) {
  const result = await Task.deleteOne({ _id: id, owner, revision });
  if (!result.deletedCount) {
    if (await Task.exists({ _id: id, owner })) throw fail(409, "This task changed in another window. Refresh and try again.");
    throw fail(404, "Task not found.");
  }
  return { message: "Task deleted." };
}
async function saveCategory(owner, id, body) {
  if (!id) return { category: await Category.create({ owner, ...body }) };
  const category = await Category.findOneAndUpdate({ _id: id, owner, revision: body.revision }, { $set: { name: body.name, color: body.color }, $inc: { revision: 1 } }, { returnDocument: "after", runValidators: true });
  if (!category) {
    if (await Category.exists({ _id: id, owner })) throw fail(409, "This category changed. Refresh and try again.");
    throw fail(404, "Category not found.");
  }
  return { category };
}
async function removeCategory(owner, id, revision) {
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const category = await Category.findOneAndDelete({ _id: id, owner, revision }).session(session);
      if (!category) {
        if (await Category.exists({ _id: id, owner }).session(session)) throw fail(409, "This category changed. Refresh and try again.");
        throw fail(404, "Category not found.");
      }
      await Task.updateMany({ owner, category: id }, { $set: { category: null }, $inc: { revision: 1 } }, { session, runValidators: true });
    });
    return { message: "Category deleted. Its tasks are now uncategorized." };
  } finally { await session.endSession(); }
}

// Materialize the same bounded weekly/biweekly series used by schedule export,
// preserving Cairo wall-clock class times across daylight-saving transitions.
function expandClasses(series, start, end) {
  const events = [];
  for (const [key, event] of series) {
    const rule = Object.fromEntries(event.recurrence[0].replace("RRULE:", "").split(";").map(part => part.split("=")));
    const first = DateTime.fromISO(event.start.dateTime, { zone: TIME_ZONE });
    const firstEnd = DateTime.fromISO(event.end.dateTime, { zone: TIME_ZONE });
    const interval = Number(rule.INTERVAL);
    for (let index = 0; index < Number(rule.COUNT); index++) {
      const occurrence = first.plus({ weeks: index * interval });
      const finish = firstEnd.plus({ weeks: index * interval });
      if (occurrence.toMillis() >= end) break;
      if (finish.toMillis() <= start) continue;
      events.push({ id: `class-${key}-${index}`, title: event.summary, start: occurrence.toISO(), end: finish.toISO(), editable: false, extendedProps: { kind: "class", description: event.description, location: event.location } });
    }
  }
  return events;
}
async function calendarEvents(owner, viewer, query) {
  const start = Date.parse(query.start), end = Date.parse(query.end);
  const tasks = await Task.find({ owner, scheduledStart: { $gte: new Date(start - 86400000), $lt: new Date(end) } }).lean();
  const taskEvents = tasks.filter(task => task.durationMinutes != null && task.scheduledStart.getTime() + task.durationMinutes * 60000 > start).map(task => ({
    id: String(task._id), title: task.title, start: task.scheduledStart.toISOString(), end: new Date(task.scheduledStart.getTime() + task.durationMinutes * 60000).toISOString(), editable: !task.completed,
    extendedProps: { kind: "task", task: serialize(task) },
  }));
  let classes = [], classMessage = "", classTeachingDates = null;
  try {
    const schedule = await getProcessedScheduleForDownload(viewer);
    const term = await AcademicTerm.findById(schedule.academicTermId).lean();
    if (!term) throw fail(409, "The academic term is unavailable.");
    const series = buildCalendarEvents(schedule, term, [], viewer.id);
    classes = expandClasses(series, start, end);
    if (series.size) classTeachingDates = {
      start: DateTime.fromJSDate(new Date(term.teachingStartDate), { zone: TIME_ZONE }).toISODate(),
      end: DateTime.fromJSDate(new Date(term.teachingEndDate), { zone: TIME_ZONE }).toISODate(),
    };
  } catch (error) {
    classMessage = error.statusCode && error.statusCode < 500 ? "University classes will appear when your processed schedule and teaching dates are available." : "Unable to load university classes. Your personal tasks are still available.";
  }
  return { events: [...classes, ...taskEvents], classMessage, classTeachingDates, timeZone: TIME_ZONE };
}
module.exports = { buildTaskFilter, requirePlannerStudent, listTasks, categories, saveTask, removeTask, saveCategory, removeCategory, calendarEvents, expandClasses };
