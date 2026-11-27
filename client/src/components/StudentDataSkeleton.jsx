import ContentSkeleton, { SkeletonLine } from "./ContentSkeleton";

const repeat = (count, render) => Array.from({ length: count }, (_, index) => render(index));
const line = (width = "72%") => <SkeletonLine width={width} />;
const text = value => <span className="skeleton-block skeleton-text">{value}</span>;

export function SummarySkeleton({ labels, subtext = true, descriptions = [] }) {
  return <ContentSkeleton variant="student-summary" label="Loading summary...">
    <section className="stat-row">{labels.map((label, index) => <div className="stat-tile" key={label}>
      <p className="detail-label">{label}</p><p className="detail-value">{line()}</p>
      {subtext && <p className="detail-sub">{descriptions[index] ? <span className="skeleton-block skeleton-text">{descriptions[index]}</span> : line("85%")}</p>}
    </div>)}</section>
  </ContentSkeleton>;
}

function Fields({ labels, className }) {
  return <dl className={className}>{labels.map(label => <div key={label}><dt>{label}</dt><dd>{line()}</dd></div>)}</dl>;
}

function Heading({ title, subtitle = false, action = true }) {
  return <div className="panel-header"><div><h2 className="panel-title">{title}</h2>
    {subtitle && <p className="section-meta">{line("240px")}</p>}</div>{action && line("80px")}</div>;
}

// Use the destination's own layout classes, so its breakpoints and spacing also
// apply while loading. Only unknown values are replaced with inert placeholders.
export default function StudentDataSkeleton({ kind, label, refreshing = false, view = "previous", staffView = false }) {
  let content;
  if (kind === "slot-requests") {
    content = <div className="stacked-panels">{repeat(2, index => <div className="admin-panel request-card" key={index}>
      <Heading title={line("100px")} subtitle />
      <div className="request-meta-grid">{["Component", "Current slot", "Submitted"].map(title => <div key={title}><strong>{title}</strong><p>{line()}</p></div>)}</div>
      <div className="info-block"><strong>Preference note</strong><p>{line("85%")}</p></div>
    </div>)}</div>;
  } else if (kind === "exit-requests") {
    content = repeat(2, index => <article className="student-exit-exam-card" key={index}>
      <div className="student-exit-exam-card-heading"><div><h3>{line("100px")}</h3><p>{line("200px")}</p></div>{line("80px")}</div>
      <Fields className="student-exit-exam-dates" labels={["Submitted", "Decision date"]} />
      <section className="student-exit-exam-response"><h4>Coordinator response</h4><p>{line()}</p></section>
    </article>);
  } else if (kind === "graduation-plans") {
    content = <article className="student-graduation-plan-card">
      <header className="student-academic-card-heading"><div><h3>Accepted plan</h3><p>{line("160px")}</p></div>{line("130px")}</header>
      <div className="graduation-editor-table"><div className="graduation-editor-columns"><span>Season</span><div><span>Courses</span></div></div>
        <div className="graduation-builder-term-list">{repeat(2, index => <section className="graduation-builder-term" key={index}>
          <div className="graduation-builder-season">{line("65%")}<strong>{line()}</strong><div className="graduation-builder-hours">{line()}</div></div>
          <div className="graduation-builder-course-area"><div className="graduation-builder-placed-grid">{repeat(2, course => <article className="graduation-course-card is-placed is-read-only" key={course}>
            <div className="graduation-course-card-heading">{line("90px")}</div>{line("130px")}
          </article>)}</div></div>
        </section>)}</div>
      </div>
    </article>;
  } else if (kind === "preferences") {
    content = <>
      <div className="coordinator-directory-summary-cards" id="preferences-summary"><div className="coordinator-directory-summary-clip"><div className="coordinator-directory-summary-content">
        <section className="admin-panel"><div className="detail-header summary-grid">{["Academic Term", "Advising Deadline", "Preferences Count", "Submission Status"].map(title => <div key={title}>
          <p className="detail-label">{title}</p><p className="detail-value">{line("130px")}</p><p className="detail-sub">{line("105px")}</p>
        </div>)}</div></section>
      </div></div></div>
      <div className="preferences-form"><section className="admin-panel"><Heading title="Ranked Preferences" subtitle action={!staffView} />
        <div className="prefs-items-list"><div className="pref-card-row"><div className="pref-rank-badge">{line("32px")}</div><div className="pref-card-body">
          {["Preference Type", "Preference Details"].map(title => <div className="pref-field-group" key={title}><span className="pref-field-label">{title}</span><SkeletonLine className="student-skeleton-input" /></div>)}
        </div></div></div>
      </section><section className="admin-panel"><Heading title="Optional Note to Advisor" subtitle action={false} /><SkeletonLine className="student-skeleton-textarea" /><span className="char-count-meta"><SkeletonLine width="100px" /></span></section></div>
    </>;
  } else if (kind === "receipt") {
    content = <section className="admin-panel extra-hours-receipt-card"><div className="extra-hours-receipt-heading"><div><p className="kicker">{line("150px")}</p><h2>{line("280px")}</h2></div>{line("90px")}</div>
      <Fields className="extra-hours-receipt-fields" labels={["Student", "Student ID", "Extra-hours request", "Academic term", "Amount", "Payment method / installment", "Reference", "Date"]} />
      <div className="extra-hours-receipt-footer">{line("140px")}{line("200px")}</div>
    </section>;
  } else if (kind === "request-history") {
    content = <div className="extra-hours-history-list">{repeat(2, index => <article className="extra-hours-history-card" key={index}>
      <div className="extra-hours-history-card-heading"><div><h3>Extra-hours request</h3><p className="section-meta">{line("240px")}</p></div><SkeletonLine className="status-badge extra-hours-history-status" width="100px" /></div>
      <Fields className="extra-hours-history-summary" labels={["Request status", "Coordinator decision", "Settlement status", "Requested hours", "Request total"]} />
      <ul className="extra-hours-history-courses"><li><span>{line("160px")}<small>{line("115px")}</small></span>{line("70px")}</li></ul>
      <h4 className="extra-hours-history-subheading">Decision and status history</h4><ol className="extra-hours-history-timeline">{repeat(2, row => <li key={row}><span className="extra-hours-history-event">{line("150px")}</span><span>{line("100px")}</span></li>)}</ol>
    </article>)}</div>;
  } else if (kind === "catalogue") {
    content = <div className="courses-grid">{repeat(6, index => <div className="course-card" key={index}>
      <div className="course-card-top"><div><span className="course-type-pill">{line("45px")}</span><h3 className="course-code">{line("110px")}</h3><h4 className="course-name">{line("220px")}</h4></div><div className="credits-badge">{line("24px")}</div></div>
      <div className="course-meta-tags">{repeat(3, tag => <span className="meta-tag" key={tag}>{line("70px")}</span>)}</div>
      <div className="contact-hours-bar">{repeat(3, item => <span key={item}>{line("50px")}</span>)}</div>
      <div className="course-prereqs-section"><span className="prereq-heading">Prerequisites:</span>{line("100px")}</div>
    </div>)}</div>;
  } else if (kind === "course-details") {
    content = <><div className="course-details-summary">{["Credit Hours", "Lecture Hours", "Tutorial Hours", "Lab Hours"].map(title => <div className="summary-item" key={title}><span className="summary-label">{title}</span><span className="summary-value">{line("30px")}</span></div>)}</div>
      {repeat(2, index => <section className="group-detail" key={index}><h3 className="section-title">{line("140px")}</h3><div className="group-info-grid">{["Group", "Day", "Time", "Room", "Enrolled / Capacity"].map(title => <div className="group-info-item" key={title}><span className="group-label">{title}</span><span className="group-value">{line()}</span></div>)}</div></section>)}</>;
  } else if (["academic-history", "transcript", "transcript-initial"].includes(kind)) {
    const year = kind !== "academic-history";
    const current = view === "current";
    const remaining = view === "remaining";
    const columns = year ? ["Code", "Course", "Type", "Term", "Hours", "Grade", "Result"] : remaining ? ["Code", "Course", "Hours", "Prerequisites", "Offered in", "Status"] : current ? ["Code", "Course", "Type", "Term", "Hours"] : ["Code", "Course", "Type", "Attempt", "Hours", "Grade"];
    const table = <div className="history-table-scroll"><table className={`group-table history-table ${year ? "year" : remaining ? "remaining" : current ? "current" : "completed"}-table`}>
      <thead><tr>{columns.map(title => <th key={title} scope="col" className={title === "Hours" || title === "Grade" ? "num" : undefined}>{title}</th>)}</tr></thead>
      <tbody>{repeat(5, index => <tr key={index}>{columns.map(title => <td key={title} className={title === "Hours" || title === "Grade" ? "num" : undefined}>
        {line(title === "Course" ? "80%" : "55%")}
      </td>)}</tr>)}</tbody>
    </table></div>;
    const section = <>{year ? <p className="section-meta transcript-year-summary">{text("0000/0000 · 0 results · 0 credit hours passed")}</p> : <div className="panel-header"><h2 className="panel-title">{remaining ? "Remaining courses" : current ? "Current courses" : "Completed semesters"}</h2><span className="section-meta">{text(`0 courses${!remaining && !current ? " passed" : ""} · 0 credit hours`)}</span></div>}
      {year || (!remaining && !current) ? <div className="term-block"><h3 className="term-heading"><b className="skeleton-block skeleton-text">{year ? "Winter" : "Winter 0000/0000"}</b><span>{text(year ? "0 credit hours passed" : "0 credit hours")}</span></h3>{table}</div> : table}</>;
    content = kind === "transcript-initial" ? <section className="admin-panel transcript-panel"><div className="panel-header"><h2 className="panel-title">Transcript by academic year</h2><label className="year-select"><span>Academic year</span><select disabled aria-label="Loading academic year"><option>0000/0000</option></select></label></div>{section}</section> : year ? section : <section className="admin-panel">{section}</section>;
  }
  return <ContentSkeleton variant={`student-${kind}`} label={label} refreshing={refreshing}>{content}</ContentSkeleton>;
}
