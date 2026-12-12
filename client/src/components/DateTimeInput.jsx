import { useState } from "react";
import TimeInput from "./TimeInput";
import DatePicker from "./DatePicker";
import EditableTimeInput from "./EditableTimeInput";

// Emits the same local YYYY-MM-DDTHH:mm value as the previous native input.
export default function DateTimeInput({ id, name, value = "", onChange, required, disabled, styledCalendar = false, inline = false, minuteStep = 1, hideRequiredMessage = false }) {
  const [pendingTime, setPendingTime] = useState("00:00");
  const [date = "", time = pendingTime] = value.split("T");
  const label = name.replace(/([A-Z])/g, " $1").trim();
  const update = (nextDate, nextTime) => onChange({ target: { name, value: nextDate ? `${nextDate}T${nextTime}` : "" } });
  const TimeControl = styledCalendar ? EditableTimeInput : TimeInput;
  const dateControl = <DatePicker id={id} name={`${name}-date`} label={`${label.charAt(0).toUpperCase()}${label.slice(1)} date`} value={date} required={required} disabled={disabled} hideRequiredMessage={hideRequiredMessage}
    onChange={(event) => update(event.target.value, time)} />;
  const timeControl = <TimeControl value={time} label={label} required={required} disabled={disabled} minuteStep={minuteStep}
    onChange={(event) => { setPendingTime(event.target.value); update(date, event.target.value); }} />;
  return (
    <div className={`date-time-input-12${inline ? " date-time-input-inline" : ""}`}>
      {inline ? <>
        <div className="planner-field"><label htmlFor={id}>Date{required && <span aria-hidden="true"> *</span>}</label>{dateControl}</div>
        <div className="planner-field"><span className="planner-time-label">Time</span>{timeControl}</div>
      </> : <>{dateControl}{timeControl}</>}
    </div>
  );
}
