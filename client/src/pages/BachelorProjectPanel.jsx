import { useState } from "react";
import { addAdvisingBachelorProject, removeAdvisingBachelorProject } from "../api/advisingApi";
import { getApiErrorMessage } from "../api/authApi";
import { formatDateTime, seasonLabel } from "./advisingFormat";

const BACHELOR_SEASONS = ["WINTER", "SPRING"];

// Requirement 60: add the bachelor project to an eligible student's open draft
// and choose Winter or Spring. The server rechecks eligibility, the draft term's
// season and the draft version; this panel only reflects its answer. Feedback
// is reported to the parent because the panel reloads with the draft.
export default function BachelorProjectPanel({
  studentId, academicTermId, bachelorProject, draft, disabled, saving, setSaving, onFeedback, onChanged,
}) {
  const [season, setSeason] = useState("");

  if (!bachelorProject) return null;
  const {
    eligible, reasons, failedCourses, selected, termSeason, canAdd, canRemove, message,
    companionLimits, companions,
  } = bachelorProject;
  const seasonAllowed = BACHELOR_SEASONS.includes(termSeason);
  const chosenSeason = season || (seasonAllowed ? termSeason : "");

  const runChange = async (change) => {
    if (saving || disabled || !draft) return;
    setSaving(true);
    onFeedback(null);
    try {
      const response = await change();
      try {
        await onChanged();
        onFeedback({ type: "success", text: response.data.message });
      } catch {
        onFeedback({ type: "success", text: `${response.data.message} Reload the student's details to see the latest state.` });
      }
    } catch (error) {
      onFeedback({ type: "error", text: getApiErrorMessage(error, "Unable to update the bachelor project.") });
      // A 409 means the draft or eligibility changed; reload the current state.
      if (error.response?.status === 409) await onChanged().catch(() => {});
    } finally {
      setSaving(false);
    }
  };

  const handleAdd = () => runChange(() =>
    addAdvisingBachelorProject(studentId, academicTermId, chosenSeason, draft.version));
  const handleRemove = () => runChange(() =>
    removeAdvisingBachelorProject(studentId, academicTermId, draft.version));

  return (
    <div className="bachelor-project" aria-labelledby="bachelor-project-heading">
      <div className="panel-header">
        <h3 className="panel-title" id="bachelor-project-heading">Bachelor project</h3>
        <span className={`status-badge ${selected ? "bachelor-included" : eligible ? "bachelor-eligible" : "bachelor-ineligible"}`}>
          {selected ? `In draft · ${seasonLabel(selected.season)}` : eligible ? "Eligible" : "Not eligible"}
        </span>
      </div>

      {selected ? (
        <>
          <p className="detail-note">
            Added {formatDateTime(selected.addedAt)} for the {seasonLabel(selected.season)} term. The project uses the
            whole standard allowance, so every course taken with it needs an approved and settled extra-hours request.
          </p>
          <p className="section-meta bachelor-companions">
            Courses with the project: {companions.total} / {companionLimits.maxCourses}
            {" · "}core {companions.core} / {companionLimits.maxCore}
            {" · "}humanities {companions.humanities} / {companionLimits.maxHumanities}
          </p>
          {message ? <p className="admin-hint">{message}</p> : null}
          {canRemove ? (
            <button className="secondary-button" type="button" disabled={saving || disabled} onClick={handleRemove}>
              {saving ? "Removing project..." : "Remove bachelor project"}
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
              <fieldset className="bachelor-season" disabled={saving || disabled || !canAdd}>
                <legend>Take the project in</legend>
                {BACHELOR_SEASONS.map((option) => (
                  <label key={option}>
                    <input type="radio" name={`bachelor-season-${studentId}`} value={option}
                      checked={chosenSeason === option}
                      disabled={option !== termSeason}
                      onChange={() => setSeason(option)} />
                    {seasonLabel(option)}
                    {option !== termSeason ? <span className="cell-secondary"> (draft is for {seasonLabel(termSeason)})</span> : null}
                  </label>
                ))}
              </fieldset>
              {message ? <p className="admin-hint">{message}</p> : null}
              <button className="primary-button" type="button" onClick={handleAdd}
                disabled={saving || disabled || !canAdd || !chosenSeason}>
                {saving ? "Adding project..." : "Add bachelor project"}
              </button>
            </>
          ) : null}
        </>
      )}
    </div>
  );
}
