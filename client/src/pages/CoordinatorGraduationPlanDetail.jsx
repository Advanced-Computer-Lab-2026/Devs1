import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { getApiErrorMessage } from "../api/authApi";
import { decideCoordinatorGraduationExitExam, decideCoordinatorGraduationPlan, getCoordinatorGraduationPlan } from "../api/coordinatorApi";
import { GraduationPlanHeader } from "./GraduationPlanLayout";
import SubmittedGraduationPlanDetails from "./SubmittedGraduationPlanDetails";

function ReviewDecisionChoices({ label, name, value, onChange, disabled, acceptanceDisabled, rejectLabel, acceptLabel }) {
  const choices = [["REJECTED", rejectLabel], ["ACCEPTED", acceptLabel]];

  return (
    <fieldset className="coordinator-plan-decision-actions" aria-label={label} disabled={disabled}>
      {choices.map(([status, text]) => (
        <label key={status} className="coordinator-decision-option" data-decision={status}>
          <input
            className="visually-hidden"
            type="radio"
            name={name}
            value={status}
            checked={value === status}
            onChange={() => onChange(status)}
            disabled={status === "ACCEPTED" && acceptanceDisabled}
          />
          <span>{text}</span>
        </label>
      ))}
    </fieldset>
  );
}

export default function CoordinatorGraduationPlanDetail() {
  const { planId } = useParams();
  return <PlanDetail key={planId} planId={planId} />;
}

function PlanDetail({ planId }) {
  const navigate = useNavigate();
  const { search } = useLocation();
  const listLocation = { pathname: "/coordinator/graduation-plans", search };
  const [result, setResult] = useState(null);
  const [planResponseNote, setPlanResponseNote] = useState("");
  const [examResponseNote, setExamResponseNote] = useState("");
  const [planStatus, setPlanStatus] = useState("");
  const [examStatus, setExamStatus] = useState("");
  const [decisionError, setDecisionError] = useState("");
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);
  const active = useRef(false);

  useEffect(() => {
    let cancelled = false;
    active.current = true;
    getCoordinatorGraduationPlan(planId)
      .then(({ data }) => { if (!cancelled) setResult({ plan: data }); })
      .catch((error) => {
        if (!cancelled) setResult({ message: getApiErrorMessage(error, "Unable to load the submitted plan.") });
      });
    return () => { cancelled = true; active.current = false; };
  }, [planId]);

  const plan = result?.plan;
  const planNote = planResponseNote.trim();
  const examNote = examResponseNote.trim();
  const canDecideExam = plan?.status === "SUBMITTED" && plan.terms.some((term) =>
    term.courses.some((course) => course.viaExitExam && course.exitExamStatus === "PENDING"));
  const canAccept = plan?.completionWithinOneYear &&
    (!plan.exitExamNeedsApproval || (canDecideExam && examStatus === "ACCEPTED"));
  const canSubmit = plan?.status === "SUBMITTED" && planNote && planStatus &&
    (planStatus !== "ACCEPTED" || canAccept) && (!canDecideExam || (examStatus && examNote));
  const finalDecision = planStatus === "REJECTED" || examStatus === "REJECTED"
    ? "REJECTED"
    : planStatus === "ACCEPTED" && (!canDecideExam || examStatus === "ACCEPTED") ? "ACCEPTED" : "";
  const submitLabel = { ACCEPTED: "Submit acceptance", REJECTED: "Submit rejection" }[finalDecision] || "Submit";

  const selectExamDecision = (status) => {
    setExamStatus(status);
    if (status === "REJECTED") setPlanStatus("REJECTED");
  };

  const submitReview = async () => {
    if (saving || !canSubmit) return;
    setSaving(true);
    setDecisionError("");
    setNotice("");
    try {
      const { data } = canDecideExam
        ? await decideCoordinatorGraduationExitExam(planId, {
          status: examStatus, responseNote: examNote, planStatus, planResponseNote: planNote,
        })
        : await decideCoordinatorGraduationPlan(planId, planStatus, planNote);
      if (!active.current) return;
      if (data.status === "DRAFT") {
        navigate(listLocation, { replace: true, state: { notice: data.message } });
        return;
      }
      setNotice(data.message);
      const terms = canDecideExam
        ? plan.terms.map((term) => ({
          ...term,
          courses: term.courses.map((course) => course.viaExitExam
            ? { ...course, exitExamStatus: data.exitExamStatus, exitExamResponseNote: examNote }
            : course),
        }))
        : plan.terms;
      setResult({ plan: { ...plan, terms, status: data.status, coordinatorNote: planNote, exitExamNeedsApproval: false } });
    } catch (error) {
      setDecisionError(getApiErrorMessage(error, "Unable to submit the review."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <main className="coordinator-plan-detail-page">
      {notice ? <p className="feedback feedback-success coordinator-plan-notice" role="status">{notice}</p> : null}
      <div className="graduation-editor-scroll coordinator-plan-details" tabIndex={0} role="group" aria-label="Graduation plan details" aria-busy={!result}>
        <SubmittedGraduationPlanDetails
          plan={plan}
          showExitExamStatus={false}
          loading={!result}
          message={result?.message}
          planHeader={(
            <GraduationPlanHeader
              title={plan?.student?.fullName ? `${plan.student.fullName}'s graduation plan` : "Graduation plan"}
              back={<Link className="page-back-button" to={listLocation}><span aria-hidden="true">←</span> All plans</Link>}
            />
          )}
          planFooter={plan?.status === "SUBMITTED" ? (
            <section className="coordinator-plan-decision" aria-label="Coordinator decision">
              <div className="coordinator-response-note">
                <label htmlFor="graduation-plan-response-note">Plan response note <span className="required-marker">*</span></label>
                <textarea id="graduation-plan-response-note" value={planResponseNote} onChange={(event) => setPlanResponseNote(event.target.value)} maxLength={2000} rows={3} placeholder="Explain the plan decision" required />
              </div>
              {!plan.completionWithinOneYear ? <p className="coordinator-plan-decision-hint">Acceptance is unavailable because the plan does not show completion within one year. Reject it with a note so the Advisor can revise it.</p> : null}
              {plan.exitExamNeedsApproval && !canAccept ? <p className="coordinator-plan-decision-hint">Choose Accept exit exam before choosing Accept plan.</p> : null}
              <ReviewDecisionChoices
                label="Plan decision"
                name="planDecision"
                value={planStatus}
                onChange={setPlanStatus}
                disabled={saving}
                acceptanceDisabled={!canAccept}
                rejectLabel="Reject and return as draft"
                acceptLabel="Accept plan"
              />
            </section>
          ) : null}
          exitExamAside={canDecideExam ? (
            <div className="coordinator-response-note">
              <label htmlFor="graduation-exam-response-note">Exit exam response note <span className="required-marker">*</span></label>
              <textarea id="graduation-exam-response-note" value={examResponseNote} onChange={(event) => setExamResponseNote(event.target.value)} maxLength={2000} rows={3} placeholder="Explain the exit exam decision" required />
              <p className="coordinator-plan-decision-hint">Rejecting the exit exam returns the plan to the advisor and requires both notes.</p>
              <ReviewDecisionChoices
                label="Exit exam decision"
                name="examDecision"
                value={examStatus}
                onChange={selectExamDecision}
                disabled={saving}
                rejectLabel="Reject exit exam"
                acceptLabel="Accept exit exam"
              />
            </div>
          ) : null}
          sidebarFooter={plan?.status === "SUBMITTED" ? (
            <div className="coordinator-review-submit">
              {decisionError ? <p className="feedback feedback-error" role="alert">{decisionError}</p> : null}
              <button className="coordinator-review-submit-button" data-decision={finalDecision} type="button" onClick={submitReview} disabled={saving || !canSubmit}>{saving ? "Submitting…" : submitLabel}</button>
            </div>
          ) : null}
        />
      </div>
    </main>
  );
}
