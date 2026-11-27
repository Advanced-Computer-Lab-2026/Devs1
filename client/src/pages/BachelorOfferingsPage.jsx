import ContentSkeleton from "../components/ContentSkeleton";
import { formatTime } from "../utils/timeFormat";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { getAcademicTerms, getActiveAcademicTerm } from "../api/academicTermApi";
import { getApiErrorMessage } from "../api/authApi";
import { operationToast } from "../utils/operationToast";
import {
  createBachelorOffering,
  deleteBachelorOffering,
  listBachelorOfferings,
  listBachelorProjects,
  setBachelorOfferingPublication,
  updateBachelorOffering,
} from "../api/bachelorApi";
import AdvisingDirectoryLayout from "./AdvisingDirectoryLayout";
import DirectoryPagination from "../components/DirectoryPagination";
import useDirectoryPagination from "../components/useDirectoryPagination";
import "./directoryScrollbar.css";
import { ProjectMajorTags } from "./BachelorMajors";
import ConfirmDialog from "./ConfirmDialog";
import { DAYS, SLOT_TIME_PAIRS, statusLabel } from "./courseOfferingConstants";
import { MAJOR_LABELS, seasonLabel, termLabel } from "./advisingFormat";
import "./bachelorAdmin.css";

const MAX_MEETINGS = 5;
const sizeProjectPicker = (event) => {
  const field = event.target;
  if (!(field instanceof HTMLSelectElement)) return;
  const dialog = field.closest("dialog");
  if (!dialog) return;
  const availableHeight = dialog.getBoundingClientRect().bottom - field.getBoundingClientRect().bottom - 18;
  field.style.setProperty("--project-picker-height", `${Math.max(40, availableHeight)}px`);
};
const slotKey = (meeting) => `${meeting.startTime}-${meeting.endTime}`;
const newMeeting = () => ({ day: "SUNDAY", startTime: SLOT_TIME_PAIRS[0].start, endTime: SLOT_TIME_PAIRS[0].end, location: "" });

// Requirement 60: bachelor offerings, like course offerings: a catalogue
// project offered in a Winter or Spring term with weekly meetings with its
// supervisor (instead of lectures, tutorials and labs), for one student.
export default function BachelorOfferingsPage() {
  const [terms, setTerms] = useState([]);
  const [termId, setTermId] = useState("");
  const [projects, setProjects] = useState([]);
  const [state, setState] = useState({ loading: true, offerings: [], message: "" });
  const tableScrollRef = useRef(null);
  const paging = useDirectoryPagination(state.offerings, termId, () => tableScrollRef.current?.scrollTo({ top: 0 }));
  const [reload, setReload] = useState(0);
  const [form, setForm] = useState(null);
  const [formOfferings, setFormOfferings] = useState(null);
  const [saving, setSaving] = useState(false);
  const [removingMeetings, setRemovingMeetings] = useState(false);
  const [formError, setFormError] = useState("");
  const [showRequiredErrors, setShowRequiredErrors] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [busyId, setBusyId] = useState("");
  const [pendingDelete, setPendingDelete] = useState(null);
  const [offeringDetails, setOfferingDetails] = useState(null);
  const dialogRef = useRef(null);
  const meetingsRef = useRef(null);
  const meetingPositionsRef = useRef(null);
  const dialogOpen = form !== null || offeringDetails !== null;

  useLayoutEffect(() => {
    const previous = meetingPositionsRef.current;
    meetingPositionsRef.current = null;
    if (!previous || !meetingsRef.current) return;
    [...meetingsRef.current.children].filter((card) => !card.hasAttribute("data-exiting")).forEach((card, index) => {
      const old = previous[index];
      card.getAnimations().forEach((animation) => animation.cancel());
      const next = card.getBoundingClientRect();
      card.animate([
        old
          ? { transform: `translate(${old.left - next.left}px, ${old.top - next.top}px)`, width: `${old.width}px`, opacity: 1 }
          : { transform: "translateX(70px)", width: `${next.width}px`, opacity: 0 },
        { transform: "translate(0, 0)", width: `${next.width}px`, opacity: 1 },
      ], {
        duration: 480,
        delay: old ? 0 : 480,
        fill: "backwards",
        easing: "cubic-bezier(.34, 1.35, .64, 1)",
      });
    });
  }, [form?.meetings.length]);

  useLayoutEffect(() => {
    if (!dialogOpen) return undefined;
    const dialog = dialogRef.current;
    dialog.showModal();
    return () => dialog.close();
  }, [dialogOpen]);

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

  const createTermId = form && !form.id ? form.academicTerm : "";
  useEffect(() => {
    if (!createTermId) return undefined;
    let cancelled = false;
    listBachelorOfferings(createTermId)
      .then((response) => {
        if (!cancelled) setFormOfferings({ termId: createTermId, offerings: response.data.offerings, message: "" });
      })
      .catch((error) => {
        if (!cancelled) setFormOfferings({ termId: createTermId, offerings: [],
          message: getApiErrorMessage(error, "Unable to load projects for this academic term.") });
      });
    return () => { cancelled = true; };
  }, [createTermId, reload]);

  const term = terms.find((item) => String(item._id) === termId);
  const formTerm = terms.find((item) => String(item._id) === createTermId);
  const formOfferingsLoaded = formOfferings?.termId === createTermId;
  const formProjectsReady = formOfferingsLoaded && !formOfferings.message;
  const offeredProjectIds = new Set((formOfferingsLoaded ? formOfferings.offerings : []).map((offering) => offering.project?.id));
  const availableProjects = projects.filter((project) => !offeredProjectIds.has(project.id));

  const setMeetingCount = async (count) => {
    if (removingMeetings) return;
    const container = meetingsRef.current;
    if (container && count !== form.meetings.length && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const cards = [...container.children];
      if (count < cards.length) {
        setRemovingMeetings(true);
        const exits = cards.slice(count).map((card) => card.animate([
          { transform: "translateX(0)", opacity: 1 },
          { transform: "translateX(-6px)", opacity: 1, offset: .2 },
          { transform: "translateX(90px)", opacity: 0 },
        ], { duration: 300, easing: "ease-in", fill: "forwards" }));
        await Promise.allSettled(exits.map((animation) => animation.finished));
        setRemovingMeetings(false);
        if (meetingsRef.current !== container) return;
      }
      meetingPositionsRef.current = cards.map((card) => card.getBoundingClientRect());
    }
    setForm((current) => {
      if (!current) return current;
      const meetings = current.meetings.slice(0, count);
      while (meetings.length < count) meetings.push(newMeeting());
      return { ...current, meetings };
    });
  };
  const updateMeeting = (index, changes) => setForm((current) => ({
    ...current,
    meetings: current.meetings.map((meeting, position) => (position === index ? { ...meeting, ...changes } : meeting)),
  }));

  const openCreate = () => {
    setShowRequiredErrors(false);
    setFormOfferings(null);
    setForm({ id: null, academicTerm: termId, projectId: "", meetings: [newMeeting()] });
    setFormError("");
    setFeedback("");
  };
  const openEdit = (offering) => {
    setForm({ id: offering.id, projectId: offering.project?.id, projectCode: offering.project?.code, projectTitle: offering.project?.title, meetings: offering.meetings });
    setFormError("");
    setFeedback("");
  };

  const closeDialog = () => {
    if (saving) return;
    setForm(null);
    setOfferingDetails(null);
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (saving || removingMeetings) return;
    if (!form.id && (!formProjectsReady || !formTerm || !availableProjects.some((project) => project.id === form.projectId))) return;
    setSaving(true);
    setFormError("");
    const meetings = form.meetings.map(({ day, startTime, endTime, location }) => ({ day, startTime, endTime, location: location.trim() }));
    try {
      const response = form.id
        ? await updateBachelorOffering(form.id, meetings)
        : await createBachelorOffering({ bachelorProject: form.projectId, academicTerm: form.academicTerm, meetings });
      operationToast.success({ title: form.id ? "Project offering updated" : "Project offering created", description: response.data.message });
      if (!form.id && form.academicTerm !== termId) {
        setState({ loading: true, offerings: [], message: "" });
        setTermId(form.academicTerm);
      }
      setForm(null);
      setReload((value) => value + 1);
    } catch (error) {
      const details = error.response?.data?.errors?.map((item) => item.message).join(" ");
      setFormError(details || getApiErrorMessage(error, "Unable to save the bachelor offering."));
    } finally {
      setSaving(false);
    }
  };

  const runAction = async (offering, action, fallback, successTitle) => {
    setBusyId(offering.id);
    setFeedback("");
    try {
      const response = await action();
      operationToast.success({ title: successTitle, description: response.data.message });
      setReload((value) => value + 1);
    } catch (error) {
      setFeedback(getApiErrorMessage(error, fallback));
    } finally {
      setBusyId("");
    }
  };

  const termSelector = (
        <label className="bachelor-offering-term">
          <span className="bachelor-offering-term-label">Academic term</span>
          <span className="bachelor-offering-term-control">
            <select value={termId} onChange={(event) => {
              setTermId(event.target.value);
              setForm(null);
              setState((current) => ({ ...current, loading: true }));
            }} disabled={terms.length === 0}>
              {terms.length === 0 && <option value="">{state.loading ? "Loading terms…" : "No terms available"}</option>}
              {terms.map((item) => <option key={item._id} value={item._id}>{termLabel(item)}</option>)}
            </select>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"
              strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="m6 9 6 6 6-6" />
            </svg>
          </span>
        </label>
  );

  return (
    <div className="bachelor-catalogue-page bachelor-offerings-page">
      <AdvisingDirectoryLayout
        title="Bachelor Offerings"
        busy={state.loading}
        headerLeading={<span className="bachelor-offering-count">{state.loading ? "Loading…" : `${state.offerings.length} ${state.offerings.length === 1 ? "offering" : "offerings"}`}</span>}
        filters={termSelector}
        filterAdjacentAction={
          <>
            <Link className="page-back-button standard-template-create" to="/admin/bachelor-projects"
              aria-label="Bachelor Projects" title="Bachelor Projects">
              <span className="standard-template-create-label">Bachelor Projects</span>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M5 12h14m-6-6 6 6-6 6" />
              </svg>
            </Link>
            <button className="page-back-button standard-template-create" type="button" aria-label="New offering"
              title="New offering" onClick={openCreate} disabled={!termId}>
              <span className="standard-template-create-label">New offering</span><span aria-hidden="true">+</span>
            </button>
          </>
        }
      >

        {feedback && <p className="admin-hint" role="status">{feedback}</p>}
        {state.message && <p className="eligible-courses-error" role="alert">{state.message}</p>}
        {state.loading && <ContentSkeleton refreshing={state.offerings.length > 0} variant="table" tableClassName="advisor-plans-table advisor-directory-table advising-table bachelor-offerings-table" tableWrapClassName="advisor-plans-table-wrap" columns={["Project", "Supervisor", "Major", "Status", "Student", "Actions"]} label="Loading bachelor offerings…" />}
        {!state.loading && !state.message && state.offerings.length === 0 && (
          <p className="admin-hint">
            {!termId ? "No Winter or Spring academic terms exist yet."
              : "No bachelor projects are offered in this term yet."}
          </p>
        )}
        {state.offerings.length > 0 && (
          <div ref={tableScrollRef} className="advisor-plans-table-wrap directory-scrollbar" role="group" aria-label="Bachelor offerings table" tabIndex={0}>
            <table className="advisor-plans-table advisor-directory-table advising-table bachelor-offerings-table"
              aria-labelledby="advisor-directory-heading">
              <thead>
                <tr>
                  <th scope="col">Project</th>
                  <th scope="col">Supervisor</th>
                  <th scope="col">Major</th>
                  <th scope="col">Status</th>
                  <th scope="col">Student</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {paging.visibleRows.map((offering) => (
                  <tr key={offering.id} className="bachelor-project-row" title="View details" onClick={(event) => {
                    if (!event.target.closest("button")) setOfferingDetails(offering);
                  }}>
                    <td>
                      <small className="mono">{offering.project?.code}</small>
                      <button className="bachelor-project-title" type="button" aria-haspopup="dialog"
                        onClick={() => setOfferingDetails(offering)}>
                        {offering.project?.title || "Bachelor offering"}
                      </button>
                    </td>
                    <td>{offering.project?.supervisor.fullName || "—"}</td>
                    <td><ProjectMajorTags majors={offering.project?.majors ?? []} /></td>
                    <td>
                      <span className={`status-badge bachelor-status-${offering.publicationStatus.toLowerCase()}`}>
                        {statusLabel(offering.publicationStatus)}
                      </span>
                    </td>
                    <td>{offering.assignedStudent ? <span className="mono">{offering.assignedStudent.studentId}</span> : "Available"}</td>
                    <td>
                      <div className="bachelor-project-actions">
                        <button className="advisor-plan-action" type="button" title="Edit meetings"
                          disabled={busyId === offering.id} onClick={() => openEdit(offering)}>Edit meetings</button>
                        <button className="advisor-plan-action action-text-button" type="button"
                          title={offering.publicationStatus === "PUBLISHED" ? "Unpublish offering" : "Publish offering"}
                          disabled={busyId === offering.id || Boolean(offering.assignedStudent)}
                          onClick={() => runAction(offering, () => setBachelorOfferingPublication(offering.id,
                            offering.publicationStatus === "PUBLISHED" ? "DRAFT" : "PUBLISHED"), "Unable to change publication.")}>
                          {busyId === offering.id ? (offering.publicationStatus === "PUBLISHED" ? "Unpublishing..." : "Publishing...") : offering.publicationStatus === "PUBLISHED" ? "Unpublish" : "Publish"}
                        </button>
                        <button className="advisor-plan-action is-delete" type="button" title="Delete offering"
                          aria-label={`Delete offering ${offering.project?.code ?? ""}`}
                          disabled={busyId === offering.id || Boolean(offering.assignedStudent)}
                          onClick={() => setPendingDelete(offering)}>
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                            strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <path d="M4 7h16m-14 0 1 13h10l1-13M9 7V4h6v3m-5 4v5m4-5v5" />
                          </svg>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                <tr className="advisor-plans-grid-fill" aria-hidden="true"><td /><td /><td /><td /><td /><td /></tr>
              </tbody>
            </table>
          </div>
        )}
        <DirectoryPagination arrows label="Bachelor offering pages" noun="offerings" pagination={paging} />
      </AdvisingDirectoryLayout>

      <dialog ref={dialogRef}
        className={`bachelor-project-dialog bachelor-offering-dialog${offeringDetails ? " bachelor-project-details-dialog" : ""}`}
        aria-labelledby="bachelor-offering-dialog-heading"
        onCancel={(event) => { event.preventDefault(); closeDialog(); }}
      >
        {dialogOpen && (
          <header className="bachelor-project-dialog-header">
            {!offeringDetails && form?.id ? (
              <div className="bachelor-edit-meetings-heading">
                <p className="bachelor-edit-meetings-eyebrow">Edit meetings</p>
                <h2 className="panel-title" id="bachelor-offering-dialog-heading">{form.projectCode}</h2>
                <p className="bachelor-edit-meetings-subtitle">{form.projectTitle}</p>
              </div>
            ) : offeringDetails ? (
              <div className="bachelor-edit-meetings-heading">
                <h2 className="panel-title" id="bachelor-offering-dialog-heading">{offeringDetails.project?.code || "Bachelor offering"}</h2>
                <p className="bachelor-edit-meetings-subtitle">{offeringDetails.project?.title}</p>
              </div>
            ) : <h2 className="panel-title" id="bachelor-offering-dialog-heading">
              {`New offering · ${termLabel(formTerm)}`}
            </h2>}
            <button className="advisor-plan-action" type="button" aria-label="Close" onClick={closeDialog} disabled={saving}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
                <path d="m6 6 12 12M18 6 6 18" />
              </svg>
            </button>
          </header>
        )}
        {offeringDetails && (
          <dl className="bachelor-project-details">
            <div><dt>Academic term</dt><dd>{termLabel(offeringDetails.academicTerm || term)}</dd></div>
            <div><dt>Supervisor</dt><dd>{offeringDetails.project?.supervisor.fullName || "—"}</dd></div>
            <div>
              <dt>Supervisor email</dt>
              <dd>{offeringDetails.project?.supervisor.email
                ? <a href={`mailto:${offeringDetails.project.supervisor.email}`}>{offeringDetails.project.supervisor.email}</a>
                : "Not provided"}</dd>
            </div>
            <div className="bachelor-offering-majors"><dt>Required majors</dt><dd><ProjectMajorTags majors={offeringDetails.project?.majors ?? []} /></dd></div>
            <div><dt>Status</dt><dd>{statusLabel(offeringDetails.publicationStatus)}</dd></div>
            <div><dt>Student</dt><dd>{offeringDetails.assignedStudent?.studentId || "Available"}</dd></div>
            <div className="bachelor-project-description bachelor-offering-description">
              <dt>Project description</dt>
              <dd>{offeringDetails.project?.description || "Not provided"}</dd>
            </div>
            <div className="bachelor-project-description bachelor-offering-weekly-meetings">
              <dt>Weekly meetings</dt>
              <dd>
                <ul className="bachelor-meeting-list" style={{ "--meeting-count": offeringDetails.meetings.length || 1 }}>
                  {offeringDetails.meetings.map((meeting) => <li key={`${meeting.day}-${meeting.startTime}`}>
                    <span className="bachelor-meeting-card-day">{seasonLabel(meeting.day)}</span>
                    <span className="bachelor-meeting-card-detail">
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" />
                      </svg>
                      <span>{formatTime(meeting.startTime)}–{formatTime(meeting.endTime)}</span>
                    </span>
                    {meeting.location && <span className="bachelor-meeting-card-detail">
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M20 10c0 6-8 11-8 11S4 16 4 10a8 8 0 1 1 16 0Z" /><circle cx="12" cy="10" r="2.5" />
                      </svg>
                      <span>{meeting.location}</span>
                    </span>}
                  </li>)}
                </ul>
              </dd>
            </div>

          </dl>
        )}
        {form && (
          <form className={`bachelor-form${showRequiredErrors ? " show-required-errors" : ""}`} onSubmit={handleSubmit}
            onPointerDownCapture={sizeProjectPicker} onKeyDownCapture={sizeProjectPicker}>
            {form.id ? null : (
              <>
                <label className="bachelor-form-full">
                  Academic term <span className="required-marker">*</span>
                  <select value={form.academicTerm} disabled={saving} required onChange={(event) => {
                    setFormOfferings(null);
                    setForm((current) => ({ ...current, academicTerm: event.target.value, projectId: "" }));
                    setFormError("");
                    setShowRequiredErrors(false);
                  }}>
                    {terms.map((item) => <option key={item._id} value={item._id}>{termLabel(item)}</option>)}
                  </select>
                </label>
                <label className="bachelor-form-full">
                  Bachelor project <span className="required-marker">*</span>
                  <select value={form.projectId} disabled={saving || !formProjectsReady}
                    aria-invalid={showRequiredErrors && !form.projectId ? true : undefined}
                    onChange={(event) => setForm((current) => ({ ...current, projectId: event.target.value }))} required>
                    <option value="">Choose a project</option>
                    {availableProjects.map((project) => (
                      <option key={project.id} value={project.id}>
                        {project.code} · {project.title} · {project.supervisor.fullName} ({project.majors.map((m) => MAJOR_LABELS[m]).join(", ")})
                      </option>
                    ))}
                  </select>
                </label>
                {!formOfferingsLoaded && <p className="admin-hint bachelor-form-full" role="status">Loading projects for this academic term…</p>}
                {formOfferingsLoaded && formOfferings.message && (
                  <div className="bachelor-form-full">
                    <p className="eligible-courses-error" role="alert">{formOfferings.message}</p>
                    <button type="button" className="advisor-plan-action" onClick={() => {
                      setFormOfferings(null);
                      setReload((value) => value + 1);
                    }}>Retry loading projects</button>
                  </div>
                )}
                {formProjectsReady && availableProjects.length === 0 && (
                  <p className="admin-hint bachelor-form-full" role="status">No projects are available for this academic term. Choose another term or add a project to the catalogue.</p>
                )}
              </>
            )}
            <label className="bachelor-form-full">
              Meetings per week <span className="required-marker">*</span>
              <input type="number" min={1} max={MAX_MEETINGS} value={form.meetings.length} disabled={removingMeetings}
                onChange={(event) => setMeetingCount(Math.min(MAX_MEETINGS, Math.max(1, Number(event.target.value) || 1)))} />
            </label>
            <div ref={meetingsRef} className="bachelor-form-full bachelor-meetings">
              {form.meetings.map((meeting, index) => (
                <div key={index} className="bachelor-meeting" role="group" aria-label={`Meeting ${index + 1}`}>
                  <span className="bachelor-meeting-number">{index + 1}</span>
                  <label>
                    <span className="bachelor-meeting-field-label">Day</span>
                    <select value={meeting.day} onChange={(event) => updateMeeting(index, { day: event.target.value })}>
                      {DAYS.map((day) => <option key={day} value={day}>{seasonLabel(day)}</option>)}
                    </select>
                  </label>
                  <label>
                    <span className="bachelor-meeting-field-label">Slot</span>
                    <select value={slotKey(meeting)} onChange={(event) => {
                      const pair = SLOT_TIME_PAIRS.find((item) => `${item.start}-${item.end}` === event.target.value);
                      updateMeeting(index, { startTime: pair.start, endTime: pair.end });
                    }}>
                      {SLOT_TIME_PAIRS.map((pair) => (
                        <option key={pair.start} value={`${pair.start}-${pair.end}`}>{formatTime(pair.start)}–{formatTime(pair.end)}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    <span className="bachelor-meeting-field-label">Location</span>
                    <input value={meeting.location} onChange={(event) => updateMeeting(index, { location: event.target.value })}
                      placeholder="Office, room or online" maxLength={100} />
                  </label>
                </div>
              ))}
            </div>
            {formError ? <p className="eligible-courses-error bachelor-form-full" role="alert">{formError}</p> : null}
            <div className="bachelor-form-actions bachelor-form-full">
              <button className="primary-button bachelor-form-submit action-text-button" type="submit" disabled={saving || removingMeetings || (!form.id && !formProjectsReady)}
                aria-disabled={saving || removingMeetings || (!form.id && !form.projectId)}
                onClick={(event) => {
                  if (form.id || form.projectId) return;
                  event.preventDefault();
                  setShowRequiredErrors(true);
                  const fields = [...event.currentTarget.form.querySelectorAll("input:invalid, select:invalid, textarea:invalid")];
                  fields[0]?.focus();
                  if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
                    fields.forEach((field) => {
                      field.getAnimations().forEach((animation) => animation.cancel());
                      field.animate([
                        { transform: "translateX(0)" },
                        { transform: "translateX(-5px)" },
                        { transform: "translateX(5px)" },
                        { transform: "translateX(-4px)" },
                        { transform: "translateX(4px)" },
                        { transform: "translateX(0)" },
                      ], { duration: 360, easing: "ease-in-out" });
                    });
                  }
                }}>
                {saving ? "Saving..." : form.id ? "Save meetings" : "Create offering"}
              </button>
            </div>
          </form>
        )}
      </dialog>
      <ConfirmDialog
        isOpen={Boolean(pendingDelete)}
        title={`Delete the ${pendingDelete?.project?.code} offering?`}
        description="The project stays in the catalogue; only this term's offering and its meetings are removed."
        busy={Boolean(busyId)}
        onConfirm={async () => {
          const offering = pendingDelete;
          setPendingDelete(null);
          await runAction(offering, () => deleteBachelorOffering(offering.id), "Unable to delete the offering.", "Project offering deleted");
        }}
        onCancel={() => setPendingDelete(null)}
      />
    </div>
  );
}
