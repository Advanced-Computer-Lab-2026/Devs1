import ContentSkeleton from "../components/ContentSkeleton";
import DateTimeInput from "../components/DateTimeInput";
import { useState, useEffect } from "react";
import AdvisingDirectoryLayout from "./AdvisingDirectoryLayout";
import { operationToast } from "../utils/operationToast";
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
    hour: "2-digit", hour12: true,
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

function ConfirmModal({ isOpen, title, description, onConfirm, onCancel }) {
  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === "Escape" && isOpen) onCancel();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onCancel]);

  if (!isOpen) return null;

  return (
    <div className="modal-overlay" onClick={onCancel} role="alertdialog" aria-modal="true">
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

function DeadlineStatus({ isOpen, children }) {
  return <span className={`status-pill ${isOpen ? "pill-open" : "pill-closed"}`}>{children}</span>;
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

  const fetchTerms = async () => {
    setLoading(true);
    try {
      const response = await getAcademicTerms();
      setTerms(response.data.terms || []);
    } catch (err) {
      setMessage({
        text: err.response?.data?.message || "Failed to load academic terms.",
        type: "error",
      });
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
    const { termId, termName } = deleteConfirmation;
    setDeleteConfirmation(null);
    try {
      await deleteAcademicTerm(termId);
      operationToast.success({ title: "Academic term deleted", description: `Term ${termName} deleted successfully.` });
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
        onCancel={() => {
          setDeleteConfirmation(null);
          setMessage({ text: "", type: "" });
        }}
      />

      {showCreateForm && (
        <div
          className="term-form-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="Create academic term"
          onClick={() => closeCreateForm()}
        >
          <section
            className={`admin-card create-term-card${isCreateFormClosing ? " closing" : ""}`}
            onClick={(event) => event.stopPropagation()}
          >
            <button
              type="button"
              className="close-form-btn"
              onClick={closeCreateForm}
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
                    name="academicYear"
                    type="text"
                    placeholder="e.g. 2026/2027"
                    pattern="[0-9]{4}/[0-9]{4}"
                    title="Use YYYY/YYYY, for example 2026/2027."
                    maxLength={9}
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
                  <DateTimeInput
                    id="registrationStartDate"
                    name="registrationStartDate"
                    value={form.registrationStartDate}
                    onChange={handleChange}
                    required
                  />
                </div>

                <div className="form-group">
                  <label htmlFor="registrationEndDate">
                    Registration Deadline <span className="required-marker">*</span>
                  </label>
                  <DateTimeInput
                    id="registrationEndDate"
                    name="registrationEndDate"
                    value={form.registrationEndDate}
                    onChange={handleChange}
                    required
                  />
                </div>

                <div className="form-divider-label">4. Advising & Schedule Swap Deadlines</div>
                <div className="form-group">
                  <label htmlFor="advisingStartDate">Advising Start Date (Optional)</label>
                  <DateTimeInput
                    id="advisingStartDate"
                    name="advisingStartDate"
                    value={form.advisingStartDate}
                    onChange={handleChange}
                  />
                </div>

                <div className="form-group">
                  <label htmlFor="advisingDeadline">
                    Advising Deadline <span className="required-marker">*</span>
                  </label>
                  <DateTimeInput
                    id="advisingDeadline"
                    name="advisingDeadline"
                    value={form.advisingDeadline}
                    onChange={handleChange}
                    required
                  />
                </div>

                <div className="form-group full-width">
                  <label htmlFor="wholeScheduleSwapDeadline">
                    Normal Student Whole-Schedule Swap Deadline <span className="required-marker">*</span>
                  </label>
                  <DateTimeInput
                    id="wholeScheduleSwapDeadline"
                    name="wholeScheduleSwapDeadline"
                    value={form.wholeScheduleSwapDeadline}
                    onChange={handleChange}
                    required
                  />
                </div>
              </div>

              <button
                type="submit"
                className="primary-button create-submit-btn"
                disabled={submitting}
              >
                {submitting ? "Saving Term..." : "Create Academic Term"}
                <span aria-hidden="true">→</span>
              </button>
            </form>
          </section>
        </div>
      )}

      {editingId && (
        <div
          className="term-form-overlay"
          role="dialog"
          aria-modal="true"
          aria-label={`Edit ${editForm.season} ${editForm.academicYear}`}
          onClick={cancelEdit}
        >
          <div className="term-card editing-card" onClick={(event) => event.stopPropagation()}>
            <h3>Edit Academic Term &amp; Deadlines: {editForm.season} {editForm.academicYear}</h3>
            <form onSubmit={handleSaveEdit} className="edit-form-grid">
              <div className="form-group">
                <label htmlFor="edit-academicYear">Academic Year <span className="required-marker">*</span></label>
                <input
                  id="edit-academicYear"
                  name="academicYear"
                  type="text"
                  placeholder="e.g. 2026/2027"
                  pattern="[0-9]{4}/[0-9]{4}"
                  title="Use YYYY/YYYY, for example 2026/2027."
                  maxLength={9}
                  value={editForm.academicYear}
                  onChange={handleEditChange}
                  autoFocus
                  required
                />
              </div>
              <div className="form-group">
                <label htmlFor="edit-season">Season <span className="required-marker">*</span></label>
                <select id="edit-season" name="season" value={editForm.season} onChange={handleEditChange}
                  className="select-input" required>
                  <option value="WINTER">Winter</option>
                  <option value="SPRING">Spring</option>
                  <option value="SUMMER">Summer</option>
                </select>
              </div>
              <div className="form-group">
                <label htmlFor="edit-termStartDate">Term Start Date <span className="required-marker">*</span></label>
                <input
                  id="edit-termStartDate"
                  name="termStartDate"
                  type="date"
                  value={editForm.termStartDate}
                  onChange={handleEditChange}
                  required
                />
              </div>
              <div className="form-group">
                <label htmlFor="edit-termEndDate">Term End Date <span className="required-marker">*</span></label>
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
                <label htmlFor="edit-teachingStartDate">Teaching Start Date <span className="required-marker">*</span></label>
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
                <label htmlFor="edit-teachingEndDate">Teaching End Date <span className="required-marker">*</span></label>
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
                <DateTimeInput
                  id="edit-registrationStartDate"
                  name="registrationStartDate"
                  value={editForm.registrationStartDate}
                  onChange={handleEditChange}
                  required
                />
              </div>
              <div className="form-group">
                <label htmlFor="edit-registrationEndDate">Registration Deadline <span className="required-marker">*</span></label>
                <DateTimeInput
                  id="edit-registrationEndDate"
                  name="registrationEndDate"
                  value={editForm.registrationEndDate}
                  onChange={handleEditChange}
                  required
                />
              </div>
              <div className="form-group">
                <label htmlFor="edit-advisingStartDate">Advising Start Date (Optional)</label>
                <DateTimeInput
                  id="edit-advisingStartDate"
                  name="advisingStartDate"
                  value={editForm.advisingStartDate}
                  onChange={handleEditChange}
                />
              </div>
              <div className="form-group">
                <label htmlFor="edit-advisingDeadline">Advising Deadline <span className="required-marker">*</span></label>
                <DateTimeInput
                  id="edit-advisingDeadline"
                  name="advisingDeadline"
                  value={editForm.advisingDeadline}
                  onChange={handleEditChange}
                  required
                />
              </div>
              <div className="form-group">
                <label htmlFor="edit-wholeScheduleSwapDeadline">Normal Student Whole-Schedule Swap Deadline <span className="required-marker">*</span></label>
                <DateTimeInput
                  id="edit-wholeScheduleSwapDeadline"
                  name="wholeScheduleSwapDeadline"
                  value={editForm.wholeScheduleSwapDeadline}
                  onChange={handleEditChange}
                  required
                />
              </div>
              <div className="edit-actions full-width">
                <button type="submit" className="primary-button save-btn" disabled={submitting}>
                  {submitting ? "Saving..." : "Save Updates"}
                </button>
                <button type="button" className="secondary-button" onClick={cancelEdit}>
                  Cancel
                </button>
              </div>
            </form>
          </div>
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
          <div className="advisor-plans-table-wrap" role="group" aria-label="Academic terms table" tabIndex={0}>
            <table className="advisor-plans-table advisor-directory-table advising-table academic-terms-table" aria-labelledby="advisor-directory-heading">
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
                {terms.map((term) => {
                  const { registration, advising, wholeScheduleSwap } = term.deadlineStatus || {};
                  const termName = `${term.season} ${term.academicYear}`;
                  return (
                    <tr key={term._id}>
                      <td>
                        <strong>{term.academicYear}</strong>
                        <span className="cell-secondary">{term.season}</span>
                      </td>
                      <td>
                        {formatDateOnly(term.termStartDate)}
                        <span className="cell-secondary">to {formatDateOnly(term.termEndDate)}</span>
                      </td>
                      <td>
                        {formatDateOnly(term.teachingStartDate)}
                        <span className="cell-secondary">to {formatDateOnly(term.teachingEndDate)}</span>
                      </td>
                      <td>
                        <DeadlineStatus isOpen={registration?.isOpen}>
                          {registration?.isOpen ? "Open" : registration?.isPassed ? "Closed" : "Upcoming"}
                        </DeadlineStatus>
                        <span className="cell-secondary">Start {formatDateTime(term.registrationStartDate)}</span>
                        <span className="cell-secondary">Deadline {formatDateTime(term.registrationEndDate)}</span>
                      </td>
                      <td>
                        <DeadlineStatus isOpen={advising?.isOpen}>
                          {advising?.isOpen ? "Active" : advising?.isPassed ? "Closed" : "Upcoming"}
                        </DeadlineStatus>
                        <span className="cell-secondary">Start {term.advisingStartDate ? formatDateTime(term.advisingStartDate) : "Not set"}</span>
                        <span className="cell-secondary">Deadline {formatDateTime(term.advisingDeadline)}</span>
                      </td>
                      <td>
                        <DeadlineStatus isOpen={wholeScheduleSwap?.isOpen}>
                          {wholeScheduleSwap?.isOpen ? "Allowed" : "Blocked"}
                        </DeadlineStatus>
                        <span className="cell-secondary">Deadline {formatDateTime(term.wholeScheduleSwapDeadline)}</span>
                      </td>
                      <td>
                        <div className="term-actions">
                          <button type="button" className="edit-btn" aria-label={`Edit ${termName}`}
                            onClick={() => startEdit(term)}>
                            Edit Term
                          </button>
                          <button type="button" className="delete-btn" aria-label={`Delete ${termName}`}
                            onClick={() => setDeleteConfirmation({ termId: term._id, termName })}>
                            <span aria-hidden="true">✕</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </AdvisingDirectoryLayout>
    </div>
  );
}
