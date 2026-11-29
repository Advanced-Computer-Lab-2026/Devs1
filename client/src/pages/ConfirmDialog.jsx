import { useEffect } from "react";

// Confirmation popup for destructive actions, styled by the shared .modal-* rules in App.css.
export default function ConfirmDialog({
  isOpen,
  title,
  description,
  confirmLabel = "Delete",
  busyLabel = "Deleting...",
  busy = false,
  error = "",
  onConfirm,
  onCancel,
}) {
  useEffect(() => {
    if (!isOpen) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === "Escape" && !busy) onCancel();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, busy, onCancel]);

  if (!isOpen) return null;

  return (
    <div className="modal-overlay" onClick={busy ? undefined : onCancel}>
      <div
        className="modal-content"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-dialog-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="modal-header-row">
          <div className="modal-icon-badge" aria-hidden="true">!</div>
          <h3 className="modal-title" id="confirm-dialog-title">{title}</h3>
        </div>
        <p className="modal-description">{description}</p>
        {error ? <p className="confirmation-error" role="alert">{error}</p> : null}
        <div className="modal-footer">
          <button className="ghost-button" type="button" onClick={onCancel} disabled={busy}>
            Cancel
          </button>
          <button
            className="primary-button modal-close-btn danger-confirm-button action-text-button"
            type="button"
            onClick={onConfirm}
            disabled={busy}
          >
            {busy ? busyLabel : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
