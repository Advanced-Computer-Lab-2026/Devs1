import { useId, useState } from "react";
import { formatTime } from "../utils/timeFormat";
import { statusLabel } from "./courseOfferingConstants";

const groupNumberFields = { LECTURE: "lectureGroupNumber", TUTORIAL: "tutorialGroupNumber", LAB: "labGroupNumber" };

export default function SwapCourseDetails({ selection }) {
  const { activity, activities } = selection;
  const [activeType, setActiveType] = useState(activity.type);
  const cardId = useId();
  const types = ["LECTURE", "TUTORIAL", "LAB"];
  const sessions = activities.filter((session) => session.courseCode === activity.courseCode);
  return (
    <div className="swap-course-details">
      <div className="swap-course-type-switch" role="group" aria-label="Session types">
        {types.map((type) => <button key={type} type="button" aria-pressed={activeType === type}
          aria-controls={`${cardId}-${type}`} onClick={() => setActiveType(type)}>{statusLabel(type)}</button>)}
      </div>
      <div className="swap-course-sessions">
        {types.map((type) => <section className={`swap-course-session${activeType === type ? " is-active" : ""}`}
          id={`${cardId}-${type}`} key={type} aria-label={`${statusLabel(type)} sessions`}>
          <h3>{statusLabel(type)}</h3>
          {sessions.filter((session) => session.type === type).map((session, index) => <div className="swap-course-meeting" key={`${session.dayName}:${session.startTime}:${index}`}>
            <div className="activity-groups"><span>Group {session[groupNumberFields[type]] ?? "—"}</span></div>
            <dl>
              <div><dt>Day</dt><dd>{statusLabel(session.dayName.toUpperCase())}</dd></div>
              <div><dt>Time</dt><dd>{formatTime(session.startTime)}–{formatTime(session.endTime)}</dd></div>
              <div><dt>Room</dt><dd>{session.room || "To be confirmed"}</dd></div>
              {session.type === "LECTURE" && <div><dt>Frequency</dt><dd>{session.frequency === "BIWEEKLY" ? "Biweekly" : "Weekly"}</dd></div>}
            </dl>
          </div>)}
          {!sessions.some((session) => session.type === type) && <p className="swap-course-empty">No {statusLabel(type).toLowerCase()} sessions in this schedule.</p>}
        </section>)}
      </div>
    </div>
  );
}
