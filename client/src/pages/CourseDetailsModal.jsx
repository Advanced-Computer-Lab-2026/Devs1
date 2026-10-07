import { useEffect, useState } from "react";
import { getApiErrorMessage } from "../api/authApi";
import { getStudentCourseDetails } from "../api/scheduleApi";

// Requirement 33: Modal for displaying course details (lecture, tutorial, lab)
export default function CourseDetailsModal({ courseId, courseCode, courseName, studentId, onClose }) {
  const [courseDetails, setCourseDetails] = useState(null);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");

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

  const formatGroupDetails = (groups) => {
    if (!groups || groups.length === 0) {
      return <p className="admin-hint">No groups assigned</p>;
    }

    return groups.map((group, idx) => (
      <div key={idx} className="group-detail">
        <div className="group-info-grid">
          <div className="group-info-item">
            <span className="group-label">Group {group.groupNumber}</span>
          </div>
          <div className="group-info-item">
            <span className="group-label">Day</span>
            <span className="group-value">{group.day}</span>
          </div>
          <div className="group-info-item">
            <span className="group-label">Time</span>
            <span className="group-value">
              {group.startTime} – {group.endTime}
            </span>
          </div>
          <div className="group-info-item">
            <span className="group-label">Room</span>
            <span className="group-value">{group.room}</span>
          </div>
          <div className="group-info-item">
            <span className="group-label">Capacity</span>
            <span className="group-value">{group.maximumCapacity}</span>
          </div>
        </div>
      </div>
    ));
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <dialog className="modal-dialog" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-title-section">
            <h2 className="modal-title">{courseCode}</h2>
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

        <div className="modal-content">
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
                <h3 className="section-title">Lectures</h3>
                {formatGroupDetails(courseDetails.lectures)}
              </section>

              {/* Tutorials */}
              <section className="modal-section">
                <h3 className="section-title">Tutorials</h3>
                {formatGroupDetails(courseDetails.tutorials)}
              </section>

              {/* Labs */}
              <section className="modal-section">
                <h3 className="section-title">Labs</h3>
                {formatGroupDetails(courseDetails.labs)}
              </section>
            </>
          ) : null}
        </div>

        <div className="modal-footer">
          <button className="primary-button" type="button" onClick={onClose}>
            Close
          </button>
        </div>
      </dialog>
    </div>
  );
}
