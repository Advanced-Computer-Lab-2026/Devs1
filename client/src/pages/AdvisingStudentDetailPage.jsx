import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { getApiErrorMessage } from "../api/authApi";
import { createAdvisingDraft, getAdvisingStudent, requestMandatoryCourseRemoval } from "../api/advisingApi";
import { decideMandatoryCourseRemoval } from "../api/coordinatorApi";
import { useAuth } from "../context/useAuth";
import MandatoryCourseRemovalDecision from "./MandatoryCourseRemovalDecision";
import MandatoryCourseRemovalRequestForm from "./MandatoryCourseRemovalRequestForm";
import EligibleAdvisingCourses from "./EligibleAdvisingCourses";
import DeferredDisclosure from "../components/DeferredDisclosure";
import BachelorProjectPanel from "./BachelorProjectPanel";
import ExtraHoursRequestHistory from "./ExtraHoursRequestHistory";
import { BachelorEligibility, CreditHourAllowance } from "./AdvisingSummary";
import AppPageShell from "./AppPageShell";
import { getStudentDirectoryReturn } from "./studentNavigation";
import { formatDateTime, formatRelative, seasonLabel } from "./advisingFormat";
import "./studentWorkflow.css";

const PREFERENCE_LABELS = {
  PREFERRED_DAY: "Preferred day",
  AVOIDED_DAY: "Day to avoid",
  PREFERRED_TIME_RANGE: "Preferred time",
  AVOIDED_TIME_RANGE: "Time to avoid",
  PREFERRED_GROUP: "Preferred group",
  DESIRED_DAY_OFF: "Desired day off",
};

const REASON_LABELS = { FAILED: "Failed", UNATTENDED: "Unattended" };

const titleCase = (text) =>
  /^[A-Z_]+$/.test(text) ? text.charAt(0) + text.slice(1).toLowerCase().replace(/_/g, " ") : text;

// Preference values are free-form (a day, a time range, a group), so they are
// shown in the most readable form their shape allows.
const formatPreferenceValue = (value, depth = 0) => {
  if (value === null || value === undefined) return "—";
  if (typeof value !== "object") return titleCase(String(value));
  // Mixed preference values may contain deeply nested JSON. Bound recursion
  // while preserving ordinary objects, arrays, false and zero.
  if (depth >= 20) {
    try { return JSON.stringify(value); } catch { return "Nested preference value"; }
  }
  const format = (item) => formatPreferenceValue(item, depth + 1);
  if (Array.isArray(value)) return value.length ? value.map(format).join(", ") : "[]";
  const present = (item) => item !== null && item !== undefined && item !== "";
  if (present(value.start) || present(value.end)) {
    const range = `${present(value.start) ? format(value.start) : "?"} – ${present(value.end) ? format(value.end) : "?"}`;
    return present(value.day) ? `${format(value.day)} ${range}` : range;
  }
  if (present(value.courseCode) || present(value.groupNumber)) {
    return [
      present(value.courseCode) ? format(value.courseCode) : null,
      present(value.componentType) ? format(value.componentType) : null,
      present(value.groupNumber) ? `group ${format(value.groupNumber)}` : null,
    ]
      .filter(Boolean)
      .join(" · ");
  }
  const entries = Object.entries(value);
  return entries.length ? entries.map(([key, item]) => `${key}: ${format(item)}`).join(", ") : "{}";
};

const WAITING_ON_LABELS = {
  ADVISOR: "Advisor",
  COORDINATOR: "Coordinator",
  STUDENT: "Student",
};

// Requirement 53: the advising details of a student opened from the search or
// filter results. Any Advisor may open any advising student.
// Requirements 58 and 61: the scheduling preferences and mandatory-course
// candidates the Advisor works from while creating or updating the draft.
export default function AdvisingStudentDetailPage() {
  const { studentId } = useParams();
  // Each student owns a separate read and mutation lifecycle. Late responses
  // from the previous page must never replace the current profile.
  return <AdvisingStudentDetail key={studentId} studentId={studentId} />;
}

function AdvisingStudentDetail({ studentId }) {
  const location = useLocation();
  const { user } = useAuth();
  const isCoordinator = user?.role === "COORDINATOR";
  const isAdvisor = user?.role === "ADVISOR";
  const [details, setDetails] = useState(null);
  // Requirement 73: sibling mutations refresh course totals even when the
  // separate student-details read fails after a committed change.
  const [courseRefreshVersion, setCourseRefreshVersion] = useState(0);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  // Requirement 62: keep creation feedback separate from the existing read flow.
  const [creatingDraft, setCreatingDraft] = useState(false);
  const detailMutationRef = useRef(false);
  const [draftFeedback, setDraftFeedback] = useState({ text: "", type: "" });
  // Requirement 69: show the committed decision even after its pending row disappears.
  const [savingDecision, setSavingDecision] = useState(false);
  const [decisionFeedback, setDecisionFeedback] = useState({ text: "", type: "" });
  // Requirement 64: one removal request form open at a time.
  const [removalCourseId, setRemovalCourseId] = useState("");
  const [submittingRemoval, setSubmittingRemoval] = useState(false);
  const [removalFeedback, setRemovalFeedback] = useState({ text: "", type: "" });

  useEffect(() => {
    let cancelled = false;

    getAdvisingStudent(studentId)
      .then((response) => {
        if (!cancelled) setDetails(response.data);
      })
      .catch((error) => {
        if (!cancelled) setMessage(getApiErrorMessage(error, "Unable to load the student's advising details."));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [studentId]);

  // Return to the list with the same search and filters it was opened from.
  const backTo = getStudentDirectoryReturn(user?.role, location.state);
  const navigationState = isCoordinator ? { fromDirectory: backTo } : { from: location.state?.from || "" };
  const student = details?.student;
  const labels = details?.labels;
  const term = details?.academicTerm;

  // Requirement 62: preferences remain visible throughout creation and are
  // refreshed from the server with the persisted draft and derived workflow.
  const handleCreateDraft = async () => {
    if (detailMutationRef.current || !term || student.schedule || student.enrollmentStatus !== "ACTIVE") return;
    detailMutationRef.current = true;
    setCreatingDraft(true);
    setDraftFeedback({ text: "", type: "" });
    try {
      const response = await createAdvisingDraft(studentId, term.id);
      // Requirement 62: retain the displayed preferences if only the saved
      // schedule can be returned after a details-refresh failure.
      if (response.data.student) {
        setDetails(response.data);
      } else {
        setDetails((current) => current?.student?.studentId === studentId ? {
          ...current,
          student: { ...current.student, schedule: response.data.schedule },
        } : current);
      }
      setDraftFeedback({ text: response.data.message, type: "success" });
    } catch (error) {
      let text = getApiErrorMessage(error, "Unable to create the student's draft schedule.");
      // A concurrent request, including one whose response was lost, may have
      // saved the draft already. Refresh its state before offering a retry.
      if (error.response?.status === 409) {
        try {
          const refreshed = await getAdvisingStudent(studentId);
          setDetails(refreshed.data);
        } catch {
          text += " Reload the student's details to see the latest state.";
        }
      }
      setDraftFeedback({
        text,
        type: "error",
      });
    } finally {
      detailMutationRef.current = false;
      setCreatingDraft(false);
    }
  };

  // Requirement 69: refresh the existing mandatory list, draft and derived
  // workflow after a decision; a refresh failure does not imply a failed save.
  const handleRemovalDecision = async (requestId, status, responseNote) => {
    if (detailMutationRef.current || !isCoordinator) return;
    detailMutationRef.current = true;
    setSavingDecision(true);
    setDecisionFeedback({ text: "", type: "" });
    try {
      const response = await decideMandatoryCourseRemoval(requestId, status, responseNote);
      setCourseRefreshVersion((version) => version + 1);
      setDecisionFeedback({ text: response.data.message, type: "success" });
      try {
        const refreshed = await getAdvisingStudent(studentId);
        setDetails(refreshed.data);
      } catch {
        setDecisionFeedback({
          text: `${response.data.message} Reload the student's details to see the latest state.`,
          type: "success",
        });
      }
    } catch (error) {
      let text = getApiErrorMessage(error, "Unable to save the removal decision.");
      // Another Coordinator, or a retry after a lost success response, may
      // already have decided this request. Reconcile the list and draft.
      if (error.response?.status === 409) {
        setCourseRefreshVersion((version) => version + 1);
        try {
          const refreshed = await getAdvisingStudent(studentId);
          setDetails(refreshed.data);
        } catch {
          text += " Reload the student's details to see the latest state.";
        }
      }
      setDecisionFeedback({ text, type: "error" });
    } finally {
      detailMutationRef.current = false;
      setSavingDecision(false);
    }
  };

  // Requirement 64: a committed request is reported even if the refresh that
  // shows it as pending fails.
  const handleRemovalRequest = async (courseId, reasonType, reason) => {
    if (detailMutationRef.current || !isAdvisor) return;
    detailMutationRef.current = true;
    setSubmittingRemoval(true);
    setRemovalFeedback({ text: "", type: "" });
    try {
      const response = await requestMandatoryCourseRemoval(studentId, courseId, reasonType, reason);
      setRemovalCourseId("");
      setRemovalFeedback({ text: response.data.message, type: "success" });
      try {
        const refreshed = await getAdvisingStudent(studentId);
        setDetails((current) => current?.student?.studentId === studentId ? refreshed.data : current);
      } catch {
        setRemovalFeedback({
          text: `${response.data.message} Reload the student's details to see the latest state.`,
          type: "success",
        });
      }
    } catch (error) {
      setRemovalFeedback({ text: getApiErrorMessage(error, "Unable to submit the removal request."), type: "error" });
    } finally {
      detailMutationRef.current = false;
      setSubmittingRemoval(false);
    }
  };

  // Requirement 71: the add response confirms persistence; refresh the shared
  // student details independently to update the draft summary.
  const handleCourseAdded = async () => {
    setCourseRefreshVersion((version) => version + 1);
    const response = await getAdvisingStudent(studentId);
    setDetails((current) => current?.student?.studentId === studentId ? response.data : current);
  };

  return (
    <AppPageShell
      eyebrow={`ADVISING DETAILS · ${studentId}`}
      title={student ? student.fullName : "Advising details"}
      backTo={backTo}
      backLabel={isCoordinator ? "Students" : "Advising students"}
      actions={
        student ? (
          <>
            <Link className="secondary-button" to={`/advising/students/${studentId}/academic-history`} state={navigationState}>
              Academic history
            </Link>
            {isAdvisor ? <a className="primary-button" href="#eligible-courses-heading">
              Request extra hours
            </a> : null}
            {isAdvisor ? <Link className="primary-button" to={`/advising/students/${studentId}/graduation-plan`}>
              Graduation plan
            </Link> : null}
            {student.schedule &&
            ["DRAFT", "READY_FOR_STUDENT_REVIEW", "PROCESSED"].includes(student.schedule.status) ? (
              <Link className="secondary-button" to={`/advising/students/${studentId}/schedule`} state={navigationState}>
                Schedule
              </Link>
            ) : null}
          </>
        ) : null
      }
    >
      {message ? <p className="feedback feedback-error" role="alert">{message}</p> : null}
      {loading ? <p className="admin-hint loading-indicator">Loading advising details...</p> : null}

      {student ? (
        <>
          <details className="workspace-disclosure">
          <summary>Student information <span>{student.studentId} · {student.major} · Semester {student.currentSemester}</span></summary>
          <section className="admin-panel" aria-label="Student profile">
            <div className="detail-header summary-grid">
              <div>
                <p className="detail-label">Student ID</p>
                <p className="detail-value mono-value">{student.studentId}</p>
                <p className="detail-sub">{student.email}</p>
              </div>
              <div>
                <p className="detail-label">Major</p>
                <p className="detail-value">{student.major}</p>
                <p className="detail-sub">{student.faculty} · Semester {student.currentSemester}</p>
              </div>
              <div>
                <p className="detail-label">GPA</p>
                <p className="detail-value">{student.gpa.toFixed(2)}</p>
                <p className="detail-sub">
                  {student.academicStanding === "PROBATION" ? "On probation" : "Good standing"}
                </p>
              </div>
              <div>
                <p className="detail-label">Advisor</p>
                <p className="detail-value">
                  {student.advisor?.fullName || "Not assigned"}
                  {student.isMyStudent ? <span className="mine-badge">You</span> : null}
                </p>
                {student.advisor ? <p className="detail-sub">{student.advisor.email}</p> : null}
              </div>
              <div>
                <p className="detail-label">Last update</p>
                <p className="detail-value">
                  {student.lastUpdatedAt ? formatRelative(student.lastUpdatedAt) : "—"}
                </p>
                {student.lastUpdatedAt ? (
                  <p className="detail-sub">{formatDateTime(student.lastUpdatedAt)}</p>
                ) : null}
              </div>
            </div>
          </section>
          </details>

          <section className="admin-panel" aria-labelledby="advising-heading">
            <h2 className="panel-title" id="advising-heading">
              Advising{term ? ` · ${seasonLabel(term.season)} ${term.academicYear}` : ""}
            </h2>
            <div className="advising-overview">
              <div>
                <p className="detail-label">Advising reasons</p>
                {student.advisingReasons.length > 0 ? (
                  <ul className="reason-list">
                    {student.advisingReasons.map((reason) => (
                      <li key={reason} className="reason-chip">
                        {labels.advisingReasons[reason] || reason}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="cell-muted">None recorded</p>
                )}
              </div>
              <div>
                <p className="detail-label">Schedule status</p>
                <span className={`status-badge workflow-${student.workflow.status.toLowerCase()}`}>
                  {student.workflow.label}
                </span>
              </div>
              <div>
                <p className="detail-label">Blocking step</p>
                {student.workflow.blockingStep ? (
                  <>
                    <span className="waiting-on">
                      Waiting on {WAITING_ON_LABELS[student.workflow.waitingOn] || "—"}
                    </span>
                    <span className="cell-secondary">{student.workflow.blockingStep}</span>
                  </>
                ) : (
                  <p className="cell-muted">Nothing blocking</p>
                )}
              </div>
              {/* Requirement 59: system-calculated allowance and eligibility. */}
              {details.advisingSummary ? (
                <>
                  <div>
                    <p className="detail-label">Credit-hour allowance</p>
                    <CreditHourAllowance allowance={details.advisingSummary.creditHourAllowance} />
                  </div>
                  <div className="advising-overview-wide">
                    <details className="workspace-inline-disclosure"><summary>Bachelor project eligibility</summary>
                    <BachelorEligibility bachelorProject={details.advisingSummary.bachelorProject} />
                    </details>
                  </div>
                </>
              ) : null}
            </div>
          </section>

          {/* Requirement 62: start a draft alongside the existing preferences.
              Optional preferences never determine whether creation is enabled. */}
          <section className="admin-panel" aria-labelledby="draft-heading">
            <div className="panel-header">
              <h2 className="panel-title" id="draft-heading">Draft schedule</h2>
              {!student.schedule ? (
                <button
                  className="primary-button"
                  type="button"
                  onClick={handleCreateDraft}
                  disabled={creatingDraft || savingDecision || submittingRemoval || !term || student.enrollmentStatus !== "ACTIVE"}
                >
                  {creatingDraft ? "Creating draft..." : "Create draft schedule"}
                </button>
              ) : null}
            </div>
            {draftFeedback.text ? (
              <p className={`feedback feedback-${draftFeedback.type}`} role={draftFeedback.type === "error" ? "alert" : "status"}>
                {draftFeedback.text}
              </p>
            ) : null}
            {student.schedule ? (
              <p className="admin-hint">
                A schedule already exists for this term.
                {["DRAFT", "READY_FOR_STUDENT_REVIEW", "PROCESSED"].includes(student.schedule.status) ? (
                  <> <Link to={`/advising/students/${studentId}/schedule`} state={navigationState}>Open schedule</Link>.</>
                ) : null}
              </p>
            ) : (
              <p className="admin-hint">
                {!term
                  ? "An academic term must be configured before a draft can be created."
                  : student.enrollmentStatus !== "ACTIVE"
                    ? "A draft cannot be created for an inactive student."
                    : "Create an empty draft for this term. Submitted preferences are shown below, and a draft can be created without them."}
              </p>
            )}
          </section>

          {/* Requirement 58: the student's latest submitted scheduling preferences,
              shown while the draft schedule for this term is created or updated. */}
          {/* Requirement 60: a draft-level choice made before courses are selected,
              so it sits with the draft rather than inside the course list. */}
          {details.bachelorProject ? <details className="workspace-disclosure" open={Boolean(details.bachelorProject.selected)}>
            <summary>Bachelor project <span>{details.bachelorProject.selected ? "Included or planned" : details.bachelorProject.eligible ? "Eligible · choose a term" : "Eligibility and planning"}</span></summary>
            <BachelorProjectPanel key={`bachelor-${studentId}`} studentId={studentId}
              bachelorProject={details.bachelorProject} onChanged={handleCourseAdded} />
          </details> : null}

          <details className="workspace-disclosure" open={Boolean(details.preferences?.items?.length || details.preferences?.note)}>
          <summary>Scheduling preferences <span>{details.preferences?.items?.length || 0} ranked{details.preferences?.note ? " · note included" : ""}</span></summary>
          <section className="admin-panel" aria-labelledby="preferences-heading">
            <div className="panel-header">
              <h2 className="panel-title" id="preferences-heading">
                Scheduling preferences{term ? ` · ${seasonLabel(term.season)} ${term.academicYear}` : ""}
              </h2>
              {details.preferences ? (
                <span className="section-meta">
                  Last updated {formatDateTime(details.preferences.updatedAt)}
                  {details.preferences.submittedAt &&
                  details.preferences.submittedAt !== details.preferences.updatedAt
                    ? ` · submitted ${formatDateTime(details.preferences.submittedAt)}`
                    : ""}
                </span>
              ) : null}
            </div>
            {details.preferences && details.preferences.items.length > 0 ? (
              <>
                <ol className="preference-list">
                  {details.preferences.items.map((preference) => (
                    <li key={`${preference.priority}-${preference.type}`}>
                      <span className="preference-priority">{preference.priority}</span>
                      <span className="preference-type">{PREFERENCE_LABELS[preference.type] || preference.type}</span>
                      <span className="preference-value">{formatPreferenceValue(preference.value)}</span>
                    </li>
                  ))}
                </ol>
              </>
            ) : (
              <p className="admin-hint">
                {details.preferences?.note
                  ? "No ranked preferences submitted for this term. The draft schedule can still be created."
                  : "No preferences submitted for this term. The draft schedule can still be created without them."}
              </p>
            )}
            {/* Requirement 62: a submitted note is visible even without ranked preferences. */}
            {details.preferences?.note ? (
              <p className="preference-note">“{details.preferences.note}”</p>
            ) : null}
            <p className="detail-note">
              Preferences are satisfied only when feasible. They never override mandatory courses,
              prerequisites, published offerings, capacity, timetable clashes, credit-hour limits or
              extra-hour approvals.
            </p>
          </section>
          </details>

          {/* Requirement 61: failed and unattended courses as mandatory-course
              candidates; an approved removal takes a course off the list. */}
          <details className="workspace-disclosure" open={details.mandatoryCourses.candidates.length > 0}>
          <summary>Mandatory courses <span>{details.mandatoryCourses.candidates.length} to review</span></summary>
          <section className="admin-panel" aria-labelledby="mandatory-heading">
            <div className="panel-header">
              <h2 className="panel-title" id="mandatory-heading">Mandatory-course candidates</h2>
              <span className="section-meta">
                {details.mandatoryCourses.candidates.length} mandatory
              </span>
            </div>
            <p className="detail-note mandatory-intro">
              Failed and unattended courses must be included in the draft schedule before any other
              course, unless a removal is approved. Courses not listed here are not mandatory. Add them to
              the draft from the course list below.
            </p>
            {removalFeedback.text ? (
              <p className={`feedback feedback-${removalFeedback.type}`} role={removalFeedback.type === "error" ? "alert" : "status"}>
                {removalFeedback.text}
              </p>
            ) : null}
            {details.mandatoryCourses.candidates.length === 0 ? (
              <p className="admin-hint">This student has no failed or unattended courses to repeat.</p>
            ) : (
              <table className="group-table mandatory-table">
                <caption className="visually-hidden">Mandatory-course candidates</caption>
                <thead>
                  <tr>
                    <th scope="col">Course</th>
                    <th scope="col">Why mandatory</th>
                    <th scope="col">Last attempt</th>
                    <th scope="col" className="num">Hours</th>
                    <th scope="col">This term</th>
                    {isAdvisor ? <th scope="col">Removal</th> : null}
                  </tr>
                </thead>
                <tbody>
                  {details.mandatoryCourses.candidates.map((course) => (
                    <tr key={course.courseId}>
                      <td>
                        <span className="mandatory-badge">Mandatory</span>
                        <span className="mono">{course.code}</span>
                        <span className="cell-secondary">{course.name}</span>
                      </td>
                      <td>
                        {course.reasons.map((reason) => (
                          <span key={reason} className={`status-badge reason-${reason.toLowerCase()}`}>
                            {REASON_LABELS[reason]}
                          </span>
                        ))}
                        {course.removalPending ? (
                          <span className="cell-secondary">Removal requested, awaiting Coordinator decision</span>
                        ) : null}
                      </td>
                      <td className="cell-nowrap">
                        {seasonLabel(course.lastAttempt.term.season)} {course.lastAttempt.term.academicYear}
                        <span className="cell-secondary">Grade {course.lastAttempt.grade || "—"}</span>
                      </td>
                      <td className="num">{course.creditHours}</td>
                      <td>
                        {course.inCurrentRegistration
                          ? "Already being retaken"
                          : course.offeredThisTerm
                            ? "Offered"
                            : `Not offered in ${term ? seasonLabel(term.season) : "this term"}`}
                      </td>
                      {/* Requirement 64: Advisors ask the Coordinator to remove the course. */}
                      {isAdvisor ? (
                        <td>
                          {course.removalPending ? (
                            <span className="cell-secondary">Awaiting Coordinator decision</span>
                          ) : removalCourseId === course.courseId ? (
                            <MandatoryCourseRemovalRequestForm course={course} busy={submittingRemoval} disabled={creatingDraft}
                              onSubmit={handleRemovalRequest} onCancel={() => setRemovalCourseId("")} />
                          ) : (
                            <button className="secondary-button" type="button"
                              aria-label={`Request removal of ${course.code}`}
                              disabled={creatingDraft || submittingRemoval || Boolean(removalCourseId)}
                              onClick={() => { setRemovalFeedback({ text: "", type: "" }); setRemovalCourseId(course.courseId); }}>
                              Request removal
                            </button>
                          )}
                        </td>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {details.mandatoryCourses.removedByApproval.length > 0 ? (
              <div className="removed-courses">
                <p className="detail-label">No longer mandatory (removal approved)</p>
                <ul className="detail-list">
                  {details.mandatoryCourses.removedByApproval.map((course) => (
                    <li key={course.courseId}>
                      <span className="detail-list-name">
                        {course.code} · {course.name}
                      </span>
                      <span className="detail-list-meta">
                        {course.reasons.map((reason) => REASON_LABELS[reason]).join(" and ")}
                        {course.removalDecidedAt ? ` · approved ${formatDateTime(course.removalDecidedAt)}` : ""}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </section>
          </details>

          {/* Requirement 70: refresh eligibility when the student's details change. */}
          <DeferredDisclosure className="workspace-disclosure" open={student.schedule?.status === "DRAFT"}
            summary={<>Course selection <span>Draft courses, eligible courses and extra hours</span></>}>
            <EligibleAdvisingCourses key={studentId} studentId={studentId} academicTerm={term} refreshKey={details}
              refreshVersion={courseRefreshVersion}
              onCourseAdded={handleCourseAdded} canRequestExtraHours={user?.role === "ADVISOR"} />
          </DeferredDisclosure>

          <details className="workspace-disclosure" open={student.pendingRequests.length > 0 || Boolean(decisionFeedback.text)}>
          <summary>Pending requests <span>{student.pendingRequests.length} pending</span></summary>
          <section className="admin-panel" aria-labelledby="requests-heading">
            <div className="panel-header">
              <h2 className="panel-title" id="requests-heading">Pending requests</h2>
              <span className="section-meta">
                {student.pendingRequests.length} pending
              </span>
            </div>
            {decisionFeedback.text ? (
              <p className={`feedback feedback-${decisionFeedback.type}`} role={decisionFeedback.type === "error" ? "alert" : "status"}>
                {decisionFeedback.text}
              </p>
            ) : null}
            {student.pendingRequests.length === 0 ? (
              <p className="admin-hint">This student has no pending requests.</p>
            ) : (
              <table className="group-table requests-table">
                <caption className="visually-hidden">Pending requests</caption>
                <thead>
                  <tr>
                    <th scope="col">Type</th>
                    <th scope="col">Course</th>
                    <th scope="col">Details</th>
                    <th scope="col">Submitted</th>
                    {isCoordinator ? <th scope="col">Decision</th> : null}
                  </tr>
                </thead>
                <tbody>
                  {student.pendingRequests.map((request, index) => (
                    <tr key={request.requestId || `${request.type}-${index}`}>
                      <td>{labels.pendingRequestTypes[request.type] || request.type}</td>
                      <td>
                        {request.course ? (
                          <>
                            <span className="mono">{request.course.code}</span>
                            <span className="cell-secondary">{request.course.name}</span>
                          </>
                        ) : (
                          <span className="cell-muted">—</span>
                        )}
                      </td>
                      <td>{request.detail}</td>
                      <td className="cell-nowrap">
                        {request.submittedAt ? formatDateTime(request.submittedAt) : "—"}
                      </td>
                      {isCoordinator ? (
                        <td>
                          {request.type === "MANDATORY_REMOVAL" && request.requestId ? (
                            <MandatoryCourseRemovalDecision request={request} busy={savingDecision} disabled={creatingDraft} onDecision={handleRemovalDecision} />
                          ) : <span className="cell-muted">—</span>}
                        </td>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
          </details>
          <ExtraHoursRequestHistory key={`extra-hours-history-${studentId}`} studentId={studentId} canWithdraw={isAdvisor} />
        </>
      ) : null}
    </AppPageShell>
  );
}
