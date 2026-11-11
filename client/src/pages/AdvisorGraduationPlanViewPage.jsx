import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { getApiErrorMessage } from "../api/authApi";
import { getMyAdvisorSubmittedPlan } from "../api/graduationPlanApi";
import { decideCoordinatorGraduationPlan, getCoordinatorGraduationPlan } from "../api/coordinatorApi";
import { useAuth } from "../context/useAuth";
import AppPageShell from "./AppPageShell";
import { formatDateTime } from "./advisingFormat";
import "./advisorGraduationPlans.css";
import "./graduationPlanBuilder.css";

const hours = (value) => Number.isInteger(value) ? String(value) : Number(value || 0).toFixed(1);

export default function AdvisorGraduationPlanViewPage() {
  const { planId } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuth();
  const isCoordinator = user?.role === "COORDINATOR";
  const [plan, setPlan] = useState(null);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [decisionNote, setDecisionNote] = useState("");
  const [decisionNoteError, setDecisionNoteError] = useState("");
  const [decisionFeedback, setDecisionFeedback] = useState({ text: "", type: "" });
  const [savingDecision, setSavingDecision] = useState(false);
  const decisionNoteInput = useRef(null);
  const completionHint = useRef(null);
  const [attempt, setAttempt] = useState(0);
  const listPath = isCoordinator ? "/coordinator/graduation-plans" : "/advising/graduation-plans";
  const fromPlans = location.state?.fromPlans;
  const returnPath = typeof fromPlans === "string" && (fromPlans === listPath || (fromPlans.startsWith(`${listPath}?`) && !fromPlans.includes("#"))) ? fromPlans : listPath;

  useEffect(() => {
    let cancelled = false;
    (isCoordinator ? getCoordinatorGraduationPlan(planId) : getMyAdvisorSubmittedPlan(planId))
      .then((response) => { if (!cancelled) setPlan(response.data); })
      .catch((error) => { if (!cancelled) setMessage(getApiErrorMessage(error, "Unable to load the submitted plan.")); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [planId, isCoordinator, attempt]);

  const saveDecision = async (status) => {
    if (!plan || savingDecision || !isCoordinator || plan.status !== "SUBMITTED") return;
    if (!decisionNote.trim()) {
      setDecisionNoteError("Enter a response note before deciding this plan.");
      decisionNoteInput.current?.focus();
      return;
    }
    setDecisionNoteError("");
    if (status === "ACCEPTED" && !plan.completionWithinOneYear) {
      setDecisionFeedback({ text: "This plan must show completion within one year before acceptance. Reject it with your response note so the Advisor can revise it.", type: "error" });
      completionHint.current?.focus();
      return;
    }
    setSavingDecision(true);
    setDecisionFeedback({ text: "", type: "" });
    try {
      const response = await decideCoordinatorGraduationPlan(planId, status, decisionNote.trim());
      setPlan((current) => current ? { ...current, status: response.data.status, coordinatorNote: decisionNote.trim() } : current);
      setDecisionFeedback({ text: response.data.message, type: "success" });
      setDecisionNote("");
      if (status === "REJECTED") {
        navigate(returnPath, { replace: true, state: { message: response.data.message } });
      }
    } catch (error) {
      setDecisionFeedback({ text: getApiErrorMessage(error, "Unable to save the plan decision."), type: "error" });
    } finally {
      setSavingDecision(false);
    }
  };

  const exitExamCourses = (plan?.terms || []).flatMap((term) => term.courses || []).filter((course) => course.viaExitExam);
  const plannedCourseCount = (plan?.terms || []).reduce((count, term) => count + (term.courses || []).length, 0);

  return <div className="advisor-graduation-plans-page">
    <AppPageShell
      eyebrow="SUBMITTED GRADUATION PLAN"
      title={plan?.student?.fullName ? `${plan.student.fullName}'s plan.` : "Submitted plan."}
      backTo={returnPath}
      backLabel="All plans"
      wide
    >
      {message ? <div className="feedback feedback-error" role="alert"><p>{message}</p><button className="secondary-button" type="button" onClick={() => { setLoading(true); setMessage(""); setAttempt(value => value + 1); }}>Retry submitted plan</button></div> : null}
      {decisionFeedback.text ? <p className={`feedback feedback-${decisionFeedback.type}`} role={decisionFeedback.type === "error" ? "alert" : "status"}>{decisionFeedback.text}</p> : null}
      {loading ? <p className="admin-hint loading-indicator">Loading submitted plan…</p> : null}
      {plan ? <>
        <section className="admin-panel advisor-plan-view-summary">
          <div><span className="advisor-plan-view-label">Student</span><strong>{plan.student.fullName}</strong><small>{plan.student.studentId} · {plan.student.major}</small></div>
          <div><span className="advisor-plan-view-label">Submitted</span><strong>{plan.submittedAt ? formatDateTime(plan.submittedAt) : "Date unavailable"}</strong></div>
          {plan.advisor ? <div><span className="advisor-plan-view-label">Advisor</span><strong>{plan.advisor.name}</strong><small>{plan.advisor.email}</small></div> : null}
          {isCoordinator ? <div><span className="advisor-plan-view-label">Completion window</span><strong>{plan.completionWithinOneYear ? "Within one year" : "Needs revision"}</strong></div> : null}
          {plan.coordinatorNote ? <div className="advisor-plan-view-note"><span className="advisor-plan-view-label">Coordinator note</span><p>{plan.coordinatorNote}</p></div> : null}
        </section>
        {isCoordinator && plan.status === "SUBMITTED" ? <section className="admin-panel coordinator-plan-decision" aria-label="Coordinator decision">
          <label htmlFor="graduation-plan-response-note">Response note <span className="required-marker">*</span></label>
          <textarea ref={decisionNoteInput} id="graduation-plan-response-note" value={decisionNote} onChange={(event) => { setDecisionNote(event.target.value); setDecisionNoteError(""); }} maxLength={2000} rows={4} placeholder="Explain the Coordinator decision" disabled={savingDecision}
            aria-invalid={decisionNoteError ? true : undefined} aria-describedby={decisionNoteError ? "graduation-plan-response-error" : undefined} />
          {decisionNoteError ? <p id="graduation-plan-response-error" className="feedback feedback-error" role="alert">{decisionNoteError}</p> : null}
          {!plan.completionWithinOneYear ? <p ref={completionHint} tabIndex={-1} className="coordinator-plan-decision-hint">Acceptance requires completion within one year. Reject it with a response note so the Advisor can revise it.</p> : null}
          <div className="coordinator-plan-decision-actions">
            <button className="secondary-button coordinator-plan-reject" type="button" onClick={() => saveDecision("REJECTED")} disabled={savingDecision}>{savingDecision ? "Saving…" : "Reject and return as draft"}</button>
            <button className="primary-button" type="button" onClick={() => saveDecision("ACCEPTED")} disabled={savingDecision}>{savingDecision ? "Saving…" : "Accept plan"}</button>
          </div>
        </section> : null}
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
