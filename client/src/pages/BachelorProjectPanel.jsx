import { useState } from "react";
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
export function BachelorProjectStatus({ bachelorProject }) {
  if (!bachelorProject) return null;
  const { selected, eligible } = bachelorProject;
  return <span className={`status-badge ${selected ? "bachelor-included" : eligible ? "bachelor-eligible" : "bachelor-ineligible"}`}>
    {selected ? `${selected.takenThisTerm ? "In draft" : "Planned"} · ${seasonLabel(selected.season)}` : eligible ? "Eligible" : "Not eligible"}
  </span>;
}

export default function BachelorProjectPanel({ studentId, bachelorProject, onChanged, showHeader = true }) {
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
    <section className="admin-panel bachelor-project" aria-labelledby={showHeader ? "bachelor-project-heading" : undefined} aria-label={showHeader ? undefined : "Bachelor project details"}>
      {showHeader ? <div className="panel-header">
        <h2 className="panel-title" id="bachelor-project-heading">Bachelor project · {termLabel(academicTerm)}</h2>
        <BachelorProjectStatus bachelorProject={bachelorProject} />
      </div> : <p className="section-meta coordinator-student-bachelor-term">{termLabel(academicTerm)}</p>}
      {selected ? <div className="bachelor-eligibility-summary">
        <p className="detail-label">Eligibility</p>
        <BachelorEligibility bachelorProject={bachelorProject} />
      </div> : null}
      {feedback ? (
        <p className={feedback.type === "error" ? "eligible-courses-error" : "admin-hint"}
          role={feedback.type === "error" ? "alert" : "status"}>{feedback.text}</p>
      ) : null}

      {selected ? (
        <>
          {selected.takenThisTerm ? (
            <>
              <p className="detail-note">
                Added {formatDateTime(selected.addedAt)} and taken this {seasonLabel(selected.season)} term. The project
                uses the whole standard allowance, so every course taken with it needs an approved and settled
                extra-hours request.
              </p>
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
          ) : (
            <p className="detail-note">
              Added {formatDateTime(selected.addedAt)} and planned for the next {seasonLabel(selected.season)} term.
              This {seasonLabel(academicTerm.season)} draft keeps its normal credit-hour allowance.
            </p>
          )}
          {message ? <p className="admin-hint">{message}</p> : null}
          {canRemove ? (
            <button className={`secondary-button action-text-button${!selected.takenThisTerm ? " bachelor-unplan-action" : ""}`} type="button" disabled={saving} onClick={handleRemove}>
              {saving ? "Saving..." : selected.takenThisTerm ? "Remove bachelor project" : "Unplan bachelor project"}
            </button>
          ) : null}
        </>
      ) : (
        <>
          <p className="detail-note">
            Requires every semester 1-6 course and every English course, including RPW. One or two failed semester 1-6
            courses are allowed. Up to four courses can be taken with the project (at most two core and two humanities:
            German, Seminar, Introduction to Management, Project Management) through the extra-hours approval and
            payment flow.
          </p>
          {!eligible && reasons.length ? (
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
                    {seasonLabel(option.season)}
                    <span className="cell-secondary">
                      {option.takenThisTerm ? " (this term)" : ` (planned for the next ${seasonLabel(option.season)} term)`}
                    </span>
                  </label>
                ))}
              </fieldset>
              {message ? <p className="admin-hint">{message}</p> : null}
              {chosenOption?.takenThisTerm ? (
                <p className="admin-hint">Taking it this term uses the whole allowance; other courses need approved extra hours.</p>
              ) : null}
              {seasonOptions.filter((option) => !option.available && option.message).map((option) => (
                <p className="admin-hint" key={option.season}>{seasonLabel(option.season)}: {option.message}</p>
              ))}
              <button className="primary-button action-text-button" type="button" onClick={handleAdd}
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
