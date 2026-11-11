import { useEffect, useRef } from "react";

const focusableSelector = 'button:not([disabled]), a[href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

// Contain keyboard focus in an open dialog and restore the triggering control.
// Escape remains owned by each dialog so a pending save can keep it disabled.
export default function useDialogFocus(isOpen = true, returnFocusRef) {
  const dialogRef = useRef(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!isOpen || !dialog) return undefined;
    const previousFocus = returnFocusRef?.current || document.activeElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const focusable = () => [...dialog.querySelectorAll(focusableSelector)].filter((element) => element.getClientRects().length > 0);
    const first = focusable()[0];
    (first || dialog).focus();
    const containFocus = (event) => {
      if (event.key !== "Tab") return;
      const candidates = focusable();
      if (!candidates.length) { event.preventDefault(); dialog.focus(); return; }
      const firstElement = candidates[0];
      const lastElement = candidates[candidates.length - 1];
      if (event.shiftKey && (document.activeElement === firstElement || document.activeElement === dialog)) { event.preventDefault(); lastElement.focus(); }
      else if (!event.shiftKey && document.activeElement === lastElement) { event.preventDefault(); firstElement.focus(); }
    };
    dialog.addEventListener("keydown", containFocus);
    return () => {
      dialog.removeEventListener("keydown", containFocus);
      document.body.style.overflow = previousOverflow;
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, [isOpen, returnFocusRef]);
  return dialogRef;
}
