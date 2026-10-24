import { useEffect, useState } from "react";
import { getApiErrorMessage } from "../api/authApi";
import { getStudentCourseDetails } from "../api/scheduleApi";
import useDialogFocus from "../components/useDialogFocus";

// Requirement 33: Modal for displaying course details (lecture, tutorial, lab)
export default function CourseDetailsModal({ courseId, courseCode, courseName, studentId, onClose }) {
  const dialogRef = useDialogFocus();
  const [courseDetails, setCourseDetails] = useState(null);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  useEffect(() => {
    let cancelled = false;

    getStudentCourseDetails(courseId, studentId)
      .then((response) => {
        if (!cancelled) {
          setCourseDetails(response.data);
          setLoading(false);
        }
      })
      .catch((error) => {
        if (!cancelled) {
          setMessage(getApiErrorMessage(error, "Unable to load course details."));
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [courseId, studentId]);

  const formatGroupDetails = (groups, componentType, plannedHours) => {
    if (!groups || groups.length === 0) {
      if (plannedHours === 0) {
        return <p className="admin-hint">No {componentType.toLowerCase()} sessions for this course.</p>;
      }
      return <p className="admin-hint">No {componentType.toLowerCase()} group assigned yet.</p>;
    }

    return groups.map((group, idx) => (
      <div key={idx} className="group-detail">
        <div className="group-info-grid">
          <div className="group-info-item">
            <span className="group-label">{componentType} group</span>
            <span className="group-value">{group.groupNumber}</span>
          </div>
          <div className="group-info-item">
            <span className="group-label">Day</span>
            <span className="group-value">{group.day}</span>
          </div>
          {componentType === "Lecture" ? (
            <div className="group-info-item">
              <span className="group-label">Frequency</span>
              <span className="group-value">
                {group.frequency === "BIWEEKLY" ? "Biweekly" : "Weekly"}
              </span>
            </div>
          ) : null}
          <div className="group-info-item">
            <span className="group-label">Time</span>
            <span className="group-value">
              {group.startTime} – {group.endTime}
            </span>
          </div>
          <div className="group-info-item">
            <span className="group-label">Room</span>
            <span className="group-value">{group.room || "TBD"}</span>
          </div>
          <div className="group-info-item">
            <span className="group-label">Enrolled / Capacity</span>
            <span className="group-value">
              {group.assignedStudentCount ?? 0} / {group.maximumCapacity ?? "—"}
            </span>
          </div>
        </div>
      </div>
    ));
  };

  return (
    <div
      className="modal-overlay schedule-course-overlay"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="course-modal-title"
    >
      <div className="modal-dialog schedule-course-dialog" ref={dialogRef} tabIndex={-1} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-title-section">
            <h2 className="modal-title" id="course-modal-title">{courseCode}</h2>
            <p className="modal-subtitle">{courseName}</p>
          </div>
          <button
            className="modal-close"
            type="button"
            onClick={onClose}
            aria-label="Close modal"
          >
            ✕
          </button>
        </div>

        <div className="schedule-course-body" aria-busy={loading}>
          {loading ? (
            <div className="admin-panel">
              <p className="admin-hint loading-indicator">Loading course details...</p>
            </div>
          ) : message ? (
            <div className="admin-panel error-panel">
              <p className="feedback feedback-error" role="alert">
                {message}
              </p>
            </div>
          ) : courseDetails ? (
            <>
              {/* Course Summary */}
              <div className="course-details-summary">
                <div className="summary-item">
                  <span className="summary-label">Credit Hours</span>
                  <span className="summary-value">{courseDetails.creditHours}</span>
                </div>
                <div className="summary-item">
                  <span className="summary-label">Lecture Hours</span>
                  <span className="summary-value">{courseDetails.lectureHours}</span>
                </div>
                <div className="summary-item">
                  <span className="summary-label">Tutorial Hours</span>
                  <span className="summary-value">{courseDetails.tutorialHours}</span>
                </div>
                <div className="summary-item">
                  <span className="summary-label">Lab Hours</span>
                  <span className="summary-value">{courseDetails.labHours}</span>
                </div>
                {courseDetails.isMandatory && (
                  <div className="summary-item">
                    <span className="mandatory-badge">Mandatory</span>
                  </div>
                )}
              </div>

              {/* Lectures */}
              <section className="modal-section">
                <h3 className="section-title">Assigned Lecture</h3>
                {formatGroupDetails(courseDetails.lectures, "Lecture", courseDetails.lectureHours)}
              </section>

              {/* Tutorials */}
              <section className="modal-section">
                <h3 className="section-title">Assigned Tutorial</h3>
                {formatGroupDetails(courseDetails.tutorials, "Tutorial", courseDetails.tutorialHours)}
              </section>

              {/* Labs */}
              <section className="modal-section">
                <h3 className="section-title">Assigned Lab</h3>
                {formatGroupDetails(courseDetails.labs, "Lab", courseDetails.labHours)}
              </section>
            </>
          ) : null}
        </div>

        <div className="modal-footer">
          <button className="primary-button" type="button" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
