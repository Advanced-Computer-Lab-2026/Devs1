import { formatTime } from "../utils/timeFormat";
import { DAYS, SLOT_LABELS, SLOT_TIME_PAIRS, statusLabel } from "./courseOfferingConstants";

export default function StudentWeeklyTimetable({ activities, showEndTimes = false, daysOff = [],
  courseDetails = {} }) {
  const offDays = new Set(daysOff.map((day) => day.toUpperCase()));
  const cells = new Map();
  const otherActivities = [];
  for (const activity of activities) {
    const day = activity.dayName.toUpperCase();
    const slot = SLOT_TIME_PAIRS.findIndex(({ start }) => start === activity.startTime);
    if (slot === -1 || !DAYS.includes(day)) {
      otherActivities.push(activity);
      continue;
    }
    const cell = `${day}-${slot}`;
    if (!cells.has(cell)) cells.set(cell, []);
    cells.get(cell).push(activity);
  }

  return (
    <>
      <div className="student-home-table-scroll" tabIndex={0} role="region" aria-label="Weekly timetable">
        <table className="student-home-timetable" role="table" aria-label="Classes by weekday and slot">
          <thead role="rowgroup">
            <tr role="row">
              <th scope="col" role="columnheader">Slot</th>
              {DAYS.map((day) => (
                <th key={day} scope="col" role="columnheader">
                  <abbr title={statusLabel(day)}>{statusLabel(day).slice(0, 3)}</abbr>
                  {offDays.has(day) && <small>Day off</small>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody role="rowgroup">
            {SLOT_TIME_PAIRS.map(({ start, end }, slot) => (
              <tr key={start} role="row">
                <th scope="row" role="rowheader">
                  {SLOT_LABELS[slot]}
                  <small>{formatTime(start)}{showEndTimes && <><wbr />–{formatTime(end)}</>}</small>
                </th>
                {DAYS.map((day) => (
                  <td
                    key={day}
                    role="cell"
                    className={[
                      offDays.has(day) ? "student-home-day-off" : "",
                    ].filter(Boolean).join(" ") || undefined}
                  >
                    <div className="student-home-cell-cards">
                      {cells.get(`${day}-${slot}`)?.map((activity, index) => (
                        <div className="student-home-class"
                          key={index}
                          title={[
                          activity.courseName || courseDetails[activity.courseId]?.name,
                          courseDetails[activity.courseId]?.creditHours != null
                            ? `${courseDetails[activity.courseId].creditHours} credit hours` : null,
                          statusLabel(activity.type),
                          activity.frequency === "BIWEEKLY" ? "Biweekly" : null,
                          activity.room,
                        ].filter(Boolean).join(" · ")}>
                          <strong>{activity.courseCode}</strong>
                          <small>{statusLabel(activity.type)}{activity.frequency === "BIWEEKLY" && " · Biweekly"}</small>
                          {activity.room && <small>{activity.room}</small>}
                        </div>
                      ))}
                    </div>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {otherActivities.length > 0 && (
        <div className="student-home-other-times">
          <h3>Activities outside standard slots</h3>
          <ul>
            {otherActivities.map((activity, index) => (
              <li key={index}>{activity.courseCode} · {activity.dayName} · {formatTime(activity.startTime)}–{formatTime(activity.endTime)}</li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}
