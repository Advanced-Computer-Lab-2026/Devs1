import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../context/useAuth";
import api from "../api/axios";
import { playIslandBell, unlockIslandSound } from "../utils/islandSound";
import { registerOperationFeedback } from "../utils/operationFeedback";
import { ADVISOR_ISLAND_PATHS, NORMAL_STUDENT_ISLAND_PATHS, AdvisorNavigationContext } from "./advisorNavigationContext";
import { ADVISING_STUDENT_ISLAND_PATHS } from "./advisingStudentNavigation";
import { ADMINISTRATOR_ISLAND_PATHS } from "./administratorNavigation";
import { COORDINATOR_ISLAND_PATHS } from "./coordinatorNavigation";

function messagesReducer(messages, action) {
  if (action.type === "clear") return [];
  if (action.type === "dismiss") return messages.filter((message) => message.id !== action.id);
  const index = messages.findIndex((message) => message.id === action.message.id);
  return index < 0 ? [...messages, action.message] : messages.map((message, i) => i === index ? action.message : message);
}

export default function AdvisorNavigationProvider({ children }) {
  const { user, loginWarning, clearLoginWarning } = useAuth();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const enabled = (user?.role === "ADVISOR" && ADVISOR_ISLAND_PATHS.includes(pathname)) ||
    (user?.role === "STUDENT" && user.studentType === "NORMAL" && (NORMAL_STUDENT_ISLAND_PATHS.includes(pathname) || pathname.startsWith("/my/cvs/"))) ||
    (user?.role === "STUDENT" && user.studentType === "ADVISING" && (ADVISING_STUDENT_ISLAND_PATHS.includes(pathname) || pathname.startsWith("/my/cvs/"))) ||
    (user?.role === "COORDINATOR" && COORDINATOR_ISLAND_PATHS.includes(pathname)) ||
    (user?.role === "ADMINISTRATOR" && ADMINISTRATOR_ISLAND_PATHS.includes(pathname));
  const userKey = user?.id || user?._id || user?.email;
  const [messages, dispatch] = useReducer(messagesReducer, []);
  const [paused, setPaused] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [pageHidden, setPageHidden] = useState(() => document.visibilityState === "hidden");
  const [notificationSummary, setNotificationSummary] = useState({ userKey: null, count: 0 });
  const sequence = useRef(0);
  const soundedMessages = useRef(new WeakSet());
  const notificationState = useRef({ userKey: null, seen: null, handled: new Set() });

  const publish = useCallback((type, options) => {
    const id = options.key ? `advisor:${options.key}` : `advisor:message:${++sequence.current}`;
    const soundOnStart = options.sound !== false && options.soundAt === "start";
    if (soundOnStart) void playIslandBell();
    dispatch({ type: "publish", message: { ...options, ...(soundOnStart ? { sound: false } : {}), type, id } });
    return id;
  }, []);
  const dismiss = useCallback((id) => dispatch({ type: "dismiss", id }), []);

  useEffect(() => {
    const unlock = (event) => { if (event.isTrusted) unlockIslandSound(); };
    const events = ["pointerdown", "pointerup", "click", "keydown"];
    events.forEach(event => document.addEventListener(event, unlock, true));
    return () => events.forEach(event => document.removeEventListener(event, unlock, true));
  }, []);

  useEffect(() => {
    if (!enabled || user?.role !== "STUDENT" || user.studentType !== "ADVISING" || !loginWarning) return;
    if (notificationState.current.userKey !== userKey) notificationState.current = { userKey, seen: null, handled: new Set() };
    // The login-specific warning owns this saved notification's island alert.
    // Register it before polling, even while Home is still loading.
    notificationState.current.handled.add(String(loginWarning.id));
    let timer;
    const showWarning = () => {
      publish("warning", {
        key: `probation-warning:${loginWarning.id}`,
        kind: "academic-standing",
        title: loginWarning.title,
        description: loginWarning.message,
        button: { title: "View notification", onClick: () => navigate("/notifications") },
        duration: 5000,
      });
      clearLoginWarning();
    };
    const waitForPage = () => {
      const home = document.querySelector(".advising-student-dashboard");
      const loading = pathname === "/home" && (!home || home.dataset.loginWarningReady !== "true" || home.querySelector(".content-skeleton-notifications"));
      const navigation = document.querySelector('.advising-student-island-page nav[aria-label="Student pages"]');
      if (loading || !navigation || document.visibilityState === "hidden") {
        window.clearTimeout(timer);
        timer = undefined;
      } else if (timer === undefined) {
        // Let the loaded page and complete navbar remain visible before morphing.
        timer = window.setTimeout(showWarning, 1200);
      }
    };
    const observer = new MutationObserver(waitForPage);
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-login-warning-ready"] });
    document.addEventListener("visibilitychange", waitForPage);
    waitForPage();
    return () => { observer.disconnect(); window.clearTimeout(timer); document.removeEventListener("visibilitychange", waitForPage); };
  }, [enabled, pathname, user, userKey, loginWarning, clearLoginWarning, navigate, publish]);

  useLayoutEffect(() => registerOperationFeedback((type, options) => enabled ? publish(type, options) : undefined), [enabled, publish]);

  useEffect(() => {
    const syncVisibility = () => setPageHidden(document.visibilityState === "hidden");
    document.addEventListener("visibilitychange", syncVisibility);
    return () => document.removeEventListener("visibilitychange", syncVisibility);
  }, []);

  useEffect(() => {
    if (!enabled) {
      const reset = window.setTimeout(() => { dispatch({ type: "clear" }); setPaused(false); }, 0);
      return () => window.clearTimeout(reset);
    }
    const syncDialogs = () => setDialogOpen(Boolean(document.querySelector("dialog[open], [aria-modal='true']")));
    const initialSync = window.setTimeout(syncDialogs, 0);
    const observer = new MutationObserver(syncDialogs);
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["open", "aria-modal"] });
    return () => { window.clearTimeout(initialSync); observer.disconnect(); };
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return undefined;
    let cancelled = false;
    let fetching = false;
    if (notificationState.current.userKey !== userKey) notificationState.current = { userKey, seen: null, handled: new Set() };
    const refresh = async () => {
      if (fetching || document.visibilityState === "hidden") return;
      fetching = true;
      try {
        const { data } = await api.get("/api/notifications");
        if (cancelled) return;
        const notifications = data.notifications || [];
        const state = notificationState.current;
        const fresh = state.seen ? notifications.filter((notification) => !notification.isRead && !state.seen.has(String(notification._id || notification.id)) && !state.handled.has(String(notification._id || notification.id))) : [];
        state.seen = new Set([...(state.seen || []), ...notifications.map((notification) => String(notification._id || notification.id))]);
        setNotificationSummary({ userKey, count: notifications.filter((notification) => !notification.isRead).length });
        if (fresh.length) publish("info", {
          key: "new-notifications",
          icon: "notification",
          title: "New notification",
          button: { title: "View notification", onClick: () => navigate("/notifications") },
          duration: 6000,
        });
      } catch { /* Background refresh must not interrupt navigation. */ }
      finally { fetching = false; }
    };
    void refresh();
    const interval = window.setInterval(refresh, 30000);
    const onVisible = () => { if (document.visibilityState === "visible") void refresh(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { cancelled = true; window.clearInterval(interval); document.removeEventListener("visibilitychange", onVisible); };
  }, [enabled, userKey, navigate, publish]);

  const active = enabled && !dialogOpen ? messages[0] : undefined;
  useEffect(() => {
    if (!active || pageHidden || soundedMessages.current.has(active)) return;
    soundedMessages.current.add(active);
    if (active.sound !== false) void playIslandBell();
  }, [active, pageHidden]);
  useEffect(() => {
    if (!active || paused || dialogOpen || pageHidden || active.type === "loading" || active.duration === null) return undefined;
    const duration = active.duration ?? (active.type === "success" ? 3000 : active.type === "error" ? 8000 : 6000);
    const timer = window.setTimeout(() => dismiss(active.id), duration);
    return () => window.clearTimeout(timer);
  }, [active, paused, dialogOpen, pageHidden, dismiss]);

  const unreadCount = notificationSummary.userKey === userKey ? notificationSummary.count : 0;
  const value = useMemo(() => ({ enabled, message: active, unreadCount, publish, dismiss, setPaused }), [enabled, active, unreadCount, publish, dismiss]);
  return <AdvisorNavigationContext.Provider value={value}>{children}</AdvisorNavigationContext.Provider>;
}
