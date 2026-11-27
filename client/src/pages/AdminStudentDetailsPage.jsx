import { useCallback, useEffect, useState } from "react";
import { Link, Navigate, useLocation, useParams } from "react-router-dom";
import ContentSkeleton, { SkeletonCourseItems, SkeletonLine } from "../components/ContentSkeleton";
import { getApiErrorMessage } from "../api/authApi";
import { assignStandardScheduleToStudent, getCoordinatorStudent, updateAccountStatus } from "../api/coordinatorApi";
import { getStudentSchedule } from "../api/scheduleApi";
import { listStandardScheduleTemplates } from "../api/standardScheduleApi";
import AdvisingSummary from "./AdvisingSummary";
import NormalBachelorProjectPanel from "./NormalBachelorProjectPanel";
import StudentScheduleHistory from "./StudentScheduleHistory";
import StudentWeeklyTimetable from "./StudentWeeklyTimetable";
import { CoordinatorStudentDetailsPanel } from "./CoordinatorStudentDetailsShell";
import { statusLabel } from "./courseOfferingConstants";
import { formatTimestamp } from "../utils/dateFormat";
import { operationToast } from "../utils/operationToast";
import "./advisingStudentHome.css";
import "./standardStudentHome.css";
import "./coordinator.css";
import "./adminStudentDetails.css";

const VISIBLE_SCHEDULE_STATUSES = ["DRAFT", "READY_FOR_STUDENT_REVIEW", "PROCESSED"];

export default function AdminStudentDetailsPage() {
  return <StudentDetailsPage mode="admin" />;
}

export function CoordinatorNormalStudentDetailsPage() {
  return <StudentDetailsPage mode="coordinator" />;
}

function StudentDetailsPage({ mode }) {
  const { studentId } = useParams();
  const location = useLocation();
  const coordinatorMode = mode === "coordinator";
  const [student, setStudent] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [accountLoading, setAccountLoading] = useState(false);
  const [accountError, setAccountError] = useState("");

  const loadStudent = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const response = await getCoordinatorStudent(studentId);
      setStudent(response.data);
    } catch (error) {
      setLoadError(getApiErrorMessage(error, "Unable to load student details."));
    } finally {
      setLoading(false);
    }
  }, [studentId]);

  useEffect(() => { void loadStudent(); }, [loadStudent]);

  const changeAccountStatus = async () => {
    if (!student || accountLoading) return;
    const accountStatus = student.accountStatus === "ACTIVE" ? "INACTIVE" : "ACTIVE";
    setAccountLoading(true);
    setAccountError("");
    try {
      await updateAccountStatus(student.userId, accountStatus);
      setStudent((current) => current ? { ...current, accountStatus } : current);
      operationToast.success({
        title: accountStatus === "ACTIVE" ? "Account activated" : "Account deactivated",
        description: `${student.fullName}'s account is now ${accountStatus.toLowerCase()}.`,
      });
    } catch (error) {
      setAccountError(getApiErrorMessage(error, "Unable to update account status."));
    } finally {
      setAccountLoading(false);
    }
  };

  const returnTo = location.state?.returnTo || (coordinatorMode ? "/coordinator/students" : "/admin/students");
  const canViewSchedule = Boolean(student?.schedule && VISIBLE_SCHEDULE_STATUSES.includes(student.schedule.status));
  const isAdvisingStudent = student?.studentType === "ADVISING" || (!student && location.state?.studentType === "ADVISING");
  const scheduleAction = student && canViewSchedule ? (
    <Link className="page-back-button" to={`/${coordinatorMode ? "coordinator" : "admin"}/students/${encodeURIComponent(student.studentId)}/schedule`}
      state={coordinatorMode ? { from: location.search, studentType: student.studentType, studentName: student.fullName } : undefined}>
      View schedule <span aria-hidden="true">→</span>
    </Link>
  ) : null;

  if (coordinatorMode && isAdvisingStudent) {
    return <Navigate replace to={`/coordinator/students/${encodeURIComponent(studentId)}`} state={location.state} />;
  }

  if (isAdvisingStudent) {
    return <AdminAdvisingStudentWorkspace student={student} studentName={location.state?.studentName} returnTo={returnTo} scheduleAction={scheduleAction} loading={loading}
      canViewSchedule={canViewSchedule} accountLoading={accountLoading} accountError={accountError}
      onChangeAccountStatus={changeAccountStatus} loadError={loadError} onRetry={() => void loadStudent()} />;
  }

  return <NormalStudentDetailsWorkspace key={`${mode}-${studentId}`} mode={mode} studentId={studentId} student={student}
    studentName={location.state?.studentName} returnTo={returnTo} scheduleAction={scheduleAction} canViewSchedule={canViewSchedule}
    loading={loading} loadError={loadError} onRetry={() => void loadStudent()} onReloadStudent={loadStudent}
    accountLoading={accountLoading} accountError={accountError} onChangeAccountStatus={changeAccountStatus} />;
}

function NormalStudentDetailsWorkspace({ mode, studentId, student, studentName, returnTo, scheduleAction, canViewSchedule, loading, loadError, onRetry, onReloadStudent, accountLoading, accountError, onChangeAccountStatus }) {
  const coordinatorMode = mode === "coordinator";
  const [schedule, setSchedule] = useState(null);
  const [scheduleLoading, setScheduleLoading] = useState(true);
  const [scheduleError, setScheduleError] = useState("");
  const [scheduleAttempt, setScheduleAttempt] = useState(0);
  const backLink = <Link className="page-back-button" to={returnTo}><span aria-hidden="true">←</span>Back</Link>;

  const onScheduleAssigned = async () => {
    await onReloadStudent();
    setScheduleAttempt((attempt) => attempt + 1);
  };

  useEffect(() => {
    let active = true;
    setSchedule(null);
    setScheduleError("");
    if (!canViewSchedule) {
      setScheduleLoading(false);
      return () => { active = false; };
    }

    setScheduleLoading(true);
    getStudentSchedule(studentId)
      .then(({ data }) => {
        if (!active) return;
        if (data) setSchedule(data);
        else setScheduleError("No schedule details were returned.");
      })
      .catch((error) => { if (active) setScheduleError(getApiErrorMessage(error, "Unable to load the student's schedule.")); })
      .finally(() => { if (active) setScheduleLoading(false); });
    return () => { active = false; };
  }, [studentId, canViewSchedule, scheduleAttempt]);

  const identityHeading = <span className="coordinator-student-identity-heading">
    <span>{student?.fullName || studentName || <SkeletonLine width="180px" />}</span>
    <small className="coordinator-student-heading-id">{student?.studentId || studentId || "Student details"}</small>
  </span>;
  const courses = schedule?.courses || [];
  const activities = schedule?.weeklyActivities || [];
  const schedulePending = canViewSchedule && (scheduleLoading || (!schedule && !scheduleError));
  const scheduleHeaderAccessory = schedule && canViewSchedule ? (
    <ul className="standard-student-schedule-tags" aria-label="Schedule details">
      <li>Credits: {schedule.registeredCreditHours ?? 0}</li>
      {schedule.scheduleId && schedule.status && <li>Status: {statusLabel(schedule.status.replaceAll("_", " "))}</li>}
      {schedule.type && <li>Type: {statusLabel(schedule.type.replaceAll("_", " "))}</li>}
    </ul>
  ) : (loading && !student) || (student && schedulePending) ? (
    <ul className="standard-student-schedule-tags" aria-label="Loading schedule details">
      {[60, 90, 80].map((width) => <li key={width}><SkeletonLine width={`${width}px`} className="skeleton-tag" /></li>)}
    </ul>
  ) : null;

  return (
    <main className={`advisor-plans-workspace advisor-directory-page coordinator-student-details-page coordinator-student-board-page admin-student-details-page normal-student-details-page ${coordinatorMode ? "coordinator-normal-student-details-page" : "admin-normal-student-details-page"} student-home-page standard-student-dashboard schedule-student-dashboard`}>
      <h1 className="visually-hidden">Normal student details</h1>
      <div className="advisor-plans-board">
        <div className="normal-student-details-layout">
          <CoordinatorStudentDetailsPanel title={identityHeading} id="admin-normal-student-info-heading"
            className="normal-student-info-panel" leading={backLink}>
            <div className="admin-student-details-content">
              {loadError ? <div className="admin-student-details-error" role="alert">
                <p className="feedback feedback-error">{loadError}</p>
                <button className="secondary-button action-text-button" type="button" onClick={onRetry}>Try again</button>
              </div> : null}
              {loading && !student ? <ContentSkeleton variant="details" fields={9} label="Loading student details…" /> : null}
              {student ? <>
                <div className="admin-student-info-heading">
                  <h3 id="admin-student-info-heading">Student information</h3>
                  <p>{student.email} · {student.studentId}</p>
                </div>
                <dl className="admin-student-details-grid">
                  <div><dt>Student type</dt><dd>{student.studentType}</dd></div>
                  <div><dt>Major</dt><dd>{student.major}</dd></div>
                  <div><dt>Current semester</dt><dd>{student.currentSemester}</dd></div>
                  <div><dt>Academic standing</dt><dd>{student.academicStanding}</dd></div>
                  <div><dt>Advisor</dt><dd>{student.advisor ? `${student.advisor.fullName} · ${student.advisor.email}` : "Not assigned"}</dd></div>
                  <div><dt>Workflow</dt><dd>{student.workflow.label}</dd></div>
                  <div><dt>Blocking step</dt><dd>{student.workflow.blockingStep || "Nothing blocking"}</dd></div>
                  <div><dt>Account status</dt><dd>{student.accountStatus}</dd></div>
                  <div><dt>Last update</dt><dd>{formatTimestamp(student.lastUpdatedAt)}</dd></div>
                </dl>
                <NormalBachelorProjectPanel key={student.studentId} studentId={student.studentId} project={student.bachelorProject} canManage={false} />
                {coordinatorMode ? <CoordinatorNormalScheduleAssignment student={student} onAssigned={onScheduleAssigned} /> : <>
                  <div className="admin-student-account-actions">
                    <button className="secondary-button action-text-button" type="button" onClick={onChangeAccountStatus} disabled={accountLoading}>
                      {accountLoading ? "Updating account..." : student.accountStatus === "ACTIVE" ? "Deactivate account" : "Activate account"}
                    </button>
                  </div>
                  {accountError ? <p className="feedback feedback-error" role="alert">{accountError}</p> : null}
                </>}
              </> : null}
            </div>
          </CoordinatorStudentDetailsPanel>

          <CoordinatorStudentDetailsPanel title="Schedule" id="admin-normal-student-schedule-heading"
            className="normal-student-schedule-panel" headingAccessory={scheduleHeaderAccessory} trailing={scheduleAction}>
            <div className="normal-student-schedule-content">
              {loading && !student ? <ContentSkeleton variant="timetable" label="Loading student schedule…" /> : null}
              {student && !canViewSchedule ? <p className="student-home-message" role="status">
                {student.schedule ? "This schedule is unavailable to view." : "This student has no schedule."}
              </p> : null}
              {student && schedulePending ? <>
                <ContentSkeleton variant="timetable" label="Loading student schedule…" />
                <section className="standard-student-courses" aria-labelledby="admin-normal-student-courses-heading">
                  <h3 id="admin-normal-student-courses-heading">Registered courses</h3>
                  <SkeletonCourseItems />
                </section>
              </> : null}
              {student && canViewSchedule && scheduleError ? <div role="alert">
                <p className="feedback feedback-error">{scheduleError}</p>
                <button className="secondary-button action-text-button" type="button" onClick={() => setScheduleAttempt((attempt) => attempt + 1)}>Try again</button>
              </div> : null}
              {student && canViewSchedule && schedule ? <>
                {!activities.length ? <p className="student-home-message">{schedule.message || "No classes are scheduled."}</p> : null}
                <StudentWeeklyTimetable activities={activities} daysOff={schedule.scheduleId ? schedule.daysOff || [] : []}
                  showEndTimes scrollClassName="directory-scrollbar" />
                <section className="standard-student-courses" aria-labelledby="admin-normal-student-courses-heading">
                  <h3 id="admin-normal-student-courses-heading">Registered courses</h3>
                  {courses.length ? <ul className="standard-student-course-list">
                    {courses.map((course) => <li key={course.courseId}>
                      <strong>{course.code}</strong><span>{course.name}</span><small>{course.creditHours} credits</small>
                    </li>)}
                  </ul> : <p className="student-home-message">No registered courses for this schedule.</p>}
                </section>
              </> : null}
              {!student && !loading && loadError ? <p className="student-home-message" role="status">Schedule details are unavailable until the student record loads.</p> : null}
            </div>
          </CoordinatorStudentDetailsPanel>
        </div>
      </div>
    </main>
  );
}

function CoordinatorNormalScheduleAssignment({ student, onAssigned }) {
  const [templates, setTemplates] = useState([]);
  const [templateId, setTemplateId] = useState(student.schedule?.templateId || "");
  const [loadingTemplates, setLoadingTemplates] = useState(true);
  const [assigning, setAssigning] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [templateAttempt, setTemplateAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setLoadingTemplates(true);
    setFeedback(null);
    listStandardScheduleTemplates({
      major: student.major,
      semester: student.currentSemester,
      publicationStatus: "PUBLISHED",
    })
      .then(({ data }) => { if (active) setTemplates(data.templates || []); })
      .catch((error) => {
        if (active) {
          setTemplates([]);
          setFeedback({ type: "error", text: getApiErrorMessage(error, "Unable to load published schedule templates.") });
        }
      })
      .finally(() => { if (active) setLoadingTemplates(false); });
    return () => { active = false; };
  }, [student.studentId, student.major, student.currentSemester, templateAttempt]);

  useEffect(() => {
    setTemplateId(student.schedule?.templateId || "");
  }, [student.studentId, student.schedule?.templateId]);

  const selectedTemplate = templates.find((template) => String(template._id) === String(templateId));
  const assignSchedule = async (event) => {
    event.preventDefault();
    if (!templateId || !selectedTemplate || assigning) return;
    setAssigning(true);
    setFeedback(null);
    try {
      const { data } = await assignStandardScheduleToStudent(student.studentId, templateId);
      const result = data.result;
      await onAssigned();
      operationToast.success({
        title: student.schedule?.templateId ? "Schedule reassigned" : "Schedule assigned",
        description: `${result.templateName || "Standard schedule"} assigned successfully to ${student.fullName}.`,
      });
    } catch (error) {
      setFeedback({ type: "error", text: getApiErrorMessage(error, "Unable to assign the standard schedule.") });
    } finally {
      setAssigning(false);
    }
  };

  return (
    <section className="coordinator-normal-schedule-assignment" aria-labelledby="coordinator-normal-schedule-assignment-heading">
      <h3 id="coordinator-normal-schedule-assignment-heading">Standard schedule group</h3>
      <form className="coordinator-normal-schedule-assignment-form" onSubmit={assignSchedule}>
        <label htmlFor="coordinator-normal-schedule-template">Published schedule group
          <select id="coordinator-normal-schedule-template" value={templateId} onChange={(event) => {
            setTemplateId(event.target.value);
            setFeedback(null);
          }} disabled={loadingTemplates || assigning} required>
            <option value="">{loadingTemplates ? "Loading published templates..." : "Select a published schedule group"}</option>
            {templates.map((template) => <option key={template._id} value={template._id}>
              Group {template.groupNumber || template.studyGroup} · {template.name || `${template.major} Semester ${template.semester}`}
            </option>)}
          </select>
        </label>
        <button className="secondary-button action-text-button" type="submit" disabled={loadingTemplates || assigning || !selectedTemplate}>
          {assigning ? "Assigning..." : student.schedule?.templateId ? "Reassign schedule group" : "Assign schedule group"}
        </button>
      </form>
      {loadingTemplates ? <p className="admin-hint" role="status">Loading published schedule groups…</p> : null}
      {!loadingTemplates && !templates.length && !feedback ? <p className="admin-hint" role="status">No published schedule groups are available for this student's major and semester.</p> : null}
      {templateId && selectedTemplate ? <div className="coordinator-normal-schedule-preview">
        <strong>Preview: Group {selectedTemplate.groupNumber || selectedTemplate.studyGroup} · {selectedTemplate.registeredCreditHours || 0} registered credit hours</strong>
        {selectedTemplate.courses?.length ? <ul>
          {selectedTemplate.courses.map((course, index) => <li key={`${course.course || course.courseOffering || index}`}>
            {course.courseCode || course.courseName || course.course?.code || "Course"} ({course.creditHours || 0} credit hours)
          </li>)}
        </ul> : <span>No courses are configured in this template.</span>}
      </div> : null}
      {feedback ? <p className={`feedback feedback-${feedback.type}`} role={feedback.type === "error" ? "alert" : "status"}>
        {feedback.text}{!loadingTemplates && !templates.length ? <button className="secondary-button action-text-button" type="button" onClick={() => setTemplateAttempt((attempt) => attempt + 1)}>Retry</button> : null}
      </p> : null}
    </section>
  );
}

function AdminAdvisingStudentWorkspace({ student, studentName, returnTo, scheduleAction, loading, canViewSchedule, accountLoading, accountError, onChangeAccountStatus, loadError, onRetry }) {
  const profileFields = student ? [
    ["Email", student.email],
    ["Student type", student.studentType],
    ["Major", student.major],
    ["Current semester", student.currentSemester],
    ["Academic standing", student.academicStanding],
    ["Advisor", student.advisor ? `${student.advisor.fullName} · ${student.advisor.email}` : "Not assigned"],
    ["Workflow", student.workflow.label],
    ["Blocking step", student.workflow.blockingStep || "Nothing blocking"],
    ["Account status", student.accountStatus],
    ["Last update", formatTimestamp(student.lastUpdatedAt)],
  ] : [];
  const backLink = <Link className="page-back-button" to={returnTo}><span aria-hidden="true">←</span>Back</Link>;

  return (
    <main className="advisor-plans-workspace advisor-directory-page coordinator-student-details-page coordinator-student-board-page admin-student-details-page admin-advising-student-details-page">
      <h1 className="visually-hidden">Advising student details</h1>
      <div className="advisor-plans-board">
        <div className="admin-advising-student-layout coordinator-student-information">
          <CoordinatorStudentDetailsPanel
            title={<span className="coordinator-student-identity-heading">
              <span>{student?.fullName || studentName || <SkeletonLine width="180px" />}</span>
              <small className="coordinator-student-heading-id">{student?.studentId || "Student details"}</small>
            </span>}
            id="admin-advising-student-info-heading"
            className="admin-advising-student-profile-panel"
            leading={backLink}
          >
            <div className="admin-advising-profile-content">
              {loadError ? <div role="alert">
                <p className="feedback feedback-error">{loadError}</p>
                <button className="secondary-button action-text-button" type="button" onClick={onRetry}>Try again</button>
              </div> : null}
              {loading && !student ? <ContentSkeleton variant="details" fields={9} label="Loading student details…" /> : null}
              {student ? <>
                <dl className="admin-student-details-grid admin-advising-profile-fields">
                  {profileFields.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
                </dl>
                {!canViewSchedule ? <p className="admin-hint" role="status" style={{ marginTop: 14 }}>
                  {student.schedule ? "This schedule is unavailable to view." : "This student has no schedule."}
                </p> : null}
                <AdvisingSummary studentId={student.studentId} showHeading={false} showHistory={false} />
                <div className="admin-student-account-actions">
                  <button className="secondary-button action-text-button" type="button" onClick={onChangeAccountStatus} disabled={accountLoading}>
                    {accountLoading ? "Updating account..." : student.accountStatus === "ACTIVE" ? "Deactivate account" : "Activate account"}
                  </button>
                </div>
                {accountError ? <p className="feedback feedback-error" role="alert">{accountError}</p> : null}
              </> : null}
            </div>
          </CoordinatorStudentDetailsPanel>
          <div className="admin-advising-history-with-action">
            {student ? <StudentScheduleHistory studentId={student.studentId} showHeading={false} compact renderPanel={(content, exportAction) => (
              <CoordinatorStudentDetailsPanel title="Schedule history" id="admin-advising-schedule-history-heading"
                className="coordinator-student-history-panel coordinator-student-switchable-panel admin-advising-schedule-history-panel"
                headingAccessory={<>{exportAction}{scheduleAction}</>}>
                <div className="coordinator-detail-view">{content}</div>
              </CoordinatorStudentDetailsPanel>
            )} /> : (
              <CoordinatorStudentDetailsPanel title="Schedule history" id="admin-advising-schedule-history-heading" className="coordinator-student-history-panel coordinator-student-switchable-panel admin-advising-schedule-history-panel">
                {loadError ? <p className="cell-muted" role="status">Schedule history is unavailable until student details load.</p>
                  : <ContentSkeleton variant="table" columns={["Date", "Action", "Status"]} label="Loading schedule history…" />}
              </CoordinatorStudentDetailsPanel>
            )}
          </div>
        </div>
      </div>
    </main>
  );
}
