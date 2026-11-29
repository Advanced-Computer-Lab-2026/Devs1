import ContentSkeleton, { SkeletonLine } from "../components/ContentSkeleton";
import { useEffect, useState } from "react";
import { getAdvisingSummary } from "../api/advisingApi";
import { getApiErrorMessage } from "../api/authApi";
import StudentScheduleHistory from "./StudentScheduleHistory";
import { WAITING_ON_LABELS } from "./advisingFormat";
import "./advising.css";

// Requirement 59: the system-calculated credit-hour allowance. Probation gives
// 25% fewer hours (rounded up) and no increase.
export function CreditHourAllowance({ allowance, showProbationExplanation = true }) {
  if (allowance.allowedHours === null) {
    return <p className="cell-muted">No standard allowance before semester 3</p>;
  }
  return (
    <>
      <p className="detail-value">{allowance.allowedHours} credit hours</p>
      {!allowance.probation || showProbationExplanation ? <p className="detail-sub">
        {allowance.probation
          ? `Probation: 25% below the ${allowance.standardHours}-hour standard, rounded up. No increase allowed.`
          : `Standard for semester ${allowance.currentSemester}. Extra hours may be requested.`}
      </p> : null}
    </>
  );
}

// Requirement 59: all semester 1-6 and English courses, with up to two failed
// semester 1-6 courses tolerated.
export function BachelorEligibility({ bachelorProject, showDetails = true, title }) {
  if (bachelorProject.status === "DONE") {
    return (
      <>
        <span className="status-badge bachelor-eligible" title={title}>Done</span>
        {showDetails ? <p className="detail-sub">Completed in semester 8.</p> : null}
      </>
    );
  }
  return (
    <>
      <span className={`status-badge ${bachelorProject.eligible ? "bachelor-eligible" : "bachelor-ineligible"}`} title={title}>
        {bachelorProject.eligible ? "Eligible" : "Not eligible"}
      </span>
      {showDetails && bachelorProject.eligible && bachelorProject.failedCourses.length ? (
        <p className="detail-sub">
          Eligible with failed {bachelorProject.failedCourses.map((course) => course.code).join(", ")}
        </p>
      ) : null}
      {showDetails && !bachelorProject.eligible ? (
        <ul className="bachelor-reasons">
          {bachelorProject.reasons.map((reason) => <li key={reason}>{reason}</li>)}
        </ul>
      ) : null}
    </>
  );
}

// Requirement 59: read-only summary for Coordinators and Administrators in the
// student directory. The status is derived by the server, never selected here.
export default function AdvisingSummary({ studentId, refreshKey, showHeading = true, showHistory = true, showBachelor = true, showStatus = true, showBlockingStep = false, showProbationExplanation = true, compact = false, statusBeforeReasons = false, renderContent }) {
  const [state, setState] = useState(null);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let cancelled = false;
    getAdvisingSummary(studentId)
      .then((response) => { if (!cancelled) setState({ studentId, retry, refreshKey, data: response.data, message: "" }); })
      .catch((error) => {
        if (!cancelled) setState({ studentId, retry, refreshKey, data: null,
          message: getApiErrorMessage(error, "Unable to load the advising summary.") });
      });
    return () => { cancelled = true; };
  }, [studentId, retry, refreshKey]);

  const current = state?.studentId === studentId && state.retry === retry && state.refreshKey === refreshKey ? state : null;
  const summary = current?.data;
  const Container = showHeading ? "section" : "div";

  const bachelorField = <div>
    <p className="detail-label">Bachelor project</p>
    {!current ? <p className="detail-value"><SkeletonLine width="60%" /></p>
      : summary ? <BachelorEligibility bachelorProject={summary.bachelorProject} showDetails={!compact} />
        : <p className="cell-muted">Unavailable</p>}
  </div>;
  const blockingStepField = <div>
    <p className="detail-label">Blocking step</p>
    {!current ? <p className="detail-value"><SkeletonLine width="60%" /></p>
      : !summary ? <p className="cell-muted">Unavailable</p>
        : summary.workflow.blockingStep ? <>
          <span className="waiting-on">Waiting on {WAITING_ON_LABELS[summary.workflow.waitingOn] || "—"}</span>
          <p className="detail-sub advising-summary-blocking-step">{summary.workflow.blockingStep}</p>
        </> : <p className="cell-muted">Nothing blocking</p>}
  </div>;
  const scheduleStatusField = showStatus && summary ? <div>
    <p className="detail-label">Schedule status</p>
    <span className={compact ? "advising-summary-status-text" : `status-badge workflow-${summary.workflow.status.toLowerCase()}`}>{summary.workflow.label}</span>
    <p className="detail-sub">{summary.workflow.blockingStep || "Nothing blocking"}</p>
  </div> : null;
  const fields = (blockingStepReplacement) => (
    <Container className="advising-summary" aria-labelledby={showHeading ? "advising-summary-heading" : undefined}>
      {showHeading ? <h3 className="panel-title" id="advising-summary-heading">Advising summary</h3> : null}
      {!current ? <ContentSkeleton variant="advising-summary" label="Loading advising summary...">
        <div className={`advising-summary-grid${compact ? " advising-summary-compact" : ""}`}>
          {[statusBeforeReasons && showStatus ? "Schedule status" : "Advising reasons", "Credit-hour allowance", ...(showStatus ? [statusBeforeReasons ? "Advising reasons" : "Schedule status"] : []),
            ...(showBlockingStep ? ["Blocking step"] : []), ...(showBachelor && !renderContent ? ["Bachelor project"] : [])].map(label => (
            label === "Blocking step" && blockingStepReplacement !== undefined ? <div key={label} style={{ display: "contents" }}>{blockingStepReplacement}</div> : <div key={label}><p className="detail-label">{label}</p><p className="detail-value"><SkeletonLine width="60%" /></p>
              {label === "Credit-hour allowance" && <p className="detail-sub"><SkeletonLine width="75%" /></p>}
            </div>
          ))}
        </div>
      </ContentSkeleton> : null}
      {current?.message ? (
        <>
          <p className="eligible-courses-error" role="alert">{current.message}</p>
          <button className="secondary-button action-text-button" type="button" onClick={() => setRetry((value) => value + 1)}>
            Retry advising summary
          </button>
        </>
      ) : null}
      {summary ? (
        <div className={`advising-summary-grid${compact ? " advising-summary-compact" : ""}`}>
          {statusBeforeReasons ? scheduleStatusField : null}
          {statusBeforeReasons ? <div>
            <p className="detail-label">Credit-hour allowance</p>
            <CreditHourAllowance allowance={summary.creditHourAllowance} showProbationExplanation={showProbationExplanation} />
          </div> : null}
          <div>
            <p className="detail-label">Advising reasons</p>
            {summary.advisingReasons.length ? (compact ? (
              <p className="advising-summary-reason-text">{summary.advisingReasons.map((reason) => reason.label).join("; ")}</p>
            ) : (
              <ul className="reason-list">
                {summary.advisingReasons.map((reason) => (
                  <li key={reason.value} className="reason-chip">{reason.label}</li>
                ))}
              </ul>
            )) : <p className="cell-muted">None recorded</p>}
          </div>
          {!statusBeforeReasons ? <div>
            <p className="detail-label">Credit-hour allowance</p>
            <CreditHourAllowance allowance={summary.creditHourAllowance} showProbationExplanation={showProbationExplanation} />
          </div> : null}
          {!statusBeforeReasons ? scheduleStatusField : null}
          {showBlockingStep ? blockingStepReplacement === undefined ? blockingStepField : blockingStepReplacement : null}
          {showBachelor && !renderContent ? bachelorField : null}
        </div>
      ) : null}
      {/* Requirement 123: shown with the selected student's advising details. */}
      {showHistory ? <StudentScheduleHistory studentId={studentId} /> : null}
    </Container>
  );
  return renderContent ? renderContent({ fields, bachelorField, blockingStepField }) : fields();
}
