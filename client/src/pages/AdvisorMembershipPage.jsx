import { useEffect, useRef, useState } from "react";
import { lookupAdvisor, addAdvisor, removeAdvisor } from "../api/coordinatorApi";
import { listAdvisingStudents } from "../api/advisingApi";
import { getApiErrorMessage } from "../api/authApi";
import FilterPanel from "../components/FilterPanel";
import AppPageShell from "./AppPageShell";
import "./coordinator.css";
import "./advisorMembership.css";

// Existing Coordinator membership workflow, moved out of the student directory.
export default function AdvisorMembershipPage() {
  const [advisorEmail, setAdvisorEmail] = useState("");
  const [advisorPreview, setAdvisorPreview] = useState(null);
  const [membershipFeedback, setMembershipFeedback] = useState(null);
  const [membershipLoading, setMembershipLoading] = useState(false);
  const [rosterResult, setRosterResult] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [search, setSearch] = useState("");
  const [membership, setMembership] = useState("ACTIVE");
  const [page, setPage] = useState(1);
  const lookupInput = useRef(null);
  const busy = useRef(false);

  // Reuse the advising directory: it includes all active members and removed
  // advisors who still have assignments, not a complete archive of removals.
  useEffect(() => {
    let cancelled = false;
    listAdvisingStudents({}).then(({ data }) => {
      if (!Array.isArray(data.filterOptions?.advisors) || !Array.isArray(data.students)) throw new Error("Advisor list is unavailable.");
      if (!cancelled) setRosterResult({ key: attempt, advisors: data.filterOptions.advisors, students: data.students });
    }).catch(error => {
      if (!cancelled) setRosterResult({ key: attempt, error: getApiErrorMessage(error, "Unable to load advisors.") });
    });
    return () => { cancelled = true; };
  }, [attempt]);
  const rosterLoading = rosterResult?.key !== attempt;
  const roster = !rosterLoading ? rosterResult.advisors || [] : [];
  const query = search.trim().toLowerCase();
  const matches = roster.filter(advisor => (!membership || (membership === "REMOVED") === Boolean(advisor.removed))
    && `${advisor.fullName} ${advisor.email}`.toLowerCase().includes(query));
  const pageCount = Math.max(1, Math.ceil(matches.length / 6));
  const currentPage = Math.min(page, pageCount);
  const visible = matches.slice((currentPage - 1) * 6, currentPage * 6);
  const selectAdvisor = (advisor) => {
    if (busy.current) return;
    setAdvisorEmail(advisor.email);
    setAdvisorPreview({ ...advisor, advisingSystemStatus: advisor.removed ? "REMOVED" : "ACTIVE" });
    setMembershipFeedback(null);
    lookupInput.current?.focus();
  };

  // Requirement 11: show the advisor's name after validating their GUC email.
  const previewAdvisor = async (event) => {
    event.preventDefault();
    if (busy.current) return;
    busy.current = true;
    setMembershipLoading(true);
    setMembershipFeedback(null);
    try {
      const response = await lookupAdvisor(advisorEmail.trim());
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
        ? await addAdvisor(advisorPreview.email)
        : await removeAdvisor(advisorPreview.email);
      setAdvisorPreview(response.data.advisor);
      const membershipAction = action === "add" ? "added to" : "removed from";
      setMembershipFeedback({
        type: "success",
        text: `${response.data.advisor.fullName} (${response.data.advisor.email}) was ${membershipAction} the advising system successfully.`,
      });
      if (action === "remove") setAdvisorPreview(null);
      setAttempt(value => value + 1);
      setPage(1);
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

  return <AppPageShell eyebrow="COORDINATION" title="Advisor membership" backTo="/home" wide>
      <div className="membership-workspace">
        <section className="membership-roster" aria-labelledby="member-list-title" aria-busy={rosterLoading}>
          <div className="membership-roster-heading"><h2 id="member-list-title">Advising members</h2>
            <span>{rosterLoading ? "Loading…" : `${roster.filter(advisor => !advisor.removed).length} active`}</span>
          </div>
          <div className="membership-toolbar">
            <label className="membership-search">Search advisors<input type="search" placeholder="Name or GUC email" value={search} onChange={event => { setSearch(event.target.value); setPage(1); }} /></label>
            <FilterPanel activeCount={membership ? 1 : 0} onReset={() => { setMembership(""); setPage(1); }}>
              <label>Membership<select value={membership} onChange={event => { setMembership(event.target.value); setPage(1); }}>
                <option value="">All listed advisors</option><option value="ACTIVE">Active members</option><option value="REMOVED">Removed with assignments</option>
              </select></label>
            </FilterPanel>
          </div>
          {rosterLoading ? <p className="membership-state" role="status">Loading advisor membership…</p>
            : rosterResult.error ? <div className="membership-state" role="alert"><p>{rosterResult.error}</p><button className="secondary-button" type="button" onClick={() => setAttempt(value => value + 1)}>Retry advisors</button></div>
              : visible.length ? <div className="membership-table-scroll"><table className="membership-table"><caption className="visually-hidden">Advisor membership and current advising assignments</caption>
                <thead><tr><th scope="col">Advisor</th><th scope="col">Membership</th><th scope="col">Students</th><th scope="col"><span className="visually-hidden">Action</span></th></tr></thead>
                <tbody>{visible.map(advisor => <tr key={advisor.id} className={advisorPreview?.email === advisor.email ? "is-selected" : undefined}>
                  <th scope="row"><strong>{advisor.fullName}</strong><span>{advisor.email}</span></th>
                  <td><span className="membership-status">{advisor.removed ? "Removed" : "Active"}</span></td>
                  <td>{rosterResult.students.filter(student => student.advisor?.id === advisor.id).length}</td>
                  <td><button className="text-link" type="button" disabled={membershipLoading} onClick={() => selectAdvisor(advisor)} aria-label={`Manage ${advisor.fullName}'s membership`}>Manage <span aria-hidden="true">→</span></button></td>
                </tr>)}</tbody></table></div>
                : <div className="membership-state"><p>{search || membership !== "ACTIVE" ? "No advisors match these filters." : "No active advising members yet."}</p><span>Look up a GUC email to add a member.</span></div>}
          {!rosterLoading && !rosterResult.error && <div className="membership-roster-footer"><span>{matches.length ? `${(currentPage - 1) * 6 + 1}–${Math.min(currentPage * 6, matches.length)} of ${matches.length}` : "0 advisors"}</span>
            {pageCount > 1 && <div><button className="secondary-button" type="button" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}>Previous</button><button className="secondary-button" type="button" disabled={currentPage === pageCount} onClick={() => setPage(currentPage + 1)}>Next</button></div>}
          </div>}
          {membership !== "ACTIVE" && <p className="membership-scope-note">Removed advisors appear here only while they have current student assignments.</p>}
        </section>
        <section className="admin-panel advisor-membership-panel" aria-labelledby="membership-lookup-title">
          <h2 id="membership-lookup-title">Manage membership</h2>
          <p className="admin-hint">Select an advisor or look up their GUC email.</p>
          <form className="advisor-lookup-form" onSubmit={previewAdvisor}>
            <label>
              Advisor GUC email
              <input
                ref={lookupInput}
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
            <button className="primary-button" type="submit" disabled={membershipLoading}>
              {membershipLoading ? "Working..." : "Look up"}
            </button>
          </form>
          {advisorPreview ? (
            <div className="advisor-preview">
              <span>
                <strong>{advisorPreview.fullName}</strong>
                <span>{advisorPreview.email}</span>
                {advisorPreview.advisingSystemStatus && <small>{advisorPreview.advisingSystemStatus === "ACTIVE" ? "Active member" : "Removed member"}</small>}
              </span>
              <div className="membership-actions">
              <button className="secondary-button" type="button" onClick={() => changeAdvisor("add")} disabled={membershipLoading}>
                Add advisor
              </button>
              <button className="secondary-button" type="button" onClick={() => changeAdvisor("remove")} disabled={membershipLoading}>
                Remove advisor
              </button>
              </div>
              <p className="membership-preservation-note">Removing membership keeps existing student assignments and history.</p>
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
      </div>
  </AppPageShell>;
}
