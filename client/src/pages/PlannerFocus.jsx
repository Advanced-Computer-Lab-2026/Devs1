import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DateTime } from "luxon";
import { getApiErrorMessage } from "../api/authApi";
import { getPlannerFocus, getPlannerFocusTasks, getPlannerFocusHistory, deletePlannerFocusSession, listPlannerTasks, startPlannerFocus, actPlannerFocus, updatePlannerTask } from "../api/plannerApi";
import PlannerNavigationRow from "../components/PlannerNavigationRow";
import useAdvisingFocusNavigationLayout from "../components/useAdvisingFocusNavigationLayout";
import { validInterval, validBreakInterval, pomodoroSegments, currentPomodoroSegment, focusedTimeMs } from "./pomodoro";
import { ratioSegments } from "../../../shared/pomodoroPlan.mjs";
import { NumberWheel } from "../components/EditableTimeInput";
import { taskForeground } from "./plannerTaskStyle";
import DatePicker from "../components/DatePicker";
import { PlannerDialog } from "./PlannerDialogs";
import PlannerExportDialog from "./PlannerExportDialog";
import PlannerSkeleton from "./PlannerSkeleton";
import { SkeletonLine } from "../components/ContentSkeleton";

const ZONE = "Africa/Cairo";
const POMODORO_MINUTES = Array.from({ length: 284 }, (_, index) => 25 + index * 5);
const BREAK_MINUTES = Array.from({ length: 289 }, (_, index) => index * 5);
const TASK_DURATIONS = Array.from({ length: 96 }, (_, index) => (index + 1) * 15);
const validPeriod = (field, value) => field === "breakMinutes" ? validBreakInterval(value) : validInterval(value);
const countdown = milliseconds => {
  const seconds = Math.max(0, Math.ceil(milliseconds / 1000));
  return seconds >= 3600 ? `${Math.floor(seconds / 3600)}:${String(Math.floor(seconds / 60) % 60).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`
    : `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
};
const spent = milliseconds => `${Math.floor(milliseconds / 60000)}m ${Math.floor(milliseconds / 1000) % 60}s`;
function FocusTimeRange({ start, end, endLabel = "End not set" }) {
  const startTime = start ? DateTime.fromISO(start, { zone: ZONE }) : null;
  const endTime = end ? DateTime.fromISO(end, { zone: ZONE }) : null;
  if (!startTime?.isValid) return <span className="planner-focus-time-range">No time set</span>;
  return <span className="planner-focus-time-range" aria-label="Start and end times in Cairo">
    <time dateTime={start} title={startTime.toFormat("d LLL yyyy · h:mm a")}>{startTime.toFormat("h:mm a")}</time>
    <span aria-hidden="true">–</span>
    {endTime?.isValid ? <time dateTime={end} title={endTime.toFormat("d LLL yyyy · h:mm a")}>{endTime.toFormat(startTime.hasSame(endTime, "day") ? "h:mm a" : "h:mm a (d LLL)")}</time> : <span>{endLabel}</span>}
  </span>;
}
function FocusTaskList({ tasks, disabled, selectedId, onChoose, byCategory }) {
  return <ul className="planner-focus-tasks">{tasks.map(task => {
    const category = byCategory.get(task.category);
    const color = category?.color || "#bae6fd";
    const scheduledTime = task.scheduledStart ? DateTime.fromISO(task.scheduledStart, { zone: ZONE }).toFormat("h:mm a") : "No time set";
    const scheduledEnd = task.scheduledStart && task.durationMinutes ? DateTime.fromISO(task.scheduledStart, { zone: ZONE }).plus({ minutes: task.durationMinutes }).toISO() : null;
    return <li key={task.id} className="planner-task-card" data-selected={selectedId === task.id} style={{ "--task-color": color, "--task-foreground": taskForeground(color) }}>
      <button type="button" className="planner-task-open" disabled={disabled || task.completed} aria-label={`${task.completed ? "Completed task" : "Choose"} ${task.title}`} aria-pressed={selectedId === task.id} title={`${scheduledTime} · ${category?.name || "Uncategorized"}`} onClick={() => onChoose(task)}>
        <span className="planner-focus-card-title"><span className="planner-task-title">{task.title}</span><FocusTimeRange start={task.scheduledStart} end={scheduledEnd} /></span><span className="planner-task-duration">{task.completed && "Done · "}{task.durationMinutes ?? "N/A"} min</span>
      </button>
    </li>;
  })}</ul>;
}

function PomodoroRing({ segments, totalMinutes, elapsed, sessionProgress, periodLabel }) {
  return <svg viewBox="0 0 160 160" className="planner-timer-ring" role="progressbar" aria-label="Session progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(sessionProgress * 100)} aria-valuetext={`${Math.round(sessionProgress * 100)}% elapsed, ${periodLabel.toLowerCase()} period. Breaks included.`}>
    <circle className="planner-timer-track" cx="80" cy="80" r="62" />
    {segments.map(segment => {
      const start = segment.startMs / (totalMinutes * 60000) * 100;
      const length = (segment.endMs - segment.startMs) / (totalMinutes * 60000) * 100;
      const gap = segments.length === 1 ? 0 : Math.min(4, length / 2);
      const remainingFraction = Math.min(1, Math.max(0, (segment.endMs - elapsed) / (segment.endMs - segment.startMs)));
      const remainingArc = (length - gap) * remainingFraction;
      const consumedArc = (length - gap) - remainingArc;
      return <circle key={segment.startMs} className={`planner-timer-segment planner-timer-segment-${segment.kind.toLowerCase()}`} cx="80" cy="80" r="62" pathLength="100" strokeDasharray={`${remainingArc} ${100 - remainingArc}`} strokeDashoffset={-start - gap / 2 - consumedArc} opacity={remainingFraction > 0 ? 1 : 0}>
        <title>{segment.kind === "WORK" ? "Focus" : "Break"}: {(segment.endMs - segment.startMs) / 60000} minutes</title>
      </circle>;
    })}
  </svg>;
}

function FocusTimerVisual({ segments, totalMinutes, elapsed, phase = "READY", session, busy = false, loaded = true, canStart = true, onAction, onEditSettings, startRef, preview = false, settings, settingsTitle = "Pomodoro settings", settingsHelp, footerAction, review, animationKey }) {
  const readoutRef = useRef(null), dialContentRef = useRef(null);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const animations = [readoutRef.current, dialContentRef.current].filter(Boolean).map(element => element.animate(
      [{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "translateY(0)" }],
      { duration: 240, easing: "ease-out" },
    ));
    return () => animations.forEach(animation => animation.cancel());
  }, [animationKey]);
  const hasSession = Boolean(session);
  const currentSegment = currentPomodoroSegment(segments, elapsed);
  const periodLabel = currentSegment?.kind === "BREAK" ? "Break" : "Focus";
  const sessionProgress = totalMinutes ? Math.min(1, elapsed / (totalMinutes * 60000)) : 0;
  const workTotal = segments.filter(segment => segment.kind === "WORK").reduce((sum, segment) => sum + segment.endMs - segment.startMs, 0) / 60000;
  const summary = segments.length > 0 && <p className="planner-pomodoro-legend"><span className="planner-pomodoro-work">Focus <strong>{workTotal} min</strong></span><span className="planner-pomodoro-break">Break <strong>{totalMinutes - workTotal} min</strong></span><span>total <strong>{totalMinutes} min</strong></span></p>;
  return <>
    <div className="planner-timer-face">
      <div ref={readoutRef} className="planner-timer-readout">
        {settings ? <>
          <h3 className="planner-timer-settings-title">{settingsTitle}</h3>
          {settingsHelp && <p>{settingsHelp}</p>}
          <div className="planner-timer-configuration">{settings}</div>
          {footerAction && <footer className="planner-timer-ready">{footerAction}</footer>}
        </> : <>
        <div className="planner-timer-heading">
          {review ? <h3 className="planner-timer-review-title">How did it go?</h3> : <span className="planner-timer-label">{`${totalMinutes ? periodLabel : "Timer"}${phase === "PAUSED" ? " · Paused" : ""}`}</span>}
          {onEditSettings && <button type="button" className="planner-timer-edit" aria-label="Edit settings" title="Edit settings" onClick={onEditSettings} disabled={busy || hasSession}>
            <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m9.5 3-.5 2a8 8 0 0 0-2 1.2L5 5.6 2.5 10 4 11.4a8 8 0 0 0 0 2.2L2.5 15 5 19.4l2-.6A8 8 0 0 0 9 20l.5 2h5l.5-2a8 8 0 0 0 2-1.2l2 .6 2.5-4.4-1.5-1.4a8 8 0 0 0 0-2.2l1.5-1.4L19 5.6l-2 .6A8 8 0 0 0 15 5l-.5-2Z" /><circle cx="12" cy="12.5" r="3" /></svg>
          </button>}
        </div>
        <div className={review ? "planner-timer-elapsed" : "planner-timer-time"}>
          {review && <span className="planner-timer-label">Time elapsed</span>}
          <div className="planner-timer-digits" role={preview ? undefined : "timer"} aria-label={phase === "REVIEW" ? "Time elapsed" : `${periodLabel} time remaining`} aria-live="off">{countdown(phase === "REVIEW" ? session.elapsedMs + (session.status === "RUNNING" ? session.remainingMs : 0) : currentSegment ? currentSegment.endMs - elapsed : 0)}</div>
        </div>
        {review || <>
        {summary && <section className="planner-session-breakdown" aria-label="Session breakdown"><h4>Session breakdown</h4>{summary}</section>}
        <footer className="planner-timer-ready planner-timer-actions">
          <button className="planner-primary" type="button" aria-label={preview ? "Preview stop" : "End session"} disabled={preview || busy || !hasSession || phase === "REVIEW"} onClick={() => onAction?.("end")}>End session</button>
        </footer>
        </>}
        </>}
      </div>
      <div className="planner-timer-dial-slot"><div className="planner-timer-dial">
        <div ref={dialContentRef} className="planner-timer-dial-content">
        <PomodoroRing segments={segments} totalMinutes={totalMinutes} elapsed={elapsed} sessionProgress={sessionProgress} periodLabel={periodLabel} />
        {settings ? <div className="planner-timer-center-summary">{summary}</div> : <button ref={startRef} type="button" className="planner-timer-toggle" aria-label={preview ? "Preview play" : phase === "READY" ? "Start focus" : phase === "PAUSED" ? "Resume" : phase === "REVIEW" ? "Session ended" : "Pause"} disabled={preview || busy || !loaded || phase === "REVIEW" || (phase === "READY" && !canStart)} onClick={() => onAction?.(phase === "READY" ? "start" : phase === "PAUSED" ? "resume" : "pause")}>
          <svg viewBox="0 0 24 24" aria-hidden="true">{phase === "RUNNING" ? <><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="5" width="4" height="14" rx="1" /></> : phase === "REVIEW" ? <path d="m5 12 4 4L19 6" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" /> : <path d="M8 5v14l11-7z" />}</svg>
        </button>}
      </div></div></div>
      {!settings && footerAction && <footer className="planner-timer-ready">{footerAction}</footer>}
    </div>
  </>;
}

export default function PlannerFocus({ active, reload: externalReload, onTasksChanged, onScheduleTask, onManageCategories, onEditTask, categories = [] }) {
  const byCategory = useMemo(() => new Map(categories.map(category => [category._id, category])), [categories]);
  const [session, setSession] = useState(null), [recent, setRecent] = useState([]);
  const [historyDate, setHistoryDate] = useState(""), [historyPage, setHistoryPage] = useState(1);
  const [history, setHistory] = useState({ sessions: [], total: 0, pageSize: 50 });
  const [historyLoading, setHistoryLoading] = useState(false), [historyError, setHistoryError] = useState("");
  const [deleteTarget, setDeleteTarget] = useState(null), [deletingSession, setDeletingSession] = useState(false), [sessionDeleteError, setSessionDeleteError] = useState("");
  const deleteLock = useRef(false), historyCalendar = useRef(null);
  const [loaded, setLoaded] = useState(false), [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState(""), [actionError, setActionError] = useState("");
  const [clock, setClock] = useState(() => Date.now()), [offset, setOffset] = useState(0);
  const [reload, setReload] = useState(0), [todayPage, setTodayPage] = useState(1);
  const [today, setToday] = useState({ tasks: [], total: 0, pageSize: 50 });
  const [taskDate, setTaskDate] = useState("");
  const [todayLoading, setTodayLoading] = useState(true), [todayError, setTodayError] = useState("");
  const [picker, setPicker] = useState(false), [pendingSearch, setPendingSearch] = useState(""), [pendingQuery, setPendingQuery] = useState("");
  const [pendingPage, setPendingPage] = useState(1), [pending, setPending] = useState({ tasks: [], total: 0, pageSize: 50 });
  const [pendingLoading, setPendingLoading] = useState(false), [pendingError, setPendingError] = useState("");
  const [selected, setSelected] = useState(null);
  const [preparedTask, setPreparedTask] = useState(null);
  const timerStart = useRef(null), workInput = useRef(null);
  const previousWork = useRef(25);
  const [intervals, setIntervals] = useState({ workMinutes: 25, breakMinutes: 5 });
  const [draftDuration, setDraftDuration] = useState(60);
  const validDuration = Number.isInteger(draftDuration) && draftDuration >= 15 && draftDuration <= 1440 && draftDuration % 15 === 0;
  const duration = selected?.durationMinutes;
  const isShortTask = duration === 15;
  const validIntervals = validInterval(intervals.workMinutes) && validBreakInterval(intervals.breakMinutes) && (isShortTask ? intervals.workMinutes === 15 && intervals.breakMinutes === 0 : intervals.workMinutes >= 25);
  const hasDuration = Number.isInteger(duration) && duration >= 15 && duration <= 1440 && duration % 15 === 0;
  const workLocked = hasDuration && intervals.breakMinutes === 0;
  const exceedsDuration = hasDuration && validIntervals && Number(intervals.workMinutes) + Number(intervals.breakMinutes) > duration;
  const lock = useRef(false), stateRequest = useRef(0), startRequest = useRef(null), sessionPanel = useRef(null), taskDetails = useRef(null);
  const currentDay = DateTime.fromMillis(clock + offset, { zone: ZONE }).toISODate();
  const selectedTaskDate = taskDate || currentDay;
  const [pdfDate, setPdfDate] = useState(null);
  const navigationGrid = useRef(null);
  useAdvisingFocusNavigationLayout(navigationGrid, active);
  const [todayLoadedKey, setTodayLoadedKey] = useState("");
  const [pendingLoadedKey, setPendingLoadedKey] = useState("");
  const todayKey = JSON.stringify([selectedTaskDate, todayPage]);
  const pendingKey = JSON.stringify([pendingQuery, pendingPage]);
  const todaySkeleton = todayLoadedKey !== todayKey && !todayError;
  const pendingSkeleton = pendingLoadedKey !== pendingKey && !pendingError;
  const sessionSkeleton = !loaded && !loadError;
  const selectedSessionDate = historyDate || currentDay;
  const viewingToday = selectedSessionDate === currentDay;
  const remaining = session ? session.status === "RUNNING" ? Math.max(0, Date.parse(session.deadline) - clock - offset) : session.remainingMs : (hasDuration ? duration * 60000 : 0);
  const phase = session?.status === "RUNNING" && remaining <= 0 ? "REVIEW" : session?.status || "READY";
  const totalMinutes = session?.durationMinutes || (hasDuration ? duration : 0);
  const segments = useMemo(() => session && Number.isInteger(session.breakCount)
    ? ratioSegments(totalMinutes, session.totalBreakMinutes, session.breakCount)
    : pomodoroSegments(totalMinutes, session ? session.workMinutes ?? totalMinutes : intervals.workMinutes, session ? session.breakMinutes ?? 0 : intervals.breakMinutes), [session, totalMinutes, intervals]);
  const validPlan = segments.length > 0 && (session || (hasDuration && validIntervals && !exceedsDuration));
  const elapsed = Math.max(0, totalMinutes * 60000 - remaining);
  const currentSegment = currentPomodoroSegment(segments, elapsed);
  const periodLabel = currentSegment?.kind === "BREAK" ? "Break" : "Focus";
  const changeInterval = (field, value) => {
    setIntervals(previous => {
      if (hasDuration && field === "breakMinutes") {
        if (value === 0) {
          if (previous.breakMinutes !== 0) previousWork.current = previous.workMinutes;
          return { workMinutes: duration, breakMinutes: 0 };
        }
        if (previous.breakMinutes === 0) return { workMinutes: Math.max(25, Math.min(previousWork.current, duration - value)), breakMinutes: value };
      }
      if (hasDuration && field === "workMinutes" && previous.breakMinutes === 0) return previous;
      return { ...previous, [field]: value };
    });
    startRequest.current = null;
  };
  const hasSession = Boolean(session);
  const showTimer = hasSession || !selected || Boolean(isShortTask || preparedTask === selected.id);
  const prepareTimer = event => {
    event.preventDefault();
    if (!selected || !hasDuration || !validPlan || busy) return;
    setPreparedTask(selected.id); setActionError("");
    requestAnimationFrame(() => timerStart.current?.focus({ preventScroll: true }));
  };
  const editIntervals = () => {
    setPreparedTask(null); startRequest.current = null;
    requestAnimationFrame(() => workInput.current?.querySelector('[role="spinbutton"], input')?.focus({ preventScroll: true }));
  };
  useEffect(() => { if (active && hasSession) sessionPanel.current?.scrollIntoView({ block: "nearest" }); }, [active, hasSession]);
  const loadState = useCallback(signal => {
    if (lock.current) return Promise.resolve();
    const request = ++stateRequest.current;
    return getPlannerFocus(signal).then(response => {
      if (signal?.aborted || request !== stateRequest.current || lock.current) return;
      setSession(response.data.session || null); setRecent(response.data.recentSessions || []); setLoadError(""); setLoaded(true);
      if (response.data.session) setOffset(Date.parse(response.data.session.serverNow) - Date.now());
      setClock(Date.now());
    }).catch(error => { if (error.code !== "ERR_CANCELED" && request === stateRequest.current) setLoadError(getApiErrorMessage(error, "Unable to load your focus session.")); });
  }, []);
  useEffect(() => { const controller = new AbortController(); void loadState(controller.signal); return () => controller.abort(); }, [loadState, reload, externalReload, active]);
  useEffect(() => {
    if (!active || viewingToday) return;
    const controller = new AbortController();
    getPlannerFocusHistory(selectedSessionDate, historyPage, controller.signal).then(response => {
      if (!controller.signal.aborted) {
        setHistory(response.data); setHistoryError("");
        if (historyPage > 1 && !response.data.sessions.length) setHistoryPage(Math.max(1, Math.ceil(response.data.total / 50)));
      }
    }).catch(error => { if (error.code !== "ERR_CANCELED" && !controller.signal.aborted) setHistoryError(getApiErrorMessage(error, "Unable to load sessions for this date.")); })
      .finally(() => { if (!controller.signal.aborted) setHistoryLoading(false); });
    return () => controller.abort();
  }, [active, viewingToday, selectedSessionDate, historyPage, reload, externalReload]);
  useEffect(() => {
    if (!active && session?.status !== "RUNNING") return;
    const timer = setInterval(() => setClock(Date.now()), 500);
    return () => clearInterval(timer);
  }, [active, session?.status]);
  useEffect(() => {
    if (!active && !hasSession) return;
    const refresh = () => { if (!document.hidden) void loadState(); };
    const timer = setInterval(refresh, 15000);
    window.addEventListener("focus", refresh); document.addEventListener("visibilitychange", refresh);
    return () => { clearInterval(timer); window.removeEventListener("focus", refresh); document.removeEventListener("visibilitychange", refresh); };
  }, [active, hasSession, loadState]);
  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    getPlannerFocusTasks(todayPage, controller.signal, selectedTaskDate).then(response => {
      if (!controller.signal.aborted) { setToday({ tasks: [], total: 0, pageSize: 50, ...response.data }); setTodayError(""); setTodayLoadedKey(JSON.stringify([selectedTaskDate, todayPage])); }
      if (!controller.signal.aborted && todayPage > 1 && !response.data.tasks?.length) setTodayPage(Math.max(1, Math.ceil(response.data.total / 50)));
    }).catch(error => { if (error.code !== "ERR_CANCELED" && !controller.signal.aborted) setTodayError(getApiErrorMessage(error, "Unable to load tasks for this date.")); })
      .finally(() => { if (!controller.signal.aborted) setTodayLoading(false); });
    return () => controller.abort();
  }, [active, selectedTaskDate, todayPage, reload, externalReload]);
  useEffect(() => { const timer = setTimeout(() => { setPendingQuery(pendingSearch); setPendingPage(1); }, 250); return () => clearTimeout(timer); }, [pendingSearch]);
  useEffect(() => {
    if (!picker || !active) return;
    const controller = new AbortController();
    listPlannerTasks({ bucket: "pending", search: pendingQuery, page: pendingPage, sort: "date" }, controller.signal).then(response => {
      if (!controller.signal.aborted) { setPending({ tasks: [], total: 0, pageSize: 50, ...response.data }); setPendingError(""); setPendingLoadedKey(JSON.stringify([pendingQuery, pendingPage])); }
      if (!controller.signal.aborted && pendingPage > 1 && !response.data.tasks?.length) setPendingPage(Math.max(1, Math.ceil(response.data.total / 50)));
    }).catch(error => { if (error.code !== "ERR_CANCELED") setPendingError(getApiErrorMessage(error, "Unable to load pending tasks.")); })
      .finally(() => { if (!controller.signal.aborted) setPendingLoading(false); });
    return () => controller.abort();
  }, [active, picker, pendingQuery, pendingPage, reload, externalReload]);
  const choose = task => {
    if (session || busy || task.completed) return;
    previousWork.current = 25;
    setDraftDuration(60);
    setSelected(task); setIntervals(task.durationMinutes === 15 ? { workMinutes: 15, breakMinutes: 0 } : { workMinutes: 25, breakMinutes: 5 }); setPreparedTask(null); startRequest.current = null; setActionError("");
    requestAnimationFrame(() => sessionPanel.current?.scrollIntoView({ block: "nearest" }));
  };
  const saveDuration = async event => {
    event.preventDefault();
    if (lock.current || !loaded || !selected || hasSession || !validDuration) return;
    lock.current = true; stateRequest.current++; setBusy(true); setActionError("");
    try {
      const response = await updatePlannerTask(selected, { durationMinutes: draftDuration });
      const task = response.data.task;
      setSelected(task); setPreparedTask(null); startRequest.current = null; previousWork.current = 25;
      setIntervals(task.durationMinutes === 15 ? { workMinutes: 15, breakMinutes: 0 } : { workMinutes: 25, breakMinutes: 5 });
      setReload(value => value + 1); onTasksChanged();
    } catch (error) {
      const message = getApiErrorMessage(error, "Unable to save the task duration. Try again.");
      setActionError(error.response?.status === 409 ? `${message} Select the task again to reload its details.` : message);
      setReload(value => value + 1);
    } finally { lock.current = false; setBusy(false); }
  };
  const run = async (action, outcome) => {
    if (lock.current) return;
    if (action === "start" && (!selected || !hasDuration)) { setActionError("Set a planned duration for this task before starting focus."); return; }
    if (action === "start" && !validPlan) { setActionError("Choose work and break times that fit the task duration."); return; }
    lock.current = true; stateRequest.current++; setBusy(true); setActionError("");
    try {
      let response;
      if (action === "start") {
        const workMinutes = workLocked ? duration : intervals.workMinutes;
        const signature = `${selected.id}:${duration}:${workMinutes}:${intervals.breakMinutes}`;
        if (startRequest.current?.signature !== signature) startRequest.current = { signature, id: crypto.randomUUID() };
        response = await startPlannerFocus({ taskId: selected.id, workMinutes, breakMinutes: intervals.breakMinutes, requestId: startRequest.current.id });
      } else response = await actPlannerFocus(session, action, outcome);
      const saved = response.data.session;
      setSession(saved.status === "FINISHED" ? null : saved); setClock(Date.now()); setOffset(Date.parse(saved.serverNow) - Date.now());
      if (saved.status === "FINISHED") {
        setSelected(null); setPreparedTask(null); startRequest.current = null; setTodayPage(1); onTasksChanged();
        if (outcome === "SCHEDULE" && saved.task && !saved.task.completed) onScheduleTask(saved.task);
      }
      setReload(value => value + 1);
    } catch (error) {
      setActionError(getApiErrorMessage(error, "Unable to update the focus session. Try again."));
      setReload(value => value + 1);
    } finally { lock.current = false; setBusy(false); }
  };
  const pageButtons = (data, value, change) => data.total > data.pageSize && <nav className="planner-focus-pagination" aria-label={data === history ? "Session history pages" : picker && data === pending ? "Pending task pages" : "Task pages"}>
    <button type="button" disabled={value === 1} onClick={() => change(value - 1)}>Previous</button><span>Page {value} of {Math.ceil(data.total / data.pageSize)}</span><button type="button" disabled={value * data.pageSize >= data.total} onClick={() => change(value + 1)}>Next</button>
  </nav>;
  const changeTaskDate = date => {
    if ((date || currentDay) === selectedTaskDate) return;
    setTaskDate(date); setTodayPage(1); setTodayError(""); setTodayLoading(true);
    setToday({ tasks: [], total: 0, pageSize: 50 });
  };
  const intervalControls = <div className="planner-form-row planner-pomodoro-fields">
                {[{ field: "workMinutes", label: "Work" }, { field: "breakMinutes", label: "Break" }].map(({ field, label }) => <div key={field} className="planner-field">
                  <div ref={field === "workMinutes" ? workInput : null} className="editable-time-input planner-duration-input" data-invalid={!validPeriod(field, intervals[field]) || exceedsDuration}>
                    <label htmlFor={`pomodoro-${field}`} className="planner-time-label">{label}:</label>
                    <NumberWheel id={`pomodoro-${field}`} values={field === "workMinutes" ? POMODORO_MINUTES : BREAK_MINUTES} value={field === "workMinutes" && workLocked ? duration : Number(intervals[field])} label={`${label} (minutes)`} disabled={busy} readOnly={field === "workMinutes" && workLocked} wrap={false} padded={false} maxDigits={4}
                      maxValue={hasDuration ? Math.max(field === "workMinutes" ? 25 : 0, duration - Number(field === "breakMinutes" && workLocked ? 25 : intervals[field === "workMinutes" ? "breakMinutes" : "workMinutes"])) : undefined}
                      describedBy={exceedsDuration ? "pomodoro-duration-error" : undefined} invalid={!validPeriod(field, intervals[field]) || exceedsDuration}
                      onChange={value => changeInterval(field, Math.max(field === "workMinutes" ? 25 : 0, Math.round(value / 5) * 5))} />
                    <span className="planner-duration-unit">min</span>
                  </div>
                </div>)}
              </div>;
  const todaysSessions = session && DateTime.fromISO(session.createdAt || "").setZone(ZONE).toISODate() === currentDay ? [{ ...session, elapsedMs: elapsed }, ...recent] : recent;
  const historyMatches = history.date === selectedSessionDate && history.page === historyPage;
  const displayedSessions = viewingToday ? todaysSessions : historyMatches ? history.sessions : [];
  const sessionsLoading = viewingToday ? !loaded : historyLoading || (!historyMatches && !historyError);
  const sessionsError = viewingToday ? loadError : historyError;
  const changeSessionDate = date => {
    if ((date || currentDay) === selectedSessionDate && historyPage === 1) return;
    setHistoryDate(date); setHistoryPage(1); setHistoryError(""); setHistoryLoading(true);
  };
  const removeSession = async () => {
    if (!deleteTarget || deleteLock.current) return;
    deleteLock.current = true; setDeletingSession(true); setSessionDeleteError("");
    try {
      await deletePlannerFocusSession(deleteTarget);
      stateRequest.current++;
      setRecent(items => items.filter(item => item.id !== deleteTarget.id));
      setHistory(data => ({ ...data, sessions: data.sessions.filter(item => item.id !== deleteTarget.id), total: data.sessions.some(item => item.id === deleteTarget.id) ? Math.max(0, data.total - 1) : data.total }));
      setDeleteTarget(null);
      if (!viewingToday) setHistoryLoading(true);
      setReload(value => value + 1);
      requestAnimationFrame(() => historyCalendar.current?.querySelector(".rounded-date-calendar-button")?.focus({ preventScroll: true }));
    } catch (error) {
      setSessionDeleteError(getApiErrorMessage(error, "Unable to delete this session. Try again."));
    } finally { deleteLock.current = false; setDeletingSession(false); }
  };
  const displayedTask = session ? session.task : selected;
  const displayedCategory = byCategory.get(displayedTask?.category);
  const categoryColor = displayedCategory?.color || "#bae6fd";
  const recordedFocus = todaysSessions.filter(item => item.taskId === displayedTask?.id).reduce((sum, item) => sum + focusedTimeMs(item), 0);
  const editTask = () => onEditTask?.(displayedTask, saved => {
    setSelected(saved && !saved.completed ? saved : null);
    if (!saved || saved.completed || saved.durationMinutes !== displayedTask.durationMinutes) {
      setPreparedTask(null); startRequest.current = null; previousWork.current = 25;
      setIntervals(saved?.durationMinutes === 15 ? { workMinutes: 15, breakMinutes: 0 } : { workMinutes: 25, breakMinutes: 5 });
    }
  });
  return <section className="planner-focus-view directory-scrollbar" hidden={!active} id="planner-focus-panel" aria-label="Focus">
    <h1 className="planner-sr-only">Focus on today</h1>
    <div className="planner-focus-grid" ref={navigationGrid}>
      <aside className="planner-focus-panel planner-focus-agenda planner-focus-sessions planner-work-section" aria-label="Focus session history">
        <header className="planner-focus-navigation"><PlannerNavigationRow /></header>
        <div className="planner-focus-panel-heading">
        <div className="planner-focus-heading-title"><h2>Sessions</h2><span>{sessionsLoading && !displayedSessions.length && !sessionsError ? <SkeletonLine width="18px" /> : viewingToday ? todaysSessions.length : historyMatches ? history.total : 0}</span></div>
        <div ref={historyCalendar} className="planner-focus-history-calendar">
          <button type="button" className="planner-focus-history-today" aria-label="Show today's sessions" disabled={viewingToday} onClick={() => changeSessionDate("")}>Today</button>
          <DatePicker iconOnly label="Session date" value={selectedSessionDate} max={currentDay} onChange={event => changeSessionDate(event.target.value)} />
        </div>
        </div>
        <div className="planner-focus-agenda-scroll directory-scrollbar" aria-busy={sessionsLoading && !sessionsError}>
          {sessionsLoading && displayedSessions.length > 0 && !sessionsError && <span className="planner-sr-only" role="status">Refreshing sessions…</span>}
          {sessionsLoading && !displayedSessions.length && !sessionsError ? <PlannerSkeleton variant="sessions" label="Loading sessions…" /> : sessionsError ? <p className="planner-error" role="alert">{sessionsError}<button type="button" onClick={() => { setHistoryError(""); setHistoryLoading(true); setReload(value => value + 1); }}>Retry sessions</button></p> : displayedSessions.length ? <ul className="planner-focus-history" aria-label={viewingToday ? "Today's sessions" : `Sessions for ${selectedSessionDate}`}>{displayedSessions.map(item => {
            const color = byCategory.get(item.task?.category)?.color || "#bae6fd";
            const status = item.outcome === "COMPLETE" ? "Task finished" : item.outcome === "SCHEDULE" ? "Scheduled another session" : item.outcome === "LATER" ? "Continue later" : item.status === "REVIEW" ? "Awaiting review" : item.status === "PAUSED" ? "Paused" : "In progress";
            return <li key={item.id} className="planner-task-card" style={{ "--task-color": color, "--task-foreground": taskForeground(color) }}>
              <span><span className="planner-focus-card-title"><strong>{item.taskTitle}</strong><FocusTimeRange start={item.createdAt} end={item.endedAt} endLabel={item.status === "PAUSED" ? "Paused" : "Not ended"} /></span><small>{status}</small></span>
              <div className="planner-focus-history-actions"><span>{spent(item.elapsedMs)}</span><button type="button" className="planner-focus-history-delete" aria-label={`Delete session for ${item.taskTitle}`} title={item.status === "FINISHED" ? "Delete session" : "End and review this session before deleting it"} disabled={deletingSession || item.status !== "FINISHED"} onClick={() => { setDeleteTarget(item); setSessionDeleteError(""); }}><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18M9 6V4h6v2M5 6l1 15h12l1-15M10 10v7m4-7v7" /></svg></button></div>
            </li>;
          })}</ul> : <div className="planner-focus-empty"><p>{viewingToday ? "No sessions yet today." : "No sessions on this date."}</p><p>{viewingToday ? "Start a task to begin your first session." : "Choose another date to view your sessions."}</p></div>}
          {!viewingToday && !historyLoading && !historyError && pageButtons(history, historyPage, setHistoryPage)}
        </div>
      </aside>
      <aside className="planner-focus-panel planner-focus-agenda planner-focus-task-sidebar planner-work-section" aria-label={`Focus tasks for ${selectedTaskDate}`}>
        <div className="planner-filter-cutout planner-focus-download-cutout"><button type="button" className="planner-download-button" aria-label="Download Focus sheet" title="Download Focus sheet" onClick={() => setPdfDate(selectedTaskDate)}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3v12m-4-4 4 4 4-4M4 17v3h16v-3" /></svg></button></div>
        <div className="planner-focus-panel-heading">
          <div className="planner-focus-heading-title">
            <h2>Tasks</h2>
            <span>{todaySkeleton ? <SkeletonLine width="18px" /> : today.total}</span>
          </div>
          <div className="planner-focus-task-calendar">

            <button type="button" className="planner-focus-history-today" aria-label="Show today's tasks" disabled={selectedTaskDate === currentDay} onClick={() => changeTaskDate("")}>Today</button>
            <DatePicker iconOnly label="Task date" value={selectedTaskDate} onChange={event => changeTaskDate(event.target.value)} />
          </div>
        </div>
        <div className="planner-focus-agenda-scroll directory-scrollbar" aria-busy={todaySkeleton || (todayLoading && !todayError)}>
        {todayLoading && !todaySkeleton && !todayError && <span className="planner-sr-only" role="status">Refreshing tasks…</span>}
        {todaySkeleton ? <PlannerSkeleton label="Loading tasks…" /> : todayError ? <p className="planner-error" role="alert">{todayError}<button type="button" onClick={() => { setTodayError(""); setTodayLoading(true); setReload(value => value + 1); }}>Retry tasks</button></p> : today.tasks.length ? <FocusTaskList byCategory={byCategory} tasks={today.tasks} disabled={hasSession || busy} selectedId={session?.task?.id || selected?.id} onChoose={choose} /> : <div className="planner-focus-empty"><p>{selectedTaskDate === currentDay ? "Nothing planned for today." : "Nothing planned for this date."}</p><p>Pick a Pending task below, or add a date in Plan.</p></div>}
        {pageButtons(today, todayPage, setTodayPage)}

        {picker && <div id="planner-focus-pending" className="planner-focus-pending" aria-busy={pendingSkeleton || (pendingLoading && !pendingError)}><label>Search Pending tasks<input type="search" value={pendingSearch} maxLength={160} onChange={event => { setPendingSearch(event.target.value); setPendingError(""); setPendingLoading(true); }} /></label>
          {pendingLoading && !pendingSkeleton && !pendingError && <span className="planner-sr-only" role="status">Refreshing pending tasks…</span>}
          {pendingSkeleton ? <PlannerSkeleton label="Loading pending tasks…" /> : pendingError ? <p className="planner-error" role="alert">{pendingError}<button type="button" onClick={() => { setPendingError(""); setPendingLoading(true); setReload(value => value + 1); }}>Retry pending tasks</button></p> : pending.tasks.length ? <FocusTaskList byCategory={byCategory} tasks={pending.tasks} disabled={hasSession || busy} selectedId={session?.task?.id || selected?.id} onChoose={choose} /> : <p>No matching Pending tasks.</p>}
          {pageButtons(pending, pendingPage, setPendingPage)}
        </div>}
        </div>
        <div className="planner-add-task-action"><button type="button" className="planner-focus-pending-button" aria-expanded={picker} aria-controls="planner-focus-pending" disabled={Boolean(session) || busy} onClick={() => { setPicker(value => !value); setPendingLoading(true); }}>Pick a Pending task</button></div>
        <div className="planner-settings-cutout"><button type="button" className="planner-settings-button" aria-label="Manage categories" onClick={onManageCategories}><span aria-hidden="true">⚙</span></button></div>
      </aside>
      <div className="planner-focus-main">
        <section ref={taskDetails} className="planner-focus-panel planner-focus-details" aria-labelledby="focus-details-heading">
          <div className="planner-focus-details-heading">
            <h2 id="focus-details-heading">Task details</h2>
            {displayedTask && onEditTask && <button type="button" className="planner-focus-edit-task" aria-label="Edit task" title="Edit task" disabled={busy || hasSession} onClick={editTask}><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m16 3 5 5-12 12-6 1 1-6L16 3Z" /><path d="m13 6 5 5" /></svg></button>}
          </div>
          {sessionSkeleton ? <PlannerSkeleton variant="details" label="Loading task details…" /> : <>
          <div className="planner-focus-task-title-row">
            <h3>{session?.taskTitle || displayedTask?.title || "Choose a task to begin"}</h3>
          </div>
          {displayedTask ? <>
            <span className="planner-focus-category" style={{ background: categoryColor, color: taskForeground(categoryColor) }}>{displayedCategory?.name || "Uncategorized"}</span>
            <div className="planner-focus-description-block"><h4>Description</h4><p className="planner-focus-description">{displayedTask.description || "No description added for this task."}</p></div>
            <dl className="planner-focus-task-meta">
              <div><dt>Scheduled</dt><dd>{displayedTask.scheduledStart ? DateTime.fromISO(displayedTask.scheduledStart, { zone: ZONE }).toFormat("d LLL yyyy · h:mm a") : displayedTask.scheduledDate ? `${DateTime.fromISO(displayedTask.scheduledDate).toFormat("d LLL yyyy")} · Time not set` : "Not scheduled"}</dd></div>
              <div><dt>Due date</dt><dd>{displayedTask.dueDate ? DateTime.fromISO(displayedTask.dueDate).toFormat("d LLL yyyy") : "No due date"}</dd></div>
              <div><dt>Planned duration</dt><dd>{displayedTask.durationMinutes ? `${displayedTask.durationMinutes} minutes` : "Not set"}</dd></div>
              <div className="planner-focus-recorded"><dt>Focus in today's sessions</dt><dd>{loaded && !loadError ? spent(recordedFocus) : "Unavailable"}</dd><small>Break time excluded</small></div>
            </dl>
          </> : <p className="planner-focus-copy">Choose one of today's tasks or pick a Pending task to see its details.</p>}
          </>}
        </section>
        <div className="planner-focus-timer-cutout">
        <section ref={sessionPanel} className="planner-focus-panel planner-focus-session" aria-label="Focus session">
          {loadError && <p className="planner-error" role="alert">{loadError}<button type="button" onClick={() => { setLoadError(""); setReload(value => value + 1); }}>Retry focus session</button></p>}
          {actionError && <p className="planner-error" role="alert">{actionError}</p>}
          {sessionSkeleton ? <PlannerSkeleton variant="timer" label="Loading your session…" /> : <>
          <h2 className="planner-sr-only">{totalMinutes === 15 ? "Task timer" : "Pomodoro timer"}</h2>
          <form className={`planner-form planner-pomodoro-shell${showTimer ? "" : " planner-pomodoro-setup"}`} aria-label={showTimer ? "Focus timer" : hasDuration ? "Pomodoro settings" : "Task duration"} onSubmit={event => {
            if (showTimer) event.preventDefault();
            else if (hasDuration) prepareTimer(event);
            else void saveDuration(event);
          }}>
            {!showTimer && hasDuration && !validIntervals && <p className="planner-error" role="alert">Use 5-minute steps: work 25–1440 minutes, break 0–1440 minutes.</p>}
            {!showTimer && exceedsDuration && <p id="pomodoro-duration-error" className="planner-error" role="alert">Work and break times together cannot exceed the task duration ({duration} minutes).</p>}
            <div className={`planner-timer planner-pomodoro-timer-card ${showTimer ? "planner-pomodoro-reveal" : "planner-pomodoro-timer-preview"}`}>
              <FocusTimerVisual segments={segments} totalMinutes={totalMinutes} elapsed={elapsed} phase={phase} session={session} busy={busy} loaded={loaded} canStart={Boolean(selected && hasDuration && validPlan)} onAction={action => void run(action)} onEditSettings={selected && showTimer && !isShortTask && phase !== "REVIEW" ? editIntervals : undefined} startRef={timerStart}
                animationKey={`${session?.task?.id || selected?.id || session?.id || "idle"}:${showTimer ? phase : hasDuration ? "settings" : "duration"}:${periodLabel}:${active}`}
                preview={!showTimer}
                settingsTitle={hasDuration ? "Pomodoro settings" : "Task duration"}
                settingsHelp={!hasDuration ? "Set a duration to start this task." : undefined}
                settings={!showTimer ? hasDuration ? intervalControls : <div className="planner-field">
                  <label htmlFor="focus-task-duration" className="planner-time-label">Duration</label>
                  <div className="editable-time-input planner-duration-input">
                    <NumberWheel id="focus-task-duration" values={TASK_DURATIONS} value={draftDuration} label="Task duration" disabled={busy || !loaded} wrap={false} padded={false} maxDigits={4} onChange={value => setDraftDuration(Math.max(15, Math.round(value / 15) * 15))} />
                    <span className="planner-duration-unit">min</span>
                  </div>
                </div> : undefined}
                footerAction={!showTimer ? <button type="submit" className="planner-primary" disabled={busy || !loaded || (hasDuration ? !validPlan : !validDuration)}>{hasDuration ? "Ready" : busy ? "Saving…" : "Save duration"}</button> : undefined}
                review={phase === "REVIEW" ? <div className="planner-focus-review">
                {!session.task && <p className="planner-focus-copy">This task was deleted. You can still save your session with Continue later.</p>}
                <div className="planner-focus-actions"><button type="button" disabled={busy || !session.task} onClick={() => void run("review", "COMPLETE")}>Task finished</button><button type="button" disabled={busy} onClick={() => void run("review", "LATER")}>Continue later</button><button type="button" className="planner-primary" disabled={busy || !session.task || session.task.completed} onClick={() => void run("review", "SCHEDULE")}>Schedule another session</button></div>
              </div> : null} />
            </div>
          </form>
            <p className="planner-timer-status" role="status" hidden={!showTimer}>{phase === "READY" ? selected ? hasDuration ? totalMinutes === 15 ? "Press play when you’re ready to focus." : "Press play when you’re ready to focus. Work and breaks switch automatically." : "Set a planned duration for this task before starting focus." : "Choose a task to start your timer." : phase === "REVIEW" ? "Session ended. Review your work." : totalMinutes === 15 ? phase === "PAUSED" ? "Timer paused." : "Timer running." : phase === "PAUSED" ? `${periodLabel} timer paused.` : currentSegment?.kind === "BREAK" ? currentSegment === segments.at(-1) ? "Break time. Your session ends after this break." : "Break time. Your next focus period starts automatically." : "Focus time. Your breaks are included in the session."}</p>
          </>}
        </section>
        </div>
      </div>
    </div>
    {deleteTarget && <PlannerDialog title="Delete session" busy={deletingSession} onClose={() => { if (!deletingSession) setDeleteTarget(null); }}>
      <p className="planner-focus-copy">Delete the session for “{deleteTarget.taskTitle}” from your history?</p>
      {sessionDeleteError && <p className="planner-error" role="alert">{sessionDeleteError}</p>}
      <div className="planner-session-delete-actions"><button type="button" disabled={deletingSession} onClick={() => setDeleteTarget(null)}>Cancel</button><button type="button" className="planner-danger" disabled={deletingSession} onClick={() => void removeSession()}>{deletingSession ? "Deleting…" : "Confirm delete"}</button></div>
    </PlannerDialog>}
    {pdfDate && <PlannerExportDialog kind="focus" initialDate={pdfDate} onClose={() => setPdfDate(null)} />}
  </section>;
}
