import { formatDate } from "../utils/dateFormat";
import ContentSkeleton from "../components/ContentSkeleton";
import AcademicTermForm from "./AcademicTermForm";
import { useState, useEffect, useRef, useCallback } from "react";
import { useLocation } from "react-router-dom";
import DirectoryPagination from "../components/DirectoryPagination";
import useDirectoryPagination from "../components/useDirectoryPagination";
import AdvisingDirectoryLayout from "./AdvisingDirectoryLayout";
import { operationToast } from "../utils/operationToast";
import {
  getAcademicTerms,
  createAcademicTerm,
  updateAcademicTerm,
  deleteAcademicTerm,
} from "../api/academicTermApi";
import "./academicTerms.css";
import "./courseOfferingDirectory.css";
import "./directoryScrollbar.css";


// Formatter for Date-Only values (term start/end, teaching start/end)
const formatDateOnly = (value) => formatDate(value, { timeZone: "UTC", fallback: "N/A" });

// Provide the date picker with an ISO calendar date (YYYY-MM-DD)
function formatDateOnlyForInput(dateString) {
  if (!dateString) return "";
  const d = new Date(dateString);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

// Local value for the date and AM/PM controls (YYYY-MM-DDTHH:mm).
function formatDateTimeForInput(dateString) {
  if (!dateString) return "";
  const d = new Date(dateString);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// Client-side date chronological validation
function validateAcademicTermDates(data) {
  const errors = [];

  const termStart = data.termStartDate ? new Date(data.termStartDate) : null;
  const termEnd = data.termEndDate ? new Date(data.termEndDate) : null;
  const teachStart = data.teachingStartDate ? new Date(data.teachingStartDate) : null;
  const teachEnd = data.teachingEndDate ? new Date(data.teachingEndDate) : null;
  const regStart = data.registrationStartDate ? new Date(data.registrationStartDate) : null;
  const regEnd = data.registrationEndDate ? new Date(data.registrationEndDate) : null;
  const advStart = data.advisingStartDate ? new Date(data.advisingStartDate) : null;
  const advDeadline = data.advisingDeadline ? new Date(data.advisingDeadline) : null;

  if (termStart && termEnd && termStart >= termEnd) {
    errors.push("Term End Date must be after Term Start Date.");
  }

  if (teachStart && teachEnd && teachStart >= teachEnd) {
    errors.push("Teaching End Date must be after Teaching Start Date.");
  }

  if (termStart && teachStart && teachStart < termStart) {
    errors.push("Teaching Start Date cannot be before the Term Start Date.");
  }

  if (termEnd && teachEnd && teachEnd > termEnd) {
    errors.push("Teaching End Date cannot be after the Term End Date.");
  }

  if (regStart && regEnd && regStart >= regEnd) {
    errors.push("Registration Deadline must be after Registration Start Date.");
  }

  if (advStart && advDeadline && advStart >= advDeadline) {
    errors.push("Advising Deadline must be after Advising Start Date.");
  }

  return errors;
}

// Reusable Error Modal Component
function ErrorModal({ isOpen, title, errors, onClose }) {
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === "Escape" && isOpen) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div className="modal-overlay" onClick={onClose} role="alertdialog" aria-modal="true">
      <div className="modal-content" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header-row">
          <div>
            <h3 className="modal-title">{title || "Invalid Date Configuration"}</h3>
          </div>
        </div>
        <p className="modal-description">
          The dates you entered could not be saved. Please review and correct the following errors:
        </p>
        <ul className="modal-error-list">
          {errors.map((errorText, idx) => (
            <li key={idx}>{errorText}</li>
          ))}
        </ul>
        <div className="modal-footer">
          <button
            type="button"
            className="primary-button modal-close-btn"
            onClick={onClose}
            autoFocus
          >
            Understood
          </button>
        </div>
      </div>
    </div>
  );
}

function ConfirmModal({ isOpen, title, description, onConfirm, onCancel, busy = false }) {
  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === "Escape" && isOpen && !busy) onCancel();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onCancel, busy]);

  if (!isOpen) return null;

  return (
    <div className="modal-overlay" onClick={busy ? undefined : onCancel} role="alertdialog" aria-modal="true">
      <div className="modal-content" onClick={(event) => event.stopPropagation()}>
        <div className="modal-header-row">
          <div className="modal-icon-badge" aria-hidden="true">!</div>
          <div><h3 className="modal-title">{title}</h3></div>
        </div>
        <p className="modal-description">{description}</p>
        <div className="modal-footer">
          <button type="button" className="secondary-button" onClick={onCancel} disabled={busy} autoFocus>Cancel</button>
          <button type="button" className="primary-button modal-close-btn action-text-button" onClick={onConfirm} disabled={busy}>{busy ? "Deleting..." : "Delete"}</button>
        </div>
      </div>
    </div>
  );
}

function DeadlineStatus({ isOpen, upcoming = false, children }) {
  return <span className={`status-pill ${isOpen ? "pill-open" : upcoming ? "pill-upcoming" : "pill-closed"}`}>{children}</span>;
}

const initialFormState = {
  academicYear: "2026/2027",
  season: "WINTER",
  termStartDate: "",
  termEndDate: "",
  teachingStartDate: "",
  teachingEndDate: "",
  registrationStartDate: "",
  registrationEndDate: "",
  advisingStartDate: "",
  advisingDeadline: "",
  wholeScheduleSwapDeadline: "",
};

const termFormValues = (term) => ({
  academicYear: term.academicYear,
  season: term.season,
  termStartDate: formatDateOnlyForInput(term.termStartDate),
  termEndDate: formatDateOnlyForInput(term.termEndDate),
  teachingStartDate: formatDateOnlyForInput(term.teachingStartDate),
  teachingEndDate: formatDateOnlyForInput(term.teachingEndDate),
  registrationStartDate: formatDateTimeForInput(term.registrationStartDate),
  registrationEndDate: formatDateTimeForInput(term.registrationEndDate),
  advisingStartDate: formatDateTimeForInput(term.advisingStartDate),
  advisingDeadline: formatDateTimeForInput(term.advisingDeadline),
  wholeScheduleSwapDeadline: formatDateTimeForInput(term.wholeScheduleSwapDeadline),
});

export default function AcademicTermsPage() {
  const { state } = useLocation();
  const termAction = state?.termAction;
  const [terms, setTerms] = useState([]);
  const tableScrollRef = useRef(null);
  const paging = useDirectoryPagination(terms, "academic-terms", () => tableScrollRef.current?.scrollTo({ top: 0 }));
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [form, setForm] = useState(initialFormState);
  const [editingId, setEditingId] = useState(null);
  const [editForm, setEditForm] = useState({});
  const [message, setMessage] = useState({ text: "", type: "" });
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [isCreateFormClosing, setIsCreateFormClosing] = useState(false);
  const [errorModal, setErrorModal] = useState({
    isOpen: false,
    title: "",
    errors: [],
  });
  const [deleteConfirmation, setDeleteConfirmation] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const fetchTerms = useCallback(async (action) => {
    setLoading(true);
    try {
      const response = await getAcademicTerms();
      const list = response.data.terms || [];
      setTerms(list);
      if (action?.type === "create") setShowCreateForm(true);
      if (action?.type === "edit") {
        const selected = list.find((term) => term._id === action.termId);
        if (selected) {
          setEditingId(selected._id);
          setEditForm(termFormValues(selected));
        } else {
          setMessage({ text: "That academic term is no longer available.", type: "error" });
        }
      }
    } catch (err) {
      setMessage({
        text: err.response?.data?.message || "Failed to load academic terms.",
        type: "error",
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // fetchTerms sets loading itself; calling it synchronously from the effect
    // body is what React flags, so the call is wrapped in a microtask.
    Promise.resolve().then(() => fetchTerms(termAction));
  }, [fetchTerms, termAction]);

  const handleChange = (e) => {
    setForm({ ...form, [e.target.name]: e.target.value });
  };

  const handleEditChange = (e) => {
    setEditForm({ ...editForm, [e.target.name]: e.target.value });
  };

  const startEdit = (term) => {
    setEditingId(term._id);
    setEditForm(termFormValues(term));
  };

  const cancelEdit = () => {
    if (submitting) return;
    setEditingId(null);
    setEditForm({});
    setMessage({ text: "", type: "" });
  };

  const closeErrorModal = () => {
    setErrorModal({ isOpen: false, title: "", errors: [] });
  };

  const openCreateForm = () => {
    setIsCreateFormClosing(false);
    setShowCreateForm(true);
  };

  const closeCreateForm = (announce = true) => {
    if (announce) setMessage({ text: "", type: "" });
    setIsCreateFormClosing(true);
    window.setTimeout(() => {
      setShowCreateForm(false);
      setIsCreateFormClosing(false);
    }, 320);
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    setMessage({ text: "", type: "" });

    // Client-side date sequence validation
    const validationErrors = validateAcademicTermDates(editForm);
    if (validationErrors.length > 0) {
      setMessage({ text: validationErrors[0], type: "error" });
      setErrorModal({
        isOpen: true,
        title: "Date Order Conflict in Update",
        errors: validationErrors,
      });
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        ...editForm,
        advisingStartDate: editForm.advisingStartDate || null,
      };
      await updateAcademicTerm(editingId, payload);
      operationToast.success({ title: "Academic term updated", description: "Academic term and deadlines updated successfully." });
      setEditingId(null);
      await fetchTerms();
    } catch (err) {
      const backendErrors =
        err.response?.data?.errors?.map((e) => e.message) ||
        (err.response?.data?.message ? [err.response.data.message] : ["Failed to update academic term."]);

      setMessage({ text: backendErrors[0], type: "error" });

      setErrorModal({
        isOpen: true,
        title: "Unable to Update Academic Term",
        errors: backendErrors,
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (deleting || !deleteConfirmation) return;
    const { termId, termName } = deleteConfirmation;
    setDeleting(true);
    try {
      await deleteAcademicTerm(termId);
      operationToast.success({ title: "Academic term deleted", description: `Term ${termName} deleted successfully.` });
      await fetchTerms();
    } catch (err) {
      setMessage({
        text: err.response?.data?.message || "Failed to delete term.",
        type: "error",
      });
    } finally {
      setDeleting(false);
      setDeleteConfirmation(null);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setMessage({ text: "", type: "" });

    // Client-side date sequence validation
    const validationErrors = validateAcademicTermDates(form);
    if (validationErrors.length > 0) {
      setMessage({ text: validationErrors[0], type: "error" });
      setErrorModal({
        isOpen: true,
        title: "Invalid Date Sequence",
        errors: validationErrors,
      });
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        ...form,
        advisingStartDate: form.advisingStartDate || null,
      };
      await createAcademicTerm(payload);
      operationToast.success({ title: "Academic term created", description: `${form.season} ${form.academicYear} is available in the terms repository.` });
      setForm(initialFormState);
      closeCreateForm(false);
      await fetchTerms();
    } catch (err) {
      const backendErrors =
        err.response?.data?.errors?.map((e) => e.message) ||
        (err.response?.data?.message ? [err.response.data.message] : ["Failed to create academic term."]);

      setMessage({ text: backendErrors[0], type: "error" });

      setErrorModal({
        isOpen: true,
        title: "Unable to Create Academic Term",
        errors: backendErrors,
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="academic-terms-page">
      {/* Error Modal Popup */}
      <ErrorModal
        isOpen={errorModal.isOpen}
        title={errorModal.title}
        errors={errorModal.errors}
        onClose={closeErrorModal}
      />
      <ConfirmModal
        isOpen={deleteConfirmation !== null}
        title="Delete academic term?"
        description={`Are you sure you want to delete ${deleteConfirmation?.termName || "this term"}? This action cannot be undone.`}
        onConfirm={handleDelete}
        busy={deleting}
        onCancel={() => {
          setDeleteConfirmation(null);
          setMessage({ text: "", type: "" });
        }}
      />

      {showCreateForm && (
        <div className="term-form-overlay" role="dialog" aria-modal="true" aria-label="Create academic term" onClick={() => { if (!submitting) closeCreateForm(); }}>
          <AcademicTermForm mode="create" values={form} onChange={handleChange} onSubmit={handleSubmit}
            onCancel={() => { if (!submitting) closeCreateForm(); }} submitting={submitting} closing={isCreateFormClosing} />
        </div>
      )}

      {editingId && (
        <div className="term-form-overlay" role="dialog" aria-modal="true"
          aria-label={`Edit ${editForm.season} ${editForm.academicYear}`} onClick={cancelEdit}>
          <AcademicTermForm values={editForm} onChange={handleEditChange} onSubmit={handleSaveEdit}
            onCancel={cancelEdit} submitting={submitting} />
        </div>
      )}

      <AdvisingDirectoryLayout
        title="Academic Terms"
        busy={loading}
        headerStudentCount={loading ? "Loading…" : `${terms.length} ${terms.length === 1 ? "term" : "terms"}`}
        headerAction={
          <button
            type="button"
            className="page-back-button standard-template-create"
            aria-label="Add Term"
            title="Add Term"
            onClick={openCreateForm}
            disabled={showCreateForm}
          >
            <span className="standard-template-create-label">Add Term</span><span aria-hidden="true">+</span>
          </button>
        }
      >
        {message.text && (
          <div className={`feedback feedback-${message.type}`} role="alert">{message.text}</div>
        )}
        {loading && terms.length > 0 && <ContentSkeleton refreshing label="Refreshing academic terms..." />}
        {loading && !terms.length ? (
          <ContentSkeleton variant="table" tableClassName="advisor-plans-table advisor-directory-table advising-table academic-terms-table" tableWrapClassName="advisor-plans-table-wrap" columns={["Academic term", "Term dates", "Teaching dates", "Registration", "Advising", "Schedule swap", "Actions"]} label="Loading academic terms…" />
        ) : terms.length === 0 ? (
          <p className="admin-hint">No academic terms created yet.</p>
        ) : (
          <div ref={tableScrollRef} className="advisor-plans-table-wrap directory-scrollbar" role="group" aria-label="Academic terms table" tabIndex={0}>
            <table className="advisor-plans-table advisor-directory-table advising-table academic-terms-table" aria-labelledby="advisor-directory-heading">
              <colgroup>
                <col style={{ width: "18%" }} /><col style={{ width: "19%" }} /><col style={{ width: "19%" }} />
                <col style={{ width: "11%" }} /><col style={{ width: "11%" }} /><col style={{ width: "12%" }} /><col style={{ width: "10%" }} />
              </colgroup>
              <thead>
                <tr>
                  <th scope="col">Academic term</th>
                  <th scope="col">Term dates</th>
                  <th scope="col">Teaching dates</th>
                  <th scope="col">Registration</th>
                  <th scope="col">Advising</th>
                  <th scope="col">Schedule swap</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {paging.visibleRows.map((term) => {
                  const { registration, advising, wholeScheduleSwap } = term.deadlineStatus || {};
                  const termName = `${term.season} ${term.academicYear}`;
                  return (
                    <tr key={term._id}>
                      <td>
                        <strong>{term.academicYear}</strong>
                        <span className="cell-secondary">{term.season}</span>
                      </td>
                      <td>{formatDateOnly(term.termStartDate)}
                        <span className="cell-secondary">to {formatDateOnly(term.termEndDate)}</span>
                      </td>
                      <td>{formatDateOnly(term.teachingStartDate)}
                        <span className="cell-secondary">to {formatDateOnly(term.teachingEndDate)}</span>
                      </td>
                      <td>
                        <DeadlineStatus isOpen={registration?.isOpen} upcoming={!registration?.isOpen && !registration?.isPassed}>
                          {registration?.isOpen ? "Open" : registration?.isPassed ? "Closed" : "Upcoming"}
                        </DeadlineStatus>
                      </td>
                      <td>
                        <DeadlineStatus isOpen={advising?.isOpen} upcoming={!advising?.isOpen && !advising?.isPassed}>
                          {advising?.isOpen ? "Active" : advising?.isPassed ? "Closed" : "Upcoming"}
                        </DeadlineStatus>
                      </td>
                      <td>
                        <DeadlineStatus isOpen={wholeScheduleSwap?.isOpen}>
                          {wholeScheduleSwap?.isOpen ? "Allowed" : "Blocked"}
                        </DeadlineStatus>
                      </td>
                      <td>
                        <div className="offering-row-actions">
                          <button type="button" className="offering-icon-action is-edit" aria-label={`Edit ${termName}`} title="Edit term"
                            onClick={() => startEdit(term)}>
                            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                              <path d="m16 3 5 5-12 12-6 1 1-6L16 3ZM14 5l5 5" />
                            </svg>
                          </button>
                          <button type="button" className="offering-icon-action is-delete" aria-label={`Delete ${termName}`} title="Delete term"
                            onClick={() => setDeleteConfirmation({ termId: term._id, termName })}>
                            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                              <path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7" />
                            </svg>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                <tr className="advisor-plans-grid-fill" aria-hidden="true"><td /><td /><td /><td /><td /><td /><td /></tr>
              </tbody>
            </table>
          </div>
        )}
        <DirectoryPagination arrows label="Academic term pages" noun="terms" pagination={paging} />
      </AdvisingDirectoryLayout>
    </div>
  );
}
