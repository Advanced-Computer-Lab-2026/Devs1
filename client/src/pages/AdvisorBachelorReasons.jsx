const COURSE_REASONS = [
  { prefix: "English courses not completed:", label: "English courses not completed" },
  { prefix: "Semester 1-6 courses not yet taken:", label: "Semester 1–6 courses not yet taken" },
];

export default function AdvisorBachelorReasons({ reasons }) {
  const general = reasons.filter(reason => !COURSE_REASONS.some(group => reason.startsWith(group.prefix)));
  const groups = reasons.flatMap(reason => {
    const group = COURSE_REASONS.find(item => reason.startsWith(item.prefix));
    return group ? [{ ...group, courses: reason.slice(group.prefix.length).trim().replace(/\.$/, "").split(",").map(code => code.trim()).filter(Boolean) }] : [];
  });
  return <section className="advisor-bachelor-reasons" aria-label="Bachelor project eligibility reasons">
    <h3>Reason</h3>
    {general.length ? <ul className="advisor-bachelor-general-reasons">{general.map(reason => <li key={reason}>{reason}</li>)}</ul> : null}
    <dl className="advisor-bachelor-missing-groups">{groups.map(group => <div key={group.prefix}>
      <dt>{group.label}<span className="advisor-bachelor-missing-count">{group.courses.length}</span></dt>
      <dd>{group.courses.map((code, index) => <span className="advisor-bachelor-missing-code" key={`${code}-${index}`}>{code}</span>)}</dd>
    </div>)}</dl>
  </section>;
}
