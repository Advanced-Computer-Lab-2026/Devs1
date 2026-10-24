import { useEffect, useRef } from "react";
import UiIcon from "./UiIcon";

// Native disclosure supports keyboard and touch without trapping focus or
// interfering with a parent's existing search/filter form submission.
export default function FilterPanel({ children, activeCount = 0, onReset, onApply, applyLabel = "Apply filters", label = "Filters" }) {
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
    <details className="filter-panel" ref={disclosure} onKeyDown={(event) => {
      if (event.key === "Escape") {
        disclosure.current.open = false;
        disclosure.current.querySelector("summary").focus();
      }
    }}>
      <summary className="filter-trigger"><UiIcon name="filter" size={18} />{label}{activeCount > 0 && <span className="filter-count" aria-label={`${activeCount} active filters`}>{activeCount}</span>}<span className="filter-caret" aria-hidden="true">⌄</span></summary>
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
