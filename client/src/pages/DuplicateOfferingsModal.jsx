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
              style={{
                padding: "14px 18px",
                borderRadius: "10px",
                background:
                  outcome.copiedCount > 0
                    ? "rgba(86, 199, 160, 0.12)"
                    : "rgba(234, 179, 8, 0.12)",
                border: `1px solid ${
                  outcome.copiedCount > 0
                    ? "rgba(86, 199, 160, 0.35)"
                    : "rgba(234, 179, 8, 0.35)"
                }`,
                color: outcome.copiedCount > 0 ? "#56c7a0" : "#fde047",
                marginBottom: "20px",
                fontSize: "14px",
                fontWeight: "600",
              }}
            >
              {outcome.message}
            </div>

            {outcome.copied && outcome.copied.length > 0 ? (
              <div style={{ marginBottom: "20px" }}>
                <h4
                  style={{
                    margin: "0 0 10px",
                    fontSize: "12px",
                    letterSpacing: "1px",
                    textTransform: "uppercase",
                    color: "var(--ui-soft, #b9c1c1)",
                  }}
                >
                  Copied as Draft ({outcome.copiedCount}):
                </h4>
                <div
                  style={{
                    maxHeight: "160px",
                    overflowY: "auto",
                    padding: "10px 14px",
                    background: "var(--ui-panel, #191b1c)",
                    border: "1px solid var(--ui-line, rgba(255, 255, 255, 0.1))",
                    borderRadius: "10px",
                  }}
                >
                  {outcome.copied.map((item) => (
                    <div
                      key={item.id}
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        padding: "6px 0",
                        fontSize: "13px",
                        borderBottom:
                          "1px solid var(--ui-line, rgba(255, 255, 255, 0.06))",
                      }}
                    >
                      <span style={{ color: "var(--ui-text, #f2f6f6)" }}>
                        <strong style={{ color: "var(--ui-accent, #28bdd2)" }}>
                          {item.courseCode}
                        </strong>{" "}
                        - {item.courseName}
                      </span>
                      {item.conflictFlags && item.conflictFlags.length > 0 ? (
                        <span
                          style={{
                            fontSize: "11px",
                            fontWeight: "700",
                            color: "#f59e0b",
                            background: "rgba(245, 158, 11, 0.15)",
                            padding: "3px 8px",
                            borderRadius: "6px",
                            border: "1px solid rgba(245, 158, 11, 0.3)",
                          }}
                        >
                          {item.conflictFlags.join(", ")}
                        </span>
                      ) : (
                        <span
                          style={{
                            fontSize: "11px",
                            fontWeight: "700",
                            color: "#56c7a0",
                            background: "rgba(86, 199, 160, 0.12)",
                            padding: "3px 8px",
                            borderRadius: "6px",
                            border: "1px solid rgba(86, 199, 160, 0.25)",
                          }}
                        >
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
                <h4
                  style={{
                    margin: "0 0 10px",
                    fontSize: "12px",
                    letterSpacing: "1px",
                    textTransform: "uppercase",
                    color: "var(--ui-soft, #b9c1c1)",
                  }}
                >
                  Skipped Offerings ({outcome.skippedCount}):
                </h4>
                <div
                  style={{
                    maxHeight: "160px",
                    overflowY: "auto",
                    padding: "10px 14px",
                    background: "rgba(234, 179, 8, 0.05)",
                    border: "1px solid rgba(234, 179, 8, 0.2)",
                    borderRadius: "10px",
                  }}
                >
                  {outcome.skipped.map((item, idx) => (
                    <div
                      key={idx}
                      style={{
                        padding: "6px 0",
                        fontSize: "12px",
                        color: "#fef08a",
                        borderBottom: "1px solid rgba(234, 179, 8, 0.1)",
                      }}
                    >
                      <strong style={{ color: "#fff" }}>
                        {item.courseCode}
                      </strong>
                      : {item.reason}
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
                  Source Academic Term <span style={{ color: "#ef4444" }}>*</span>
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
                  Target Academic Term <span style={{ color: "#ef4444" }}>*</span>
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
