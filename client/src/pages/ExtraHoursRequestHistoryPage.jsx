import { useParams } from "react-router-dom";
import { useAuth } from "../context/useAuth";
import AppPageShell from "./AppPageShell";
import ExtraHoursRequestHistory from "./ExtraHoursRequestHistory";

export default function ExtraHoursRequestHistoryPage() {
  const { studentId } = useParams();
  const { user } = useAuth();
  const studentView = user?.role === "STUDENT";
  const backTo = studentView
    ? "/my/extra-hours-requests"
    : `/advising/students/${encodeURIComponent(studentId || "")}`;

  return (
    <AppPageShell
      eyebrow={studentView ? "MY REQUESTS" : "ADVISING STUDENT"}
      title="Extra-hours request history."
      description={studentView
        ? "Review request decisions, payment status, and receipts."
        : "Review this student's extra-hours request decisions and payment history."}
      backTo={backTo}
      backLabel={studentView ? "Extra-hours requests" : "Student details"}
      wide
    >
      <ExtraHoursRequestHistory
        studentId={studentView ? undefined : studentId}
        canWithdraw={user?.role === "ADVISOR"}
      />
    </AppPageShell>
  );
}
