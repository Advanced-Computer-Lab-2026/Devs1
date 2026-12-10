import { useEffect, useLayoutEffect, useRef, useState } from "react";
import "./editableTimeInput.css";

const pad = (value) => String(value).padStart(2, "0");
const HOURS = Array.from({ length: 12 }, (_, index) => index + 1);
const MINUTES = Array.from({ length: 60 }, (_, index) => index);
const OPTIONAL_HOURS = [null, ...HOURS];
const ROW_HEIGHT = 24;
const timeParts = value => {
  const [hours, minute] = (value || "00:00").split(":").map(Number);
  return { hour: hours % 12 || 12, minute, period: hours >= 12 ? "PM" : "AM" };
};

export function NumberWheel({ values, value, onChange, label, disabled, readOnly = false, wrap = true, padded = true, id, maxDigits = 2, describedBy, invalid, maxValue }) {
  const scrollRef = useRef(null);
  const inputRef = useRef(null);
  const timerRef = useRef(null);
  const automaticRef = useRef(false);
  const mountedRef = useRef(false);
  const animationRef = useRef(null);
  const [draft, setDraft] = useState(null);
  const index = values.indexOf(value);
  const numericValues = values.filter(number => number !== null);
  const maximum = Math.min(numericValues.at(-1), maxValue ?? Infinity);
  const locked = disabled || readOnly;
  const lastAllowedIndex = maxValue === undefined ? values.length - 1 : Math.max(0, values.findLastIndex(number => number === null || number <= maximum));
  useLayoutEffect(() => {
    const element = scrollRef.current;
    const top = index * ROW_HEIGHT;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.clearTimeout(timerRef.current);
    if (Math.abs(element.scrollTop - top) > 1) {
      automaticRef.current = true;
      if (readOnly && mountedRef.current && !reducedMotion) {
        const from = element.scrollTop, started = performance.now();
        element.scrollTo({ top: from, behavior: "instant" });
        const animate = time => {
          const fraction = Math.min(1, (time - started) / 320);
          element.scrollTo({ top: from + (top - from) * (1 - (1 - fraction) ** 3), behavior: "instant" });
          if (fraction < 1) animationRef.current = window.requestAnimationFrame(animate);
        };
        animationRef.current = window.requestAnimationFrame(animate);
      } else element.scrollTo({ top, behavior: mountedRef.current && !reducedMotion ? "smooth" : "instant" });
    }
    mountedRef.current = true;
    return () => window.cancelAnimationFrame(animationRef.current);
  }, [index, readOnly]);
  useEffect(() => () => window.clearTimeout(timerRef.current), []);
  const format = (number) => number === null ? "N/A" : padded ? pad(number) : String(number);
  const step = (delta) => {
    if (locked) return;
    if (maxValue !== undefined && delta > 0 && value !== null && value >= maximum) return;
    const nextIndex = wrap ? (index + delta + values.length) % values.length : Math.max(0, Math.min(values.length - 1, index + delta));
    onChange(values[Math.min(lastAllowedIndex, nextIndex)]);
  };
  const edit = () => {
    setDraft(value === null ? "" : format(value));
    window.requestAnimationFrame(() => { inputRef.current?.focus(); inputRef.current?.select(); });
  };
  const commit = () => {
    if (!locked && draft?.trim()) onChange(Math.max(numericValues[0], Math.min(maximum, Number(draft))));
    else if (!locked && values.includes(null)) onChange(null);
    setDraft(null);
  };
  return <div className="time-wheel" aria-disabled={disabled}>
    <button type="button" className="time-wheel-arrow" disabled={locked || (!wrap && index === values.length - 1) || (maxValue !== undefined && value !== null && value >= maximum)} aria-label={`Increase ${label}`}
      onClick={() => step(1)}><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="m6 15 6-6 6 6" /></svg></button>
    <div className="time-wheel-window">
      <div className="time-wheel-selection" aria-hidden="true" />
      <div ref={scrollRef} id={id} className="time-wheel-scroll" role="spinbutton" tabIndex={disabled ? -1 : 0}
        aria-label={label} aria-valuemin={numericValues[0]} aria-valuemax={maximum} aria-valuenow={value ?? undefined} aria-valuetext={value === null ? "N/A" : undefined}
        aria-describedby={describedBy} aria-invalid={invalid} aria-readonly={readOnly || undefined}
        aria-disabled={disabled} onPointerDown={() => { automaticRef.current = false; }}
        onWheel={() => { automaticRef.current = false; }}
        onScroll={() => {
          if (readOnly) return;
          window.clearTimeout(timerRef.current);
          timerRef.current = window.setTimeout(() => {
            if (!scrollRef.current) return;
            if (automaticRef.current) { automaticRef.current = false; return; }
            const requested = Math.max(0, Math.min(values.length - 1, Math.round(scrollRef.current.scrollTop / ROW_HEIGHT)));
            const selected = Math.min(lastAllowedIndex, requested);
            if (selected !== requested) {
              automaticRef.current = true;
              scrollRef.current.scrollTo({ top: selected * ROW_HEIGHT, behavior: "instant" });
            }
            if (!locked) onChange(values[selected]);
          }, 140);
        }}
        onKeyDown={(event) => {
          if (disabled) return;
          if (readOnly) {
            if (["ArrowUp", "ArrowDown", "Enter", " "].includes(event.key) || /^\d$/.test(event.key)) event.preventDefault();
            return;
          }
          if (["ArrowUp", "ArrowDown"].includes(event.key)) { event.preventDefault(); step(event.key === "ArrowUp" ? 1 : -1); }
          else if (event.key === "Enter" || event.key === " ") { event.preventDefault(); edit(); }
          else if (/^\d$/.test(event.key)) { event.preventDefault(); setDraft(event.key); window.requestAnimationFrame(() => inputRef.current?.focus()); }
        }}>
        {values.map((number) => <div key={number} className={`time-wheel-value${number === value ? " is-selected" : ""}${number !== null && number > maximum ? " is-unavailable" : ""}`}
          aria-hidden="true" onClick={() => { if (!locked) { if (number === value) edit(); else if (number === null || number <= maximum) onChange(number); } }}>{format(number)}</div>)}
      </div>
      {draft !== null && <input ref={inputRef} className="time-wheel-edit" type="text" inputMode="numeric" maxLength={maxDigits}
        aria-label={`Type ${label}`} value={draft} onChange={(event) => setDraft(event.target.value.replace(/\D/g, "").slice(0, maxDigits))}
        onBlur={commit} onKeyDown={(event) => {
          if (event.key === "Enter") { event.preventDefault(); inputRef.current.blur(); }
          if (event.key === "Escape") { setDraft(null); scrollRef.current?.focus(); }
        }} />}
    </div>
    <button type="button" className="time-wheel-arrow" disabled={locked || (!wrap && index === 0)} aria-label={`Decrease ${label}`}
      onClick={() => step(-1)}><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg></button>
  </div>;
}

export default function EditableTimeInput({ value = "00:00", onChange, disabled = false, readOnly = false, label = "Time", minuteStep = 1, allowNA = false }) {
  const [draftParts, setDraftParts] = useState(() => ({ source: value, ...timeParts(value), ...(allowNA && value === null ? { hour: null, minute: null } : {}) }));
  const minutes = minuteStep === 1 ? MINUTES : MINUTES.filter(minute => minute % minuteStep === 0);
  const minuteValues = allowNA ? [null, ...minutes] : minutes;
  const { hour, minute, period } = allowNA && value === null
    ? draftParts.source === value ? draftParts : { hour: null, minute: null, period: "AM" }
    : timeParts(value);
  const update = (nextHour, nextMinute, nextPeriod = period) => {
    if (disabled || readOnly) return;
    const h = nextHour % 12 + (nextPeriod === "PM" ? 12 : 0);
    const nextValue = nextHour === null || nextMinute === null ? null : `${pad(h)}:${pad(nextMinute)}`;
    setDraftParts({ source: nextValue, hour: nextHour, minute: nextMinute, period: nextPeriod });
    onChange({ target: { value: nextValue } });
  };
  return <div className="editable-time-input" role="group" aria-label={label}>
    <NumberWheel values={allowNA ? OPTIONAL_HOURS : HOURS} value={hour} label={`${label} hour`} disabled={disabled} readOnly={readOnly} onChange={(next) => update(next, minute)} />
    <span className="editable-time-separator" aria-hidden="true">:</span>
    <NumberWheel values={minuteValues} value={minute} label={`${label} minute`} disabled={disabled} readOnly={readOnly}
      onChange={(next) => update(hour, next === null ? null : Math.min(minutes.at(-1), Math.round(next / minuteStep) * minuteStep))} />
    <button type="button" className="editable-time-period" disabled={disabled || readOnly}
      aria-label={readOnly ? `${label}: ${period}` : `${label}: ${period}, switch to ${period === "AM" ? "PM" : "AM"}`}
      onClick={() => update(hour, minute, period === "AM" ? "PM" : "AM")}>{period}</button>
  </div>;
}
