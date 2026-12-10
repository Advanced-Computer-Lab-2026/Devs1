import { useEffect, useId, useRef, useState } from "react";
import { DateTime } from "luxon";
import { getApiErrorMessage } from "../api/authApi";
import { deletePlannerFocusSession, getPlannerTaskSessions } from "../api/plannerApi";

const elapsed = milliseconds => `${Math.floor(milliseconds / 60000)}m ${Math.floor(milliseconds / 1000) % 60}s`;
const localTime = value => value ? DateTime.fromISO(value, { zone: "Africa/Cairo" }) : null;
const sessionStatus = session => session.status === "FINISHED"
  ? ({ COMPLETE: "Task finished", LATER: "Continue later", SCHEDULE: "Scheduled another session" }[session.outcome] || "Finished")
  : session.status === "REVIEW" || (session.status === "RUNNING" && session.remainingMs === 0) ? "Awaiting review"
    : session.status === "PAUSED" ? "Paused" : "In progress";

export default function PlannerTaskSessions({ taskId, readOnly, disabled, onBusyChange, onChanged }) {
  const headingId = useId();
  const [data, setData] = useState({ sessions: [], total: 0, page: 1, pageSize: 50 });
  const [page, setPage] = useState(1), [reload, setReload] = useState(0);
  const [loading, setLoading] = useState(true), [error, setError] = useState("");
  const [deleteTarget, setDeleteTarget] = useState(null), [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const deleteLock = useRef(false), requestSequence = useRef(0);
  useEffect(() => {
    const controller = new AbortController(), sequence = ++requestSequence.current;
    getPlannerTaskSessions(taskId, page, controller.signal).then(response => {
      if (controller.signal.aborted || sequence !== requestSequence.current) return;
      setData(response.data); setError("");
      if (page > 1 && !response.data.sessions.length) setPage(Math.max(1, Math.ceil(response.data.total / response.data.pageSize)));
    }).catch(err => {
      if (!controller.signal.aborted && sequence === requestSequence.current) setError(getApiErrorMessage(err, "Unable to load this task's sessions."));
    }).finally(() => { if (!controller.signal.aborted && sequence === requestSequence.current) setLoading(false); });
    return () => controller.abort();
  }, [taskId, page, reload]);
  const hasOpenSession = data.sessions.some(session => session.status !== "FINISHED");
  useEffect(() => {
    const refresh = () => { if (!document.hidden) setReload(value => value + 1); };
    window.addEventListener("focus", refresh);
    const timer = hasOpenSession ? setInterval(refresh, 15000) : null;
    return () => { window.removeEventListener("focus", refresh); if (timer) clearInterval(timer); };
  }, [hasOpenSession]);
  const remove = async () => {
    if (readOnly || disabled || deleteLock.current || !deleteTarget || deleteTarget.status !== "FINISHED") return;
    deleteLock.current = true; setDeleting(true); setDeleteError(""); onBusyChange(true);
    try {
      await deletePlannerFocusSession(deleteTarget);
      requestSequence.current++;
      setData(current => ({ ...current, sessions: current.sessions.filter(session => session.id !== deleteTarget.id), total: Math.max(0, current.total - 1) }));
      setDeleteTarget(null); setReload(value => value + 1); onChanged?.();
    } catch (err) {
      setDeleteError(getApiErrorMessage(err, "Unable to delete the session."));
      setReload(value => value + 1);
    } finally { deleteLock.current = false; setDeleting(false); onBusyChange(false); }
  };
  const changePage = value => { setPage(value); setLoading(true); setDeleteTarget(null); setDeleteError(""); };
  return <section className="planner-task-sessions-pane" aria-labelledby={headingId}>
    <h3 id={headingId}>Sessions <span>{data.total}</span></h3>
    {error && <p className="planner-error" role="alert">{error}<button type="button" disabled={deleting} onClick={() => { setError(""); setLoading(true); setReload(value => value + 1); }}>Retry sessions</button></p>}
    {deleteError && <p className="planner-error" role="alert">{deleteError}</p>}
    {loading || data.page !== page ? <p role="status">Loading sessions…</p> : !error && (data.sessions.length ? <ul className="planner-task-sessions-list directory-scrollbar">{data.sessions.map(session => {
      const started = localTime(session.createdAt), ended = localTime(session.endedAt);
      return <li key={session.id}>
        <div className="planner-task-session-content" data-editable={!readOnly}>
          <div className="planner-task-session-info">
            <div className="planner-task-session-heading"><strong>{started?.isValid ? started.toFormat("d LLL yyyy") : "Date unavailable"}</strong></div>
            <p className="planner-task-session-times"><span>{started?.isValid ? <time dateTime={session.createdAt}>{started.toFormat("h:mm a")}</time> : "Start unavailable"} – {ended?.isValid ? <time dateTime={session.endedAt}>{ended.toFormat(started?.hasSame(ended, "day") ? "h:mm a" : "d LLL · h:mm a")}</time> : "Not ended"}</span><span className="planner-task-session-elapsed">Elapsed {elapsed(session.elapsedMs)}</span></p>
          </div>
          <div className="planner-task-session-summary">
          {!readOnly && <button type="button" className="planner-icon-button planner-task-session-delete" aria-label={`Delete session from ${started?.toFormat("d LLL yyyy · h:mm a") || "unknown date"}`} title={session.status === "FINISHED" ? "Delete session" : "End and review this session before deleting it"} disabled={disabled || deleting || session.status !== "FINISHED"} onClick={() => { setDeleteTarget(session); setDeleteError(""); }}>
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 6h18M9 6V4h6v2M5 6l1 15h12l1-15M10 10v7m4-7v7" /></svg>
          </button>}
          <span>{sessionStatus(session)}</span>
          </div>
        </div>
        {!readOnly && deleteTarget?.id === session.id && <div className="planner-task-session-confirm"><p>Delete this session?</p><button type="button" className="planner-danger" disabled={disabled || deleting} onClick={() => void remove()}>{deleting ? "Deleting…" : "Confirm delete"}</button><button type="button" disabled={disabled || deleting} onClick={() => setDeleteTarget(null)}>Keep session</button></div>}
      </li>;
    })}</ul> : <p className="planner-focus-copy">No sessions for this task yet.</p>)}
    {data.total > data.pageSize && <nav className="planner-focus-pagination" aria-label="Task session pages"><button type="button" disabled={disabled || deleting || page === 1} onClick={() => changePage(page - 1)}>Previous</button><span>{page} / {Math.max(1, Math.ceil(data.total / data.pageSize))}</span><button type="button" disabled={disabled || deleting || page * data.pageSize >= data.total} onClick={() => changePage(page + 1)}>Next</button></nav>}
  </section>;
}
