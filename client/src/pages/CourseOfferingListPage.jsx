import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { getApiErrorMessage } from "../api/authApi";
import { listAcademicTerms, listCatalogueCourses } from "../api/catalogueApi";
import { listCourseOfferings } from "../api/courseOfferingApi";
import AdminPageShell from "./AdminPageShell";
import { MAJORS, PUBLICATION_STATUSES, statusLabel } from "./courseOfferingConstants";

const EMPTY_FILTERS = {
  course: "",
  academicTerm: "",
  publicationStatus: "",
  major: "",
  semester: "",
  studyGroup: "",
  schedulableOnly: false,
};

const countsSummary = (curriculum) => {
  if (!curriculum) return "Curriculum counts unavailable";

  const { requiredGroupCounts: required, actualGroupCounts: actual } = curriculum;
  return ["LECTURE", "TUTORIAL", "LAB"]
    .map((type) => `${actual[type]}/${required[type]} ${type.toLowerCase()}`)
    .join(" · ");
};

export default function CourseOfferingListPage() {
  const location = useLocation();
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [offerings, setOfferings] = useState([]);
  const [courses, setCourses] = useState([]);
  const [terms, setTerms] = useState([]);
  const [message, setMessage] = useState(location.state?.message || "");
  // Starts true because the first load runs on mount.
  const [loading, setLoading] = useState(true);

  // Reference data for the filter dropdowns, loaded once on mount.
  useEffect(() => {
    let cancelled = false;

    listCatalogueCourses()
      .then((response) => {
        if (!cancelled) setCourses(response.data.courses);
      })
      .catch(() => {
        if (!cancelled) setCourses([]);
      });

    listAcademicTerms()
      .then((response) => {
        if (!cancelled) setTerms(response.data.terms);
      })
      .catch(() => {
        if (!cancelled) setTerms([]);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  // Serialises the in-flight request so a stale response can be ignored without
  // any synchronous setState in the effect body.
  const requestSerial = useRef(0);

  useEffect(() => {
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
        setMessage(getApiErrorMessage(error, "Unable to load course offerings."));
        setLoading(false);
      });

    return () => undefined;
  }, [filters]);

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

  return (
    <AdminPageShell
      title="Course offerings."
      description="Every catalogue course delivered in one academic term, with its instructors, eligible groups and lecture, tutorial and lab slots."
      actions={
        <Link className="primary-button action-button" to="/admin/course-offerings/new">
          New offering <span aria-hidden="true">+</span>
        </Link>
      }
    >
      {message ? (
        <p className="feedback feedback-success" role="status">{message}</p>
      ) : null}

      <section className="admin-panel">
        <div className="filter-grid">
          <label htmlFor="course">Course</label>
          <select id="course" name="course" value={filters.course} onChange={update}>
            <option value="">All courses</option>
            {courses.map((course) => (
              <option key={course.id} value={course.id}>
                {course.code} — {course.name}
              </option>
            ))}
          </select>

          <label htmlFor="academicTerm">Academic term</label>
          <select id="academicTerm" name="academicTerm" value={filters.academicTerm} onChange={update}>
            <option value="">All terms</option>
            {terms.map((term) => (
              <option key={term.id} value={term.id}>{term.label}</option>
            ))}
          </select>

          <label htmlFor="publicationStatus">Publication status</label>
          <select id="publicationStatus" name="publicationStatus" value={filters.publicationStatus} onChange={update}>
            <option value="">Any status</option>
            {PUBLICATION_STATUSES.map((status) => (
              <option key={status} value={status}>{statusLabel(status)}</option>
            ))}
          </select>

          <label htmlFor="major">Eligible major</label>
          <select id="major" name="major" value={filters.major} onChange={update}>
            <option value="">Any major</option>
            {MAJORS.map((major) => <option key={major} value={major}>{major}</option>)}
          </select>

          <label htmlFor="semester">Eligible semester</label>
          <input id="semester" name="semester" type="number" min="1" max="10" value={filters.semester} onChange={update} />

          <label htmlFor="studyGroup">Eligible study group</label>
          <input id="studyGroup" name="studyGroup" value={filters.studyGroup} onChange={update} />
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
              setLoading(true);
              setFilters(EMPTY_FILTERS);
            }}
          >
            Reset filters
          </button>
        </div>
      </section>

      {loading ? <p className="admin-hint">Loading course offerings...</p> : null}
      {!loading && offerings.length === 0 ? (
        <p className="admin-hint">No course offering matches the selected filters yet.</p>
      ) : null}

      <div className="offering-list">
        {offerings.map((offering) => (
          <article className="offering-card" key={offering.id}>
            <header className="offering-card-header">
              <div>
                <h2>{offering.courseDetails?.code || "Course"}</h2>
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
                    <td colSpan="8" className="group-empty">No slots recorded yet.</td>
                  </tr>
                ) : null}
              </tbody>
            </table>

            <footer className="offering-card-footer">
              <Link className="text-link" to={`/admin/course-offerings/${offering.id}/edit`}>
                Edit offering and slots
              </Link>
            </footer>
          </article>
        ))}
      </div>
    </AdminPageShell>
  );
}
