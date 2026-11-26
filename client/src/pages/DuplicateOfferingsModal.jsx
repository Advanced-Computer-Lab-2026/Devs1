import { useEffect, useState } from "react";
import {
  duplicateCourseOfferings,
  getCourseOfferingErrorMessage,
} from "../api/courseOfferingApi";
import { statusLabel } from "./courseOfferingConstants";
import { operationToast } from "../utils/operationToast";

const termLabel = (term) => `${term.academicYear} ${statusLabel(term.season)}`;

export default function DuplicateOfferingsModal({
  isOpen,
  onClose,
  onDuplicated,
  terms = [],
  currentTermId = "",
}) {
  const [sourceTermId, setSourceTermId] = useState("");
  const [targetTermId, setTargetTermId] = useState(currentTermId || "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [outcome, setOutcome] = useState(null);

  useEffect(() => {
    if (!isOpen) return undefined;
    const timer = window.setTimeout(() => {
      setError("");
      setOutcome(null);
      setBusy(false);
      if (currentTermId) setTargetTermId(currentTermId);
      const defaultSource = terms.find((term) => String(term._id) !== String(currentTermId));
      if (defaultSource) setSourceTermId(String(defaultSource._id));
      else if (terms.length > 0) setSourceTermId(String(terms[0]._id));
    }, 0);
    return () => window.clearTimeout(timer);
  }, [isOpen, currentTermId, terms]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === "Escape" && !busy) onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, busy, onClose]);

  if (!isOpen) return null;

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError("");

    if (!sourceTermId) {
      setError("Please select a source academic term.");
      return;
    }
    if (!targetTermId) {
      setError("Please select a target academic term.");
      return;
    }
    if (sourceTermId === targetTermId) {
      setError("Source and target academic terms cannot be the same term.");
      return;
    }

    setBusy(true);
    try {
      const response = await duplicateCourseOfferings({
        sourceAcademicTerm: sourceTermId,
        targetAcademicTerm: targetTermId,
      });
      setOutcome(response.data);
      const hasConflicts = (response.data.copied || []).some((item) => item.conflictFlags?.length > 0);
      operationToast[hasConflicts ? "warning" : "success"]({
        title: hasConflicts ? "Offerings copied with conflicts" : "Offerings copied",
        description: response.data.message,
      });
      if (!hasConflicts) {
        onDuplicated?.({ targetTermId, result: response.data });
        onClose();
      }
    } catch (err) {
      setError(
        getCourseOfferingErrorMessage(
          err,
          "Failed to duplicate course offerings. Please try again."
        )
      );
    } finally {
      setBusy(false);
    }
  };

  const handleFinish = () => {
    if (outcome && onDuplicated) {
      onDuplicated({ targetTermId, result: outcome });
    }
    onClose();
  };

  return (
    <div
      className="duplicate-modal-overlay"
      onClick={busy ? undefined : onClose}
      role="presentation"
    >
      <div
        className="duplicate-modal-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="duplicate-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="duplicate-modal-header">
          <div className="duplicate-icon-badge" aria-hidden="true">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="5" y="4" width="14" height="17" rx="2" /><path d="M9 4.5V3h6v1.5M9 10h6M9 14h6" /></svg>
          </div>
          <div style={{ flex: 1 }}>
            <h3 className="duplicate-modal-title" id="duplicate-modal-title">
              Duplicate Course Offerings
            </h3>
            <p className="duplicate-modal-subtitle">
              Copy offerings, instructors, and slots from a previous term into a
              target term.
            </p>
          </div>
        </div>

        {error ? (
          <p
            className="feedback-error"
            role="alert"
            style={{
              padding: "10px 14px",
              borderRadius: "8px",
              marginBottom: "16px",
              fontSize: "13px",
            }}
          >
            {error}
          </p>
        ) : null}

        {outcome ? (
          <div>
            <div
              className={`duplicate-outcome-banner ${
                outcome.copiedCount > 0 ? "is-success" : "is-warning"
              }`}
            >
              {outcome.message}
            </div>

            {outcome.copied && outcome.copied.length > 0 ? (
              <div style={{ marginBottom: "20px" }}>
                <h4 className="duplicate-outcome-heading">
                  Copied as Draft ({outcome.copiedCount}):
                </h4>
                <div className="duplicate-outcome-list">
                  {outcome.copied.map((item) => (
                    <div key={item.id} className="duplicate-copied-item">
                      <span className="duplicate-copied-course">
                        <strong>{item.courseCode}</strong> - {item.courseName}
                      </span>
                      {item.conflictFlags && item.conflictFlags.length > 0 ? (
                        <span className="duplicate-badge duplicate-badge-conflict">
                          {item.conflictFlags.join(", ")}
                        </span>
                      ) : (
                        <span className="duplicate-badge duplicate-badge-ready">
                          Draft Ready
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            {outcome.skipped && outcome.skipped.length > 0 ? (
              <div style={{ marginBottom: "20px" }}>
                <h4 className="duplicate-outcome-heading">
                  Skipped Offerings ({outcome.skippedCount}):
                </h4>
                <div className="duplicate-outcome-list is-skipped">
                  {outcome.skipped.map((item, idx) => (
                    <div key={idx} className="duplicate-skipped-item">
                      <strong>{item.courseCode}</strong>: {item.reason}
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            <div className="duplicate-modal-footer">
              <button
                className="duplicate-submit-button"
                type="button"
                onClick={handleFinish}
              >
                View Target Term Offerings
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit}>
            <div className="duplicate-rules-box">
              <strong>Advising Rules for Duplication:</strong>
              <ul>
                <li>Copies courses, instructors, eligible groups, and slots.</li>
                <li>
                  Created as unpublished <strong>DRAFT</strong> in target term.
                </li>
                <li>
                  Enrolled student counts are reset to <strong>0</strong>.
                </li>
                <li>
                  Offerings already present in target term are <strong>skipped</strong>.
                </li>
                <li>
                  Courses not offered in target season are <strong>skipped</strong>.
                </li>
                <li>Room and instructor conflicts are automatically flagged.</li>
              </ul>
            </div>

            <div className="duplicate-form-grid">
              <div className="duplicate-field">
                <label htmlFor="sourceTermId">
                  Source Academic Term{" "}
                  <span className="required-marker" aria-hidden="true">*</span>
                </label>
                <select
                  id="sourceTermId"
                  value={sourceTermId}
                  onChange={(e) => setSourceTermId(e.target.value)}
                  disabled={busy}
                  required
                >
                  <option value="" disabled>
                    Select source term
                  </option>
                  {terms.map((term) => (
                    <option key={term._id} value={term._id}>
                      {termLabel(term)}
                    </option>
                  ))}
                </select>
              </div>

              <div className="duplicate-field">
                <label htmlFor="targetTermId">
                  Target Academic Term{" "}
                  <span className="required-marker" aria-hidden="true">*</span>
                </label>
                <select
                  id="targetTermId"
                  value={targetTermId}
                  onChange={(e) => setTargetTermId(e.target.value)}
                  disabled={busy}
                  required
                >
                  <option value="" disabled>
                    Select target term
                  </option>
                  {terms.map((term) => (
                    <option
                      key={term._id}
                      value={term._id}
                      disabled={String(term._id) === String(sourceTermId)}
                    >
                      {termLabel(term)}{" "}
                      {String(term._id) === String(sourceTermId)
                        ? "(Source)"
                        : ""}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="duplicate-modal-footer">
              <button
                className="duplicate-cancel-button"
                type="button"
                onClick={onClose}
                disabled={busy}
              >
                Cancel
              </button>
              <button
                className="duplicate-submit-button"
                type="submit"
                disabled={busy || !sourceTermId || !targetTermId}
              >
                {busy ? "Duplicating Offerings..." : "Duplicate to Target Term"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
