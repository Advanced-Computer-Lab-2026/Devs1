import { Fragment, useEffect, useState } from "react";
import ContentSkeleton from "../components/ContentSkeleton";
import TableSearch from "../components/TableSearch";
import AdvisingDirectoryLayout from "./AdvisingDirectoryLayout";
import { termLabel } from "./advisingFormat";
import {
  getDemandBacktest,
  getDemandForecast,
  getDemandOracleErrorMessage,
  getDemandRecommendations,
} from "../api/demandOracleApi";
import "./courseOffering.css";
import "./advising.css";
import "./paymentHistory.css";
import "./demandOracle.css";

// Demand Oracle (Sprint 3 extra feature, Administrator only): how many students will
// need each course next term, how many groups to offer, and how accurate the forecast
// has been. Everything is read-only; the page never changes offerings.

const TABS = [
  ["forecast", "Next term demand"],
  ["groups", "Groups to offer"],
  ["accuracy", "Forecast accuracy"],
];
const LEVELS = [
  ["mean", "Average", "Plan for the expected number of students."],
  ["p75", "Safe (75%)", "Enough seats in 3 of 4 likely outcomes."],
  ["p90", "Very safe (90%)", "Enough seats in 9 of 10 likely outcomes."],
];
const REASONS = { "graduation-plan": "Graduation plan", retake: "Retake", "moving-up": "Moving up" };
const COMPONENT_LABELS = { LECTURE: "Lecture", TUTORIAL: "Tutorial", LAB: "Lab" };
const STATUS = {
  ADD: ["workflow-pending_approval", (row) => `Add ${row.change} group${row.change === 1 ? "" : "s"}`],
  ENOUGH: ["workflow-processed", () => "Enough"],
  MORE_THAN_NEEDED: ["workflow-not_started", (row) => `${-row.change} more than needed`],
  NO_GROUP_SIZE: ["workflow-reopened", () => "No group size known"],
};
const GROUP_FILTERS = [
  ["", "All rows"],
  ["ADD", "Needs more groups"],
  ["MORE_THAN_NEEDED", "More than needed"],
  ["ENOUGH", "Enough"],
  ["NO_GROUP_SIZE", "No group size known"],
];

const number = (value) => (Number.isInteger(value) ? String(value) : value.toFixed(1));
const range = ({ low, high }) => (low === high ? String(low) : `${low}–${high}`);
const percent = (value) => (value === null || value === undefined ? "—" : `${(value * 100).toFixed(1)}%`);
const signedPercent = (value) => (value === null || value === undefined ? "—" : `${value > 0 ? "+" : ""}${(value * 100).toFixed(1)}%`);
const matchesSearch = (course, search) =>
  !search || `${course.code} ${course.name || ""}`.toLowerCase().includes(search.toLowerCase());

// Each tab loads when first opened and stays mounted afterwards, so switching tabs does
// not reload it; `key` makes the groups tab reload when the caution level changes.
function useOracleData(enabled, key, load, fallback) {
  const [state, setState] = useState({});
  const [attempt, setAttempt] = useState(0);
  const requestKey = `${key}#${attempt}`;
  useEffect(() => {
    if (!enabled) return undefined;
    let cancelled = false;
    load()
      .then(({ data }) => { if (!cancelled) setState({ requestKey, data }); })
      .catch((error) => { if (!cancelled) setState({ requestKey, error: getDemandOracleErrorMessage(error, fallback) }); });
    return () => { cancelled = true; };
    // `load` is recreated each render; the request depends only on the key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, requestKey]);
  const loading = enabled && state.requestKey !== requestKey;
  return { loading, data: loading ? null : state.data, error: loading ? "" : state.error, retry: () => setAttempt((n) => n + 1) };
}

function LoadError({ message, onRetry, what }) {
  return <div className="admin-panel demand-oracle-error" role="alert">
    <p className="eligible-courses-error">{message}</p>
    <button className="secondary-button action-text-button" type="button" onClick={onRetry}>Retry {what}</button>
  </div>;
}

function Assumptions({ items, title = "How this is calculated" }) {
  if (!items?.length) return null;
  return <details className="demand-oracle-notes">
    <summary>{title}</summary>
    <ul>{items.map((item) => <li key={item}>{item}</li>)}</ul>
  </details>;
}

function ForecastTab({ search }) {
  const { loading, data, error, retry } = useOracleData(true, "forecast", getDemandForecast, "We could not load the demand forecast.");
  const [show, setShow] = useState("");
  const [open, setOpen] = useState(() => new Set());
  const toggle = (id) => setOpen((current) => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  const columns = ["Course", "Students expected", "Likely range (90%)", "Why they need it", "Normal / advising", "Next term seats", ""];
  if (loading) return <ContentSkeleton variant="table" columns={columns.slice(0, 6)} rows={8} label="Loading the demand forecast..." />;
  if (error) return <LoadError message={error} onRetry={retry} what="forecast" />;

  const courses = data.courses
    .filter((course) => matchesSearch(course, search))
    .filter((course) => show !== "not-offered" || (!course.offered && course.demand.students > 0));
  const notOffered = data.courses.filter((course) => !course.offered && course.demand.students > 0).length;

  return <>
    <p className="demand-oracle-context">
      Forecast for <strong>{termLabel(data.targetTerm)}</strong>, based on records up to {termLabel(data.currentTerm)}.
      {" "}{data.population.students} active students ({data.population.NORMAL} normal, {data.population.ADVISING} advising).
      {notOffered ? <> <strong>{notOffered} course{notOffered === 1 ? " is" : "s are"} needed but not offered</strong> next term.</> : null}
    </p>
    <div className="demand-oracle-toolbar">
      <label htmlFor="demand-forecast-show">Show</label>
      <select id="demand-forecast-show" value={show} onChange={(event) => setShow(event.target.value)}>
        <option value="">All courses ({data.courses.length})</option>
        <option value="not-offered">Needed but not offered ({notOffered})</option>
      </select>
    </div>
    {courses.length === 0 ? <p className="admin-hint">No courses match your search and filter.</p> :
      <div className="demand-oracle-table-wrap" role="region" aria-label="Next term demand by course" tabIndex={0}>
        <table className="group-table demand-oracle-table">
          <caption className="visually-hidden">Students expected to need each course in {termLabel(data.targetTerm)}</caption>
          <thead><tr>{columns.map((column) => <th scope="col" key={column || "details"}>{column || <span className="visually-hidden">Students</span>}</th>)}</tr></thead>
          <tbody>{courses.map((course) => {
            const isOpen = open.has(course.courseId);
            const reasons = Object.entries(course.breakdown.byReason).filter(([, count]) => count);
            return <Fragment key={course.courseId}>
              <tr>
                <td><span className="cell-primary mono">{course.code}</span><span className="cell-secondary">{course.name}</span></td>
                <td className="demand-oracle-number">{number(course.demand.expected)}</td>
                <td className="demand-oracle-number">{range(course.demand)}</td>
                <td>{reasons.length ? reasons.map(([reason, count]) => <span className="cell-secondary demand-oracle-reason" key={reason}>{REASONS[reason]}: {count}</span>) : <span className="cell-muted">Nobody</span>}</td>
                <td className="demand-oracle-number">{course.breakdown.byStudentType.NORMAL} / {course.breakdown.byStudentType.ADVISING}</td>
                <td>{course.offered
                  ? Object.entries(course.seats || {}).map(([component, seats]) => <span className="cell-secondary" key={component}>{COMPONENT_LABELS[component]}: {seats.capacity} seats in {seats.groups} group{seats.groups === 1 ? "" : "s"}</span>)
                  : <span className="status-badge workflow-pending_approval">Not offered</span>}</td>
                <td>{course.students.length ? <button type="button" className="secondary-button action-text-button" aria-expanded={isOpen}
                  aria-controls={isOpen ? `demand-students-${course.courseId}` : undefined} onClick={() => toggle(course.courseId)}>
                  {isOpen ? "Hide students" : `Show ${course.students.length} student${course.students.length === 1 ? "" : "s"}`}
                </button> : null}</td>
              </tr>
              {isOpen ? <tr className="demand-oracle-detail-row" id={`demand-students-${course.courseId}`}>
                <td colSpan={columns.length}>
                  <table className="group-table demand-oracle-students">
                    <caption className="visually-hidden">Students counted for {course.code}</caption>
                    <thead><tr><th scope="col">Student</th><th scope="col">Type</th><th scope="col">Semester next term</th><th scope="col">Reason</th><th scope="col">Chance</th><th scope="col">Depends on passing</th></tr></thead>
                    <tbody>{course.students.map((student) => <tr key={student.studentId}>
                      <td><span className="cell-primary">{student.fullName || "Unnamed student"}</span><span className="cell-secondary mono">{student.studentId}</span></td>
                      <td>{student.studentType === "ADVISING" ? "Advising" : "Normal"}</td>
                      <td>{student.projectedSemester}</td>
                      <td>{REASONS[student.reason]}</td>
                      <td className="demand-oracle-number">{Math.round(student.probability * 100)}%</td>
                      <td>{student.uncertainPrerequisites.length
                        ? student.uncertainPrerequisites.map((q) => <span className="cell-secondary" key={q.code}>{q.code} (passed by {Math.round(q.passRate * 100)}% of {q.attempts} first attempts{q.source === "overall" ? ", all courses" : ""})</span>)
                        : <span className="cell-muted">Nothing — certain</span>}</td>
                    </tr>)}</tbody>
                  </table>
                </td>
              </tr> : null}
            </Fragment>;
          })}</tbody>
        </table>
      </div>}
    {data.electives.length ? <section className="demand-oracle-section" aria-labelledby="demand-electives-heading">
      <h3 id="demand-electives-heading" className="panel-title">Electives</h3>
      <p className="admin-hint">Which elective each student picks is not predicted, so electives are planned as one pool of seats per semester.</p>
      <ul className="demand-oracle-pools">{data.electives.map((pool) => <li key={pool.semester}>
        <strong>Semester {pool.semester}:</strong> {pool.students} students need {pool.seatsNeeded} elective seats ({pool.electivesPerStudent} each);
        {" "}{pool.lectureSeatsOffered} lecture seats are offered across {pool.offeredCourses.length ? pool.offeredCourses.join(", ") : "no elective courses"}.
      </li>)}</ul>
    </section> : null}
    <Assumptions items={data.assumptions} />
  </>;
}

const DAY_LABELS = { SATURDAY: "Sat", SUNDAY: "Sun", MONDAY: "Mon", TUESDAY: "Tue", WEDNESDAY: "Wed", THURSDAY: "Thu", FRIDAY: "Fri" };

// Step 4: where each group to add could meet without leaving students unable to attend
// another course they need. Only rows that add groups have suggestions.
function SuggestedSlots({ row }) {
  if (row.status !== "ADD") return <span className="cell-muted">—</span>;
  if (!row.suggestedSlots?.length) return <span className="cell-muted">No teaching days set up yet</span>;
  return <ul className="demand-oracle-slots">{row.suggestedSlots.map((suggestion, index) => <li key={index}>
    <span className="cell-primary">
      {row.suggestedSlots.length > 1 ? `New group ${index + 1}: ` : ""}
      {suggestion.meetings.map((meeting) => `${DAY_LABELS[meeting.day]} ${meeting.startTime}–${meeting.endTime}`).join(", ")}
    </span>
    <span className="cell-secondary">{suggestion.studentsWithClash
      ? `${suggestion.studentsWithClash} student${suggestion.studentsWithClash === 1 ? "" : "s"} may clash (about ${suggestion.expectedStudentsWithClash})`
      : "No clash for its students"}</span>
  </li>)}</ul>;
}

function GroupsTab({ search }) {
  const [level, setLevel] = useState("p90");
  const [status, setStatus] = useState("");
  const { loading, data, error, retry } = useOracleData(true, `groups-${level}`, () => getDemandRecommendations(level), "We could not load the group recommendations.");
  const columns = ["Course", "Part", "Major", "Students planned for", "Group size", "Offered now", "Recommended", "Status", "Suggested time"];

  const levelPicker = <fieldset className="demand-oracle-levels">
    <legend>Caution level</legend>
    {LEVELS.map(([value, label, hint]) => <label key={value} className={level === value ? "is-selected" : undefined}>
      <input type="radio" name="demand-level" value={value} checked={level === value} onChange={() => setLevel(value)} />
      <span><strong>{label}</strong><span className="cell-secondary">{hint}</span></span>
    </label>)}
  </fieldset>;

  let body;
  let announcement = "";
  if (loading) body = <ContentSkeleton variant="table" columns={columns} rows={8} label="Loading group recommendations..." />;
  else if (error) body = <LoadError message={error} onRetry={retry} what="recommendations" />;
  else {
    const rows = data.courses
      .filter((course) => matchesSearch(course, search))
      .flatMap((course) => course.rows.map((row) => ({ course, row })))
      .filter(({ row }) => !status || row.status === status);
    const toAdd = Object.values(data.totals).reduce((sum, total) => sum + total.groupsToAdd, 0);
    announcement = `${data.levelLabel}: ${toAdd ? `${toAdd} group${toAdd === 1 ? "" : "s"} to add` : "no group needs to be added"}.`;
    body = <>
      <p className="demand-oracle-context">
        At <strong>{data.levelLabel}</strong> for {termLabel(data.targetTerm)}: {toAdd
          ? <strong>{toAdd} group{toAdd === 1 ? "" : "s"} to add</strong> : "no group needs to be added"}
        {Object.entries(data.totals).filter(([, total]) => total.groupsToAdd).map(([component, total]) => ` · ${COMPONENT_LABELS[component]}: ${total.groupsToAdd}`)}.
        {" "}Nothing is changed automatically; edit offerings in Course Offerings.
      </p>
      <div className="demand-oracle-toolbar">
        <label htmlFor="demand-groups-status">Show</label>
        <select id="demand-groups-status" value={status} onChange={(event) => setStatus(event.target.value)}>
          {GROUP_FILTERS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </div>
      {rows.length === 0 ? <p className="admin-hint">No rows match your search and filter.</p> :
        <div className="demand-oracle-table-wrap" role="region" aria-label="Groups to offer" tabIndex={0}>
          <table className="group-table demand-oracle-table">
            <caption className="visually-hidden">Recommended groups per course, part and major</caption>
            <thead><tr>{columns.map((column) => <th scope="col" key={column}>{column}</th>)}</tr></thead>
            <tbody>{rows.map(({ course, row }) => {
              const [badge, text] = STATUS[row.status];
              return <tr key={`${course.courseId}-${row.component}-${row.major}`}>
                <td><span className="cell-primary mono">{course.code}</span><span className="cell-secondary">{course.name}</span></td>
                <td>{COMPONENT_LABELS[row.component]}</td>
                <td>{row.major || "All majors"}</td>
                <td className="demand-oracle-number">{number(row.demand.atLevel)}<span className="cell-secondary">expected {number(row.demand.expected)}</span></td>
                <td>{row.groupSize ? <><span className="demand-oracle-number">{row.groupSize.seats}</span><span className="cell-secondary">{row.groupSize.source}</span></> : <span className="cell-muted">Unknown</span>}</td>
                <td className="demand-oracle-number">{row.existing.groups}{row.existing.groups ? <span className="cell-secondary">{row.existing.seats} seats</span> : null}</td>
                <td className="demand-oracle-number">{row.recommendedGroups ?? "—"}</td>
                <td><span className={`status-badge ${badge}`}>{text(row)}</span></td>
                <td><SuggestedSlots row={row} /></td>
              </tr>;
            })}</tbody>
          </table>
        </div>}
      {data.electives.length ? <p className="admin-hint">Elective pool: {data.electives.map((pool) => `semester ${pool.semester} needs ${pool.seatsNeeded} seats, ${pool.lectureSeatsOffered} offered${pool.seatsShort ? ` (${pool.seatsShort} short)` : ""}`).join("; ")}.</p> : null}
      <Assumptions items={[...data.assumptions, ...(data.slots?.assumptions || [])]} />
    </>;
  }
  // Always mounted, so a screen reader announces the new result when the caution level changes.
  return <>{levelPicker}<p className="visually-hidden" aria-live="polite">{announcement}</p>{body}</>;
}

function AccuracyTab() {
  const { loading, data, error, retry } = useOracleData(true, "accuracy", getDemandBacktest, "We could not load the forecast accuracy.");
  const columns = ["Forecast for", "Made as of", "Students", "Courses", "Oracle error", "Range hit rate", "Last-year error", "Over / under"];
  if (loading) return <ContentSkeleton variant="dashboard" columns={columns} rows={6} label="Checking forecast accuracy..." />;
  if (error) return <LoadError message={error} onRetry={retry} what="accuracy check" />;
  if (!data.cutoffs.length) return <p className="admin-hint">There are no past terms with results to check the forecast against yet.</p>;

  const { allCutoffs, withLastYear } = data.summary;
  return <>
    <p className="demand-oracle-context">
      For each past term, the forecast was rerun using only what was known the term before, then compared with who actually took each course.
    </p>
    <dl className="demand-oracle-metrics">
      <div><dt>Oracle error</dt><dd>{percent(allCutoffs.B2?.wape)}</dd><dd className="cell-secondary">of students, over {allCutoffs.cutoffs} terms</dd></div>
      <div><dt>"Same as last year" error</dt><dd>{percent(withLastYear.B0?.wape)}</dd><dd className="cell-secondary">Oracle on the same {withLastYear.cutoffs} terms: {percent(withLastYear.B2?.wape)}</dd></div>
      <div><dt>Actual inside the 90% range</dt><dd>{percent(allCutoffs.B2?.coverage)}</dd><dd className="cell-secondary">of {allCutoffs.B2?.courses ?? 0} course forecasts</dd></div>
      <div><dt>Over / under forecast</dt><dd>{signedPercent(allCutoffs.B2?.bias)}</dd><dd className="cell-secondary">positive means more than actual</dd></div>
    </dl>
    <div className="demand-oracle-table-wrap" role="region" aria-label="Accuracy per term" tabIndex={0}>
      <table className="group-table demand-oracle-table">
        <caption className="visually-hidden">Forecast accuracy for each past term</caption>
        <thead><tr>{columns.map((column) => <th scope="col" key={column}>{column}</th>)}</tr></thead>
        <tbody>{[...data.cutoffs].reverse().map((cutoff) => <tr key={cutoff.targetTerm.id}>
          <td>{termLabel(cutoff.targetTerm)}</td>
          <td>{termLabel(cutoff.asOfTerm)}</td>
          <td className="demand-oracle-number">{cutoff.students}</td>
          <td className="demand-oracle-number">{cutoff.models.B2?.courses ?? 0}</td>
          <td className="demand-oracle-number">{percent(cutoff.models.B2?.wape)}</td>
          <td className="demand-oracle-number">{percent(cutoff.models.B2?.coverage)}</td>
          <td className="demand-oracle-number">{cutoff.models.B0 ? percent(cutoff.models.B0.wape) : <span className="cell-muted">No term a year before</span>}</td>
          <td className="demand-oracle-number">{signedPercent(cutoff.models.B2?.bias)}</td>
        </tr>)}</tbody>
      </table>
    </div>
    <p className="admin-hint">Error is the total gap between forecast and actual students, as a share of actual students.</p>
    <Assumptions items={data.caveats} title="Limits of this check" />
  </>;
}

export default function DemandOraclePage() {
  const [tab, setTab] = useState("forecast");
  const [visited, setVisited] = useState(() => new Set(["forecast"]));
  const selectTab = (key) => {
    setTab(key);
    setVisited((current) => (current.has(key) ? current : new Set([...current, key])));
  };
  const [searchText, setSearchText] = useState("");
  const [search, setSearch] = useState("");
  const searchable = tab !== "accuracy";

  return (
    <div className="demand-oracle-page">
      <AdvisingDirectoryLayout
        title="Demand Oracle"
        headerSearch={searchable ? <TableSearch label="Search courses" onSubmit={(event) => { event.preventDefault(); setSearch(searchText.trim()); }}
          onClear={() => { setSearchText(""); setSearch(""); }}>
          <input id="demand-oracle-search" type="search" value={searchText} onChange={(event) => setSearchText(event.target.value)} placeholder="Course code or name" maxLength={80} />
        </TableSearch> : null}
        headerStudentCount={search && searchable ? `Search: ${search}` : null}
      >
        <div className="payment-history-tabs demand-oracle-tabs" role="tablist" aria-label="Demand Oracle views" onKeyDown={(event) => {
          if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
          event.preventDefault();
          const index = TABS.findIndex(([key]) => key === tab);
          const nextIndex = event.key === "Home" ? 0 : event.key === "End" ? TABS.length - 1
            : (index + (event.key === "ArrowRight" ? 1 : TABS.length - 1)) % TABS.length;
          const next = TABS[nextIndex][0];
          selectTab(next);
          document.getElementById(`demand-tab-${next}`)?.focus();
        }}>
          {TABS.map(([key, label]) => <button key={key} type="button" role="tab" id={`demand-tab-${key}`} aria-selected={tab === key}
            tabIndex={tab === key ? 0 : -1} aria-controls={visited.has(key) ? `demand-panel-${key}` : undefined} className="secondary-button" onClick={() => selectTab(key)}>{label}</button>)}
        </div>
        {TABS.filter(([key]) => visited.has(key)).map(([key]) => <div key={key} id={`demand-panel-${key}`} role="tabpanel"
          aria-labelledby={`demand-tab-${key}`} className="demand-oracle-panel" hidden={tab !== key}>
          {key === "forecast" ? <ForecastTab search={search} /> : key === "groups" ? <GroupsTab search={search} /> : <AccuracyTab />}
        </div>)}
      </AdvisingDirectoryLayout>
    </div>
  );
}
