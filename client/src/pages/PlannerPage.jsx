import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import FullCalendar from "@fullcalendar/react";
import dayGridPlugin from "@fullcalendar/daygrid";
import timeGridPlugin from "@fullcalendar/timegrid";
import interactionPlugin, { Draggable } from "@fullcalendar/interaction";
import luxonPlugin from "@fullcalendar/luxon3";
import { DateTime } from "luxon";
import { useAuth } from "../context/useAuth";
import PlannerNavigationRow from "../components/PlannerNavigationRow";
import { getApiErrorMessage } from "../api/authApi";
import { getPlannerEvents, listPlannerTasks, listPlannerCategories, updatePlannerTask } from "../api/plannerApi";
import { PlannerDialog, PlannerTaskEditor, PlannerCategoryManager } from "./PlannerDialogs";
import PlannerClassDialog from "./PlannerClassDialog";
import PlannerExportDialog from "./PlannerExportDialog";
import PlannerSkeleton from "./PlannerSkeleton";
import { createPlannerDragPreview } from "./plannerDragPreview";
import { createPlannerListMotion } from "./plannerListMotion";
import { animatePlannerPendingTransfer } from "./plannerPendingTransfer";
import { revealPlannerCalendarTransfer } from "./plannerCalendarTransfer";
import { DEFAULT_TASK_FILTERS, matchesTaskFilters, comparePlannerTasks, matchesCalendarFilters, matchesCategoryFilter } from "./plannerTaskFilters";
import DatePicker from "../components/DatePicker";
import PlannerFocus from "./PlannerFocus";
import { taskForeground as contrast } from "./plannerTaskStyle";
import { showFocusSessionRequired } from "./plannerFocusFeedback";
import "./directoryScrollbar.css";
import "./planner.css";
import "./plannerFocus.css";

const ZONE = "Africa/Cairo";
const tabs = [["pending", "Pending"], ["todo", "To do"], ["done", "Done"]];
const formatStart = value => DateTime.fromISO(value, { zone: ZONE }).toFormat("d LLL · h:mm a");
export default function PlannerPage() {
  const { user } = useAuth();
  return user?.role === "STUDENT" && ["NORMAL", "ADVISING"].includes(user.studentType) ? <PlannerWorkspace key={user.id} studentType={user.studentType} /> : <Navigate to="/home" replace />;
}
function PlannerWorkspace({ studentType }) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const mode = pathname === "/my/planner/focus" ? "focus" : "plan";
  const [focusReload, setFocusReload] = useState(0);
  const dragPreview = useRef(null);
  const calendarDrag = useRef(null), unscheduleHandler = useRef(null);
  const pendingFlights = useRef(new Map());
  const calendarFlights = useRef(new Map());
  const droppedEvents = useRef(new Map());
  const pendingTransfers = useRef(new Map());
  const scheduledTransfers = useRef(new Map());
  const [departingIds, setDepartingIds] = useState([]);
  const [pendingArrivals, setPendingArrivals] = useState([]);
  const calendar = useRef(null), list = useRef(null), pendingTab = useRef(null);
  useEffect(() => {
    if (mode !== "plan") return;
    const frame = requestAnimationFrame(() => calendar.current?.getApi().updateSize());
    return () => cancelAnimationFrame(frame);
  }, [mode]);
  const selectionOrigin = useRef(null);
  const [bucket, setBucket] = useState("pending");
  const [search, setSearch] = useState("");
  const [querySearch, setQuerySearch] = useState("");
  const [selectedCategories, setSelectedCategories] = useState([]);
  const [desktopFilters, setDesktopFilters] = useState(() => window.matchMedia("(min-width: 851px)").matches);
  const [showFilters, setShowFilters] = useState(() => !window.matchMedia("(min-width: 851px)").matches);
  const filtersRef = useRef(null), filterButtonRef = useRef(null);
  useEffect(() => {
    const media = window.matchMedia("(min-width: 851px)");
    const resize = event => { setDesktopFilters(event.matches); setShowFilters(!event.matches); };
    media.addEventListener("change", resize);
    return () => media.removeEventListener("change", resize);
  }, []);
  useEffect(() => {
    if (!desktopFilters || !showFilters || mode !== "plan") return;
    filtersRef.current?.querySelector("input")?.focus();
    const outside = event => {
      if (!filtersRef.current?.contains(event.target) && !filterButtonRef.current?.contains(event.target)) setShowFilters(false);
    };
    const escape = event => {
      if (event.key !== "Escape" || filtersRef.current?.querySelector(".rounded-calendar:popover-open") || event.target.matches?.("select:open")) return;
      event.preventDefault(); setShowFilters(false); filterButtonRef.current?.focus();
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", escape); };
  }, [desktopFilters, showFilters, mode]);
  const [taskFilters, setTaskFilters] = useState(DEFAULT_TASK_FILTERS);
  const [applyToCalendar, setApplyToCalendar] = useState(false);
  const calendarFiltersRef = useRef(null);
  const [page, setPage] = useState(1);
  const changeTaskFilter = (name, value) => {
    setTaskFilters(current => ({ ...current, [name]: value,
      ...(name === "dateFilter" && value === "custom" ? { dateFrom: current.dateFrom || DateTime.now().setZone(ZONE).toISODate(), dateTo: current.dateTo || DateTime.now().setZone(ZONE).toISODate() } : {}),
      ...(name === "completionFilter" && value === "custom" ? { completionFrom: current.completionFrom || DateTime.now().setZone(ZONE).toISODate(), completionTo: current.completionTo || DateTime.now().setZone(ZONE).toISODate() } : {}),
    }));
    setPage(1);
  };
  const resetFilters = () => { setSearch(""); setQuerySearch(""); setSelectedCategories([]); setTaskFilters(DEFAULT_TASK_FILTERS); setApplyToCalendar(false); setPage(1); };
  const activeFilterCount = [Boolean(search), selectedCategories.length > 0, taskFilters.dateFilter !== "all", taskFilters.completionFilter !== "all", taskFilters.dueFilter !== "all", taskFilters.durationFilter !== "all"].filter(Boolean).length;
  const hasActiveFilters = activeFilterCount > 0;
  const scheduledRangeError = taskFilters.dateFilter !== "custom" ? "" : !taskFilters.dateFrom || !taskFilters.dateTo
    ? "Choose both a start date and an end date." : taskFilters.dateFrom > taskFilters.dateTo ? "The end date must be on or after the start date." : "";
  const completionRangeError = taskFilters.completionFilter !== "custom" ? "" : !taskFilters.completionFrom || !taskFilters.completionTo
    ? "Choose both a completion start date and an end date." : taskFilters.completionFrom > taskFilters.completionTo ? "The completion end date must be on or after the start date." : "";
  const dateRangeError = scheduledRangeError || completionRangeError;
  const calendarFilters = useMemo(() => applyToCalendar ? { ...taskFilters, search: querySearch.trim(), categories: selectedCategories, invalidDateRange: Boolean(dateRangeError) } : null, [applyToCalendar, taskFilters, querySearch, selectedCategories, dateRangeError]);
  useEffect(() => {
    if (calendarFiltersRef.current === calendarFilters) return;
    calendarFiltersRef.current = calendarFilters;
    const api = calendar.current?.getApi();
    api?.batchRendering(() => {
      for (const event of api.getEvents()) {
        event.setProp("display", matchesCalendarFilters(event, calendarFilters) ? api.view.type === "dayGridMonth" ? "block" : "auto" : "none");
      }
    });
    api?.refetchEvents();
  }, [calendarFilters]);
  const [data, setData] = useState({ tasks: [], total: 0, counts: { pending: 0, todo: 0, done: 0 } });
  const [categories, setCategories] = useState([]);
  const [loadedKey, setLoadedKey] = useState(""), [listError, setListError] = useState("");
  const [categoriesError, setCategoriesError] = useState("");
  const [categoriesLoaded, setCategoriesLoaded] = useState(false);
  const [calendarError, setCalendarError] = useState("");
  const [classMessage, setClassMessage] = useState("");
  const [calendarLoading, setCalendarLoading] = useState(false);
  const [calendarView, setCalendarView] = useState({ type: "timeGridWeek", title: "", includesToday: true });
  const [loadedCalendarRange, setLoadedCalendarRange] = useState("");
  const calendarRange = `${calendarView.rangeStart}:${calendarView.rangeEnd}`;
  const calendarSkeleton = !calendarError && (!loadedCalendarRange || loadedCalendarRange !== calendarRange);
  const [reload, setReload] = useState(0);
  const listKey = JSON.stringify([bucket, querySearch, selectedCategories, page, taskFilters, reload]);
  const loading = !dateRangeError && loadedKey !== listKey;
  const refreshing = loading && loadedKey && JSON.stringify(JSON.parse(loadedKey).slice(0, -1)) === JSON.stringify([bucket, querySearch, selectedCategories, page, taskFilters]);
  const [editor, setEditor] = useState(null), [classEvent, setClassEvent] = useState(null), [manageCategories, setManageCategories] = useState(false);
  const [monthDay, setMonthDay] = useState(null);
  const [pdfOptions, setPdfOptions] = useState(null);
  const [busy, setBusy] = useState(false), [actionError, setActionError] = useState("");
  const [completingTask, setCompletingTask] = useState(null);
  const mutationLock = useRef(false), eventRequest = useRef(0);
  const byCategory = useMemo(() => new Map(categories.map(item => [item._id, item])), [categories]);
  useLayoutEffect(() => {
    for (const task of pendingArrivals) {
      const transfer = pendingTransfers.current.get(task.id);
      if (!transfer || transfer.flightStarted) continue;
      const destination = [...list.current.querySelectorAll("[data-planner-task-id]")].find(element => element.dataset.plannerTaskId === task.id);
      if (destination) {
        transfer.flightStarted = true;
        const cancel = animatePlannerPendingTransfer(destination, transfer.from, () => {
          pendingFlights.current.delete(task.id);
          if (transfer.listConfirmed) setPendingArrivals(current => current.filter(item => item.id !== task.id));
          if (transfer.listConfirmed && transfer.calendarConfirmed) pendingTransfers.current.delete(task.id);
        });
        if (cancel) pendingFlights.current.set(task.id, cancel);
      }
    }
  }, [pendingArrivals]);
  const matchingArrivals = dateRangeError ? [] : pendingArrivals.filter(task => (!querySearch || task.title.toLowerCase().includes(querySearch.toLowerCase())) && matchesCategoryFilter(task, selectedCategories) && matchesTaskFilters(task, taskFilters));
  const arrivals = bucket === "pending" ? matchingArrivals : [];
  const visibleTasks = dateRangeError ? [] : [...arrivals, ...(loading && !refreshing ? [] : data.tasks).filter(task => !pendingArrivals.some(arrival => arrival.id === task.id))].filter(task => !departingIds.includes(task.id)).sort((a, b) => comparePlannerTasks(a, b, taskFilters.sort));
  const unconfirmedArrivals = matchingArrivals.filter(task => !task.plannerListConfirmed).length;
  const counts = dateRangeError ? { pending: 0, todo: 0, done: 0 } : { ...data.counts, pending: data.counts.pending + unconfirmedArrivals, todo: Math.max(0, data.counts.todo - unconfirmedArrivals) };
  const updateCalendarView = useCallback(info => {
    const now = Date.now();
    const next = { type: info.view.type, title: info.view.title, includesToday: now >= info.view.currentStart.getTime() && now < info.view.currentEnd.getTime(), rangeStart: info.view.activeStart.getTime(), rangeEnd: info.view.activeEnd.getTime() };
    setCalendarView(current => current.type === next.type && current.title === next.title && current.includesToday === next.includesToday && current.rangeStart === next.rangeStart && current.rangeEnd === next.rangeEnd ? current : next);
  }, []);
  const loadCategories = useCallback(signal => listPlannerCategories(signal).then(response => { setCategories(response.data.categories); setCategoriesError(""); })
    .catch(err => { if (err.code !== "ERR_CANCELED") setCategoriesError(getApiErrorMessage(err, "Unable to load categories.")); })
    .finally(() => { if (!signal?.aborted) setCategoriesLoaded(true); }), []);
  useEffect(() => { const controller = new AbortController(); void loadCategories(controller.signal); return () => controller.abort(); }, [loadCategories]);
  useEffect(() => { const timer = setTimeout(() => { setQuerySearch(search); setPage(1); }, 250); return () => clearTimeout(timer); }, [search]);
  useEffect(() => {
    if (dateRangeError) return;
    const controller = new AbortController();
    const savedTransfers = [...pendingTransfers.current].filter(([, transfer]) => transfer.saved).map(([id]) => id);
    const savedSchedules = [...scheduledTransfers.current].filter(([, transfer]) => transfer.saved).map(([id]) => id);
    const { dateFrom, dateTo, completionFrom, completionTo, ...filters } = taskFilters;
    listPlannerTasks({ bucket, search: querySearch, categories: selectedCategories, page, ...filters, ...(filters.dateFilter === "custom" ? { dateFrom, dateTo } : {}), ...(filters.completionFilter === "custom" ? { completionFrom, completionTo } : {}) }, controller.signal).then(response => {
      if (controller.signal.aborted) return;
      setData(response.data); setListError("");
      if (savedSchedules.length) {
        setDepartingIds(current => current.filter(id => !savedSchedules.includes(id)));
        for (const id of savedSchedules) scheduledTransfers.current.delete(id);
      }
      if (savedTransfers.length) {
        setPendingArrivals(current => current.flatMap(task => !savedTransfers.includes(task.id) ? [task] : pendingFlights.current.has(task.id) ? [{ ...task, plannerListConfirmed: true }] : []));
        for (const id of savedTransfers) {
          const transfer = pendingTransfers.current.get(id);
          if (transfer) { transfer.listConfirmed = true; if (transfer.calendarConfirmed && !pendingFlights.current.has(id)) pendingTransfers.current.delete(id); }
        }
      }
    })
      .catch(err => { if (err.code !== "ERR_CANCELED") setListError(getApiErrorMessage(err, "Unable to load tasks.")); })
      .finally(() => { if (!controller.signal.aborted) setLoadedKey(listKey); });
    return () => controller.abort();
  }, [bucket, querySearch, selectedCategories, page, reload, listKey, taskFilters, dateRangeError]);
  useEffect(() => { calendar.current?.getApi().refetchEvents(); }, [byCategory]);
  const refresh = useCallback((nextBucket, refetchCalendar = true) => {
    setReload(value => value + 1);
    setPage(1);
    if (nextBucket) setBucket(nextBucket);
    if (refetchCalendar) calendar.current?.getApi().refetchEvents();
  }, []);
  const saveChange = useCallback(async (task, values, onSaved) => {
    if (mutationLock.current) return false;
    mutationLock.current = true; setBusy(true); setActionError("");
    try { const response = await updatePlannerTask(task, values); onSaved?.(response.data.task); refresh(); return true; }
    catch (err) {
      if (!showFocusSessionRequired(err, () => navigate("/my/planner/focus"))) setActionError(getApiErrorMessage(err, "Unable to update the task."));
      return false;
    }
    finally { mutationLock.current = false; setBusy(false); }
  }, [refresh, navigate]);
  const completeTask = async task => {
    if (task.completed || busy || mutationLock.current) return;
    setCompletingTask(task.id);
    try {
      await saveChange(task, { completed: true }, () => {
        setData(current => ({ ...current, tasks: current.tasks.filter(item => item.id !== task.id) }));
        setFocusReload(value => value + 1);
      });
    } finally { setCompletingTask(null); }
  };
  useEffect(() => {
    const motion = createPlannerListMotion(list.current);
    const preview = createPlannerDragPreview(list.current.closest(".planner-page"), list.current);
    dragPreview.current = preview;
    const draggable = new Draggable(list.current, { itemSelector: "[data-planner-draggable='true']", eventData: preview.eventData });
    const releaseCalendarDrag = event => {
      if (calendarDrag.current) unscheduleHandler.current?.({ ...calendarDrag.current, jsEvent: event });
    };
    document.addEventListener("pointerup", releaseCalendarDrag, true);
    document.addEventListener("touchend", releaseCalendarDrag, true);
    const flights = pendingFlights.current;
    const schedulingFlights = calendarFlights.current;
    return () => {
      document.removeEventListener("pointerup", releaseCalendarDrag, true);
      document.removeEventListener("touchend", releaseCalendarDrag, true);
      for (const cancel of flights.values()) cancel();
      flights.clear();
      for (const flight of schedulingFlights.values()) flight.cancel?.();
      schedulingFlights.clear();
      draggable.destroy(); preview.destroy(); motion.destroy(); dragPreview.current = null;
    };
  }, []);
  const fetchEvents = useCallback((range, success, failure) => {
    const request = ++eventRequest.current;
    const savedTransfers = [...pendingTransfers.current].filter(([, transfer]) => transfer.saved).map(([id]) => id);
    getPlannerEvents({ start: range.startStr, end: range.endStr }).then(response => {
      if (request !== eventRequest.current) { success(response.data.events.filter(event => matchesCalendarFilters(event, calendarFiltersRef.current))); return; }
      // Keep newly dropped events visible until the refreshed source includes them.
      calendar.current?.getApi().batchRendering(() => {
        for (const event of response.data.events) {
          const dropped = droppedEvents.current.get(event.id);
          if (dropped && !dropped.flightPending && event.extendedProps?.task?.revision >= dropped.revision) {
            dropped.event.remove();
            droppedEvents.current.delete(event.id);
          }
        }
        for (const id of savedTransfers) {
          const transfer = pendingTransfers.current.get(id);
          if (transfer && !response.data.events.some(event => event.id === id)) {
            transfer.calendarConfirmed = true;
            if (transfer.listConfirmed && !pendingFlights.current.has(id)) pendingTransfers.current.delete(id);
          }
        }
        success(response.data.events.filter(event => !droppedEvents.current.has(event.id) && !pendingTransfers.current.has(event.id) && matchesCalendarFilters(event, calendarFiltersRef.current)));
      });
      if (request === eventRequest.current) { setCalendarError(""); setClassMessage(response.data.classMessage); setLoadedCalendarRange(`${Date.parse(range.startStr)}:${Date.parse(range.endStr)}`); }
    }).catch(err => {
      failure(err);
      if (request === eventRequest.current) setCalendarError(getApiErrorMessage(err, "Unable to load the calendar."));
    });
  }, []);
  const receive = info => {
    const restore = dragPreview.current?.acceptDrop(info.draggedEl);
    const task = info.event.extendedProps.task;
    pendingTransfers.current.delete(task.id);
    const transfer = { saved: false };
    scheduledTransfers.current.set(task.id, transfer);
    setDepartingIds(current => [...current, task.id]);
    const date = DateTime.fromJSDate(info.event.start, { zone: ZONE });
    const start = info.event.allDay ? date.startOf("day").set({ hour: 9 }) : date;
    const durationMinutes = task.durationMinutes ?? 60;
    info.event.setDates(start.toJSDate(), start.plus({ minutes: durationMinutes }).toJSDate(), { allDay: false });
    info.event.setExtendedProp("plannerSaving", true);
    droppedEvents.current.set(task.id, { event: info.event, revision: task.revision + 1 });
    void saveChange(task, { scheduledStart: start.toUTC().toISO(), durationMinutes }, savedTask => {
      transfer.saved = true;
      info.event.setExtendedProp("task", savedTask);
      info.event.setExtendedProp("plannerSaving", false);
      if (!matchesCalendarFilters(info.event, calendarFiltersRef.current)) info.event.setProp("display", "none");
    }).then(saved => {
      if (!saved) {
        scheduledTransfers.current.delete(task.id);
        setDepartingIds(current => current.filter(id => id !== task.id));
        info.revert();
        droppedEvents.current.delete(task.id);
      }
      restore?.(!saved);
    });
  };
  const openAt = info => {
    if (busy || editor) return;
    calendar.current.getApi().unselect();
    const local = DateTime.fromJSDate(info.date, { zone: ZONE });
    setEditor({ suggestedStart: info.allDay ? `${local.toISODate()}T09:00` : local.toFormat("yyyy-LL-dd'T'HH:mm") });
  };
  const openSelection = info => {
    calendar.current.getApi().unselect();
    if (busy || editor) return;
    const origin = selectionOrigin.current;
    // Touch selection must start on long-press before movement to prevent native scrolling.
    // Apply the mouse threshold here so a plain click keeps its existing form defaults.
    if (origin?.pointerType === "mouse" && info.jsEvent && Math.hypot(info.jsEvent.clientX - origin.x, info.jsEvent.clientY - origin.y) < 5) return;
    const start = DateTime.fromJSDate(info.start, { zone: ZONE });
    setEditor({ suggestedStart: start.toFormat("yyyy-LL-dd'T'HH:mm"), durationMinutes: Math.round((info.end - info.start) / 60000) });
  };
  const openCalendarEvent = (event, element) => {
    if (event.extendedProps.plannerSaving) return;
    setMonthDay(null);
    if (event.extendedProps.kind === "class") setClassEvent(event);
    else setEditor({ ...event.extendedProps.task, viewOnly: true, calendarSourceRect: element.getBoundingClientRect() });
  };
  const move = async info => {
    if (info.event.extendedProps.kind !== "task") { info.revert(); return; }
    const task = info.event.extendedProps.task;
    if (info.event.allDay) {
      const previous = DateTime.fromISO(task.scheduledStart, { zone: ZONE });
      const start = DateTime.fromJSDate(info.event.start, { zone: ZONE }).startOf("day").set({ hour: previous.hour, minute: previous.minute });
      info.revert();
      await saveChange(task, { scheduledStart: start.toUTC().toISO() });
      return;
    }
    const durationMinutes = Math.round((info.event.end - info.event.start) / 60000);
    if (!await saveChange(task, { scheduledStart: info.event.start.toISOString(), durationMinutes })) info.revert();
  };
  const startPendingTransfer = (task, from, event, saved = false) => {
    calendarFlights.current.get(task.id)?.cancel?.();
    calendarFlights.current.delete(task.id);
    const transfer = { saved, listConfirmed: false, calendarConfirmed: false, from, eventData: event?.toPlainObject() };
    for (const element of document.querySelectorAll("[data-planner-event-id]")) {
      if (element.dataset.plannerEventId === task.id) element.dataset.plannerCalendarDeparting = "true";
    }
    scheduledTransfers.current.delete(task.id);
    setDepartingIds(current => current.filter(id => id !== task.id));
    pendingTransfers.current.set(task.id, transfer);
    droppedEvents.current.delete(task.id);
    event?.remove();
    setPendingArrivals(current => [{ ...task, scheduledStart: null, scheduledDate: saved ? task.scheduledDate : null, scheduledTime: null, bucket: "pending", revision: task.revision + (saved ? 0 : 1) }, ...current.filter(item => item.id !== task.id)]);
    setBucket("pending"); setPage(1); setSearch(""); setQuerySearch(""); setSelectedCategories([]); setTaskFilters(current => ({ ...DEFAULT_TASK_FILTERS, sort: current.sort }));
    setListError("");
    return transfer;
  };
  const editorSaved = (nextBucket, savedTask) => {
    if (mode === "focus") { editor?.onFocusSaved?.(savedTask); refresh(); setFocusReload(value => value + 1); return; }
    const destinationBucket = nextBucket === "todo" && editor?.completed ? bucket : nextBucket === "todo" && !editor?.scheduledStart ? "pending" : nextBucket;
    if (nextBucket === "pending" && editor?.scheduledStart && savedTask && !savedTask.scheduledStart) {
      const source = [...document.querySelectorAll("[data-planner-event-id]")].find(element => element.dataset.plannerEventId === savedTask.id && !element.classList.contains("fc-event-mirror"));
      startPendingTransfer(savedTask, editor.calendarSourceRect || source?.getBoundingClientRect(), calendar.current?.getApi().getEventById(savedTask.id), true);
    }
    if (nextBucket === "todo" && editor?.id && (!editor.scheduledStart || editor.completed) && savedTask?.scheduledStart && matchesCalendarFilters({ extendedProps: { kind: "task", task: savedTask } }, calendarFilters)) {
      const api = calendar.current.getApi();
      const source = [...list.current.querySelectorAll("[data-planner-task-id]")].find(element => element.dataset.plannerTaskId === savedTask.id);
      const from = editor.pendingSourceRect || source?.getBoundingClientRect();
      const sourceCopy = editor.pendingSourceCopy || source?.cloneNode(true);
      const colors = eventAppearance({ extendedProps: { kind: "task", task: savedTask } });
      const flight = { cancel: null };
      calendarFlights.current.set(savedTask.id, flight);
      scheduledTransfers.current.set(savedTask.id, { saved: true });
      setDepartingIds(current => [...current, savedTask.id]);
      const start = DateTime.fromISO(savedTask.scheduledStart, { zone: ZONE });
      api.getEventById(savedTask.id)?.remove();
      const event = api.addEvent({ id: savedTask.id, title: savedTask.title, start: start.toISO(), end: start.plus({ minutes: savedTask.durationMinutes }).toISO(), allDay: false, ...colors, extendedProps: { kind: "task", task: savedTask } });
      const dropped = { event, revision: savedTask.revision, flightPending: true };
      droppedEvents.current.set(savedTask.id, dropped);
      flight.cancel = revealPlannerCalendarTransfer({ root: list.current.closest(".planner-page"), api, task: savedTask, from, sourceCopy, colors, onFinish: () => {
        calendarFlights.current.delete(savedTask.id);
        dropped.flightPending = false;
        api.refetchEvents();
      } });
      refresh(destinationBucket, false);
      return;
    }
    refresh(destinationBucket);
  };
  const unscheduleDrop = info => {
    const task = info.event.extendedProps.task;
    if (!task || task.completed || mutationLock.current || pendingTransfers.current.has(task.id)) return;
    const pointer = info.jsEvent.changedTouches?.[0] || info.jsEvent;
    const rect = pendingTab.current.getBoundingClientRect();
    const listRect = list.current.getBoundingClientRect();
    const inside = bounds => pointer.clientX >= bounds.left && pointer.clientX <= bounds.right && pointer.clientY >= bounds.top && pointer.clientY <= bounds.bottom;
    if (inside(rect) || (bucket === "pending" && inside(listRect))) {
      const transfer = startPendingTransfer(task, info.sourceRect || calendarDrag.current?.sourceRect || info.el.getBoundingClientRect(), info.event);
      void saveChange(task, { scheduledStart: null }, () => { transfer.saved = true; }).then(saved => {
        if (!saved) {
          pendingFlights.current.get(task.id)?.();
          pendingFlights.current.delete(task.id);
          pendingTransfers.current.delete(task.id);
          setPendingArrivals(current => current.filter(item => item.id !== task.id));
          calendar.current?.getApi().addEvent(transfer.eventData, true);
        }
      });
    }
  };
  useEffect(() => { unscheduleHandler.current = unscheduleDrop; });
  const eventAppearance = event => {
    if (event.extendedProps.kind === "class") return { backgroundColor: "#e4f3f5", borderColor: "#99c6cb", textColor: "#174b52", classNames: ["planner-class-event"] };
    const task = event.extendedProps.task;
    const color = byCategory.get(task?.category)?.color || "#bae6fd";
    return { backgroundColor: color, borderColor: color, textColor: contrast(color), display: matchesCalendarFilters(event, calendarFilters) ? undefined : "none", classNames: [...(task?.completed ? ["planner-completed-event"] : []), ...(task?.durationMinutes === 15 ? ["planner-quarter-hour-event"] : [])] };
  };
  const openPdfExport = () => {
                const api = calendar.current.getApi(), today = DateTime.now().setZone(ZONE);
                const month = api.view.type === "dayGridMonth";
                const date = month && today.toMillis() >= api.view.activeStart.getTime() && today.toMillis() < api.view.activeEnd.getTime() ? today : DateTime.fromJSDate(api.view.currentStart, { zone: ZONE });
                setPdfOptions({ date: date.toISODate(), view: api.view.type === "timeGridDay" ? "daily" : "weekly" });
  };
  return <main className={`planner-page ${studentType === "ADVISING" ? "advising-student-island-page" : "normal-student-island-page"}`}>
    <div className="planner-layout" hidden={mode !== "plan"} id="planner-plan-panel" role="region" aria-label="Plan">
      <section className="planner-calendar-section" aria-label="Planner calendar">
        <div className="planner-page-header">
          <PlannerNavigationRow />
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
          <span className="planner-sr-only" role="status">{calendarLoading && !calendarSkeleton ? "Loading calendar…" : ""}</span>
          <div className={`planner-calendar-scroll directory-scrollbar${calendarSkeleton ? " planner-calendar-initial-loading" : ""}`} role="region" tabIndex={0} aria-label="Personal calendar" aria-busy={calendarLoading || calendarSkeleton}
            onPointerDownCapture={event => { selectionOrigin.current = { x: event.clientX, y: event.clientY, pointerType: event.pointerType }; }}>
            {calendarSkeleton && <div className="planner-calendar-skeleton"><PlannerSkeleton variant={calendarView.type === "dayGridMonth" ? "calendar-month" : "calendar"} columns={calendarView.type === "timeGridDay" ? 1 : 7} label="Loading calendar…" /></div>}
            <FullCalendar ref={calendar} plugins={[dayGridPlugin, timeGridPlugin, interactionPlugin, luxonPlugin]}
              initialView="timeGridWeek" timeZone={ZONE} firstDay={0} height="100%" nowIndicator dragRevertDuration={0}
              headerToolbar={false} datesSet={updateCalendarView}
              views={{ dayGridMonth: { dayMaxEvents: true, fixedWeekCount: true, eventDisplay: "block" } }}
              moreLinkContent={info => `${info.num} more`}
              moreLinkClick={info => {
                const events = [...new Map(info.allSegs.map(segment => [segment.event.id, segment.event])).values()]
                  .sort((a, b) => a.start - b.start || a.title.localeCompare(b.title));
                setMonthDay({ date: info.date, events });
                return true; // The shared accessible dialog replaces FullCalendar's popover.
              }}
              slotMinTime="00:00:00" slotMaxTime="24:00:00" scrollTime="07:00:00" snapDuration="00:15:00" slotDuration="00:30:00" allDaySlot={false} eventMinHeight={1}
              events={fetchEvents} eventDataTransform={event => ({ ...event, ...eventAppearance(event) })}
              loading={setCalendarLoading} editable={!busy} droppable={!busy} eventOverlap slotEventOverlap={false}
              eventStartEditable={!busy} eventDurationEditable={!busy} eventResizableFromStart={false}
              selectable={!busy && !editor && calendarView.type !== "dayGridMonth"} selectMinDistance={0} selectLongPressDelay={500} selectOverlap
              selectAllow={info => {
                const start = DateTime.fromJSDate(info.start, { zone: ZONE });
                const end = DateTime.fromJSDate(info.end, { zone: ZONE });
                const duration = (info.end - info.start) / 60000;
                return !busy && !editor && !info.allDay && duration >= 15 && duration <= 1440 && start.hasSame(end.minus({ milliseconds: 1 }), "day");
              }} select={openSelection}
              eventAllow={(_drop, event) => !busy && event.extendedProps.kind === "task" && !event.extendedProps.task.completed}
              eventReceive={receive} eventDrop={move} eventResize={move}
              eventDragStart={info => { calendarDrag.current = { ...info, sourceRect: info.el.getBoundingClientRect() }; }}
              eventDragStop={info => { unscheduleDrop(info); calendarDrag.current = null; }} dateClick={openAt}
              eventDidMount={info => {
                info.el.dataset.plannerEventId = info.event.id;
                if (info.event.extendedProps.kind === "task") {
                  const label = `${info.event.title}${info.event.start ? `, ${formatStart(info.event.start.toISOString())}` : ""}, ${info.event.extendedProps.task.durationMinutes} minutes${info.event.extendedProps.task.completed ? ", completed" : ""}`;
                  info.el.title = label;
                  info.el.setAttribute("aria-label", label);
                }
                if (pendingTransfers.current.has(info.event.id)) info.el.dataset.plannerCalendarDeparting = "true";
                if (calendarFlights.current.has(info.event.id)) info.el.dataset.plannerFlight = "active";
                if (info.isMirror) dragPreview.current?.styleCalendarMirror(info.el, info.event);
              }}
              eventClick={info => openCalendarEvent(info.event, info.el)}
              eventContent={info => info.view.type === "dayGridMonth"
                ? <div className={`planner-event-copy planner-month-event-copy${info.event.extendedProps.kind === "task" ? " planner-task-event-copy" : ""}`} style={{ "--planner-event-dot": info.event.extendedProps.kind === "class" ? "#548f96" : info.event.backgroundColor || "#bae6fd" }}><strong>{info.event.extendedProps.task?.completed ? "✓ " : ""}{info.event.title}</strong>{info.event.start && <span>{DateTime.fromJSDate(info.event.start, { zone: ZONE }).toFormat("h:mma").toLowerCase()}</span>}</div>
                : info.event.extendedProps.kind === "task"
                ? <div className="planner-event-copy planner-task-event-copy"><strong>{info.event.extendedProps.task?.completed ? "✓ " : ""}{info.event.title}</strong>{info.event.start && <><span className="planner-event-inline-time">, {DateTime.fromJSDate(info.event.start, { zone: ZONE }).toFormat("h:mma").toLowerCase()}</span><span className="planner-event-time-range">{DateTime.fromJSDate(info.event.start, { zone: ZONE }).toFormat("h:mma").toLowerCase()}{info.event.end && ` – ${DateTime.fromJSDate(info.event.end, { zone: ZONE }).toFormat("h:mma").toLowerCase()}`}</span></>}</div>
                : <div className="planner-event-copy planner-class-event-copy"><strong>{info.event.title}</strong>{info.timeText && <span>{info.timeText}</span>}<small>{info.event.extendedProps.location}</small></div>}
            />
          </div>
        </div>
      </section>
      <aside className="planner-work-section" aria-label="Task workspace">
        <div className="planner-filter-cutout"><button ref={filterButtonRef} type="button" className="planner-primary planner-filter-button" aria-label={hasActiveFilters ? `Filter tasks (${activeFilterCount} active)` : "Filter tasks"} aria-expanded={showFilters} aria-controls="planner-filters" title={showFilters ? "Hide filters" : "Show filters"} disabled={busy} onClick={() => setShowFilters(value => !value)}><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 5h16l-6 7v6l-4 2v-8z" /></svg>{hasActiveFilters && <span className="planner-filter-active" aria-hidden="true">{desktopFilters ? activeFilterCount : null}</span>}</button><button type="button" className="planner-download-button" aria-label="Download calendar" title="Download calendar" disabled={!calendarView.title} onClick={openPdfExport}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3v12m-4-4 4 4 4-4M4 17v3h16v-3" /></svg></button></div>
        <div className="planner-tabs" role="tablist" aria-label="Task status">{tabs.map(([value, label]) => <button key={value} ref={value === "pending" ? pendingTab : null} type="button" role="tab" aria-selected={bucket === value} id={`planner-tab-${value}`} aria-controls="planner-task-list" tabIndex={bucket === value ? 0 : -1}
          onKeyDown={event => { if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return; event.preventDefault(); const index = event.key === "Home" ? 0 : event.key === "End" ? 2 : (tabs.findIndex(([item]) => item === value) + (event.key === "ArrowRight" ? 1 : 2)) % 3; setBucket(tabs[index][0]); setPage(1); document.getElementById(`planner-tab-${tabs[index][0]}`).focus(); }}
          onClick={() => { setBucket(value); setPage(1); }} title={value === "pending" ? "Drop an incomplete calendar task here to unschedule it" : undefined}>{label}<span>{counts[value]}</span></button>)}</div>
        <div ref={filtersRef} className="planner-filters directory-scrollbar" id="planner-filters" hidden={!showFilters} role={desktopFilters ? "region" : undefined} aria-label={desktopFilters ? "Task filters" : undefined}
          onKeyDownCapture={event => {
            if (!desktopFilters || event.key !== "Escape") return;
            const popup = event.currentTarget.querySelector(".rounded-calendar:popover-open");
            if (popup) {
              event.preventDefault(); event.stopPropagation(); popup.hidePopover();
              popup.closest(".rounded-date-picker")?.querySelector(".rounded-date-calendar-button")?.focus();
            }
          }}>
          <header className="planner-filter-heading"><h2>Task filters</h2><button type="button" className="planner-filter-close" aria-label="Close filters" onClick={() => { setShowFilters(false); filterButtonRef.current?.focus(); }}><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg></button></header>
          <label><span className="planner-sr-only">Search tasks</span><input type="search" placeholder="Search tasks…" value={search} onChange={event => setSearch(event.target.value)} /></label>
          <fieldset className="planner-category-filter">
            <legend>Categories</legend>
            <div className="planner-category-filter-heading"><span>{selectedCategories.length ? `${selectedCategories.length} selected` : "All categories"}</span><button type="button" disabled={!selectedCategories.length} onClick={() => { setSelectedCategories([]); setPage(1); }}>Clear</button></div>
            <div className="planner-category-filter-options directory-scrollbar">
              {!categoriesLoaded && !categoriesError ? <PlannerSkeleton variant="categories" label="Loading categories…" /> : <>
              {[{ _id: "none", name: "Uncategorized", color: "#bae6fd" }, ...categories].map(item => <label className="planner-category-filter-option" key={item._id}>
                <input type="checkbox" checked={selectedCategories.includes(item._id)} onChange={event => { setSelectedCategories(current => event.target.checked ? [...current, item._id] : current.filter(id => id !== item._id)); setPage(1); }} />
                <span className="planner-color-dot" style={{ backgroundColor: item.color }} aria-hidden="true" /><span>{item.name}</span>
              </label>)}
              </>}
            </div>
          </fieldset>
          <label>Scheduled date<select value={taskFilters.dateFilter} onChange={event => changeTaskFilter("dateFilter", event.target.value)}><option value="all">All dates</option><option value="none">No date</option><option value="today">Today</option><option value="tomorrow">Tomorrow</option><option value="week">This week</option><option value="custom">Custom range</option></select></label>
          {taskFilters.dateFilter === "custom" && <>
            <div className="planner-filter-date-range">
            <div className="planner-filter-date"><label htmlFor="planner-filter-from">From</label><DatePicker id="planner-filter-from" name="dateFrom" label="Filter start date" value={taskFilters.dateFrom} onChange={event => changeTaskFilter("dateFrom", event.target.value)} /></div>
            <div className="planner-filter-date"><label htmlFor="planner-filter-to">To</label><DatePicker id="planner-filter-to" name="dateTo" label="Filter end date" value={taskFilters.dateTo} onChange={event => changeTaskFilter("dateTo", event.target.value)} /></div>
            </div>
            {scheduledRangeError && <p className="planner-filter-error" role="alert">{scheduledRangeError}</p>}
          </>}
          <label>Completion date<select value={taskFilters.completionFilter} onChange={event => changeTaskFilter("completionFilter", event.target.value)}><option value="all">All completion dates</option><option value="none">No completion date</option><option value="today">Today</option><option value="yesterday">Yesterday</option><option value="week">This week</option><option value="custom">Custom range</option></select></label>
          {taskFilters.completionFilter === "custom" && <>
            <div className="planner-filter-date-range">
              <div className="planner-filter-date"><label htmlFor="planner-completion-filter-from">From</label><DatePicker id="planner-completion-filter-from" name="completionFrom" label="Completion filter start date" value={taskFilters.completionFrom} onChange={event => changeTaskFilter("completionFrom", event.target.value)} /></div>
              <div className="planner-filter-date"><label htmlFor="planner-completion-filter-to">To</label><DatePicker id="planner-completion-filter-to" name="completionTo" label="Completion filter end date" value={taskFilters.completionTo} onChange={event => changeTaskFilter("completionTo", event.target.value)} /></div>
            </div>
            {completionRangeError && <p className="planner-filter-error" role="alert">{completionRangeError}</p>}
          </>}
          <label>Due date<select value={taskFilters.dueFilter} onChange={event => changeTaskFilter("dueFilter", event.target.value)}><option value="all">All deadlines</option><option value="overdue">Overdue</option><option value="today">Due today</option><option value="week">Due this week</option><option value="none">No deadline</option></select></label>
          <label>Duration<select value={taskFilters.durationFilter} onChange={event => changeTaskFilter("durationFilter", event.target.value)}><option value="all">Any duration</option><option value="none">No duration</option><option value="short">Up to 30 minutes</option><option value="medium">Over 30–60 minutes</option><option value="long">Over an hour</option></select></label>
          <label>Sort by<select value={taskFilters.sort} onChange={event => changeTaskFilter("sort", event.target.value)}><option value="date">Nearest date</option><option value="dueDate">Nearest deadline</option><option value="duration">Shortest duration</option><option value="newest">Newest first</option></select></label>
          <label className="planner-calendar-filter-toggle"><span>Apply to calendar</span><input type="checkbox" role="switch" checked={applyToCalendar} disabled={busy || (Boolean(dateRangeError) && !applyToCalendar)} onChange={event => setApplyToCalendar(event.target.checked)} /><span className="planner-calendar-filter-track" aria-hidden="true" /></label>
          {(hasActiveFilters || taskFilters.sort !== DEFAULT_TASK_FILTERS.sort || applyToCalendar) && <button type="button" onClick={resetFilters}>Reset filters</button>}
        </div>
        {categoriesError && <p className="planner-error" role="alert">{categoriesError}<button type="button" onClick={() => loadCategories()}>Retry categories</button></p>}
        {actionError && <p className="planner-error" role="alert">{actionError}<button type="button" onClick={() => { setActionError(""); refresh(); }}>Refresh tasks</button></p>}
        <div ref={list} className="planner-task-list directory-scrollbar" role="tabpanel" id="planner-task-list" aria-labelledby={`planner-tab-${bucket}`} aria-busy={loading}>
          {loading && !refreshing && !arrivals.length && !listError && <PlannerSkeleton label="Loading tasks…" />}
          {loading && refreshing && <span className="planner-sr-only" role="status">Refreshing tasks…</span>}
          {listError && !dateRangeError && <div className="planner-error" role="alert">{listError}<button type="button" onClick={() => refresh()}>Retry tasks</button></div>}
          {(!listError || dateRangeError) && !loading && !visibleTasks.length ? <div className="planner-empty"><h3>{dateRangeError ? "Choose a valid date range" : hasActiveFilters ? "No matching tasks" : bucket === "pending" ? "A little space to start" : bucket === "todo" ? "Nothing scheduled yet" : "Your wins will live here"}</h3><p>{dateRangeError ? "Update the From and To dates in the filters." : hasActiveFilters ? "Try different filters or reset them." : bucket === "pending" ? "Create a task, then give it a time on your calendar." : bucket === "todo" ? "Drag a Pending task onto the calendar to plan your day." : "Mark any task as done when you finish it."}</p></div> : !!visibleTasks.length && <ul>{visibleTasks.map(task => {
            const cat = byCategory.get(task.category);
            const color = cat?.color || "#bae6fd";
            const arriving = arrivals.some(arrival => arrival.id === task.id);
            return <li key={`${task.id}:${task.revision}`} data-planner-task-id={task.id} className={`planner-task-card${arriving ? " planner-task-arriving" : ""}`} data-planner-draggable={bucket === "pending" && !busy && !arriving ? "true" : "false"} data-task={JSON.stringify(task)} style={{ "--task-color": color, "--task-foreground": contrast(color) }}>
              <button type="button" className="planner-task-open" disabled={busy || arriving} aria-haspopup="dialog" aria-label={`${task.title}, ${task.durationMinutes ?? "N/A"} minutes, ${cat?.name || "Uncategorized"}`} onClick={event => { const source = event.currentTarget.closest(".planner-task-card"); setEditor({ ...task, viewOnly: true, pendingSourceRect: source.getBoundingClientRect(), pendingSourceCopy: source.cloneNode(true) }); }}>
                <span className="planner-task-title">{task.title}</span>
                <span className="planner-task-duration">{task.durationMinutes ?? "N/A"} min</span>
              </button>
              {!task.completed && <label className="planner-task-complete-control" title="Mark task as done"
                onPointerDownCapture={event => event.stopPropagation()} onMouseDownCapture={event => event.stopPropagation()} onTouchStartCapture={event => event.stopPropagation()}>
                <input type="checkbox" className="planner-task-complete-input" aria-label={`Mark ${task.title} as done`} aria-busy={completingTask === task.id} checked={completingTask === task.id} disabled={busy || arriving} onChange={() => void completeTask(task)} />
              </label>}
            </li>;
          })}</ul>}
        </div>
        {!dateRangeError && data.total > 50 && <nav className="planner-pagination" aria-label="Task pages"><button disabled={page === 1} onClick={() => setPage(value => value - 1)}>Previous</button><span>Page {page} of {Math.ceil(data.total / 50)}</span><button disabled={page * 50 >= data.total} onClick={() => setPage(value => value + 1)}>Next</button></nav>}
        <div className="planner-add-task-action"><button type="button" className="planner-primary planner-add-button" aria-label="New task" aria-haspopup="dialog" disabled={busy} onClick={() => setEditor({})}><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>Add task</button></div>
        <div className="planner-settings-cutout"><button type="button" className="planner-settings-button" aria-label="Manage categories" aria-haspopup="dialog" title="Planner settings" disabled={busy} onClick={() => setManageCategories(true)}><span aria-hidden="true">⚙</span></button></div>
      </aside>
    </div>
    <PlannerFocus categories={categories} onEditTask={(task, onSaved) => setEditor({ ...task, onFocusSaved: onSaved })} onManageCategories={() => setManageCategories(true)} active={mode === "focus"} reload={focusReload} onTasksChanged={refresh} onScheduleTask={task => {
      const now = DateTime.now().setZone(ZONE);
      const start = now.plus({ minutes: 15 - now.minute % 15 }).startOf("minute");
      setEditor({ ...task, scheduleRequested: true, suggestedStart: start.toFormat("yyyy-LL-dd'T'HH:mm"), durationMinutes: task.durationMinutes || 30 });
    }} />
    {editor && <PlannerTaskEditor task={editor} initialViewOnly={editor.viewOnly} categories={categories} onClose={() => setEditor(null)} onSaved={editorSaved} onSessionsChanged={() => setFocusReload(value => value + 1)} />}
    {monthDay && <PlannerDialog title={DateTime.fromJSDate(monthDay.date, { zone: ZONE }).toFormat("cccc, d LLLL")} subtitle={`${monthDay.events.length} events`} onClose={() => setMonthDay(null)}>
      <ul className="planner-month-day-events">{monthDay.events.map(event => <li key={event.id}>
        <button type="button" className={`planner-month-day-event${event.extendedProps.task?.completed ? " planner-completed-event" : ""}`} disabled={busy || event.extendedProps.plannerSaving} onClick={click => openCalendarEvent(event, click.currentTarget)}>
          <i aria-hidden="true" style={{ backgroundColor: event.extendedProps.kind === "class" ? "#548f96" : event.backgroundColor || "#bae6fd" }} />
          <span><strong>{event.title}</strong><small>{event.start && DateTime.fromJSDate(event.start, { zone: ZONE }).toFormat("h:mma").toLowerCase()}{event.end && ` – ${DateTime.fromJSDate(event.end, { zone: ZONE }).toFormat("h:mma").toLowerCase()}`}{event.extendedProps.kind === "class" ? " · University class" : event.extendedProps.task?.completed ? " · Done" : ""}</small></span>
        </button>
      </li>)}</ul>
    </PlannerDialog>}
    {manageCategories && <PlannerCategoryManager categories={categories} onClose={() => setManageCategories(false)} onSaved={async () => { await loadCategories(); if (selectedCategories.length) { setSelectedCategories([]); setPage(1); } refresh(); }} />}
    {classEvent && <PlannerClassDialog event={classEvent} onClose={() => setClassEvent(null)} />}
    {pdfOptions && <PlannerExportDialog kind="plan" initialDate={pdfOptions.date} initialView={pdfOptions.view} filters={{ ...taskFilters, search: querySearch.trim(), categories: selectedCategories }} hasFilters={hasActiveFilters} applyFilters={applyToCalendar} onClose={() => setPdfOptions(null)} />}
  </main>;
}
