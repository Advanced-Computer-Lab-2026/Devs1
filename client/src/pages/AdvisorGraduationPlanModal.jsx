import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { getApiErrorMessage } from "../api/authApi";
import { getMyAdvisorSubmittedPlan } from "../api/graduationPlanApi";
import SubmittedGraduationPlanDetails from "./SubmittedGraduationPlanDetails";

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
  return (
    <dialog
      ref={dialogRef}
      className="graduation-builder-page graduation-plan-preview-dialog"
      aria-label={plan ? `${plan.student.fullName}'s graduation plan` : "Submitted graduation plan"}
      onCancel={(event) => { event.preventDefault(); close(); }}
    >
      <SubmittedGraduationPlanDetails plan={plan} loading={!result} message={result?.message} onClose={close} />
    </dialog>
  );
}
