import { useState } from "react";
import { createRoot } from "react-dom/client";
import TimeInput from "../src/components/TimeInput";
import DateTimeInput from "../src/components/DateTimeInput";

export default function Harness() {
  const [time, setTime] = useState("00:15");
  const [date, setDate] = useState("");
  const [disabled, setDisabled] = useState(false);
  return <main>
    <TimeInput label="Preference start" value={time} disabled={disabled} onChange={(event) => setTime(event.target.value)} />
    <output aria-label="Stored time">{time}</output>
    <label htmlFor="deadline">Deadline date</label>
    <DateTimeInput id="deadline" name="deadline" value={date} onChange={(event) => setDate(event.target.value)} />
    <output aria-label="Stored deadline">{date || "Empty"}</output>
    <button onClick={() => setDisabled(!disabled)}>Toggle editing</button>
  </main>;
}
createRoot(document.getElementById("root")).render(<Harness />);
