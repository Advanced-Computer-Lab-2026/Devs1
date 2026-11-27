import { useLocation, useParams } from "react-router-dom";
import { useAuth } from "../context/useAuth";
import AppPageShell from "./AppPageShell";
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
    <AppPageShell
      eyebrow={studentView ? "MY REQUESTS" : "ADVISING STUDENT"}
      title="Extra-hours request history."
      description={studentView
        ? "Review request decisions, payment status, and receipts."
        : "Review this student's extra-hours request decisions and payment history."}
      backTo={backTo}
      backLabel={studentView ? "Extra-hours requests" : "Student details"}
      preferHistory={user?.role === "ADVISOR" || (user?.role === "STUDENT" && user?.studentType === "ADVISING")}
      wide
    >
      {history}
    </AppPageShell>
  );
}
