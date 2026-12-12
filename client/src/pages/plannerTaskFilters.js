import { DateTime } from "luxon";

export const DEFAULT_TASK_FILTERS = { dateFilter: "all", dateFrom: "", dateTo: "", completionFilter: "all", completionFrom: "", completionTo: "", dueFilter: "all", durationFilter: "all", sort: "dueDate" };

const taskDate = task => task.scheduledDate || (task.scheduledStart ? DateTime.fromISO(task.scheduledStart, { zone: "Africa/Cairo" }).toISODate() : null);

// Apply the same selection to tasks arriving optimistically before the list refresh.
export function matchesTaskFilters(task, filters) {
  const today = DateTime.now().setZone("Africa/Cairo").startOf("day");
  const week = today.minus({ days: today.weekday % 7 });
  const ranges = {
    today: [today.toISODate(), today.toISODate()],
    tomorrow: [today.plus({ days: 1 }).toISODate(), today.plus({ days: 1 }).toISODate()],
    week: [week.toISODate(), week.plus({ days: 6 }).toISODate()],
    custom: [filters.dateFrom, filters.dateTo],
  };
  const date = taskDate(task);
  if (filters.dateFilter === "none" && date) return false;
  const range = ranges[filters.dateFilter];
  if (range && (!date || date < range[0] || date > range[1])) return false;
  const completionDate = task.completedAt ? DateTime.fromISO(task.completedAt, { zone: "Africa/Cairo" }).toISODate() : null;
  if (filters.completionFilter === "none" && completionDate) return false;
  const completionRanges = { ...ranges, yesterday: [today.minus({ days: 1 }).toISODate(), today.minus({ days: 1 }).toISODate()], custom: [filters.completionFrom, filters.completionTo] };
  const completionRange = completionRanges[filters.completionFilter];
  if (completionRange && (!completionDate || completionDate < completionRange[0] || completionDate > completionRange[1])) return false;
  if (filters.dueFilter === "none" && task.dueDate) return false;
  if (filters.dueFilter === "overdue" && (!task.dueDate || task.dueDate >= today.toISODate())) return false;
  const dueRange = ranges[filters.dueFilter];
  if (dueRange && (!task.dueDate || task.dueDate < dueRange[0] || task.dueDate > dueRange[1])) return false;
  const duration = task.durationMinutes;
  if (filters.durationFilter === "none" && duration != null) return false;
  if (filters.durationFilter === "short" && !(duration > 0 && duration <= 30)) return false;
  if (filters.durationFilter === "medium" && !(duration > 30 && duration <= 60)) return false;
  if (filters.durationFilter === "long" && !(duration > 60)) return false;
  return true;
}

export function comparePlannerTasks(a, b, sort) {
  if (sort !== "newest") {
    const value = task => sort === "date" ? taskDate(task) : sort === "duration" ? task.durationMinutes : task.dueDate;
    const left = value(a), right = value(b);
    if (left == null && right != null) return 1;
    if (right == null && left != null) return -1;
    if (left != null && right != null && left !== right) return left < right ? -1 : 1;
  }
  return (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0) || a.id.localeCompare(b.id);
}

export function matchesCategoryFilter(task, categories) {
  return !categories?.length || categories.includes(task.category || "none");
}

export function matchesCalendarFilters(event, filters) {
  if (!filters || event.extendedProps.kind !== "task") return true;
  if (filters.invalidDateRange) return false;
  const task = event.extendedProps.task;
  if (!task) return false;
  if (filters.search && !task.title.toLowerCase().includes(filters.search.toLowerCase())) return false;
  if (filters.category && (filters.category === "none" ? Boolean(task.category) : task.category !== filters.category)) return false;
  if (!matchesCategoryFilter(task, filters.categories)) return false;
  return matchesTaskFilters(task, filters);
}
