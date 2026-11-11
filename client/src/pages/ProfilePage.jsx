import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { getApiErrorMessage } from "../api/authApi";
import { getMyProfile } from "../api/profileApi";
import AppPageShell from "./AppPageShell";
import CalendarConnectionPanel from "./CalendarConnectionPanel";
import UiIcon from "../components/UiIcon";
import "./profile.css";

const ROLE_LABELS = {
  STUDENT: "Student",
  ADVISOR: "Advisor",
  COORDINATOR: "Coordinator",
  ADMINISTRATOR: "Administrator",
};

const STUDENT_TYPE_LABELS = {
  NORMAL: "Normal Student",
  ADVISING: "Advising Student",
};

const MAJOR_LABELS = {
  CS: "Computer Science (CS)",
  DMET: "Digital Media Engineering and Technology (DMET)",
};

const STANDING_LABELS = {
  PROBATION: "On probation",
  GOOD_ACADEMIC_STANDING: "Good academic standing",
};

const SCHEDULE_STATUS_LABELS = {
  NO_CURRENT_TERM: "No current academic term",
  NOT_STARTED: "Not started",
  DRAFT: "Draft",
  READY_FOR_STUDENT_REVIEW: "Ready for student review",
  CHANGE_REQUEST_PENDING: "Change request pending",
  PENDING_APPROVAL: "Pending approval",
  AWAITING_PAYMENT_CHOICE: "Awaiting payment choice",
  DEFERRED_TO_NEXT_INSTALLMENT: "Deferred to next installment",
  READY_TO_PROCESS: "Ready to process",
  PROCESSED: "Processed",
  REOPENED: "Reopened",
};

function ProfileField({ label, value }) {
  return (
    <div className="profile-field">
      <dt>{label}</dt>
      <dd>{value || "Not available"}</dd>
    </div>
  );
}

function AccountActions({ role }) {
  const workspace = {
    ADMINISTRATOR: { to: "/admin/students", label: "Student directory", note: "Open student records", icon: "users" },
    COORDINATOR: { to: "/coordinator/students", label: "Student directory", note: "Continue student workflows", icon: "users" },
    ADVISOR: { to: "/advising/students?advisor=me", label: "My advising students", note: "Return to your assigned students", icon: "users" },
    STUDENT: { to: "/my/schedule", label: "My schedule", note: "Open your current timetable", icon: "calendar" },
  }[role] || { to: "/home", label: "Workspace home", note: "Return to your daily work", icon: "home" };
  const links = [
    { to: "/notifications", label: "Notifications", note: "Read your updates and decisions", icon: "bell" },
    { to: "/forgot-password", label: "Reset password", note: "Receive a code at your GUC email", icon: "profile" },
    workspace,
  ];
  return <aside className="admin-panel profile-actions-panel" aria-labelledby="profile-actions-heading">
    <h2 className="panel-title" id="profile-actions-heading">Account and workspace</h2>
    <nav className="profile-account-actions" aria-label="Account and workspace actions">
      {links.map((link) => <Link to={link.to} key={link.to}>
        <UiIcon name={link.icon} size={20} />
        <span><strong>{link.label}</strong><small>{link.note}</small></span>
        <UiIcon name="chevron" size={16} />
      </Link>)}
    </nav>
  </aside>;
}

export default function ProfilePage() {
  const [profile, setProfile] = useState(null);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;

    getMyProfile()
      .then(({ data }) => {
        if (!cancelled) setProfile(data);
      })
      .catch((error) => {
        if (!cancelled) {
          setMessage(getApiErrorMessage(error, "Unable to load your profile."));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [attempt]);

  const student = profile?.student;

  return (
    <AppPageShell
      eyebrow="ACCOUNT"
      title="My profile"
      description="Your account information and role-specific details."
      backTo="/home"
      backLabel="Home"
    >
      {message ? <div className="feedback feedback-error" role="alert"><p>{message}</p>
        <button className="secondary-button" type="button" onClick={() => { setMessage(""); setLoading(true); setAttempt((current) => current + 1); }}>Try again</button>
      </div> : null}
      {loading ? <p className="admin-hint loading-indicator" role="status">Loading your profile...</p> : null}

      {profile ? (
        <div className={`profile-workspace${student ? " has-student" : ""}`}>
          <section className="admin-panel profile-panel profile-account-panel" aria-labelledby="profile-account-heading">
            <header className="profile-identity">
              <span className="profile-identity-avatar" aria-hidden="true">{profile.fullName?.trim().split(/\s+/).filter(Boolean).map((part) => part[0]).slice(0, 2).join("") || <UiIcon name="profile" size={25} />}</span>
              <div><p className="profile-section-note">{ROLE_LABELS[profile.role] || profile.role} account</p>
                <h2 className="panel-title" id="profile-account-heading">Account details</h2></div>
            </header>
            <dl className="profile-grid">
              <ProfileField label="Full name" value={profile.fullName} />
              <ProfileField label="GUC email" value={profile.email} />
              <ProfileField label="Role" value={ROLE_LABELS[profile.role] || profile.role} />
            </dl>
          </section>

          <AccountActions role={profile.role} />

          {student ? (
            <section className="admin-panel profile-panel profile-student-panel" aria-labelledby="profile-student-heading">
              <h2 className="panel-title" id="profile-student-heading">Student details</h2>
              <dl className="profile-grid">
                <ProfileField label="Student ID" value={student.studentId} />
                <ProfileField
                  label="Student type"
                  value={STUDENT_TYPE_LABELS[student.studentType] || student.studentType}
                />
                <ProfileField label="Major" value={MAJOR_LABELS[student.major] || student.major} />
                <ProfileField label="Current semester" value={student.currentSemester} />
                <ProfileField
                  label="Academic standing"
                  value={STANDING_LABELS[student.academicStanding] || student.academicStanding}
                />
                <ProfileField label="Assigned advisor" value={student.advisor?.fullName} />
                <ProfileField label="Advisor email" value={student.advisor?.email} />
                <ProfileField
                  label="Schedule status"
                  value={SCHEDULE_STATUS_LABELS[student.scheduleStatus] || student.scheduleStatus}
                />
              </dl>
            </section>
          ) : null}
          {profile.role === "STUDENT" && student && <CalendarConnectionPanel />}
        </div>
      ) : null}
    </AppPageShell>
  );
}
