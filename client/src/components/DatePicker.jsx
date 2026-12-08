import { useId, useLayoutEffect, useRef, useState } from "react";
import { formatDate, parseDisplayDate } from "../utils/dateFormat";
import "./datePicker.css";

const dateValue = (date) => `${String(date.getFullYear()).padStart(4, "0")}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
const calendarDate = (month, monthOffset, day) => {
  const date = new Date(month);
  date.setHours(12, 0, 0, 0);
  date.setFullYear(month.getFullYear(), month.getMonth() + monthOffset, day);
  return date;
};
const parseDate = (value) => {
  const date = new Date(`${value}T12:00:00`);
  return Number.isFinite(date.getTime()) ? date : new Date();
};

export default function DatePicker({ id, name, value = "", onChange, label, min, max, required = false, disabled = false, hideRequiredMessage = false, iconOnly = false }) {
  const [draft, setDraft] = useState(null);
  const [showError, setShowError] = useState(false);
  const uid = useId().replaceAll(":", "");
  const anchor = `--date-${uid}`;
  const popupRef = useRef(null);
  const triggerRef = useRef(null);
  const inputRef = useRef(null);
  const [month, setMonth] = useState(() => parseDate(value));
  const display = draft?.value === value ? draft.text : formatDate(value, { fallback: "" });
  const selectedDate = parseDisplayDate(display);
  const withinRange = (date) => !(min && date < min) && !(max && date > max);
  const error = display && !selectedDate ? "Enter a valid date in dd/mm/yyyy format."
    : selectedDate && min && selectedDate < min ? `Enter a date on or after ${formatDate(min)}.`
    : selectedDate && max && selectedDate > max ? `Enter a date on or before ${formatDate(max)}.`
    : required && !display ? "Enter a date in dd/mm/yyyy format." : "";
  const visibleError = showError && error;
  const showErrorMessage = Boolean(visibleError && (!hideRequiredMessage || display));
  useLayoutEffect(() => {
    inputRef.current?.setCustomValidity(error);
  }, [error]);
  const today = dateValue(new Date());
  const first = calendarDate(month, 0, 1);
  const days = calendarDate(month, 1, 0).getDate();
  const heading = month.toLocaleDateString("en-GB", { month: "long", year: "numeric" });
  const pick = (next) => {
    setDraft(null);
    setShowError(false);
    onChange({ target: { name, value: next } });
    popupRef.current.hidePopover();
    (iconOnly ? triggerRef : inputRef).current?.focus();
  };
  const focusDate = (next) => {
    if (!withinRange(dateValue(next))) return;
    setMonth(next);
    window.requestAnimationFrame(() => popupRef.current?.querySelector(`[data-date="${dateValue(next)}"]`)?.focus());
  };
  return <div className={`rounded-date-picker${iconOnly ? " is-icon-only" : ""}`}>
    <div className="rounded-date-trigger" style={{ anchorName: anchor }} data-invalid={Boolean(visibleError)}>
      {!iconOnly && <input ref={inputRef} id={id} type="text" className="rounded-date-input" name={name} value={display}
        placeholder="dd/mm/yyyy" maxLength={10} autoComplete="off" spellCheck={false}
        required={required} disabled={disabled} aria-label={label}
        aria-invalid={Boolean(visibleError) || undefined} aria-describedby={showErrorMessage ? `date-error-${uid}` : undefined}
        onChange={(event) => {
          const text = event.target.value;
          const next = parseDisplayDate(text);
          if (!text || (next && withinRange(next))) {
            setDraft(null);
            setShowError(false);
            onChange({ target: { name, value: next } });
          } else {
            setDraft({ value, text });
            setShowError(text.length === 10);
          }
        }}
        onBlur={() => setShowError(shown => shown || Boolean(display))}
        style={{ width: "100%", minWidth: 0, height: "auto", minHeight: 0, margin: 0, padding: 0, border: 0, borderRadius: 0, outline: "none", boxShadow: "none", background: "transparent", font: "inherit", color: "inherit" }}
        onInvalid={(event) => { event.preventDefault(); setShowError(true); inputRef.current?.focus(); }}
        onKeyDown={(event) => {
          if (event.altKey && event.key === "ArrowDown") { event.preventDefault(); triggerRef.current?.click(); }
        }} />}
    <button ref={triggerRef} type="button" className="rounded-date-calendar-button" disabled={disabled}
      aria-label={`Open ${label} calendar`} aria-haspopup="dialog" popoverTarget={`calendar-${uid}`}
      title={iconOnly ? `${label}: ${formatDate(value)}` : undefined}
      onClick={() => {
        const preferredDate = value || today;
        const initialMonth = parseDate(min && preferredDate < min ? min : max && preferredDate > max ? max : preferredDate);
        setMonth(initialMonth);
        window.requestAnimationFrame(() => popupRef.current?.querySelector(`[data-date="${dateValue(initialMonth)}"]`)?.focus());
      }}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="3.5" y="5" width="17" height="16" rx="3" />
        <path d="M8 3v4m8-4v4M3.5 10h17" />
      </svg>
    </button>
    </div>
    {showErrorMessage && <span className="rounded-date-error" id={`date-error-${uid}`} role="alert">{error}</span>}
    <div ref={popupRef} id={`calendar-${uid}`} popover="auto" role="dialog" aria-label={`${label} calendar`}
      className={`rounded-calendar${iconOnly ? " rounded-calendar-icon-picker" : ""}`} style={{ positionAnchor: anchor }}>
      <div className="rounded-calendar-heading">
        <button type="button" aria-label="Previous month" onClick={() => setMonth(calendarDate(month, -1, 1))}>‹</button>
        <strong aria-live="polite">{heading}</strong>
        <button type="button" aria-label="Next month" onClick={() => setMonth(calendarDate(month, 1, 1))}>›</button>
      </div>
      <div className="rounded-calendar-days">
        {["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map((day) => <span className="rounded-calendar-weekday" key={day} aria-hidden="true">{day}</span>)}
        {Array.from({ length: first.getDay() }, (_, index) => <span key={`empty-${index}`} aria-hidden="true" />)}
        {Array.from({ length: days }, (_, index) => {
          const date = calendarDate(month, 0, index + 1);
          const key = dateValue(date);
          return <button type="button" key={key} data-date={key} data-selected={key === value} data-today={key === today}
            aria-label={formatDate(key)} aria-pressed={key === value} disabled={!withinRange(key)}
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
        <button type="button" disabled={!withinRange(today)} onClick={() => pick(today)}>Today</button>
      </div>
    </div>
  </div>;
}
