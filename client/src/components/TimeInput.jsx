import { useId } from "react";
import "./timeInput.css";

// Native selects keep keyboard support and expose AM/PM independently of OS locale.
export default function TimeInput({ value = "00:00", onChange, disabled, label = "Time", required = false }) {
  const id = useId();
  const [hours, minutes] = (value || "00:00").split(":").map(Number);
  const period = hours >= 12 ? "PM" : "AM";
  const hour = hours % 12 || 12;
  const update = (nextHour, nextMinute, nextPeriod) => {
    const h = Number(nextHour) % 12 + (nextPeriod === "PM" ? 12 : 0);
    onChange({ target: { value: `${String(h).padStart(2, "0")}:${String(nextMinute).padStart(2, "0")}` } });
  };
  return (
    <div className="time-input-12" role="group" aria-label={label}>
      <select id={`${id}-hour`} aria-label={`${label} hour`} value={hour} disabled={disabled} required={required}
        onChange={(event) => update(event.target.value, minutes, period)}>
        {Array.from({ length: 12 }, (_, i) => i + 1).map((h) => <option key={h} value={h}>{h}</option>)}
      </select>
      <span aria-hidden="true">:</span>
      <select aria-label={`${label} minute`} value={minutes} disabled={disabled} required={required}
        onChange={(event) => update(hour, event.target.value, period)}>
        {Array.from({ length: 60 }, (_, i) => i).map((m) => <option key={m} value={m}>{String(m).padStart(2, "0")}</option>)}
      </select>
      <select aria-label={`${label} AM or PM`} value={period} disabled={disabled} required={required}
        onChange={(event) => update(hour, minutes, event.target.value)}>
        <option value="AM">AM</option><option value="PM">PM</option>
      </select>
    </div>
  );
}
