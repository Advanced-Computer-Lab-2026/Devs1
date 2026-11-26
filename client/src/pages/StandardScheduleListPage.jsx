import ContentSkeleton from "../components/ContentSkeleton";
import { useCallback, useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { getApiErrorMessage } from "../api/authApi";
import { operationToast } from "../utils/operationToast";
import { getAcademicTerms, getActiveAcademicTerm } from "../api/academicTermApi";
import {
  deleteStandardScheduleTemplate,
  listStandardSchedules,
} from "../api/standardScheduleApi";
import AdvisingDirectoryLayout from "./AdvisingDirectoryLayout";
import "./courseOffering.css";
import "./advising.css";
import { MAJORS, statusLabel } from "./courseOfferingConstants";
import "./coordinator.css";

const termLabel = (term) => `${term.academicYear} ${statusLabel(term.season)}`;

export default function StandardScheduleListPage() {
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
  const fetchTemplates = useCallback(async () => {
    setLoading(true);
    try {
      const activeFilters = Object.fromEntries(
        Object.entries(filters).filter(([, v]) => v !== "")
      );
      const res = await listStandardSchedules(activeFilters);
      setTemplates(res.data.templates || []);
      setMessage("");
    } catch (err) {
      setMessage(getApiErrorMessage(err, "Unable to load standard schedule templates."));
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    // This effect intentionally drives the async list's loading/result state.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void fetchTemplates();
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
      operationToast.success({
        key: `template-delete:${template._id}`,
        title: "Standard schedule deleted",
        description: `Template deleted. ${deletedSchedules} linked NORMAL-student schedule${deletedSchedules === 1 ? " was" : "s were"} also deleted.`,
      });
    } catch (err) {
      setMessage(getApiErrorMessage(err, "Unable to delete standard schedule template."));
    } finally {
      setDeletingTemplateId("");
    }
  };

  const templateFilters = (
    <>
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
    </>
  );

  return (
    <AdvisingDirectoryLayout
      title="Standard Schedule Templates"
      filters={templateFilters}
      onResetFilters={() => setFilters({ academicTerm: "", major: "", semester: "", publicationStatus: "" })}
      busy={loading}
      headerStudentCount={loading ? "Loading…" : `${templates.length} ${templates.length === 1 ? "template" : "templates"}`}
      filterAdjacentAction={(
        <Link to="/coordinator/standard-schedules/new" className="page-back-button standard-template-create" aria-label="Create Template" title="Create Template">
          <span className="standard-template-create-label">Create Template</span><span aria-hidden="true">+</span>
        </Link>
      )}
    >
      {/* <p className="standard-template-description">Create and manage published standard schedule templates for normal students by major, semester, and study group.</p> */}
      {message && <p className="feedback feedback-error" role="alert">{message}</p>}
      {loading && templates.length > 0 && <ContentSkeleton refreshing label="Refreshing standard templates..." />}
        {loading && !templates.length ? (
          <ContentSkeleton variant="table" tableClassName="advisor-plans-table advisor-directory-table advising-table" tableWrapClassName="advisor-plans-table-wrap" columns={["Study Group", "Major & Semester", "Academic Term", "Courses", "Credit Hours", "Status", "Assigned Students", "Actions"]} label="Loading standard templates…" />
      ) : templates.length === 0 ? (
        <div style={{ padding: "24px 0", textAlign: "center" }}>
          <p className="admin-hint">
            No standard schedule templates found matching the current filters.
          </p>
          <Link
            to="/coordinator/standard-schedules/new"
            className="secondary-button"
            style={{ marginTop: 12, display: "inline-block" }}
          >
            Create your first template
          </Link>
        </div>
      ) : (
        <div className="advisor-plans-table-wrap" role="group" aria-label="Standard schedule templates table" tabIndex={0}>
          <table className="advisor-plans-table advisor-directory-table advising-table" aria-labelledby="advisor-directory-heading">
            <thead>
              <tr>
                <th scope="col">Study Group</th>
                <th scope="col">Major & Semester</th>
                <th scope="col">Academic Term</th>
                <th scope="col">Courses</th>
                <th scope="col">Credit Hours</th>
                <th scope="col">Status</th>
                <th scope="col">Assigned Students</th>
                <th scope="col">Actions</th>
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
                      style={{
                        padding: "3px 8px",
                        borderRadius: "4px",
                        fontSize: "0.78rem",
                        fontWeight: 700,
                        background:
                          tmpl.publicationStatus === "PUBLISHED"
                            ? "rgba(86, 199, 160, 0.16)"
                            : "rgba(255, 193, 7, 0.16)",
                        color:
                          tmpl.publicationStatus === "PUBLISHED" ? "#56c7a0" : "#ffc107",
                      }}
                    >
                      {tmpl.publicationStatus}
                    </span>
                  </td>
                  <td>
                    {tmpl.assignedStudentsCount || 0} student
                    {(tmpl.assignedStudentsCount || 0) === 1 ? "" : "s"}
                  </td>
                  <td>
                    <div className="standard-template-row-actions">
                      <Link
                        to={`/coordinator/standard-schedules/${tmpl._id}/edit`}
                        className="advisor-plan-action"
                      >
                        Edit / View
                      </Link>
                      <button
                        type="button"
                        className="advisor-plan-action is-delete action-text-button"
                        onClick={() => handleDelete(tmpl)}
                        disabled={deletingTemplateId === tmpl._id}
                        aria-label={`Delete standard schedule template for ${tmpl.major} Semester ${tmpl.semester} Group ${tmpl.groupNumber || tmpl.studyGroup}`}
                      >
                        {deletingTemplateId === tmpl._id ? "Deleting..." : "Delete"}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              <tr className="advisor-plans-grid-fill" aria-hidden="true">
                <td /><td /><td /><td /><td /><td /><td /><td />
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </AdvisingDirectoryLayout>
  );
}
