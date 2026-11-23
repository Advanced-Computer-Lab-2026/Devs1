import { createContext, useCallback, useContext, useId, useLayoutEffect, useRef } from "react";

const DialogCloseContext = createContext(null);

function sourceFrame(dialog, source) {
  if (!source?.isConnected) return { transform: "scale(.96)", opacity: 0, borderRadius: "24px" };
  const from = source.getBoundingClientRect();
  const to = dialog.getBoundingClientRect();
  if (!from.width || !from.height || !to.width || !to.height) return { transform: "scale(.96)", opacity: 0 };
  return {
    transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width}, ${from.height / to.height})`,
    borderRadius: getComputedStyle(source).borderRadius,
    opacity: .35,
  };
}

export function SwapDialogCloseButton({ onClose }) {
  const closeDialog = useContext(DialogCloseContext);
  return <button className="swap-icon-button" type="button" aria-label="Close modal" onClick={closeDialog || onClose} autoFocus>
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
  </button>;
}

export default function SwapDialog({ title, subtitle, caption, large = false, headerless = false, courseDetails = false, className = "", sourceElement, onClose, children }) {
  const dialogRef = useRef(null);
  const animationRef = useRef(null);
  const closingRef = useRef(false);
  const headingId = useId();
  const closeDialog = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    const dialog = dialogRef.current;
    if (!dialog || large || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      onClose();
      return;
    }
    // Continue from the visible position if opening was interrupted.
    const style = getComputedStyle(dialog);
    const current = { transform: style.transform, opacity: style.opacity, borderRadius: style.borderRadius };
    animationRef.current?.cancel();
    const target = sourceFrame(dialog, sourceElement);
    dialog.dataset.closing = "true";
    const animation = dialog.animate([current, target], { duration: 280, easing: "cubic-bezier(.4,0,.2,1)", fill: "both" });
    animationRef.current = animation;
    animation.onfinish = onClose;
  }, [large, onClose, sourceElement]);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    const previousFocus = document.activeElement;
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    closingRef.current = false;
    delete dialog.dataset.closing;
    dialog.showModal();
    if (!large && !media.matches) {
      animationRef.current = dialog.animate([
        sourceFrame(dialog, sourceElement),
        { transform: "translate(0, 0) scale(1)", opacity: 1, borderRadius: getComputedStyle(dialog).borderRadius },
      ], { duration: 380, easing: "cubic-bezier(.2,.8,.2,1)" });
    }
    const onMotionChange = () => {
      if (!media.matches) return;
      if (closingRef.current) animationRef.current?.finish();
      else {
        animationRef.current?.cancel();
      }
    };
    media.addEventListener("change", onMotionChange);
    return () => {
      media.removeEventListener("change", onMotionChange);
      if (animationRef.current) {
        animationRef.current.onfinish = null;
        animationRef.current.cancel();
      }
      dialog.close();
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus({ preventScroll: true });
    };
  }, [large, sourceElement]);

  return (
    <DialogCloseContext.Provider value={closeDialog}>
    <dialog ref={dialogRef} className={`swap-workspace schedule-workspace schedule-student-dashboard swap-dialog${large ? " is-expanded" : ""}${headerless ? " is-headerless" : ""}${courseDetails ? " is-course-details" : ""} ${className}`}
      aria-labelledby={headerless ? undefined : headingId} aria-label={headerless ? title : undefined} onCancel={(event) => { event.preventDefault(); closeDialog(); }}
      onClick={(event) => { if (event.target === event.currentTarget) {
        const bounds = event.currentTarget.getBoundingClientRect();
        if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) closeDialog();
      } }}>
      {!headerless && <header className="swap-dialog-heading">
        <div className="swap-dialog-title-stack">
          <div className="swap-dialog-title-group">
            <h2 id={headingId}>{title}</h2>
            {subtitle && <p className="swap-dialog-subtitle" title={subtitle}>{subtitle}</p>}
          </div>
          {caption && <p className="swap-course-credit">{caption}</p>}
        </div>
        <SwapDialogCloseButton onClose={onClose} />
      </header>}
      <div className="swap-dialog-body directory-scrollbar">{children}</div>
    </dialog>
    </DialogCloseContext.Provider>
  );
}
