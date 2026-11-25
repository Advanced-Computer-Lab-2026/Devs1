import { useEffect, useLayoutEffect, useRef, useState } from "react";
import "./editableTimeInput.css";

const pad = (value) => String(value).padStart(2, "0");
const HOURS = Array.from({ length: 12 }, (_, index) => index + 1);
const MINUTES = Array.from({ length: 60 }, (_, index) => index);
const ROW_HEIGHT = 24;

export function NumberWheel({ values, value, onChange, label, disabled, wrap = true, padded = true, id }) {
  const scrollRef = useRef(null);
  const inputRef = useRef(null);
  const timerRef = useRef(null);
  const automaticRef = useRef(false);
  const mountedRef = useRef(false);
  const [draft, setDraft] = useState(null);
  const index = values.indexOf(value);
  useLayoutEffect(() => {
    const element = scrollRef.current;
    const top = index * ROW_HEIGHT;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.clearTimeout(timerRef.current);
    if (Math.abs(element.scrollTop - top) > 1) {
      automaticRef.current = true;
      element.scrollTo({ top, behavior: mountedRef.current && !reducedMotion ? "smooth" : "instant" });
    }
    mountedRef.current = true;
  }, [index]);
  useEffect(() => () => window.clearTimeout(timerRef.current), []);
  const format = (number) => padded ? pad(number) : String(number);
  const step = (delta) => onChange(values[wrap ? (index + delta + values.length) % values.length : Math.max(0, Math.min(values.length - 1, index + delta))]);
  const edit = () => {
    setDraft(format(value));
    window.requestAnimationFrame(() => { inputRef.current?.focus(); inputRef.current?.select(); });
  };
  const commit = () => {
    if (draft?.trim()) onChange(Math.max(values[0], Math.min(values[values.length - 1], Number(draft))));
    setDraft(null);
  };
  return <div className="time-wheel" aria-disabled={disabled}>
    <button type="button" className="time-wheel-arrow" disabled={disabled || (!wrap && index === values.length - 1)} aria-label={`Increase ${label}`}
      onClick={() => step(1)}><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="m6 15 6-6 6 6" /></svg></button>
    <div className="time-wheel-window">
      <div className="time-wheel-selection" aria-hidden="true" />
      <div ref={scrollRef} id={id} className="time-wheel-scroll" role="spinbutton" tabIndex={disabled ? -1 : 0}
        aria-label={label} aria-valuemin={values[0]} aria-valuemax={values[values.length - 1]} aria-valuenow={value}
        aria-disabled={disabled} onPointerDown={() => { automaticRef.current = false; }}
        onWheel={() => { automaticRef.current = false; }}
        onScroll={() => {
          window.clearTimeout(timerRef.current);
          timerRef.current = window.setTimeout(() => {
            if (!scrollRef.current) return;
            if (automaticRef.current) { automaticRef.current = false; return; }
            const selected = Math.max(0, Math.min(values.length - 1, Math.round(scrollRef.current.scrollTop / ROW_HEIGHT)));
            if (!disabled) onChange(values[selected]);
          }, 140);
        }}
        onKeyDown={(event) => {
          if (disabled) return;
          if (["ArrowUp", "ArrowDown"].includes(event.key)) { event.preventDefault(); step(event.key === "ArrowUp" ? 1 : -1); }
          else if (event.key === "Enter" || event.key === " ") { event.preventDefault(); edit(); }
          else if (/^\d$/.test(event.key)) { event.preventDefault(); setDraft(event.key); window.requestAnimationFrame(() => inputRef.current?.focus()); }
        }}>
        {values.map((number) => <div key={number} className={`time-wheel-value${number === value ? " is-selected" : ""}`}
          aria-hidden="true" onClick={() => { if (!disabled) { if (number === value) edit(); else onChange(number); } }}>{format(number)}</div>)}
      </div>
      {draft !== null && <input ref={inputRef} className="time-wheel-edit" type="text" inputMode="numeric" maxLength={2}
        aria-label={`Type ${label}`} value={draft} onChange={(event) => setDraft(event.target.value.replace(/\D/g, "").slice(0, 2))}
        onBlur={commit} onKeyDown={(event) => {
          if (event.key === "Enter") { event.preventDefault(); inputRef.current.blur(); }
          if (event.key === "Escape") { setDraft(null); scrollRef.current?.focus(); }
        }} />}
    </div>
    <button type="button" className="time-wheel-arrow" disabled={disabled || (!wrap && index === 0)} aria-label={`Decrease ${label}`}
      onClick={() => step(-1)}><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg></button>
  </div>;
}

export default function EditableTimeInput({ value = "00:00", onChange, disabled = false, label = "Time" }) {
  const [hours, minutes] = (value || "00:00").split(":").map(Number);
  const hour = hours % 12 || 12;
  const period = hours >= 12 ? "PM" : "AM";
  const update = (nextHour, nextMinute, nextPeriod = period) => {
    const h = nextHour % 12 + (nextPeriod === "PM" ? 12 : 0);
    onChange({ target: { value: `${pad(h)}:${pad(nextMinute)}` } });
  };
  return <div className="editable-time-input" role="group" aria-label={label}>
    <NumberWheel values={HOURS} value={hour} label={`${label} hour`} disabled={disabled} onChange={(next) => update(next, minutes)} />
    <span className="editable-time-separator" aria-hidden="true">:</span>
    <NumberWheel values={MINUTES} value={minutes} label={`${label} minute`} disabled={disabled} onChange={(next) => update(hour, next)} />
    <button type="button" className="editable-time-period" disabled={disabled}
      aria-label={`${label}: ${period}, switch to ${period === "AM" ? "PM" : "AM"}`}
      onClick={() => update(hour, minutes, period === "AM" ? "PM" : "AM")}>{period}</button>
  </div>;
}
