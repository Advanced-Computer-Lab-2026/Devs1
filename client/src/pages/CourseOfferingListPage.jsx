import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { getAcademicTerms } from "../api/academicTermApi";
import { listCatalogueCourses } from "../api/catalogueApi";
import {
  COURSE_OFFERING_REQUEST_TIMEOUT_MS,
  deleteCourseOffering,
  getCourseOfferingErrorMessage,
  listCourseOfferings,
} from "../api/courseOfferingApi";
import AdminPageShell from "./AdminPageShell";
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

const countsSummary = (curriculum) => {
  if (!curriculum) return "Curriculum counts unavailable";

  const { requiredSlotCounts: requiredSlots, actualGroupCounts: actual } = curriculum;
  return ["LECTURE", "TUTORIAL", "LAB"]
    .map((type) => `${actual[type]} ${type.toLowerCase()} group(s), ${requiredSlots[type]} slot(s)/group`)
    .join(" · ");
};

export default function CourseOfferingListPage() {
  const location = useLocation();
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [offerings, setOfferings] = useState([]);
  const [courses, setCourses] = useState([]);
  const [terms, setTerms] = useState([]);
  const [selectedTermLabel, setSelectedTermLabel] = useState("");
  const [termResolved, setTermResolved] = useState(false);
  const [message, setMessage] = useState(location.state?.message || "");
  // Messages handed over via navigation state are success confirmations.
  const [messageType, setMessageType] = useState("success");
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
      // when navigation explicitly asks to focus on one after creation.
      let defaultTerm = null;
      const createdTerm = location.state?.academicTerm
        ? availableTerms.find((term) => String(term._id) === String(location.state.academicTerm))
        : null;
      if (createdTerm) defaultTerm = createdTerm;

      if (cancelled) return;

      if (defaultTerm) {
        const id = String(defaultTerm._id);
        setFilters((current) => ({ ...current, academicTerm: id }));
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
  }, [location.state?.academicTerm]);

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
  }, [filters, termResolved]);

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
      setMessageType("success");
      setMessage(response.data?.message || "Course offering deleted successfully.");
    } catch (error) {
      setMessageType("error");
      setMessage(getCourseOfferingErrorMessage(error, "Unable to delete the course offering."));
    } finally {
      setDeleting(false);
      setPendingDelete(null);
    }
  };

  return (
    <AdminPageShell
      eyebrow="COURSE OFFERINGS"
      title={selectedTermLabel ? `${selectedTermLabel} offerings.` : "Course offerings."}
      description="Every catalogue course delivered in the selected academic term, with its instructors, eligible groups and lecture, tutorial and lab slots."
    >
      <div className="offering-hero-action">
        <button
          type="button"
          className="offering-duplicate-button"
          onClick={() => setShowDuplicateModal(true)}
          title="Duplicate course offerings from a previous term"
        >
          <span>Duplicate offerings</span>
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="5" y="4" width="14" height="17" rx="2" /><path d="M9 4.5V3h6v1.5M9 10h6M9 14h6" /></svg>
        </button>
        <Link
          className="primary-button offering-new-button"
          to="/admin/course-offerings/new"
        >
          New offering <span aria-hidden="true">+</span>
        </Link>
      </div>

      <DuplicateOfferingsModal
        isOpen={showDuplicateModal}
        onClose={() => setShowDuplicateModal(false)}
        terms={terms}
        currentTermId={filters.academicTerm}
        onDuplicated={({ targetTermId, result }) => {
          const targetTerm = terms.find((t) => String(t._id) === String(targetTermId));
          if (targetTerm) {
            setSelectedTermLabel(termLabel(targetTerm));
          }
          setFilters((current) => ({
            ...current,
            academicTerm: targetTermId,
          }));
          const hasConflicts = (result.copied || []).some(
            (c) => c.conflictFlags && c.conflictFlags.length > 0
          );
          setMessageType(hasConflicts ? "info" : "success");
          setMessage(result.message);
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
          className={`feedback feedback-${messageType}`}
          role={messageType === "error" ? "alert" : "status"}
        >
          {message}
        </p>
      ) : null}

      <section className="admin-panel">
        <div className="filter-grid">
          <div className="filter-field">
            <label htmlFor="academicTerm">
              Academic term <span className="required-marker">*</span>
            </label>
            <select
              id="academicTerm"
              name="academicTerm"
              value={filters.academicTerm}
              onChange={handleTermChange}
              required
            >
              <option value="" disabled>
                Select an academic term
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
            <input type="checkbox" name="schedulableOnly" checked={filters.schedulableOnly} onChange={update} />
            Only published (schedulable) offerings
          </label>
          <button
            className="ghost-button"
            type="button"
            onClick={() => {
              setMessage("");
              setSelectedTermLabel("");
              const hasActiveFilters = Object.values(filters).some(
                (value) => value !== "" && value !== false
              );
              if (hasActiveFilters) setLoading(true);
              setFilters(EMPTY_FILTERS);
            }}
          >
            Reset filters
          </button>
        </div>
      </section>

      {loading ? <p className="admin-hint loading-indicator">Loading course offerings...</p> : null}

      {!loading && !filters.academicTerm && offerings.length === 0 ? (
        <p className="admin-hint">
          No course offerings are available yet.
        </p>
      ) : null}

      {!loading && offerings.length === 0 && filters.academicTerm ? (
        <p className="admin-hint">
          No course offering has been created for {selectedTermLabel} yet. Use
          &ldquo;New offering&rdquo; to add the first one.
        </p>
      ) : null}

      <div className="offering-list">
        {offerings.map((offering) => (
          <article className="offering-card" key={offering.id}>
            <header className="offering-card-header">
              <div>
                <h2>
                  <Link
                    className="detail-list-name"
                    to={`/admin/course-offerings/${offering.id}`}
                  >
                    {offering.courseDetails?.code || "Course"}
                  </Link>
                </h2>
                <p className="offering-subtitle">
                  {offering.courseDetails?.name || "Course name unavailable"}
                </p>
              </div>
              <div className="offering-header-meta">
                <span className={`status-badge status-${offering.publicationStatus.toLowerCase()}`}>
                  {statusLabel(offering.publicationStatus)}
                </span>
                <span className="term-badge">
                  {offering.academicTermDetails
                    ? `${offering.academicTermDetails.academicYear} · ${statusLabel(offering.academicTermDetails.season)}`
                    : "Term unavailable"}
                </span>
              </div>
            </header>

            <p
              className={`curriculum-note${offering.curriculum?.isComplete ? "" : " is-incomplete"}`}
            >
              <strong>Curriculum sheet</strong>
              {countsSummary(offering.curriculum)}
            </p>

            <p className="offering-fact">
              <strong>Instructors</strong>{" "}
              {offering.instructors.length > 0
                ? offering.instructors.map((instructor) => instructor.fullName).join(", ")
                : "None assigned"}
            </p>
            <p className="offering-fact">
              <strong>Eligible groups</strong>{" "}
              {offering.eligibleGroups.length > 0
                ? offering.eligibleGroups
                    .map((group) => `${group.major} S${group.semester} / ${group.studyGroup}`)
                    .join(" · ")
                : "None listed"}
            </p>
            <p className="offering-fact">
              <strong>Capacity</strong>{" "}
              {offering.totalAssignedStudents} / {offering.totalCapacity} assigned ·{" "}
              {offering.totalRemainingCapacity} remaining
            </p>

            {offering.curriculumWarnings.map((warning) => (
              <p className="offering-fact" key={warning}>{warning}</p>
            ))}

            {offering.conflictFlags.length > 0 ? (
              <p className="offering-conflicts">
                {offering.conflictFlags.map((flag) => (
                  <span className="conflict-badge" key={flag}>
                    {flag.replace(/_/g, " ")}
                  </span>
                ))}
              </p>
            ) : null}

            <table className="group-table">
              <caption className="visually-hidden">Lecture, tutorial and lab slots</caption>
              <thead>
                <tr>
                  <th>Type</th>
                  <th>Frequency</th>
                  <th>Major</th>
                  <th>Group</th>
                  <th>Day</th>
                  <th>Time</th>
                  <th>Room</th>
                  <th>Max</th>
                  <th>Assigned</th>
                  <th>Remaining</th>
                </tr>
              </thead>
              <tbody>
                {offering.groups.map((group) => (
                  <tr key={group.id}>
                    <td>{statusLabel(group.type)}</td>
                    <td>{group.frequency === "BIWEEKLY" ? "Biweekly" : "Weekly"}</td>
                    <td>{group.major || "—"}</td>
                    <td>{group.groupNumber}</td>
                    <td>{statusLabel(group.day)}</td>
                    <td>{group.startTime} – {group.endTime}</td>
                    <td>{group.room}</td>
                    <td>{group.maximumCapacity}</td>
                    <td>{group.assignedStudentCount}</td>
                    <td>{group.remainingCapacity}</td>
                  </tr>
                ))}
                {offering.groups.length === 0 ? (
                  <tr>
                    <td colSpan="10" className="group-empty">No slots recorded yet.</td>
                  </tr>
                ) : null}
              </tbody>
            </table>

            <footer className="offering-card-footer">
              <Link className="text-link" to={`/admin/course-offerings/${offering.id}`}>
                View all details and slots
              </Link>
              <Link
                className="text-link"
                to={`/admin/course-offerings/${offering.id}/edit`}
              >
                Edit offering
              </Link>
              <button
                className="text-link danger-link"
                type="button"
                onClick={() =>
                  setPendingDelete({
                    id: offering.id,
                    label: offering.courseDetails?.code || "this offering",
                  })
                }
              >
                Delete offering
              </button>
            </footer>
          </article>
        ))}
      </div>
    </AdminPageShell>
  );
}
