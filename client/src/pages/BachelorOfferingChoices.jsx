import { formatTime } from "../utils/timeFormat";
import { useState } from "react";
import { addAdvisingBachelorOffering, removeAdvisingBachelorOffering } from "../api/advisingApi";
import { getApiErrorMessage } from "../api/authApi";
import { operationToast } from "../utils/operationToast";
import { MAJOR_LABELS, seasonLabel } from "./advisingFormat";

const formatMeeting = (meeting) =>
  `${seasonLabel(meeting.day)} ${formatTime(meeting.startTime)}–${formatTime(meeting.endTime)}${meeting.location ? ` · ${meeting.location}` : ""}`;

// Requirement 60: once the project is taken this term, the published bachelor
// offerings for the student's major are chosen like courses. Each has weekly
// meetings with its supervisor instead of lectures, tutorials and labs, and
// only one student can take it. The server rechecks every rule.
export default function BachelorOfferingChoices({
  studentId, academicTermId, offerings, draft, canChange, disabled, onFeedback, onChanged,
}) {
  const [busyId, setBusyId] = useState("");
  const inDraft = offerings.find((offering) => offering.inDraft);

  const run = async (offeringId, change, fallback, title) => {
    if (busyId || disabled || !draft) return;
    setBusyId(offeringId);
    onFeedback(null);
    try {
      const response = await change();
      operationToast.success({ title, description: response.data.message });
      await onChanged().catch(() => {});
    } catch (error) {
      onFeedback({ type: "error", text: getApiErrorMessage(error, fallback) });
      if (error.response?.status === 409) await onChanged().catch(() => {});
    } finally {
      setBusyId("");
    }
  };

  return (
    <div className="bachelor-choices" aria-labelledby="bachelor-choices-heading">
      <h3 className="panel-title" id="bachelor-choices-heading">Bachelor project</h3>
      {offerings.length === 0 ? (
        <p className="admin-hint">No published bachelor projects are available for this student's major in this term yet.</p>
      ) : (
        <table className="group-table eligible-courses-table">
          <caption className="visually-hidden">Bachelor project offerings</caption>
          <thead>
            <tr>
              <th scope="col">Project</th>
              <th scope="col">Supervisor</th>
              <th scope="col">Weekly meetings</th>
              <th scope="col">Draft selection</th>
            </tr>
          </thead>
          <tbody>
            {offerings.map((offering) => (
              <tr key={offering.offeringId}>
                <td>
                  <span className="mono">{offering.code}</span>
                  <span className="cell-secondary">{offering.title}</span>
                  <span className="cell-secondary">{offering.majors.map((major) => MAJOR_LABELS[major] || major).join(", ")}</span>
                </td>
                <td>{offering.supervisor.fullName}</td>
                <td>
                  <ul className="bachelor-meeting-list">
                    {offering.meetings.map((meeting) => <li key={`${meeting.day}-${meeting.startTime}`}>{formatMeeting(meeting)}</li>)}
                  </ul>
                </td>
                <td>
                  {offering.inDraft ? (
                    <button className="secondary-button action-text-button" type="button" aria-label={`Remove ${offering.code} from draft`}
                      disabled={Boolean(busyId) || disabled || !canChange}
                      onClick={() => run(offering.offeringId,
                        () => removeAdvisingBachelorOffering(studentId, academicTermId, draft.version),
                        "Unable to remove the bachelor project from the draft schedule.", "Bachelor offering removed") }>
                      {busyId === offering.offeringId ? "Removing..." : "Remove from draft"}
                    </button>
                  ) : (
                    <button className="secondary-button action-text-button" type="button" aria-label={`Add ${offering.code} to draft`}
                      disabled={Boolean(busyId) || disabled || !canChange || Boolean(inDraft)}
                      onClick={() => run(offering.offeringId,
                        () => addAdvisingBachelorOffering(studentId, academicTermId, offering.offeringId, draft.version),
                        "Unable to add the bachelor project to the draft schedule.", "Bachelor offering added") }>
                      {busyId === offering.offeringId ? "Adding..." : "Add to draft"}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
