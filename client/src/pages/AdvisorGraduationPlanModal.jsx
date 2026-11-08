import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { getApiErrorMessage } from "../api/authApi";
import { getMyAdvisorSubmittedPlan } from "../api/graduationPlanApi";
import { formatDateTime, formatHours } from "./advisingFormat";
import { GraduationPlanCourseCard, GraduationPlanGrid, GraduationPlanSeason } from "./GraduationPlanLayout";

const exitExamStatuses = {
  PENDING: { label: "Pending", color: "is-pending" },
  APPROVED: { label: "Accepted", color: "is-accepted" },
  REJECTED: { label: "Rejected", color: "is-rejected" },
};

export default function AdvisorGraduationPlanModal() {
  const { planId } = useParams();
  return <SubmittedPlanModal key={planId} planId={planId} />;
}

function SubmittedPlanModal({ planId }) {
  const dialogRef = useRef(null);
  const navigate = useNavigate();
  const { state } = useLocation();
  const [result, setResult] = useState(null);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  useEffect(() => {
    let cancelled = false;
    getMyAdvisorSubmittedPlan(planId)
      .then(({ data }) => { if (!cancelled) setResult({ plan: data }); })
      .catch((error) => {
        if (!cancelled) setResult({ message: getApiErrorMessage(error, "Unable to load the submitted plan.") });
      });
    return () => { cancelled = true; };
  }, [planId]);

  const close = () => {
    dialogRef.current.close();
    if (state?.fromGraduationPlans) navigate(-1);
    else navigate("..", { replace: true });
  };

  const plan = result?.plan;
  const terms = plan?.detailsAvailable ? plan.terms : [];
  const exitExamCourses = terms.flatMap((term) => term.courses.filter((course) => course.viaExitExam));
  const scheduledTerms = terms.map((term) => ({
    ...term,
    courses: term.courses.filter((course) => !course.viaExitExam),
  }));
  const courseCount = scheduledTerms.reduce((total, term) => total + term.courses.length, 0);

  return (
    <dialog
      ref={dialogRef}
      className="graduation-builder-page graduation-plan-preview-dialog"
      aria-label={plan ? `${plan.student.fullName}'s graduation plan` : "Submitted graduation plan"}
      onCancel={(event) => { event.preventDefault(); close(); }}
    >
      <div className="graduation-builder-layout graduation-editor-layout">
        <div className="graduation-plan-preview-sidebar">
          <aside className="graduation-plan-preview-student" aria-labelledby="submitted-plan-student-heading">
            <header className="graduation-editor-header">
              <h2 className="graduation-editor-heading graduation-plan-preview-student-title" id="submitted-plan-student-heading">Student information</h2>
              <button className="secondary-button graduation-plan-preview-close" type="button" aria-label="Close" onClick={close}>
                <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
                  <path d="m6 6 12 12M18 6 6 18" />
                </svg>
              </button>
            </header>
            <div className="graduation-editor-scroll graduation-plan-preview-student-details" role="group" aria-label="Student details" tabIndex={0}>
              {plan ? (
                <dl className="graduation-plan-preview-meta">
                  <div><dt>Name</dt><dd>{plan.student.fullName}</dd></div>
                  <div><dt>Student ID</dt><dd>{plan.student.studentId}</dd></div>
                  {plan.student.major ? <div><dt>Major</dt><dd>{plan.student.major}</dd></div> : null}
                  <div><dt>Submitted</dt><dd>{plan.submittedAt ? formatDateTime(plan.submittedAt) : "Date unavailable"}</dd></div>
                </dl>
              ) : null}
            </div>
          </aside>
          <section className="graduation-plan-preview-exam" aria-labelledby="submitted-plan-exam-heading">
            <h2 id="submitted-plan-exam-heading">Exit exam</h2>
            {exitExamCourses.length ? (
              <div className="graduation-editor-scroll graduation-plan-preview-exam-courses" role="group" aria-label="Exit exam courses" tabIndex={0}>
                {exitExamCourses.map((course) => {
                  const status = exitExamStatuses[course.exitExamStatus];
                  return (
                    <GraduationPlanCourseCard
                      key={course.courseId}
                      course={{ ...course, creditHours: course.catalogCreditHours }}
                      className="is-read-only"
                    >
                      {course.catalogCreditHours == null ? <small>Credit hours unavailable</small> : null}
                      {course.exitExamReason ? (
                        <p className="graduation-plan-preview-exam-reason">
                          <strong>Reason</strong>
                          <span>{course.exitExamReason}</span>
                        </p>
                      ) : null}
                      {status ? <div className={`advisor-plan-status ${status.color}`}>{status.label}</div> : null}
                    </GraduationPlanCourseCard>
                  );
                })}
              </div>
            ) : null}
          </section>
        </div>

        <section className="graduation-editor-plan" aria-label="Graduation plan">
          <div className="graduation-editor-body graduation-editor-scroll graduation-editor-plan-content" role="group" aria-label="Plan contents" tabIndex={0}>
            {!result ? <p className="admin-hint loading-indicator" role="status">Loading submitted plan…</p> : null}
            {result?.message ? <p className="feedback feedback-error" role="alert">{result.message}</p> : null}
            {plan && !plan.detailsAvailable ? <p className="feedback feedback-error" role="alert">{plan.message || "Plan details are unavailable."}</p> : null}
            {plan?.detailsAvailable ? (
              <GraduationPlanGrid
                summary={`${courseCount} / ${courseCount + exitExamCourses.length} placed`}
                emptyMessage={!terms.length ? "No academic terms are recorded in this plan." : ""}
              >
                {scheduledTerms.map((term, index) => (
                  <GraduationPlanSeason
                    key={`${term.academicTerm.id}-${index}`}
                    term={term.academicTerm}
                    creditSummary={`${formatHours(term.totalCreditHours)} hrs planned`}
                    emptyLabel="No courses planned"
                  >
                    {term.courses.map((course, courseIndex) => (
                      <GraduationPlanCourseCard key={`${course.courseId}-${courseIndex}`} course={course} className="is-placed is-read-only" />
                    ))}
                  </GraduationPlanSeason>
                ))}
              </GraduationPlanGrid>
            ) : null}
            {plan?.coordinatorNote ? <p className="graduation-builder-response-note">
              <strong>Coordinator note</strong><span>{plan.coordinatorNote}</span>
            </p> : null}
          </div>
        </section>
      </div>
    </dialog>
  );
}
