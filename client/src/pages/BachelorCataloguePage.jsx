import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { getApiErrorMessage } from "../api/authApi";
import {
  createBachelorProject,
  deleteBachelorProject,
  listBachelorProjects,
  updateBachelorProject,
} from "../api/bachelorApi";
import AdminPageShell from "./AdminPageShell";
import ConfirmDialog from "./ConfirmDialog";
import FilterPanel from "../components/FilterPanel";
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
  const [major, setMajor] = useState("");
  const [state, setState] = useState({ loading: true, projects: [], message: "" });
  const [reload, setReload] = useState(0);
  const [form, setForm] = useState(null);
  const [editingId, setEditingId] = useState(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [feedback, setFeedback] = useState("");
  const [pendingDelete, setPendingDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const majorsField = useRef(null);
  const debounceNextSearch = useRef(false);

  useEffect(() => {
    let cancelled = false;
    const delay = debounceNextSearch.current ? 250 : 0;
    debounceNextSearch.current = false;
    const timer = setTimeout(() => {
      listBachelorProjects({ ...(search.trim() ? { search: search.trim() } : {}), ...(major ? { major } : {}) })
        .then((response) => { if (!cancelled) setState({ loading: false, projects: response.data.projects, message: "" }); })
        .catch((error) => {
          if (!cancelled) setState({ loading: false, projects: [], message: getApiErrorMessage(error, "Unable to load the bachelor catalogue.") });
        });
    }, delay);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [search, major, reload]);

  const openForm = useCallback((project) => {
    setEditingId(project ? project.id : null);
    setForm(project ? toForm(project) : EMPTY_FORM);
    setFormError("");
    setFeedback("");
  }, []);

  const update = (field) => (event) => setForm((current) => ({ ...current, [field]: event.target.value }));
  const toggleMajor = (value) => setForm((current) => ({
    ...current,
    majors: current.majors.includes(value) ? current.majors.filter((item) => item !== value) : [...current.majors, value],
  }));

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (saving) return;
    if (!form.majors.length) {
      setFormError("Choose at least one required major.");
      majorsField.current?.querySelector("input")?.focus();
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
      setFeedback(response.data.message);
      setForm(null);
      debounceNextSearch.current = false;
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
      setFeedback(response.data.message);
      debounceNextSearch.current = false;
      setReload((value) => value + 1);
    } catch (error) {
      setFeedback(getApiErrorMessage(error, "Unable to delete the bachelor project."));
    } finally {
      setDeleting(false);
      setPendingDelete(null);
    }
  };

  return (
    <AdminPageShell
      eyebrow="ADMIN WORKSPACE"
      title="Bachelor catalogue."
      description="Bachelor projects with their supervising doctor and required major. Offer a project in a term, with its weekly meetings, on the Bachelor offerings page."
      actions={(
        <>
          <Link className="ghost-button" to="/admin/bachelor-offerings">Bachelor offerings</Link>
          <button className="primary-button" type="button" onClick={() => openForm(null)}>New project</button>
        </>
      )}
    >
      {form ? (
        <section className="admin-panel bachelor-form-panel" aria-labelledby="bachelor-form-heading">
          <h2 className="panel-title" id="bachelor-form-heading">{editingId ? `Edit ${form.code}` : "New bachelor project"}</h2>
          <form className="bachelor-form" onSubmit={handleSubmit}>
            <label>
              Code <span className="required-marker">*</span>
              <input value={form.code} onChange={update("code")} placeholder="BP-001" required maxLength={6} />
            </label>
            <label className="bachelor-form-wide">
              Title <span className="required-marker">*</span>
              <input value={form.title} onChange={update("title")} required maxLength={200} />
            </label>
            <label>
              Supervising doctor <span className="required-marker">*</span>
              <input value={form.supervisorName} onChange={update("supervisorName")} placeholder="Dr. Name Surname" required maxLength={120} />
            </label>
            <label>
              Supervisor email
              <input type="email" value={form.supervisorEmail} onChange={update("supervisorEmail")} placeholder="name@guc.edu.eg" maxLength={120} />
            </label>
            <fieldset className="bachelor-majors" ref={majorsField}>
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
              <textarea value={form.description} onChange={update("description")} rows={5} required maxLength={5000} />
            </label>
            {formError ? <p className="eligible-courses-error bachelor-form-full" role="alert">{formError}</p> : null}
            <div className="bachelor-form-actions bachelor-form-full">
              <button className="ghost-button" type="button" onClick={() => setForm(null)} disabled={saving}>Cancel</button>
              <button className="primary-button" type="submit" disabled={saving}>
                {saving ? "Saving..." : editingId ? "Save changes" : "Create project"}
              </button>
            </div>
          </form>
        </section>
      ) : null}

      <section className="admin-panel">
        <div className="directory-toolbar">
          <label className="directory-search">
            Search
            <input value={search} onChange={(event) => { debounceNextSearch.current = Boolean(event.target.value.trim()); setSearch(event.target.value); }} placeholder="Code, title or supervisor" maxLength={100} />
          </label>
          <FilterPanel activeCount={major ? 1 : 0} onReset={() => { debounceNextSearch.current = false; setMajor(""); }} narrow><label>
            Major
            <select value={major} onChange={(event) => { debounceNextSearch.current = false; setMajor(event.target.value); }}>
              <option value="">All majors</option>
              {Object.entries(MAJOR_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label></FilterPanel>
        </div>
        {feedback ? <p className="admin-hint" role="status">{feedback}</p> : null}
        {state.loading ? <p className="admin-hint loading-indicator">Loading bachelor catalogue...</p> : null}
        {state.message ? <p className="eligible-courses-error" role="alert">{state.message}</p> : null}
        {!state.loading && !state.message && state.projects.length === 0 ? (
          <p className="admin-hint">No bachelor projects match. Try another search, reset the filters or create a project.</p>
        ) : null}
        {state.projects.length > 0 ? (
          <div className="bachelor-table-scroll">
            <table className="group-table bachelor-table">
              <caption className="visually-hidden">Bachelor projects</caption>
              <thead>
                <tr><th scope="col">Code</th><th scope="col">Project</th><th scope="col">Supervisor</th><th scope="col">Major</th><th scope="col">Actions</th></tr>
              </thead>
              <tbody>
                {state.projects.map((project) => (
                  <tr key={project.id}>
                    <td className="mono">{project.code}</td>
                    <td>
                      <strong>{project.title}</strong>
                      <details className="request-row-details"><summary>Details</summary><p className="bachelor-description">{project.description}</p></details>
                    </td>
                    <td>
                      {project.supervisor.fullName}
                      {project.supervisor.email ? <span className="cell-secondary">{project.supervisor.email}</span> : null}
                    </td>
                    <td>{project.majors.map((value) => MAJOR_LABELS[value] || value).join(", ")}</td>
                    <td className="bachelor-actions">
                      <button className="text-link" type="button" onClick={() => openForm(project)}>Edit</button>
                      <button className="text-link danger-link" type="button" onClick={() => setPendingDelete(project)}>Delete</button>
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
        title={`Delete ${pendingDelete?.code}?`}
        description="The project is removed from the bachelor catalogue. A project with term offerings cannot be deleted until its offerings are deleted."
        busy={deleting}
        onConfirm={confirmDelete}
        onCancel={() => setPendingDelete(null)}
      />
    </AdminPageShell>
  );
}
