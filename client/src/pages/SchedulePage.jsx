import { SkeletonLine } from "../components/ContentSkeleton";
import { useEffect, useRef, useState } from "react";
import { useParams, Link, useLocation, useNavigate } from "react-router-dom";
import { getApiErrorMessage } from "../api/authApi";
import { operationToast } from "../utils/operationToast";
import { downloadSchedulePdf, getStudentSchedule } from "../api/scheduleApi";
import { getMyProfile } from "../api/profileApi";
import { getActiveAcademicTerm } from "../api/academicTermApi";
import { readBlobErrorMessage } from "../api/advisingApi";
import { useAuth } from "../context/useAuth";
import StudentWeeklyTimetable from "./StudentWeeklyTimetable";
import CourseDetailsPanel from "./CourseDetailsPanel";
import AdvisorScheduleProcessingModal from "./AdvisorScheduleProcessingModal";
import CalendarConnectionModal from "./CalendarConnectionModal";
import AdvisingStudentNavigationRow from "../components/AdvisingStudentNavigationRow";
import NormalStudentNavigationRow from "../components/NormalStudentNavigationRow";
import { useAdvisorNavigation } from "../components/advisorNavigationContext";
import "./schedule.css";
import "./coordinator.css";
import "./advisorGraduationPlans.css";
import "./coordinatorGraduationPlans.css";
import "./advisorAdvisingStudents.css";
import "./advisingStudentHome.css";
import "./standardStudentHome.css";
import "./directoryScrollbar.css";
import "./scheduleWorkspace.css";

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

function ScheduleWorkspace({ title, eyebrow, backLabel, onBack, actions, tags, details, detailsTitle, onClearDetails, detailsFooter, children }) {
  const { user } = useAuth();
  const island = useAdvisorNavigation();
  const showIsland = user?.role === "STUDENT" && island?.enabled;
  const showAdvisingIsland = showIsland && user.studentType === "ADVISING";
  return (
    <main className={`student-home-page schedule-student-dashboard advisor-plans-workspace advisor-directory-page schedule-workspace${user?.role === "STUDENT" ? " student-view-schedule" : ""}${user?.role === "ADVISOR" ? " advisor-view-schedule" : ""}${showIsland ? (showAdvisingIsland ? " advisor-island-page advising-student-island-page" : " advisor-island-page normal-student-island-page") : ""}`}>
      <div className="advisor-plans-board">
        <section className="advisor-plan-block schedule-workspace-panel" aria-labelledby="schedule-page-heading">
          <header className={`advisor-plan-block-heading${showAdvisingIsland ? " advising-student-navigation-header" : showIsland ? " normal-student-schedule-header" : ""}`}>
            {showAdvisingIsland ? <AdvisingStudentNavigationRow /> : showIsland ? <NormalStudentNavigationRow /> : <div className="advisor-plans-home-slot"><div className="advisor-plans-home-cutout">
              <button className="page-back-button" type="button" onClick={onBack}><span aria-hidden="true">←</span>{backLabel}</button>
            </div></div>}
            <div className="schedule-page-heading">
              <h1 id="schedule-page-heading">{title}</h1>
              {eyebrow && <p>{eyebrow}</p>}
              {tags}
            </div>
          </header>
          <div className="advisor-plan-block-body schedule-page-content directory-scrollbar">
            {children}
          </div>
        </section>
        {details && <div className="schedule-details-column">
          <section className="advisor-plan-block schedule-details-panel" aria-label="Course details">
            {(actions || detailsTitle) && (
              <header className="advisor-plan-block-heading schedule-details-actions-heading">
                <div className="schedule-details-cap">
                  {detailsTitle && (
                    <button className="schedule-details-clear" type="button" onClick={onClearDetails} aria-label="Clear selected course">✕</button>
                  )}
                </div>
                {actions && <div className="advisor-plans-home-slot coordinator-filter-slot schedule-page-actions">
                  <div className="advisor-plans-home-cutout coordinator-filter-cutout">{actions}</div>
              </div>}
            </header>
          )}
          <div className="advisor-plan-block-body schedule-details-body directory-scrollbar">{details}</div>
        </section>
        {detailsFooter}
        </div>}
      </div>
    </main>
  );
}

function CourseSummary({ courses, registeredCreditHours, onCourseClick, loading, headerExtra }) {
  if (!loading && !courses?.length) return null;
  return (
    <section className="standard-student-courses schedule-registered-courses" aria-labelledby="schedule-courses-heading">
      <div className="panel-header">
        <h2 id="schedule-courses-heading">Registered courses</h2>
        <div className="schedule-courses-header-meta">
          <span className="section-meta">{loading ? <SkeletonLine width="130px" /> : <>{courses.length} course{courses.length === 1 ? "" : "s"} · {registeredCreditHours} credit hours</>}</span>
          {headerExtra}
        </div>
      </div>
      <ul className="standard-student-course-list">
        {loading ? Array.from({ length: 6 }, (_, index) => (
          <li key={index} aria-hidden="true"><div className="schedule-course-card">
            <SkeletonLine width="52%" /><SkeletonLine width="84%" /><SkeletonLine width="42%" />
          </div></li>
        )) : courses.map((course) => {
          const bachelor = course.kind === "BACHELOR_PROJECT";
          const Card = bachelor ? "article" : "button";
          return (
            <li key={course.courseId}>
              <Card className={`schedule-course-card${bachelor ? " bachelor-course-item" : ""}`}
                type={bachelor ? undefined : "button"}
                onClick={bachelor ? undefined : () => onCourseClick(course)}
                aria-label={bachelor ? undefined : `View lecture, tutorial, and lab details for ${course.code}`}>
                <strong>{course.code}</strong><span>{course.name}</span>
                <small>{course.creditHours} credit hours</small>
                {bachelor && <small>Bachelor project · supervised by {course.supervisor} · {course.meetingsPerWeek} meeting{course.meetingsPerWeek === 1 ? "" : "s"} per week</small>}
              </Card>
            </li>
          );
        })}
      </ul>
    </section>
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
  const location = useLocation();
  const navigate = useNavigate();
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
  const [detailsSelection, setDetailsSelection] = useState(0);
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
  const fromPendingWork = isCoordinator && typeof location.state?.pendingWorkSearch === "string";
  const fromStudentDetails = typeof location.state?.returnTo === "string" && location.state.returnTo.startsWith("/advising/students/");
  const directorySearch = typeof location.state?.from === "string" && location.state.from.startsWith("?") ? location.state.from : "";
  const backState = fromStudentDetails ? location.state : undefined;
  const historyIndex = window.history.state?.idx;
  const hasPreviousRoute = Number.isInteger(historyIndex) && historyIndex > 0;
  const backTo = fromStudentDetails
    ? location.state.returnTo
    : fromPendingWork
    ? `/coordinator/pending-work${location.state.pendingWorkSearch}`
    : isStudent
    ? "/home"
    : isAdvisor
      ? "/advising/students"
      : isCoordinator
        ? `/coordinator/students${directorySearch}`
        : isAdministrator
          ? "/admin/students"
          : "/home";

  const backLabel = hasPreviousRoute
    ? "Back"
    : fromStudentDetails
    ? "Student details"
    : fromPendingWork
    ? "Pending Work"
    : isStudent
    ? "Home"
    : isAdvisor
      ? "Advising students"
      : isCoordinator
        ? "Student directory"
        : isAdministrator
          ? "Student directory"
          : "Home";

  const handleBack = () => {
    if (hasPreviousRoute) {
      navigate(-1);
      return;
    }
    navigate(backTo, { replace: true, state: backState });
  };

  // Requirement 49: a student downloads their own processed schedule as a PDF.
  const handleDownload = async () => {
    if (downloadRef.current) return;
    downloadRef.current = true;
    setDownloading(true);
    operationToast.loading({ soundAt: "start", key: "schedule-download", title: "Preparing schedule PDF", description: "Downloading your processed schedule." });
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
      operationToast.success({ key: "schedule-download", title: "Schedule downloaded", sound: false, description: "Your processed schedule PDF was downloaded." });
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
    setDetailsSelection((value) => value + 1);
  };

  const handleActivityClick = (activity) => {
    if (!schedule?.courses) return;
    const course = schedule.courses.find(
      (c) => c.courseId === activity.courseId || c.code === activity.courseCode
    );
    if (course && course.kind !== "BACHELOR_PROJECT") {
      handleCourseClick(course);
    }
  };

  const handleClearCourse = () => {
    setSelectedCourse(null);
  };

  if (loading) {
    const loadingStudentName = location.state?.studentName;
    return (
      <ScheduleWorkspace
        title={isStudent ? "My schedule" : loadingStudentName ? `${loadingStudentName} (${studentId})'s schedule` : "Student schedule"}
        tags={<ul className="standard-student-schedule-tags schedule-page-tags" aria-label="Loading schedule details">
          {[70, 112, 140].map(width => <li key={width}><SkeletonLine width={`${width}px`} className="skeleton-tag" /></li>)}
        </ul>}
        details={<p className="schedule-details-placeholder">Select a course from the timetable or registered courses to see its details.</p>}
        detailsFooter={(isAdvisor || isCoordinator) && studentId && location.state?.studentType !== "NORMAL" && <button type="button" className="primary-button advisor-schedule-processing-trigger no-print" disabled>Schedule processing</button>}
        backLabel={backLabel}
        onBack={handleBack}
      >
        <div className="schedule-page-grid">
          <section className="schedule-timetable-panel" aria-label="Weekly schedule" aria-busy="true">
            <span className="skeleton-status" role="status">Loading schedule…</span>
            <StudentWeeklyTimetable activities={[]} showEndTimes loading scrollClassName="directory-scrollbar" />
            <CourseSummary loading />
          </section>
        </div>
      </ScheduleWorkspace>
    );
  }

  if (message) {
    return (
      <ScheduleWorkspace
        eyebrow="SCHEDULE"
        title="Unable to load your schedule"
        backLabel={backLabel}
        onBack={handleBack}
      >
        <div className="admin-panel error-panel">
          <p className="error-message" role="alert">{message}</p>
        </div>
      </ScheduleWorkspace>
    );
  }

  if (!schedule) {
    return (
      <ScheduleWorkspace
        eyebrow="SCHEDULE"
        title="Schedule not available"
        backLabel={backLabel}
        onBack={handleBack}
      >
        <div className="admin-panel">
          <p className="admin-hint">{schedule?.message || "No schedule information available."}</p>
        </div>
      </ScheduleWorkspace>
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
  const typeLabel = SCHEDULE_TYPE_LABELS[schedule.type] || schedule.type;
  const hasBachelorProject = schedule.courses?.some((course) => course.kind === "BACHELOR_PROJECT");
  const showSwapCreation = schedule.status === "PROCESSED" && !hasBachelorProject;
  const studentLabel = schedule.studentGucId
    ? `${schedule.studentName} (${schedule.studentGucId})`
    : schedule.studentName;
  const courseDetails = Object.fromEntries(
    (schedule.courses || []).map((course) => [course.courseId, course])
  );

  return (
    <ScheduleWorkspace
      eyebrow={isAdministrator ? "Read-only" : null}
      title={isStudent ? "My schedule" : `${studentLabel}'s schedule`}
      detailsTitle={selectedCourse?.code}
      onClearDetails={handleClearCourse}
      details={selectedCourse ? (
        <CourseDetailsPanel
          key={selectedCourse.courseId}
          selectionVersion={detailsSelection}
          courseId={selectedCourse.courseId}
          courseCode={selectedCourse.code}
          isMandatory={Boolean(selectedCourse.isMandatory)}
          courseName={selectedCourse.name}
          studentId={studentId}
        />
      ) : <p className="schedule-details-placeholder">Select a course from the timetable or registered courses to see its details.</p>}
      detailsFooter={(isAdvisor || isCoordinator) && studentId && schedule.type === "ADVISING" ? (
        <AdvisorScheduleProcessingModal studentId={studentId} onChanged={handleScheduleChanged} />
      ) : isStudent && studentType === "NORMAL" ? (
        <div className="schedule-swap-footer no-print">
          <nav className="schedule-swap-actions" aria-label="Schedule swap actions">
            {!hasBachelorProject && (showSwapCreation && swapDeadline && !swapDeadlinePassed && !swapDeadlineError ? (
              <Link className="primary-button" to="/schedule/swap-groups">New swap request</Link>
            ) : (
              <button className="primary-button" type="button" disabled>New swap request</button>
            ))}
            <Link className="secondary-button" to="/schedule/swap-requests">View swap requests</Link>
          </nav>
          {!hasBachelorProject && !showSwapCreation && <p className="swap-deadline-message" role="status">Your schedule must be processed before you can submit a swap request.</p>}
          {showSwapCreation && (swapDeadlinePassed ? <p className="swap-deadline-message" role="status">The academic term’s schedule swap deadline has passed. You can no longer submit a swap request.</p>
            : swapDeadlineError ? <p className="swap-deadline-message" role="alert">{swapDeadlineError} Please try again later.</p>
              : !swapDeadline ? <p role="status">Checking the swap deadline...</p> : null)}
        </div>
      ) : isStudent && studentType === "ADVISING" ? (
        <div className="schedule-swap-footer no-print">
          <nav className="schedule-swap-actions" aria-label="Slot-change request actions">
            <Link className="secondary-button" to="/my/slot-change-requests">View requests</Link>
          </nav>
        </div>
      ) : null}
      tags={
        <ul className={`standard-student-schedule-tags schedule-page-tags${isStudent ? " has-calendar" : ""}`} aria-label="Schedule details">
          <li title={statusLabel}><strong>{statusLabel}</strong></li>
          {typeLabel && <li title={typeLabel}>{typeLabel}</li>}
          <li title={`${schedule.registeredCreditHours ?? 0} credit hours`}>{schedule.registeredCreditHours ?? 0} credit hours</li>
          {isStudent && <li className="schedule-calendar-tag no-print"><CalendarConnectionModal scheduleStatus={schedule.status} /></li>}
        </ul>
      }
      backLabel={backLabel}
      onBack={handleBack}
      actions={
        canResumeDraft || canExport ? (
          <div className="schedule-export-actions">
            {canResumeDraft ? (
              <Link
                className="page-back-button schedule-export-button"
                to={isAdvisor
                  ? `/advising/students/${encodeURIComponent(studentId)}/draft-schedule`
                  : `/coordinator/students/${encodeURIComponent(studentId)}/draft-schedule`}
                state={{ returnTo: `${location.pathname}${location.search}${location.hash}` }}
              >
                Continue editing draft
              </Link>
            ) : null}
            {canExport ? (
              <>
                <button className="page-back-button schedule-export-button action-text-button" type="button" onClick={() => window.print()}>
                  Print
                </button>
                <button
                  className="page-back-button schedule-export-button is-primary action-text-button"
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

      <div className="schedule-page-grid">
        <section className="schedule-timetable-panel" aria-label="Weekly schedule">
          {(!schedule.weeklyActivities || schedule.weeklyActivities.length === 0) && (
            <p className="student-home-message" role="status">{schedule.message || "No classes scheduled for this academic term."}</p>
          )}
          <StudentWeeklyTimetable
            activities={schedule.weeklyActivities || []}
            daysOff={schedule.daysOff || []}
            courseDetails={courseDetails}
            onActivityClick={handleActivityClick}
            showEndTimes
            scrollClassName="directory-scrollbar"
          />
          <CourseSummary
            courses={schedule.courses || []}
            registeredCreditHours={schedule.registeredCreditHours}
            onCourseClick={handleCourseClick}
            headerExtra={isStudent && studentType === "NORMAL" ? (
              <Link className="schedule-gpa-what-if-link no-print" to="/my/gpa-what-if">
                GPA what-if <span aria-hidden="true">→</span>
              </Link>
            ) : null}
          />
        </section>
      </div>
    </ScheduleWorkspace>
  );
}
