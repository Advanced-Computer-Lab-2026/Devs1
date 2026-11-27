import { formatDateTime, formatRelative } from "./advisingFormat";
import { SkeletonLine } from "../components/ContentSkeleton";
import { Fragment } from "react";

export default function StudentProfileFields({ student, accountInformation, loadingAccount = false, semesterBeforeMajor = false, showIdentity = true, advisorField, lastUpdateField, studentTypeField, children }) {
  const academicFields = semesterBeforeMajor ? ["Current semester", "Major"] : ["Major", "Current semester"];
  const advisor = <div>
    <p className="detail-label">Advisor</p>
    <p className="detail-value">{student ? <>{student.advisor?.fullName || "Not assigned"}{student.isMyStudent ? <span className="mine-badge">You</span> : null}</> : <SkeletonLine width="45%" />}</p>
    {student?.advisor ? <p className="detail-sub">{student.advisor.email}</p> : !student ? <p className="detail-sub"><SkeletonLine width="40%" /></p> : null}
  </div>;
  const lastUpdate = <div>
    <p className="detail-label">Last update</p>
    <p className="detail-value">{student ? student.lastUpdatedAt ? formatRelative(student.lastUpdatedAt) : "—" : <SkeletonLine width="45%" />}</p>
    {student?.lastUpdatedAt ? <p className="detail-sub">{formatDateTime(student.lastUpdatedAt)}</p> : !student ? <p className="detail-sub"><SkeletonLine width="40%" /></p> : null}
  </div>;
  const studentType = accountInformation || loadingAccount ? <div>
    <p className="detail-label">Student type</p>
    <p className="detail-value">{accountInformation ? accountInformation.studentType === "ADVISING" ? "Advising" : accountInformation.studentType === "NORMAL" ? "Normal" : accountInformation.studentType : <SkeletonLine width="40%" />}</p>
  </div> : null;
  return (
    <div className="detail-header summary-grid">
      {!student ? [...(showIdentity ? ["Student name", "Student ID"] : []), "Email", ...academicFields, "GPA", "Advisor", "Last update"].map((label) => (
        label === "Advisor" ? <Fragment key={label}>{advisorField || advisor}</Fragment> : label === "Last update" ? <Fragment key={label}>{lastUpdateField || lastUpdate}</Fragment> :
        <div key={label} className={label === "Email" ? "student-profile-email" : undefined}><p className="detail-label">{label}</p>
          <p className="detail-value"><SkeletonLine width={label === "Email" ? "75%" : "45%"} /></p>
          {["Major", "GPA", "Advisor", "Last update"].includes(label) && <p className="detail-sub"><SkeletonLine width="40%" /></p>}
        </div>
      )) : <>
      {showIdentity ? <><div>
        <p className="detail-label">Student name</p>
        <p className="detail-value">{student.fullName}</p>
      </div>
      <div>
        <p className="detail-label">Student ID</p>
        <p className="detail-value mono-value">{student.studentId}</p>
      </div></> : null}
      <div className="student-profile-email">
        <p className="detail-label">Email</p>
        <p className="detail-value student-email-value">{student.email}</p>
      </div>
      {academicFields.map(label => label === "Major" ? (
        <div key={label} className="advising-student-major">
          <p className="detail-label">Major</p>
          <p className="detail-value">{student.major}</p>
          <p className="detail-sub">{student.faculty}</p>
        </div>
      ) : (
        <div key={label}>
          <p className="detail-label">Current semester</p>
          <p className="detail-value">Semester {student.currentSemester}</p>
        </div>
      ))}
      <div>
        <p className="detail-label">GPA</p>
        <p className="detail-value">{student.gpa.toFixed(2)}</p>
        <p className="detail-sub">
          {student.academicStanding === "PROBATION" ? "On probation" : "Good standing"}
        </p>
      </div>
      {advisorField || advisor}
      {lastUpdateField || lastUpdate}
      </>}
      {studentTypeField || studentType}
      {accountInformation ? <>
        <div><p className="detail-label">Account status</p><p className="detail-value">{accountInformation.accountStatus === "ACTIVE" ? "Active" : accountInformation.accountStatus === "INACTIVE" ? "Inactive" : "Unavailable"}</p></div>
      </> : loadingAccount ? ["Account status"].map(label => (
        <div key={label}><p className="detail-label">{label}</p><p className="detail-value"><SkeletonLine width="40%" /></p></div>
      )) : null}
      {typeof children === "function" ? children({ advisor, lastUpdate, studentType }) : children}
    </div>
  );
}
