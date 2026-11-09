import { useRef, useState } from "react";
import { lookupAdvisor, addAdvisor, removeAdvisor } from "../api/coordinatorApi";
import { getApiErrorMessage } from "../api/authApi";
import AppPageShell from "./AppPageShell";
import "./coordinator.css";

// Existing Coordinator membership workflow, moved out of the student directory.
export default function AdvisorMembershipPage() {
  const [advisorEmail, setAdvisorEmail] = useState("");
  const [advisorPreview, setAdvisorPreview] = useState(null);
  const [membershipFeedback, setMembershipFeedback] = useState(null);
  const [membershipLoading, setMembershipLoading] = useState(false);
  const busy = useRef(false);

  // Requirement 11: show the advisor's name after validating their GUC email.
  const previewAdvisor = async (event) => {
    event.preventDefault();
    if (busy.current) return;
    busy.current = true;
    setMembershipLoading(true);
    setMembershipFeedback(null);
    try {
      const response = await lookupAdvisor(advisorEmail);
      setAdvisorPreview(response.data.advisor);
    } catch (error) {
      setAdvisorPreview(null);
      setMembershipFeedback({
        type: "error",
        text: getApiErrorMessage(error, "Unable to find an advisor with that email."),
      });
    } finally {
      busy.current = false;
      setMembershipLoading(false);
    }
  };

  // Requirements 11-12: add or remove membership after confirming the email.
  const changeAdvisor = async (action) => {
    if (busy.current || !advisorPreview) return;
    busy.current = true;
    setMembershipLoading(true);
    setMembershipFeedback(null);
    try {
      const response = action === "add"
        ? await addAdvisor(advisorEmail)
        : await removeAdvisor(advisorEmail);
      setAdvisorPreview(response.data.advisor);
      const membershipAction = action === "add" ? "added to" : "removed from";
      setMembershipFeedback({
        type: "success",
        text: `${response.data.advisor.fullName} (${response.data.advisor.email}) was ${membershipAction} the advising system successfully.`,
      });
      if (action === "remove") setAdvisorPreview(null);
    } catch (error) {
      setMembershipFeedback({
        type: "error",
        text: getApiErrorMessage(error, "Unable to update advisor membership."),
      });
    } finally {
      busy.current = false;
      setMembershipLoading(false);
    }
  };

  return <AppPageShell eyebrow="COORDINATOR WORKSPACE" title="Advisor membership" backTo="/coordinator/students" backLabel="Students" description="Look up an advisor and manage their membership in the advising system.">
        <section className="admin-panel advisor-membership-panel">
          <div>
            <h2>Find an advisor</h2>
            <p className="admin-hint">Look up an advisor by GUC email, then add or remove them from the advising system.</p>
          </div>
          <form className="advisor-lookup-form" onSubmit={previewAdvisor}>
            <label>
              Advisor GUC email
              <input
                type="email"
                value={advisorEmail}
                disabled={membershipLoading}
                onChange={(event) => {
                  setAdvisorEmail(event.target.value);
                  setAdvisorPreview(null);
                  setMembershipFeedback(null);
                }}
                placeholder="name@guc.edu.eg"
                required
              />
            </label>
            <button className="secondary-button" type="submit" disabled={membershipLoading}>
              {membershipLoading ? "Working..." : "Look up"}
            </button>
          </form>
          {advisorPreview ? (
            <div className="advisor-preview">
              <span>
                <strong>{advisorPreview.fullName}</strong>
                <span>{advisorPreview.email}</span>
              </span>
              <button className="secondary-button" type="button" onClick={() => changeAdvisor("add")} disabled={membershipLoading}>
                Add advisor
              </button>
              <button className="secondary-button" type="button" onClick={() => changeAdvisor("remove")} disabled={membershipLoading}>
                Remove advisor
              </button>
            </div>
          ) : null}
          {membershipFeedback ? (
            <p
              className={`feedback feedback-${membershipFeedback.type}`}
              role={membershipFeedback.type === "error" ? "alert" : "status"}
            >
              {membershipFeedback.text}
            </p>
          ) : null}
        </section>
  </AppPageShell>;
}
