import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { getCalendarStatus, authorizeGoogleCalendar, synchronizeCalendar, disconnectCalendar } from "../api/calendarApi";
import { getApiErrorMessage } from "../api/authApi";
import { operationToast } from "../utils/operationToast";

export default function CalendarConnectionPanel() {
  const [params] = useSearchParams();
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let cancelled = false;
    getCalendarStatus().then(({ data }) => { if (!cancelled) { setStatus(data); setError(""); } })
      .catch((err) => { if (!cancelled) setError(getApiErrorMessage(err, "Unable to load your calendar connection.")); });
    return () => { cancelled = true; };
  }, [reload]);
  const run = async (action) => {
    if (busy) return;
    setBusy(true); setError("");
    try {
      if (action === "authorize") {
        const { data } = await authorizeGoogleCalendar();
        window.location.assign(data.authorizationUrl);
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
    } catch (err) { setError(getApiErrorMessage(err, "Unable to complete the calendar operation.")); }
    finally { setBusy(false); }
  };
  return (
    <section className="admin-panel profile-panel calendar-connection" aria-label="Calendar connection">
      <h2 className="panel-title">Google Calendar</h2>
      <p>Connect securely with Google to synchronize your processed schedule. Your calendar password is never requested or stored here.</p>
      <p>Meetings repeat through the teaching period in Africa/Cairo time. A separate GUC calendar is used. Synchronize again after your processed schedule changes.</p>
      {!status && !error && <p role="status">Loading calendar connection...</p>}
      {params.get("calendar") === "connected" && status?.status === "CONNECTED" && <p role="status">Google Calendar connected. You can now synchronize your processed schedule.</p>}
      {params.get("calendar") === "denied" && <p role="status">Google Calendar access was not granted. You can try connecting again.</p>}
      {error && <p className="eligible-courses-error" role="alert">{error}</p>}
      {status && <>
        <p>Connection: <strong>{status.status === "CONNECTED" ? "Connected" : status.status === "ERROR" ? "Reconnect required" : "Not connected"}</strong></p>
        {status.lastSynchronizedAt && <p>Last synchronized: {new Date(status.lastSynchronizedAt).toLocaleString("en-US", { hour12: true, timeZone: "Africa/Cairo" })} (Cairo)</p>}
        {!status.configured && <p role="status">Google Calendar is not configured. Please contact administration.</p>}
        <div className="calendar-connection-actions">
          <button type="button" className="secondary-button" disabled={busy || !status.configured} onClick={() => run("authorize")}>
            {status.status === "DISCONNECTED" ? "Connect Google Calendar" : "Reconnect Google Calendar"}
          </button>
          {status.status === "CONNECTED" && <button type="button" className="secondary-button" disabled={busy || !status.configured} onClick={() => run("sync")}>Synchronize processed schedule</button>}
          {status.status !== "DISCONNECTED" && <button type="button" className="secondary-button" disabled={busy} onClick={() => run("disconnect")}>Disconnect Google Calendar</button>}
        </div>
      </>}
      {error && <button type="button" className="secondary-button" disabled={busy} onClick={() => setReload((value) => value + 1)}>Refresh calendar connection</button>}
      {busy && <p role="status">Updating calendar connection...</p>}
    </section>
  );
}
