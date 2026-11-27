import { useState } from "react";
import { createRoot } from "react-dom/client";
import TimeInput from "../src/components/TimeInput";
import DateTimeInput from "../src/components/DateTimeInput";
import DatePicker from "../src/components/DatePicker";

export default function Harness() {
  const [time, setTime] = useState("00:15");
  const [date, setDate] = useState("");
  const [disabled, setDisabled] = useState(false);
  const [dateFilter, setDateFilter] = useState("");
  const [submittedFilter, setSubmittedFilter] = useState("");
  return <main>
    <TimeInput label="Preference start" value={time} disabled={disabled} onChange={(event) => setTime(event.target.value)} />
    <output aria-label="Stored time">{time}</output>
    <label htmlFor="deadline">Deadline date</label>
    <DateTimeInput id="deadline" name="deadline" value={date} onChange={(event) => setDate(event.target.value)} />
    <output aria-label="Stored deadline">{date || "Empty"}</output>
    <button onClick={() => setDisabled(!disabled)}>Toggle editing</button>
    <form onSubmit={(event) => { event.preventDefault(); setSubmittedFilter(dateFilter); }}>
      <label htmlFor="filter">Required date</label>
      <DatePicker id="filter" label="Required date" value={dateFilter} onChange={(event) => setDateFilter(event.target.value)}
        min="2026-11-01" max="2026-11-30" required />
      <button type="submit">Submit date</button>
    </form>
    <output aria-label="Submitted date">{submittedFilter || "Empty"}</output>
  </main>;
}
createRoot(document.getElementById("root")).render(<Harness />);
