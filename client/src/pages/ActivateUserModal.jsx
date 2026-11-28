import { useEffect, useRef, useState } from "react";
import { lookupUserByEmail, updateAccountStatus } from "../api/coordinatorApi";
import { operationToast } from "../utils/operationToast";

export default function ActivateUserModal({ onClose }) {
  const dialogRef = useRef(null);
  const [email, setEmail] = useState("");
  const [account, setAccount] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const dialog = dialogRef.current;
    dialog.showModal();
    dialog.querySelector("input")?.focus();
    return () => dialog.close();
  }, []);

  const deactivating = account?.accountStatus === "ACTIVE";
  const actionLabel = deactivating ? "Deactivate user" : "Activate user";

  const submit = async (event) => {
    event.preventDefault();
    if (busy || !email.trim()) return;
    setBusy(true);
    setError("");
    try {
      if (!account) {
        const response = await lookupUserByEmail(email.trim().toLowerCase());
        setAccount(response.data.user);
      } else {
        await updateAccountStatus(account._id, deactivating ? "INACTIVE" : "ACTIVE");
        operationToast.success({ title: deactivating ? "Account deactivated" : "Account activated", description: `${account.fullName}'s account is now ${deactivating ? "inactive" : "active"}.` });
        onClose();
      }
    } catch (failure) {
      setError(failure.response?.data?.message || "Unable to complete this action. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <dialog ref={dialogRef} className="modal-content activate-user-dialog" aria-labelledby="activate-user-title" aria-describedby="activate-user-description"
      onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }}>
      <div className="activate-user-heading">
        <h2 id="activate-user-title" className="modal-title">Activate or deactivate user</h2>
        <button type="button" className="close-icon-btn" aria-label="Close account status modal" disabled={busy} onClick={onClose}>&times;</button>
      </div>
      <p id="activate-user-description" className="modal-description">Enter the GUC email used to log in to activate or deactivate the account.</p>
      <form onSubmit={submit} aria-busy={busy}>
        <label htmlFor="activation-email">GUC email</label>
        <input id="activation-email" type="email" autoComplete="email" placeholder="name@guc.edu.eg" autoFocus required value={email} disabled={busy}
          onChange={(event) => { setEmail(event.target.value); setAccount(null); setError(""); }} />
        {account && <section className="activate-user-preview" aria-label="Matching account" aria-live="polite">
          <strong>{account.fullName}</strong>
          <p>{account.email}</p>
          <p>{account.role.replaceAll("_", " ")} | {account.accountStatus === "ACTIVE" ? "Active" : "Inactive"}</p>
          {deactivating && <p>Deactivating this account prevents login. Academic, scheduling, and audit history will be retained.</p>}
        </section>}
        {error && <p role="alert">{error}</p>}
        <div className="modal-footer">
          <button type="submit" className="primary-button action-text-button" disabled={busy || !email.trim()}>
            {busy ? (account ? (deactivating ? "Deactivating..." : "Activating...") : "Finding user...") : (account ? actionLabel : "Find user")}
          </button>
        </div>
      </form>
    </dialog>
  );
}
