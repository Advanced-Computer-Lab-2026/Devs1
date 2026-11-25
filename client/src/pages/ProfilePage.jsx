import ContentSkeleton from "../components/ContentSkeleton";
import { useAuth } from "../context/useAuth";
import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { getApiErrorMessage } from "../api/authApi";
import { getMyProfile } from "../api/profileApi";
import { BachelorEligibility } from "./AdvisingSummary";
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

export default function ProfilePage() {
  const { user } = useAuth();
  const dialogRef = useRef(null);
  const navigate = useNavigate();
  const location = useLocation();
  const [profile, setProfile] = useState(null);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);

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
  }, []);

  const student = profile?.student;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return undefined;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  const close = () => {
    if (location.key !== "default") navigate(-1);
    else navigate("/home", { replace: true });
  };

  return (
    <dialog
      ref={dialogRef}
      className="profile-dialog"
      aria-labelledby="profile-dialog-title"
      onCancel={(event) => { event.preventDefault(); close(); }}
      onClick={(event) => { if (event.target === dialogRef.current) close(); }}
    >
      <div className="profile-dialog-header">
        <div>
          <p className="kicker">ACCOUNT</p>
          <h1 id="profile-dialog-title">My profile</h1>
        </div>
        <button className="profile-dialog-close" type="button" aria-label="Close profile" onClick={close}>×</button>
      </div>
      <div className="profile-dialog-content">
        {message ? <p className="feedback feedback-error" role="alert">{message}</p> : null}
        {loading ? <ContentSkeleton variant="profile" student={user?.role === "STUDENT"} label="Loading your profile..." /> : null}

      {profile ? (
        <>
          <section className="admin-panel profile-panel" aria-labelledby="profile-account-heading">
            <h2 className="panel-title" id="profile-account-heading">Account details</h2>
            <dl className="profile-grid">
              <ProfileField label="Full name" value={profile.fullName} />
              <ProfileField label="GUC email" value={profile.email} />
              <ProfileField label="Role" value={ROLE_LABELS[profile.role] || profile.role} />
            </dl>
          </section>

          {student ? (
            <section className="admin-panel profile-panel" aria-labelledby="profile-student-heading">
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
              {student.bachelorProject ? (
                <div className="profile-field">
                  <h3 className="detail-label">Bachelor project eligibility</h3>
                  <BachelorEligibility bachelorProject={student.bachelorProject} />
                </div>
              ) : null}
            </section>
          ) : null}
        </>
      ) : null}
      </div>
    </dialog>
  );
}
