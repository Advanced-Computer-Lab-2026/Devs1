import { useLocation, useParams } from "react-router-dom";
import { useAuth } from "../context/useAuth";
import AdvisingDirectoryLayout from "./AdvisingDirectoryLayout";
import ExtraHoursRequestHistory from "./ExtraHoursRequestHistory";

export default function ExtraHoursRequestHistoryPage() {
  const { studentId } = useParams();
  const location = useLocation();
  const { user } = useAuth();
  const studentView = user?.role === "STUDENT";
  const advisorView = user?.role === "ADVISOR";
  const backTo = studentView
    ? "/my/extra-hours-requests"
    : typeof location.state?.returnTo === "string" && location.state.returnTo.startsWith("/advising/students/")
      ? location.state.returnTo
      : `/advising/students/${encodeURIComponent(studentId || "")}`;
  const history = <ExtraHoursRequestHistory
    studentId={studentView ? undefined : studentId}
    canWithdraw={user?.role === "ADVISOR"}
  />;

  if (user?.role === "COORDINATOR" || advisorView) {
    return (
      <div className="directory-body-scroll coordinator-student-extra-hours-history">
        <AdvisingDirectoryLayout title="Extra-hours request history" backTo={backTo} backLabel="Back"
          backState={advisorView ? location.state?.returnState : location.state} preferHistory={advisorView}>
          {history}
        </AdvisingDirectoryLayout>
      </div>
    );
  }

  return (
    <AdvisingDirectoryLayout
      title="Extra-hours request history"
      backTo={backTo}
      backLabel={studentView ? "Extra-hours requests" : "Student details"}
      preferHistory={studentView && user?.studentType === "ADVISING"}
    >
      {history}
    </AdvisingDirectoryLayout>
  );
}
