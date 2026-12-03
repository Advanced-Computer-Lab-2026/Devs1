import ContentSkeleton, { SkeletonLine } from "../components/ContentSkeleton";
import StudentDataSkeleton from "../components/StudentDataSkeleton";
import { useEffect, useRef, useState } from "react";
import { useLocation, useParams, useSearchParams } from "react-router-dom";
import { getApiErrorMessage } from "../api/authApi";
import { operationToast } from "../utils/operationToast";
import { downloadTranscriptPdf, getAcademicHistory, readBlobErrorMessage } from "../api/advisingApi";
import { useAuth } from "../context/useAuth";
import AppPageShell from "./AppPageShell";
import AdvisingDirectoryLayout from "./AdvisingDirectoryLayout";
import DashboardMenu from "./DashboardMenu";
import TranscriptByYear from "./TranscriptByYear";
import GpaWhatIfPanel from "./GpaWhatIfPanel";
import "./academicHistory.css";
import {
  ATTEMPT_LABELS,
  COURSE_TYPE_LABELS,
  formatHours,
  seasonLabel,
  termLabel,
} from "./advisingFormat";

const REMAINING_STATUS = {
  NOT_TAKEN: { label: "Not taken", className: "remaining-not-taken" },
  FAILED: { label: "Failed", className: "remaining-failed" },
  UNATTENDED: { label: "Unattended", className: "remaining-unattended" },
};

const HISTORY_VIEWS = [
  { key: "previous", label: "Previous semesters" },
  { key: "current", label: "Current courses" },
  { key: "remaining", label: "Remaining courses" },
];

function SectionHeader({ title, count, hours, suffix = "" }) {
  return (
    <div className="panel-header">
      <h2 className="panel-title">{title}</h2>
      <span className="section-meta">
        {count} course{count === 1 ? "" : "s"}{suffix} · {formatHours(hours)} credit hours
      </span>
    </div>
  );
}

// Requirement 54, plus the PDF download of requirement 56. Advisors and
// Coordinators open any advising student by ID; an advising student opens this
// page without an ID and always sees their own record.
export default function AcademicHistoryPage() {
  const { studentId } = useParams();
  const location = useLocation();
  const { user } = useAuth();
  const isStudent = user?.role === "STUDENT";
  const isCoordinator = user?.role === "COORDINATOR";
  const isAdvisor = user?.role === "ADVISOR";
  const coordinatorReturnTo = typeof location.state?.returnTo === "string" && location.state.returnTo.startsWith("/advising/students/")
    ? location.state.returnTo
    : typeof location.state?.from === "string" && location.state.from.startsWith("/coordinator/students")
    ? location.state.from
    : `/coordinator/students${location.state?.from || ""}`;
  const advisorReturnTo = typeof location.state?.returnTo === "string" && location.state.returnTo.startsWith("/advising/")
    ? location.state.returnTo : `/advising/students/${encodeURIComponent(studentId)}`;
  const usesStudentLayout = isStudent || isCoordinator || isAdvisor;
  const [searchParams, setSearchParams] = useSearchParams();
  const historyView = HISTORY_VIEWS.find(({ key }) => key === searchParams.get("view"))?.key ?? "previous";

  const selectView = (param, value) => {
    const next = new URLSearchParams(searchParams);
    next.set(param, value);
    setSearchParams(next, { replace: true, state: location.state });
  };

  const [history, setHistory] = useState(null);
  const [summaryOpen, setSummaryOpen] = useState(true);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState(false);
  const downloadRef = useRef(false);

  useEffect(() => {
    let cancelled = false;

    getAcademicHistory(isStudent ? undefined : studentId)
      .then((response) => {
        if (!cancelled) setHistory(response.data);
      })
      .catch((error) => {
        if (!cancelled) setMessage(getApiErrorMessage(error, "Unable to load the academic history."));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isStudent, studentId]);

  const handleDownload = async () => {
    if (downloadRef.current) return;
    downloadRef.current = true;
    setDownloading(true);
    const toastKey = `transcript-download:${history.student.studentId}`;
    operationToast.loading({ soundAt: "start", key: toastKey, title: "Preparing transcript", description: "Downloading the academic history PDF." });
    try {
      const response = await downloadTranscriptPdf(isStudent ? undefined : studentId);
      const url = URL.createObjectURL(new Blob([response.data], { type: "application/pdf" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `transcript-${history.student.studentId}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      operationToast.success({ key: toastKey, title: "Transcript downloaded", sound: false, description: `Transcript for ${history.student.studentId} was downloaded.` });
    } catch (error) {
      operationToast.error({
        key: toastKey,
        title: "Transcript download failed",
        description: await readBlobErrorMessage(error, "Unable to download the transcript."),
        button: { title: "Retry", onClick: handleDownload },
      });
    } finally {
      downloadRef.current = false;
      setDownloading(false);
    }
  };

  const student = history?.student;
  const totals = history?.totals;
  const completedTerms = history?.completedTerms ?? [];
  const requestedTranscript = searchParams.get("transcript") ?? (searchParams.has("year") ? "year" : "full");
  const selectedTerm = usesStudentLayout ? completedTerms.find(({ term }) => term.id === requestedTranscript) : null;
  const transcriptView = selectedTerm ? requestedTranscript : requestedTranscript === "year" ? "year" : "full";
  const transcriptOptions = [
    { key: "full", label: "Full transcript" },
    { key: "year", label: "Academic year" },
    ...completedTerms.map(({ term }) => ({ key: term.id, label: termLabel(term) })),
  ];

  const downloadAction = history || loading ? (
    <button
      className={usesStudentLayout ? "page-back-button coordinator-filter-toggle download-button" : "primary-button action-button download-button action-text-button"}
      aria-label={usesStudentLayout ? (downloading ? "Preparing PDF" : "Download as PDF") : undefined}
      title={usesStudentLayout ? "Download as PDF" : undefined}
      type="button"
      onClick={handleDownload}
      disabled={loading || downloading}
    >
      {usesStudentLayout ? (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
          strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 3v12m-4-4 4 4 4-4M5 16v4h14v-4" />
        </svg>
      ) : (
        <>{downloading ? "Preparing PDF..." : "Download PDF"} <span aria-hidden="true">↓</span></>
      )}
    </button>
  ) : null;

  const summary = history ? (
    <section className="admin-panel" aria-label="Academic summary">
      <div className="detail-header summary-grid">
        {(isCoordinator || isAdvisor) && (
          <div>
            <p className="detail-label">Student</p>
            <p className="detail-value">{student.fullName}</p>
            <p className="detail-sub">{student.studentId}</p>
            {isAdvisor ? <p className="detail-sub">{student.email}</p> : null}
          </div>
        )}
        <div>
          {/* Requirement 15: an advising student can view their assigned Advisor's full name and GUC email. */}
          <p className="detail-label">Advisor</p>
          <p className="detail-value">{student.advisor?.fullName || "Not assigned"}</p>
          {student.advisor ? <p className="detail-sub">{student.advisor.email}</p> : null}
        </div>
        <div>
          <p className="detail-label">Major</p>
          <p className="detail-value">{student.major}</p>
          <p className="detail-sub">{student.faculty}</p>
        </div>
        <div>
          <p className="detail-label">GPA</p>
          <p className="detail-value">{student.gpa.toFixed(2)}</p>
          <p className="detail-sub">
            {student.academicStanding === "PROBATION" ? "On probation" : "Good standing"}
          </p>
        </div>
        <div>
          <p className="detail-label">Completed hours</p>
          <p className="detail-value">{formatHours(student.completedHours)}</p>
          <p className="detail-sub">{totals.completedCourses} courses passed</p>
        </div>
        <div>
          <p className="detail-label">Current semester</p>
          <p className="detail-value">{student.currentSemester}</p>
          <p className="detail-sub">{formatHours(totals.currentHours)} hours in progress</p>
        </div>
      </div>
      {!isStudent && !isCoordinator && !isAdvisor && <p className="detail-note">{student.email}</p>}
    </section>
  ) : loading && usesStudentLayout ? (
    <ContentSkeleton variant="student-academic-summary" label="Loading academic summary...">
      <section className="admin-panel"><div className="detail-header summary-grid">
        {[...(isCoordinator || isAdvisor ? ["Student"] : []), "Advisor", "Major", "GPA", "Completed hours", "Current semester"].map(label => <div key={label}>
          <p className="detail-label">{label}</p><p className="detail-value"><SkeletonLine width="100px" /></p><p className="detail-sub"><SkeletonLine width="120px" /></p>
          {isAdvisor && label === "Student" && <p className="detail-sub"><SkeletonLine width="150px" /></p>}
        </div>)}
      </div></section>
    </ContentSkeleton>
  ) : null;

  const coordinatorTranscript = (isCoordinator || isAdvisor) && historyView === "previous" && transcriptView === "year";
  const content = (
    <>
      {message ? <p className="feedback feedback-error" role="alert">{message}</p> : null}
      {coordinatorTranscript && !message ? <TranscriptByYear studentId={studentId} /> : null}
      {loading && !coordinatorTranscript ? <StudentDataSkeleton kind={usesStudentLayout && historyView === "previous" && transcriptView === "year" ? "transcript-initial" : "academic-history"} view={historyView} refreshing={Boolean(history)} label="Loading academic history..." /> : null}

      {history ? (
        <>
          {!usesStudentLayout && summary}

          {(!usesStudentLayout || (isStudent && historyView === "previous" && transcriptView === "year")) && (
            <TranscriptByYear studentId={isStudent ? undefined : studentId} />
          )}

          <section className="admin-panel" aria-labelledby="completed-heading"
            hidden={usesStudentLayout && (historyView !== "previous" || transcriptView === "year")}>
            <SectionHeader
              title={<span id="completed-heading">Completed semesters</span>}
              count={selectedTerm ? selectedTerm.courses.filter(({ status }) => status === "COMPLETED").length : totals.completedCourses}
              hours={selectedTerm?.creditHours ?? totals.completedHours}
              suffix=" passed"
            />
            {history.completedTerms.length === 0 ? (
              <p className="admin-hint">No completed semesters on record yet.</p>
            ) : null}
            {(selectedTerm ? [selectedTerm] : completedTerms).map((group) => (
              <div className="term-block" key={group.term.id}>
                <h3 className="term-heading">
                  {termLabel(group.term)}
                  <span>
                    {group.creditHours === group.attemptedHours
                      ? `${formatHours(group.creditHours)} credit hours`
                      : `${formatHours(group.creditHours)} of ${formatHours(group.attemptedHours)} credit hours passed`}
                  </span>
                </h3>
                <div className="history-table-scroll">
                  <table className="group-table history-table completed-table">
                    <caption className="visually-hidden">Results, {termLabel(group.term)}</caption>
                    <thead>
                      <tr>
                        <th scope="col">Code</th>
                        <th scope="col">Course</th>
                        <th scope="col">Type</th>
                        <th scope="col">Attempt</th>
                        <th scope="col" className="num">Hours</th>
                        <th scope="col" className="num">Grade</th>
                      </tr>
                    </thead>
                    <tbody>
                      {group.courses.map((course) => (
                        <tr key={course.recordId} className={course.status === "COMPLETED" ? undefined : "is-failed"}>
                          <td className="mono">{course.code}</td>
                          <td>{course.name}</td>
                          <td>{COURSE_TYPE_LABELS[course.courseType] || course.courseType}</td>
                          <td>
                            {course.isRetake ? (
                              <span className="attempt-badge retake-badge">Retake</span>
                            ) : course.attemptType === "REGULAR" ? (
                              ATTEMPT_LABELS.REGULAR
                            ) : (
                              <span className="attempt-badge">{ATTEMPT_LABELS[course.attemptType]}</span>
                            )}
                          </td>
                          <td className="num">{formatHours(course.creditHours)}</td>
                          <td className="num">
                            <span
                              className={`grade${course.status === "COMPLETED" ? "" : " grade-fail"}`}
                              title={course.status === "UNATTENDED" ? "Unattended" : course.status === "FAILED" ? "Failed" : undefined}
                            >
                              {course.grade || "—"}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
          </section>

          <section className="admin-panel" aria-labelledby="current-heading" hidden={usesStudentLayout && historyView !== "current"}>
            <SectionHeader
              title={<span id="current-heading">Current courses</span>}
              count={totals.currentCourses}
              hours={totals.currentHours}
            />
            {history.currentCourses.length === 0 ? (
              <p className="admin-hint">No courses in progress.</p>
            ) : (
              <div className="history-table-scroll">
                <table className="group-table history-table current-table">
                  <caption className="visually-hidden">Current courses</caption>
                  <thead>
                    <tr>
                      <th scope="col">Code</th>
                      <th scope="col">Course</th>
                      <th scope="col">Type</th>
                      <th scope="col">Term</th>
                      <th scope="col" className="num">Hours</th>
                    </tr>
                  </thead>
                  <tbody>
                    {history.currentCourses.map((course) => (
                      <tr key={course.recordId}>
                        <td className="mono">{course.code}</td>
                        <td>
                          {course.name}
                          {course.isRetake ? <span className="attempt-badge retake-badge inline-badge">Retake</span> : null}
                        </td>
                        <td>{COURSE_TYPE_LABELS[course.courseType] || course.courseType}</td>
                        <td>{termLabel(course.term)}</td>
                        <td className="num">{formatHours(course.creditHours)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Extra feature: GPA what-if simulator, next to the courses it plans for. */}
          <GpaWhatIfPanel studentId={isStudent ? undefined : studentId} hidden={usesStudentLayout && historyView !== "current"} />

          <section className="admin-panel" aria-labelledby="remaining-heading" hidden={usesStudentLayout && historyView !== "remaining"}>
            <SectionHeader
              title={<span id="remaining-heading">Remaining courses</span>}
              count={totals.remainingCourses}
              hours={totals.remainingHours}
            />
            {history.remainingCourses.length === 0 ? (
              <p className="admin-hint">Every curriculum course has been completed or is in progress.</p>
            ) : (
              <div className="history-table-scroll">
                <table className="group-table history-table remaining-table">
                  <caption className="visually-hidden">Remaining courses</caption>
                  <thead>
                    <tr>
                      <th scope="col">Code</th>
                      <th scope="col">Course</th>
                      <th scope="col" className="num">Hours</th>
                      <th scope="col">Prerequisites</th>
                      <th scope="col">Offered in</th>
                      <th scope="col">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {history.remainingCourses.map((course) => {
                      const status = REMAINING_STATUS[course.status] || REMAINING_STATUS.NOT_TAKEN;
                      return (
                        <tr key={course.courseId}>
                          <td className="mono">{course.code}</td>
                          <td>
                            {course.name}
                            {course.recommendedSemester ? (
                              <span className="cell-secondary">Semester {course.recommendedSemester}</span>
                            ) : null}
                          </td>
                          <td className="num">{formatHours(course.creditHours)}</td>
                          <td>
                            {course.prerequisites.length === 0 ? (
                              <span className="cell-muted">None</span>
                            ) : (
                              <ul className="prereq-list">
                                {course.prerequisites.map((prerequisite) => (
                                  <li
                                    key={prerequisite.code}
                                    className={prerequisite.completed ? "is-met" : "is-missing"}
                                    title={`${prerequisite.name} — ${prerequisite.completed ? "completed" : "not completed"}`}
                                  >
                                    <span aria-hidden="true">{prerequisite.completed ? "✓" : "○"}</span>
                                    {prerequisite.code}
                                    <span className="visually-hidden">
                                      {prerequisite.completed ? " (completed)" : " (not completed)"}
                                    </span>
                                  </li>
                                ))}
                              </ul>
                            )}
                          </td>
                          <td>
                            {course.offeringSeasons.length > 0
                              ? course.offeringSeasons.map(seasonLabel).join(", ")
                              : <span className="cell-muted">Not scheduled</span>}
                          </td>
                          <td>
                            <span className={`status-badge ${status.className}`}>{status.label}</span>
                            {course.lastAttempt ? (
                              <span className="cell-secondary">
                                {termLabel(course.lastAttempt.term)}
                                {course.lastAttempt.grade ? ` · ${course.lastAttempt.grade}` : ""}
                              </span>
                            ) : null}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      ) : null}
    </>
  );

  return (
    <div className={`academic-history-page${usesStudentLayout ? " academic-history-student" : ""}${isAdvisor ? " academic-history-advisor directory-body-scroll" : ""}`}>
      {usesStudentLayout ? (
        <AdvisingDirectoryLayout
          title="Academic History"
          backTo={isStudent ? "/home" : isAdvisor ? advisorReturnTo : coordinatorReturnTo}
          backState={isCoordinator ? location.state : isAdvisor ? location.state?.returnState : undefined}
          preferHistory={isAdvisor || (isStudent && user?.studentType === "ADVISING")}
          backLabel={isStudent && user?.studentType !== "ADVISING" ? "Home" : "Back"}
          busy={loading}
          headerStudentCount={!isCoordinator && !isAdvisor && student ? `${student.fullName} · ${student.studentId}` : undefined}
          headerLeading={(history || loading) && (
            <button type="button" className="coordinator-directory-summary-toggle"
              disabled={loading} aria-expanded={summaryOpen} aria-controls="academic-history-summary"
              onClick={() => setSummaryOpen((open) => !open)}>
              Summary
              <svg className="coordinator-summary-icon" width="16" height="16" viewBox="0 0 24 24" fill="none"
                stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="m5 5 14 14M9 19h10V9" />
              </svg>
            </button>
          )}
          headerSummary={(history || loading) && (
            <div className="coordinator-directory-summary-cards" id="academic-history-summary" aria-hidden={!summaryOpen} inert={!summaryOpen}>
              <div className="coordinator-directory-summary-clip">
                <div className="coordinator-directory-summary-content">{summary}</div>
              </div>
            </div>
          )}
          headerAction={(history || loading) && (
            <div className="pending-work-header-actions academic-history-header-actions">
              <div className="pending-work-table-controls" role="group" aria-label="Academic history views">
                <DashboardMenu label="View" options={HISTORY_VIEWS} selected={historyView}
                  name="academic-history-menu" onSelect={(key) => selectView("view", key)} />
                {historyView === "previous" && (
                  <DashboardMenu label="Transcript" options={transcriptOptions} selected={transcriptView}
                    name="academic-history-menu" onSelect={(key) => selectView("transcript", key)} />
                )}
              </div>
              {downloadAction}
            </div>
          )}
        >
          <div className="pending-work-content academic-history-content">{content}</div>
        </AdvisingDirectoryLayout>
      ) : (
        <AppPageShell
          eyebrow={student ? `ACADEMIC HISTORY · ${student.studentId}` : "ACADEMIC HISTORY"}
          title={student ? `${student.fullName}.` : "Academic history."}
          backTo={user?.role === "COORDINATOR" ? coordinatorReturnTo : (typeof location.state?.returnTo === "string" && location.state.returnTo.startsWith("/advising/")) ? location.state.returnTo : `/advising/students/${encodeURIComponent(studentId)}`}
          backState={location.state?.returnState}
          preferHistory={user?.role === "ADVISOR"}
          actions={downloadAction}
        >
          {content}
        </AppPageShell>
      )}
    </div>
  );
}
