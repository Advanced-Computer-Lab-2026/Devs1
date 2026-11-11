import { useEffect, useState } from "react";
import { useLocation, useParams, useSearchParams } from "react-router-dom";
import { getApiErrorMessage } from "../api/authApi";
import { downloadTranscriptPdf, getAcademicHistory, readBlobErrorMessage } from "../api/advisingApi";
import { useAuth } from "../context/useAuth";
import AppPageShell from "./AppPageShell";
import TranscriptByYear from "./TranscriptByYear";
import DeferredDisclosure from "../components/DeferredDisclosure";
import "./academicHistory.css";
import "./studentWorkflow.css";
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
  return <AcademicHistory key={studentId || "me"} studentId={studentId} />;
}

function AcademicHistory({ studentId }) {
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const { user } = useAuth();
  const isStudent = user?.role === "STUDENT";

  const [history, setHistory] = useState(null);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState(false);
  const [downloadMessage, setDownloadMessage] = useState({ text: "", type: "" });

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
    setDownloading(true);
    setDownloadMessage({ text: "", type: "" });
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
      setDownloadMessage({ text: "Transcript downloaded successfully.", type: "success" });
    } catch (error) {
      setDownloadMessage({
        text: await readBlobErrorMessage(error, "Unable to download the transcript."),
        type: "error",
      });
    } finally {
      setDownloading(false);
    }
  };

  const student = history?.student;
  const totals = history?.totals;

  return (
    <div className="academic-history-page">
    <AppPageShell
      eyebrow={student ? `ACADEMIC HISTORY · ${student.studentId}` : "ACADEMIC HISTORY"}
      title={isStudent ? "My academic history" : student ? `${student.fullName}'s academic history` : "Academic history"}
      backTo={isStudent ? "/home" : `/advising/students/${studentId}`}
      backState={location.state}
      backLabel={isStudent ? "Home" : "Advising details"}
      actions={
        history ? (
          <button
            className="primary-button action-button download-button"
            type="button"
            onClick={handleDownload}
            disabled={downloading}
          >
            {downloading ? "Preparing PDF..." : "Download PDF"} <span aria-hidden="true">↓</span>
          </button>
        ) : null
      }
    >
      {message ? <p className="feedback feedback-error" role="alert">{message}</p> : null}
      {downloadMessage.text ? (
        <p className={`feedback feedback-${downloadMessage.type}`} role="alert">{downloadMessage.text}</p>
      ) : null}
      {loading ? <p className="admin-hint loading-indicator">Loading academic history...</p> : null}

      {history ? (
        <>
          <section className="admin-panel">
            <div className="detail-header summary-grid">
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
            <p className="detail-note">{student.email}</p>
          </section>

          <DeferredDisclosure className="workspace-disclosure" open={Boolean(searchParams.get("year"))}
            summary={<>Transcript by academic year <span>Results, makeup exams and yearly totals</span></>}>
            <TranscriptByYear studentId={isStudent ? undefined : studentId} />
          </DeferredDisclosure>

          <details className="workspace-disclosure">
          <summary>Completed semesters <span>{totals.completedCourses} courses passed · {formatHours(totals.completedHours)} credit hours</span></summary>
          <section className="admin-panel" aria-labelledby="completed-heading">
            <SectionHeader
              title={<span id="completed-heading">Completed semesters</span>}
              count={totals.completedCourses}
              hours={totals.completedHours}
              suffix=" passed"
            />
            {history.completedTerms.length === 0 ? (
              <p className="admin-hint">No completed semesters on record yet.</p>
            ) : null}
            {history.completedTerms.map((group) => (
              <div className="term-block" key={group.term.id}>
                <h3 className="term-heading">
                  {termLabel(group.term)}
                  <span>
                    {group.creditHours === group.attemptedHours
                      ? `${formatHours(group.creditHours)} credit hours`
                      : `${formatHours(group.creditHours)} of ${formatHours(group.attemptedHours)} credit hours passed`}
                  </span>
                </h3>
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
            ))}
          </section>
          </details>

          <section className="admin-panel" aria-labelledby="current-heading">
            <SectionHeader
              title={<span id="current-heading">Current courses</span>}
              count={totals.currentCourses}
              hours={totals.currentHours}
            />
            {history.currentCourses.length === 0 ? (
              <p className="admin-hint">No courses in progress.</p>
            ) : (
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
            )}
          </section>

          <details className="workspace-disclosure">
          <summary>Remaining courses <span>{totals.remainingCourses} courses · {formatHours(totals.remainingHours)} credit hours</span></summary>
          <section className="admin-panel" aria-labelledby="remaining-heading">
            <SectionHeader
              title={<span id="remaining-heading">Remaining courses</span>}
              count={totals.remainingCourses}
              hours={totals.remainingHours}
            />
            {history.remainingCourses.length === 0 ? (
              <p className="admin-hint">Every curriculum course has been completed or is in progress.</p>
            ) : (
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
            )}
          </section>
          </details>
        </>
      ) : null}
    </AppPageShell>
    </div>
  );
}
