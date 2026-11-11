import { Link } from "react-router-dom";
import { getStudentWorkflow } from "./studentWorkflowLogic";
import UiIcon from "../components/UiIcon";
import "./studentWorkflow.css";

export default function StudentWorkflow({ studentType, status, journey: suppliedJourney, compact = false, inline = false, focus = false, children }) {
  const journey = suppliedJourney || getStudentWorkflow(studentType, status);
  if (focus) {
    const current = journey.steps[journey.current];
    const action = status === "NO_CURRENT_TERM" ? null : journey.action || (current?.to ? { to: current.to, label: current.action } : null);
    return <section className="admin-panel student-workflow is-focus" aria-labelledby="student-workflow-heading">
      <div className="student-home-focus-copy">
        <span className="student-home-focus-label">Your scheduling progress<span>Stage {journey.current + 1} of {journey.steps.length}</span></span>
        <h2 id="student-workflow-heading">{journey.action?.label || current?.title || "Your schedule"}</h2>
        <p>{journey.message}</p>
        {action ? <Link className="primary-button" to={action.to}>{action.label}<UiIcon name="arrow" size={17} /></Link> : null}
      </div>
      <ol className="student-step-list" aria-label="Scheduling stages">
        {journey.steps.map((step, index) => <li key={step.title} className={index === journey.current ? "is-current" : undefined} aria-current={index === journey.current ? "step" : undefined}>
          <span className="student-step-number" aria-hidden="true">{index + 1}</span><span className="student-home-stage-title">{step.title}</span>
        </li>)}
      </ol>
      <div className="student-home-focus-options">
        {children}
        <details className="student-workflow-explainer"><summary>How scheduling works</summary><dl>{journey.steps.map(step => <div key={step.title}><dt>{step.title}</dt><dd>{step.description}</dd></div>)}</dl></details>
      </div>
    </section>;
  }
  return (
    <section className={`admin-panel student-workflow${compact ? " is-compact" : ""}${inline ? " is-inline" : ""}`} aria-labelledby="student-workflow-heading">
      {inline ? <h2 className="visually-hidden" id="student-workflow-heading">Your scheduling steps</h2> : <div className="panel-header"><div><h2 className="panel-title" id="student-workflow-heading">Your scheduling steps</h2><p className="section-meta">{journey.message}</p></div>{journey.action ? <Link className="secondary-button" to={journey.action.to}>{journey.action.label}</Link> : null}</div>}
      <ol className="student-step-list" style={{ "--student-step-count": journey.steps.length }}>
        {journey.steps.map((step, index) => (
          <li key={step.title} className={index === journey.current ? "is-current" : ""} aria-current={index === journey.current ? "step" : undefined}>
            {inline && step.to?.startsWith("#") ? <a className="student-step-jump" href={step.to}><span className="student-step-number" aria-hidden="true">{index + 1}</span><span>{step.title}</span></a> : <><span className="student-step-number" aria-hidden="true">{index + 1}</span>
            <div><div className="student-step-title"><h3>{step.title}</h3>{index === journey.current ? <span className="student-step-marker">Current stage</span> : null}</div>{!compact ? <p>{step.description}</p> : null}{step.to ? step.to.startsWith("#") ? <a className="text-link" href={step.to}>{step.action}<span aria-hidden="true"> →</span></a> : <Link className="text-link" to={step.to}>{step.action}<span aria-hidden="true"> →</span></Link> : null}</div>
            </>}
          </li>
        ))}
      </ol>
      {compact ? <details className="student-workflow-explainer"><summary>{inline ? "Preferences help" : "How scheduling works"}</summary>{inline ? <p>{journey.message}</p> : null}<dl>{journey.steps.map((step) => <div key={step.title}><dt>{step.title}</dt><dd>{step.description}</dd></div>)}</dl>{children}</details> : null}
    </section>
  );
}
