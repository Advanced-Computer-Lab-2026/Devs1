import ContentSkeleton from "../components/ContentSkeleton";
import { formatTime } from "../utils/timeFormat";
import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { getApiErrorMessage } from "../api/authApi";
import { operationToast } from "../utils/operationToast";
import { getAcademicTermById } from "../api/academicTermApi";
import { deleteCourseOffering, getCourseOffering } from "../api/courseOfferingApi";
import AdminPageShell from "./AdminPageShell";
import ConfirmDialog from "./ConfirmDialog";
import { COMPONENT_TYPES, statusLabel } from "./courseOfferingConstants";

const formatDate = (value) => {
  if (!value) return "—";
  return new Date(value).toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
};

const formatWindow = (value) => (value ? formatDate(value) : "—");

const deadlineRow = (title, entry) => {
  if (!entry) return null;

  const state = entry.isPassed
    ? "passed"
    : entry.isOpen
      ? "open"
      : "upcoming";

  return (
    <tr key={title}>
      <td>{title}</td>
      <td>
        {entry.startDate ? `${formatWindow(entry.startDate)} → ` : ""}
        {formatWindow(entry.deadline || entry.endDate)}
      </td>
      <td>
        <span className={`status-badge status-${state}`}>{state}</span>
      </td>
    </tr>
  );
};

export default function CourseOfferingDetailPage() {
  const { offeringId } = useParams();
  const navigate = useNavigate();
  const location = useLocation();

  const [offering, setOffering] = useState(null);
  const [deadlines, setDeadlines] = useState(null);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    let cancelled = false;

    getCourseOffering(offeringId)
      .then((response) => {
        if (cancelled) return;
        setOffering(response.data.offering);
        setLoading(false);
      })
      .catch((error) => {
        if (cancelled) return;
        setMessage(getApiErrorMessage(error, "Unable to load this course offering."));
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [offeringId]);

  // Term deadlines come from the academic-terms API and are purely additive:
  // a failure here must not stop the offering from being shown.
  useEffect(() => {
    if (!offering?.academicTerm) return undefined;

    let cancelled = false;

    getAcademicTermById(offering.academicTerm)
      .then((response) => {
        if (!cancelled) setDeadlines(response.data.deadlineStatus || null);
      })
      .catch(() => {
        if (!cancelled) setDeadlines(null);
      });

    return () => {
      cancelled = true;
    };
  }, [offering]);

  const handleDelete = async () => {
    setDeleting(true);
    try {
      const response = await deleteCourseOffering(offeringId);
      operationToast.success({ title: "Course offering deleted", description: response.data?.message || "The offering was removed." });
      navigate("/admin/course-offerings", {
        replace: true,
        state: location.state?.courseOfferingList
          ? { courseOfferingList: location.state.courseOfferingList }
          : { academicTerm: offering.academicTerm },
      });
    } catch (error) {
      setMessage(getApiErrorMessage(error, "Unable to delete the course offering."));
      setDeleting(false);
      setConfirmingDelete(false);
    }
  };

  if (loading) {
    return (
      <AdminPageShell eyebrow="COURSE OFFERING" title="Loading offering...">
        <ContentSkeleton variant="details" fields={8} label="Please wait while the offering is loaded." />
      </AdminPageShell>
    );
  }

  if (!offering) {
    return (
      <AdminPageShell
        eyebrow="COURSE OFFERING"
        title="Course offering."
      >
        <p className="feedback feedback-error" role="alert">
          {message || "This course offering could not be found."}
        </p>
      </AdminPageShell>
    );
  }

  return (
    <AdminPageShell
      eyebrow="OFFERING DETAIL"
      title={`${offering.courseDetails?.code || "Course offering"}.`}
      description={`${offering.courseDetails?.name || ""}${
        offering.courseDetails?.creditHours
          ? ` · ${offering.courseDetails.creditHours} credit hours`
          : ""
      }`}
      actions={
        <div className="home-nav">
          <Link
            className="primary-button action-button"
            to={`/admin/course-offerings/${offering.id}/edit`}
            state={location.state}
          >
            Edit offering <span aria-hidden="true">→</span>
          </Link>
          <button
            className="ghost-button action-button danger-button action-text-button"
            type="button"
            onClick={() => setConfirmingDelete(true)}
          >
            Delete offering
          </button>
        </div>
      }
    >
      <ConfirmDialog
        isOpen={confirmingDelete}
        title={`Delete ${offering.courseDetails?.code || "this offering"}?`}
        description="This permanently removes the offering and all of its lecture, tutorial and lab slots. It cannot be undone."
        confirmLabel="Delete offering"
        busy={deleting}
        onConfirm={handleDelete}
        onCancel={() => setConfirmingDelete(false)}
      />

      {message ? (
        <p className="feedback feedback-error" role="alert">{message}</p>
      ) : null}

      <section className="admin-panel">
        <div className="detail-header">
          <div>
            <p className="detail-label">Academic term</p>
            <p className="detail-value">
              {offering.academicTermDetails
                ? `${offering.academicTermDetails.academicYear} · ${statusLabel(
                    offering.academicTermDetails.season
                  )}`
                : "Unavailable"}
            </p>
          </div>
          <div>
            <p className="detail-label">Publication status</p>
            <p className="detail-value">
              <span
                className={`status-badge status-${offering.publicationStatus.toLowerCase()}`}
              >
                {statusLabel(offering.publicationStatus)}
              </span>
            </p>
          </div>
          <div>
            <p className="detail-label">Schedulable</p>
            <p className="detail-value">
              <span
                className={`status-badge status-${offering.isSchedulable ? "published" : "draft"}`}
              >
                {offering.isSchedulable ? "Yes" : "No"}
              </span>
            </p>
          </div>
        </div>

        <p className="detail-note">
          {offering.isSchedulable
            ? "This offering is published, so students may be scheduled into it."
            : "This offering is not published, so it cannot be scheduled. Publish it to make it available."}
        </p>
      </section>

      {deadlines ? (
        <section className="admin-panel">
          <h3 className="panel-title">Term deadlines</h3>
          <table className="group-table">
            <caption className="visually-hidden">
              Registration, advising and schedule swap deadlines
            </caption>
            <thead>
              <tr>
                <th>Activity</th>
                <th>Window</th>
                <th>State</th>
              </tr>
            </thead>
            <tbody>
              {deadlineRow("Registration", deadlines.registration)}
              {deadlineRow("Advising", deadlines.advising)}
              {deadlineRow("Whole schedule swap", deadlines.wholeScheduleSwap)}
            </tbody>
          </table>
        </section>
      ) : null}

      <section className="admin-panel">
        <h3 className="panel-title">Curriculum sheet compliance</h3>
        {offering.curriculum ? (
          <>
            <p
              className={`curriculum-note${
                offering.curriculum.isComplete ? "" : " is-incomplete"
              }`}
            >
              <strong>MET / DMET curriculum</strong>
              {COMPONENT_TYPES.map(
                (type) =>
                  ` ${offering.curriculum.actualGroupCounts[type]} ${type.toLowerCase()} group(s), ${offering.curriculum.requiredSlotCounts[type]} slot(s)/group`
              ).join(" ·")}
            </p>
            {offering.curriculumWarnings.map((warning) => (
              <p className="detail-note" key={warning}>{warning}</p>
            ))}
          </>
        ) : (
          <p className="admin-hint">Curriculum counts are unavailable.</p>
        )}
      </section>

      <section className="admin-panel">
        <h3 className="panel-title">Assigned instructors</h3>
        {offering.instructors.length > 0 ? (
          <ul className="detail-list">
            {offering.instructors.map((instructor) => (
              <li key={instructor.email}>
                <span className="detail-list-name">{instructor.fullName}</span>
                <span className="detail-list-meta">{instructor.email} · {instructor.role === "TA" ? "TA" : "Doctor"}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="admin-hint">No instructors assigned.</p>
        )}
      </section>

      <section className="admin-panel">
        <h3 className="panel-title">Eligible major and semester groups</h3>
        {offering.eligibleGroups.length > 0 ? (
          <ul className="detail-list">
            {offering.eligibleGroups.map((group) => (
              <li key={`${group.major}-${group.semester}-${group.studyGroup}`}>
                <span className="detail-list-name">
                  {group.major} · Semester {group.semester}
                </span>
                <span className="detail-list-meta">Study group {group.studyGroup}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="admin-hint">No eligible groups listed.</p>
        )}
      </section>

      {offering.conflictFlags.length > 0 ? (
        <section className="admin-panel">
          <h3 className="panel-title">Conflicts</h3>
          <p className="offering-conflicts">
            {offering.conflictFlags.map((flag) => (
              <span className="conflict-badge" key={flag}>
                {flag.replace(/_/g, " ")}
              </span>
            ))}
          </p>
          <p className="detail-note">
            These slots clash with another offering in the same term. They are
            recorded for review and do not block saving.
          </p>
        </section>
      ) : null}

      <section className="admin-panel">
        <h3 className="panel-title">
          Lecture, tutorial and lab slots ({offering.groups.length})
        </h3>

        <div className="detail-totals">
          <div>
            <p className="detail-label">Maximum capacity</p>
            <p className="detail-value">{offering.totalCapacity}</p>
          </div>
          <div>
            <p className="detail-label">Assigned students</p>
            <p className="detail-value">{offering.totalAssignedStudents}</p>
          </div>
          <div>
            <p className="detail-label">Remaining capacity</p>
            <p className="detail-value">{offering.totalRemainingCapacity}</p>
          </div>
        </div>

        <table className="group-table">
          <caption className="visually-hidden">All lecture, tutorial and lab slots</caption>
          <thead>
            <tr>
              <th>Type</th>
              <th>Frequency</th>
              <th>Major</th>
              <th>Slot number</th>
              <th>Lecture number</th>
              <th>Day</th>
              <th>Start</th>
              <th>End</th>
              <th>Room</th>
              <th>Max capacity</th>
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
                <td>{group.type === "TUTORIAL" ? group.lectureGroupNumber : "—"}</td>
                <td>{statusLabel(group.day)}</td>
                <td>{formatTime(group.startTime)}</td>
                <td>{formatTime(group.endTime)}</td>
                <td>{group.room}</td>
                <td>{group.maximumCapacity}</td>
                <td>{group.assignedStudentCount}</td>
                <td>{group.remainingCapacity}</td>
              </tr>
            ))}
            {offering.groups.length === 0 ? (
              <tr>
                <td colSpan="12" className="group-empty">
                  No slots recorded for this offering yet.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </section>

      <p className="detail-note">
        Created {formatDate(offering.createdAt)}
        {offering.updatedAt && offering.updatedAt !== offering.createdAt
          ? ` · Last updated ${formatDate(offering.updatedAt)}`
          : ""}
      </p>
    </AdminPageShell>
  );
}
