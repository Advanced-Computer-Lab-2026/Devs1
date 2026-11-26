import { useRef, useState } from "react";
import { assignNormalBachelorProject, removeNormalBachelorProject } from "../api/coordinatorApi";
import { getApiErrorMessage } from "../api/authApi";
import { operationToast } from "../utils/operationToast";
import { formatTime } from "../utils/timeFormat";
import { BachelorEligibility } from "./AdvisingSummary";
import { seasonLabel, termLabel } from "./advisingFormat";

export default function NormalBachelorProjectPanel({ studentId, project: summary, canManage, onChanged }) {
  const [season, setSeason] = useState("");
  const [offeringId, setOfferingId] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const busy = useRef(false);
  if (!summary) return null;
  const seasonOptions = summary.seasonOptions || [{ ...summary, season: summary.academicTerm?.season || "WINTER", isCurrentTerm: true }];
  const chosenSeason = seasonOptions.some((option) => option.season === season) ? season :
    (seasonOptions.find((option) => option.assigned) || seasonOptions.find((option) => option.isCurrentTerm) ||
      seasonOptions.find((option) => option.academicTerm) || seasonOptions[0]).season;
  const project = seasonOptions.find((option) => option.season === chosenSeason) || summary;
  const chosen = project.offerings.find((offering) => offering.id === offeringId);
  const displayed = project.selected || chosen;

  const change = async (removing) => {
    if (busy.current || !canManage || (!removing && !chosen)) return;
    busy.current = true;
    setSaving(true);
    setError("");
    try {
      const data = { academicTerm: project.academicTerm.id, version: project.version };
      if (removing) await removeNormalBachelorProject(studentId, data);
      else await assignNormalBachelorProject(studentId, { ...data, bachelorOffering: chosen.id });
      try {
        await onChanged();
        setOfferingId("");
        operationToast.success({ title: removing ? "Bachelor project removed" : "Bachelor project assigned" });
      } catch {
        setError("The project was saved. Close and reopen the student's details to see the latest state.");
      }
    } catch (failure) {
      setError(getApiErrorMessage(failure, "Unable to update the bachelor project."));
      if (failure.response?.status === 409) await onChanged().catch(() => {});
    } finally {
      busy.current = false;
      setSaving(false);
    }
  };

  const projectDetails = displayed ? (
    <div className="normal-bachelor-selection">
      <p className="detail-value">{displayed.code} · {displayed.title}</p>
      <p className="detail-sub">Supervisor: {displayed.supervisor.fullName}</p>
      <ul className="bachelor-meeting-list" aria-label="Weekly project meetings">
        {displayed.meetings.map((meeting) => <li key={`${meeting.day}-${meeting.startTime}`}>
          {seasonLabel(meeting.day)} {formatTime(meeting.startTime)}–{formatTime(meeting.endTime)}
          {meeting.location ? ` · ${meeting.location}` : ""}
        </li>)}
      </ul>
    </div>
  ) : null;

  return (
    <section className="advising-summary bachelor-project normal-bachelor-project" aria-labelledby="normal-bachelor-heading"
      aria-busy={saving}>
      <h3 className="panel-title" id="normal-bachelor-heading">Bachelor project</h3>
      <p className="detail-label">Eligibility</p>
      <BachelorEligibility bachelorProject={project} />
      {project.status !== "DONE" && (project.eligible || project.assigned) ? <>
      {canManage && project.eligible ? (
        <fieldset className="bachelor-season" disabled={saving}>
          <legend>Take the bachelor project in</legend>
          {seasonOptions.map((option) => <label key={option.season}>
            <input type="radio" name={`normal-bachelor-season-${studentId}`} value={option.season}
              checked={chosenSeason === option.season} disabled={!option.academicTerm}
              onChange={() => { setSeason(option.season); setOfferingId(""); setError(""); }} />
            {seasonLabel(option.season)}
            <span className="cell-secondary">{option.isCurrentTerm ? " (this term)" :
              option.academicTerm ? ` (${option.academicTerm.academicYear})` : " (term not configured)"}</span>
          </label>)}
        </fieldset>
      ) : null}
      {project.academicTerm ? <p className="detail-sub">Selected term: {termLabel(project.academicTerm)}</p> : null}
      {canManage ? seasonOptions.filter((option) => !option.academicTerm && option.season !== chosenSeason).map((option) => (
        <p className="admin-hint" key={option.season}>{option.message}</p>
      )) : null}
      {project.assigned ? <p className="detail-value" role="status">Project assigned</p> : null}
      {project.message ? <p className="admin-hint">{project.message}</p> : null}
      {canManage && project.eligible && !project.assigned ? (
        <form className="normal-bachelor-form" onSubmit={(event) => { event.preventDefault(); void change(false); }}>
          <label htmlFor="normal-bachelor-offering">Published project</label>
          <select id="normal-bachelor-offering" value={chosen?.id || ""}
            onChange={(event) => { setOfferingId(event.target.value); setError(""); }}
            disabled={saving || !project.canAdd} required>
            <option value="">Select a bachelor project</option>
            {project.offerings.map((offering) => <option key={offering.id} value={offering.id}>
              {offering.code} · {offering.title}
            </option>)}
          </select>
          {project.canAdd && !project.offerings.length ? (
            <p className="admin-hint">No published projects are available for this student's major in this term.</p>
          ) : null}
          {projectDetails}
          <p className="admin-hint">The project is assigned to the selected term. That term's course schedule must be empty. Courses in other terms stay unchanged.</p>
          <button className="primary-button action-text-button" type="submit" disabled={saving || !project.canAdd || !chosen}>
            {saving ? "Assigning..." : "Assign bachelor project"}
          </button>
        </form>
      ) : null}
      {!canManage || project.assigned ? projectDetails : null}
      {canManage && project.canRemove ? (
        <button className="secondary-button action-text-button" type="button" disabled={saving} onClick={() => void change(true)}>
          {saving ? "Removing..." : "Remove bachelor project"}
        </button>
      ) : null}
      {error ? <p className="feedback feedback-error" role="alert">{error}</p> : null}
      </> : null}
    </section>
  );
}
