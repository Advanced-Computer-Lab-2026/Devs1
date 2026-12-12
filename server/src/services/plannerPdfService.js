const PDFDocument = require("pdfkit");
const { DateTime } = require("luxon");
const User = require("../models/User");
const Task = require("../models/PlannerTask");
const planner = require("./plannerService");
const focus = require("./plannerFocusService");

const ZONE = "Africa/Cairo";
const MARGIN = 36;
const COLORS = { ink: "#173438", muted: "#526b6e", line: "#d8e2e3", task: "#bae6fd", university: "#e4f3f5", accent: "#087f8c" };
const local = value => DateTime.fromISO(value instanceof Date ? value.toISOString() : value, { zone: ZONE });
const clean = value => String(value ?? "").replace(/[\u2010-\u2015]/g, "-").replace(/[\r\n]+/g, " ");

async function taskPalette(owner) {
  const [{ taskForeground }, categories] = await Promise.all([import("../../../shared/plannerTaskStyle.mjs"), planner.categories(owner)]);
  const byCategory = new Map(categories.map(category => [String(category._id), category]));
  return task => {
    const category = byCategory.get(task?.category);
    const color = category?.color || COLORS.task;
    return { backgroundColor: color, textColor: taskForeground(color), categoryLabel: category?.name || "Uncategorized", categoryKey: category ? String(category._id) : "uncategorized" };
  };
}

async function exportData(owner, viewer, kind, body) {
  const user = await User.findById(viewer.id).select("fullName").lean();
  let start = DateTime.fromISO(body.date, { zone: ZONE }).startOf("day");
  if (kind === "plan" && body.view === "weekly") start = start.minus({ days: start.weekday % 7 });
  const end = start.plus({ days: kind === "plan" && body.view === "weekly" ? 7 : 1 });
  if (kind === "focus") {
    const result = await focus.todayTasks(owner, 1, body.date, true);
    const palette = await taskPalette(owner);
    return { kind, start, end, name: user?.fullName || "Student", tasks: result.tasks.map(task => ({ ...task, ...palette(task) })) };
  }
  const result = await planner.calendarEvents(owner, viewer, { start: start.toISO(), end: end.toISO() });
  let events = result.events;
  if (body.filters) {
    const matching = await Task.find({ ...planner.buildTaskFilter(owner, body.filters), _id: { $in: events.filter(event => event.extendedProps.kind === "task").map(event => event.id) } }).select("_id").lean();
    const ids = new Set(matching.map(task => String(task._id)));
    events = events.filter(event => event.extendedProps.kind === "class" || ids.has(event.id));
  }
  events.sort((a, b) => Date.parse(a.start) - Date.parse(b.start) || a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
  const palette = await taskPalette(owner);
  events = events.map(event => {
    const isClass = event.extendedProps.kind === "class";
    return { ...event, ...(isClass ? { backgroundColor: COLORS.university, textColor: "#174b52", categoryLabel: "University class (read-only)", categoryKey: "class" } : palette(event.extendedProps.task)) };
  });
  return { kind, start, end, name: user?.fullName || "Student", events, view: body.view, filtered: Boolean(body.filters), warning: result.classMessage };
}

function renderPlannerPdf(data) {
  return new Promise((resolve, reject) => {
    const weekly = data.kind === "plan" && data.view === "weekly";
    const calendar = data.kind === "plan";
    const landscape = weekly || data.kind === "focus";
    const margin = 14;
    const doc = new PDFDocument({ size: "A4", layout: landscape ? "landscape" : "portrait", margin, bufferPages: true, info: { Title: `${data.kind === "focus" ? "Focus" : "Plan"} - ${data.start.toISODate()}`, Author: "University Schedule Management System" } });
    const chunks = [];
    doc.on("data", chunk => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    try {
      let width = doc.page.width - 2 * margin;
      const bottom = () => doc.page.height - MARGIN;
      const heading = (title, showIdentity = true) => {
        doc.font("Helvetica-Bold").fontSize(9).fillColor(COLORS.accent).text(data.kind === "focus" ? "FOCUS WORKSHEET" : "PERSONAL PLANNER", MARGIN, MARGIN);
        doc.fontSize(22).fillColor(COLORS.ink).text(title, MARGIN, MARGIN + 20, { width });
        if (showIdentity) doc.font("Helvetica").fontSize(10).fillColor(COLORS.muted).text(`${clean(data.name)}  |  Cairo time`, MARGIN, doc.y + 5, { width });
        doc.y += 16;
      };
      const nextPage = title => {
        doc.addPage({ size: "A4", layout: landscape ? "landscape" : "portrait", margin: MARGIN });
        width = doc.page.width - 2 * MARGIN;
        heading(title, !title.startsWith("Event details"));
      };
      const dateTitle = data.view === "weekly" ? `${data.start.toFormat("d LLL")} - ${data.end.minus({ days: 1 }).toFormat("d LLL yyyy")}` : data.start.toFormat("cccc, d LLLL yyyy");
      doc.y = margin;
      if (data.kind === "focus") {
        const gap = 24, columnWidth = (width - gap) / 2;
        const notesX = margin + columnWidth + gap;
        const pageBottom = doc.page.height - margin - 18;
        const beginPage = (continued = false) => {
          doc.font("Helvetica-Bold").fontSize(12).fillColor(COLORS.ink).text(dateTitle, margin, margin, { width, align: "center" });
          const sectionY = doc.y + 16;
          doc.fontSize(11).text(continued ? "Tasks - continued" : "Tasks", margin, sectionY, { width: columnWidth });
          doc.text("Notes", notesX, sectionY, { width: columnWidth });
          const contentY = sectionY + 25;
          doc.strokeColor(COLORS.line).lineWidth(.5).moveTo(notesX - gap / 2, sectionY).lineTo(notesX - gap / 2, pageBottom).stroke();
          for (let y = contentY + 20; y < pageBottom; y += 24) doc.moveTo(notesX, y).lineTo(notesX + columnWidth, y).stroke();
          return contentY;
        };
        let taskY = beginPage();
        if (!data.tasks.length) doc.font("Helvetica").fontSize(10).fillColor(COLORS.muted).text("No tasks planned for this date.", margin, taskY, { width: columnWidth });
        for (const task of data.tasks) {
          const title = clean(task.title), contentWidth = columnWidth - 58;
          const time = task.scheduledStart ? local(task.scheduledStart).toFormat("h:mm a") : "Any time";
          const timing = `${time}  |  ${task.durationMinutes == null ? "Duration not set" : `${task.durationMinutes} min`}`;
          doc.font("Helvetica-Bold").fontSize(11);
          const titleHeight = doc.heightOfString(title, { width: contentWidth });
          doc.font("Helvetica").fontSize(9);
          const timingHeight = doc.heightOfString(timing, { width: contentWidth });
          const height = titleHeight + timingHeight + 30;
          if (taskY + height > pageBottom) {
            doc.addPage({ size: "A4", layout: "landscape", margin });
            taskY = beginPage(true);
          }
          const textColor = task.textColor || COLORS.ink;
          doc.fillColor(task.backgroundColor || COLORS.task).roundedRect(margin, taskY, columnWidth, height, 10).fill();
          doc.font("Helvetica-Bold").fontSize(11).fillColor(textColor).text(title, margin + 12, taskY + 12, { width: contentWidth });
          doc.font("Helvetica").fontSize(9).text(timing, margin + 12, taskY + 18 + titleHeight, { width: contentWidth });
          const cx = margin + columnWidth - 23, cy = taskY + height / 2;
          doc.save().strokeColor(textColor).lineWidth(1.5).circle(cx, cy, 8).stroke();
          if (task.completed) doc.moveTo(cx - 3.5, cy).lineTo(cx - 1, cy + 3).lineTo(cx + 4, cy - 3).stroke();
          doc.restore();
          taskY += height + 10;
        }
      } else {
        const legend = [...new Map(data.events.map(event => [event.categoryKey || event.extendedProps.kind, { label: event.categoryLabel || (event.extendedProps.kind === "class" ? "University class (read-only)" : "Uncategorized"), color: event.backgroundColor || (event.extendedProps.kind === "class" ? COLORS.university : COLORS.task) }])).values()];
        if (!legend.length) legend.push({ label: "University class (read-only)", color: COLORS.university }, { label: "Uncategorized", color: COLORS.task });
        // Lay out the legend first so the calendar can use all remaining space.
        doc.font("Helvetica").fontSize(8);
        const legendItems = [];
        let legendX = margin, legendRow = 0;
        for (const item of legend) {
          const labelWidth = Math.min(doc.widthOfString(clean(item.label)), width - 20);
          const itemWidth = labelWidth + 30;
          if (legendX > margin && legendX + itemWidth > margin + width) { legendX = margin; legendRow++; }
          legendItems.push({ ...item, x: legendX, row: legendRow, labelWidth });
          legendX += itemWidth;
        }
        const legendHeight = Math.min(legendRow + 1, 4) * 14;
        const warningHeight = data.warning ? doc.heightOfString(clean(data.warning), { width }) + 6 : 0;
        const days = data.view === "weekly" ? 7 : 1;
        const dayParts = Array.from({ length: days }, (_, day) => {
          const date = data.start.plus({ days: day });
          return data.events.flatMap((event, index) => {
            const start = Math.max(local(event.start).toMillis(), date.toMillis());
            const end = Math.min(local(event.end).toMillis(), date.plus({ days: 1 }).toMillis());
            if (end <= start) return [];
            const a = DateTime.fromMillis(start, { zone: ZONE }), b = DateTime.fromMillis(end, { zone: ZONE });
            return [{ event, index: index + 1, start: a.hour * 60 + a.minute, end: b.toISODate() !== date.toISODate() ? 1440 : b.hour * 60 + b.minute }];
          });
        });
        const parts = dayParts.flat();
        const firstHour = 0, lastHour = 24;
        const top = doc.y + 20, gridHeight = doc.page.height - margin - top - legendHeight - warningHeight - 12, timeWidth = 32, columnWidth = (width - timeWidth) / days;
        const yAt = minutes => top + (minutes - firstHour * 60) / ((lastHour - firstHour) * 60) * gridHeight;
        for (let hour = firstHour; hour <= lastHour; hour++) {
          const y = yAt(hour * 60);
          doc.strokeColor(COLORS.line).lineWidth(.5).moveTo(margin + timeWidth, y).lineTo(margin + width, y).stroke();
          doc.font("Helvetica").fontSize(8).fillColor(COLORS.muted).text(`${String(hour).padStart(2, "0")}:00`, margin, y - 4, { lineBreak: false });
        }
        dayParts.forEach((items, day) => {
          const x = margin + timeWidth + day * columnWidth;
          doc.font("Helvetica-Bold").fontSize(9).fillColor(COLORS.ink).text(data.start.plus({ days: day }).toFormat(weekly ? "ccc d LLL" : "cccc, d LLLL yyyy"), x, top - 17, { width: columnWidth, align: "center" });
          doc.strokeColor(COLORS.line).moveTo(x, top).lineTo(x, top + gridHeight).stroke();
          // Assign connected overlap groups their own parallel columns.
          items.sort((a, b) => a.start - b.start || a.end - b.end);
          let group = [], groupEnd = -1;
          const draw = () => {
            const ends = [];
            for (const part of group) {
              let lane = ends.findIndex(end => end <= part.start);
              if (lane < 0) lane = ends.length;
              ends[lane] = part.end; part.lane = lane;
            }
            for (const part of group) {
              const w = columnWidth / ends.length, y = yAt(part.start), h = yAt(part.end) - y;
              const left = x + part.lane * w + 1;
              doc.fillColor(part.event.backgroundColor || (part.event.extendedProps.kind === "class" ? COLORS.university : COLORS.task)).rect(left, y + .5, Math.max(1, w - 2), Math.max(.5, h - 1)).fill();
              if (w > 15 && h > 9) {
                doc.font("Helvetica-Bold").fontSize(days === 7 ? 7 : 9).fillColor(part.event.textColor || COLORS.ink).text(`${part.index}. ${clean(part.event.title)}`, left + 3, y + 3, { width: Math.max(1, w - 8), height: Math.max(1, h - 5), ellipsis: true });
              }
            }
          };
          for (const part of items) {
            if (part.start >= groupEnd && group.length) { draw(); group = []; groupEnd = -1; }
            group.push(part); groupEnd = Math.max(groupEnd, part.end);
          }
          if (group.length) draw();
        });
        doc.strokeColor(COLORS.line).rect(margin + timeWidth, top, width - timeWidth, gridHeight).stroke();
        if (!parts.length) doc.font("Helvetica").fontSize(12).fillColor(COLORS.muted).text("No events scheduled for this period.", margin + timeWidth + 10, top + 20, { width: width - timeWidth - 20, align: "center" });
        const legendY = top + gridHeight + 10;
        for (const item of legendItems) {
          if (item.row >= 4) continue;
          const y = legendY + item.row * 14;
          doc.fillColor(item.color).rect(item.x, y, 8, 8).fill();
          doc.font("Helvetica").fontSize(8).fillColor(COLORS.muted).text(clean(item.label), item.x + 13, y, { width: item.labelWidth + 2, height: 12, ellipsis: true });
        }
        if (data.warning) doc.fontSize(8).fillColor(COLORS.muted).text(clean(data.warning), margin, legendY + legendHeight, { width });
        if (legendRow >= 4) {
          nextPage("Categories - continued");
          for (const item of legendItems.filter(item => item.row >= 4)) {
            if (doc.y + 20 > bottom()) nextPage("Categories - continued");
            const y = doc.y;
            doc.fillColor(item.color).rect(MARGIN, y, 8, 8).fill();
            doc.font("Helvetica").fontSize(9).fillColor(COLORS.muted).text(clean(item.label), MARGIN + 15, y, { width: width - 15 });
            doc.y += 12;
          }
        }
        if (data.events.length) {
          nextPage("Event details");
          data.events.forEach((event, index) => {
            const title = `${index + 1}. ${clean(event.title)}`;
            doc.font("Helvetica-Bold").fontSize(11);
            const status = event.extendedProps.kind === "class" ? "University class - read-only" : "";
            const extra = [status, event.extendedProps.location ? `Room: ${clean(event.extendedProps.location)}` : ""].filter(Boolean).join(" | ");
            const lines = `${local(event.start).toFormat("ccc d LLL, h:mm a")} - ${local(event.end).toFormat("ccc d LLL, h:mm a")}${extra ? `\n${extra}` : ""}`;
            const isTask = event.extendedProps.kind === "task";
            const contentWidth = width - 24 - (isTask ? 36 : 0);
            const titleHeight = doc.heightOfString(title, { width: contentWidth });
            doc.font("Helvetica").fontSize(9);
            const detailsHeight = doc.heightOfString(lines, { width: contentWidth });
            const height = titleHeight + detailsHeight + 30;
            if (doc.y + height > bottom()) nextPage("Event details - continued");
            const y = doc.y;
            const color = event.backgroundColor || (event.extendedProps.kind === "class" ? COLORS.university : COLORS.task);
            const textColor = event.textColor || COLORS.ink;
            doc.fillColor(color).roundedRect(MARGIN, y, width, height, 10).fill();
            doc.font("Helvetica-Bold").fontSize(11).fillColor(textColor).text(title, MARGIN + 12, y + 12, { width: contentWidth });
            doc.font("Helvetica").fontSize(9).fillColor(textColor).text(lines, MARGIN + 12, y + 18 + titleHeight, { width: contentWidth });
            if (isTask) {
              const cx = MARGIN + width - 23, cy = y + height / 2;
              doc.save().strokeColor(textColor).lineWidth(1.5).circle(cx, cy, 8).stroke();
              if (event.extendedProps.task?.completed) doc.moveTo(cx - 3.5, cy).lineTo(cx - 1, cy + 3).lineTo(cx + 4, cy - 3).stroke();
              doc.restore();
            }
            doc.y = y + height + 12;
          });
        }
      }
      const pages = doc.bufferedPageRange();
      for (let index = pages.start; index < pages.start + pages.count; index++) {
        if (calendar && index === 0) continue;
        doc.switchToPage(index);
        doc.font("Helvetica").fontSize(8).fillColor(COLORS.muted).text(`${data.kind === "focus" ? "Focus" : "Plan"} | ${data.start.toISODate()} | ${index + 1} / ${pages.count}`, MARGIN, doc.page.height - 23, { lineBreak: false });
      }
      doc.end();
    } catch (error) { doc.destroy(); reject(error); }
  });
}
module.exports = { exportData, renderPlannerPdf };
