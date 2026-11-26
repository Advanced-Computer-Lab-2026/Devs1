import TableSearch from "../components/TableSearch";
import ContentSkeleton from "../components/ContentSkeleton";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { getApiErrorMessage } from "../api/authApi";
import { operationToast } from "../utils/operationToast";
import {
  createBachelorProject,
  deleteBachelorProject,
  listBachelorProjects,
  updateBachelorProject,
} from "../api/bachelorApi";
import AdvisingDirectoryLayout from "./AdvisingDirectoryLayout";
import DirectoryPagination from "../components/DirectoryPagination";
import useDirectoryPagination from "../components/useDirectoryPagination";
import "./directoryScrollbar.css";
import { BachelorMajorFilter, ProjectMajorTags } from "./BachelorMajors";
import ConfirmDialog from "./ConfirmDialog";
import { MAJOR_LABELS } from "./advisingFormat";
import "./bachelorAdmin.css";

const EMPTY_FORM = { code: "", title: "", description: "", supervisorName: "", supervisorEmail: "", majors: [] };

const toForm = (project) => ({
  code: project.code,
  title: project.title,
  description: project.description,
  supervisorName: project.supervisor.fullName,
  supervisorEmail: project.supervisor.email,
  majors: project.majors,
});

// Requirement 60: the bachelor catalogue, managed by Administrators like the
// course catalogue. Each project is offered per term on the Bachelor offerings page.
export default function BachelorCataloguePage() {
  const [search, setSearch] = useState("");
  const [selectedMajors, setSelectedMajors] = useState([]);
  const major = selectedMajors.length === 1 ? selectedMajors[0] : "";
  const [state, setState] = useState({ loading: true, projects: [], message: "" });
  const tableScrollRef = useRef(null);
  const paging = useDirectoryPagination(state.projects, JSON.stringify([search, selectedMajors]), () => tableScrollRef.current?.scrollTo({ top: 0 }));
  const [reload, setReload] = useState(0);
  const [form, setForm] = useState(null);
  const [editingId, setEditingId] = useState(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [showRequiredErrors, setShowRequiredErrors] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [pendingDelete, setPendingDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [projectDetails, setProjectDetails] = useState(null);
  const projectDialogRef = useRef(null);
  const dialogOpen = form !== null || projectDetails !== null;

  useLayoutEffect(() => {
    if (!dialogOpen) return undefined;
    const dialog = projectDialogRef.current;
    dialog.showModal();
    return () => dialog.close();
  }, [dialogOpen]);

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      listBachelorProjects({ ...(search.trim() ? { search: search.trim() } : {}), ...(major ? { major } : {}) })
        .then((response) => { if (!cancelled) setState({ loading: false, projects: response.data.projects, message: "" }); })
        .catch((error) => {
          if (!cancelled) setState({ loading: false, projects: [], message: getApiErrorMessage(error, "Unable to load the bachelor catalogue.") });
        });
    }, 250);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [search, major, reload]);

  const openForm = useCallback((project) => {
    setShowRequiredErrors(false);
    setEditingId(project ? project.id : null);
    setForm(project ? toForm(project) : EMPTY_FORM);
    setFormError("");
    setFeedback("");
  }, []);

  const closeProjectDialog = () => {
    if (saving) return;
    setForm(null);
    setProjectDetails(null);
  };

  const update = (field) => (event) => setForm((current) => ({ ...current, [field]: event.target.value }));
  const toggleMajor = (value) => setForm((current) => ({
    ...current,
    majors: current.majors.includes(value) ? current.majors.filter((item) => item !== value) : [...current.majors, value],
  }));

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (saving) return;
    const invalidFields = [...event.currentTarget.querySelectorAll("input:invalid, textarea:invalid")];
    event.currentTarget.querySelectorAll("input[required], textarea[required]").forEach((field) => {
      if (!field.value.trim() && !invalidFields.includes(field)) invalidFields.push(field);
    });
    if (!form.majors.length) invalidFields.push(event.currentTarget.querySelector(".bachelor-majors"));
    if (invalidFields.length) {
      setShowRequiredErrors(true);
      const first = invalidFields[0];
      (first.matches("fieldset") ? first.querySelector("input") : first)?.focus();
      if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        invalidFields.forEach((field) => {
          field.getAnimations().forEach((animation) => animation.cancel());
          field.animate([0, -5, 5, -4, 4, 0].map((x) => ({ transform: `translateX(${x}px)` })),
            { duration: 360, easing: "ease-in-out" });
        });
      }
      return;
    }
    setSaving(true);
    setFormError("");
    const body = {
      code: form.code.trim(),
      title: form.title.trim(),
      description: form.description.trim(),
      supervisor: { fullName: form.supervisorName.trim(), email: form.supervisorEmail.trim() },
      majors: form.majors,
    };
    try {
      const response = editingId ? await updateBachelorProject(editingId, body) : await createBachelorProject(body);
      operationToast.success({ title: editingId ? "Bachelor project updated" : "Bachelor project created", description: response.data.message });
      setForm(null);
      setReload((value) => value + 1);
    } catch (error) {
      const details = error.response?.data?.errors?.map((item) => item.message).join(" ");
      setFormError(details || getApiErrorMessage(error, "Unable to save the bachelor project."));
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = async () => {
    if (!pendingDelete) return;
    setDeleting(true);
    try {
      const response = await deleteBachelorProject(pendingDelete.id);
      operationToast.success({ title: "Bachelor project deleted", description: response.data.message });
      setReload((value) => value + 1);
    } catch (error) {
      setFeedback(getApiErrorMessage(error, "Unable to delete the bachelor project."));
    } finally {
      setDeleting(false);
      setPendingDelete(null);
    }
  };

  const filters = (
    <>

      <BachelorMajorFilter selectedMajors={selectedMajors} setSelectedMajors={setSelectedMajors} />
    </>
  );

  return (
    <div className="bachelor-catalogue-page">
      <AdvisingDirectoryLayout
        title="Bachelor Projects"
        headerSearch={<TableSearch label="Search bachelor projects"><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Code, title or supervisor" maxLength={100} /></TableSearch>}
        busy={state.loading}
        filters={filters}
        onResetFilters={() => { setSearch(""); setSelectedMajors([]); }}
        headerStudentCount={state.loading ? "Loading…" : `${state.projects.length} ${state.projects.length === 1 ? "project" : "projects"}`}
        filterAdjacentAction={
          <>
            <Link className="page-back-button standard-template-create" to="/admin/bachelor-offerings"
              aria-label="Bachelor offerings" title="Bachelor offerings">
              <span className="standard-template-create-label">Bachelor offerings</span>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M5 12h14m-6-6 6 6-6 6" />
              </svg>
            </Link>
            <button className="page-back-button standard-template-create" type="button" aria-label="New project"
              title="New project" onClick={() => openForm(null)} disabled={saving}>
              <span className="standard-template-create-label">New project</span><span aria-hidden="true">+</span>
            </button>
          </>
        }
      >
        {feedback && <p className="admin-hint" role="status">{feedback}</p>}
        {state.loading && <ContentSkeleton refreshing={state.projects.length > 0} variant="table" columns={["Code", "Project", "Supervisor", "Major", "Actions"]} label="Loading bachelor projects…" />}
        {state.message && <p className="eligible-courses-error" role="alert">{state.message}</p>}
        {!state.loading && !state.message && state.projects.length === 0 && (
          <p className="admin-hint">No bachelor projects match.</p>
        )}
        {state.projects.length > 0 && (
          <div ref={tableScrollRef} className="advisor-plans-table-wrap directory-scrollbar" role="group" aria-label="Bachelor projects table" tabIndex={0}>
            <table className="advisor-plans-table advisor-directory-table advising-table bachelor-projects-table"
              aria-labelledby="advisor-directory-heading">
              <thead>
                <tr>
                  <th scope="col">Code</th>
                  <th scope="col">Project</th>
                  <th scope="col">Supervisor</th>
                  <th scope="col">Major</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {paging.visibleRows.map((project) => (
                  <tr key={project.id} className="bachelor-project-row" title="View details" onClick={(event) => {
                    if (!event.target.closest("button")) setProjectDetails(project);
                  }}>
                    <td className="mono">{project.code}</td>
                    <td>
                      <button className="bachelor-project-title" type="button" aria-haspopup="dialog"
                        onClick={() => setProjectDetails(project)}>
                        {project.title}
                      </button>
                    </td>
                    <td>
                      {project.supervisor.fullName}
                      {project.supervisor.email && <small>{project.supervisor.email}</small>}
                    </td>
                    <td><ProjectMajorTags majors={project.majors} /></td>
                    <td>
                      <div className="bachelor-project-actions">
                        <button className="advisor-plan-action" type="button" title="Edit project" onClick={() => openForm(project)} disabled={saving}>Edit</button>
                        <button className="advisor-plan-action is-delete" type="button" title="Delete project" aria-label={`Delete ${project.code}`}
                          onClick={() => setPendingDelete(project)}>
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                            strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <path d="M4 7h16m-14 0 1 13h10l1-13M9 7V4h6v3m-5 4v5m4-5v5" />
                          </svg>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                <tr className="advisor-plans-grid-fill" aria-hidden="true"><td /><td /><td /><td /><td /></tr>
              </tbody>
            </table>
          </div>
        )}
        <DirectoryPagination arrows label="Bachelor project pages" noun="projects" pagination={paging} />
      </AdvisingDirectoryLayout>
      <dialog
        ref={projectDialogRef}
        className={`bachelor-project-dialog bachelor-catalogue-dialog${projectDetails ? " bachelor-project-details-dialog" : ""}`}
        aria-labelledby="bachelor-project-dialog-heading"
        onCancel={(event) => {
          event.preventDefault();
          closeProjectDialog();
        }}
      >
        {dialogOpen && (
          <header className="bachelor-project-dialog-header">
            <h2 className="panel-title" id="bachelor-project-dialog-heading">
              {projectDetails?.title ?? (editingId ? `Edit ${form?.code}` : "New bachelor project")}
            </h2>
            <button className="advisor-plan-action" type="button" aria-label="Close" onClick={closeProjectDialog} disabled={saving}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
                <path d="m6 6 12 12M18 6 6 18" />
              </svg>
            </button>
          </header>
        )}
        {projectDetails && (
          <dl className="bachelor-project-details bachelor-catalogue-details">
            <div><dt>Project code</dt><dd className="mono">{projectDetails.code}</dd></div>
            <div><dt>Supervisor</dt><dd>{projectDetails.supervisor.fullName}</dd></div>
            <div>
              <dt>Supervisor email</dt>
              <dd>
                {projectDetails.supervisor.email
                  ? <a href={`mailto:${projectDetails.supervisor.email}`}>{projectDetails.supervisor.email}</a>
                  : "Not provided"}
              </dd>
            </div>
            <div>
              <dt>Required majors</dt>
              <dd><ProjectMajorTags majors={projectDetails.majors} /></dd>
            </div>
            <div className="bachelor-project-description">
              <dt>Project description</dt>
              <dd>{projectDetails.description}</dd>
            </div>
          </dl>
        )}
        {form && (
          <form className={`bachelor-form${showRequiredErrors ? " show-required-errors" : ""}`} onSubmit={handleSubmit} noValidate>
            <label>
              Code <span className="required-marker">*</span>
              <input value={form.code} aria-invalid={showRequiredErrors && !form.code.trim() || undefined} onChange={update("code")} placeholder="BP-001" required maxLength={6} />
            </label>
            <label className="bachelor-form-wide">
              Title <span className="required-marker">*</span>
              <input value={form.title} aria-invalid={showRequiredErrors && !form.title.trim() || undefined} onChange={update("title")} required maxLength={200} />
            </label>
            <label>
              Supervising doctor <span className="required-marker">*</span>
              <input value={form.supervisorName} aria-invalid={showRequiredErrors && !form.supervisorName.trim() || undefined} onChange={update("supervisorName")} placeholder="Dr. Name Surname" required maxLength={120} />
            </label>
            <label>
              Supervisor email
              <input type="email" value={form.supervisorEmail} onChange={update("supervisorEmail")} placeholder="name@guc.edu.eg" maxLength={120} />
            </label>
            <fieldset className="bachelor-majors" aria-invalid={showRequiredErrors && !form.majors.length || undefined}>
              <legend>Required major <span className="required-marker">*</span></legend>
              {Object.entries(MAJOR_LABELS).map(([value, label]) => (
                <label key={value}>
                  <input type="checkbox" checked={form.majors.includes(value)} onChange={() => toggleMajor(value)} />
                  {label}
                </label>
              ))}
            </fieldset>
            <label className="bachelor-form-full">
              Project description <span className="required-marker">*</span>
              <textarea value={form.description} aria-invalid={showRequiredErrors && !form.description.trim() || undefined} onChange={update("description")}
                onPointerDown={(event) => {
                  const field = event.currentTarget;
                  const dialog = projectDialogRef.current;
                  const fixedHeight = dialog.scrollHeight - field.getBoundingClientRect().height;
                  field.style.maxHeight = `${Math.max(110, Math.min(180, window.innerHeight * .9 - fixedHeight - 4))}px`;
                }} rows={5} required maxLength={5000} />
            </label>
            {formError ? <p className="eligible-courses-error bachelor-form-full" role="alert">{formError}</p> : null}
            <div className="bachelor-form-actions bachelor-form-full">
              <button className="primary-button bachelor-form-submit action-text-button" type="submit" disabled={saving}
                aria-disabled={saving || !form.majors.length || !form.code.trim() || !form.title.trim() || !form.supervisorName.trim() || !form.description.trim()}>
                {saving ? "Saving..." : editingId ? "Save changes" : "Create project"}
              </button>
            </div>
          </form>
        )}
      </dialog>
      <ConfirmDialog
        isOpen={Boolean(pendingDelete)}
        title={`Delete ${pendingDelete?.code}?`}
        description="The project is removed from the bachelor catalogue. A project with term offerings cannot be deleted until its offerings are deleted."
        busy={deleting}
        onConfirm={confirmDelete}
        onCancel={() => setPendingDelete(null)}
      />
    </div>
  );
}
