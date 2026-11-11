import { Link, Navigate } from "react-router-dom";
import { useAuth } from "../context/useAuth";
import { getRoleStartPath } from "../app/roleNavigation";
import AppPageShell from "./AppPageShell";
import StudentWorkflow from "./StudentWorkflow";
import UiIcon from "../components/UiIcon";
import AdminHomePage from "./AdminHomePage";
import StaffHomePage from "./StaffHomePage";
import StudentHomeSchedule from "./StudentHomeSchedule";
import { getStudentWorkflow } from "./studentWorkflowLogic";
import "./studentWorkflow.css";
import "./studentHome.css";

function TaskList({ title, tasks, compact = false }) {
  return (
    <section className={`role-task-section${compact ? " is-compact" : ""}`} aria-label={title}>
      <div className="panel-header"><h2 className="panel-title">{title}</h2></div>
      <ul className="role-task-grid">
        {tasks.map((task) => (
          <li key={task.to}>
            <Link className="role-task-link" to={task.to} title={task.description}>
              <span className="role-task-icon"><UiIcon name={task.to.includes("student") ? "users" : task.to.includes("schedule") || task.to.includes("swap") ? "calendar" : task.to.includes("histor") ? "book" : task.to.includes("wallet") || task.to.includes("financial") ? "wallet" : "requests"} size={22} /></span>
              <div><h3>{task.label}</h3><p className="visually-hidden">{task.description}</p></div>
              <span className="role-task-action" aria-hidden="true"><UiIcon name="arrow" size={17} /></span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

const paymentTasks = [
  { to: "/my/extra-hours-requests", label: "Extra-hours settlement", description: "Choose a settlement path when an extra-hours request is approved." },
  { to: "/my/wallet", label: "Wallet", description: "Your balance, refund credits and payment debits." },
  { to: "/my/payment-history", label: "Payments and deferred charges", description: "Payment records, settlement options and current statuses." },
];

function StudentTools({ tasks, advising }) {
  return <aside className="student-home-utilities student-home-tools" aria-label="Student tools">
    <TaskList title={advising ? "Study tools" : "Schedule tools"} tasks={advising ? tasks.slice(0, 3) : tasks} />
    {advising ? <details className="student-home-more">
      <summary>More tools<UiIcon name="chevron" size={16} /></summary>
      <TaskList compact title="Records and requests" tasks={tasks.slice(3)} />
      <TaskList compact title="Payments and wallet" tasks={paymentTasks} />
    </details> : null}
  </aside>;
}

function NormalScheduleFocus({ status, children }) {
  const ready = status === "PROCESSED";
  const journey = getStudentWorkflow("NORMAL", status);
  return <section className="student-home-normal-focus" aria-labelledby="student-schedule-heading">
    <div className="student-home-focus-copy">
      <span className="student-home-focus-label"><UiIcon name="calendar" size={18} />Your timetable</span>
      <h2 id="student-schedule-heading">{ready ? "Your week, in one place." : status === "NO_CURRENT_TERM" ? "A new term is on its way." : "Your timetable is being arranged."}</h2>
      <p>{journey.message}</p>
      <Link className="primary-button" to="/my/schedule">{ready ? "Open my schedule" : "Check schedule"}<UiIcon name="arrow" size={17} /></Link>
    </div>
    {children}
  </section>;
}

export default function HomePage() {
  const { user, studentProfile: profile, studentProfileLoading: loading, studentProfileError: message, refreshStudentProfile } = useAuth();
  const startPath = getRoleStartPath(user?.role);
  if (user?.role === "ADMINISTRATOR") return <AdminHomePage />;
  if (["COORDINATOR", "ADVISOR"].includes(user?.role)) return <StaffHomePage />;
  if (startPath !== "/home") return <Navigate to={startPath} replace />;

  const student = profile?.student;
  const studentType = student?.studentType || user?.studentType;
  const isAdvising = studentType === "ADVISING";
  const firstName = user?.fullName?.split(" ")[0] || "there";
  const studentTasks = [
    { to: "/my/schedule", label: "Weekly schedule", description: "Check your classes, course details and available schedule actions.", action: "My schedule" },
    ...(isAdvising ? [
      { to: "/my/academic-history", label: "Academic history", description: "Completed courses, grades, remaining courses and your transcript.", action: "History" },
      { to: "/my/scheduling-preferences", label: "Scheduling preferences", description: "Rank the days, times and groups you prefer for your advisor.", action: "Preferences" },
      { to: "/my/slot-change-requests", label: "Slot-change requests", description: "Track your requests and read your advisor's response.", action: "Requests" },
      { to: "/my/graduation-plans", label: "Graduation plans", description: "Read the graduation plans accepted for your studies.", action: "Plans" },
      { to: "/my/exit-exam-requests", label: "Exit-exam requests", description: "Check your recorded exam request and coordinator response.", action: "Requests" },
    ] : []),
    ...(studentType === "NORMAL" && student?.scheduleStatus === "PROCESSED" ? [
      { to: "/schedule/swap-groups", label: "Schedule swaps", description: "Compare eligible groups before requesting a different timetable.", action: "Swap options" },
      { to: "/schedule/swap-requests", label: "Your swap requests", description: "Track an open request, complete a match or withdraw a request.", action: "Requests" },
    ] : []),
  ];
  const schedulePreview = student ? <StudentHomeSchedule key={`${user.id || user._id || user.email}:${studentType}:${student.scheduleStatus}`} studentType={studentType} status={student.scheduleStatus} disclosure={isAdvising} /> : null;

  return (
    <AppPageShell
      eyebrow="YOUR STUDIES"
      title={`Your semester, ${firstName}`}
      welcome={{ label: "Your studies", greeting: student ? `${student.studentId} · ${student.major} · Semester ${student.currentSemester}${student.advisor ? ` · Advisor: ${student.advisor.fullName}` : isAdvising ? " · Advisor not assigned yet" : ""}` : undefined }}
      description="A clear next step. Everything you need for the semester."
      wide hideBack
    >
      <>
          {loading ? <p className="admin-hint loading-indicator" role="status">Loading your semester…</p> : null}
          {message ? <div className="feedback feedback-error" role="alert"><p>{message}</p><button className="secondary-button" type="button" onClick={refreshStudentProfile}>Try again</button></div> : null}
          <div className={`student-home-workspace is-calm${isAdvising ? " is-advising" : " is-normal"}`}>
          {student ? isAdvising
            ? <StudentWorkflow compact focus studentType={studentType} status={student.scheduleStatus}>{schedulePreview}</StudentWorkflow>
            : <NormalScheduleFocus status={student.scheduleStatus}>{schedulePreview}</NormalScheduleFocus> : null}
          <StudentTools tasks={studentTasks} advising={isAdvising} />
          </div>
        </>
    </AppPageShell>
  );
}
