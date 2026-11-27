import StudentWeeklyTimetable from "../pages/StudentWeeklyTimetable";
import "./contentSkeleton.css";

export function SkeletonLine({ width = "100%", className = "" }) {
  return <span aria-hidden="true" className={`skeleton-block ${className}`} style={{ width }} />;
}

export function SkeletonRows({ columns, rows = 5, matchTable = false, secondaryColumns = [0] }) {
  return Array.from({ length: rows }, (_, row) => (
    <tr key={row} className={matchTable ? undefined : "skeleton-table-row"} aria-hidden="true">
      {Array.from({ length: columns }, (_, column) => <td key={column}>
        <SkeletonLine width={`${[72, 88, 60][(row + column) % 3]}%`} />
        {secondaryColumns.includes(column) && <SkeletonLine width="48%" className="skeleton-caption-line" />}
      </td>)}
    </tr>
  ));
}

export function SkeletonCourseItems({ scheduleCards = false }) {
  return <ul className={`standard-student-course-list${scheduleCards ? " skeleton-schedule-course-list" : ""}`} aria-hidden="true">{Array.from({ length: 6 }, (_, index) => <li key={index}>
    {scheduleCards ? <div className="schedule-course-card skeleton-schedule-course-card"><SkeletonLine width="52%"/><SkeletonLine width="84%"/><SkeletonLine width="42%"/></div>
      : <><SkeletonLine width="70%" /><SkeletonLine /><SkeletonLine width="45%" /></>}
  </li>)}</ul>;
}

function FieldGrid({ fields }) {
  return <div className="skeleton-field-grid">{Array.from({ length: fields }, (_, index) => (
    <div key={index} className="skeleton-field"><SkeletonLine width="38%" className="skeleton-caption-line" /><SkeletonLine width={index % 2 ? "68%" : "88%"} /></div>
  ))}</div>;
}

// Content-only placeholders: keep page navigation, dialog shells and actions real.
// Refreshes retain the mounted content and use compact inline progress instead.
export default function ContentSkeleton({ label, variant = "details", columns = [], rows = 5, fields = 6, cards = 3, refreshing = false, student = false, tableClassName, tableWrapClassName, children }) {
  if (refreshing) return <span className="skeleton-refresh" role="status" aria-label={label}><SkeletonLine width="96px" /></span>;
  let content;
  if (children) {
    content = children;
  } else if (variant === "table" || variant === "dashboard") {
    content = <>{variant === "dashboard" && <FieldGrid fields={4} />}<div className={tableWrapClassName || "skeleton-table-scroll"}><table className={tableClassName || "skeleton-table"}>
      {!tableClassName && <colgroup>{columns.map((_, index) => <col key={index} style={{ width: `${100 / columns.length}%` }} />)}</colgroup>}
      <thead><tr>{columns.map((column, index) => <th scope="col" key={index}>{column}</th>)}</tr></thead>
      <tbody><SkeletonRows columns={columns.length} rows={rows} /></tbody>
    </table></div></>;
  } else if (variant === "timetable") {
    content = <StudentWeeklyTimetable activities={[]} loading showEndTimes />;
  } else if (variant === "profile") {
    content = <>{[["Full name", "GUC email", "Role"], ...(student ? [["Student ID", "Student type", "Major", "Current semester", "Academic standing", "Assigned advisor", "Advisor email", "Schedule status"]] : [])].map((labels, index) => <section key={index} className="admin-panel profile-panel">
      <h2 className="panel-title">{index ? "Student details" : "Account details"}</h2>
      <dl className="profile-grid">{labels.map((label, field) => <div className="profile-field" key={label}>
        <dt>{label}</dt><dd><SkeletonLine width={field % 2 ? "85%" : "66%"} /></dd>
      </div>)}</dl>
    </section>)}</>;
  } else if (variant === "chart") {
    content = <div className="skeleton-chart">{[58, 82, 40].map((height) => <div key={height}><SkeletonLine width="65%" /><span className="skeleton-block" style={{ height: `${height}%` }} /></div>)}</div>;
  } else if (variant === "notification-feed") {
    content = <section className="notifications-list">{Array.from({ length: cards }, (_, index) => <article className="notification-card" key={index}>
      <span className="notification-marker skeleton-block" />
      <div className="notification-content">
        <div className="notification-heading"><div className="notification-title-group"><SkeletonLine width="200px" className="skeleton-heading-line" /><span className="notification-category"><SkeletonLine width="70px" /></span></div><SkeletonLine width="100px" /></div>
        <SkeletonLine width="85%" /><SkeletonLine width="65%" className="skeleton-caption-line" />
      </div>
      <div className="notification-actions"><SkeletonLine width="120px" /><SkeletonLine width="96px" /></div>
    </article>)}</section>;
  } else if (["cards", "notifications", "timeline", "courses"].includes(variant)) {
    content = <div className={`skeleton-cards skeleton-cards-${variant}`}>{Array.from({ length: cards }, (_, index) => <div className="skeleton-card" key={index}>
      <SkeletonLine width="38%" className="skeleton-heading-line" /><SkeletonLine width="84%" /><SkeletonLine width="66%" />
      {variant !== "notifications" && <FieldGrid fields={variant === "courses" ? 2 : 4} />}
    </div>)}</div>;
  } else if (variant === "wallet") {
    content = <><div className="admin-panel"><SkeletonLine width="130px" /><SkeletonLine width="180px" className="skeleton-total-line" /></div>
      <div className="skeleton-table-scroll"><table className="skeleton-table"><colgroup>{Array.from({ length: 5 }, (_, index) => <col key={index} style={{ width: "20%" }} />)}</colgroup><thead><tr>{["Date", "Type", "Related request / payment", "Amount", "Resulting balance"].map(title => <th key={title}>{title}</th>)}</tr></thead><tbody><SkeletonRows columns={5} /></tbody></table></div></>;
  } else {
    content = <section className={`skeleton-detail skeleton-detail-${variant}`}>
      <SkeletonLine width="35%" className="skeleton-heading-line" /><FieldGrid fields={fields} />
      {variant === "form" && <><SkeletonLine width="24%" className="skeleton-heading-line" /><FieldGrid fields={6} /></>}
      {variant === "receipt" && <SkeletonLine width="40%" className="skeleton-total-line" />}
    </section>;
  }
  return <div className={`content-skeleton content-skeleton-${variant}`} role="group" aria-label={label} aria-busy="true">
    <span className="skeleton-status" role="status">{label}</span>
    <div className="skeleton-content" aria-hidden="true">{content}</div>
  </div>;
}
