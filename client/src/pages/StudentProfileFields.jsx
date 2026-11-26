import { formatDateTime, formatRelative } from "./advisingFormat";

export default function StudentProfileFields({ student, accountInformation }) {
  return (
    <div className="detail-header summary-grid">
      <div>
        <p className="detail-label">Student name</p>
        <p className="detail-value">{student.fullName}</p>
      </div>
      <div>
        <p className="detail-label">Student ID</p>
        <p className="detail-value mono-value">{student.studentId}</p>
      </div>
      <div>
        <p className="detail-label">Email</p>
        <p className="detail-value student-email-value">{student.email}</p>
      </div>
      <div className="advising-student-major">
        <p className="detail-label">Major</p>
        <p className="detail-value">{student.major}</p>
        <p className="detail-sub">{student.faculty}</p>
      </div>
      <div>
        <p className="detail-label">Current semester</p>
        <p className="detail-value">Semester {student.currentSemester}</p>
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
      {accountInformation ? <>
        <div><p className="detail-label">Student type</p><p className="detail-value">{accountInformation.studentType === "ADVISING" ? "Advising" : accountInformation.studentType === "NORMAL" ? "Normal" : accountInformation.studentType}</p></div>
        <div><p className="detail-label">Account status</p><p className="detail-value">{accountInformation.accountStatus === "ACTIVE" ? "Active" : accountInformation.accountStatus === "INACTIVE" ? "Inactive" : "Unavailable"}</p></div>
      </> : null}
    </div>
  );
}
