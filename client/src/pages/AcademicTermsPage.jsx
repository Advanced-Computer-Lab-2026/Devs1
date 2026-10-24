import { Fragment, useState, useEffect } from "react";
import { Link } from "react-router-dom";
import useDialogFocus from "../components/useDialogFocus";
import {
  getAcademicTerms,
  createAcademicTerm,
  updateAcademicTerm,
  deleteAcademicTerm,
} from "../api/academicTermApi";
import "./academicTerms.css";


// Formatter for Date-Only values (term start/end, teaching start/end)
function formatDateOnly(dateString) {
  if (!dateString) return "N/A";
  const date = new Date(dateString);
  return date.toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

// Formatter for Date & Time values (deadlines)
function formatDateTime(dateString) {
  if (!dateString) return "N/A";
  const date = new Date(dateString);
  return date.toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

// Format date-only for <input type="date" /> (YYYY-MM-DD)
function formatDateOnlyForInput(dateString) {
  if (!dateString) return "";
  const d = new Date(dateString);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

// Format date-time for <input type="datetime-local" /> (YYYY-MM-DDTHH:mm)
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
  const dialogRef = useDialogFocus(isOpen);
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
    <div ref={dialogRef} tabIndex={-1} className="modal-overlay" onClick={onClose} role="alertdialog" aria-modal="true" aria-label={title || "Validation error"}>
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

function ConfirmModal({ isOpen, title, description, onConfirm, onCancel }) {
  const dialogRef = useDialogFocus(isOpen);
  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === "Escape" && isOpen) onCancel();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onCancel]);

  if (!isOpen) return null;

  return (
    <div ref={dialogRef} tabIndex={-1} className="modal-overlay" onClick={onCancel} role="alertdialog" aria-modal="true" aria-label={title || "Confirm action"}>
      <div className="modal-content" onClick={(event) => event.stopPropagation()}>
        <div className="modal-header-row">
          <div className="modal-icon-badge" aria-hidden="true">!</div>
          <div><h3 className="modal-title">{title}</h3></div>
        </div>
        <p className="modal-description">{description}</p>
        <div className="modal-footer">
          <button type="button" className="secondary-button" onClick={onCancel} autoFocus>Cancel</button>
          <button type="button" className="primary-button modal-close-btn" onClick={onConfirm}>Delete</button>
        </div>
      </div>
    </div>
  );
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

export default function AcademicTermsPage() {
  const [terms, setTerms] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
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
  const [expandedTermId, setExpandedTermId] = useState(null);
  const createDialogRef = useDialogFocus(showCreateForm);
  const editDialogRef = useDialogFocus(Boolean(editingId));

  const fetchTerms = async () => {
    setLoading(true);
    setLoadError("");
    try {
      const response = await getAcademicTerms();
      setTerms(response.data.terms || []);
    } catch (err) {
      setLoadError(err.response?.data?.message || "Failed to load academic terms.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    // fetchTerms sets loading itself; calling it synchronously from the effect
    // body is what React flags, so the call is wrapped in a microtask.
    Promise.resolve().then(fetchTerms);
  }, []);

  const handleChange = (e) => {
    setForm({ ...form, [e.target.name]: e.target.value });
  };

  const handleEditChange = (e) => {
    setEditForm({ ...editForm, [e.target.name]: e.target.value });
  };

  const startEdit = (term) => {
    setEditingId(term._id);
    setEditForm({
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
  };

  const cancelEdit = () => {
    setEditingId(null);
    setEditForm({});
    setMessage({ text: "Edit cancelled.", type: "info" });
  };

  const closeErrorModal = () => {
    setErrorModal({ isOpen: false, title: "", errors: [] });
  };

  const openCreateForm = () => {
    setIsCreateFormClosing(false);
    setShowCreateForm(true);
  };

  const closeCreateForm = (announce = true) => {
    if (announce) setMessage({ text: "Creation cancelled.", type: "info" });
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
      setMessage({ text: "Academic term dates updated successfully!", type: "success" });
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
    const { termId, termName } = deleteConfirmation;
    setDeleteConfirmation(null);
    try {
      await deleteAcademicTerm(termId);
      setMessage({ text: `Term ${termName} deleted successfully.`, type: "success" });
      await fetchTerms();
    } catch (err) {
      setMessage({
        text: err.response?.data?.message || "Failed to delete term.",
        type: "error",
      });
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
      setMessage({ text: `Academic term ${form.season} ${form.academicYear} created successfully!`, type: "success" });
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
        onCancel={() => {
          setDeleteConfirmation(null);
          setMessage({ text: "Deletion cancelled.", type: "info" });
        }}
      />

      <div className="admin-header-row">
        <div>
          <Link to="/home" className="back-link">← Workspace</Link>
          <h1 className="admin-title">Academic terms</h1>
          <p className="admin-subtitle">
            Manage academic dates and the deadlines that govern registration and scheduling.
          </p>
        </div>
        {!showCreateForm && (
          <div className="add-term-action">
            <button
              type="button"
              className="primary-button add-term-btn"
              onClick={openCreateForm}
            >
              Add Term
              <span aria-hidden="true">+</span>
            </button>
          </div>
        )}

      </div>

        {showCreateForm && (
          <div
            ref={createDialogRef}
            tabIndex={-1}
            className="term-form-overlay"
            role="dialog"
            aria-modal="true"
            aria-label="Create academic term"
            onKeyDown={(event) => { if (event.key === "Escape" && !submitting) closeCreateForm(); }}
            onClick={() => { if (!submitting) closeCreateForm(); }}
          >
          <section
            className={`admin-card create-term-card${isCreateFormClosing ? " closing" : ""}`}
            onClick={(event) => event.stopPropagation()}
          >
            <button
              type="button"
              className="close-form-btn"
              onClick={() => closeCreateForm()}
              disabled={submitting}
              aria-label="Close term creation form"
            >
              ×
            </button>
            <div className="card-header">
              <span className="step-label">NEW TERM CREATION</span>
              <h2>Define Academic Term & Deadlines</h2>
              <p>Dates configured here directly govern system-wide student actions, advising, and schedule swaps.</p>
            </div>

            <form onSubmit={handleSubmit} className="term-form">
              <div className="form-grid">
                <div className="form-group">
                  <label htmlFor="academicYear">
                    Academic Year <span className="required-marker">*</span>
                  </label>
                  <input
                    id="academicYear"
                    autoFocus
                    name="academicYear"
                    type="text"
                    placeholder="e.g. 2026/2027"
                    value={form.academicYear}
                    onChange={handleChange}
                    required
                  />
                </div>

                <div className="form-group">
                  <label htmlFor="season">
                    Season <span className="required-marker">*</span>
                  </label>
                  <select
                    id="season"
                    name="season"
                    value={form.season}
                    onChange={handleChange}
                    required
                    className="select-input"
                  >
                    <option value="WINTER">Winter</option>
                    <option value="SPRING">Spring</option>
                    <option value="SUMMER">Summer</option>
                  </select>
                </div>

                <div className="form-divider-label">1. Overall Term Duration (Date Only)</div>
                <div className="form-group">
                  <label htmlFor="termStartDate">
                    Term Start Date <span className="required-marker">*</span>
                  </label>
                  <input
                    id="termStartDate"
                    name="termStartDate"
                    type="date"
                    value={form.termStartDate}
                    onChange={handleChange}
                    required
                  />
                </div>

                <div className="form-group">
                  <label htmlFor="termEndDate">
                    Term End Date <span className="required-marker">*</span>
                  </label>
                  <input
                    id="termEndDate"
                    name="termEndDate"
                    type="date"
                    value={form.termEndDate}
                    onChange={handleChange}
                    required
                  />
                </div>

                <div className="form-divider-label">2. Teaching Interval (Date Only)</div>
                <div className="form-group">
                  <label htmlFor="teachingStartDate">
                    Teaching Start Date <span className="required-marker">*</span>
                  </label>
                  <input
                    id="teachingStartDate"
                    name="teachingStartDate"
                    type="date"
                    value={form.teachingStartDate}
                    onChange={handleChange}
                    required
                  />
                </div>

                <div className="form-group">
                  <label htmlFor="teachingEndDate">
                    Teaching End Date <span className="required-marker">*</span>
                  </label>
                  <input
                    id="teachingEndDate"
                    name="teachingEndDate"
                    type="date"
                    value={form.teachingEndDate}
                    onChange={handleChange}
                    required
                  />
                </div>

                <div className="form-divider-label">3. Course Registration Window</div>
                <div className="form-group">
                  <label htmlFor="registrationStartDate">
                    Registration Start <span className="required-marker">*</span>
                  </label>
                  <input
                    id="registrationStartDate"
                    name="registrationStartDate"
                    type="datetime-local"
                    value={form.registrationStartDate}
                    onChange={handleChange}
                    required
                  />
                </div>

                <div className="form-group">
                  <label htmlFor="registrationEndDate">
                    Registration Deadline <span className="required-marker">*</span>
                  </label>
                  <input
                    id="registrationEndDate"
                    name="registrationEndDate"
                    type="datetime-local"
                    value={form.registrationEndDate}
                    onChange={handleChange}
                    required
                  />
                </div>

                <div className="form-divider-label">4. Advising & Schedule Swap Deadlines</div>
                <div className="form-group">
                  <label htmlFor="advisingStartDate">Advising Start Date (Optional)</label>
                  <input
                    id="advisingStartDate"
                    name="advisingStartDate"
                    type="datetime-local"
                    value={form.advisingStartDate}
                    onChange={handleChange}
                  />
                </div>

                <div className="form-group">
                  <label htmlFor="advisingDeadline">
                    Advising Deadline <span className="required-marker">*</span>
                  </label>
                  <input
                    id="advisingDeadline"
                    name="advisingDeadline"
                    type="datetime-local"
                    value={form.advisingDeadline}
                    onChange={handleChange}
                    required
                  />
                </div>

                <div className="form-group full-width">
                  <label htmlFor="wholeScheduleSwapDeadline">
                    Normal Student Whole-Schedule Swap Deadline <span className="required-marker">*</span>
                  </label>
                  <input
                    id="wholeScheduleSwapDeadline"
                    name="wholeScheduleSwapDeadline"
                    type="datetime-local"
                    value={form.wholeScheduleSwapDeadline}
                    onChange={handleChange}
                    required
                  />
                </div>
              </div>

              <div className="term-create-actions">
              <button type="button" className="secondary-button" disabled={submitting} onClick={() => closeCreateForm()}>Cancel</button>
              <button
                type="submit"
                className="primary-button create-submit-btn"
                disabled={submitting}
              >
                {submitting ? "Saving term..." : "Create academic term"}
              </button>
              </div>
            </form>
          </section>
          </div>
        )}

      {message.text && (
        <div className={`feedback feedback-${message.type}`} role={message.type === "error" ? "alert" : "status"}>
          {message.text}
        </div>
      )}



      {terms.filter((term) => term._id === editingId).map((term) => (
        <div
                    key={term._id}
                    ref={editDialogRef}
                    tabIndex={-1}
                    className="term-form-overlay"
                    role="dialog"
                    aria-modal="true"
                    aria-label={`Edit ${term.season} ${term.academicYear}`}
                    onClick={() => { if (!submitting) cancelEdit(); }}
                    onKeyDown={(event) => { if (event.key === "Escape" && !submitting) cancelEdit(); }}
                  >
                  <div className="term-card editing-card" onClick={(event) => event.stopPropagation()}>
                    <h3>Edit Term Dates: {term.season} {term.academicYear}</h3>
                    <form onSubmit={handleSaveEdit} className="edit-form-grid">
                      <div className="form-group">
                        <label htmlFor="edit-termStartDate">Term Start (Date Only) <span className="required-marker">*</span></label>
                        <input
                          autoFocus
                          id="edit-termStartDate"
                          name="termStartDate"
                          type="date"
                          value={editForm.termStartDate}
                          onChange={handleEditChange}
                          required
                        />
                      </div>
                      <div className="form-group">
                        <label htmlFor="edit-termEndDate">Term End (Date Only) <span className="required-marker">*</span></label>
                        <input
                          id="edit-termEndDate"
                          name="termEndDate"
                          type="date"
                          value={editForm.termEndDate}
                          onChange={handleEditChange}
                          required
                        />
                      </div>
                      <div className="form-group">
                        <label htmlFor="edit-teachingStartDate">Teaching Start (Date Only) <span className="required-marker">*</span></label>
                        <input
                          id="edit-teachingStartDate"
                          name="teachingStartDate"
                          type="date"
                          value={editForm.teachingStartDate}
                          onChange={handleEditChange}
                          required
                        />
                      </div>
                      <div className="form-group">
                        <label htmlFor="edit-teachingEndDate">Teaching End (Date Only) <span className="required-marker">*</span></label>
                        <input
                          id="edit-teachingEndDate"
                          name="teachingEndDate"
                          type="date"
                          value={editForm.teachingEndDate}
                          onChange={handleEditChange}
                          required
                        />
                      </div>
                      <div className="form-group">
                        <label htmlFor="edit-registrationStartDate">Registration Start <span className="required-marker">*</span></label>
                        <input
                          id="edit-registrationStartDate"
                          name="registrationStartDate"
                          type="datetime-local"
                          value={editForm.registrationStartDate}
                          onChange={handleEditChange}
                          required
                        />
                      </div>
                      <div className="form-group">
                        <label htmlFor="edit-registrationEndDate">Registration Deadline <span className="required-marker">*</span></label>
                        <input
                          id="edit-registrationEndDate"
                          name="registrationEndDate"
                          type="datetime-local"
                          value={editForm.registrationEndDate}
                          onChange={handleEditChange}
                          required
                        />
                      </div>
                      <div className="form-group">
                        <label htmlFor="edit-advisingStartDate">Advising Start (Optional)</label>
                        <input
                          id="edit-advisingStartDate"
                          name="advisingStartDate"
                          type="datetime-local"
                          value={editForm.advisingStartDate}
                          onChange={handleEditChange}
                        />
                      </div>
                      <div className="form-group">
                        <label htmlFor="edit-advisingDeadline">Advising Deadline <span className="required-marker">*</span></label>
                        <input
                          id="edit-advisingDeadline"
                          name="advisingDeadline"
                          type="datetime-local"
                          value={editForm.advisingDeadline}
                          onChange={handleEditChange}
                          required
                        />
                      </div>
                      <div className="form-group">
                        <label htmlFor="edit-wholeScheduleSwapDeadline">Whole Schedule Swap Deadline <span className="required-marker">*</span></label>
                        <input
                          id="edit-wholeScheduleSwapDeadline"
                          name="wholeScheduleSwapDeadline"
                          type="datetime-local"
                          value={editForm.wholeScheduleSwapDeadline}
                          onChange={handleEditChange}
                          required
                        />
                      </div>
                      <div className="edit-actions full-width">
                        <button type="submit" className="primary-button save-btn" disabled={submitting}>
                          {submitting ? "Saving..." : "Save Updates"}
                        </button>
                        <button type="button" className="secondary-button" onClick={cancelEdit} disabled={submitting}>
                          Cancel
                        </button>
                      </div>
                    </form>
                  </div>
                  </div>
      ))}

      <section className="admin-card existing-terms-section" aria-labelledby="terms-list-heading" aria-busy={loading}>
        <div className="terms-list-header">
          <div>
            <h2 id="terms-list-heading">Academic calendar</h2>
            <p>Open a term's details for every date and deadline.</p>
          </div>
          <span className="term-count">{terms.length} {terms.length === 1 ? "term" : "terms"}</span>
        </div>
        {loading ? (
          <div className="loading-state" role="status">Loading academic terms...</div>
        ) : loadError ? (
          <div className="empty-state" role="alert">
            <h3>Academic calendar unavailable</h3>
            <p>{loadError}</p>
            <button type="button" className="secondary-button" onClick={fetchTerms}>Retry academic terms</button>
          </div>
        ) : terms.length === 0 ? (
          <div className="empty-state"><h3>No academic terms yet</h3><p>Add a term to set registration and advising dates.</p></div>
        ) : (
          <div className="terms-table-scroll" tabIndex={0} role="region" aria-label="Academic terms table">
            <table className="terms-table">
              <caption className="visually-hidden">Academic terms, teaching dates and deadlines. Details includes every configured date.</caption>
              <thead><tr>
                <th scope="col">Term</th>
                <th scope="col">Teaching period</th>
                <th scope="col">Advising deadline</th>
                <th scope="col">Registration</th>
                <th scope="col" className="actions-column">Actions</th>
              </tr></thead>
              <tbody>
                {terms.map((term) => {
                  const ds = term.deadlineStatus || {};
                  const expanded = expandedTermId === term._id;
                  const detailsId = `term-details-${term._id}`;
                  return (
                    <Fragment key={term._id}>
                      <tr className={expanded ? "term-row-expanded" : ""}>
                        <th scope="row"><span className="term-year">{term.academicYear}</span><span className="term-season">{term.season.charAt(0) + term.season.slice(1).toLowerCase()}</span></th>
                        <td><span className="term-date-range">{formatDateOnly(term.teachingStartDate)}<span>to {formatDateOnly(term.teachingEndDate)}</span></span></td>
                        <td><span className="term-date-range">{formatDateTime(term.advisingDeadline)}</span><span className="term-status">{ds.advising?.isOpen ? "Advising active" : ds.advising?.isPassed ? "Advising closed" : "Advising upcoming"}</span></td>
                        <td><span className={`term-status ${ds.registration?.isOpen ? "term-status-active" : ""}`}>{ds.registration?.isOpen ? "Open" : ds.registration?.isPassed ? "Closed" : "Upcoming"}</span></td>
                        <td className="actions-column"><div className="term-actions">
                          <button type="button" className="term-details-btn" aria-expanded={expanded} aria-controls={detailsId}
                            aria-label={`${term.season} ${term.academicYear} details`}
                            onClick={() => setExpandedTermId(expanded ? null : term._id)}>{expanded ? "Close details" : "Details"}</button>
                          <button type="button" className="edit-btn" onClick={() => startEdit(term)}
                            aria-label={`Edit ${term.season} ${term.academicYear} dates`}>Edit dates</button>
                          <button type="button" className="delete-btn"
                            aria-label={`Delete ${term.season} ${term.academicYear}`}
                            onClick={() => setDeleteConfirmation({ termId: term._id, termName: `${term.season} ${term.academicYear}` })}>Delete</button>
                        </div></td>
                      </tr>
                      <tr id={detailsId} hidden={!expanded} className="term-detail-row">
                        <td colSpan={5}>
                          <div className="term-detail-content">
                            <h3>{term.season.charAt(0) + term.season.slice(1).toLowerCase()} {term.academicYear} · dates and deadlines</h3>
                            <dl className="term-date-list">
                              <div><dt>Term duration</dt><dd>{formatDateOnly(term.termStartDate)} to {formatDateOnly(term.termEndDate)}</dd></div>
                              <div><dt>Teaching period</dt><dd>{formatDateOnly(term.teachingStartDate)} to {formatDateOnly(term.teachingEndDate)}</dd></div>
                              <div><dt>Registration window</dt><dd>{formatDateTime(term.registrationStartDate)} to {formatDateTime(term.registrationEndDate)}</dd></div>
                              <div><dt>Advising start</dt><dd>{term.advisingStartDate ? formatDateTime(term.advisingStartDate) : "Not set"}</dd></div>
                              <div><dt>Advising deadline</dt><dd>{formatDateTime(term.advisingDeadline)}</dd></div>
                              <div><dt>Schedule swap deadline</dt><dd>{formatDateTime(term.wholeScheduleSwapDeadline)}<span className="term-status">{ds.wholeScheduleSwap?.isOpen ? "Swaps allowed" : "Swaps blocked"}</span></dd></div>
                            </dl>
                          </div>
                        </td>
                      </tr>
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
