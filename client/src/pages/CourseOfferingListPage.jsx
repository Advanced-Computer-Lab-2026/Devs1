import ContentSkeleton from "../components/ContentSkeleton";
import TableSearch from "../components/TableSearch";
import DirectoryPagination from "../components/DirectoryPagination";
import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { operationToast } from "../utils/operationToast";
import { getAcademicTerms } from "../api/academicTermApi";
import { listCatalogueCourses } from "../api/catalogueApi";
import {
  COURSE_OFFERING_REQUEST_TIMEOUT_MS,
  deleteCourseOffering,
  getCourseOfferingErrorMessage,
  listCourseOfferings,
} from "../api/courseOfferingApi";
import AdvisingDirectoryLayout from "./AdvisingDirectoryLayout";
import "./courseOfferingDirectory.css";
import "./directoryScrollbar.css";
import ConfirmDialog from "./ConfirmDialog";
import DuplicateOfferingsModal from "./DuplicateOfferingsModal";
import { MAJORS, PUBLICATION_STATUSES, statusLabel } from "./courseOfferingConstants";

const EMPTY_FILTERS = {
  academicTerm: "",
  course: "",
  publicationStatus: "",
  major: "",
  semester: "",
  studyGroup: "",
  schedulableOnly: false,
};

// Requirement 23 scopes viewing to a single academic term, so the term is
// resolved before any offering is requested.
const termLabel = (term) => `${term.academicYear} ${statusLabel(term.season)}`;

export default function CourseOfferingListPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const savedList = location.state?.courseOfferingList;
  const [filters, setFilters] = useState(() => savedList?.filters || EMPTY_FILTERS);
  const [offerings, setOfferings] = useState([]);
  const [searchQuery, setSearchQuery] = useState(() => savedList?.searchQuery || "");
  const [pageSize, setPageSize] = useState(() => savedList?.pageSize || 10);
  const [pagination, setPagination] = useState(() => ({ filters, search: searchQuery, page: savedList?.page || 1 }));
  const tableScrollRef = useRef(null);
  const [courses, setCourses] = useState([]);
  const [terms, setTerms] = useState([]);
  const [selectedTermLabel, setSelectedTermLabel] = useState("");
  const [termResolved, setTermResolved] = useState(false);
  const [reload, setReload] = useState(0);
  const [message, setMessage] = useState("");
  const [messageType, setMessageType] = useState("error");
  const [pendingDelete, setPendingDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [showDuplicateModal, setShowDuplicateModal] = useState(false);
  // Starts true because the first load runs on mount.
  const [loading, setLoading] = useState(true);

  // Reference data for the filter dropdowns, plus resolving which term the page
  // opens on. The offerings request waits for this to finish.
  useEffect(() => {
    let cancelled = false;

    listCatalogueCourses()
      .then((response) => {
        if (!cancelled) setCourses(response.data.courses);
      })
      .catch(() => {
        if (!cancelled) setCourses([]);
      });

    const resolveTerm = async () => {
      let availableTerms;
      let termLoadFailed = false;

      try {
        const response = await getAcademicTerms({
          timeout: COURSE_OFFERING_REQUEST_TIMEOUT_MS,
        });
        availableTerms = response.data.terms || [];
      } catch (error) {
        availableTerms = [];
        termLoadFailed = true;
        setMessageType("error");
        setMessage(
          getCourseOfferingErrorMessage(error, "Unable to load academic terms.")
        );
      }

      if (cancelled) return;

      setTerms(availableTerms);

      // An empty term filter means all academic terms. A term is selected only
      // when navigation restores a filtered list or focuses on one after creation.
      let defaultTerm = null;
      const returnTerm = location.state?.courseOfferingList?.filters?.academicTerm || location.state?.academicTerm;
      const createdTerm = returnTerm
        ? availableTerms.find((term) => String(term._id) === String(returnTerm))
        : null;
      if (createdTerm) defaultTerm = createdTerm;

      if (cancelled) return;

      if (defaultTerm) {
        const id = String(defaultTerm._id);
        setFilters((current) => current.academicTerm === id ? current : ({ ...current, academicTerm: id }));
        setSelectedTermLabel(termLabel(defaultTerm));
      } else if (availableTerms.length === 0 && !termLoadFailed) {
        setMessageType("error");
        setMessage(
          "No academic term exists yet. Create one before viewing course offerings."
        );
        setLoading(false);
      }

      setTermResolved(true);
    };

    Promise.resolve().then(resolveTerm);

    return () => {
      cancelled = true;
    };
  }, [location.state?.academicTerm, location.state?.courseOfferingList?.filters?.academicTerm]);

  // Serialises the in-flight request so a stale response can be ignored without
  // any synchronous setState in the effect body.
  const requestSerial = useRef(0);

  useEffect(() => {
    // An empty term filter requests offerings across all academic terms.
    if (!termResolved) return undefined;

    const serial = requestSerial.current + 1;
    requestSerial.current = serial;

    const params = Object.fromEntries(
      Object.entries(filters).filter(
        ([, value]) => value !== "" && value !== false
      )
    );

    listCourseOfferings(params)
      .then((response) => {
        if (requestSerial.current !== serial) return;
        setOfferings(response.data.offerings);
        setLoading(false);
      })
      .catch((error) => {
        if (requestSerial.current !== serial) return;
        setMessageType("error");
        setMessage(getCourseOfferingErrorMessage(error, "Unable to load course offerings."));
        setLoading(false);
      });

    return () => undefined;
  }, [filters, termResolved, reload]);

  const update = (event) => {
    const { name, value, type, checked } = event.target;
    setMessage("");
    // Loading is set from the event handler, not from the effect, so React
    // never sees a synchronous state update while the effect runs.
    setLoading(true);
    setFilters((current) => ({
      ...current,
      [name]: type === "checkbox" ? checked : value,
    }));
  };

  // The selected term is the headline of requirement 23, so its label is kept
  // for the heading and the empty state.
  const handleTermChange = (event) => {
    const termId = event.target.value;
    const term = terms.find((item) => String(item._id) === termId);

    setMessage("");
    setLoading(true);
    setSelectedTermLabel(term ? termLabel(term) : "");
    setFilters((current) => ({ ...current, academicTerm: termId }));
  };

  // The server refuses to delete an offering that still has students assigned,
  // and its message explains what to move first.
  const confirmDelete = async () => {
    if (!pendingDelete) return;
    setDeleting(true);
    try {
      const response = await deleteCourseOffering(pendingDelete.id);
      setOfferings((current) => current.filter((offering) => offering.id !== pendingDelete.id));
      operationToast.success({
        title: "Course offering deleted",
        description: response.data?.message || `${pendingDelete.label} was deleted.`,
      });
    } catch (error) {
      setMessageType("error");
      setMessage(getCourseOfferingErrorMessage(error, "Unable to delete the course offering."));
    } finally {
      setDeleting(false);
      setPendingDelete(null);
    }
  };

  const query = searchQuery.trim().toLowerCase();
  const filteredOfferings = offerings.filter(({ courseDetails }) => !query ||
    courseDetails?.code?.toLowerCase().includes(query) || courseDetails?.name?.toLowerCase().includes(query));
  const totalPages = Math.max(1, Math.ceil(filteredOfferings.length / pageSize));
  const page = Math.min(pagination.filters === filters && pagination.search === searchQuery ? pagination.page : 1, totalPages);
  const firstIndex = (page - 1) * pageSize;
  const visibleOfferings = filteredOfferings.slice(firstIndex, firstIndex + pageSize);
  const offeringNavigationState = { courseOfferingList: { filters, searchQuery, pageSize, page } };

  const pageTo = (nextPage) => {
    setPagination({ filters, search: searchQuery, page: nextPage });
    tableScrollRef.current?.scrollTo({ top: 0 });
  };

  const offeringFilters = (
      <div className="directory-record-filters">
        <div className="directory-record-filters">
          <div className="filter-field">
            <label htmlFor="academicTerm">
              Academic term
            </label>
            <select
              id="academicTerm"
              name="academicTerm"
              value={filters.academicTerm}
              onChange={handleTermChange}
            >
              <option value="">
                All academic terms
              </option>
              {terms.map((term) => (
                <option key={term._id} value={term._id}>
                  {termLabel(term)}
                </option>
              ))}
            </select>
          </div>

          <div className="filter-field">
            <label htmlFor="course">Course</label>
            <select id="course" name="course" value={filters.course} onChange={update}>
              <option value="">All courses in this term</option>
              {courses.map((course) => (
                <option key={course.id} value={course.id}>
                  {course.code} — {course.name}
                </option>
              ))}
            </select>
          </div>

          <div className="filter-field">
            <label htmlFor="publicationStatus">Publication status</label>
            <select id="publicationStatus" name="publicationStatus" value={filters.publicationStatus} onChange={update}>
              <option value="">Any status</option>
              {PUBLICATION_STATUSES.map((status) => (
                <option key={status} value={status}>{statusLabel(status)}</option>
              ))}
            </select>
          </div>

          <div className="filter-field">
            <label htmlFor="major">Eligible major</label>
            <select id="major" name="major" value={filters.major} onChange={update}>
              <option value="">Any major</option>
              {MAJORS.map((major) => <option key={major} value={major}>{major}</option>)}
            </select>
          </div>

          <div className="filter-field">
            <label htmlFor="semester">Eligible semester</label>
            <input id="semester" name="semester" type="number" min="1" max="10" value={filters.semester} onChange={update} />
          </div>

          <div className="filter-field">
            <label htmlFor="studyGroup">Eligible study group</label>
            <input id="studyGroup" name="studyGroup" value={filters.studyGroup} onChange={update} />
          </div>
        </div>

        <div className="filter-actions">
          <label className="checkbox-label">
            <span>Only published offerings</span>
            <input type="checkbox" name="schedulableOnly" checked={filters.schedulableOnly} onChange={update} />
          </label>
        </div>
      </div>
  );

  return (
    <div className="course-offering-directory">
    <AdvisingDirectoryLayout
      title="Course Offerings"
      headerSearch={<TableSearch label="Search course offerings">
        <input aria-label="Search offerings by course code or title" placeholder="Search course code or title…"
          value={searchQuery} onChange={event => {
            setSearchQuery(event.target.value);
            setPagination({ filters, search: event.target.value, page: 1 });
            tableScrollRef.current?.scrollTo({ top: 0 });
          }} />
      </TableSearch>}
      filters={offeringFilters}
      filterHeaderAction={(
        <button type="button" className="offering-filter-reset" aria-label="Reset filters" title="Reset filters"
          onClick={() => {
            setMessage("");
            setSelectedTermLabel("");
            if (Object.values(filters).some((value) => value !== "" && value !== false)) setLoading(true);
            setFilters(EMPTY_FILTERS);
          }}>
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 10a9 9 0 1 1 2 8M3 4v6h6" />
          </svg>
        </button>
      )}
      busy={loading}
      headerStudentCount={loading ? "Loading…" : query ? `${filteredOfferings.length} of ${offerings.length} offerings` : `${offerings.length} offering${offerings.length === 1 ? "" : "s"}`}
      filterAdjacentAction={(
        <div className="offering-directory-actions">
          <button type="button" className="page-back-button" onClick={() => setShowDuplicateModal(true)}
            aria-label="Duplicate offerings" title="Duplicate offerings">
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><rect x="8" y="8" width="12" height="13" rx="2" /><path d="M16 8V3H3v13h5" /></svg>
            <span>Duplicate</span>
          </button>
          <Link className="page-back-button" to="/admin/course-offerings/new" aria-label="New offering" title="New offering">
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
              <path d="M12 5v14M5 12h14" />
            </svg>
            <span>New offering</span>
          </Link>
        </div>
      )}
    >
      <DuplicateOfferingsModal
        isOpen={showDuplicateModal}
        onClose={() => setShowDuplicateModal(false)}
        terms={terms}
        currentTermId={filters.academicTerm}
        onDuplicated={({ targetTermId }) => {
          const targetTerm = terms.find((t) => String(t._id) === String(targetTermId));
          if (targetTerm) {
            setSelectedTermLabel(termLabel(targetTerm));
          }
          setFilters((current) => ({
            ...current,
            academicTerm: targetTermId,
          }));
          setLoading(true);
        }}
      />

      <ConfirmDialog
        isOpen={Boolean(pendingDelete)}
        title={`Delete ${pendingDelete?.label || "this offering"}?`}
        description="This permanently removes the offering and all of its lecture, tutorial and lab slots. It cannot be undone."
        confirmLabel="Delete offering"
        busy={deleting}
        onConfirm={confirmDelete}
        onCancel={() => setPendingDelete(null)}
      />

      {message ? (
        <p
          className={`offering-directory-feedback is-${messageType}`}
          role={messageType === "error" ? "alert" : "status"}
        >
          {message}
          {messageType === "error" && <button type="button" className="advisor-plan-action action-text-button" disabled={loading} onClick={() => {
            setMessage(""); setLoading(true); setReload((value) => value + 1);
          }}>Retry</button>}
        </p>
      ) : null}

      {loading ? <ContentSkeleton variant="table" tableClassName="advisor-plans-table advisor-directory-table offering-directory-table" tableWrapClassName="advisor-plans-table-wrap directory-scrollbar" refreshing={offerings.length > 0} columns={["Course", "Academic term", "Status", "Instructors", "Eligible groups", "Capacity", "Available slots", "Actions"]} label="Loading course offerings..." /> : null}

      {!loading && !message && offerings.length > 0 && filteredOfferings.length === 0 ? (
        <p className="admin-hint">No course offerings match your search. Try a different course code or title.</p>
      ) : null}

      {!loading && !message && !filters.academicTerm && offerings.length === 0 ? (
        <p className="admin-hint">
          No course offerings match the current filters. Adjust the filters or create a new offering.
        </p>
      ) : null}

      {!loading && !message && offerings.length === 0 && filters.academicTerm ? (
        <p className="admin-hint">
          No course offerings match the selected filters for {selectedTermLabel}. Adjust the filters or create a new offering.
        </p>
      ) : null}

      {filteredOfferings.length > 0 ? (
        <div ref={tableScrollRef} className="advisor-plans-table-wrap directory-scrollbar" role="group" aria-label="Course offerings table" tabIndex={0}>
          <table className="advisor-plans-table advisor-directory-table offering-directory-table" aria-labelledby="advisor-directory-heading">
            <thead><tr>
              {['Course', 'Academic term', 'Status', 'Instructors', 'Eligible groups', 'Capacity', 'Available slots', 'Actions'].map((label) => <th scope="col" key={label}>{label}</th>)}
            </tr></thead>
            <tbody>
              {visibleOfferings.map((offering) => (
                <tr key={offering.id} className="offering-directory-row" tabIndex={0}
                  aria-label={`View ${offering.courseDetails?.code || "course offering"} details`}
                  onClick={(event) => {
                    if (event.target.closest("a, button, details, input, select, textarea")) return;
                    navigate(`/admin/course-offerings/${offering.id}`, { state: offeringNavigationState });
                  }}
                  onKeyDown={(event) => {
                    if (event.target !== event.currentTarget) return;
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      navigate(`/admin/course-offerings/${offering.id}`, { state: offeringNavigationState });
                    }
                  }}>
                  <td>
                    <Link className="cell-primary" to={`/admin/course-offerings/${offering.id}`} state={offeringNavigationState}>{offering.courseDetails?.code || "Course"}</Link>
                    <span className="cell-secondary">{offering.courseDetails?.name || "Course name unavailable"}</span>
                  </td>
                  <td>{offering.academicTermDetails ? termLabel(offering.academicTermDetails) : "Term unavailable"}</td>
                  <td><span className={`status-badge status-${offering.publicationStatus.toLowerCase()}`}>{statusLabel(offering.publicationStatus)}</span></td>
                  <td>{offering.instructors.length ? offering.instructors.map((instructor) => instructor.fullName).join(", ") : "None assigned"}</td>
                  <td>{offering.eligibleGroups.length ? (
                    <div className="offering-eligible-groups">
                      {offering.eligibleGroups.map((group) => (
                        <span className="cell-secondary" key={`${group.major}-${group.semester}-${group.studyGroup}`}>{group.major} S{group.semester} / {group.studyGroup}</span>
                      ))}
                    </div>
                  ) : "None listed"}</td>
                  <td>
                    <span className="cell-primary">{offering.totalAssignedStudents} / {offering.totalCapacity} assigned</span>
                    <span className="cell-secondary">{offering.totalRemainingCapacity} remaining</span>
                  </td>
                  <td>
                    <dl className="offering-slot-counts">
                      {[["LECTURE", "Lectures"], ["TUTORIAL", "Tutorials"], ["LAB", "Labs"]].map(([type, label]) => (
                        <div key={type}>
                          <dt>{label}</dt>
                          <dd>{offering.curriculum?.actualSlotCounts?.[type] ?? offering.groups.filter((group) => group.type === type).length}</dd>
                        </div>
                      ))}
                    </dl>
                  </td>
                  <td className="cell-action">
                    <div className="offering-row-actions">
                    <Link className="offering-icon-action is-edit" to={`/admin/course-offerings/${offering.id}/edit`} state={offeringNavigationState}
                      aria-label={`Edit ${offering.courseDetails?.code || "offering"}`} title="Edit offering">
                      <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                        <path d="m16 3 5 5-12 12-6 1 1-6L16 3ZM14 5l5 5" />
                      </svg>
                    </Link>
                    <button className="offering-icon-action is-delete" type="button" title="Delete offering"
                      aria-label={`Delete ${offering.courseDetails?.code || "offering"}`}
                      onClick={() => setPendingDelete({ id: offering.id, label: offering.courseDetails?.code || "this offering" })}>
                      <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7" />
                      </svg>
                    </button>
                    </div>
                  </td>
                </tr>
              ))}
              <tr className="advisor-plans-grid-fill" aria-hidden="true"><td /><td /><td /><td /><td /><td /><td /><td /></tr>
            </tbody>
          </table>
        </div>
      ) : null}
      {filteredOfferings.length > 0 ? (
        <DirectoryPagination arrows label="Course offering pages" noun="offerings" pagination={{
          page, pageSize, totalPages, firstIndex, total: filteredOfferings.length, pageTo,
          changePageSize: (size) => { setPageSize(size); pageTo(1); },
        }} />
      ) : null}
    </AdvisingDirectoryLayout>
    </div>
  );
}
