import { useCallback, useEffect, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import ContentSkeleton, { SkeletonLine } from "../components/ContentSkeleton";
import { getApiErrorMessage } from "../api/authApi";
import { getCoordinatorStudent, updateAccountStatus } from "../api/coordinatorApi";
import AdvisingSummary from "./AdvisingSummary";
import NormalBachelorProjectPanel from "./NormalBachelorProjectPanel";
import StudentScheduleHistory from "./StudentScheduleHistory";
import CoordinatorStudentDetailsShell, { CoordinatorStudentDetailsPanel } from "./CoordinatorStudentDetailsShell";
import { formatTimestamp } from "../utils/dateFormat";
import { operationToast } from "../utils/operationToast";
import "./coordinator.css";
import "./adminStudentDetails.css";

const VISIBLE_SCHEDULE_STATUSES = ["DRAFT", "READY_FOR_STUDENT_REVIEW", "PROCESSED"];

export default function AdminStudentDetailsPage() {
  const { studentId } = useParams();
  const location = useLocation();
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

  const returnTo = location.state?.returnTo || "/admin/students";
  const canViewSchedule = student?.schedule && VISIBLE_SCHEDULE_STATUSES.includes(student.schedule.status);
  const isAdvisingStudent = student?.studentType === "ADVISING" || (!student && location.state?.studentType === "ADVISING");
  const scheduleAction = student && canViewSchedule ? (
    <Link className="page-back-button" to={`/admin/students/${encodeURIComponent(student.studentId)}/schedule`}>
      View schedule <span aria-hidden="true">→</span>
    </Link>
  ) : null;

  if (isAdvisingStudent) {
    return <AdminAdvisingStudentWorkspace student={student} studentName={location.state?.studentName} returnTo={returnTo} scheduleAction={scheduleAction} loading={loading}
      canViewSchedule={canViewSchedule} accountLoading={accountLoading} accountError={accountError}
      onChangeAccountStatus={changeAccountStatus} loadError={loadError} onRetry={() => void loadStudent()} />;
  }

  return <CoordinatorStudentDetailsShell
    className="admin-student-details-page admin-normal-student-details-page"
    title={student?.fullName || "Student details"}
    backTo={returnTo}
    headerAction={scheduleAction}
  >
    {loading && !student ? <ContentSkeleton variant="details" fields={9} label="Loading student details…" /> : null}
    {loadError ? <div className="admin-student-details-error" role="alert">
      <p className="feedback feedback-error">{loadError}</p>
      <button className="secondary-button action-text-button" type="button" onClick={() => void loadStudent()}>Try again</button>
    </div> : null}
    {student ? <section className="admin-student-details-content" aria-labelledby="admin-student-info-heading">
      <div className="admin-student-info-heading">
        <h2 id="admin-student-info-heading">Student information</h2>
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
      {!canViewSchedule ? <p className="admin-hint" role="status" style={{ marginTop: 14 }}>
        {student.schedule ? "This schedule is unavailable to view." : "This student has no schedule."}
      </p> : null}
      <NormalBachelorProjectPanel key={student.studentId} studentId={student.studentId} project={student.bachelorProject} canManage={false} />
      <div className="admin-student-account-actions">
        <button className="secondary-button action-text-button" type="button" onClick={changeAccountStatus} disabled={accountLoading}>
          {accountLoading ? "Updating account..." : student.accountStatus === "ACTIVE" ? "Deactivate account" : "Activate account"}
        </button>
      </div>
      {accountError ? <p className="feedback feedback-error" role="alert">{accountError}</p> : null}
    </section> : null}
  </CoordinatorStudentDetailsShell>;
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
