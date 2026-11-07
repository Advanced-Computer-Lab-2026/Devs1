import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { getApiErrorMessage } from "../api/authApi";
import { getMyAdvisorSubmittedPlan } from "../api/graduationPlanApi";
import AppPageShell from "./AppPageShell";
import { formatDateTime, termLabel } from "./advisingFormat";
import "./advisorGraduationPlans.css";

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
    getMyAdvisorSubmittedPlan(planId)
      .then((response) => { if (!cancelled) setPlan(response.data); })
      .catch((error) => { if (!cancelled) setMessage(getApiErrorMessage(error, "Unable to load the submitted plan.")); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [planId]);

  return <div className="advisor-graduation-plans-page">
    <AppPageShell
      eyebrow={plan?.displayId || "SUBMITTED GRADUATION PLAN"}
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
        {!plan.detailsAvailable ? <p className="feedback feedback-error" role="alert">{plan.message || "Plan details are unavailable."}</p> : <section className="advisor-plan-view-terms" aria-label="Planned academic terms">
          {plan.terms.map((term, index) => <article className="admin-panel advisor-plan-view-term" key={`${term.academicTerm.id}-${index}`}>
            <header><div><span className="advisor-plan-view-label">Term {index + 1}</span><h2>{termLabel(term.academicTerm)}</h2></div><strong>{hours(term.totalCreditHours)} credit hours</strong></header>
            {term.courses.length ? <div className="advisor-plan-view-table-wrap"><table className="advisor-plan-view-table">
              <thead><tr><th>Course</th><th>Credit hours</th><th>Completion</th></tr></thead>
              <tbody>{term.courses.map((course) => <tr key={course.courseId}><td><strong>{course.code}</strong><small>{course.name}</small></td><td>{hours(course.creditHours)}</td><td>{course.viaExitExam ? "Exit exam" : "Course"}</td></tr>)}</tbody>
            </table></div> : <p className="advisor-plans-empty">No courses planned in this term.</p>}
          </article>)}
        </section>}
      </> : null}
    </AppPageShell>
  </div>;
}
