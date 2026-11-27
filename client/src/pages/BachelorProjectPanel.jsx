import { useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { addAdvisingBachelorProject, removeAdvisingBachelorProject } from "../api/advisingApi";
import { getApiErrorMessage } from "../api/authApi";
import { operationToast } from "../utils/operationToast";
import { formatDateTime, seasonLabel, termLabel } from "./advisingFormat";
import { BachelorEligibility } from "./AdvisingSummary";

// Requirement 60: for an eligible student, an Advisor chooses Winter or Spring.
// The draft term's season adds the project to this term (open, empty draft
// during advising only); the other season plans it for the next term of that
// season and can be planned or unplanned on any advising schedule. The server
// rechecks every rule; this section only reflects its answer and reloads.
export function BachelorProjectStatus({ bachelorProject, title }) {
  if (!bachelorProject) return null;
  const { selected, eligible } = bachelorProject;
  return <span className={`status-badge ${selected ? "bachelor-included" : eligible ? "bachelor-eligible" : "bachelor-ineligible"}`} title={title}>
    {selected ? `${selected.takenThisTerm ? "In draft" : "Planned"} · ${seasonLabel(selected.season)}` : eligible ? "Eligible" : "Not eligible"}
  </span>;
}

function CoordinatorBachelorDraftDetails({ studentId, bachelorProject, saving, onRemove, draftScheduleTo }) {
  const location = useLocation();
  const { selected, academicTerm, companions, companionLimits, message, canRemove } = bachelorProject;
  const offering = selected.offering;
  const draftTo = draftScheduleTo || `/coordinator/students/${encodeURIComponent(studentId)}/draft-schedule`;
  const draftState = { ...location.state, returnTo: `${location.pathname}${location.search}`, studentType: "ADVISING" };
  const removeAction = canRemove ? <button className="secondary-button action-text-button bachelor-remove-action" type="button" disabled={saving} onClick={onRemove}>{saving ? "Saving..." : "Remove bachelor project"}</button> : null;
  return <div className="coordinator-bachelor-draft-layout">
    <div className={`coordinator-bachelor-draft-overview${!offering ? " is-unassigned" : ""}`}>
    <section className="coordinator-bachelor-project-card" aria-label="Assigned bachelor project">
      <div className="coordinator-bachelor-project-heading">
        <h3>{offering ? <><strong>{offering.code}</strong>{" "}<span>{offering.title}</span></> : "No published project selected"}</h3>
      </div>
      {offering ? <dl className="coordinator-bachelor-project-facts">
        <div><dt className="detail-label">Supervisor</dt><dd>{offering.supervisor.fullName}</dd></div>
        <div><dt className="detail-label">Meetings per week</dt><dd>{offering.meetingsPerWeek}</dd></div>
      </dl> : <p className="coordinator-bachelor-project-help">Choose a published project in the Courses to add section of the schedule draft.</p>}
      {!offering ? <div className="coordinator-bachelor-project-actions">
        <Link className="primary-button coordinator-bachelor-draft-link coordinator-bachelor-choose-link" to={draftTo} state={draftState}>Choose a project</Link>
        {removeAction}
      </div> : null}
    </section>
    <div className="coordinator-bachelor-draft-summary">
      <dl className="coordinator-bachelor-draft-dates">
        <div><dt className="detail-label" title="Planning status">In draft</dt><dd>{seasonLabel(selected.season)} · {academicTerm.academicYear}</dd></div>
        <div><dt className="detail-label">Added</dt><dd><time dateTime={selected.addedAt}>{formatDateTime(selected.addedAt)}</time></dd></div>
      </dl>
      <div className="coordinator-bachelor-draft-notes"><p className="detail-label">Notes</p><p>The project uses the whole standard allowance, so every course taken with it needs an approved and settled extra-hours request.</p></div>
    </div>
    </div>
    <section className="coordinator-bachelor-schedule-group" aria-label="Schedule draft">
      <h3 className="coordinator-bachelor-schedule-title">Schedule draft &amp; course limits</h3>
      <dl className="coordinator-bachelor-course-limits">
        <div><dt>Courses</dt><dd>{companions.total} / {companionLimits.maxCourses}</dd></div>
        <div><dt>Core</dt><dd>{companions.core} / {companionLimits.maxCore}</dd></div>
        <div><dt>Humanities</dt><dd>{companions.humanities} / {companionLimits.maxHumanities}</dd></div>
      </dl>
      {message ? <p className="coordinator-bachelor-draft-guidance">{message}</p> : null}
      <Link className="primary-button coordinator-bachelor-draft-link" to={draftTo}
        state={draftState}>Edit schedule draft <span aria-hidden="true">→</span></Link>
    </section>
    {offering ? removeAction : null}
  </div>;
}

export default function BachelorProjectPanel({ studentId, bachelorProject, onChanged, showHeader = true, showTerm = true, planningStatusInBody = false, draftScheduleTo, renderIneligibilityReasons }) {
  const [season, setSeason] = useState("");
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState(null);

  if (!bachelorProject) return null;
  const {
    academicTerm, eligible, reasons, failedCourses, selected, seasonOptions = [], draft, canAdd, canRemove, message,
    companionLimits, companions,
  } = bachelorProject;
  const available = seasonOptions.filter((option) => option.available);
  const chosenSeason = available.some((option) => option.season === season) ? season
    : (available.find((option) => option.takenThisTerm) || available[0])?.season || "";
  const chosenOption = seasonOptions.find((option) => option.season === chosenSeason);

  const runChange = async (change) => {
    if (saving || !draft) return;
    setSaving(true);
    setFeedback(null);
    try {
      const response = await change();
      try {
        await onChanged();
        operationToast.success({ key: `bachelor-project-${studentId}`, title: "Bachelor project updated", description: response.data.message });
      } catch {
        operationToast.warning({ key: `bachelor-project-${studentId}`, title: "Project saved; view needs refresh", description: "Reload the student's details to see the latest state." });
      }
    } catch (error) {
      setFeedback({ type: "error", text: getApiErrorMessage(error, "Unable to update the bachelor project.") });
      // A 409 means the draft or eligibility changed; reload the current state.
      if (error.response?.status === 409) await onChanged().catch(() => {});
    } finally {
      setSaving(false);
    }
  };

  const handleAdd = () => runChange(() =>
    addAdvisingBachelorProject(studentId, academicTerm.id, chosenSeason, draft.version));
  const handleRemove = () => runChange(() =>
    removeAdvisingBachelorProject(studentId, academicTerm.id, draft.version));

  return (
    <section className={`admin-panel bachelor-project${planningStatusInBody && selected?.takenThisTerm ? " coordinator-bachelor-in-draft" : ""}`} aria-labelledby={showHeader ? "bachelor-project-heading" : undefined} aria-label={showHeader ? undefined : "Bachelor project details"}>
      {showHeader ? <div className="panel-header">
        <h2 className="panel-title" id="bachelor-project-heading">Bachelor project · {termLabel(academicTerm)}</h2>
        <BachelorProjectStatus bachelorProject={bachelorProject} />
      </div> : showTerm ? <p className="section-meta coordinator-student-bachelor-term">{termLabel(academicTerm)}</p> : null}
      {selected && !planningStatusInBody ? <div className="bachelor-eligibility-summary">
        <p className="detail-label">Eligibility</p>
        <BachelorEligibility bachelorProject={bachelorProject} />
      </div> : null}
      {feedback ? (
        <p className={feedback.type === "error" ? "eligible-courses-error" : "admin-hint"}
          role={feedback.type === "error" ? "alert" : "status"}>{feedback.text}</p>
      ) : null}

      {selected && planningStatusInBody && selected.takenThisTerm ? <CoordinatorBachelorDraftDetails studentId={studentId} bachelorProject={bachelorProject} saving={saving} onRemove={handleRemove} draftScheduleTo={draftScheduleTo} /> : selected ? (
        <>
          {planningStatusInBody ? <dl className="coordinator-bachelor-detail-grid">
            <div>
              <dt className="detail-label" title="Planning status">{selected.takenThisTerm ? "In draft" : "Planned"}</dt>
              <dd className="detail-value">{seasonLabel(selected.season)} · {academicTerm.academicYear}</dd>
            </div>
            <div>
              <dt className="detail-label">Added</dt>
              <dd className="detail-value"><time dateTime={selected.addedAt}>{formatDateTime(selected.addedAt)}</time></dd>
            </div>
            <div className="coordinator-bachelor-notes">
              <dt className="detail-label">Notes</dt>
              <dd className="detail-value">{selected.takenThisTerm
                ? "The project uses the whole standard allowance, so every course taken with it needs an approved and settled extra-hours request."
                : `This ${seasonLabel(academicTerm.season)} draft keeps its normal credit-hour allowance.`}</dd>
            </div>
          </dl> : null}
          {selected.takenThisTerm ? (
            <>
              {!planningStatusInBody ? <p className="detail-note">
                Added {formatDateTime(selected.addedAt)} and taken this {seasonLabel(selected.season)} term. The project
                uses the whole standard allowance, so every course taken with it needs an approved and settled
                extra-hours request.
              </p> : null}
              {selected.offering ? (
                <p className="bachelor-offering-line">
                  <strong>{selected.offering.code}</strong> · {selected.offering.title} · supervised by{" "}
                  {selected.offering.supervisor.fullName} · {selected.offering.meetingsPerWeek} meeting
                  {selected.offering.meetingsPerWeek === 1 ? "" : "s"} per week
                </p>
              ) : (
                <p className="admin-hint">
                  Choose a published project in the Courses to add panel below and add it to the draft.
                </p>
              )}
              <p className="section-meta bachelor-companions">
                Courses with the project: {companions.total} / {companionLimits.maxCourses}
                {" · "}core {companions.core} / {companionLimits.maxCore}
                {" · "}humanities {companions.humanities} / {companionLimits.maxHumanities}
              </p>
            </>
          ) : !planningStatusInBody ? (
            <p className="detail-note">
              Added {formatDateTime(selected.addedAt)} and planned for the next {seasonLabel(selected.season)} term.
              This {seasonLabel(academicTerm.season)} draft keeps its normal credit-hour allowance.
            </p>
          ) : null}
          {message ? <p className="admin-hint">{message}</p> : null}
          {canRemove ? (
            <button className={`secondary-button action-text-button${!selected.takenThisTerm ? " bachelor-unplan-action" : " bachelor-remove-action"}`} type="button" disabled={saving} onClick={handleRemove}>
              {saving ? "Saving..." : selected.takenThisTerm ? "Remove bachelor project" : "Unplan bachelor project"}
            </button>
          ) : null}
        </>
      ) : (
        <>
          {!eligible && reasons.length ? renderIneligibilityReasons ? renderIneligibilityReasons(reasons) : (
            <ul className="bachelor-reasons">
              {reasons.map((reason) => <li key={reason}>{reason}</li>)}
            </ul>
          ) : null}
          {eligible && failedCourses.length ? (
            <p className="admin-hint">
              Failed courses still to retake: {failedCourses.map((course) => course.code).join(", ")}.
            </p>
          ) : null}
          {eligible ? (
            <>
              <fieldset className="bachelor-season" disabled={saving || !canAdd}>
                <legend>Take the project in</legend>
                {seasonOptions.map((option) => (
                  <label key={option.season}>
                    <input type="radio" name={`bachelor-season-${studentId}`} value={option.season}
                      checked={chosenSeason === option.season}
                      disabled={!option.available}
                      onChange={() => setSeason(option.season)} />
                    <span className="bachelor-season-copy"><span className="bachelor-season-name">{seasonLabel(option.season)}</span>{" "}
                    <span className="cell-secondary">
                      {option.takenThisTerm ? " (this term)" : ` (planned for the next ${seasonLabel(option.season)} term)`}
                    </span>
                    </span>
                  </label>
                ))}
              </fieldset>
              {message ? <p className="admin-hint">{message}</p> : null}
              {chosenOption?.takenThisTerm ? (
                planningStatusInBody ? <div className="coordinator-bachelor-allowance-note">
                  <p className="detail-label">Notes</p>
                  <p className="detail-value">Taking it this term uses the whole allowance; other courses need approved extra hours.</p>
                </div> : <p className="admin-hint">Taking it this term uses the whole allowance; other courses need approved extra hours.</p>
              ) : null}
              {seasonOptions.filter((option) => !option.available && option.message).map((option) => (
                <p className="admin-hint" key={option.season}>{seasonLabel(option.season)}: {option.message}</p>
              ))}
              <button className="primary-button action-text-button bachelor-add-action" type="button" onClick={handleAdd}
                disabled={saving || !canAdd || !chosenSeason}>
                {saving ? "Saving..." : chosenOption?.takenThisTerm
                  ? "Add bachelor project to this term"
                  : `Plan bachelor project for ${seasonLabel(chosenSeason || "SPRING")}`}
              </button>
            </>
          ) : null}
        </>
      )}
    </section>
  );
}
