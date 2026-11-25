import { useId, useRef, useState } from "react";
import "./datePicker.css";

const dateValue = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
const parseDate = (value) => value ? new Date(`${value}T12:00:00`) : new Date();

export default function DatePicker({ id, name, value, onChange, label, required = false, disabled = false }) {
  const [invalid, setInvalid] = useState(false);
  const uid = useId().replaceAll(":", "");
  const anchor = `--date-${uid}`;
  const popupRef = useRef(null);
  const triggerRef = useRef(null);
  const inputRef = useRef(null);
  const [month, setMonth] = useState(() => parseDate(value));
  const today = dateValue(new Date());
  const first = new Date(month.getFullYear(), month.getMonth(), 1, 12);
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const heading = month.toLocaleDateString("en-GB", { month: "long", year: "numeric" });
  const pick = (next) => {
    onChange({ target: { name, value: next } });
    popupRef.current.hidePopover();
    inputRef.current.focus();
  };
  const focusDate = (next) => {
    setMonth(next);
    window.requestAnimationFrame(() => popupRef.current?.querySelector(`[data-date="${dateValue(next)}"]`)?.focus());
  };
  return <div className="rounded-date-picker">
    <div className="rounded-date-trigger" style={{ anchorName: anchor }} data-invalid={required && invalid && !value}>
      <input ref={inputRef} id={id} type="date" className="rounded-date-input" name={name} value={value || ""}
        required={required} disabled={disabled} onChange={onChange} aria-label={label}
        aria-invalid={required && invalid && !value || undefined}
        style={{ width: "100%", minWidth: 0, height: "auto", minHeight: 0, margin: 0, padding: 0, border: 0, borderRadius: 0, outline: "none", boxShadow: "none", background: "transparent", font: "inherit", color: "inherit" }}
        onInvalid={(event) => { event.preventDefault(); setInvalid(true); inputRef.current?.focus(); }}
        onKeyDown={(event) => {
          if (event.altKey && event.key === "ArrowDown") { event.preventDefault(); triggerRef.current?.click(); }
        }} />
    <button ref={triggerRef} type="button" className="rounded-date-calendar-button" disabled={disabled}
      aria-label={`Open ${label} calendar`} aria-haspopup="dialog" popoverTarget={`calendar-${uid}`}
      onClick={() => {
        setMonth(parseDate(value));
        window.requestAnimationFrame(() => popupRef.current?.querySelector(`[data-date="${value || today}"]`)?.focus());
      }}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="3.5" y="5" width="17" height="16" rx="3" />
        <path d="M8 3v4m8-4v4M3.5 10h17" />
      </svg>
    </button>
    </div>
    <div ref={popupRef} id={`calendar-${uid}`} popover="auto" role="dialog" aria-label={`${label} calendar`}
      className="rounded-calendar" style={{ positionAnchor: anchor }}>
      <div className="rounded-calendar-heading">
        <button type="button" aria-label="Previous month" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1, 12))}>‹</button>
        <strong aria-live="polite">{heading}</strong>
        <button type="button" aria-label="Next month" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1, 12))}>›</button>
      </div>
      <div className="rounded-calendar-days">
        {["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map((day) => <span className="rounded-calendar-weekday" key={day} aria-hidden="true">{day}</span>)}
        {Array.from({ length: first.getDay() }, (_, index) => <span key={`empty-${index}`} aria-hidden="true" />)}
        {Array.from({ length: days }, (_, index) => {
          const date = new Date(month.getFullYear(), month.getMonth(), index + 1, 12);
          const key = dateValue(date);
          return <button type="button" key={key} data-date={key} data-selected={key === value} data-today={key === today}
            aria-label={date.toLocaleDateString("en-GB", { dateStyle: "full" })} aria-pressed={key === value}
            onClick={() => pick(key)} onKeyDown={(event) => {
              const offsets = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7, Home: -date.getDay(), End: 6 - date.getDay() };
              if (event.key in offsets) {
                event.preventDefault();
                const next = new Date(date); next.setDate(date.getDate() + offsets[event.key]); focusDate(next);
              }
              if (event.key === "Escape") { popupRef.current.hidePopover(); triggerRef.current.focus(); }
            }}>{index + 1}</button>;
        })}
      </div>
      <div className="rounded-calendar-footer">
        <button type="button" onClick={() => pick("")}>Clear</button>
        <button type="button" onClick={() => pick(today)}>Today</button>
      </div>
    </div>
  </div>;
}
