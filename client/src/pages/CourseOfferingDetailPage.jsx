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
import HistoryBackLink from "../components/HistoryBackLink";
import "./advisorGraduationPlans.css";
import "./coordinatorGraduationPlans.css";
import "./directoryScrollbar.css";
import "./courseOfferingDetail.css";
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
      <OfferingDetailLayout title="Course offering" loading
        sidebar={<ContentSkeleton variant="details" fields={8} label="Loading offering details..." />}>
        <div className="offering-detail-table-scroll directory-scrollbar">
          <ContentSkeleton variant="table" tableClassName="group-table" columns={["Type", "Frequency", "Major", "Slot number", "Lecture number", "Day", "Start", "End", "Room", "Max capacity", "Assigned", "Remaining"]} label="Loading offering slots..." />
        </div>
      </OfferingDetailLayout>
    );
  }

  if (!offering) {
    return (
      <OfferingDetailLayout title="Course offering"
        sidebar={<p className="feedback feedback-error" role="alert">{message || "This course offering could not be found."}</p>} />
    );
  }

  return (
    <OfferingDetailLayout
      title={offering.courseDetails?.code || "Course offering"}
      description={`${offering.courseDetails?.name || ""}${offering.courseDetails?.creditHours ? ` · ${offering.courseDetails.creditHours} credit hours` : ""}`}
      slotCount={offering.groups.length}
      overlay={
      <ConfirmDialog
        isOpen={confirmingDelete}
        title={`Delete ${offering.courseDetails?.code || "this offering"}?`}
        description="This permanently removes the offering and all of its lecture, tutorial and lab slots. It cannot be undone."
        confirmLabel="Delete offering"
        busy={deleting}
        onConfirm={handleDelete}
        onCancel={() => setConfirmingDelete(false)}
      />
      }
      actions={
        <>
          <Link className="page-back-button offering-detail-edit" to={`/admin/course-offerings/${offering.id}/edit`} state={location.state}>Edit offering <span aria-hidden="true">→</span></Link>
          <button className="page-back-button offering-detail-delete" type="button" onClick={() => setConfirmingDelete(true)}>Delete offering</button>
        </>
      }
      sidebar={
        <>
          {message ? <p className="feedback feedback-error" role="alert">{message}</p> : null}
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
          {deadlines ? (<section className="admin-panel">
          <h3 className="panel-title">Term deadlines</h3>
          <div className="offering-detail-deadlines-scroll directory-scrollbar" tabIndex={0} role="region" aria-label="Term deadlines">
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
</div>
        </section>) : null}
        </>
      }
    >

      {offering.conflictFlags.length > 0 ? (<section className="admin-panel">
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
        </section>) : null}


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

        <div className="offering-detail-table-scroll directory-scrollbar" role="region" aria-label="Course offering slots" tabIndex={0}>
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
        </div>

      <p className="detail-note offering-detail-timestamps">
        Created {formatDate(offering.createdAt)}
        {offering.updatedAt && offering.updatedAt !== offering.createdAt ? ` · Last updated ${formatDate(offering.updatedAt)}` : ""}
      </p>
    </OfferingDetailLayout>
  );
}

function OfferingDetailLayout({ title, description, actions, sidebar, children, overlay, slotCount, loading = false }) {
  return (
    <div className="offering-detail-page">
      <AdminPageShell title={title} hideHeader hideHeading>
        {overlay}
        <div className={`offering-detail-layout${children ? "" : " is-single"}`}>
          <section className="advisor-plan-block offering-detail-summary" aria-labelledby="offering-detail-title" aria-busy={loading}>
            <header className="advisor-plan-block-heading offering-detail-heading">
              <div className="advisor-plans-home-slot">
                <div className="advisor-plans-home-cutout">
                  <HistoryBackLink to="/admin/course-offerings" className="page-back-button"><span aria-hidden="true">←</span>Back</HistoryBackLink>
                </div>
              </div>
              <div className="offering-detail-heading-title">
                <h1 id="offering-detail-title">{title}</h1>
                {description ? <p>{description}</p> : null}
              </div>
            </header>
            <div className="advisor-plan-block-body offering-detail-summary-body directory-scrollbar">{sidebar}</div>
          </section>
          {children ? (
            <section className="advisor-plan-block offering-detail-slots" aria-labelledby="offering-detail-slots-title" aria-busy={loading}>
              <header className="advisor-plan-block-heading offering-detail-heading">
                <h2 id="offering-detail-slots-title" className="offering-detail-heading-title">Lecture, tutorial and lab slots{slotCount !== undefined ? ` (${slotCount})` : ""}</h2>
                {actions ? <div className="advisor-plans-home-slot coordinator-filter-slot"><div className="advisor-plans-home-cutout coordinator-filter-cutout offering-detail-actions">{actions}</div></div> : null}
              </header>
              <div className="advisor-plan-block-body offering-detail-slots-body">{children}</div>
            </section>
          ) : null}
        </div>
      </AdminPageShell>
    </div>
  );
}
