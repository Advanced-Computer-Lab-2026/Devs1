import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../context/useAuth";
import { getApiErrorMessage } from "../api/authApi";
import { getAcademicTerms } from "../api/academicTermApi";
import {
  COURSE_OFFERING_REQUEST_TIMEOUT_MS,
  listCourseOfferings,
} from "../api/courseOfferingApi";
import { statusLabel } from "./courseOfferingConstants";
import UiIcon from "../components/UiIcon";
import useOverviewRowLimit from "../components/useOverviewRowLimit";
import "./adminOverview.css";

const termLabel = (term) => term
  ? `${statusLabel(term.season || "")} ${term.academicYear || ""}`.trim()
  : "Term unavailable";
const dateLabel = (value) => {
  if (!value) return "Not set";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date unavailable";
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Cairo",
  }).format(date);
};
const updatedTime = (offering) => Date.parse(offering.updatedAt || offering.createdAt || "") || 0;
const overviewError = (error, fallback) => (
  error.code === "ECONNABORTED" || error.code === "ETIMEDOUT"
    ? "The request took too long. Please try again."
    : getApiErrorMessage(error, fallback)
);

// The original administrator home identity, with actual records in place of
// decorative progress bars. Global navigation/account controls belong to the shell.
export default function AdminHomePage() {
  const { user } = useAuth();
  const [offeringResult, setOfferingResult] = useState(null);
  const [termResult, setTermResult] = useState(null);
  const [offeringAttempt, setOfferingAttempt] = useState(0);
  const [termAttempt, setTermAttempt] = useState(0);
  const isAdministrator = user?.role === "ADMINISTRATOR";
  const overview = useRef(null);
  const table = useRef(null);
  const tableNote = useRef(null);
  const rowLimit = useOverviewRowLimit({ containerRef: overview, tableRef: table, afterTableRef: tableNote,
    recordCount: offeringResult?.rows?.length || 0, enabled: isAdministrator && offeringResult?.attempt === offeringAttempt });

  useEffect(() => {
    if (!isAdministrator) return undefined;
    let cancelled = false;
    listCourseOfferings({}).then(({ data }) => {
      if (!cancelled) setOfferingResult({ attempt: offeringAttempt, rows: data.offerings || [] });
    }).catch((error) => {
      if (!cancelled) setOfferingResult({ attempt: offeringAttempt,
        error: overviewError(error, "Unable to load course offerings.") });
    });
    return () => { cancelled = true; };
  }, [isAdministrator, offeringAttempt]);

  useEffect(() => {
    if (!isAdministrator) return undefined;
    let cancelled = false;
    getAcademicTerms({ timeout: COURSE_OFFERING_REQUEST_TIMEOUT_MS }).then(({ data }) => {
      if (!cancelled) setTermResult({ attempt: termAttempt, rows: data.terms || [] });
    }).catch((error) => {
      if (!cancelled) setTermResult({ attempt: termAttempt,
        error: overviewError(error, "Unable to load academic terms.") });
    });
    return () => { cancelled = true; };
  }, [isAdministrator, termAttempt]);

  if (!isAdministrator) return null;

  const offeringsLoading = offeringResult?.attempt !== offeringAttempt;
  const termsLoading = termResult?.attempt !== termAttempt;
  const offerings = !offeringsLoading ? offeringResult?.rows : null;
  const terms = !termsLoading ? termResult?.rows : null;
  const recentOfferings = [...(offerings || [])].sort((a, b) => updatedTime(b) - updatedTime(a)).slice(0, rowLimit);
  const recentTerms = (terms || []).slice(0, 1);
  const draftCount = (offerings || []).filter(offering => offering.publicationStatus === "DRAFT").length;

  return (
    <section ref={overview} className="admin-overview" aria-labelledby="admin-overview-title">
      <header className="admin-overview-heading">
        <div className="admin-overview-notch"><span>Administration</span></div>
        <div className="admin-overview-welcome">
          <div>
            <p className="admin-overview-greeting">Welcome back{user?.fullName ? `, ${user.fullName}` : ""}</p>
            <h1 id="admin-overview-title">Your academic workspace</h1>
          </div>
          <Link className="primary-button" to="/admin/course-offerings/new">New offering<UiIcon name="arrow" size={17} /></Link>
        </div>
      </header>

      <div className="admin-overview-columns">
      <section className="admin-overview-panel admin-overview-offerings" aria-labelledby="admin-offerings-title" aria-busy={offeringsLoading}>
        <div className="admin-overview-section-heading">
          <div><h2 id="admin-offerings-title">Course offerings</h2></div>
          <Link className="admin-overview-section-link" to="/admin/course-offerings">Manage offerings<UiIcon name="arrow" size={16} /></Link>
        </div>
        {offerings ? <div className="admin-overview-counts" aria-label="Course offering totals">
          <span><strong>{offerings.length}</strong> total offerings</span>
          <span><strong>{offerings.filter((offering) => offering.publicationStatus === "PUBLISHED").length}</strong> published</span>
          <span><strong>{draftCount}</strong> drafts</span>
        </div> : null}
        {offeringsLoading ? <p className="admin-overview-state" role="status">Loading course offerings…</p>
          : offeringResult?.error ? <div className="admin-overview-state is-error" role="alert"><p>{offeringResult.error}</p><button className="secondary-button" type="button" onClick={() => setOfferingAttempt((attempt) => attempt + 1)}>Retry offerings</button></div>
            : recentOfferings.length ? <div className="admin-overview-table-scroll" role="region" aria-labelledby="admin-offerings-title" tabIndex={0}>
              <table ref={table} className="admin-overview-table">
                <caption className="visually-hidden">Most recently updated course offerings across all terms. More records appear as space permits.</caption>
                <thead><tr><th scope="col">Course</th><th scope="col">Academic term</th><th scope="col">Publication</th><th scope="col">Available places</th><th scope="col" className="admin-overview-action">Details</th></tr></thead>
                <tbody>{recentOfferings.map((offering) => <tr key={offering.id}>
                  <th scope="row"><strong>{offering.courseDetails?.code || "Course unavailable"}</strong><span className="admin-overview-cell-note" title={offering.courseDetails?.name}>{offering.courseDetails?.name || "Course name unavailable"}</span></th>
                  <td>{termLabel(offering.academicTermDetails)}</td>
                  <td><span className={`admin-overview-status${offering.publicationStatus === "PUBLISHED" ? " is-published" : ""}`}>{statusLabel(offering.publicationStatus || "UNKNOWN")}</span></td>
                  <td>{offering.totalRemainingCapacity ?? "—"}<span className="admin-overview-cell-note">of {offering.totalCapacity ?? "—"} places</span></td>
                  <td className="admin-overview-action"><Link to={`/admin/course-offerings/${offering.id}`} aria-label={`Details for ${offering.courseDetails?.code || "course offering"}`}>Details<UiIcon name="chevron" size={16} /></Link></td>
                </tr>)}</tbody>
              </table>
            </div> : <div className="admin-overview-state"><h3>No course offerings yet</h3><p>Create an offering to organize its instructors, groups and teaching slots.</p><Link className="secondary-button" to="/admin/course-offerings/new">Create an offering</Link></div>}
        {recentOfferings.length > 0 && <p ref={tableNote} className="admin-overview-table-note">Most recently updated · Showing {recentOfferings.length} of {offerings.length} offerings</p>}
      </section>

      <aside className="admin-overview-support" aria-label="Academic dates and quick access">
      <section className="admin-overview-panel admin-overview-quick-access" aria-labelledby="admin-quick-title">
        <div className="admin-overview-section-heading"><h2 id="admin-quick-title">Quick access</h2></div>
        <ul className="admin-overview-quick-links">
          <li><Link to="/admin/students"><UiIcon name="users" size={18} /><span>Students</span><UiIcon name="chevron" size={16} /></Link></li>
          <li><Link to="/courses"><UiIcon name="book" size={18} /><span>Course catalogue</span><UiIcon name="chevron" size={16} /></Link></li>
          {draftCount > 0 && <li className="admin-draft-shortcut"><Link to="/admin/course-offerings" state={{ publicationStatus: "DRAFT" }} aria-label={`Review ${draftCount} draft offering${draftCount === 1 ? "" : "s"}`}><UiIcon name="requests" size={18} /><span>Review drafts</span><strong>{draftCount}</strong></Link></li>}
        </ul>
      </section>
      <section className="admin-overview-panel admin-overview-dates" aria-labelledby="admin-terms-title" aria-busy={termsLoading}>
        <div className="admin-overview-section-heading">
          <div><h2 id="admin-terms-title">Academic dates</h2><p>Latest term · Cairo time</p></div>
        </div>
        {termsLoading ? <p className="admin-overview-state" role="status">Loading academic dates…</p>
          : termResult?.error ? <div className="admin-overview-state is-error" role="alert"><p>{termResult.error}</p><button className="secondary-button" type="button" onClick={() => setTermAttempt((attempt) => attempt + 1)}>Retry academic dates</button></div>
            : recentTerms.length ? <>
              <div className="admin-term-summaries">{recentTerms.map((term) => <article className="admin-term-summary" key={term._id}>
                <h3>{termLabel(term)}</h3>
                <dl>
                  <div><dt>Teaching period</dt><dd>{term.teachingStartDate || term.teachingEndDate ? <>{term.teachingStartDate ? dateLabel(term.teachingStartDate) : "Start date not set"}<span className="admin-term-range-end">{term.teachingEndDate ? `to ${dateLabel(term.teachingEndDate)}` : "End date not set"}</span></> : "Dates not set"}</dd></div>
                  <div><dt>Advising deadline</dt><dd>{dateLabel(term.advisingDeadline)}{term.deadlineStatus?.advising ? <span className="admin-term-deadline-note">{term.deadlineStatus.advising.isOpen ? "Open for submissions" : term.deadlineStatus.advising.isPassed ? "Submissions closed" : "Submissions not yet open"}</span> : null}</dd></div>
                </dl>
              </article>)}</div>
            </> : <div className="admin-overview-state"><h3>Set up your academic calendar</h3><p>Add an academic term to define teaching dates and advising deadlines.</p></div>}
        <div className="admin-overview-support-footer"><Link className="admin-overview-section-link" to="/admin/terms">Manage terms<UiIcon name="arrow" size={16} /></Link></div>
      </section>

      </aside>
      </div>
    </section>
  );
}
