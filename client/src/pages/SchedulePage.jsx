import { formatTime } from "../utils/timeFormat";
import { useEffect, useRef, useState } from "react";
import { useParams, Link } from "react-router-dom";
import { getApiErrorMessage } from "../api/authApi";
import { operationToast } from "../utils/operationToast";
import { downloadSchedulePdf, getStudentSchedule } from "../api/scheduleApi";
import { getMyProfile } from "../api/profileApi";
import { getActiveAcademicTerm } from "../api/academicTermApi";
import { readBlobErrorMessage } from "../api/advisingApi";
import { useAuth } from "../context/useAuth";
import AppPageShell from "./AppPageShell";
import CourseDetailsModal from "./CourseDetailsModal";
import ActivityGroupLabels from "./ActivityGroupLabels";
import SlotChangeRequestForm from "./SlotChangeRequestForm";
import AdvisingScheduleProcessingPanel from "./AdvisingScheduleProcessingPanel";
import "./schedule.css";
import "./coordinator.css";

// Status display labels for different schedule states
const STATUS_LABELS = {
  NOT_STARTED: "Not started",
  DRAFT: "Draft (incomplete)",
  READY_FOR_STUDENT_REVIEW: "Ready for your review",
  CHANGE_REQUEST_PENDING: "Awaiting response to changes",
  PENDING_APPROVAL: "Pending approval",
  AWAITING_PAYMENT_CHOICE: "Awaiting payment choice",
  DEFERRED_TO_NEXT_INSTALLMENT: "Deferred to next installment",
  READY_TO_PROCESS: "Ready to process",
  PROCESSED: "Processed",
  REOPENED: "Reopened",
};

const SCHEDULE_TYPE_LABELS = {
  STANDARD: "Standard Schedule",
  ADVISING: "Advising Schedule",
};

function WeeklyCalendar({ activities, daysOff, onActivityClick }) {
  const dayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

  // Group activities by day
  const activitiesByDay = {};
  dayNames.forEach((day) => {
    activitiesByDay[day] = [];
  });

  activities.forEach((activity) => {
    activitiesByDay[activity.dayName] = activitiesByDay[activity.dayName] || [];
    activitiesByDay[activity.dayName].push(activity);
  });

  // Sort activities within each day by start time
  Object.keys(activitiesByDay).forEach((day) => {
    activitiesByDay[day].sort((a, b) => a.startTime.localeCompare(b.startTime));
  });

  return (
    <div className="weekly-calendar">
      {dayNames.map((day) => (
        <div key={day} className="calendar-day">
          <div className="day-header">
            <h3 className="day-name">{day}</h3>
            {daysOff.includes(day) && <span className="day-off-badge">Off</span>}
          </div>

          <div className="day-activities">
            {activitiesByDay[day] && activitiesByDay[day].length > 0 ? (
              activitiesByDay[day].map((activity, idx) => (
                <div
                  key={idx}
                  className={`activity-slot${onActivityClick ? " is-clickable" : ""}`}
                  onClick={() => onActivityClick && onActivityClick(activity)}
                  role={onActivityClick ? "button" : undefined}
                  tabIndex={onActivityClick ? 0 : undefined}
                  onKeyDown={
                    onActivityClick
                      ? (e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            onActivityClick(activity);
                          }
                        }
                      : undefined
                  }
                  title={onActivityClick ? `View details for ${activity.courseCode}` : undefined}
                >
                  <div className="activity-type-badge" data-type={activity.type.toLowerCase()}>
                    {activity.type}{activity.frequency === "BIWEEKLY" ? " · BIWEEKLY" : ""}
                  </div>
                  <div className="activity-content">
                    <div className="activity-course">
                      <strong>{activity.courseCode}</strong> · {activity.courseName}
                    </div>
                    <ActivityGroupLabels activity={activity} />
                    <div className="activity-time">
                      {formatTime(activity.startTime)} – {formatTime(activity.endTime)}
                    </div>
                    <div className="activity-room">
                      <span aria-hidden="true">📍</span> {activity.room}
                    </div>
                  </div>
                </div>
              ))
            ) : (
              <div className="empty-day">No classes scheduled</div>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

function CourseSummary({ courses, registeredCreditHours, onCourseClick }) {
  if (!courses || courses.length === 0) {
    return null;
  }

  return (
    <div className="admin-panel course-summary-panel">
      <div className="panel-header">
        <h2 className="panel-title">Registered Courses</h2>
        <span className="section-meta">
          {courses.length} course{courses.length === 1 ? "" : "s"} · {registeredCreditHours} credit
          hours
        </span>
      </div>

      <div className="courses-list">
        {courses.map((course) => course.kind === "BACHELOR_PROJECT" ? (
          // Requirement 60: the bachelor project is listed like a course, with
          // weekly supervisor meetings instead of lecture, tutorial and lab groups.
          <div key={course.courseId} className="course-item bachelor-course-item">
            <div className="course-code">{course.code}</div>
            <div className="course-details">
              <div className="course-name">{course.name}</div>
              <div className="course-meta">
                Bachelor project · supervised by {course.supervisor} · {course.meetingsPerWeek} meeting
                {course.meetingsPerWeek === 1 ? "" : "s"} per week
              </div>
            </div>
          </div>
        ) : (
          <div
            key={course.courseId}
            className="course-item"
            onClick={() => onCourseClick(course)}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onCourseClick(course);
              }
            }}
          >
            <div className="course-code">{course.code}</div>
            <div className="course-details">
              <div className="course-name">{course.name}</div>
              <div className="course-meta">
                {course.creditHours} credit hours
                {course.isMandatory && <span className="mandatory-badge">Mandatory</span>}
              </div>
            </div>
            <button
              type="button"
              className="course-action-btn"
              onClick={(e) => {
                e.stopPropagation();
                onCourseClick(course);
              }}
              aria-label={`View lecture, tutorial, and lab details for ${course.code}`}
            >
              View details <span aria-hidden="true">→</span>
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

// Requirement 31: Display a student's weekly schedule
export default function SchedulePage() {
  const { studentId } = useParams();
  const { user } = useAuth();
  // Requirement 80: each viewed student has its own read/mutation lifecycle,
  // including when navigation returns to a previously viewed student.
  return <ScheduleView key={`${user?.id || ""}:${user?.role || ""}:${studentId || "me"}`} />;
}

function ScheduleView() {
  const { studentId } = useParams();
  const { user } = useAuth();
  const isStudent = user?.role === "STUDENT";
  const [studentType, setStudentType] = useState(user?.studentType || null);
  const isAdvisor = user?.role === "ADVISOR";
  const isCoordinator = user?.role === "COORDINATOR";
  const isAdministrator = user?.role === "ADMINISTRATOR";

  const [schedule, setSchedule] = useState(null);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [selectedCourse, setSelectedCourse] = useState(null);
  const [downloading, setDownloading] = useState(false);
  const downloadRef = useRef(false);
  const [swapDeadline, setSwapDeadline] = useState(null);
  const [swapDeadlineError, setSwapDeadlineError] = useState("");
  const [swapClock, setSwapClock] = useState(() => Date.now());
  const swapDeadlinePassed = Boolean(swapDeadline && swapClock > new Date(swapDeadline).getTime());
  // Requirement 80: keep a confirmed status even if its separate view refresh
  // fails, and prevent late refreshes from replacing another student's view.
  const scheduleChangeRef = useRef(0);

  useEffect(() => {
    if (!isStudent || user?.studentType) return undefined;
    let cancelled = false;
    getMyProfile()
      .then((response) => {
        if (!cancelled) setStudentType(response.data?.student?.studentType || null);
      })
      .catch(() => {
        // The schedule remains viewable; the swap-only action stays hidden if
        // the student's type cannot be confirmed.
      });
    return () => {
      cancelled = true;
    };
  }, [isStudent, user?.studentType]);

  useEffect(() => {
    if (!isStudent || studentType !== "NORMAL" || schedule?.status !== "PROCESSED") return undefined;
    let cancelled = false;
    const refreshDeadline = () => {
      getActiveAcademicTerm()
        .then((response) => {
          if (cancelled) return;
          setSwapDeadline(response.data.term?.wholeScheduleSwapDeadline || null);
          setSwapDeadlineError(response.data.term?.wholeScheduleSwapDeadline ? "" : "The swap deadline is unavailable.");
          setSwapClock(Date.now());
        })
        .catch((error) => {
          if (cancelled) return;
          setSwapDeadline(null);
          setSwapDeadlineError(getApiErrorMessage(error, "Unable to check the swap deadline."));
        });
    };
    refreshDeadline();
    window.addEventListener("focus", refreshDeadline);
    return () => {
      cancelled = true;
      window.removeEventListener("focus", refreshDeadline);
    };
  }, [isStudent, studentType, schedule?.status]);

  useEffect(() => {
    if (!swapDeadline || swapDeadlinePassed) return undefined;
    const deadlineTime = new Date(swapDeadline).getTime();
    const timer = window.setTimeout(() => setSwapClock(Date.now()),
      Math.min(Math.max(deadlineTime - Date.now() + 1, 1), 2147483647));
    return () => window.clearTimeout(timer);
  }, [swapDeadline, swapClock, swapDeadlinePassed]);

  // Determine the back-navigation destination based on the viewer's role.
  const backTo = isStudent
    ? "/home"
    : isAdvisor
      ? "/advising/students"
      : isCoordinator
        ? "/coordinator/students"
        : isAdministrator
          ? "/admin/students"
          : "/home";

  const backLabel = isStudent
    ? "Home"
    : isAdvisor
      ? "Advising students"
      : isCoordinator
        ? "Student directory"
        : isAdministrator
          ? "Student directory"
          : "Home";

  // Requirement 49: a student downloads their own processed schedule as a PDF.
  const handleDownload = async () => {
    if (downloadRef.current) return;
    downloadRef.current = true;
    setDownloading(true);
    operationToast.loading({ key: "schedule-download", title: "Preparing schedule PDF", description: "Downloading your processed schedule." });
    try {
      const response = await downloadSchedulePdf();
      const url = URL.createObjectURL(new Blob([response.data], { type: "application/pdf" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `schedule-${schedule.studentGucId}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      operationToast.success({ key: "schedule-download", title: "Schedule downloaded", description: "Your processed schedule PDF was downloaded." });
    } catch (error) {
      operationToast.error({
        key: "schedule-download",
        title: "Schedule download failed",
        description: await readBlobErrorMessage(error, "Unable to download the schedule."),
        button: { title: "Retry", onClick: handleDownload },
      });
    } finally {
      downloadRef.current = false;
      setDownloading(false);
    }
  };

  useEffect(() => {
    let cancelled = false;

    getStudentSchedule(isStudent ? undefined : studentId)
      .then((response) => {
        if (!cancelled) setSchedule(response.data);
      })
      .catch((error) => {
        if (!cancelled) setMessage(getApiErrorMessage(error, "Unable to load the schedule."));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isStudent, studentId]);

  const handleScheduleChanged = async (saved) => {
    const change = ++scheduleChangeRef.current;
    const matchesSchedule = (current) => current && saved && current.studentGucId === studentId &&
      current.scheduleId === saved.id && current.academicTermId === saved.academicTerm;
    const isNewer = (current) => Number.isSafeInteger(current.version) && current.version > saved.version;
    setSchedule((current) => matchesSchedule(current) && !isNewer(current)
      ? { ...current, status: saved.status, version: saved.version } : current);
    const response = await getStudentSchedule(studentId);
    if (scheduleChangeRef.current !== change) return;
    if (!matchesSchedule(response.data)) throw new Error("The refreshed schedule no longer matches the saved schedule.");
    // The weekly view can come from an older read and does not always carry a
    // version. Keep the confirmed transition until a newer version is known.
    setSchedule((current) => matchesSchedule(current) && !isNewer(current)
      ? isNewer(response.data) ? response.data : { ...response.data, status: saved.status, version: saved.version }
      : current);
  };

  // Course details come from the course catalogue; the bachelor project has
  // its details in the summary row instead.
  const handleCourseClick = (course) => {
    if (course.kind === "BACHELOR_PROJECT") return;
    setSelectedCourse(course);
  };

  const handleActivityClick = (activity) => {
    if (!schedule?.courses) return;
    const course = schedule.courses.find(
      (c) => c.courseId === activity.courseId || c.code === activity.courseCode
    );
    if (course && course.kind !== "BACHELOR_PROJECT") {
      setSelectedCourse(course);
    }
  };

  const handleCloseModal = () => {
    setSelectedCourse(null);
  };

  if (loading) {
    return (
      <AppPageShell
        eyebrow="SCHEDULE"
        title="Your schedule"
        backTo={backTo}
        backLabel={backLabel}
      >
        <div className="admin-panel">
          <p className="admin-hint loading-indicator">Please wait while we fetch your schedule.</p>
        </div>
      </AppPageShell>
    );
  }

  if (message) {
    return (
      <AppPageShell
        eyebrow="SCHEDULE"
        title="Unable to load your schedule"
        backTo={backTo}
        backLabel={backLabel}
      >
        <div className="admin-panel error-panel">
          <p className="error-message">{message}</p>
        </div>
      </AppPageShell>
    );
  }

  if (!schedule) {
    return (
      <AppPageShell
        eyebrow="SCHEDULE"
        title="Schedule not available"
        backTo={backTo}
        backLabel={backLabel}
      >
        <div className="admin-panel">
          <p className="admin-hint">{schedule?.message || "No schedule information available."}</p>
        </div>
      </AppPageShell>
    );
  }

  const statusLabel = STATUS_LABELS[schedule.status] || schedule.status;
  // Requirement 49: only a processed schedule can be downloaded or printed.
  const canExport = isStudent && schedule.status === "PROCESSED";
  // Requirement 74: active advising staff can return to the student workspace
  // to continue editing a saved advising draft.
  const canResumeDraft = Boolean(studentId) &&
    (isAdvisor || isCoordinator) &&
    schedule.type === "ADVISING" &&
    schedule.status === "DRAFT";
  // Requirement 40: slot-change requests are open only while the completed
  // advising schedule awaits the student's review (the server also enforces
  // the advising deadline).
  const canRequestSlotChange = isStudent && !studentId && studentType === "ADVISING" &&
    schedule.type === "ADVISING" && schedule.status === "READY_FOR_STUDENT_REVIEW";
  const typeLabel = SCHEDULE_TYPE_LABELS[schedule.type] || schedule.type;
  const studentLabel = schedule.studentGucId
    ? `${schedule.studentName} (${schedule.studentGucId})`
    : schedule.studentName;

  return (
    <AppPageShell
      eyebrow={
        isAdministrator
          ? `WEEKLY SCHEDULE (READ-ONLY) · ${studentLabel}`
          : `WEEKLY SCHEDULE · ${studentLabel}`
      }
      title={`${studentLabel}'s schedule.`}
      backTo={backTo}
      backLabel={backLabel}
      actions={
        canResumeDraft || canExport ? (
          <div className="schedule-export-actions">
            {canResumeDraft ? (
              <Link
                className="secondary-button schedule-export-button"
                to={`/advising/students/${encodeURIComponent(studentId)}`}
              >
                Continue editing draft
              </Link>
            ) : null}
            {canExport ? (
              <>
                <button className="secondary-button schedule-export-button" type="button" onClick={() => window.print()}>
                  Print
                </button>
                <button
                  className="primary-button action-button schedule-export-button"
                  type="button"
                  onClick={handleDownload}
                  disabled={downloading}
                >
                  {downloading ? "Preparing PDF..." : "Download PDF"} <span aria-hidden="true">↓</span>
                </button>
              </>
            ) : null}
          </div>
        ) : null
      }
    >

      {/* Schedule Status Card */}
      <div className="admin-panel status-card">
        <div className="status-info">
          <div className="status-badge" data-status={schedule.status.toLowerCase()}>
            {statusLabel}
          </div>
          <div className="status-details">
            <span className="status-type">{typeLabel}</span>
            {schedule.registeredCreditHours > 0 && (
              <span className="status-hours">
                {schedule.registeredCreditHours} credit hours registered
              </span>
            )}
          </div>
        </div>
      </div>

      {canRequestSlotChange && <SlotChangeRequestForm schedule={schedule} />}

      {Boolean(studentId) && (isAdvisor || isCoordinator) && schedule.type === "ADVISING" && (
        <AdvisingScheduleProcessingPanel
          key={studentId}
          studentId={studentId}
          onChanged={handleScheduleChanged}
        />
      )}

      {/* No Schedule Message */}
      {(!schedule.weeklyActivities || schedule.weeklyActivities.length === 0) && (
        <div className="admin-panel empty-schedule">
          <p className="admin-hint">{schedule.message || "No classes scheduled for this academic term."}</p>
        </div>
      )}

      {/* Course Summary */}
      {schedule.courses && schedule.courses.length > 0 && (
        <CourseSummary
          courses={schedule.courses}
          registeredCreditHours={schedule.registeredCreditHours}
          onCourseClick={handleCourseClick}
        />
      )}

      {/* Weekly Calendar */}
      {schedule.weeklyActivities && schedule.weeklyActivities.length > 0 && (
        <div className="admin-panel">
          <h2 className="panel-title">Weekly Schedule</h2>
          <WeeklyCalendar
            activities={schedule.weeklyActivities}
            daysOff={schedule.daysOff || []}
            onActivityClick={handleActivityClick}
          />
        </div>
      )}

      {/* Days Off */}
      {schedule.daysOff && schedule.daysOff.length > 0 && (
        <div className="admin-panel days-off-panel">
          <h3 className="panel-title">Days Off</h3>
          <div className="days-off-list">
            {schedule.daysOff.map((day, idx) => (
              <span key={idx} className="day-off-item">
                {day}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Requirement 34: Schedule Swap Options for Normal Students */}
      {isStudent && studentType === "NORMAL" && schedule.status === "PROCESSED" &&
        !schedule.courses?.some((course) => course.kind === "BACHELOR_PROJECT") && (
        <section className="admin-panel swap-options-panel" aria-labelledby="swap-options-heading">
          <h3 className="panel-title" id="swap-options-heading">Schedule options</h3>
          <p className="panel-description">Explore whole-schedule swaps with students taking the same courses.</p>
          <div className="swap-options-actions">
            <div className="swap-options-action">
              <div>
                <h4>Find a schedule</h4>
                <p>Compare eligible lecture and tutorial groups, then choose the schedules you would accept in a swap request.</p>
                {swapDeadlinePassed ? <p className="swap-deadline-message" role="status">The academic term’s schedule swap deadline has passed. You can no longer submit a swap request.</p>
                  : swapDeadlineError ? <p className="swap-deadline-message" role="alert">{swapDeadlineError} Please try again later.</p>
                    : !swapDeadline ? <p role="status">Checking the swap deadline...</p> : null}
              </div>
              <div className="swap-options-entry">
                {swapDeadline && !swapDeadlinePassed && !swapDeadlineError ? (
                  <Link className="primary-button" to="/schedule/swap-groups">Submit swap request <span aria-hidden="true">→</span></Link>
                ) : (
                  <button className="primary-button" type="button" disabled>Submit swap request <span aria-hidden="true">→</span></button>
                )}
              </div>
            </div>
            <div className="swap-options-action">
              <div>
                <h4>Track your requests</h4>
                <p>See requests you submitted, their current status, and schedules received after a completed swap.</p>
              </div>
              <Link className="secondary-button" to="/schedule/swap-requests">View swap requests <span aria-hidden="true">→</span></Link>
            </div>
          </div>
        </section>
      )}

      {/* Requirement 33: Course Details Modal */}
      {selectedCourse && (
        <CourseDetailsModal
          courseId={selectedCourse.courseId}
          courseCode={selectedCourse.code}
          courseName={selectedCourse.name}
          studentId={studentId}
          onClose={handleCloseModal}
        />
      )}
    </AppPageShell>
  );
}
