import { cloneElement, useId, useRef, useState } from "react";
import "./tableSearch.css";

// Presentation only: the caller owns the value, matching rules and submission.
export default function TableSearch({ children, label = "Search records", onSubmit, onClear }) {
  const [open, setOpen] = useState(false);
  const generatedId = useId();
  const root = useRef(null);
  const toggle = useRef(null);
  const id = children.props.id || generatedId;
  const Wrapper = onSubmit ? "form" : "div";
  const close = () => { setOpen(false); toggle.current?.focus(); };
  return <Wrapper ref={root} className={`table-header-search${open ? " is-open" : ""}`} onSubmit={onSubmit}
    onKeyDown={event => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(); } }}>
    <div className="table-header-search-field" inert={!open}>
      {cloneElement(children, {
        id,
        "aria-label": children.props["aria-label"] || label,
      })}
    </div>
    {open && onClear && children.props.value && <button className="table-search-action" type="button" aria-label={`Clear ${label.toLowerCase()}`} title="Clear search" onClick={onClear}>×</button>}
    {open && onSubmit && <button className="table-search-action" type="submit" aria-label="Apply search" title="Apply search"><span aria-hidden="true">↵</span></button>}
    <button ref={toggle} type="button" className="table-search-toggle" data-active={Boolean(String(children.props.value || "").trim())}
      aria-label={open ? `Close ${label.toLowerCase()}` : label} title={open ? "Close search" : label}
      aria-expanded={open} aria-controls={id} onClick={() => {
        setOpen(!open);
        if (!open) window.requestAnimationFrame(() => root.current?.querySelector("input")?.focus());
      }}>
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></svg>
    </button>
  </Wrapper>;
}
