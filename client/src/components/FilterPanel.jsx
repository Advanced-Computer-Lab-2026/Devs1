import { useEffect, useRef } from "react";
import UiIcon from "./UiIcon";
import "./filterPanel.css";

// Native disclosure supports keyboard and touch without trapping focus or
// interfering with a parent's existing search/filter form submission.
export default function FilterPanel({ children, activeCount = 0, onReset, onApply, applyLabel = "Apply filters", label = "Filters", narrow = false }) {
  const disclosure = useRef(null);
  useEffect(() => {
    const closeOutside = (event) => {
      const element = disclosure.current;
      if (element?.open && !element.contains(event.target)) element.open = false;
    };
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, []);
  return (
    <details className={`filter-panel filter-panel-compact${narrow ? " filter-panel-narrow" : ""}`} ref={disclosure} onKeyDown={(event) => {
      if (event.key === "Escape") {
        disclosure.current.open = false;
        disclosure.current.querySelector("summary").focus();
      }
    }}>
      <summary className="filter-trigger filter-trigger-icon"
        aria-label={`${label}${activeCount > 0 ? `, ${activeCount} active filter${activeCount === 1 ? "" : "s"}` : ""}`}>
        <UiIcon name="filter" size={20} />
        {activeCount > 0 && <span className="filter-count" aria-hidden="true">{activeCount}</span>}
        <span className="filter-trigger-tooltip" aria-hidden="true">{label}{activeCount > 0 ? ` · ${activeCount} active` : ""}</span>
      </summary>
      <div className="filter-popover">
        <div className="filter-popover-heading"><strong>Refine results</strong>{onReset && <button type="button" className="text-link" onClick={onReset}>Reset filters</button>}</div>
        {children}
        <div className="filter-popover-footer"><button type="button" className={onApply ? "primary-button" : "ghost-button"} onClick={() => {
          if (onApply?.() === false) return;
          if (disclosure.current) {
            disclosure.current.open = false;
            disclosure.current.querySelector("summary").focus();
          }
        }}>{onApply ? applyLabel : "Done"}</button></div>
      </div>
    </details>
  );
}
