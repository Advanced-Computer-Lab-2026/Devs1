import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { getApiErrorMessage } from "../api/authApi";
import {
  addAdvisor,
  assignAdvisorToStudent,
  assignStandardScheduleToStudent,
  getCoordinatorStudent,
  listCoordinatorStudents,
  lookupAdvisor,
  removeAdvisor,
  updateAccountStatus,
} from "../api/coordinatorApi";
import { listStandardScheduleTemplates } from "../api/standardScheduleApi";
import { useAuth } from "../context/useAuth";
import AppPageShell from "./AppPageShell";
import AdvisingSummary from "./AdvisingSummary";
import FilterPanel from "../components/FilterPanel";
import "./coordinator.css";
import "./studentWorkflow.css";

const FILTER_LABELS = {
  studentType: "Student type", advisor: "Assigned advisor", major: "Major",
  currentSemester: "Semester", academicStanding: "Academic standing",
  workflowStatus: "Workflow status", blockingStep: "Blocking step", accountStatus: "Account status",
};

// Requirement 6: display every GUC student with a workflow status derived from recorded actions.
// Requirement 7: search by student ID, full name, or GUC email.
// Requirement 8: filter by the supported student and workflow attributes.
// Requirement 9: open the summary for a student selected from the displayed results.
// Requirement 10: administrators activate or deactivate an account without removing records.
// Requirements 11-12: coordinators add and remove advisors by GUC email.
// Requirement 14: coordinators assign or reassign advisors for advising students.
// Requirement 30: coordinators assign or reassign normal students to standard schedule groups.
export default function CoordinatorStudentsPage() {
  const { user } = useAuth();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const isAdministrator = user?.role === "ADMINISTRATOR";
  const isCoordinator = user?.role === "COORDINATOR";
  const filters = useMemo(() => Object.fromEntries(
    ["search", ...Object.keys(FILTER_LABELS)].map((key) => [key, searchParams.get(key) || ""])
  ), [searchParams]);
  const [filterOptions, setFilterOptions] = useState({ advisors: [], blockers: [] });
  const [students, setStudents] = useState([]);
  const [selected, setSelected] = useState(null);
  const [advisorEmail, setAdvisorEmail] = useState("");
  const [assignmentAdvisorEmail, setAssignmentAdvisorEmail] = useState("");
  const [advisorPreview, setAdvisorPreview] = useState(null);
  const [membershipFeedback, setMembershipFeedback] = useState(null);
  const [membershipLoading, setMembershipLoading] = useState(false);
  const [assignmentLoading, setAssignmentLoading] = useState(false);
  const [assignmentFeedback, setAssignmentFeedback] = useState(null);
  const [accountFeedback, setAccountFeedback] = useState(null);
  const [accountLoading, setAccountLoading] = useState(false);
  const [availableTemplates, setAvailableTemplates] = useState([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState("");
  const [templateLoading, setTemplateLoading] = useState(false);
  const [templateAssigning, setTemplateAssigning] = useState(false);
  const [templateFeedback, setTemplateFeedback] = useState(null);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const studentListRequestId = useRef(0);
  const studentDetailRequestId = useRef(0);
  const studentModal = useRef(null);
  const detailsTrigger = useRef(null);

  const loadStudents = useCallback(async (showLoading = false) => {
    const requestId = ++studentListRequestId.current;
    if (showLoading) setLoading(true);
    try {
      const params = Object.fromEntries(
        Object.entries(filters).filter(([, value]) => value !== "")
      );
      const response = await listCoordinatorStudents(params);
      if (requestId === studentListRequestId.current) {
        setStudents(response.data.students);
        setFilterOptions((previous) => ({
          advisors: [...new Map([
            ...previous.advisors,
            ...response.data.students.filter((student) => student.advisor).map((student) => student.advisor),
          ].map((advisor) => [advisor.email, advisor])).values()].sort((a, b) => a.fullName.localeCompare(b.fullName)),
          blockers: [...new Set([...previous.blockers, ...response.data.students.map((student) => student.workflow.blockingStep).filter(Boolean)])].sort(),
        }));
        setMessage("");
      }
    } catch (error) {
      if (requestId === studentListRequestId.current) {
        setMessage(getApiErrorMessage(error, "Unable to load students."));
      }
    } finally {
      if (requestId === studentListRequestId.current) setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    const loadTimer = window.setTimeout(() => {
      void loadStudents();
    }, 250);
    return () => window.clearTimeout(loadTimer);
  }, [loadStudents]);

  const setFilter = (name, value) => {
    if (filters[name] === value) return;
    studentListRequestId.current += 1;
    setLoading(true);
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      if (value) next.set(name, value); else next.delete(name);
      return next;
    }, { replace: true });
  };
  const updateFilter = (event) => setFilter(event.target.name, event.target.value);
  const clearFilters = () => {
    if (!Object.entries(filters).some(([key, value]) => key !== "search" && value)) return;
    studentListRequestId.current += 1;
    setLoading(true);
    setSearchParams(filters.search ? { search: filters.search } : {}, { replace: true });
  };
  const activeFilters = Object.entries(filters).filter(([key, value]) => key !== "search" && value);
  const filterValueLabel = (key, value) => {
    if (key === "major") return value.toUpperCase();
    if (key === "advisor") {
      return filterOptions.advisors.find((advisor) => advisor.email === value || advisor.id === value)?.fullName || value;
    }
    if (key === "academicStanding" && value === "GOOD_ACADEMIC_STANDING") return "Good standing";
    if (key === "workflowStatus" || key === "blockingStep") return value;
    return value.replaceAll("_", " ").toLowerCase().replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
  };

  // Requirement 9: load the selected row's student summary.
  const selectStudent = async (studentId) => {
    const requestId = ++studentDetailRequestId.current;
    detailsTrigger.current = document.activeElement;
    try {
      const response = await getCoordinatorStudent(studentId);
      if (studentDetailRequestId.current !== requestId) return;
      setSelected(response.data);
      setAssignmentAdvisorEmail("");
      setAssignmentFeedback(null);
      setAccountFeedback(null);
      setAvailableTemplates([]);
      setSelectedTemplateId(response.data.schedule?.templateId || "");
      setTemplateFeedback(null);
      setMessage("");
    } catch (error) {
      if (studentDetailRequestId.current === requestId) setMessage(getApiErrorMessage(error, "Unable to load student details."));
    }
  };

  const closeStudentModal = useCallback(() => {
    studentDetailRequestId.current += 1;
    setSelected(null);
  }, []);

  // Close the details modal with Escape and keep the page behind it from scrolling.
  const modalOpen = Boolean(selected);
  useEffect(() => {
    if (!modalOpen) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === "Escape") closeStudentModal();
      if (event.key !== "Tab") return;
      const controls = [...studentModal.current.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex="0"]')]
        .filter((element) => element.getClientRects().length > 0);
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    studentModal.current?.querySelector("button")?.focus();
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
      if (detailsTrigger.current?.isConnected) detailsTrigger.current.focus();
    };
  }, [modalOpen, closeStudentModal]);

  useEffect(() => {
    if (!isCoordinator || selected?.studentType !== "NORMAL") return undefined;

    let cancelled = false;
    const loadTemplates = async () => {
      setTemplateLoading(true);
      setTemplateFeedback(null);
      try {
        const response = await listStandardScheduleTemplates({
          major: selected.major,
          semester: selected.currentSemester,
          publicationStatus: "PUBLISHED",
        });
        if (!cancelled) {
          setAvailableTemplates(response.data.templates || []);
        }
      } catch (error) {
        if (!cancelled) {
          setAvailableTemplates([]);
          setTemplateFeedback({
            type: "error",
            text: getApiErrorMessage(error, "Unable to load published schedule templates."),
          });
        }
      } finally {
        if (!cancelled) setTemplateLoading(false);
      }
    };

    void loadTemplates();
    return () => {
      cancelled = true;
    };
  }, [isCoordinator, selected]);

  const assignSelectedTemplate = async (event) => {
    event.preventDefault();
    if (!selected || !selectedTemplateId) return;

    setTemplateAssigning(true);
    setTemplateFeedback(null);
    try {
      const response = await assignStandardScheduleToStudent(
        selected.studentId,
        selectedTemplateId
      );
      const result = response.data.result;
      setSelected((current) => current?.studentId === selected.studentId ? ({
        ...current,
        studyGroup: result.studyGroup,
        schedule: {
          ...(current.schedule || {}),
          templateId: result.templateId,
          status: result.status,
          registeredCreditHours: result.registeredCreditHours,
        },
        workflow: {
          ...(current.workflow || {}),
          label: "Schedule Assigned",
          blockingStep: null,
        },
      }) : current);
      await loadStudents(true);
      setTemplateFeedback({
        type: "success",
        text: `${result.templateName || "Standard schedule"} assigned successfully to ${selected.fullName}.`,
      });
    } catch (error) {
      setTemplateFeedback({
        type: "error",
        text: getApiErrorMessage(error, "Unable to assign the standard schedule."),
      });
    } finally {
      setTemplateAssigning(false);
    }
  };

  // Requirement 14: assign or reassign the selected advising student while
  // retaining the previous assignment and leaving their other records intact.
  const saveAdvisorAssignment = async (event) => {
    event.preventDefault();
    if (!selected) return;

    setAssignmentLoading(true);
    setAssignmentFeedback(null);
    try {
      const response = await assignAdvisorToStudent(selected.studentId, assignmentAdvisorEmail);
      setSelected((current) => current?.studentId === selected.studentId ? { ...current, advisor: response.data.advisor } : current);
      setAssignmentAdvisorEmail("");
      await loadStudents(true);
      setAssignmentFeedback({
        type: "success",
        text: `Advisor assignment updated successfully: ${response.data.advisor.fullName} (${response.data.advisor.email}) is assigned to ${selected.fullName}.`,
      });
    } catch (error) {
      setAssignmentFeedback({
        type: "error",
        text: getApiErrorMessage(error, "Unable to assign the advisor."),
      });
    } finally {
      setAssignmentLoading(false);
    }
  };

  // Requirement 10: change the user status only; related records are retained.
  const changeAccountStatus = async () => {
    const accountStatus = selected.accountStatus === "ACTIVE" ? "INACTIVE" : "ACTIVE";
    setAccountLoading(true);
    setAccountFeedback(null);
    setMessage("");
    try {
      await updateAccountStatus(selected.userId, accountStatus);
      setSelected((current) => current?.studentId === selected.studentId ? { ...current, accountStatus } : current);
      await loadStudents(true);
      setAccountFeedback({
        type: "success",
        text: `Account ${accountStatus === "ACTIVE" ? "activated" : "deactivated"} successfully for ${selected.fullName}.`,
      });
    } catch (error) {
      setAccountFeedback({
        type: "error",
        text: getApiErrorMessage(error, "Unable to update account status."),
      });
    } finally {
      setAccountLoading(false);
    }
  };

  // Requirement 11: show the advisor's name after validating their GUC email.
  const previewAdvisor = async (event) => {
    event.preventDefault();
    setMembershipLoading(true);
    setMembershipFeedback(null);
    setMessage("");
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
      setMembershipLoading(false);
    }
  };

  // Requirements 11-12: add or remove membership after confirming the email.
  const changeAdvisor = async (action) => {
    setMembershipLoading(true);
    setMembershipFeedback(null);
    setMessage("");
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
      setMembershipLoading(false);
    }
  };

  const workflowStatusOptions = [
    "Not Started",
    "Draft",
    "Ready for Student Review",
    "Change Request Pending",
    "Pending Approval",
    "Awaiting Payment Choice",
    "Deferred to Next Installment",
    "Ready to Process",
    "Processed",
    "Reopened",
    "Schedule Assigned",
    "Swap Request Open",
    "Swap Completed",
    "Swap Withdrawn",
    "Swap Expired",
  ];
  const selectedTemplate = availableTemplates.find(
    (template) => String(template._id) === String(selectedTemplateId)
  );

  return (
    <AppPageShell
      eyebrow={isAdministrator ? "ADMIN WORKSPACE" : "COORDINATOR WORKSPACE"}
      title="Students"
      description="Find a student, check their next step and open their details. All students share this directory; use the student type filter for advising students."
      backTo="/home"
      backLabel="Home"
      wide
    >
      {message ? <p className="feedback feedback-error" role="alert">{message}</p> : null}

      <div className="directory-search-toolbar" aria-label="Student search and filters">
        {/* Requirement 7: search by student ID, full name, or GUC email. */}
        <label className="coordinator-search">
          Search students
          <input
            type="search"
            name="search"
            value={filters.search}
            onChange={updateFilter}
            placeholder="Student ID, name or email"
          />
        </label>
        <FilterPanel activeCount={activeFilters.length} onReset={clearFilters}>
        <div className="coordinator-filters">
        {/* Requirement 8: filter by type, advisor, major, semester, standing, workflow, blocker, or account status. */}
        <label>
          Student type
          <select name="studentType" value={filters.studentType} onChange={updateFilter}>
            <option value="">All types</option>
            <option value="NORMAL">Normal</option>
            <option value="ADVISING">Advising</option>
          </select>
        </label>
        <label>
          Assigned advisor
          <select name="advisor" value={filters.advisor} onChange={updateFilter}>
            <option value="">All advisors</option>
            {filters.advisor && !filterOptions.advisors.some((advisor) => advisor.email === filters.advisor) ? <option value={filters.advisor}>{filters.advisor}</option> : null}
            {filterOptions.advisors.map((advisor) => <option key={advisor.email} value={advisor.email}>{advisor.fullName}</option>)}
          </select>
        </label>
        <label>
          Major
          <select name="major" value={filters.major} onChange={updateFilter}>
            <option value="">All majors</option>
            <option value="CS">CS</option>
            <option value="DMET">DMET</option>
          </select>
        </label>
        <label>
          Semester
          <select name="currentSemester" value={filters.currentSemester} onChange={updateFilter}>
            <option value="">All semesters</option>
            {Array.from({ length: 10 }, (_, index) => (
              <option key={index + 1} value={index + 1}>{index + 1}</option>
            ))}
          </select>
        </label>
        <label>
          Academic standing
          <select name="academicStanding" value={filters.academicStanding} onChange={updateFilter}>
            <option value="">All standings</option>
            <option value="GOOD_ACADEMIC_STANDING">Good standing</option>
            <option value="PROBATION">Probation</option>
          </select>
        </label>
        <label>
          Workflow status
          <select name="workflowStatus" value={filters.workflowStatus} onChange={updateFilter}>
            <option value="">All workflow statuses</option>
            {workflowStatusOptions.map((status) => <option key={status}>{status}</option>)}
          </select>
        </label>
        <label>
          Blocking step
          <select name="blockingStep" value={filters.blockingStep} onChange={updateFilter}>
            <option value="">Any blocking step</option>
            {filters.blockingStep && !filterOptions.blockers.includes(filters.blockingStep) ? <option value={filters.blockingStep}>{filters.blockingStep}</option> : null}
            {filterOptions.blockers.map((blocker) => <option key={blocker} value={blocker}>{blocker}</option>)}
          </select>
        </label>
        <label>
          Account status
          <select name="accountStatus" value={filters.accountStatus} onChange={updateFilter}>
            <option value="">All account statuses</option>
            <option value="ACTIVE">Active</option>
            <option value="INACTIVE">Inactive</option>
          </select>
        </label>
        </div>
        </FilterPanel>
      </div>
      {activeFilters.length ? <div className="directory-active-filters" aria-label="Applied filters"><span>Filtered by</span>{activeFilters.map(([key, value]) => <button key={key} type="button" onClick={() => setFilter(key, "")} aria-label={`Remove ${FILTER_LABELS[key]} filter`}>{FILTER_LABELS[key]}: {filterValueLabel(key, value)} <span aria-hidden="true">×</span></button>)}</div> : null}

      {isCoordinator ? (
        <details className="directory-membership">
        <summary>Advisor membership</summary>
        <section className="admin-panel advisor-membership-panel">
          <div>
            <h2>Advisor membership</h2>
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
        </details>
      ) : null}

      {selected ? (
        <div className="modal-overlay" onClick={closeStudentModal}>
        <section
          ref={studentModal}
          className="admin-panel student-detail-panel student-detail-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="student-detail-title"
          onClick={(event) => event.stopPropagation()}
        >
          <div className="student-detail-heading">
            <div>
              <p className="detail-label">Selected student</p>
              <h2 id="student-detail-title">{selected.fullName}</h2>
              <p>{selected.email} · {selected.studentId}</p>
            </div>
            <button className="secondary-button" type="button" onClick={closeStudentModal}>
              Close
            </button>
          </div>
          {isCoordinator && selected.studentType === "ADVISING" ? (
            <div className="student-detail-actions">
              <Link className="secondary-button" to={`/advising/students/${selected.studentId}`} state={{ fromDirectory: `${location.pathname}${location.search}` }}>
                Manage advising draft
              </Link>
            </div>
          ) : null}
          <dl className="student-detail-grid">
            <div><dt>Student type</dt><dd>{selected.studentType}</dd></div>
            <div><dt>Major</dt><dd>{selected.major}</dd></div>
            <div><dt>Current semester</dt><dd>{selected.currentSemester}</dd></div>
            <div><dt>Academic standing</dt><dd>{selected.academicStanding}</dd></div>
            <div>
              <dt>Advisor</dt>
              <dd>{selected.advisor ? `${selected.advisor.fullName} · ${selected.advisor.email}` : "Not assigned"}</dd>
            </div>
            <div><dt>Workflow</dt><dd>{selected.workflow.label}</dd></div>
            <div><dt>Blocking step</dt><dd>{selected.workflow.blockingStep || "Nothing blocking"}</dd></div>
            <div><dt>Account status</dt><dd>{selected.accountStatus}</dd></div>
            <div>
              <dt>Last update</dt>
              <dd>{selected.lastUpdatedAt ? new Date(selected.lastUpdatedAt).toLocaleString() : "—"}</dd>
            </div>
          </dl>
          {/* Requirement 59: advising summary for Coordinators and Administrators. */}
          {selected.studentType === "ADVISING" ? (
            <AdvisingSummary key={selected.studentId} studentId={selected.studentId} />
          ) : null}
          {isCoordinator && selected.studentType === "ADVISING" ? (
            <form className="advisor-lookup-form" onSubmit={saveAdvisorAssignment}>
              <label>
                Advisor GUC email
                <input
                  type="email"
                  value={assignmentAdvisorEmail}
                  onChange={(event) => {
                    setAssignmentAdvisorEmail(event.target.value);
                    setAssignmentFeedback(null);
                  }}
                  placeholder="name@guc.edu.eg"
                  required
                />
              </label>
              <button className="secondary-button" type="submit" disabled={assignmentLoading}>
                {assignmentLoading
                  ? "Saving..."
                  : selected.advisor ? "Reassign advisor" : "Assign advisor"}
              </button>
            </form>
          ) : null}
          {isCoordinator && selected.studentType === "NORMAL" ? (
            <form
              className="advisor-lookup-form"
              onSubmit={assignSelectedTemplate}
              style={{ marginTop: 18, alignItems: "flex-end" }}
            >
              <label>
                Standard schedule group
                <select
                  value={selectedTemplateId}
                  onChange={(event) => {
                    setSelectedTemplateId(event.target.value);
                    setTemplateFeedback(null);
                  }}
                  disabled={templateLoading || templateAssigning}
                  required
                >
                  <option value="">
                    {templateLoading
                      ? "Loading published templates..."
                      : "Select a published schedule group"}
                  </option>
                  {availableTemplates.map((template) => (
                    <option key={template._id} value={template._id}>
                      Group {template.groupNumber || template.studyGroup} ·{" "}
                      {template.name || `${template.major} Semester ${template.semester}`}
                    </option>
                  ))}
                </select>
              </label>
              <button
                className="secondary-button"
                type="submit"
                disabled={templateLoading || templateAssigning || !selectedTemplateId}
              >
                {templateAssigning
                  ? "Assigning..."
                  : selected.schedule?.templateId
                    ? "Reassign schedule group"
                    : "Assign schedule group"}
              </button>
            </form>
          ) : null}
          {isCoordinator &&
          selected.studentType === "NORMAL" &&
          selectedTemplateId ? (
            <div className="admin-hint" style={{ marginTop: 12 }}>
              {selectedTemplate ? (
                <>
                  <strong>
                    Preview: Group{" "}
                    {selectedTemplate.groupNumber || selectedTemplate.studyGroup} ·{" "}
                    {selectedTemplate.registeredCreditHours || 0} registered credit hours
                  </strong>
                  {selectedTemplate.courses?.length ? (
                    <ul>
                      {selectedTemplate.courses.map((course, index) => (
                        <li key={`${course.course || course.courseOffering || index}`}>
                          {course.courseCode ||
                            course.courseName ||
                            course.course?.code ||
                            "Course"}{" "}
                          ({course.creditHours || 0} credit hours)
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <span> No courses are configured in this template.</span>
                  )}
                </>
              ) : null}
            </div>
          ) : null}
          {templateFeedback ? (
            <p
              className={`feedback feedback-${templateFeedback.type}`}
              role={templateFeedback.type === "error" ? "alert" : "status"}
            >
              {templateFeedback.text}
            </p>
          ) : null}
          {assignmentFeedback ? (
            <p
              className={`feedback feedback-${assignmentFeedback.type}`}
              role={assignmentFeedback.type === "error" ? "alert" : "status"}
            >
              {assignmentFeedback.text}
            </p>
          ) : null}
          {isAdministrator ? (
            <>
              <button className="secondary-button" type="button" onClick={changeAccountStatus} disabled={accountLoading}>
                {accountLoading
                  ? "Updating account..."
                  : selected.accountStatus === "ACTIVE" ? "Deactivate account" : "Activate account"}
              </button>
              {accountFeedback ? (
                <p
                  className={`feedback feedback-${accountFeedback.type}`}
                  role={accountFeedback.type === "error" ? "alert" : "status"}
                >
                  {accountFeedback.text}
                </p>
              ) : null}
            </>
          ) : null}
          {(isCoordinator || isAdministrator) && selected.schedule &&
          ["DRAFT", "READY_FOR_STUDENT_REVIEW", "PROCESSED"].includes(selected.schedule.status) ? (
            <div style={{ marginTop: 18 }}>
              <Link
                className="secondary-button"
                to={
                  isAdministrator
                    ? `/admin/students/${selected.studentId}/schedule`
                    : `/coordinator/students/${selected.studentId}/schedule`
                }
                style={{ display: "inline-block", marginBottom: 10 }}
              >
                Schedule →
              </Link>
            </div>
          ) : null}
        </section>
        </div>
      ) : null}

      <section className="admin-panel table-panel coordinator-table-panel">
        <div className="directory-summary">
          <h2>GUC students</h2>
          <span>{loading ? "Loading…" : `${students.length} students`}</span>
        </div>
        {loading ? (
          <p className="admin-hint loading-indicator">Loading students…</p>
        ) : students.length === 0 ? (
          <p className="admin-hint">No students match these search and filter values.</p>
        ) : (
          <div className="coordinator-table-scroll">
            <table className="group-table advising-table coordinator-table">
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Academic details</th>
                  <th>Advisor</th>
                  <th>Workflow status</th>
                  <th>Account</th>
                  <th>Details</th>
                </tr>
              </thead>
              <tbody>
                {students.map((student) => (
                  <tr key={student.id}>
                    <td>
                      <span className="cell-primary">{student.fullName}</span>
                      <span className="cell-secondary mono">{student.studentId}</span>
                    </td>
                    <td>
                      {student.major} · Semester {student.currentSemester}
                      <span className="cell-secondary">{student.studentType === "ADVISING" ? "Advising" : "Normal"}</span>
                    </td>
                    <td>
                      {student.advisor ? (
                        <>
                          <span className="cell-primary">{student.advisor.fullName}</span>
                        </>
                      ) : (
                        <span className="cell-muted">Not assigned</span>
                      )}
                    </td>
                    <td>
                      <span className={`status-badge workflow-${student.workflow.status.toLowerCase()}`}>
                        {student.workflow.label}
                      </span>
                      {student.workflow.blockingStep ? <span className="cell-secondary">{student.workflow.blockingStep}</span> : null}
                    </td>
                    <td>{student.accountStatus === "ACTIVE" ? "Active" : "Inactive"}</td>
                    <td className="directory-row-actions">
                      <button
                        className="text-link directory-detail-button"
                        type="button"
                        aria-label={`Details for ${student.fullName}`}
                        onClick={() => selectStudent(student.studentId)}
                      >
                        Details →
                      </button>
                      {isCoordinator && student.studentType === "ADVISING" ? <Link className="text-link" to={`/advising/students/${student.studentId}`} state={{ fromDirectory: `${location.pathname}${location.search}` }}>Advising →</Link> : null}
                      {student.schedule &&
                      ["DRAFT", "READY_FOR_STUDENT_REVIEW", "PROCESSED"].includes(student.schedule.status) ? (
                        <Link
                          className="text-link"
                          style={{ display: "block", marginTop: 4 }}
                          to={
                            isAdministrator
                              ? `/admin/students/${student.studentId}/schedule`
                              : `/coordinator/students/${student.studentId}/schedule`
                          }
                          state={{ fromDirectory: `${location.pathname}${location.search}` }}
                          aria-label={`Schedule for ${student.fullName}`}
                        >
                          Schedule →
                        </Link>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </AppPageShell>
  );
}
