import { useState } from "react";
import TimeInput from "./TimeInput";

// Emits the same local YYYY-MM-DDTHH:mm value as the previous native input.
export default function DateTimeInput({ id, name, value = "", onChange, required, disabled }) {
  const [pendingTime, setPendingTime] = useState("00:00");
  const [date = "", time = pendingTime] = value.split("T");
  const label = name.replace(/([A-Z])/g, " $1").trim();
  const update = (nextDate, nextTime) => onChange({ target: { name, value: nextDate ? `${nextDate}T${nextTime}` : "" } });
  return (
    <div className="date-time-input-12">
      <input type="date" id={id} name={`${name}-date`} value={date} required={required} disabled={disabled}
        onChange={(event) => update(event.target.value, time)} />
      <TimeInput value={time} label={label} required={required} disabled={disabled}
        onChange={(event) => { setPendingTime(event.target.value); update(date, event.target.value); }} />
    </div>
  );
}
