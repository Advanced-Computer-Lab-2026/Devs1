import { DateTime } from "luxon";
import { PlannerDialog } from "./PlannerDialogs";

const ZONE = "Africa/Cairo";
const SLOT_LABELS = { LECTURE: "Lecture", TUTORIAL: "Tutorial", LAB: "Lab", MEETING: "Meeting" };

export default function PlannerClassDialog({ event, onClose }) {
  const lines = (event.extendedProps.description || "").split("\n").map(line => line.trim()).filter(Boolean);
  const detail = label => lines.find(line => line.startsWith(`${label}:`))?.slice(label.length + 1).trim();
  const titleSlot = event.title.match(/ \((LECTURE|TUTORIAL|LAB|MEETING)\)$/)?.[1];
  const title = titleSlot ? event.title.slice(0, -(titleSlot.length + 3)) : event.title;
  const separator = title.indexOf(" — ");
  const code = separator >= 0 ? title.slice(0, separator) : "";
  const name = separator >= 0 ? title.slice(separator + 3) : title;
  const slot = detail("Slot") || titleSlot;
  const room = event.extendedProps.location || detail("Room");
  const instructor = detail("Instructor");
  const notes = lines.filter(line => !/^(Slot|Time|Room|Instructor):/.test(line) && line !== `${code}: ${name}` && line !== title && line !== name).join("\n");
  const start = event.start && DateTime.fromJSDate(event.start, { zone: ZONE });
  const end = event.end && DateTime.fromJSDate(event.end, { zone: ZONE });

  return <PlannerDialog title="University class" className="planner-class-dialog" onClose={onClose}>
    <section className="planner-class-identity" aria-label="Course">
      <div className="planner-class-eyebrow">{code && <span className="planner-class-code">{code}</span>}{slot && <span className="planner-class-slot">{SLOT_LABELS[slot] || slot}</span>}</div>
      <h3>{name}</h3>
    </section>
    <dl className="planner-class-facts">
      <div className="planner-class-date"><dt>Date</dt><dd>{start ? <time dateTime={start.toISODate()}>{start.toFormat("cccc, d LLLL yyyy")}</time> : "Not available"}</dd></div>
      <div><dt>Time <span>· Cairo</span></dt><dd>{start ? <><time dateTime={start.toISO()}>{start.toFormat("h:mm a")}</time>{end && <> – <time dateTime={end.toISO()}>{end.toFormat("h:mm a")}</time></>}</> : "Not available"}</dd></div>
      <div><dt>Room</dt><dd>{room || "Not available"}</dd></div>
      {instructor && <div className="planner-class-instructor"><dt>Instructor</dt><dd>{instructor}</dd></div>}
    </dl>
    {notes && <p className="planner-class-description">{notes}</p>}
    <div className="planner-class-readonly">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="5" y="10" width="14" height="11" rx="3" /><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 5v2" /></svg>
      <p><strong>University classes are read-only.</strong><span>Your official schedule is managed on the Schedule page.</span></p>
    </div>
  </PlannerDialog>;
}
