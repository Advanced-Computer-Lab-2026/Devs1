import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { getAcademicTerms } from "../api/academicTermApi";
import { COURSE_OFFERING_REQUEST_TIMEOUT_MS, deleteCourseOffering, getCourseOfferingErrorMessage, listCourseOfferings } from "../api/courseOfferingApi";
import AdminPageShell from "./AdminPageShell";
import ConfirmDialog from "./ConfirmDialog";
import DuplicateOfferingsModal from "./DuplicateOfferingsModal";
import FilterPanel from "../components/FilterPanel";
import UiIcon from "../components/UiIcon";
import "./offeringWorkspace.css";
import { MAJORS, PUBLICATION_STATUSES, statusLabel } from "./courseOfferingConstants";

const EMPTY_FILTERS = { academicTerm: "", publicationStatus: "", major: "", semester: "", studyGroup: "", schedulableOnly: false };
const termLabel = (term) => `${term.academicYear} ${statusLabel(term.season)}`;

export default function CourseOfferingListPage() {
  const location = useLocation();
  const [filters, setFilters] = useState(() => ({ ...EMPTY_FILTERS,
    publicationStatus: PUBLICATION_STATUSES.includes(location.state?.publicationStatus) ? location.state.publicationStatus : "" }));
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState(null);
  const previewTrigger = useRef(null);
  const [offerings, setOfferings] = useState([]);
  const [terms, setTerms] = useState([]);
  const [termsLoaded, setTermsLoaded] = useState(false);
  // Only a create/duplicate return needs the term lookup before its list read.
  // Ordinary visits can load their records and filter options in parallel.
  const [termResolved, setTermResolved] = useState(() => !location.state?.academicTerm);
  const [message, setMessage] = useState(location.state?.message || "");
  const [messageType, setMessageType] = useState("success");
  const [pendingDelete, setPendingDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [showDuplicateModal, setShowDuplicateModal] = useState(false);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const [termAttempt, setTermAttempt] = useState(0);
  const [termError, setTermError] = useState("");
  const [loadError, setLoadError] = useState("");
  const requestSerial = useRef(0);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    getAcademicTerms({ timeout: COURSE_OFFERING_REQUEST_TIMEOUT_MS, signal: controller.signal }).then(({ data }) => {
      if (cancelled) return;
      const available = data.terms || [];
      setTerms(available);
      setTermError("");
      const created = available.find((term) => String(term._id) === String(location.state?.academicTerm));
      if (created) setFilters((current) => ({ ...current, academicTerm: String(created._id) }));
    }).catch((error) => {
      if (cancelled) return;
      setTermError(getCourseOfferingErrorMessage(error, "Unable to load academic terms."));
    }).finally(() => { if (!cancelled) { setTermResolved(true); setTermsLoaded(true); } });
    return () => { cancelled = true; controller.abort(); };
  }, [location.state?.academicTerm, termAttempt]);

  useEffect(() => {
    if (!termResolved) return undefined;
    const serial = ++requestSerial.current;
    const controller = new AbortController();
    const params = Object.fromEntries(Object.entries(filters).filter(([, value]) => value !== "" && value !== false));
    listCourseOfferings(params, { signal: controller.signal }).then(({ data }) => {
      if (requestSerial.current === serial) { setOfferings(data.offerings); setLoadError(""); setLoading(false); }
    }).catch((error) => {
      if (requestSerial.current !== serial || controller.signal.aborted) return;
      setLoadError(getCourseOfferingErrorMessage(error, "Unable to load course offerings."));
      setLoading(false);
    });
    return () => { requestSerial.current += 1; controller.abort(); };
  }, [filters, termResolved, attempt]);

  const update = (event) => {
    const { name, value, type, checked } = event.target;
    requestSerial.current += 1;
    setMessage(""); setLoading(true);
    setFilters((current) => ({ ...current, [name]: type === "checkbox" ? checked : value }));
  };
  const resetFilters = () => {
    requestSerial.current += 1;
    setMessage(""); setLoading(true); setFilters({ ...EMPTY_FILTERS });
  };
  const confirmDelete = async () => {
    if (!pendingDelete || deleting) return;
    setDeleting(true);
    try {
      const response = await deleteCourseOffering(pendingDelete.id);
      setOfferings((current) => current.filter((offering) => offering.id !== pendingDelete.id));
      setMessageType("success"); setMessage(response.data?.message || "Course offering deleted successfully.");
    } catch (error) {
      setMessageType("error"); setMessage(getCourseOfferingErrorMessage(error, "Unable to delete the course offering."));
    } finally { setDeleting(false); setPendingDelete(null); }
  };
  const visibleOfferings = offerings.filter((offering) => `${offering.courseDetails?.code || ""} ${offering.courseDetails?.name || ""}`.toLowerCase().includes(search.trim().toLowerCase()));
  const activeCount = Object.values(filters).filter((value) => value !== "" && value !== false).length;
  const selected = visibleOfferings.find((entry) => entry.id === selectedId);
  const showPreview = Boolean(selected && !loading && !loadError);
  const preview = (offering, event) => {
    previewTrigger.current = event.currentTarget;
    setSelectedId(offering.id);
    requestAnimationFrame(() => {
      document.getElementById("offering-preview-title")?.focus({ preventScroll: true });
      if (window.innerWidth < 1100) document.getElementById("offering-preview")?.scrollIntoView({ behavior: "instant", block: "start" });
    });
  };
  const closePreview = () => { setSelectedId(null); previewTrigger.current?.focus(); };

  return (
    <AdminPageShell eyebrow="ACADEMIC RECORDS" title="Course offerings" description="Find a course offering, check its capacity and publication status, then open its teaching groups and details." actions={<><button type="button" className="secondary-button" onClick={() => setShowDuplicateModal(true)}>Duplicate offerings</button><Link className="primary-button" to="/admin/course-offerings/new">New offering <span aria-hidden="true">+</span></Link></>}>
      {showDuplicateModal && <DuplicateOfferingsModal isOpen onClose={() => setShowDuplicateModal(false)} terms={terms} currentTermId={filters.academicTerm} onDuplicated={({ targetTermId, result }) => {
        requestSerial.current += 1;
        setFilters((current) => ({ ...current, academicTerm: targetTermId }));
        setMessageType((result.copied || []).some((copy) => copy.conflictFlags?.length > 0) ? "info" : "success");
        setMessage(result.message); setLoading(true);
      }} />}
      <ConfirmDialog isOpen={Boolean(pendingDelete)} title={`Delete ${pendingDelete?.label || "this offering"}?`} description="This permanently removes the offering and all its lecture, tutorial and lab slots. This action cannot be undone." confirmLabel="Delete offering" busy={deleting} onConfirm={confirmDelete} onCancel={() => setPendingDelete(null)} />
      {message && <div className={`feedback feedback-${messageType}`} role={messageType === "error" ? "alert" : "status"}>{message}</div>}
      {termError && <div className="feedback feedback-error" role="alert">{termError} <button type="button" className="ghost-button" onClick={() => { setTermError(""); setTermsLoaded(false); setTermAttempt((value) => value + 1); }}>Retry academic terms</button></div>}
      {loadError && <div className="feedback feedback-error" role="alert">{loadError} <button type="button" className="ghost-button" onClick={() => { setLoading(true); setAttempt((value) => value + 1); }}>Try again</button></div>}
      <div className={`offering-workbench${showPreview ? " has-preview" : ""}`}>
      <section className="offering-results-surface" aria-label="Find course offerings">
      <div className="offering-search-toolbar">
        <div className="offering-search"><label htmlFor="offering-search">Find a course offering</label><div className="offering-search-input"><UiIcon name="search" size={19} /><input id="offering-search" type="search" placeholder="Course code or name" value={search} onChange={(event) => setSearch(event.target.value)} />{search && <button type="button" aria-label="Clear course search" onClick={() => { setSearch(""); document.getElementById("offering-search")?.focus(); }}>×</button>}</div></div>
        <FilterPanel activeCount={activeCount} onReset={resetFilters}>
          <div className="offering-filter-fields">
            <label>Academic term<select name="academicTerm" value={filters.academicTerm} onChange={update} disabled={!termsLoaded}><option value="">{termsLoaded ? "All academic terms" : "Loading academic terms…"}</option>{terms.map((term) => <option key={term._id} value={term._id}>{termLabel(term)}</option>)}</select></label>
            <label>Publication status<select name="publicationStatus" value={filters.publicationStatus} onChange={update}><option value="">Any status</option>{PUBLICATION_STATUSES.map((status) => <option key={status} value={status}>{statusLabel(status)}</option>)}</select></label>
            <label>Eligible major<select name="major" value={filters.major} onChange={update}><option value="">Any major</option>{MAJORS.map((major) => <option key={major} value={major}>{major}</option>)}</select></label>
            <label>Eligible semester<input name="semester" type="number" min="1" max="10" value={filters.semester} onChange={update} /></label>
            <label>Eligible study group<input name="studyGroup" value={filters.studyGroup} onChange={update} /></label>
            <label className="checkbox-label"><input type="checkbox" name="schedulableOnly" checked={filters.schedulableOnly} onChange={update} />Published offerings only</label>
          </div>
        </FilterPanel>
      </div>
      <div className="list-caption" aria-live="polite"><span>{loading ? "Loading offerings…" : loadError ? "Offerings unavailable" : `${visibleOfferings.length} offering${visibleOfferings.length === 1 ? "" : "s"}${search ? ` matching “${search}”` : ""}`}</span>{activeCount > 0 && <span>{activeCount} active filter{activeCount === 1 ? "" : "s"}</span>}</div>
      {loading ? <p className="admin-hint loading-indicator" role="status">Loading course offerings…</p> : loadError ? null : <section className="workspace-section"><div className="table-scroll"><table className="offerings-table"><caption className="visually-hidden">Course offerings and publication status. Select Details to open a preview.</caption><thead><tr><th scope="col">Course</th><th scope="col">Academic term</th><th scope="col">Status</th><th scope="col">Places available</th><th scope="col" className="actions-column">Details</th></tr></thead><tbody>
        {visibleOfferings.map((offering) => {
          const warningCount = (offering.curriculumWarnings?.length || 0) + (offering.conflictFlags?.length || 0);
          return <tr key={offering.id} className={selectedId === offering.id ? "is-selected" : ""}><th scope="row"><strong className="offering-course-code">{offering.courseDetails?.code || "Course"}</strong><span className="cell-secondary">{offering.courseDetails?.name || "Course name unavailable"}</span></th><td>{offering.academicTermDetails ? termLabel(offering.academicTermDetails) : "Term unavailable"}</td><td><span className={`status-badge status-${offering.publicationStatus.toLowerCase()}`}>{statusLabel(offering.publicationStatus)}</span>{warningCount > 0 && <span className="offering-note">Needs review</span>}</td><td><strong>{offering.totalRemainingCapacity ?? "—"}</strong><span className="cell-secondary">of {offering.totalCapacity ?? "—"} places</span></td><td className="actions-column"><button className="offering-preview-button" type="button" aria-controls="offering-preview" aria-expanded={selected?.id === offering.id} aria-label={`Details for ${offering.courseDetails?.code || "course offering"}`} onClick={(event) => preview(offering, event)}>Details<UiIcon name="arrow" size={15} /></button></td></tr>;
        })}
        {visibleOfferings.length === 0 && <tr><td colSpan="5"><div className="table-empty-state"><strong>{offerings.length === 0 && !activeCount && !search ? "No course offerings yet" : "No matching offerings"}</strong><p>{search || activeCount ? "Try another search or reset the filters." : "Create an offering to assign instructors, groups and teaching slots."}</p>{(search || activeCount > 0) && <button type="button" className="ghost-button" onClick={() => { setSearch(""); resetFilters(); }}>Clear search and filters</button>}</div></td></tr>}
      </tbody></table></div></section>}
      </section>
      <aside className="offering-preview" id="offering-preview" hidden={!showPreview} aria-label="Offering preview" onKeyDown={(event) => { if (event.key === "Escape" && selected) { event.preventDefault(); closePreview(); } }}>
        {showPreview ? <>
          <div className="offering-preview-top"><span>Selected offering</span><button type="button" aria-label="Close offering preview" onClick={closePreview}>×</button></div>
          <span className="offering-preview-icon"><UiIcon name="book" size={25} /></span>
          <h2 id="offering-preview-title" tabIndex={-1}>{selected.courseDetails?.code}</h2>
          <p className="offering-preview-name">{selected.courseDetails?.name}</p>
          <p className="offering-preview-term">{selected.academicTermDetails ? termLabel(selected.academicTermDetails) : "Term unavailable"}</p>
          <dl className="offering-preview-facts">
            <div><dt>Publication</dt><dd>{statusLabel(selected.publicationStatus)}</dd></div>
            <div><dt>Setup</dt><dd>{selected.curriculum?.isComplete ? "Complete" : "Needs attention"}</dd></div>
            <div><dt>Students assigned</dt><dd>{selected.totalAssignedStudents ?? "—"}</dd></div>
            <div><dt>Places available</dt><dd>{selected.totalRemainingCapacity ?? "—"} / {selected.totalCapacity ?? "—"}</dd></div>
          </dl>
          {((selected.curriculumWarnings?.length || 0) + (selected.conflictFlags?.length || 0)) > 0 && <p className="offering-preview-notice">This offering has setup notices. Open it to review the affected groups.</p>}
          <div className="offering-preview-actions"><Link className="primary-button" to={`/admin/course-offerings/${selected.id}`}>Open offering<UiIcon name="arrow" size={16} /></Link><Link className="secondary-button" to={`/admin/course-offerings/${selected.id}/edit`}>Edit offering</Link><button className="text-link danger-link" type="button" onClick={() => setPendingDelete({ id: selected.id, label: selected.courseDetails?.code || "this offering" })}>Delete offering</button></div>
        </> : null}
      </aside>
      </div>
    </AdminPageShell>
  );
}
