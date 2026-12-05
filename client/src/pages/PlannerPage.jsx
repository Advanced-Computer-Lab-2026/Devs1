import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Navigate } from "react-router-dom";
import FullCalendar from "@fullcalendar/react";
import dayGridPlugin from "@fullcalendar/daygrid";
import timeGridPlugin from "@fullcalendar/timegrid";
import interactionPlugin, { Draggable } from "@fullcalendar/interaction";
import luxonPlugin from "@fullcalendar/luxon3";
import { DateTime } from "luxon";
import { useAuth } from "../context/useAuth";
import NormalStudentNavigationRow from "../components/NormalStudentNavigationRow";
import { getApiErrorMessage } from "../api/authApi";
import { getPlannerEvents, listPlannerTasks, listPlannerCategories, updatePlannerTask } from "../api/plannerApi";
import { PlannerDialog, PlannerTaskEditor, PlannerCategoryManager } from "./PlannerDialogs";
import "./directoryScrollbar.css";
import "./planner.css";

const ZONE = "Africa/Cairo";
const tabs = [["pending", "Pending"], ["todo", "To do"], ["done", "Done"]];
const formatStart = value => DateTime.fromISO(value, { zone: ZONE }).toFormat("d LLL · h:mm a");
function contrast(hex) {
  const rgb = [1, 3, 5].map(index => parseInt(hex.slice(index, index + 2), 16) / 255).map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4);
  return rgb[0] * .2126 + rgb[1] * .7152 + rgb[2] * .0722 > .179 ? "#000000" : "#ffffff";
}
export default function PlannerPage() {
  const { user } = useAuth();
  return user?.role === "STUDENT" && user.studentType === "NORMAL" ? <PlannerWorkspace key={user.id} /> : <Navigate to="/home" replace />;
}
function PlannerWorkspace() {
  const calendar = useRef(null), list = useRef(null), pendingTab = useRef(null);
  const [bucket, setBucket] = useState("pending");
  const [search, setSearch] = useState("");
  const [querySearch, setQuerySearch] = useState("");
  const [category, setCategory] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState({ tasks: [], total: 0, counts: { pending: 0, todo: 0, done: 0 } });
  const [categories, setCategories] = useState([]);
  const [loadedKey, setLoadedKey] = useState(""), [listError, setListError] = useState("");
  const [categoriesError, setCategoriesError] = useState("");
  const [calendarError, setCalendarError] = useState("");
  const [classMessage, setClassMessage] = useState("");
  const [calendarLoading, setCalendarLoading] = useState(false);
  const [calendarView, setCalendarView] = useState({ type: "timeGridWeek", title: "", includesToday: true });
  const [reload, setReload] = useState(0);
  const listKey = JSON.stringify([bucket, querySearch, category, page, reload]);
  const loading = loadedKey !== listKey;
  const [editor, setEditor] = useState(null), [classEvent, setClassEvent] = useState(null), [manageCategories, setManageCategories] = useState(false);
  const [busy, setBusy] = useState(false), [actionError, setActionError] = useState("");
  const mutationLock = useRef(false), eventRequest = useRef(0);
  const byCategory = useMemo(() => new Map(categories.map(item => [item._id, item])), [categories]);
  const updateCalendarView = useCallback(info => {
    const now = Date.now();
    const next = { type: info.view.type, title: info.view.title, includesToday: now >= info.view.currentStart.getTime() && now < info.view.currentEnd.getTime() };
    setCalendarView(current => current.type === next.type && current.title === next.title && current.includesToday === next.includesToday ? current : next);
  }, []);
  const loadCategories = useCallback(signal => listPlannerCategories(signal).then(response => { setCategories(response.data.categories); setCategoriesError(""); })
    .catch(err => { if (err.code !== "ERR_CANCELED") setCategoriesError(getApiErrorMessage(err, "Unable to load categories.")); }), []);
  useEffect(() => { const controller = new AbortController(); void loadCategories(controller.signal); return () => controller.abort(); }, [loadCategories]);
  useEffect(() => { const timer = setTimeout(() => { setQuerySearch(search); setPage(1); }, 250); return () => clearTimeout(timer); }, [search]);
  useEffect(() => {
    const controller = new AbortController();
    listPlannerTasks({ bucket, search: querySearch, category, page }, controller.signal).then(response => { setData(response.data); setListError(""); })
      .catch(err => { if (err.code !== "ERR_CANCELED") setListError(getApiErrorMessage(err, "Unable to load tasks.")); })
      .finally(() => { if (!controller.signal.aborted) setLoadedKey(listKey); });
    return () => controller.abort();
  }, [bucket, querySearch, category, page, reload, listKey]);
  useEffect(() => { calendar.current?.getApi().refetchEvents(); }, [byCategory]);
  const refresh = useCallback(nextBucket => {
    setReload(value => value + 1);
    setPage(1);
    if (nextBucket) setBucket(nextBucket);
    calendar.current?.getApi().refetchEvents();
  }, []);
  const saveChange = useCallback(async (task, values) => {
    if (mutationLock.current) return false;
    mutationLock.current = true; setBusy(true); setActionError("");
    try { await updatePlannerTask(task, values); refresh(); return true; }
    catch (err) { setActionError(getApiErrorMessage(err, "Unable to update the task.")); return false; }
    finally { mutationLock.current = false; setBusy(false); }
  }, [refresh]);
  useEffect(() => {
    const draggable = new Draggable(list.current, { itemSelector: "[data-planner-draggable='true']", eventData: element => {
      const task = JSON.parse(element.dataset.task);
      return { id: task.id, title: task.title, duration: { minutes: task.durationMinutes ?? 60 }, extendedProps: { kind: "task", task } };
    } });
    return () => draggable.destroy();
  }, []);
  const fetchEvents = useCallback((range, success, failure) => {
    const request = ++eventRequest.current;
    getPlannerEvents({ start: range.startStr, end: range.endStr }).then(response => {
      success(response.data.events);
      if (request === eventRequest.current) { setCalendarError(""); setClassMessage(response.data.classMessage); }
    }).catch(err => {
      failure(err);
      if (request === eventRequest.current) setCalendarError(getApiErrorMessage(err, "Unable to load the calendar."));
    });
  }, []);
  const receive = info => {
    const task = info.event.extendedProps.task;
    const date = info.event.start;
    const month = info.event.allDay;
    info.event.remove();
    if (month || task.durationMinutes === null) setEditor({ ...task, suggestedStart: month ? `${DateTime.fromJSDate(date, { zone: ZONE }).toISODate()}T09:00` : DateTime.fromJSDate(date, { zone: ZONE }).toFormat("yyyy-LL-dd'T'HH:mm") });
    else void saveChange(task, { scheduledStart: date.toISOString() });
  };
  const openAt = info => {
    const local = DateTime.fromJSDate(info.date, { zone: ZONE });
    setEditor({ suggestedStart: info.allDay ? `${local.toISODate()}T09:00` : local.toFormat("yyyy-LL-dd'T'HH:mm") });
  };
  const move = async info => {
    const task = info.event.extendedProps.task;
    if (info.event.allDay) { const date = DateTime.fromJSDate(info.event.start, { zone: ZONE }).toISODate(); info.revert(); setEditor({ ...task, suggestedStart: `${date}T09:00` }); return; }
    const durationMinutes = Math.round((info.event.end - info.event.start) / 60000);
    if (!await saveChange(task, { scheduledStart: info.event.start.toISOString(), durationMinutes })) info.revert();
  };
  const unscheduleDrop = info => {
    const task = info.event.extendedProps.task;
    if (!task || task.completed) return;
    const pointer = info.jsEvent.changedTouches?.[0] || info.jsEvent;
    const rect = pendingTab.current.getBoundingClientRect();
    if (pointer.clientX >= rect.left && pointer.clientX <= rect.right && pointer.clientY >= rect.top && pointer.clientY <= rect.bottom) {
      void saveChange(task, { scheduledStart: null }).then(saved => { if (saved) { setBucket("pending"); setPage(1); } });
    }
  };
  const eventAppearance = event => {
    if (event.extendedProps.kind === "class") return { backgroundColor: "#e4f3f5", borderColor: "#99c6cb", textColor: "#174b52", classNames: ["planner-class-event"] };
    const task = event.extendedProps.task;
    const color = byCategory.get(task?.category)?.color || "#087f8c";
    return { backgroundColor: color, borderColor: color, textColor: contrast(color), classNames: task?.completed ? ["planner-completed-event"] : [] };
  };
  return <main className="planner-page normal-student-island-page">
    <div className="planner-layout">
      <section className="planner-calendar-section" aria-label="Planner calendar">
        <div className="planner-page-header">
          <NormalStudentNavigationRow />
          <div className="planner-calendar-toolbar" role="group" aria-label="Calendar controls">
            <div className="planner-calendar-control-group">
              <button type="button" className="planner-period-button" aria-label="Previous period" disabled={!calendarView.title} onClick={() => calendar.current.getApi().prev()}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m15 6-6 6 6 6" /></svg></button>
              <button type="button" className="planner-period-button" aria-label="Next period" disabled={!calendarView.title} onClick={() => calendar.current.getApi().next()}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg></button>
              <button type="button" disabled={calendarView.includesToday} onClick={() => calendar.current.getApi().today()}>Today</button>
            </div>
            <h2 className="planner-calendar-title" aria-live="polite">{calendarView.title}</h2>
            <div className="planner-calendar-control-group" role="group" aria-label="Calendar view">
              {[["dayGridMonth", "Month"], ["timeGridWeek", "Week"], ["timeGridDay", "Day"]].map(([type, label]) => <button key={type} type="button" aria-pressed={calendarView.type === type} disabled={!calendarView.title} onClick={() => calendar.current.getApi().changeView(type)}>{label}</button>)}
            </div>
          </div>
        </div>
        <div className="planner-calendar-body">
          {(calendarError || classMessage) && <div className="planner-calendar-notice"><p role={calendarError ? "alert" : "status"}>{calendarError || classMessage}</p><button type="button" onClick={() => calendar.current.getApi().refetchEvents()}>Retry classes & calendar</button></div>}
          <span className="planner-sr-only" role="status">{calendarLoading ? "Loading calendar…" : ""}</span>
          <div className="planner-calendar-scroll directory-scrollbar" role="region" tabIndex={0} aria-label="Personal calendar" aria-busy={calendarLoading}>
            <FullCalendar ref={calendar} plugins={[dayGridPlugin, timeGridPlugin, interactionPlugin, luxonPlugin]}
              initialView="timeGridWeek" timeZone={ZONE} firstDay={0} height="100%" nowIndicator
              headerToolbar={false} datesSet={updateCalendarView}
              slotMinTime="00:00:00" slotMaxTime="24:00:00" scrollTime="07:00:00" snapDuration="00:15:00" slotDuration="00:30:00" allDaySlot={false}
              events={fetchEvents} eventDataTransform={event => ({ ...event, ...eventAppearance(event) })}
              loading={setCalendarLoading} editable={!busy} droppable={!busy} eventOverlap slotEventOverlap={false}
              eventStartEditable={!busy} eventDurationEditable={!busy} eventResizableFromStart={false}
              eventAllow={(_drop, event) => !busy && event.extendedProps.kind === "task" && !event.extendedProps.task.completed}
              eventReceive={receive} eventDrop={move} eventResize={move} eventDragStop={unscheduleDrop} dateClick={openAt}
              eventClick={info => info.event.extendedProps.kind === "class" ? setClassEvent(info.event) : setEditor(info.event.extendedProps.task)}
              eventContent={info => <div className="planner-event-copy">{info.timeText && <span>{info.timeText}</span>}<strong>{info.event.extendedProps.task?.completed ? "✓ " : ""}{info.event.title}</strong>{info.event.extendedProps.kind === "class" && <small>{info.event.extendedProps.location}</small>}</div>}
            />
          </div>
        </div>
      </section>
      <aside className="planner-work-section" aria-label="Task workspace">
        <div className="planner-add-cutout"><button type="button" className="planner-primary planner-add-button" aria-label="New task" aria-haspopup="dialog" title="New task" disabled={busy} onClick={() => setEditor({})}><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg></button></div>
        <div className="planner-tabs" role="tablist" aria-label="Task status">{tabs.map(([value, label]) => <button key={value} ref={value === "pending" ? pendingTab : null} type="button" role="tab" aria-selected={bucket === value} id={`planner-tab-${value}`} aria-controls="planner-task-list" tabIndex={bucket === value ? 0 : -1}
          onKeyDown={event => { if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return; event.preventDefault(); const index = event.key === "Home" ? 0 : event.key === "End" ? 2 : (tabs.findIndex(([item]) => item === value) + (event.key === "ArrowRight" ? 1 : 2)) % 3; setBucket(tabs[index][0]); setPage(1); document.getElementById(`planner-tab-${tabs[index][0]}`).focus(); }}
          onClick={() => { setBucket(value); setPage(1); }} title={value === "pending" ? "Drop an incomplete calendar task here to unschedule it" : undefined}>{label}<span>{data.counts[value]}</span></button>)}</div>
        <div className="planner-filters"><label><span className="planner-sr-only">Search tasks</span><input type="search" placeholder="Search tasks…" value={search} onChange={event => setSearch(event.target.value)} /></label><div><label><span className="planner-sr-only">Filter by category</span><select value={category} onChange={event => { setCategory(event.target.value); setPage(1); }}><option value="">All categories</option><option value="none">Uncategorized</option>{categories.map(item => <option key={item._id} value={item._id}>{item.name}</option>)}</select></label></div></div>
        {categoriesError && <p className="planner-error" role="alert">{categoriesError}<button type="button" onClick={() => loadCategories()}>Retry categories</button></p>}
        {actionError && <p className="planner-error" role="alert">{actionError}<button type="button" onClick={() => { setActionError(""); refresh(); }}>Refresh tasks</button></p>}
        <div ref={list} className="planner-task-list directory-scrollbar" role="tabpanel" id="planner-task-list" aria-labelledby={`planner-tab-${bucket}`} aria-busy={loading}>
          {loading && <p className="planner-empty" role="status">Loading tasks…</p>}
          {listError ? <div className="planner-error" role="alert">{listError}<button type="button" onClick={() => refresh()}>Retry tasks</button></div> : !loading && !data.tasks.length ? <div className="planner-empty"><h3>{search || category ? "No matching tasks" : bucket === "pending" ? "A little space to start" : bucket === "todo" ? "Nothing scheduled yet" : "Your wins will live here"}</h3><p>{search || category ? "Try another title or category." : bucket === "pending" ? "Create a task, then give it a time on your calendar." : bucket === "todo" ? "Drag a Pending task onto the calendar to plan your day." : "Mark any task as done when you finish it."}</p></div> : !loading && <ul>{data.tasks.map(task => {
            const cat = byCategory.get(task.category);
            const overdue = !task.completed && task.dueDate && task.dueDate < DateTime.now().setZone(ZONE).toISODate();
            return <li key={`${task.id}:${task.revision}`} className="planner-task-card" data-planner-draggable={bucket === "pending" && !busy ? "true" : "false"} data-task={JSON.stringify(task)} style={{ "--task-color": cat?.color || "#087f8c" }}>
              <div className="planner-task-card-top"><span className="planner-task-category"><i />{cat?.name || "Uncategorized"}</span><button type="button" className="planner-icon-button" disabled={busy} aria-label={`${task.completed ? "Reopen" : "Complete"} ${task.title}`} onClick={() => saveChange(task, { completed: !task.completed, ...(task.completed && (!task.scheduledStart || task.durationMinutes === null) ? { scheduledStart: null } : {}) })}>{task.completed ? "↶" : "✓"}</button></div>
              <button type="button" className="planner-task-title" disabled={busy} onClick={() => setEditor(task)}>{task.title}</button>
              {task.description && <p className="planner-task-description">{task.description}</p>}
              <div className="planner-task-meta"><span>{task.durationMinutes === null ? "Duration N/A" : `${task.durationMinutes} min`}</span>{task.dueDate && <span className={overdue ? "planner-overdue" : ""}>{overdue ? "Overdue · " : "Due "}{DateTime.fromISO(task.dueDate).toFormat("d LLL")}</span>}</div>
              {task.scheduledStart && <p className="planner-task-scheduled">{task.completed ? "✓ Completed · " : "Scheduled · "}{formatStart(task.scheduledStart)}</p>}
              {!task.scheduledStart && (task.scheduledDate || task.scheduledTime) && <p className="planner-task-scheduled">{task.scheduledDate && DateTime.fromISO(task.scheduledDate).toFormat("d LLL yyyy")}{task.scheduledDate && task.scheduledTime ? " · " : ""}{task.scheduledTime}</p>}
              {bucket === "pending" && <button type="button" className="planner-text-button" disabled={busy} onClick={() => setEditor({ ...task, scheduleRequested: true })}>Choose a time →</button>}
              {bucket === "todo" && <button type="button" className="planner-text-button" disabled={busy} onClick={() => saveChange(task, { scheduledStart: null })}>Return to Pending</button>}
            </li>;
          })}</ul>}
        </div>
        {data.total > 50 && <nav className="planner-pagination" aria-label="Task pages"><button disabled={page === 1} onClick={() => setPage(value => value - 1)}>Previous</button><span>Page {page} of {Math.ceil(data.total / 50)}</span><button disabled={page * 50 >= data.total} onClick={() => setPage(value => value + 1)}>Next</button></nav>}
        <div className="planner-settings-cutout"><button type="button" className="planner-settings-button" aria-label="Manage categories" aria-haspopup="dialog" title="Planner settings" disabled={busy} onClick={() => setManageCategories(true)}><span aria-hidden="true">⚙</span></button></div>
      </aside>
    </div>
    {editor && <PlannerTaskEditor task={editor} categories={categories} onClose={() => setEditor(null)} onSaved={refresh} />}
    {manageCategories && <PlannerCategoryManager categories={categories} onClose={() => setManageCategories(false)} onSaved={async () => { await loadCategories(); if (category) { setCategory(""); setPage(1); } refresh(); }} />}
    {classEvent && <PlannerDialog title="University class" onClose={() => setClassEvent(null)}><h3>{classEvent.title}</h3><p>{formatStart(classEvent.start.toISOString())} (Cairo)</p><p className="planner-class-description">{classEvent.extendedProps.description}</p><p className="planner-hint">University classes are read-only. Your official schedule is managed on the Schedule page.</p></PlannerDialog>}
  </main>;
}
