import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { getApiErrorMessage } from "../api/authApi";
import { operationToast } from "../utils/operationToast";
import { decideCoordinatorExitExamRequest, decideCoordinatorGraduationPlan, getCoordinatorGraduationPlan } from "../api/coordinatorApi";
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
  const [planStatus, setPlanStatus] = useState("REJECTED");
  const [decisionError, setDecisionError] = useState("");
  const [saving, setSaving] = useState(false);
  const [exitExamNote, setExitExamNote] = useState("");
  const [exitExamError, setExitExamError] = useState("");
  const [exitExamSaving, setExitExamSaving] = useState(false);
  const [pendingExitExamDecision, setPendingExitExamDecision] = useState(null);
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
  const canAccept = plan?.completionWithinOneYear;
  const canSubmit = plan?.status === "SUBMITTED" && planNote &&
    (planStatus === "REJECTED" || canAccept);
  const finalDecision = planStatus === "ACCEPTED" && !canAccept ? "" : planStatus;
  const submitLabel = { ACCEPTED: "Submit acceptance", REJECTED: "Submit rejection" }[finalDecision] || "Submit";

  const submitReview = async () => {
    if (saving || !canSubmit) return;
    setSaving(true);
    setDecisionError("");
    try {
      const { data } = await decideCoordinatorGraduationPlan(planId, planStatus, planNote);
      if (!active.current) return;
      operationToast.success({ title: planStatus === "ACCEPTED" ? "Graduation plan accepted" : "Graduation plan rejected", description: data.message });
      navigate(listLocation, { replace: true });
    } catch (error) {
      setDecisionError(getApiErrorMessage(error, "Unable to submit the review."));
    } finally {
      setSaving(false);
    }
  };

  const exitExam = plan?.detailsAvailable ? plan.terms.flatMap((term) => term.courses)
    .find((course) => course.viaExitExam && course.exitExamStatus === "PENDING" && course.exitExamRequestId) : null;
  const submitExitExamDecision = async (status) => {
    const note = exitExamNote.trim();
    if (exitExamSaving || !exitExam || !note) return;
    setPendingExitExamDecision(status);
    setExitExamSaving(true);
    setExitExamError("");
    try {
      const { data } = await decideCoordinatorExitExamRequest(exitExam.exitExamRequestId, status, note);
      if (!active.current) return;
      operationToast.success({ title: status === "APPROVED" ? "Exit exam accepted" : "Exit exam rejected", description: data.message });
      setExitExamNote("");
      // A rejected exit exam returns the plan to the Advisor as a private draft,
      // which Coordinators cannot open, so go back to the list instead of
      // reloading the plan (the reload would fail and look like the save failed).
      if (status === "REJECTED") {
        navigate(listLocation, { replace: true, state: { notice: "The exit exam was rejected and the graduation plan was returned to the Advisor as a draft." } });
        return;
      }
      const { data: refreshed } = await getCoordinatorGraduationPlan(planId);
      if (!active.current) return;
      if (refreshed.status !== "SUBMITTED") {
        navigate(listLocation, { replace: true, state: { notice: "The exit exam was accepted. No further graduation plan decision is required." } });
        return;
      }
      setResult({ plan: refreshed });
    } catch (error) {
      setExitExamError(getApiErrorMessage(error, "Unable to save the exit-exam decision."));
    } finally {
      setExitExamSaving(false);
    }
  };

  const exitExamAside = plan?.status === "SUBMITTED" && exitExam ? (
    <div className="coordinator-exit-exam-review">
      <label htmlFor="exit-exam-response-note">Decision note <span className="required-marker">*</span></label>
      <textarea id="exit-exam-response-note" value={exitExamNote} onChange={(event) => setExitExamNote(event.target.value)} maxLength={2000} rows={3} placeholder="Explain the exit-exam decision" required />
      {exitExamError ? <p className="feedback feedback-error" role="alert">{exitExamError}</p> : null}
      <div className="coordinator-exit-exam-actions">
        <button className="action-text-button" type="button" onClick={() => submitExitExamDecision("REJECTED")} disabled={exitExamSaving || !exitExamNote.trim()}>{exitExamSaving && pendingExitExamDecision === "REJECTED" ? "Rejecting exit exam..." : "Reject exit exam"}</button>
        <button className="action-text-button" type="button" onClick={() => submitExitExamDecision("APPROVED")} disabled={exitExamSaving || !exitExamNote.trim()}>{exitExamSaving && pendingExitExamDecision === "APPROVED" ? "Accepting exit exam..." : "Accept exit exam"}</button>
      </div>
    </div>
  ) : null;

  return (
    <main className="coordinator-plan-detail-page">
      <div className="graduation-editor-scroll coordinator-plan-details" tabIndex={0} role="group" aria-label="Graduation plan details" aria-busy={!result}>
        <SubmittedGraduationPlanDetails
          plan={plan}
          showExitExamStatus
          exitExamAside={exitExamAside}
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
              {!plan.completionWithinOneYear ? <p className="coordinator-plan-decision-hint">Acceptance requires all planned graduation requirements to fit within three consecutive academic seasons. Reject the plan with a note so the Advisor can revise it.</p> : null}
              <ReviewDecisionChoices
                label="Plan decision"
                name="planDecision"
                value={planStatus}
                onChange={setPlanStatus}
                disabled={saving}
                acceptanceDisabled={!canAccept}
                rejectLabel="Reject plan"
                acceptLabel="Accept plan"
              />
            </section>
          ) : null}
          sidebarFooter={plan?.status === "SUBMITTED" ? (
            <div className="coordinator-review-submit">
              {decisionError ? <p className="feedback feedback-error" role="alert">{decisionError}</p> : null}
              <button className="coordinator-review-submit-button action-text-button" data-decision={finalDecision} type="button" onClick={submitReview} disabled={saving || !canSubmit}>{saving ? "Submitting…" : submitLabel}</button>
            </div>
          ) : null}
        />
      </div>
    </main>
  );
}
