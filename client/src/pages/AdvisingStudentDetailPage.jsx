import ContentSkeleton, { SkeletonLine } from "../components/ContentSkeleton";
import { formatTime } from "../utils/timeFormat";
import { findPredefinedSlot } from "../utils/schedulingSlots";
import { useEffect, useRef, useState } from "react";
import { Link, Navigate, NavLink, useLocation, useNavigate, useParams } from "react-router-dom";
import { getApiErrorMessage } from "../api/authApi";
import { operationToast } from "../utils/operationToast";
import { createAdvisingDraft, getAdvisingStudent, requestMandatoryCourseRemoval } from "../api/advisingApi";
import { decideMandatoryCourseRemoval } from "../api/coordinatorApi";
import { useAuth } from "../context/useAuth";
import MandatoryCourseRemovalDecision from "./MandatoryCourseRemovalDecision";
import MandatoryCourseDetailsModal from "./MandatoryCourseDetailsModal";
import StudentPendingRequests from "./StudentPendingRequests";
import { mandatoryTermAvailability } from "./mandatoryCourseFormat";
import MandatoryCourseRemovalRequestForm from "./MandatoryCourseRemovalRequestForm";
import EligibleAdvisingCourses from "./EligibleAdvisingCourses";
import BachelorProjectPanel from "./BachelorProjectPanel";
import { BachelorEligibility, CreditHourAllowance } from "./AdvisingSummary";
import AppPageShell from "./AppPageShell";
import CoordinatorStudentDetailsShell from "./CoordinatorStudentDetailsShell";
import CoordinatorStudentInformation from "./CoordinatorStudentInformation";
import AdvisorStudentInformation from "./AdvisorStudentInformation";
import AdvisorBachelorReasons from "./AdvisorBachelorReasons";
import StudentProfileFields from "./StudentProfileFields";
import { formatDateTime, seasonLabel, WAITING_ON_LABELS } from "./advisingFormat";
import "./advisingStudentDetail.css";
import "./directoryScrollbar.css";

const PREFERENCE_LABELS = {
  PREFERRED_DAY: "Preferred day",
  AVOIDED_DAY: "Day to avoid",
  PREFERRED_TIME_RANGE: "Preferred slot",
  AVOIDED_TIME_RANGE: "Slot to avoid",
  PREFERRED_GROUP: "Preferred group",
  DESIRED_DAY_OFF: "Desired day off",
};

const REASON_LABELS = { FAILED: "Failed", UNATTENDED: "Unattended" };

const STUDENT_DETAIL_NAV_ICONS = {
  home: <><path d="m3 10 9-7 9 7" /><path d="M5 9v11h14V9M9 20v-6h6v6" /></>,
  student: <><circle cx="12" cy="8" r="3.5" /><path d="M5 20a7 7 0 0 1 14 0" /></>,
  academic: <><path d="M5 3.5h10l4 4V20a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1z" /><path d="M15 3.5V8h4M8 12h8M8 16h8" /></>,
  history: <><path d="M4 7V3.5M4 7h3.5" /><path d="M5.3 7.2a8 8 0 1 1-1.2 6.1" /><path d="M12 7v5l3 2" /></>,
  request: <><circle cx="12" cy="12" r="9" /><path d="M12 8v8M8 12h8" /></>,
  graduation: <><path d="m2.5 9 9.5-5 9.5 5-9.5 5z" /><path d="M6 11v5c3.7 3 8.3 3 12 0v-5M21.5 9v6" /></>,
  schedule: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M7 3v4M17 3v4M3 10h18M7 14h3M14 14h3M7 18h3" /></>,
  toggle: <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M9 4v16m4-11 3 3-3 3" /></>,
};

function StudentDetailNavIcon({ name }) {
  return <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{STUDENT_DETAIL_NAV_ICONS[name]}</svg>;
}

const titleCase = (text) =>
  /^[A-Z_]+$/.test(text) ? text.charAt(0) + text.slice(1).toLowerCase().replace(/_/g, " ") : text;

// Preference values are free-form (a day, a time range, a group), so they are
// shown in the most readable form their shape allows.
const formatPreferenceValue = (value, depth = 0) => {
  if (value === null || value === undefined) return "—";
  if (typeof value !== "object") return /^\d{2}:\d{2}$/.test(String(value)) ? formatTime(String(value)) : titleCase(String(value));
  // Mixed preference values may contain deeply nested JSON. Bound recursion
  // while preserving ordinary objects, arrays, false and zero.
  if (depth >= 20) {
    try { return JSON.stringify(value); } catch { return "Nested preference value"; }
  }
  const format = (item) => formatPreferenceValue(item, depth + 1);
  if (Array.isArray(value)) return value.length ? value.map(format).join(", ") : "[]";
  const present = (item) => item !== null && item !== undefined && item !== "";
  if (present(value.start) || present(value.end)) {
    const slot = findPredefinedSlot(value);
    const range = slot ? slot.label : `${present(value.start) ? format(value.start) : "?"} – ${present(value.end) ? format(value.end) : "?"}`;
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

function SchedulingPreferencesPanel({ preferences, term, showPolicyNote = true }) {
  return (
    <section className="admin-panel advising-scheduling-preferences" aria-labelledby="preferences-heading">
      <div className="panel-header">
        <h2 className="panel-title" id="preferences-heading">
          Scheduling preferences{term ? ` · ${seasonLabel(term.season)} ${term.academicYear}` : ""}
        </h2>
        {preferences ? (
          <span className="section-meta">
            Last updated {formatDateTime(preferences.updatedAt)}
            {preferences.submittedAt && preferences.submittedAt !== preferences.updatedAt
              ? ` · submitted ${formatDateTime(preferences.submittedAt)}`
              : ""}
          </span>
        ) : null}
      </div>
      {preferences && preferences.items.length > 0 ? (
        <ol className="preference-list">
          {preferences.items.map((preference) => (
            <li key={`${preference.priority}-${preference.type}`}>
              <span className="preference-priority">{preference.priority}</span>
              <span className="preference-type">{PREFERENCE_LABELS[preference.type] || preference.type}</span>
              <span className="preference-value">{formatPreferenceValue(preference.value)}</span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="admin-hint">
          {preferences?.note
            ? "No ranked preferences submitted for this term. The draft schedule can still be created."
            : "No preferences submitted for this term. The draft schedule can still be created without them."}
        </p>
      )}
      {preferences?.note ? <p className="preference-note">“{preferences.note}”</p> : null}
      {showPolicyNote ? <p className="detail-note">
        Preferences are satisfied only when feasible. They never override mandatory courses,
        prerequisites, published offerings, capacity, timetable clashes, credit-hour limits or
        extra-hour approvals.
      </p> : null}
    </section>
  );
}

function SchedulingPreferencesModal({ preferences, term, showPolicyNote = false, onClose }) {
  const dialogRef = useRef(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    dialog.showModal();
    return () => { if (dialog.open) dialog.close(); };
  }, []);
  return <dialog ref={dialogRef} className="coordinator-history-dialog coordinator-preferences-dialog directory-scrollbar" aria-labelledby="preferences-heading"
    onClose={() => { if (!dialogRef.current.open) onClose(); }} onClick={(event) => {
      if (event.target !== event.currentTarget) return;
      const bounds = event.currentTarget.getBoundingClientRect();
      if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) event.currentTarget.close();
    }}>
    <div className="coordinator-history-dialog-heading coordinator-preferences-close">
      <button type="button" className="page-back-button" aria-label="Close scheduling preferences" onClick={() => dialogRef.current.close()}>✕</button>
    </div>
    <SchedulingPreferencesPanel preferences={preferences} term={term} showPolicyNote={showPolicyNote} />
  </dialog>;
}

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

export function AdvisingStudentOtherDetailsPage() {
  const { studentId } = useParams();
  return <AdvisingStudentDetail key={`${studentId}-other`} studentId={studentId} view="other" />;
}

export function CoordinatorStudentDraftPage() {
  const { studentId } = useParams();
  return <AdvisingStudentDetail key={`${studentId}-draft`} studentId={studentId} view="draft" />;
}

export function AdvisorStudentDraftPage() {
  const { studentId } = useParams();
  return <AdvisingStudentDetail key={`${studentId}-advisor-draft`} studentId={studentId} view="draft" />;
}

function AdvisingStudentDetail({ studentId, view = "main" }) {
  const location = useLocation();
  const navigate = useNavigate();
  const { user } = useAuth();
  const isCoordinator = user?.role === "COORDINATOR";
  const isAdvisor = user?.role === "ADVISOR";
  const [studentNavExpanded, setStudentNavExpanded] = useState(false);
  const [preferencesOpen, setPreferencesOpen] = useState(false);
  const [extraHoursOpen, setExtraHoursOpen] = useState(location.hash === "#extra-hours-request-heading");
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
  const [mandatoryDetailsId, setMandatoryDetailsId] = useState(null);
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
  const fromPendingWork = isCoordinator && typeof location.state?.pendingWorkSearch === "string";
  const draftReturnPath = typeof location.state?.returnTo === "string"
    ? location.state.returnTo.split(/[?#]/, 1)[0]
    : "";
  const validDraftReturnPaths = new Set([
    `/advising/students/${encodeURIComponent(studentId)}`,
    `/coordinator/students/${encodeURIComponent(studentId)}`,
    `/advising/students/${encodeURIComponent(studentId)}/schedule`,
    `/coordinator/students/${encodeURIComponent(studentId)}/schedule`,
  ]);
  const draftReturnTo = validDraftReturnPaths.has(draftReturnPath) ? location.state.returnTo : "";
  const studentDetailsPath = `/${isCoordinator ? "coordinator" : "advising"}/students/${encodeURIComponent(studentId)}`;
  const backTo = view === "draft"
    ? draftReturnTo || studentDetailsPath
    : fromPendingWork
    ? `/coordinator/pending-work${location.state.pendingWorkSearch}`
    : `${isCoordinator ? "/coordinator/students" : "/advising/students"}${location.state?.from || ""}`;
  const handleDraftBack = () => {
    const historyIndex = window.history.state?.idx;
    if (Number.isInteger(historyIndex) && historyIndex > 0) {
      navigate(-1);
      return;
    }
    navigate(backTo, { replace: true, state: location.state });
  };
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
      operationToast.success({ title: "Draft schedule created", description: response.data.message });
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
      operationToast.success({ key: `removal-decision-${requestId}`, title: status === "APPROVED" ? "Removal approved" : "Removal rejected", description: response.data.message });
      try {
        const refreshed = await getAdvisingStudent(studentId);
        setDetails(refreshed.data);
      } catch {
        operationToast.warning({ key: `removal-decision-${requestId}`, title: "Decision saved; view needs refresh", description: "Reload the student's details to see the latest state." });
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
      operationToast.error({ key: `removal-decision-${requestId}`, title: "Decision could not be saved", description: text });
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
      operationToast.success({ key: `removal-request-${courseId}`, title: "Removal request submitted", description: response.data.message });
      try {
        const refreshed = await getAdvisingStudent(studentId);
        setDetails((current) => current?.student?.studentId === studentId ? refreshed.data : current);
      } catch {
        operationToast.warning({ key: `removal-request-${courseId}`, title: "Request saved; view needs refresh", description: "Reload the student's details to see the latest state." });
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

  const studentNavigation = student || (view === "other" && loading) ? (
        <nav id="advising-student-pages" className={`advising-student-detail-nav${studentNavExpanded ? " is-expanded" : ""}`} aria-label="Student pages">
          <button className="advising-student-nav-toggle" type="button"
            aria-label={studentNavExpanded ? "Collapse navigation" : "Expand navigation"}
            aria-expanded={studentNavExpanded} aria-controls="advising-student-pages"
            title={studentNavExpanded ? "Collapse navigation" : "Expand navigation"}
            onClick={() => setStudentNavExpanded((expanded) => !expanded)}>
            <StudentDetailNavIcon name="toggle" />
            {studentNavExpanded ? <span>Collapse menu</span> : null}
          </button>
          <NavLink end className="advising-student-nav-link" to="/home" aria-label="Home" title="Home">
            <StudentDetailNavIcon name="home" /><span>Home</span>
          </NavLink>
          <NavLink end className="advising-student-nav-link" to={`/advising/students/${studentId}`} state={location.state} aria-label="Student details and schedule" title="Student details and schedule">
            <StudentDetailNavIcon name="student" /><span>Student details &amp; schedule</span>
          </NavLink>
          <NavLink className="advising-student-nav-link" to={`/advising/students/${studentId}/other-details`} state={location.state} aria-label="Other student information" title="Other student information">
            <StudentDetailNavIcon name="academic" /><span>Other student information</span>
          </NavLink>
          <NavLink className="advising-student-nav-link" to={`/advising/students/${studentId}/academic-history`} state={location.state} aria-label="Academic history" title="Academic history">
            <StudentDetailNavIcon name="academic" /><span>Academic history</span>
          </NavLink>
          <NavLink className="advising-student-nav-link" to={`/advising/students/${studentId}/extra-hours-requests/history`} aria-label="Extra-hours history" title="Extra-hours history">
            <StudentDetailNavIcon name="history" /><span>Extra-hours history</span>
          </NavLink>
          {isAdvisor ? <Link className="advising-student-nav-link" to={`/advising/students/${studentId}/draft-schedule#extra-hours-request-heading`} state={location.state} aria-label="Request extra hours" title="Request extra hours">
            <StudentDetailNavIcon name="request" /><span>Request extra hours</span>
          </Link> : null}
          {isAdvisor ? <NavLink className="advising-student-nav-link" to={`/advising/students/${studentId}/graduation-plan`} aria-label="Graduation plan" title="Graduation plan">
            <StudentDetailNavIcon name="graduation" /><span>Graduation plan</span>
          </NavLink> : null}
          {student?.schedule && ["DRAFT", "READY_FOR_STUDENT_REVIEW", "PROCESSED"].includes(student.schedule.status) ? (
            <NavLink className="advising-student-nav-link" to={`/advising/students/${studentId}/schedule`} state={location.state} aria-label="Schedule" title="Schedule">
              <StudentDetailNavIcon name="schedule" /><span>Schedule</span>
            </NavLink>
          ) : null}
        </nav>
      ) : null;

  const draftAction = (isCoordinator || isAdvisor) && view === "main" && (student || loading) ? (
    <Link className="page-back-button coordinator-student-draft-link"
      to={`/${isCoordinator ? "coordinator" : "advising"}/students/${encodeURIComponent(studentId)}/draft-schedule`} state={location.state}>
      Manage schedule <span aria-hidden="true">→</span>
    </Link>
  ) : null;

  const compactMandatory = (isCoordinator || isAdvisor) && view === "main";
  const mandatoryDetails = compactMandatory ? details?.mandatoryCourses?.candidates.find(course => course.courseId === mandatoryDetailsId) : null;
  const mandatoryPanel = details?.mandatoryCourses ? (
          <section className="admin-panel mandatory-candidates-panel" aria-labelledby="mandatory-heading">
            <div className="panel-header">
              <h2 className="panel-title" id="mandatory-heading">Mandatory-course candidates</h2>
              <div className="section-meta mandatory-candidate-counts">
                <span><span>Mandatory this term</span><strong>{details.mandatoryCourses.candidates.filter((course) => course.requiredThisTerm).length}</strong></span>
                <span><span>To repeat</span><strong>{details.mandatoryCourses.candidates.length}</strong></span>
              </div>
            </div>
            {removalFeedback.text && !compactMandatory ? (
              <p className={`feedback feedback-${removalFeedback.type}`} role={removalFeedback.type === "error" ? "alert" : "status"}>
                {removalFeedback.text}
              </p>
            ) : null}
            {details.mandatoryCourses.candidates.length === 0 ? (
              <p className="admin-hint">This student has no failed or unattended courses to repeat.</p>
            ) : (
              <div className="mandatory-candidates-table-scroll directory-scrollbar" role="region" aria-label="Mandatory courses table" tabIndex={0}>
              <table className="group-table mandatory-table">
                <caption className="visually-hidden">Mandatory-course candidates</caption>
                <thead>
                  <tr>
                    <th scope="col">Course</th>
                    <th scope="col">Reason</th>
                    <th scope="col">Last attempt</th>
                    <th scope="col" className="num">Hours</th>
                    {!compactMandatory ? <th scope="col">This term</th> : null}
                    {isAdvisor && !compactMandatory ? <th scope="col">Removal</th> : null}
                  </tr>
                </thead>
                <tbody>
                  {details.mandatoryCourses.candidates.map((course) => (
                    <tr key={course.courseId} className={compactMandatory ? "mandatory-course-details-row" : undefined}
                      tabIndex={compactMandatory ? 0 : undefined}
                      aria-label={compactMandatory ? `View details for ${course.code}` : undefined}
                      aria-haspopup={compactMandatory ? "dialog" : undefined}
                      onClick={compactMandatory ? event => { event.currentTarget.focus(); setMandatoryDetailsId(course.courseId); } : undefined}
                      onKeyDown={compactMandatory ? event => {
                        if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) {
                          event.preventDefault(); setMandatoryDetailsId(course.courseId);
                        }
                      } : undefined}>
                      <td>
                        <div className="mandatory-course-heading"><span className="mono mandatory-course-code" title={!compactMandatory ? course.name : undefined} tabIndex={!compactMandatory ? 0 : undefined}>{course.code}</span>
                        {course.requiredThisTerm && !compactMandatory ? <span className="mandatory-badge">Mandatory</span> : null}</div>
                      </td>
                      <td>
                        {course.reasons.map((reason) => (
                          <span key={reason} className={`status-badge reason-${reason.toLowerCase()}`}>
                            {REASON_LABELS[reason]}
                          </span>
                        ))}
                        {course.removalPending && !compactMandatory ? (
                          <span className="cell-secondary">Removal requested, awaiting Coordinator decision</span>
                        ) : null}
                      </td>
                      <td className="cell-nowrap">
                        {compactMandatory ? <span className="mandatory-attempt">
                          <span className="mandatory-attempt-grade" aria-label={`Grade ${course.lastAttempt.grade || "—"}`}>{course.lastAttempt.grade || "—"}</span>
                          <span>{seasonLabel(course.lastAttempt.term.season)} {course.lastAttempt.term.academicYear}</span>
                        </span> : <>{seasonLabel(course.lastAttempt.term.season)} {course.lastAttempt.term.academicYear}
                          <span className="cell-secondary">Grade {course.lastAttempt.grade || "—"}</span></>}
                      </td>
                      <td className="num">{course.creditHours}</td>
                      {!compactMandatory ? <td>{mandatoryTermAvailability(course, term)}</td> : null}
                      {/* Requirement 64: Advisors ask the Coordinator to remove the course. */}
                      {isAdvisor && !compactMandatory ? (
                        <td>
                          {course.removalPending ? (
                            <span className="cell-secondary">Awaiting Coordinator decision</span>
                          ) : !course.offeredThisTerm ? (
                            <span className="cell-secondary">This course isn't offered in this semester, so a removal can't be requested now.</span>
                          ) : removalCourseId === course.courseId ? (
                            <MandatoryCourseRemovalRequestForm course={course} busy={submittingRemoval} disabled={creatingDraft}
                              onSubmit={handleRemovalRequest} onCancel={() => setRemovalCourseId("")} />
                          ) : (
                            <button className="secondary-button action-text-button" type="button"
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
              </div>
            )}
            {details.mandatoryCourses.removedByApproval.length > 0 ? (
              <div className="removed-courses">
                <p className="detail-label">No longer mandatory (removal approved)</p>
                <ul className="detail-list">
                  {details.mandatoryCourses.removedByApproval.map((course) => (
                    <li key={course.courseId}>
                      <span className="detail-list-name">
                        <strong>{course.code}</strong><span>{course.name}</span>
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
            {mandatoryDetails ? <MandatoryCourseDetailsModal course={mandatoryDetails} term={term} onClose={() => { setMandatoryDetailsId(null); if (isAdvisor) { setRemovalCourseId(""); setRemovalFeedback({ text: "", type: "" }); } }}>
              {isAdvisor && !mandatoryDetails.removalPending ? <section className="student-pending-request-decision" aria-label="Course removal request">
                {removalFeedback.text ? <p className={`coordinator-student-feedback feedback-${removalFeedback.type}`} role={removalFeedback.type === "error" ? "alert" : "status"}>{removalFeedback.text}</p> : null}
                {mandatoryDetails.removalPending ? null : !mandatoryDetails.offeredThisTerm ? <p className="detail-sub">This course isn't offered in this semester, so a removal can't be requested now.</p>
                  : removalCourseId === mandatoryDetails.courseId ? <MandatoryCourseRemovalRequestForm course={mandatoryDetails} busy={submittingRemoval} disabled={creatingDraft} onSubmit={handleRemovalRequest} onCancel={() => setRemovalCourseId("")} />
                    : <button className="secondary-button action-text-button" type="button" aria-label={`Request removal of ${mandatoryDetails.code}`} disabled={creatingDraft || submittingRemoval || Boolean(removalCourseId)} onClick={() => { setRemovalFeedback({ text: "", type: "" }); setRemovalCourseId(mandatoryDetails.courseId); }}>Request removal</button>}
              </section> : null}
            </MandatoryCourseDetailsModal> : null}
          </section>
  ) : <p className="admin-hint">Mandatory-course candidates are unavailable.</p>;

  const pendingPanel = student?.pendingRequests ? (
          <section className="admin-panel" aria-labelledby="requests-heading">
            <div className="panel-header">
              <h2 className="panel-title" id="requests-heading">Pending requests</h2>
              <span className="section-meta">
                {student.pendingRequests.length} pending
              </span>
            </div>
            {decisionFeedback.text && !compactMandatory ? (
              <p className={`feedback feedback-${decisionFeedback.type}`} role={decisionFeedback.type === "error" ? "alert" : "status"}>
                {decisionFeedback.text}
              </p>
            ) : null}
            {student.pendingRequests.length === 0 ? (
              <p className="admin-hint">This student has no pending requests.</p>
            ) : compactMandatory ? <StudentPendingRequests requests={student.pendingRequests} labels={labels.pendingRequestTypes}
              busy={savingDecision} disabled={creatingDraft} feedback={decisionFeedback} onDecision={handleRemovalDecision} canDecide={isCoordinator} /> : (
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
  ) : <p className="admin-hint">Pending requests are unavailable.</p>;

  const mandatoryLoading = <section className="admin-panel mandatory-candidates-panel">
    <div className="panel-header">
      <h2 className="panel-title">Mandatory-course candidates</h2>
      <div className="section-meta mandatory-candidate-counts">
        <span><span>Mandatory this term</span><SkeletonLine width="24px" /></span>
        <span><span>To repeat</span><SkeletonLine width="24px" /></span>
      </div>
    </div>
    <ContentSkeleton variant="table" tableClassName="group-table mandatory-table"
      tableWrapClassName="mandatory-candidates-table-scroll directory-scrollbar"
      columns={["Course", "Reason", "Last attempt", "Hours", ...(!compactMandatory ? ["This term", ...(isAdvisor ? ["Removal"] : [])] : [])]}
      label="Loading mandatory-course candidates…" />
  </section>;
  const requestsLoading = <section className="admin-panel">
    <div className="panel-header"><h2 className="panel-title">Pending requests</h2><SkeletonLine width="65px" /></div>
    <ContentSkeleton variant="table"
      tableClassName={compactMandatory ? "group-table mandatory-table student-pending-table" : "group-table requests-table"}
      tableWrapClassName={compactMandatory ? "mandatory-candidates-table-scroll student-pending-table-scroll directory-scrollbar" : undefined}
      columns={compactMandatory ? ["Type", "Course code", "Submitted"] : ["Type", "Course", "Details", "Submitted", ...(isCoordinator ? ["Decision"] : [])]}
      label="Loading pending requests…" />
  </section>;
  const bachelorLoading = <ContentSkeleton variant="bachelor-project" label="Loading bachelor project…">
    <section className="admin-panel bachelor-project">
      <dl className="coordinator-bachelor-detail-grid">
        <div><dt className="detail-label">Planning status</dt><dd className="detail-value"><SkeletonLine width="95px" /></dd></div>
        <div><dt className="detail-label">Schedule impact</dt><dd><SkeletonLine width="78%" /></dd></div>
      </dl>
    </section>
  </ContentSkeleton>;

  if (isCoordinator && view === "main" && (student || loading)) {
    return <CoordinatorStudentInformation key={`information-${studentId}`} studentId={studentId} refreshKey={details}
      mandatoryPanel={loading && !student ? mandatoryLoading : mandatoryPanel}
      pendingPanel={loading && !student ? requestsLoading : pendingPanel}
      profileStudent={student} backTo={backTo} backState={location.state} navigation={studentNavigation}
      bachelorStatus={!details ? <SkeletonLine width="90px" className="status-badge" /> : details.bachelorProject && <BachelorEligibility bachelorProject={details.bachelorProject} showDetails={false} title="Eligibility" />}
      bachelorPanel={!details ? bachelorLoading : details.bachelorProject
        ? <BachelorProjectPanel key={`bachelor-${studentId}`} studentId={studentId} bachelorProject={details.bachelorProject} onChanged={handleCourseAdded} showHeader={false} showTerm={false} planningStatusInBody />
        : <><p className="admin-hint">An academic term is required before adding a bachelor project.</p>
          {details.advisingSummary ? <BachelorEligibility bachelorProject={details.advisingSummary.bachelorProject} /> : null}</>}
      onAdvisorChanged={(advisor) => setDetails((current) => current?.student?.studentId === studentId
        ? { ...current, student: { ...current.student, advisor } } : current)} />;
  }

  if (isAdvisor && view === "main" && location.hash === "#extra-hours-request-heading") {
    return <Navigate replace to={`/advising/students/${encodeURIComponent(studentId)}/draft-schedule${location.hash}`} state={location.state} />;
  }

  if (isAdvisor && view === "main" && (student || loading)) {
    return <AdvisorStudentInformation studentId={student?.studentId || studentId} student={student} backTo={backTo} backState={location.state} navigation={studentNavigation} headerAction={draftAction}
      advisingSummary={details?.advisingSummary} reasonLabels={labels?.advisingReasons}
      mandatoryPanel={!details ? mandatoryLoading : mandatoryPanel} pendingPanel={!details ? requestsLoading : pendingPanel}
      bachelorStatus={!details ? <SkeletonLine width="90px" className="status-badge" /> : details.bachelorProject ? <BachelorEligibility bachelorProject={details.bachelorProject} showDetails={false} title="Eligibility" /> : null}
      bachelorPanel={!details ? bachelorLoading : details.bachelorProject
        ? <BachelorProjectPanel key={`bachelor-${studentId}`} studentId={studentId} bachelorProject={details.bachelorProject} onChanged={handleCourseAdded} showHeader={false} showTerm={false} planningStatusInBody
          draftScheduleTo={`/advising/students/${encodeURIComponent(studentId)}/draft-schedule`}
          renderIneligibilityReasons={reasons => <AdvisorBachelorReasons reasons={reasons} />} />
        : <><p className="admin-hint">An academic term is required before adding a bachelor project.</p>
          {details.advisingSummary ? <BachelorEligibility bachelorProject={details.advisingSummary.bachelorProject} /> : null}</>} />;
  }

  const PageShell = isCoordinator || (isAdvisor && view !== "other") ? CoordinatorStudentDetailsShell : AppPageShell;
  const workspaceAction = (isCoordinator || isAdvisor) && view === "draft" && (student || loading) ? (
    <>
      <button type="button" className="page-back-button coordinator-preferences-button" disabled={!student} aria-haspopup="dialog" onClick={() => setPreferencesOpen(true)}>Scheduling preferences</button>
      {isAdvisor ? <button type="button" className="page-back-button coordinator-student-draft-link" disabled={!student} aria-haspopup="dialog" onClick={() => setExtraHoursOpen(true)}>Extra hours</button> : student?.schedule && ["DRAFT", "READY_FOR_STUDENT_REVIEW", "PROCESSED"].includes(student.schedule.status) ? <Link className="page-back-button coordinator-student-draft-link" to={`/advising/students/${encodeURIComponent(studentId)}/schedule`} state={location.state}>
        Open schedule <span aria-hidden="true">→</span>
      </Link> : null}
    </>
  ) : draftAction;

  return (
    <PageShell
      backTo={backTo}
      backState={location.state}
      onBack={view === "draft" ? handleDraftBack : undefined}
      preferHistory={isAdvisor && view !== "draft"}
      title={view === "draft" ? "Schedule workspace" : "Student details"}
      headerAction={workspaceAction}
      headingAccessory={(isCoordinator || isAdvisor) && view === "draft" && student?.schedule?.status ? <span className={`status-badge workflow-${student.schedule.status.toLowerCase()}`}>
        {({ DRAFT: "Draft", READY_FOR_STUDENT_REVIEW: "Ready for student review", PROCESSED: "Processed" })[student.schedule.status] || student.schedule.status}
      </span> : null}
      backLabel={draftReturnTo ? "Schedule" : isCoordinator ? "Student Directory" : "Advising students"}
      headerNav={studentNavigation}
      wide
      showHeading={false}
    >
      <div className="advising-student-detail-layout">
        <div className="advising-student-detail-content">
          {message ? <p className="feedback feedback-error" role="alert">{message}</p> : null}
          {loading && view === "other" ? <>
            <section className="admin-panel">
              <h2 className="panel-title">Advising</h2>
              <ContentSkeleton variant="advising-overview" label="Loading advising details…">
                <div className="advising-overview">
                  {["Advising reasons", "Schedule status", "Blocking step", "Credit-hour allowance", "Bachelor project"].map(label => (
                    <div key={label} className={label === "Bachelor project" ? "advising-overview-wide" : undefined}><p className="detail-label">{label}</p><SkeletonLine width="60%" /></div>
                  ))}
                </div>
              </ContentSkeleton>
            </section>
            {mandatoryLoading}
            {requestsLoading}
          </> : loading && view !== "draft" ? <ContentSkeleton variant="details" fields={8} label="Loading advising details..." /> : null}

          {(view === "draft" && (loading || student)) || (view === "main" && !isCoordinator && student) ? <EligibleAdvisingCourses key={studentId} studentId={studentId} academicTerm={term} refreshKey={details}
            refreshVersion={courseRefreshVersion}
            showScheduleLink={view !== "draft"}
            showPickerIntro={!(isCoordinator && view === "draft")}
            showDraftHeading={!((isCoordinator || isAdvisor) && view === "draft")}
            extraHoursInModal={isAdvisor && view === "draft"}
            extraHoursModalOpen={extraHoursOpen}
            onCloseExtraHoursModal={() => setExtraHoursOpen(false)}
            compactDraftCards={view === "draft"}
            showCourseTooltips={!(isCoordinator && view === "draft")}
            draftSchedule={student?.schedule}
            detailsLoading={!student}
            schedulePreferences={details?.preferences?.items || []}
            schedulePreferenceTermId={details?.academicTerm?.id}
            schedulingPreferences={view === "draft" ? null : <SchedulingPreferencesPanel preferences={details.preferences} term={term} />}
            creatingDraft={creatingDraft}
            draftFeedback={draftFeedback}
            onCreateDraft={handleCreateDraft}
            canCreateDraft={Boolean(student && !student.schedule && term && student.enrollmentStatus === "ACTIVE" &&
              !creatingDraft && !savingDecision && !submittingRemoval)}
            onCourseAdded={handleCourseAdded} canRequestExtraHours={user?.role === "ADVISOR"} /> : null}

          {student ? (
        <>
          {view === "main" ? <section className="admin-panel advising-student-profile" aria-label="Student profile">
            {isCoordinator ? <div className="panel-header coordinator-student-profile-heading">
              <h2 className="panel-title">Student overview</h2>
              <span className={`status-badge workflow-${student.workflow.status.toLowerCase()}`}>{student.workflow.label}</span>
            </div> : null}
            <StudentProfileFields student={student} />
          </section> : null}

          {view === "main" ? (
            details.bachelorProject ? <BachelorProjectPanel key={`bachelor-${studentId}`} studentId={studentId}
              bachelorProject={details.bachelorProject} onChanged={handleCourseAdded} /> :
              <section className="admin-panel" aria-label="Bachelor project eligibility">
                <h2 className="panel-title">Bachelor project eligibility</h2>
                {details.advisingSummary ? <BachelorEligibility bachelorProject={details.advisingSummary.bachelorProject} /> : null}
                <p className="admin-hint">An academic term is required before adding a bachelor project.</p>
              </section>
          ) : null}

          {view === "other" ? <>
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
                    <p className="detail-label">Bachelor project</p>
                    <BachelorEligibility bachelorProject={details.advisingSummary.bachelorProject} />
                  </div>
                </>
              ) : null}
            </div>
          </section>

          {mandatoryPanel}
          {pendingPanel}
          </> : null}
        </>
          ) : null}
        </div>
      </div>
      {preferencesOpen && (isCoordinator || isAdvisor) && view === "draft" ? <SchedulingPreferencesModal preferences={details?.preferences} term={term} showPolicyNote={isAdvisor} onClose={() => setPreferencesOpen(false)} /> : null}
    </PageShell>
  );
}
