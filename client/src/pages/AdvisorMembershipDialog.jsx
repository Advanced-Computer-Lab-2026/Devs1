import { useEffect, useRef } from "react";
import "./advisorMembershipDialog.css";

export default function AdvisorMembershipDialog({ children, onClose }) {
  const dialogRef = useRef(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    dialog.showModal();
    dialog.querySelector("input")?.focus();
    return () => { if (dialog.open) dialog.close(); };
  }, []);
  return <dialog ref={dialogRef} className="advisor-membership-dialog" aria-labelledby="advisor-membership-heading"
    onClose={() => { if (!dialogRef.current.open) onClose(); }}
    onClick={(event) => {
      if (event.target !== event.currentTarget) return;
      const bounds = event.currentTarget.getBoundingClientRect();
      if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) event.currentTarget.close();
    }}>
    <button type="button" className="advisor-membership-close" aria-label="Close advisor membership" onClick={() => dialogRef.current.close()}>×</button>
    {children}
  </dialog>;
}
