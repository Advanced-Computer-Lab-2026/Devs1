import { useLayoutEffect, useRef } from "react";
import "./coordinator.css";

export default function DashboardMenu({ label, options, selected, onSelect, disabled = false, name = "pending-work-header-menu" }) {
  const selectedLabel = options.find((option) => option.key === selected)?.label ?? label;
  const labelRef = useRef(null);

  useLayoutEffect(() => {
    const text = labelRef.current;
    const viewport = text.parentElement;
    const updateWidth = () => {
      viewport.style.inlineSize = `${text.getBoundingClientRect().width}px`;
    };

    updateWidth();
    const observer = new ResizeObserver(updateWidth);
    observer.observe(text);
    return () => observer.disconnect();
  }, []);

  return (
    <details className="pending-work-grouping" name={name}>
      <summary className="page-back-button" title={label} aria-label={`${label}: ${selectedLabel}`}
        aria-disabled={disabled || undefined} tabIndex={disabled ? -1 : 0}
        onClick={disabled ? (event) => event.preventDefault() : undefined}>
        <span className="pending-work-selection-width">
          <span className="pending-work-selection-label" ref={labelRef}>{selectedLabel}</span>
        </span>
        <span aria-hidden="true">▾</span>
      </summary>
      {!disabled && <div className="pending-work-grouping-options" role="group" aria-label={label}>
        {options.map(({ key, label: optionLabel }) => (
          <button key={key} type="button" aria-pressed={selected === key}
            className="advisor-plan-action" onClick={(event) => {
              const dropdown = event.currentTarget.closest("details");
              dropdown.open = false;
              dropdown.querySelector("summary").focus();
              onSelect(key);
            }}>
            {optionLabel}
          </button>
        ))}
      </div>}
    </details>
  );
}
