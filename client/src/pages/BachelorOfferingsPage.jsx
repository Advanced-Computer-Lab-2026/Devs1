import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { getAcademicTerms, getActiveAcademicTerm } from "../api/academicTermApi";
import { getApiErrorMessage } from "../api/authApi";
import {
  createBachelorOffering,
  deleteBachelorOffering,
  listBachelorOfferings,
  listBachelorProjects,
  setBachelorOfferingPublication,
  updateBachelorOffering,
} from "../api/bachelorApi";
import AdminPageShell from "./AdminPageShell";
import ConfirmDialog from "./ConfirmDialog";
import FilterPanel from "../components/FilterPanel";
import { DAYS, SLOT_TIME_PAIRS, statusLabel } from "./courseOfferingConstants";
import { MAJOR_LABELS, seasonLabel, termLabel } from "./advisingFormat";
import "./bachelorAdmin.css";

const MAX_MEETINGS = 5;
const slotKey = (meeting) => `${meeting.startTime}-${meeting.endTime}`;
const newMeeting = () => ({ day: "SUNDAY", startTime: SLOT_TIME_PAIRS[0].start, endTime: SLOT_TIME_PAIRS[0].end, location: "" });
const formatMeeting = (meeting) =>
  `${seasonLabel(meeting.day)} ${meeting.startTime}–${meeting.endTime}${meeting.location ? ` · ${meeting.location}` : ""}`;

// Requirement 60: bachelor offerings, like course offerings: a catalogue
// project offered in a Winter or Spring term with weekly meetings with its
// supervisor (instead of lectures, tutorials and labs), for one student.
export default function BachelorOfferingsPage() {
  const [terms, setTerms] = useState([]);
  const [termId, setTermId] = useState("");
  const [projects, setProjects] = useState([]);
  const [state, setState] = useState({ loading: true, offerings: [], message: "" });
  const [reload, setReload] = useState(0);
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [feedback, setFeedback] = useState("");
  const [busyId, setBusyId] = useState("");
  const [pendingDelete, setPendingDelete] = useState(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all([getAcademicTerms(), getActiveAcademicTerm().catch(() => null), listBachelorProjects()])
      .then(([termsResponse, activeResponse, projectsResponse]) => {
        if (cancelled) return;
        const available = (termsResponse.data.terms || []).filter((term) => ["WINTER", "SPRING"].includes(term.season));
        setTerms(available);
        setProjects(projectsResponse.data.projects);
        const active = activeResponse?.data?.term || activeResponse?.data;
        const preferred = available.find((term) => String(term._id) === String(active?._id)) || available[0];
        setTermId(preferred ? String(preferred._id) : "");
        if (!preferred) setState({ loading: false, offerings: [], message: "" });
      })
      .catch((error) => {
        if (!cancelled) setState({ loading: false, offerings: [], message: getApiErrorMessage(error, "Unable to load terms and projects.") });
      });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!termId) return undefined;
    let cancelled = false;
    listBachelorOfferings(termId)
      .then((response) => { if (!cancelled) setState({ loading: false, offerings: response.data.offerings, message: "" }); })
      .catch((error) => {
        if (!cancelled) setState({ loading: false, offerings: [], message: getApiErrorMessage(error, "Unable to load bachelor offerings.") });
      });
    return () => { cancelled = true; };
  }, [termId, reload]);

  const term = terms.find((item) => String(item._id) === termId);
  const offeredProjectIds = new Set(state.offerings.map((offering) => offering.project?.id));

  const setMeetingCount = (count) => setForm((current) => {
    const meetings = current.meetings.slice(0, count);
    while (meetings.length < count) meetings.push(newMeeting());
    return { ...current, meetings };
  });
  const updateMeeting = (index, changes) => setForm((current) => ({
    ...current,
    meetings: current.meetings.map((meeting, position) => (position === index ? { ...meeting, ...changes } : meeting)),
  }));

  const openCreate = () => {
    setForm({ id: null, projectId: "", meetings: [newMeeting()] });
    setFormError("");
    setFeedback("");
  };
  const openEdit = (offering) => {
    setForm({ id: offering.id, projectId: offering.project?.id, projectLabel: `${offering.project?.code} · ${offering.project?.title}`, meetings: offering.meetings });
    setFormError("");
    setFeedback("");
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (saving) return;
    if (!form.id && !form.projectId) {
      setFormError("Choose a bachelor project for this offering.");
      event.currentTarget.querySelector("select")?.focus();
      return;
    }
    setSaving(true);
    setFormError("");
    const meetings = form.meetings.map(({ day, startTime, endTime, location }) => ({ day, startTime, endTime, location: location.trim() }));
    try {
      const response = form.id
        ? await updateBachelorOffering(form.id, meetings)
        : await createBachelorOffering({ bachelorProject: form.projectId, academicTerm: termId, meetings });
      setFeedback(response.data.message);
      setForm(null);
      setReload((value) => value + 1);
    } catch (error) {
      const details = error.response?.data?.errors?.map((item) => item.message).join(" ");
      setFormError(details || getApiErrorMessage(error, "Unable to save the bachelor offering."));
    } finally {
      setSaving(false);
    }
  };

  const runAction = async (offering, action, fallback) => {
    setBusyId(offering.id);
    setFeedback("");
    try {
      const response = await action();
      setFeedback(response.data.message);
      setReload((value) => value + 1);
    } catch (error) {
      setFeedback(getApiErrorMessage(error, fallback));
    } finally {
      setBusyId("");
    }
  };

  return (
    <AdminPageShell
      eyebrow="ADMIN WORKSPACE"
      title="Bachelor offerings."
      description="Offer catalogue projects in a Winter or Spring term. Each offering has weekly meetings with its supervising doctor instead of lectures, tutorials and labs, and is taken by one student."
      actions={(
        <>
          <Link className="ghost-button" to="/admin/bachelor-projects">Bachelor catalogue</Link>
          <button className="primary-button" type="button" onClick={openCreate} disabled={!termId}>New offering</button>
        </>
      )}
    >
      {form ? (
        <section className="admin-panel bachelor-form-panel" aria-labelledby="offering-form-heading">
          <h2 className="panel-title" id="offering-form-heading">
            {form.id ? `Edit meetings · ${form.projectLabel}` : `New offering · ${termLabel(term)}`}
          </h2>
          <form className="bachelor-form" onSubmit={handleSubmit}>
            {form.id ? null : (
              <label className="bachelor-form-wide">
                Bachelor project <span className="required-marker">*</span>
                <select value={form.projectId} onChange={(event) => setForm((current) => ({ ...current, projectId: event.target.value }))} required>
                  <option value="">Choose a project</option>
                  {projects.filter((project) => !offeredProjectIds.has(project.id)).map((project) => (
                    <option key={project.id} value={project.id}>
                      {project.code} · {project.title} · {project.supervisor.fullName} ({project.majors.map((m) => MAJOR_LABELS[m]).join(", ")})
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label>
              Meetings per week <span className="required-marker">*</span>
              <input type="number" min={1} max={MAX_MEETINGS} value={form.meetings.length}
                onChange={(event) => setMeetingCount(Math.min(MAX_MEETINGS, Math.max(1, Number(event.target.value) || 1)))} />
            </label>
            <div className="bachelor-form-full bachelor-meetings">
              {form.meetings.map((meeting, index) => (
                <fieldset key={index} className="bachelor-meeting">
                  <legend>Meeting {index + 1}</legend>
                  <label>
                    Day
                    <select value={meeting.day} onChange={(event) => updateMeeting(index, { day: event.target.value })}>
                      {DAYS.map((day) => <option key={day} value={day}>{seasonLabel(day)}</option>)}
                    </select>
                  </label>
                  <label>
                    Slot
                    <select value={slotKey(meeting)} onChange={(event) => {
                      const pair = SLOT_TIME_PAIRS.find((item) => `${item.start}-${item.end}` === event.target.value);
                      updateMeeting(index, { startTime: pair.start, endTime: pair.end });
                    }}>
                      {SLOT_TIME_PAIRS.map((pair) => (
                        <option key={pair.start} value={`${pair.start}-${pair.end}`}>{pair.start}–{pair.end}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Location
                    <input value={meeting.location} onChange={(event) => updateMeeting(index, { location: event.target.value })}
                      placeholder="Office, room or online" maxLength={100} />
                  </label>
                </fieldset>
              ))}
            </div>
            {formError ? <p className="eligible-courses-error bachelor-form-full" role="alert">{formError}</p> : null}
            <div className="bachelor-form-actions bachelor-form-full">
              <button className="ghost-button" type="button" onClick={() => setForm(null)} disabled={saving}>Cancel</button>
              <button className="primary-button" type="submit" disabled={saving}>
                {saving ? "Saving..." : form.id ? "Save meetings" : "Create offering"}
              </button>
            </div>
          </form>
        </section>
      ) : null}

      <section className="admin-panel bachelor-offerings-results" aria-busy={state.loading}>
        <div className="panel-header bachelor-offerings-heading">
          <h2 className="panel-title">{term ? termLabel(term) : "Offerings"}</h2>
          <div className="bachelor-offerings-controls">
            <span className="section-meta" aria-live="polite">{state.loading ? "Loading…" : `${state.offerings.length} offering${state.offerings.length === 1 ? "" : "s"}`}</span>
            <FilterPanel activeCount={termId ? 1 : 0} narrow>
              <div className="filter-row">
                <label>
                  Academic term
                  <select value={termId} onChange={(event) => { setTermId(event.target.value); setForm(null); setState((s) => ({ ...s, loading: true })); }}>
                    {terms.map((item) => <option key={item._id} value={item._id}>{termLabel(item)}</option>)}
                  </select>
                </label>
              </div>
            </FilterPanel>
          </div>
        </div>
        {feedback ? <p className="admin-hint" role="status">{feedback}</p> : null}
        {state.loading ? <p className="admin-hint loading-indicator">Loading bachelor offerings...</p> : null}
        {state.message ? <p className="eligible-courses-error" role="alert">{state.message}</p> : null}
        {!terms.length && !state.loading && !state.message ? <p className="admin-hint">No Winter or Spring academic terms exist yet.</p> : null}
        {!state.loading && !state.message && termId && state.offerings.length === 0 ? (
          <p className="admin-hint">No bachelor projects are offered in this term yet.</p>
        ) : null}
        {state.offerings.length > 0 ? (
          <div className="bachelor-table-scroll">
            <table className="group-table bachelor-table">
              <caption className="visually-hidden">Bachelor offerings for {termLabel(term)}</caption>
              <thead>
                <tr><th scope="col">Project</th><th scope="col">Supervisor</th><th scope="col">Weekly meetings</th><th scope="col">Status</th><th scope="col">Student</th><th scope="col">Actions</th></tr>
              </thead>
              <tbody>
                {state.offerings.map((offering) => (
                  <tr key={offering.id}>
                    <td>
                      <span className="mono">{offering.project?.code}</span>
                      <span className="cell-secondary">{offering.project?.title}</span>
                      <span className="cell-secondary">{offering.project?.majors.map((m) => MAJOR_LABELS[m]).join(", ")}</span>
                    </td>
                    <td>{offering.project?.supervisor.fullName}</td>
                    <td>
                      <details className="request-row-details"><summary>{offering.meetings.length} meeting{offering.meetings.length === 1 ? "" : "s"} per week</summary><ul className="bachelor-meeting-list">
                        {offering.meetings.map((meeting) => <li key={`${meeting.day}-${meeting.startTime}`}>{formatMeeting(meeting)}</li>)}
                      </ul></details>
                    </td>
                    <td>
                      <span className={`status-badge bachelor-status-${offering.publicationStatus.toLowerCase()}`}>{statusLabel(offering.publicationStatus)}</span>
                    </td>
                    <td>{offering.assignedStudent ? <span className="mono">{offering.assignedStudent.studentId}</span> : <span className="cell-muted">Available</span>}</td>
                    <td className="bachelor-actions">
                      <button className="text-link" type="button" disabled={busyId === offering.id} onClick={() => openEdit(offering)}>Edit meetings</button>
                      <button className="text-link" type="button" disabled={busyId === offering.id || Boolean(offering.assignedStudent)}
                        onClick={() => runAction(offering, () => setBachelorOfferingPublication(offering.id,
                          offering.publicationStatus === "PUBLISHED" ? "DRAFT" : "PUBLISHED"), "Unable to change publication.")}>
                        {offering.publicationStatus === "PUBLISHED" ? "Unpublish" : "Publish"}
                      </button>
                      <button className="text-link danger-link" type="button" disabled={busyId === offering.id || Boolean(offering.assignedStudent)}
                        onClick={() => setPendingDelete(offering)}>Delete</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </section>

      <ConfirmDialog
        isOpen={Boolean(pendingDelete)}
        title={`Delete the ${pendingDelete?.project?.code} offering?`}
        description="The project stays in the catalogue; only this term's offering and its meetings are removed."
        busy={Boolean(busyId)}
        onConfirm={async () => {
          const offering = pendingDelete;
          setPendingDelete(null);
          await runAction(offering, () => deleteBachelorOffering(offering.id), "Unable to delete the offering.");
        }}
        onCancel={() => setPendingDelete(null)}
      />
    </AdminPageShell>
  );
}
