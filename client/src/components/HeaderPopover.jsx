import { useEffect, useId, useRef, useState } from "react";

// Hover is a shortcut. Click, Enter and ArrowDown provide the same content.
export default function HeaderPopover({ label, trigger, children, className = "", onOpen, hover = true, keepMounted = false }) {
  const [open, setOpen] = useState(false);
  const pinned = useRef(false);
  const timer = useRef(null);
  const root = useRef(null);
  const button = useRef(null);
  const id = useId();
  const show = () => { if (open) return; document.dispatchEvent(new CustomEvent("guc:header-popover", { detail: id })); setOpen(true); onOpen?.(); };
  const close = () => { clearTimeout(timer.current); pinned.current = false; setOpen(false); };
  useEffect(() => {
    const outside = (event) => {
      if (!root.current?.contains(event.target)) { clearTimeout(timer.current); pinned.current = false; setOpen(false); }
    };
    const openedOther = (event) => { if (event.detail !== id) { clearTimeout(timer.current); pinned.current = false; setOpen(false); } };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("guc:header-popover", openedOther);
    return () => { clearTimeout(timer.current); document.removeEventListener("pointerdown", outside); document.removeEventListener("guc:header-popover", openedOther); };
  }, [id]);
  return <div ref={root} className={`header-popover ${className}${open ? " is-open" : ""}`}
    onPointerEnter={(event) => { if (!hover || event.pointerType !== "mouse") return; clearTimeout(timer.current); timer.current = setTimeout(show, 180); }}
    onPointerLeave={() => { clearTimeout(timer.current); if (!pinned.current && !root.current?.contains(document.activeElement)) timer.current = setTimeout(close, 180); }}
    onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) close(); }}
    onKeyDown={(event) => {
      if (event.key === "Escape") { event.preventDefault(); close(); button.current?.focus(); }
      if (event.key === "ArrowDown" && event.target === button.current) { event.preventDefault(); pinned.current = true; show(); requestAnimationFrame(() => root.current?.querySelector(".header-popover-panel a, .header-popover-panel button")?.focus()); }
    }}>
    <button ref={button} type="button" className="header-popover-trigger" aria-label={label} aria-expanded={open} aria-controls={id}
      onClick={() => { clearTimeout(timer.current); if (pinned.current) close(); else { pinned.current = true; show(); } }}>{trigger}</button>
    {(open || keepMounted) && <div className="header-popover-panel" id={id} hidden={!open} onClick={(event) => { if (event.target.closest("a[href]")) close(); }}>{children}</div>}
  </div>;
}
