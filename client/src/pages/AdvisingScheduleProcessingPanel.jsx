import { useEffect, useRef, useState } from "react";
import { getApiErrorMessage } from "../api/authApi";
import {
  getScheduleProcessingStatus,
  getScheduleReviewReadiness,
  markAdvisingScheduleReady,
  processAdvisingSchedule,
  reopenAdvisingSchedule,
} from "../api/advisingApi";

const REASON_LIMIT = 1000;
const formatDate = (value) => (value ? new Date(value).toLocaleString() : "—");

// Requirements 80-82: staff release a valid draft for student review, process
// a review-ready schedule, or reopen a processed schedule with a reason.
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
      .then(async (response) => {
        let readiness = null;
        let readinessMessage = "";
        if (response.data.schedule?.status === "DRAFT") {
          try {
            const checked = await getScheduleReviewReadiness(studentId);
            readiness = checked.data;
          } catch (error) {
            readinessMessage = getApiErrorMessage(error, "Unable to validate the draft for student review.");
          }
        }
        if (!cancelled) setState({ studentId, reload, data: response.data, readiness, readinessMessage, message: "" });
      })
      .catch((error) => {
        if (!cancelled) setState({ studentId, reload, data: null,
          message: getApiErrorMessage(error, "Unable to load the schedule processing status.") });
      });
    return () => { cancelled = true; };
  }, [studentId, reload]);

  const loaded = state?.studentId === studentId && state.reload === reload ? state : null;
  const data = loaded?.data;
  const schedule = data?.schedule;
  const trimmedReason = reason.trim();
  const reasonTooLong = trimmedReason.length > REASON_LIMIT;
  const readiness = loaded?.readiness;
  // Requirement 80: two reads must describe the same persisted draft before
  // readiness can enable an action. Refreshing never reuses an older result.
  const readinessMatches = schedule?.status === "DRAFT" && readiness?.schedule?.status === "DRAFT" &&
    readiness.schedule.id === schedule.id && readiness.schedule.academicTerm === schedule.academicTerm &&
    readiness.schedule.version === schedule.version;
  const readinessIssues = [...(readiness?.blockers || []), ...(readiness?.validationIssues || [])];
  const canMarkReady = readinessMatches && readiness.canMarkReady && readinessIssues.length === 0;

  const refreshValidation = () => {
    if (savingRef.current) return;
    setConfirming(null);
    setReload((value) => value + 1);
  };

  const run = async (action) => {
    if (savingRef.current || !loaded || !schedule ||
        (action === "ready" && !canMarkReady) ||
        (action === "process" && !data.canProcess) ||
        (action === "reopen" && (!data.canReopen || !trimmedReason || reasonTooLong))) return;
    savingRef.current = true;
    setSaving(true);
    setFeedback({ text: "", type: "", blockers: [], validationIssues: [] });
    try {
      const response = action === "ready"
        ? await markAdvisingScheduleReady(studentId, schedule.academicTerm, schedule.version)
        : action === "process"
          ? await processAdvisingSchedule(studentId, schedule.academicTerm, schedule.version)
          : await reopenAdvisingSchedule(studentId, schedule.academicTerm, schedule.version, trimmedReason);
      setFeedback({ text: response.data.message, type: "success", blockers: [], validationIssues: [] });
      setReason("");
      setConfirming(null);
      // Requirement 80: a failed read after persistence must not imply that
      // the status transition failed or permit a duplicate submission.
      try {
        await onChanged?.(response.data.schedule);
      } catch {
        setFeedback({ text: `${response.data.message} Reload the schedule to see its latest details.`,
          type: "success", blockers: [], validationIssues: [] });
      }
    } catch (error) {
      const body = error.response?.data || {};
      setFeedback({
        text: getApiErrorMessage(error, action === "ready" ? "Unable to mark the schedule ready for student review."
          : action === "process" ? "Unable to process the schedule." : "Unable to reopen the schedule."),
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

  const feedbackContent = feedback.text ? (
    <div className={`feedback feedback-${feedback.type}`} role={feedback.type === "error" ? "alert" : "status"}>
      <p>{feedback.text}</p>
      {[...feedback.blockers, ...feedback.validationIssues].length ? (
        <ul>{[...feedback.blockers, ...feedback.validationIssues].map((item, index) => <li key={`${item.message}:${index}`}>{item.message}</li>)}</ul>
      ) : null}
    </div>
  ) : null;

  if (!loaded) {
    return (
      <section className="admin-panel schedule-processing-panel no-print" aria-label="Schedule processing" aria-busy="true">
        <p className="admin-hint loading-indicator" role="status">Loading processing status...</p>
        {feedbackContent}
      </section>
    );
  }
  if (!data) {
    return (
      <section className="admin-panel schedule-processing-panel no-print" aria-label="Schedule processing">
        {feedbackContent}
        <p className="feedback feedback-error" role="alert">{loaded.message}</p>
        <button type="button" className="secondary-button" onClick={refreshValidation}>Retry</button>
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
              : schedule.status === "DRAFT"
                ? "Mark the completed draft Ready for Student Review before processing it."
                : "Processing finalizes the schedule. The student can then view and download it but can no longer request slot changes."}
          </p>
        </div>
      </div>

      {feedbackContent}

      {schedule.status === "DRAFT" && schedule.reopenedAt ? (
        <div className="schedule-processing-note" role="status">
          <strong>Reopened {formatDate(schedule.reopenedAt)}</strong>
          <p className="removal-details-text">{schedule.reopenReason}</p>
          <span className="admin-hint">
            The schedule is hidden from the student until it is completed and marked Ready for Student Review again.
          </span>
        </div>
      ) : null}

      {/* Requirement 80: only a current, completely validated draft can be
          made read-only for its student and opened to slot-change requests. */}
      {schedule.status === "DRAFT" ? (
        <>
          <p className="admin-hint">
            Complete the required courses and lecture, tutorial and lab slots before marking the schedule Ready for Student Review.
            The student can then view it read-only and request slot changes before processing.
          </p>
          {loaded.readinessMessage ? (
            <p className="feedback feedback-error" role="alert">{loaded.readinessMessage}</p>
          ) : !readinessMatches ? (
            <p className="feedback feedback-error" role="alert">The draft has changed or its validation is unavailable. Refresh validation before continuing.</p>
          ) : readinessIssues.length ? (
            <div className="schedule-processing-blockers">
              <strong>Resolve before student review</strong>
              <ul>{readinessIssues.map((item, index) => <li key={`${item.message}:${index}`}>{item.message}</li>)}</ul>
            </div>
          ) : canMarkReady ? (
            <p className="admin-hint">The completed draft has no blocking validation issues.</p>
          ) : (
            <p className="admin-hint">{readiness.message || "This draft cannot be marked ready for student review yet."}</p>
          )}
          {confirming === "ready" ? (
            <div className="schedule-processing-confirm" role="alertdialog" aria-label="Confirm student review">
              <p>Mark this schedule Ready for Student Review? Draft editing stops, and the student can view it and request slot changes.</p>
              <div className="slot-change-request-actions">
                <button type="button" className="secondary-button" onClick={() => setConfirming(null)} disabled={saving}>Cancel</button>
                <button type="button" className="primary-button" onClick={() => run("ready")} disabled={!canMarkReady || saving}>
                  {saving ? "Saving..." : "Confirm student review"}
                </button>
              </div>
            </div>
          ) : (
            <div className="slot-change-request-actions">
              <button type="button" className="secondary-button" onClick={refreshValidation} disabled={saving}>Refresh validation</button>
              <button type="button" className="primary-button" disabled={!canMarkReady || saving}
                onClick={() => setConfirming("ready")}>
                Mark Ready for Student Review
              </button>
            </div>
          )}
        </>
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
