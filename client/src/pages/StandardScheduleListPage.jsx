import { useCallback, useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { getApiErrorMessage } from "../api/authApi";
import { getAcademicTerms, getActiveAcademicTerm } from "../api/academicTermApi";
import {
  deleteStandardScheduleTemplate,
  listStandardSchedules,
} from "../api/standardScheduleApi";
import AppPageShell from "./AppPageShell";
import FilterPanel from "../components/FilterPanel";
import { useAuth } from "../context/useAuth";
import { MAJORS, statusLabel } from "./courseOfferingConstants";
import "./coordinator.css";

const termLabel = (term) => `${term.academicYear} ${statusLabel(term.season)}`;

export default function StandardScheduleListPage() {
  const { user } = useAuth();
  const canManage = user?.role === "COORDINATOR";
  const location = useLocation();
  const [terms, setTerms] = useState([]);
  const [templates, setTemplates] = useState([]);
  const [filters, setFilters] = useState({
    academicTerm: "",
    major: "",
    semester: "",
    publicationStatus: "",
  });
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState(location.state?.message || "");
  const [deletingTemplateId, setDeletingTemplateId] = useState("");

  // Load available academic terms on mount
  useEffect(() => {
    let cancelled = false;

    const loadTerms = async () => {
      try {
        const termsRes = await getAcademicTerms();
        const availableTerms = termsRes.data.terms || [];
        if (cancelled) return;
        setTerms(availableTerms);

        let defaultTermId = "";
        try {
          const activeRes = await getActiveAcademicTerm();
          defaultTermId = activeRes.data.term?._id || "";
        } catch {
          if (availableTerms.length > 0) {
            defaultTermId = availableTerms[0]._id;
          }
        }

        if (defaultTermId) {
          setFilters((cur) => ({ ...cur, academicTerm: defaultTermId }));
        }
      } catch (err) {
        if (!cancelled) {
          setMessage(getApiErrorMessage(err, "Unable to load academic terms."));
        }
      }
    };

    void loadTerms();

    return () => {
      cancelled = true;
    };
  }, []);

  // Fetch templates whenever filters change
  const fetchTemplates = useCallback(async (signal) => {
    setLoading(true);
    try {
      const activeFilters = Object.fromEntries(
        Object.entries(filters).filter(([, v]) => v !== "")
      );
      const res = await listStandardSchedules(activeFilters, { signal });
      if (signal.aborted) return;
      setTemplates(res.data.templates || []);
      setMessage("");
    } catch (err) {
      if (signal.aborted) return;
      setMessage(getApiErrorMessage(err, "Unable to load standard schedule templates."));
    } finally {
      if (!signal.aborted) setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    const controller = new AbortController();
    // This effect intentionally drives the async list's loading/result state.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void fetchTemplates(controller.signal);
    return () => controller.abort();
  }, [fetchTemplates]);

  const handleFilterChange = (e) => {
    const { name, value } = e.target;
    setFilters((cur) => ({ ...cur, [name]: value }));
  };

  const handleDelete = async (template) => {
    const assignedCount = template.assignedStudentsCount || 0;
    const assignmentMessage = assignedCount
      ? ` This will also delete ${assignedCount} linked NORMAL-student schedule${assignedCount === 1 ? "" : "s"}.`
      : "";
    const confirmed = window.confirm(
      `Delete the standard schedule template for ${template.major} Semester ${template.semester} Group ${template.groupNumber || template.studyGroup}?${assignmentMessage}`
    );
    if (!confirmed) return;

    setDeletingTemplateId(template._id);
    setMessage("");
    try {
      const response = await deleteStandardScheduleTemplate(template._id);
      const deletedSchedules = response.data?.deletedSchedules || 0;
      setTemplates((current) => current.filter((item) => item._id !== template._id));
      setMessage(
        `Template deleted. ${deletedSchedules} linked NORMAL-student schedule${deletedSchedules === 1 ? " was" : "s were"} also deleted.`
      );
    } catch (err) {
      setMessage(getApiErrorMessage(err, "Unable to delete standard schedule template."));
    } finally {
      setDeletingTemplateId("");
    }
  };

  return (
    <AppPageShell
      eyebrow="SCHEDULE TEMPLATES"
      title="Standard schedule templates"
      description={canManage ? "Manage standard schedules for normal students by major, semester, and study group." : "Review standard schedules for normal students by major, semester, and study group."}
      backTo="/home"
      backLabel="Home"
      actions={
        canManage ? <Link to="/coordinator/standard-schedules/new" className="primary-button">
          Create Template <span aria-hidden="true">+</span>
        </Link> : null
      }
      wide
    >
      {message ? (
        <div className="feedback feedback-error" role="alert" style={{ marginBottom: 16 }}>
          {message}
        </div>
      ) : null}

      <section className="admin-panel coordinator-table-panel standard-template-list" aria-labelledby="template-list-heading" aria-busy={loading}>
      <div className="directory-summary standard-template-toolbar">
      <h2 id="template-list-heading">Templates <span aria-live="polite">({templates.length})</span>{loading && templates.length > 0 && <span className="template-updating" role="status">Updating…</span>}</h2>
      <FilterPanel activeCount={Object.values(filters).filter(Boolean).length}
        onReset={() => setFilters({ academicTerm: "", major: "", semester: "", publicationStatus: "" })}>
      <div className="coordinator-filters">
        <label>
          Academic term
          <select
            name="academicTerm"
            value={filters.academicTerm}
            onChange={handleFilterChange}
          >
            <option value="">All terms</option>
            {terms.map((t) => (
              <option key={t._id} value={t._id}>
                {termLabel(t)} {t.status === "ACTIVE" ? "(Active)" : ""}
              </option>
            ))}
          </select>
        </label>

        <label>
          Major
          <select name="major" value={filters.major} onChange={handleFilterChange}>
            <option value="">All majors</option>
            {MAJORS.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </label>

        <label>
          Semester
          <select name="semester" value={filters.semester} onChange={handleFilterChange}>
            <option value="">All semesters</option>
            {[...Array(10)].map((_, i) => (
              <option key={i + 1} value={i + 1}>
                Semester {i + 1}
              </option>
            ))}
          </select>
        </label>

        <label>
          Status
          <select
            name="publicationStatus"
            value={filters.publicationStatus}
            onChange={handleFilterChange}
          >
            <option value="">All statuses</option>
            <option value="DRAFT">Draft</option>
            <option value="PUBLISHED">Published</option>
          </select>
        </label>
      </div>
      </FilterPanel>
      </div>

        {loading && templates.length === 0 ? (
          <p className="admin-hint loading-indicator">Loading standard templates…</p>
        ) : templates.length === 0 ? (
          <div className="standard-template-empty">
            <p className="admin-hint">
              No standard schedule templates found matching the current filters.
            </p>
            {canManage ? <Link
              to="/coordinator/standard-schedules/new"
              className="secondary-button"
              style={{ marginTop: 12, display: "inline-block" }}
            >
              Create your first template
            </Link> : null}
          </div>
        ) : (
          <div className="coordinator-table-scroll">
            <table className="group-table advising-table coordinator-table">
              <thead>
                <tr>
                  <th>Study Group</th>
                  <th>Major & Semester</th>
                  <th>Academic Term</th>
                  <th>Courses</th>
                  <th>Credit Hours</th>
                  <th>Status</th>
                  <th>Assigned Students</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {templates.map((tmpl) => (
                  <tr key={tmpl._id}>
                    <td>
                      <strong>Group {tmpl.groupNumber || tmpl.studyGroup}</strong>
                      {tmpl.name ? (
                        <div style={{ fontSize: "0.82rem", color: "var(--ui-muted)" }}>
                          {tmpl.name}
                        </div>
                      ) : null}
                    </td>
                    <td>
                      {tmpl.major} · Semester {tmpl.semester}
                    </td>
                    <td>
                      {tmpl.academicTerm
                        ? `${tmpl.academicTerm.academicYear} ${statusLabel(
                            tmpl.academicTerm.season || ""
                          )}`
                        : "—"}
                    </td>
                    <td>
                      {tmpl.courses?.length || 0} course
                      {(tmpl.courses?.length || 0) === 1 ? "" : "s"}
                    </td>
                    <td>
                      <strong>{tmpl.registeredCreditHours || 0}</strong> hrs
                    </td>
                    <td>
                      <span
                        className={`status-badge ${
                          tmpl.publicationStatus === "PUBLISHED" ? "is-published" : "is-draft"
                        }`}
                      >
                        {tmpl.publicationStatus}
                      </span>
                    </td>
                    <td>
                      {tmpl.assignedStudentsCount || 0} student
                      {(tmpl.assignedStudentsCount || 0) === 1 ? "" : "s"}
                    </td>
                    <td>
                      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                        <details className="request-row-details">
                          <summary>Details</summary>
                          {tmpl.courses?.length ? <ul>{tmpl.courses.map((entry, index) => <li key={entry.course?._id || index}>
                            <strong>{entry.course?.code || "Course unavailable"}</strong> {entry.course?.name}
                            <span className="cell-secondary">{entry.creditHours} hours · Lecture {entry.lectureGroupNumber || "—"} · Tutorial {entry.tutorialGroupNumber || "—"} · Lab {entry.labGroupNumber || "—"}</span>
                          </li>)}</ul> : <p>No courses have been added.</p>}
                        </details>
                        {canManage ? <><Link
                          to={`/coordinator/standard-schedules/${tmpl._id}/edit`}
                          className="secondary-button directory-detail-button"
                          style={{ padding: "5px 12px", fontSize: "0.85rem" }}
                        >
                          Edit
                        </Link>
                        <button
                          type="button"
                          className="ghost-button danger-button"
                          style={{ padding: "5px 12px", fontSize: "0.85rem" }}
                          onClick={() => handleDelete(tmpl)}
                          disabled={deletingTemplateId === tmpl._id}
                          aria-label={`Delete standard schedule template for ${tmpl.major} Semester ${tmpl.semester} Group ${tmpl.groupNumber || tmpl.studyGroup}`}
                        >
                          {deletingTemplateId === tmpl._id ? "Deleting..." : "Delete"}
                        </button>
                        </> : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </AppPageShell>
  );
}

