import { Link, Navigate } from "react-router-dom";
import { useAuth } from "../context/useAuth";
import { getRoleStartPath } from "../app/roleNavigation";
import AppPageShell from "./AppPageShell";
import StudentWorkflow from "./StudentWorkflow";
import UiIcon from "../components/UiIcon";
import AdminHomePage from "./AdminHomePage";
import StaffHomePage from "./StaffHomePage";
import StudentHomeSchedule from "./StudentHomeSchedule";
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
  const academicTasks = <TaskList title="Academic tasks" tasks={studentTasks} />;
  const schedulePreview = student ? <StudentHomeSchedule key={`${user.id || user._id || user.email}:${studentType}:${student.scheduleStatus}`} studentType={studentType} status={student.scheduleStatus} /> : null;

  return (
    <AppPageShell
      eyebrow="YOUR STUDIES"
      title={`Your semester, ${firstName}`}
      welcome={{ label: "Your studies", greeting: student ? `${student.studentId} · ${student.major} · Semester ${student.currentSemester}${student.advisor ? ` · Advisor: ${student.advisor.fullName}` : isAdvising ? " · Advisor not assigned yet" : ""}` : undefined }}
      description="A clear next step. Everything you need for the semester."
      actions={<Link className="primary-button" to="/my/schedule">My schedule<UiIcon name="arrow" size={17} /></Link>}
      wide hideBack
    >
      <>
          {loading ? <p className="admin-hint loading-indicator" role="status">Loading your semester…</p> : null}
          {message ? <div className="feedback feedback-error" role="alert"><p>{message}</p><button className="secondary-button" type="button" onClick={refreshStudentProfile}>Try again</button></div> : null}
          <div className={`student-home-workspace${isAdvising ? " is-advising" : ""}`}>
          {student ? <StudentWorkflow compact studentType={studentType} status={student.scheduleStatus} /> : null}
          {isAdvising ? academicTasks : null}
          <div className="student-home-utilities">
          {isAdvising ? <TaskList compact title="Payments and wallet" tasks={[
            { to: "/my/extra-hours-requests", label: "Extra-hours settlement", description: "Choose a settlement path when an extra-hours request is approved.", action: "Requests" },
            { to: "/my/wallet", label: "Wallet", description: "Your balance, refund credits and payment debits.", action: "Wallet" },
            { to: "/my/payment-history", label: "Payments and deferred charges", description: "Payment records, settlement options and current statuses.", action: "History" },
          ]} /> : academicTasks}
          {schedulePreview}
          </div>
          </div>
        </>
    </AppPageShell>
  );
}
