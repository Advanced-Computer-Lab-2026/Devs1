import { formatTimestamp } from "../utils/dateFormat";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { getCalendarStatus, authorizeGoogleCalendar, synchronizeCalendar, disconnectCalendar } from "../api/calendarApi";
import { getApiErrorMessage } from "../api/authApi";
import { operationToast } from "../utils/operationToast";
import { captureOperationFeedback } from "../utils/operationFeedback";
import { getActiveAcademicTerm } from "../api/academicTermApi";
import "./calendarConnection.css";

function GoogleLogo() {
  return <svg className="calendar-google-logo" viewBox="0 0 48 48" aria-hidden="true" focusable="false">
    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5Z" />
    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6C44.4 38.04 46.98 31.9 46.98 24.55Z" />
    <path fill="#FBBC05" d="M10.53 28.59A14.4 14.4 0 0 1 9.75 24c0-1.59.27-3.13.78-4.59l-7.98-6.19A23.9 23.9 0 0 0 0 24c0 3.87.93 7.53 2.56 10.78l7.97-6.19Z" />
    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.91-5.8l-7.73-6c-2.15 1.45-4.92 2.3-8.18 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48Z" />
  </svg>;
}

export default function CalendarConnectionPanel({ scheduleStatus }) {
  const [params] = useSearchParams();
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(false);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const canSynchronize = scheduleStatus === "PROCESSED";
  useEffect(() => {
    const refresh = () => { setLoadingStatus(true); setReload((value) => value + 1); };
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, []);
  useEffect(() => {
    let cancelled = false;
    getCalendarStatus().then(({ data }) => { if (!cancelled) { setStatus(data); setError(""); } })
      .catch((err) => { if (!cancelled) setError(getApiErrorMessage(err, "Unable to load your calendar connection.")); })
      .finally(() => { if (!cancelled) setLoadingStatus(false); });
    return () => { cancelled = true; };
  }, [reload]);
  const run = async (action) => {
    if (busy) return;
    if (["sync", "authorize"].includes(action) && !canSynchronize) return;
    // Open synchronously from the click so popup blockers allow the OAuth tab.
    const authorizationTab = ["authorize", "open"].includes(action) ? window.open("about:blank", "_blank") : null;
    if (["authorize", "open"].includes(action) && !authorizationTab) {
      const text = "Allow pop-ups for this application, then try connecting Google Calendar again.";
      setError(text);
      captureOperationFeedback("error", { key: "calendar-operation", title: "Unable to open Google Calendar", description: text });
      return;
    }
    if (authorizationTab) authorizationTab.opener = null;
    setBusy(action); setError("");
    try {
      if (action === "open") {
        const { data } = await getActiveAcademicTerm();
        const date = data.term?.teachingStartDate && new Date(data.term.teachingStartDate);
        let url = "https://calendar.google.com/";
        if (date && Number.isFinite(date.getTime())) {
          const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
            timeZone: "Africa/Cairo", year: "numeric", month: "numeric", day: "numeric",
          }).formatToParts(date).map((part) => [part.type, part.value]));
          url += `calendar/r/week/${parts.year}/${parts.month}/${parts.day}`;
        }
        authorizationTab.location.replace(url);
        return;
      }
      if (action === "authorize") {
        const { data } = await authorizeGoogleCalendar();
        authorizationTab.location.replace(data.authorizationUrl);
        return;
      }
      const { data } = await (action === "sync" ? synchronizeCalendar() : disconnectCalendar());
      operationToast.success({
        key: "calendar-operation",
        title: action === "sync" ? "Calendar synchronized" : "Calendar disconnected",
        description: action === "sync" ? `${data.message} ${data.eventCount} recurring meeting series.` : data.message,
      });
      try {
        const response = await getCalendarStatus();
        setStatus(response.data);
      } catch {
        operationToast.warning({ key: "calendar-operation", title: "Calendar view needs refresh", description: "The operation succeeded. Refresh the connection status to see the latest details." });
      }
    } catch (err) {
      if (authorizationTab && !authorizationTab.closed) authorizationTab.close();
      const text = getApiErrorMessage(err, "Unable to complete the calendar operation.");
      setError(text);
      captureOperationFeedback("error", { key: "calendar-operation", title: "Calendar operation failed", description: text });
    }
    finally { setBusy(false); }
  };
  return (
    <section className="admin-panel profile-panel calendar-connection" aria-label="Calendar connection">
      <h2 className="calendar-connection-heading">Google Calendar</h2>
      <p className="calendar-connection-description">Add your processed schedule to a separate GUC calendar. Classes repeat during the teaching period in Cairo time. Sync again whenever your processed schedule changes.</p>
      <p className="calendar-connection-privacy">Connect securely through Google. We never ask for or store your Google password.</p>
      {loadingStatus && !busy && <p className="loading-indicator" role="status">Loading connection...</p>}
      {params.get("calendar") === "connected" && status?.status === "CONNECTED" && <p role="status">Google Calendar connected. You can now synchronize your processed schedule.</p>}
      {params.get("calendar") === "denied" && <p role="status">Google Calendar access was not granted. You can try connecting again.</p>}
      {error && <p className="eligible-courses-error" role="alert">{error}</p>}
      {status && <>
        {!loadingStatus && <p>Connection: <strong className={`calendar-connection-status ${status.status === "CONNECTED" ? "is-connected" : "is-disconnected"}`}>{status.status === "CONNECTED" ? "Connected" : status.status === "ERROR" ? "Reconnect required" : "Not connected"}</strong></p>}
        {status.lastSynchronizedAt && <p>Last synchronized: {formatTimestamp(status.lastSynchronizedAt, { timeZone: "Africa/Cairo" })} (Cairo)</p>}
        {!status.configured && <p role="status">Google Calendar is not configured. Please contact administration.</p>}
        <div className="calendar-connection-actions">
          <button type="button" className="secondary-button" disabled={busy || (status.status !== "CONNECTED" && (!status.configured || !canSynchronize))} aria-describedby={status.status !== "CONNECTED" && !canSynchronize ? "calendar-schedule-status-hint" : undefined} onClick={() => run(status.status === "CONNECTED" ? "open" : "authorize")}>
            {["open", "authorize"].includes(busy) ? (
              <span className="loading-indicator" role="status">{busy === "open" ? "Opening…" : "Connecting…"}</span>
            ) : <><GoogleLogo />{status.status === "CONNECTED" ? "Open Google Calendar" : status.status === "DISCONNECTED" ? "Connect Google Calendar" : "Reconnect Google Calendar"}</>}
          </button>
          {status.status === "CONNECTED" && <button type="button" className="secondary-button action-text-button" disabled={busy || !status.configured || !canSynchronize} aria-describedby={!canSynchronize ? "calendar-schedule-status-hint" : undefined} onClick={() => run("sync")}>{busy === "sync" ? <span className="loading-indicator" role="status">Synchronizing…</span> : "Synchronize processed schedule"}</button>}
          {status.status !== "DISCONNECTED" && <button type="button" className="secondary-button action-text-button" disabled={busy} onClick={() => run("disconnect")}>{busy === "disconnect" ? <span className="loading-indicator" role="status">Disconnecting…</span> : "Disconnect Google Calendar"}</button>}
        </div>
        {!canSynchronize && <p id="calendar-schedule-status-hint">Your schedule must be processed before you can connect or synchronize it with Google Calendar.</p>}
        {status.status !== "DISCONNECTED" && <p className="calendar-disconnect-description">Disconnecting removes the app-created GUC schedule calendar and revokes this app's Google access.</p>}
      </>}
      {error && <button type="button" className="secondary-button action-text-button" disabled={busy || loadingStatus} onClick={() => { setLoadingStatus(true); setReload((value) => value + 1); }}>Refresh calendar connection</button>}
    </section>
  );
}
