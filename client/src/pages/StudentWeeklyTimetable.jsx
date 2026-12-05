import { formatTime } from "../utils/timeFormat";
import { DAYS, SLOT_LABELS, SLOT_TIME_PAIRS, statusLabel } from "./courseOfferingConstants";
import ActivityGroupLabels from "./ActivityGroupLabels";

function TimetableActivity({ activity, onActivityClick, showDetails, courseDetails = {} }) {
  const clickable = Boolean(onActivityClick) && activity.type !== "MEETING";
  const Card = clickable ? "button" : "div";
  const courseName = activity.courseName || courseDetails[activity.courseId]?.name;
  return (
    <Card className="student-home-class" title={[
      courseName,
      courseDetails[activity.courseId]?.creditHours != null
        ? `${courseDetails[activity.courseId].creditHours} credit hours` : null,
      statusLabel(activity.type),
      activity.frequency === "BIWEEKLY" ? "Biweekly" : null,
      activity.room,
    ].filter(Boolean).join(" · ")}
      data-course-name={!showDetails && courseName ? courseName : undefined}
      data-activity-key={`${activity.courseId || activity.courseCode}:${activity.type}:${activity.frequency || ""}`}
      data-activity-slot={`${activity.dayName.toUpperCase()}:${activity.startTime}:${activity.endTime}`}
      type={clickable ? "button" : undefined}
      aria-label={clickable ? `View details for ${activity.courseCode}` : undefined}
      onClick={clickable ? (event) => onActivityClick(activity, event) : undefined}>
      <strong>{activity.courseCode}</strong>
      {showDetails && courseName && (
        <span className="student-home-course-name">{courseName}</span>
      )}
      <small>{statusLabel(activity.type)}{activity.frequency === "BIWEEKLY" && " · Biweekly"}</small>
      {showDetails && <ActivityGroupLabels activity={activity} />}
      {activity.room && <small>{activity.room}</small>}
    </Card>
  );
}

export default function StudentWeeklyTimetable({
  activities,
  showEndTimes = false,
  daysOff = [],
  onActivityClick,
  showDetails = false,
  scrollClassName = "",
  courseDetails = {},
  loading = false,
}) {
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
      <div className={`student-home-table-scroll${loading ? " is-skeleton" : ""}${scrollClassName ? ` ${scrollClassName}` : ""}`} tabIndex={loading ? -1 : 0} role="region" aria-label="Weekly timetable" aria-busy={loading}>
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
                    {loading && <div className="student-home-class timetable-loading-card" aria-hidden="true">
                      <span className="skeleton-block" /><span className="skeleton-block" />
                    </div>}
                    {cells.get(`${day}-${slot}`)?.map((activity, index) => (
                      <TimetableActivity
                        key={index}
                        activity={activity}
                        onActivityClick={onActivityClick}
                        showDetails={showDetails}
                        courseDetails={courseDetails}
                      />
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
              <li key={index}>
                {showDetails || onActivityClick ? (
                  <TimetableActivity
                    activity={activity}
                    onActivityClick={onActivityClick}
                    showDetails={showDetails}
                    courseDetails={courseDetails}
                  />
                ) : activity.courseCode}
                <span> · {activity.dayName} · {formatTime(activity.startTime)}–{formatTime(activity.endTime)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}
