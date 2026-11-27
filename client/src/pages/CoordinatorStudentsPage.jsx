import TableSearch from "../components/TableSearch";
import ContentSkeleton, { SkeletonLine } from "../components/ContentSkeleton";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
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
import { listAdvisingStudents } from "../api/advisingApi";
import { listStandardScheduleTemplates } from "../api/standardScheduleApi";
import { useAuth } from "../context/useAuth";
import { operationToast } from "../utils/operationToast";
import { formatRelative, seasonLabel } from "./advisingFormat";
import "./coordinatorStudentDirectoryTable.css";
import AdvisingSummary from "./AdvisingSummary";
import NormalBachelorProjectPanel from "./NormalBachelorProjectPanel";
import AdvisingDirectoryLayout from "./AdvisingDirectoryLayout";
import LoadingIndicator from "../components/LoadingIndicator";
import DirectoryPagination from "../components/DirectoryPagination";
import useDirectoryPagination from "../components/useDirectoryPagination";
import AdvisorMembershipDialog from "./AdvisorMembershipDialog";
import "./coordinator.css";
import "./coordinatorStudentDirectory.css";

const advisingStudentDetailsPath = (studentId) => `/advising/students/${encodeURIComponent(studentId)}`;
const directoryUpdateOptions = { year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "2-digit" };
const formatCoordinatorUpdate = (value) => new Date(value).toLocaleString("en-US", { ...directoryUpdateOptions, hour12: true });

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
  const isAdministrator = user?.role === "ADMINISTRATOR";
  const isCoordinator = user?.role === "COORDINATOR";
  const location = useLocation();
  const navigate = useNavigate();
  const detailsReturnState = { from: location.search };
  const [searchParams, setSearchParams] = useSearchParams();
  const filters = useMemo(() => {
    const values = {
      search: "",
      studentType: "",
      advisor: "",
      major: "",
      currentSemester: "",
      academicStanding: "",
      workflowStatus: "",
      blockingStep: "",
      accountStatus: "",
    };
    if (isCoordinator) Object.assign(values, { advisingReason: "", scheduleStatus: "", pendingRequestType: "" });
    return Object.fromEntries(Object.keys(values).map((key) => [key, searchParams.get(key) || ""]));
  }, [searchParams, isCoordinator]);
  const setFilters = (updater) => {
    const next = typeof updater === "function" ? updater(filters) : updater;
    setSearchParams(Object.fromEntries(Object.entries(next).filter(([, value]) => value !== "")), { replace: true });
  };
  const [advisingData, setAdvisingData] = useState(null);
  const [summaryOpen, setSummaryOpen] = useState(true);
  const [students, setStudents] = useState([]);
  const tableScrollRef = useRef(null);
  const paging = useDirectoryPagination(students, JSON.stringify(filters), () => tableScrollRef.current?.scrollTo({ top: 0 }));
  const [selected, setSelected] = useState(null);
  const [loadingStudentId, setLoadingStudentId] = useState(null);
  const [advisorEmail, setAdvisorEmail] = useState("");
  const [assignmentAdvisorEmail, setAssignmentAdvisorEmail] = useState("");
  const [advisorPreview, setAdvisorPreview] = useState(null);
  const [membershipFeedback, setMembershipFeedback] = useState(null);
  const [membershipOpen, setMembershipOpen] = useState(false);
  const [membershipLoading, setMembershipLoading] = useState(false);
  const [pendingMembershipAction, setPendingMembershipAction] = useState(null);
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
  const studentModalRef = useRef(null);
  const studentDetailsTriggerRef = useRef(null);

  const loadStudents = useCallback(async (showLoading = false) => {
    const requestId = ++studentListRequestId.current;
    if (showLoading) setLoading(true);
    try {
      const params = Object.fromEntries(
        Object.entries(filters).filter(([, value]) => value !== "")
      );
      const advisingParams = Object.fromEntries(["advisingReason", "scheduleStatus", "pendingRequestType"].filter((key) => params[key]).map((key) => [key, params[key]]));
      const directoryParams = Object.fromEntries(Object.entries(params).filter(([key]) => !["advisingReason", "scheduleStatus", "pendingRequestType"].includes(key)));
      const [directory, advising] = await Promise.allSettled([
        listCoordinatorStudents(directoryParams),
        isCoordinator ? listAdvisingStudents(advisingParams) : Promise.resolve(null),
      ]);
      if (directory.status === "rejected") throw directory.reason;
      if (advising.status === "rejected" && Object.keys(advisingParams).length) throw advising.reason;
      if (requestId === studentListRequestId.current) {
        const data = advising.status === "fulfilled" ? advising.value?.data : null;
        const advisingRows = new Map((data?.students || []).map((row) => [row.studentId, row]));
        const rows = directory.value.data.students;
        setStudents(Object.keys(advisingParams).length ? rows.filter((row) => advisingRows.has(row.studentId)) : rows);
        setAdvisingData(data);
        setMessage(advising.status === "rejected" ? "Student Directory is available, but advising filters and summary could not be loaded. Please retry." : "");
      }
    } catch (error) {
      if (requestId === studentListRequestId.current) {
        setStudents([]);
        setMessage(getApiErrorMessage(error, "Unable to load students."));
      }
    } finally {
      if (requestId === studentListRequestId.current) setLoading(false);
    }
  }, [filters, isCoordinator]);

  useEffect(() => {
    const loadTimer = window.setTimeout(() => {
      void loadStudents();
    }, 250);
    return () => window.clearTimeout(loadTimer);
  }, [loadStudents]);

  const updateFilter = (event) => {
    studentListRequestId.current += 1;
    setLoading(true);
    setFilters((current) => ({ ...current, [event.target.name]: event.target.value }));
  };

  // Requirement 9: load the selected row's student summary.
  const selectStudent = async (studentId, trigger) => {
    if (loadingStudentId) return;
    studentDetailsTriggerRef.current = trigger;
    setLoadingStudentId(studentId);
    try {
      const response = await getCoordinatorStudent(studentId);
      setSelected(response.data);
      setAssignmentAdvisorEmail("");
      setAssignmentFeedback(null);
      setAccountFeedback(null);
      setAvailableTemplates([]);
      setSelectedTemplateId(response.data.schedule?.templateId || "");
      setTemplateFeedback(null);
      setMessage("");
    } catch (error) {
      setMessage(getApiErrorMessage(error, "Unable to load student details."));
    } finally {
      setLoadingStudentId(null);
    }
  };

  const openStudentDetailsFromRow = (event, student) => {
    if (event.defaultPrevented || event.target.closest("a, button")) return;
    const selection = window.getSelection();
    if (selection?.type === "Range" && event.currentTarget.contains(selection.anchorNode)) return;

    if (student.studentType === "ADVISING") {
      navigate(advisingStudentDetailsPath(student.studentId), { state: detailsReturnState });
      return;
    }
    selectStudent(student.studentId, event.currentTarget.querySelector(".coordinator-student-name"));
  };

  const closeStudentModal = useCallback(() => setSelected(null), []);

  // Close the details modal with Escape and keep the page behind it from scrolling.
  const modalOpen = Boolean(selected);
  useEffect(() => {
    if (!modalOpen) return undefined;
    const previousFocus = studentDetailsTriggerRef.current || document.activeElement;
    const dialog = studentModalRef.current;
    dialog?.querySelector("button")?.focus();
    const handleKeyDown = (event) => {
      if (event.key === "Escape") closeStudentModal();
      if (event.key !== "Tab" || !dialog) return;
      const controls = [...dialog.querySelectorAll("button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex='0']")]
        .filter((element) => element.getClientRects().length);
      const first = controls[0];
      const last = controls.at(-1);
      if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) {
        event.preventDefault();
        first?.focus();
      }
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.setProperty("overflow", "hidden");
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.setProperty("overflow", previousOverflow);
      window.removeEventListener("keydown", handleKeyDown);
      if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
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
      setSelected((current) => ({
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
      }));
      await loadStudents(true);
      operationToast.success({ title: "Schedule assigned", description: `${result.templateName || "Standard schedule"} assigned successfully to ${selected.fullName}.` });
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
      setSelected((current) => ({ ...current, advisor: response.data.advisor }));
      setAssignmentAdvisorEmail("");
      await loadStudents(true);
      operationToast.success({ title: "Advisor assigned", description: `${response.data.advisor.fullName} (${response.data.advisor.email}) is assigned to ${selected.fullName}.` });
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
      setSelected((current) => ({ ...current, accountStatus }));
      await loadStudents(true);
      operationToast.success({ title: accountStatus === "ACTIVE" ? "Account activated" : "Account deactivated", description: `${selected.fullName}'s account is now ${accountStatus.toLowerCase()}.` });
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
    setPendingMembershipAction("lookup");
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
    setPendingMembershipAction(action);
    setMembershipLoading(true);
    setMembershipFeedback(null);
    setMessage("");
    try {
      const response = action === "add"
        ? await addAdvisor(advisorEmail)
        : await removeAdvisor(advisorEmail);
      setAdvisorPreview(response.data.advisor);
      const membershipAction = action === "add" ? "added to" : "removed from";
      const membershipMessage = `${response.data.advisor.fullName} (${response.data.advisor.email}) was ${membershipAction} the advising system.`;
      setMembershipFeedback({ type: "success", text: membershipMessage });
      operationToast.success({ title: action === "add" ? "Advisor added" : "Advisor removed", description: membershipMessage });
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

  const directoryFilters = (
    <>
    {/* Requirement 7: search by student ID, full name, or GUC email. */}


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
      <input
        list={isCoordinator ? "directory-advisors" : undefined}
        name="advisor"
        value={filters.advisor}
        onChange={updateFilter}
        placeholder="Name or GUC email"
      />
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
      <input
        name="blockingStep"
        value={filters.blockingStep}
        onChange={updateFilter}
        placeholder="Search blocking action"
      />
    </label>
    {isCoordinator && <>
      <datalist id="directory-advisors"><option value="unassigned">Not assigned</option>{(advisingData?.filterOptions?.advisors || []).map((advisor) => <option key={advisor.id} value={advisor.email}>{advisor.fullName}{advisor.removed ? " (removed from advising)" : ""}</option>)}</datalist>
      {[["advisingReason", "Advising reason", "advisingReasons"], ["scheduleStatus", "Advising schedule status", "scheduleStatuses"], ["pendingRequestType", "Pending advising request", "pendingRequestTypes"]].map(([name, label, optionKey]) => (
        <label key={name}>{label}
          <select name={name} aria-label={label} value={filters[name]} onChange={updateFilter} disabled={!advisingData}>
            <option value="">All</option>
            {(advisingData?.filterOptions?.[optionKey] || []).map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            {name === "pendingRequestType" && <option value="NONE">No pending requests</option>}
          </select>
        </label>
      ))}
      <p className="admin-hint">Advising filters limit results to advising students and combine with the other directory filters.</p>
    </>}
    <label>
      Account status
      <select name="accountStatus" value={filters.accountStatus} onChange={updateFilter}>
        <option value="">All account statuses</option>
        <option value="ACTIVE">Active</option>
        <option value="INACTIVE">Inactive</option>
      </select>
    </label>
    </>
  );

  const membershipPanel = isCoordinator ? (
    <section className="admin-panel advisor-membership-panel">
      <div>
        <h2 id="advisor-membership-heading">Advisor membership</h2>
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
        <button className="primary-button action-text-button advisor-membership-lookup" type="submit" disabled={membershipLoading}>
          {membershipLoading && pendingMembershipAction === "lookup" ? <LoadingIndicator>Looking up advisor...</LoadingIndicator> : "Look up"}
        </button>
      </form>
      {advisorPreview ? (
        <div className="advisor-preview">
          <span>
            <strong>{advisorPreview.fullName}</strong>
            <span>{advisorPreview.email}</span>
          </span>
          <button className="secondary-button action-text-button advisor-membership-remove" type="button" onClick={() => changeAdvisor("remove")} disabled={membershipLoading}>
            {membershipLoading && pendingMembershipAction === "remove" ? "Removing advisor..." : "Remove advisor"}
          </button>
          <button className="primary-button action-text-button advisor-membership-add" type="button" onClick={() => changeAdvisor("add")} disabled={membershipLoading}>
            {membershipLoading && pendingMembershipAction === "add" ? "Adding advisor..." : "Add advisor"}
          </button>
        </div>
      ) : null}
      {membershipFeedback ? (
        <p
          className={`advisor-membership-feedback feedback-${membershipFeedback.type}`}
          role={membershipFeedback.type === "error" ? "alert" : "status"}
        >
          {membershipFeedback.text}
        </p>
      ) : null}
    </section>
  ) : null;

  const studentModal = selected ? (
    <div className="modal-overlay" onClick={closeStudentModal}>
      <section
        className="admin-panel student-detail-panel student-detail-modal"
        ref={studentModalRef}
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
            <Link className="secondary-button" to={`/advising/students/${selected.studentId}`} state={{ from: location.search }}>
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
            <dd>{selected.lastUpdatedAt
              ? isCoordinator ? formatCoordinatorUpdate(selected.lastUpdatedAt) : new Date(selected.lastUpdatedAt).toLocaleString("en-US", { hour12: true })
              : "—"}</dd>
          </div>
        </dl>
        {/* Requirement 59: advising summary for Coordinators and Administrators. */}
        {selected.studentType === "ADVISING" ? (
          <AdvisingSummary key={selected.studentId} studentId={selected.studentId} />
        ) : null}
        {selected.studentType === "NORMAL" ? (
          <NormalBachelorProjectPanel key={selected.studentId} studentId={selected.studentId}
            project={selected.bachelorProject} canManage={isCoordinator} onChanged={async () => {
              const response = await getCoordinatorStudent(selected.studentId);
              setSelected((current) => current?.studentId === selected.studentId ? response.data : current);
              await loadStudents();
            }} />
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
            <button className="secondary-button action-text-button" type="submit" disabled={assignmentLoading}>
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
            {templateLoading && <LoadingIndicator>Loading published schedule templates...</LoadingIndicator>}
            <button
              className="secondary-button action-text-button"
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
            <button className="secondary-button action-text-button" type="button" onClick={changeAccountStatus} disabled={accountLoading}>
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
              state={isCoordinator ? { ...detailsReturnState, studentType: selected.studentType, studentName: selected.fullName } : undefined}
            >
              View schedule →
            </Link>
          </div>
        ) : null}
      </section>
    </div>
  ) : null;

  const table = (
    <table className={`advisor-plans-table advisor-directory-table advising-table${isCoordinator ? " coordinator-student-directory-table" : ""}${isAdministrator ? " admin-student-directory-table" : ""}`}>
      <thead>
        <tr>
          <th scope="col">Student</th>
          <th scope="col">{isAdministrator ? "Semester / major" : "Type / major"}</th>
          <th scope="col">{isAdministrator ? "Type / standing" : "Semester / standing"}</th>
          <th scope="col">Advisor</th>
          <th scope="col">Workflow status</th>
          {!isAdministrator && <th scope="col">Blocking step</th>}
          <th scope="col">Last update</th>
          <th scope="col">Account</th>
          {!isCoordinator && <th scope="col" className={isAdministrator ? "cell-action" : undefined}>{isAdministrator ? "Actions" : "Details"}</th>}
        </tr>
      </thead>
      <tbody>
        {paging.visibleRows.map((student) => (
          <tr key={student.id}
            className={isCoordinator ? "coordinator-student-directory-row" : undefined}
            onClick={isCoordinator ? (event) => openStudentDetailsFromRow(event, student) : undefined}>
            <td>
              {!isCoordinator ? <span className="cell-primary">{student.fullName}</span>
                : student.studentType === "ADVISING" ? (
                  <Link className="cell-primary coordinator-student-name" aria-label={`View details for ${student.fullName}`}
                    to={advisingStudentDetailsPath(student.studentId)} state={detailsReturnState}>{student.fullName}</Link>
                ) : (
                  <button className="cell-primary coordinator-student-name" type="button" aria-label={`View details for ${student.fullName}`}
                    disabled={Boolean(loadingStudentId)} onClick={(event) => selectStudent(student.studentId, event.currentTarget)}>
                    {student.fullName}
                  </button>
                )}
              {isCoordinator && loadingStudentId === student.studentId && <LoadingIndicator>Loading details...</LoadingIndicator>}
              <span className="cell-secondary mono">{student.studentId}</span>
              {!isAdministrator && <span className="cell-secondary">{student.email}</span>}
            </td>
            <td>
              {isAdministrator ? student.currentSemester : student.studentType}
              <span className="cell-secondary">{student.major}</span>
            </td>
            <td>
              {isAdministrator ? student.studentType : student.currentSemester}
              <span className="cell-secondary">{student.academicStanding.replaceAll("_", " ")}</span>
            </td>
            <td>
              {student.advisor ? (
                <>
                  <span className="cell-primary">{student.advisor.fullName}</span>
                  {!isAdministrator && <span className="cell-secondary">{student.advisor.email}</span>}
                </>
              ) : (
                <span className="cell-muted">Not assigned</span>
              )}
            </td>
            <td>
              <span className={`status-badge workflow-${student.workflow.status.toLowerCase()}`}>
                {student.workflow.label}
              </span>
            </td>
            {!isAdministrator && (
              <td>
                {student.workflow.waitingOn && <span className="cell-primary">Waiting on {({ ADVISOR: "Advisor", COORDINATOR: "Coordinator", STUDENT: "Student" })[student.workflow.waitingOn] || student.workflow.waitingOn}</span>}
                {student.workflow.blockingStep
                  ? <span className="coordinator-directory-blocking-step">{student.workflow.blockingStep}</span>
                  : <span className="cell-muted">Nothing blocking</span>}
              </td>
            )}
            <td className="cell-nowrap">
              {isCoordinator && student.lastUpdatedAt && <span className="cell-primary">{formatRelative(student.lastUpdatedAt)}</span>}
              {student.lastUpdatedAt
                ? isCoordinator ? formatCoordinatorUpdate(student.lastUpdatedAt) : new Date(student.lastUpdatedAt).toLocaleString(undefined, directoryUpdateOptions)
                : "—"}
            </td>
            <td>
              {isAdministrator ? (
                <span className={`status-badge ${student.accountStatus === "ACTIVE" ? "account-active" : "account-inactive"}`}>
                  {student.accountStatus === "ACTIVE" ? "Active" : "Inactive"}
                </span>
              ) : student.accountStatus}
            </td>
            {!isCoordinator && <td className="cell-action">
              <button
                className="advisor-plan-action"
                type="button"
                aria-label={`View details for ${student.fullName}`}
                disabled={Boolean(loadingStudentId)}
                onClick={(event) => selectStudent(student.studentId, event.currentTarget)}
              >
                {loadingStudentId === student.studentId ? <LoadingIndicator>Loading details...</LoadingIndicator> : isAdministrator ? "Details" : "View details →"}
              </button>
              {student.schedule &&
              ["DRAFT", "READY_FOR_STUDENT_REVIEW", "PROCESSED"].includes(student.schedule.status) ? (
                <Link
                  className="advisor-plan-action"
                  to={
                    isAdministrator
                      ? `/admin/students/${student.studentId}/schedule`
                      : `/coordinator/students/${student.studentId}/schedule`
                  }
                  aria-label={`View schedule for ${student.fullName}`}
                >
                  {isAdministrator ? "Schedule" : "View schedule →"}
                </Link>
              ) : isAdministrator ? (
                <>
                  <button
                    className="advisor-plan-action"
                    type="button"
                    aria-disabled="true"
                    aria-label={`View schedule for ${student.fullName}`}
                    aria-describedby={`student-schedule-unavailable-${student.id}`}
                  >
                    Schedule
                  </button>
                  <span
                    className="student-schedule-tooltip"
                    id={`student-schedule-unavailable-${student.id}`}
                    role="tooltip"
                  >
                    {student.schedule ? "This schedule is unavailable to view." : "This student has no schedule."}
                  </span>
                </>
              ) : null}
            </td>}
          </tr>
        ))}
        <tr className="advisor-plans-grid-fill" aria-hidden="true">
          <td /><td /><td /><td /><td />
          {!isAdministrator && <td />}
          <td /><td />{!isCoordinator && <td />}
        </tr>
      </tbody>
    </table>
  );
  const initialSummaryLoading = isCoordinator && loading && !advisingData;
  const showSummary = isCoordinator && (initialSummaryLoading || advisingData?.summary);
  const summaryCards = [
    ["Advising students", advisingData?.total],
    ["Assigned to me", advisingData?.summary?.assignedToMe],
    ["Waiting on a step", advisingData?.summary?.waitingOnStep],
    ["Without an advisor", advisingData?.summary?.withoutAdvisor],
    ["Current term", advisingData?.academicTerm ? `${seasonLabel(advisingData.academicTerm.season)} ${advisingData.academicTerm.academicYear}` : "None"],
  ];
  const studentCount = loading && students.length === 0 ? <SkeletonLine width="68px" /> : `${students.length} students`;
  const feedback = message ? <p className="feedback feedback-error" role="alert">{message}</p> : null;
  const emptyState = loading
    ? <ContentSkeleton variant="table" tableClassName={`advisor-plans-table advisor-directory-table advising-table${isCoordinator ? " coordinator-student-directory-table" : ""}${isAdministrator ? " admin-student-directory-table" : ""}`} tableWrapClassName="advisor-plans-table-wrap" label="Loading students…">
      <div className="advisor-plans-table-wrap">
      <table className={`advisor-plans-table advisor-directory-table advising-table${isCoordinator ? " coordinator-student-directory-table" : ""}${isAdministrator ? " admin-student-directory-table" : ""}`}>
        <thead><tr>{["Student", isAdministrator ? "Semester / major" : "Type / major", isAdministrator ? "Type / standing" : "Semester / standing", "Advisor", "Workflow status", ...(!isAdministrator ? ["Blocking step"] : []), "Last update", "Account", ...(!isCoordinator ? [isAdministrator ? "Actions" : "Details"] : [])].map((title) => <th key={title}>{title}</th>)}</tr></thead>
        <tbody>{Array.from({ length: 6 }, (_, row) => <tr key={row}>
          <td><SkeletonLine width="65%"/><SkeletonLine width="42%" className="skeleton-caption-line"/><SkeletonLine width="92%" className="skeleton-caption-line"/></td>
          <td><SkeletonLine width="68%"/><SkeletonLine width="50%" className="skeleton-caption-line"/></td>
          <td><SkeletonLine width="38%"/><SkeletonLine width="72%" className="skeleton-caption-line"/></td>
          <td><SkeletonLine width="75%"/><SkeletonLine width="86%" className="skeleton-caption-line"/></td>
          <td><SkeletonLine width="82%" className="directory-status-skeleton"/></td>
          {!isAdministrator && <td><SkeletonLine width="85%"/><SkeletonLine width="68%" className="skeleton-caption-line"/></td>}
          <td><SkeletonLine width="70%"/><SkeletonLine width="82%" className="skeleton-caption-line"/></td>
          <td><SkeletonLine width="65%"/></td>
          {!isCoordinator && <td className="directory-actions-skeleton"><SkeletonLine width="140px"/><SkeletonLine width="140px"/>{row % 2 === 0 && <SkeletonLine width="140px"/>}</td>}
        </tr>)}</tbody>
      </table>
      </div>
    </ContentSkeleton>
    : <p className="admin-hint">No students match these search and filter values.</p>;

  return (
    <>
      <AdvisingDirectoryLayout
        title="Student Directory"
        headerSearch={<TableSearch label="Search students"><input
        name="search"
        value={filters.search}
        onChange={updateFilter}
        placeholder="Student ID, name, or GUC email"
      /></TableSearch>}
        filters={directoryFilters}
        onResetFilters={() => setFilters((current) => Object.fromEntries(Object.keys(current).map((key) => [key, ""])))}
        busy={loading}
        headerStudentCount={studentCount}
        headerLeading={showSummary ? <button className="coordinator-directory-summary-toggle" type="button" aria-expanded={summaryOpen} aria-controls="student-directory-advising-summary" onClick={() => setSummaryOpen((open) => !open)}>Advising summary</button> : null}
        headerSummary={showSummary ? <div id="student-directory-advising-summary" className="coordinator-directory-summary-cards" aria-hidden={!summaryOpen}><div className="coordinator-directory-summary-clip"><div className="coordinator-directory-summary-content"><div className="stat-row" aria-label="Advising summary">
          {summaryCards.map(([label, value]) => <div className="stat-tile" key={label}><p className="detail-label">{label}</p><p className="detail-value">{initialSummaryLoading ? <SkeletonLine className="directory-summary-value-skeleton" width={label === "Current term" ? "135px" : "27px"} /> : value}</p></div>)}
        </div></div></div></div> : null}
        filterAdjacentAction={isCoordinator ? <button type="button" className="page-back-button coordinator-advisors-toggle" aria-haspopup="dialog" onClick={() => setMembershipOpen(true)}>Advisors</button> : null}
      >
        {feedback}
        {loading && students.length > 0 && <ContentSkeleton refreshing label="Refreshing students..." />}
        {students.length === 0 ? emptyState : (
          <div ref={tableScrollRef} className="advisor-plans-table-wrap" role="group" aria-label="Student directory table" tabIndex={0}>
            {table}
          </div>
        )}
        <DirectoryPagination pagination={paging} label="Student directory pages" noun="students" loading={loading} />
      </AdvisingDirectoryLayout>
      {isCoordinator && membershipOpen ? <AdvisorMembershipDialog onClose={() => setMembershipOpen(false)}>{membershipPanel}</AdvisorMembershipDialog> : null}
      {studentModal}
    </>
  );
}
