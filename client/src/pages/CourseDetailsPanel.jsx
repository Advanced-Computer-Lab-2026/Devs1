import ContentSkeleton from "../components/ContentSkeleton";
import { formatTime } from "../utils/timeFormat";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { getApiErrorMessage } from "../api/authApi";
import { getStudentCourseDetails } from "../api/scheduleApi";

// Requirement 33: Details for the selected registered course.
export default function CourseDetailsPanel({ courseId, courseCode, courseName, isMandatory, studentId, selectionVersion }) {
  const detailsRef = useRef(null);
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

  useLayoutEffect(() => {
    if (!courseDetails || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return undefined;
    const panel = detailsRef.current.closest(".schedule-details-panel");
    const elements = panel.querySelectorAll(".group-detail, .course-details-summary, .schedule-course-title-row, .modal-subtitle, .schedule-details-clear");
    const animations = [...elements].map((element) => {
      const isCard = element.matches(".group-detail, .course-details-summary");
      const shadowProperty = isCard ? "boxShadow" : "filter";
      const restingShadow = getComputedStyle(element)[shadowProperty];
      const floatingShadow = isCard ? "0 12px 20px rgb(16 43 46 / 18%)" : "drop-shadow(0 5px 6px rgb(16 43 46 / 18%))";
      return element.animate([
        { transform: "translateY(0) scale(1)", [shadowProperty]: restingShadow, easing: "cubic-bezier(.45,0,.55,1)" },
        { transform: "translateY(-6px) scale(1.004)", [shadowProperty]: floatingShadow, offset: 0.45, easing: "cubic-bezier(.45,0,.55,1)" },
        { transform: "translateY(0) scale(1)", [shadowProperty]: restingShadow },
      ], { duration: 900, easing: "linear" });
    });
    return () => animations.forEach((animation) => animation.cancel());
  }, [courseDetails, selectionVersion]);

  const formatGroupDetails = (groups, componentType) => {
    if (!groups?.length) return null;

    return groups.map((group, idx) => (
      <section key={idx} className="group-detail">
        <h3 className="section-title">Assigned {componentType}</h3>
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
              {formatTime(group.startTime)} – {formatTime(group.endTime)}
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
      </section>
    ));
  };

  return (
    <section ref={detailsRef} className="schedule-course-details" aria-label={courseName}>
        <div className="modal-header">
          <div className="modal-title-section">
            <div className="schedule-course-title-row">
              <h2 className="modal-title">{courseCode}</h2>
              {(courseDetails?.isMandatory ?? isMandatory) && <ul className="standard-student-schedule-tags schedule-details-mandatory"><li>Mandatory</li></ul>}
            </div>
            <p className="modal-subtitle">{courseName}</p>
          </div>
        </div>

        <div className="modal-content">
          {loading ? (
            <div className="admin-panel">
              <ContentSkeleton variant="details" fields={6} label="Loading course details..." />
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
              </div>

              {formatGroupDetails(courseDetails.lectures, "Lecture")}
              {formatGroupDetails(courseDetails.tutorials, "Tutorial")}
              {formatGroupDetails(courseDetails.labs, "Lab")}
            </>
          ) : null}
        </div>

    </section>
  );
}
