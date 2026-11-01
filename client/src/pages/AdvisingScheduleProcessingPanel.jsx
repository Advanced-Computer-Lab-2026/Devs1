import { useEffect, useRef, useState } from "react";
import { getApiErrorMessage } from "../api/authApi";
import {
  getScheduleProcessingStatus,
  processAdvisingSchedule,
  reopenAdvisingSchedule,
} from "../api/advisingApi";

const REASON_LIMIT = 1000;
const formatDate = (value) => (value ? new Date(value).toLocaleString() : "—");

// Requirements 81 and 82: staff process a review-ready advising schedule once
// nothing blocks it, or reopen a processed schedule with a required reason.
export default function AdvisingScheduleProcessingPanel({ studentId, onChanged }) {
  const [state, setState] = useState(null);
  const [reload, setReload] = useState(0);
  const [confirming, setConfirming] = useState(null);
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [feedback, setFeedback] = useState({ text: "", type: "", blockers: [], validationIssues: [] });

  useEffect(() => {
    let cancelled = false;
    getScheduleProcessingStatus(studentId)
      .then((response) => { if (!cancelled) setState({ reload, data: response.data, message: "" }); })
      .catch((error) => {
        if (!cancelled) setState({ reload, data: null,
          message: getApiErrorMessage(error, "Unable to load the schedule processing status.") });
      });
    return () => { cancelled = true; };
  }, [studentId, reload]);

  const loaded = state?.reload === reload ? state : null;
  const data = state?.data;
  const schedule = data?.schedule;
  const trimmedReason = reason.trim();
  const reasonTooLong = trimmedReason.length > REASON_LIMIT;

  const run = async (action) => {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setFeedback({ text: "", type: "", blockers: [], validationIssues: [] });
    try {
      const response = action === "process"
        ? await processAdvisingSchedule(studentId, schedule.academicTerm, schedule.version)
        : await reopenAdvisingSchedule(studentId, schedule.academicTerm, schedule.version, trimmedReason);
      setFeedback({ text: response.data.message, type: "success", blockers: [], validationIssues: [] });
      setReason("");
      setConfirming(null);
      onChanged?.();
    } catch (error) {
      const body = error.response?.data || {};
      setFeedback({
        text: getApiErrorMessage(error, action === "process" ? "Unable to process the schedule." : "Unable to reopen the schedule."),
        type: "error",
        blockers: body.blockers || [],
        validationIssues: body.validationIssues || [],
      });
      setConfirming(null);
    } finally {
      savingRef.current = false;
      setSaving(false);
      // Show the saved state, including anything that changed meanwhile.
      setReload((value) => value + 1);
    }
  };

  if (!state) {
    return (
      <section className="admin-panel schedule-processing-panel no-print" aria-label="Schedule processing" aria-busy="true">
        <p className="admin-hint loading-indicator" role="status">Loading processing status...</p>
      </section>
    );
  }
  if (!data) {
    return (
      <section className="admin-panel schedule-processing-panel no-print" aria-label="Schedule processing">
        <p className="feedback feedback-error" role="alert">{state.message}</p>
        <button type="button" className="secondary-button" onClick={() => setReload((value) => value + 1)}>Retry</button>
      </section>
    );
  }
  if (!schedule) return null;

  const isProcessed = schedule.status === "PROCESSED";
  const reviewIssues = [...data.blockers, ...data.validationIssues];

  return (
    <section className="admin-panel schedule-processing-panel no-print" aria-labelledby="schedule-processing-title"
      aria-busy={!loaded || saving}>
      <div className="panel-header">
        <div>
          <h2 className="panel-title" id="schedule-processing-title">Schedule processing</h2>
          <p className="admin-hint">
            {isProcessed
              ? `Processed ${formatDate(schedule.processedAt)}. The student can view and download this final schedule.`
              : "Processing finalizes the schedule. The student can then view and download it but can no longer request slot changes."}
          </p>
        </div>
      </div>

      {feedback.text ? (
        <div className={`feedback feedback-${feedback.type}`} role={feedback.type === "error" ? "alert" : "status"}>
          <p>{feedback.text}</p>
          {[...feedback.blockers, ...feedback.validationIssues].length ? (
            <ul>{[...feedback.blockers, ...feedback.validationIssues].map((item) => <li key={item.message}>{item.message}</li>)}</ul>
          ) : null}
        </div>
      ) : null}

      {schedule.status === "DRAFT" && schedule.reopenedAt ? (
        <div className="schedule-processing-note" role="status">
          <strong>Reopened {formatDate(schedule.reopenedAt)}</strong>
          <p className="removal-details-text">{schedule.reopenReason}</p>
          <span className="admin-hint">
            The schedule is hidden from the student until it is completed and marked Ready for Student Review again.
          </span>
        </div>
      ) : null}

      {!isProcessed && schedule.status !== "DRAFT" ? (
        <>
          {reviewIssues.length ? (
            <div className="schedule-processing-blockers">
              <strong>Resolve before processing</strong>
              <ul>{reviewIssues.map((item) => <li key={item.message}>{item.message}</li>)}</ul>
            </div>
          ) : data.canProcess ? (
            <p className="admin-hint">No pending requests or validation issues block processing.</p>
          ) : (
            <p className="admin-hint">Only a completed schedule that is Ready for Student Review can be processed.</p>
          )}
          {confirming === "process" ? (
            <div className="schedule-processing-confirm" role="alertdialog" aria-label="Confirm processing">
              <p>Process this schedule? It becomes final, and the student can no longer request slot changes.</p>
              <div className="slot-change-request-actions">
                <button type="button" className="secondary-button" onClick={() => setConfirming(null)} disabled={saving}>Cancel</button>
                <button type="button" className="primary-button" onClick={() => run("process")} disabled={saving}>
                  {saving ? "Processing..." : "Confirm processing"}
                </button>
              </div>
            </div>
          ) : (
            <div className="slot-change-request-actions">
              <button type="button" className="primary-button" disabled={!data.canProcess || !loaded || saving}
                onClick={() => setConfirming("process")}>
                Process schedule
              </button>
            </div>
          )}
        </>
      ) : null}

      {isProcessed ? (
        <form className="slot-change-request-form" noValidate
          onSubmit={(event) => { event.preventDefault(); if (trimmedReason && !reasonTooLong) setConfirming("reopen"); }}>
          <label htmlFor="schedule-reopen-reason">Reason for reopening (required)</label>
          <textarea id="schedule-reopen-reason" rows={3} value={reason} disabled={saving}
            onChange={(event) => { setReason(event.target.value); setConfirming(null); }}
            aria-invalid={reasonTooLong} aria-describedby="schedule-reopen-reason-count" />
          <span id="schedule-reopen-reason-count" className={`slot-change-note-count${reasonTooLong ? " is-over" : ""}`}>
            {trimmedReason.length}/{REASON_LIMIT}{reasonTooLong ? " · The reason is too long." : ""}
          </span>
          {confirming === "reopen" ? (
            <div className="schedule-processing-confirm" role="alertdialog" aria-label="Confirm reopening">
              <p>Reopen this schedule? It returns to Draft and is hidden from the student until it is ready for review again.</p>
              <div className="slot-change-request-actions">
                <button type="button" className="secondary-button" onClick={() => setConfirming(null)} disabled={saving}>Cancel</button>
                <button type="button" className="primary-button" onClick={() => run("reopen")} disabled={saving}>
                  {saving ? "Reopening..." : "Confirm reopening"}
                </button>
              </div>
            </div>
          ) : (
            <div className="slot-change-request-actions">
              <button type="submit" className="secondary-button" disabled={!trimmedReason || reasonTooLong || !loaded || saving}>
                Reopen schedule
              </button>
            </div>
          )}
        </form>
      ) : null}
    </section>
  );
}
