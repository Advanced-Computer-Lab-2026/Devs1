import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { getApiErrorMessage } from "../api/authApi";
import { getMyAdvisorSubmittedPlan } from "../api/graduationPlanApi";
import AppPageShell from "./AppPageShell";
import { formatDateTime, termLabel } from "./advisingFormat";
import "./advisorGraduationPlans.css";
import "./graduationPlanBuilder.css";

const hours = (value) => Number.isInteger(value) ? String(value) : Number(value || 0).toFixed(1);

const statusText = (status) => ({ SUBMITTED: "Pending", ACCEPTED: "Accepted", REJECTED: "Rejected" })[status] || status;
const statusClass = (status) => ({ SUBMITTED: "pending", ACCEPTED: "accepted", REJECTED: "rejected" })[status] || "default";

export default function AdvisorGraduationPlanViewPage() {
  const { planId } = useParams();
  const [plan, setPlan] = useState(null);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setPlan(null);
    setMessage("");
    getMyAdvisorSubmittedPlan(planId)
      .then((response) => { if (!cancelled) setPlan(response.data); })
      .catch((error) => { if (!cancelled) setMessage(getApiErrorMessage(error, "Unable to load the submitted plan.")); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [planId]);

  const exitExamCourses = (plan?.terms || []).flatMap((term) => term.courses || []).filter((course) => course.viaExitExam);
  const plannedCourseCount = (plan?.terms || []).reduce((count, term) => count + (term.courses || []).length, 0);

  return <div className="advisor-graduation-plans-page">
    <AppPageShell
      eyebrow={plan?.id || "SUBMITTED GRADUATION PLAN"}
      title={plan?.student?.fullName ? `${plan.student.fullName}'s plan.` : "Submitted plan."}
      backTo="/advising/graduation-plans"
      backLabel="All plans"
      wide
    >
      {message ? <p className="feedback feedback-error" role="alert">{message}</p> : null}
      {loading ? <p className="admin-hint loading-indicator">Loading submitted plan…</p> : null}
      {plan ? <>
        <section className="admin-panel advisor-plan-view-summary">
          <div><span className="advisor-plan-view-label">Student</span><strong>{plan.student.fullName}</strong><small>{plan.student.studentId} · {plan.student.major}</small></div>
          <div><span className="advisor-plan-view-label">Submitted</span><strong>{plan.submittedAt ? formatDateTime(plan.submittedAt) : "Date unavailable"}</strong></div>
          <div><span className="advisor-plan-view-label">Status</span><span className={`advisor-plan-status is-${statusClass(plan.status)}`}>{statusText(plan.status)}</span></div>
          {plan.coordinatorNote ? <div className="advisor-plan-view-note"><span className="advisor-plan-view-label">Coordinator note</span><p>{plan.coordinatorNote}</p></div> : null}
        </section>
        {!plan.detailsAvailable ? <p className="feedback feedback-error" role="alert">{plan.message || "Plan details are unavailable."}</p> : <div className="graduation-builder-layout advisor-plan-view-layout">
          <section className="admin-panel graduation-builder-plan" aria-labelledby="advisor-plan-terms-heading">
            <div className="graduation-builder-panel-heading">
              <div><span className="graduation-builder-kicker">PLANNED TERMS</span><h2 id="advisor-plan-terms-heading">Graduation plan</h2></div>
              <span>{plannedCourseCount} courses planned</span>
            </div>
            <div className="graduation-builder-term-list">
              {plan.terms.map((term, index) => {
                const termCourses = term.courses.filter((course) => !course.viaExitExam);
                return <section className="graduation-builder-term" key={`${term.academicTerm.id}-${index}`}>
                <div className="graduation-builder-season"><span>{term.academicTerm.season}</span><strong>{term.academicTerm.academicYear}</strong></div>
                <div className="graduation-builder-course-area">
                  {termCourses.length ? <div className="graduation-builder-placed-grid">{termCourses.map((course) => <article className="graduation-course-card is-placed is-read-only" key={course.courseId}>
                    <strong>{course.code}</strong><span>{course.name}</span><small>{hours(course.creditHours)} credit hours</small>
                  </article>)}</div> : <p className="graduation-builder-drop-hint">No courses planned</p>}
                  <div className="graduation-builder-hours">{hours(term.totalCreditHours)} hrs planned</div>
                </div>
              </section>;
              })}
            </div>
          </section>
          <aside className="admin-panel graduation-builder-remaining" aria-labelledby="advisor-plan-exams-heading">
            <div className="graduation-builder-panel-heading"><div><span className="graduation-builder-kicker">COURSE CATALOGUE</span><h2 id="advisor-plan-exams-heading">Remaining courses</h2></div><span>{exitExamCourses.length}</span></div>
            {exitExamCourses.length ? <div className="graduation-builder-course-list">{exitExamCourses.map((course) => <article className="graduation-course-card is-placed is-read-only" key={course.courseId}>
              <strong>{course.code}</strong><span>{course.name}</span><small>Approved exit exam</small>
            </article>)}</div> : <p className="graduation-builder-empty">All remaining courses are assigned to a term.</p>}
          </aside>
        </div>}
      </> : null}
    </AppPageShell>
  </div>;
}
