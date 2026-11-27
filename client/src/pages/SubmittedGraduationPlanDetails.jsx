import ContentSkeleton, { SkeletonLine } from "../components/ContentSkeleton";
import { useId } from "react";
import { formatDateTime, formatHours } from "./advisingFormat";
import { GraduationPlanCourseCard, GraduationPlanGrid, GraduationPlanSeason } from "./GraduationPlanLayout";
import "./graduationPlanBuilder.css";

const exitExamStatuses = {
  PENDING: { label: "Pending", color: "is-pending" },
  APPROVED: { label: "Accepted", color: "is-accepted" },
  REJECTED: { label: "Rejected", color: "is-rejected" },
};

export default function SubmittedGraduationPlanDetails({ plan, loading, message, onClose, exitExamAside, planHeader, planFooter, sidebarFooter, showExitExamStatus = true }) {
  const studentHeadingId = useId();
  const examHeadingId = useId();
  const terms = plan?.detailsAvailable ? plan.terms : [];
  const exitExamCourses = terms.flatMap((term) => term.courses.filter((course) => course.viaExitExam));
  const scheduledTerms = terms.map((term) => ({
    ...term,
    courses: term.courses.filter((course) => !course.viaExitExam),
  }));
  const courseCount = scheduledTerms.reduce((total, term) => total + term.courses.length, 0);

  return (
    <div className="graduation-builder-layout graduation-editor-layout submitted-graduation-plan-details">
      <div className="graduation-plan-preview-sidebar">
        <aside className="graduation-plan-preview-student" aria-labelledby={studentHeadingId}>
          <header className="graduation-editor-header">
            <h2 className="graduation-editor-heading graduation-plan-preview-student-title" id={studentHeadingId}>Student information</h2>
            {onClose ? (
              <button className="secondary-button graduation-plan-preview-close" type="button" aria-label="Close" onClick={onClose}>
                <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
                  <path d="m6 6 12 12M18 6 6 18" />
                </svg>
              </button>
            ) : null}
          </header>
          <div className="graduation-editor-scroll graduation-plan-preview-student-details" role="group" aria-label="Student details" tabIndex={0}>
            {plan ? (
              <dl className="graduation-plan-preview-meta">
                <div><dt>Name</dt><dd>{plan.student.fullName}</dd></div>
                <div><dt>Student ID</dt><dd>{plan.student.studentId}</dd></div>
                {plan.student.major ? <div><dt>Major</dt><dd>{plan.student.major}</dd></div> : null}
                <div><dt>Submitted</dt><dd>{plan.submittedAt ? formatDateTime(plan.submittedAt) : "Date unavailable"}</dd></div>
                {plan.advisor ? <div><dt>Advisor</dt><dd title={plan.advisor.email}>{plan.advisor.name}</dd></div> : null}
              </dl>
            ) : null}
          </div>
        </aside>
        <section className={`graduation-plan-preview-exam${plan?.detailsAvailable && !exitExamCourses.length ? " is-no-exam" : ""}`} aria-labelledby={examHeadingId}>
          <h2 id={examHeadingId}>Exit exam</h2>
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
                      <p className="graduation-plan-preview-exam-text">
                        <strong>Reason</strong>
                        <span>{course.exitExamReason}</span>
                      </p>
                    ) : null}
                    {course.exitExamResponseNote ? (
                      <p className="graduation-plan-preview-exam-text">
                        <strong>Exit exam response note</strong>
                        <span>{course.exitExamResponseNote}</span>
                      </p>
                    ) : null}
                    {showExitExamStatus && status ? <div className={`advisor-plan-status ${status.color}`}>{status.label}</div> : null}
                  </GraduationPlanCourseCard>
                );
              })}
            </div>
          ) : plan?.detailsAvailable ? (
            <div className="graduation-plan-no-exam" role="status">
              <span>No exit exam</span>
            </div>
          ) : null}
          {exitExamAside}
        </section>
        {sidebarFooter}
      </div>

      <section className="graduation-editor-plan" aria-label="Graduation plan">
        {planHeader}
        <div className="graduation-editor-body graduation-editor-scroll graduation-editor-plan-content" role="group" aria-label="Plan contents" tabIndex={0}>
          {loading ? <ContentSkeleton variant="submitted-plan" label="Loading submitted plan…">
            <GraduationPlanGrid summary={<SkeletonLine width="86px" />}>
              {[0, 1].map(index => <section className="graduation-builder-term" key={index}>
                <div className="graduation-builder-season"><SkeletonLine width="60px" /><strong><SkeletonLine width="88px" /></strong>
                  <div className="graduation-builder-hours"><SkeletonLine width="74px" /></div>
                </div>
                <div className="graduation-builder-course-area"><div className="graduation-course-strip"><div className="graduation-course-strip-viewport">
                  <div className="graduation-builder-placed-grid">
                    {[0, 1].map(course => <article className="graduation-course-card is-placed is-read-only" key={course}>
                      <div className="graduation-course-card-heading"><SkeletonLine width="86px" /></div>
                      <SkeletonLine width="115px" />
                    </article>)}
                  </div>
                </div></div></div>
              </section>)}
            </GraduationPlanGrid>
          </ContentSkeleton> : null}
          {message ? <p className="feedback feedback-error" role="alert">{message}</p> : null}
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
          {planFooter}
          {plan?.coordinatorNote ? <p className="graduation-builder-response-note">
            <strong>Coordinator note</strong><span>{plan.coordinatorNote}</span>
          </p> : null}
        </div>
      </section>
    </div>
  );
}
