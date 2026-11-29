import { useState } from "react";
import AdvisingStudentNavigationRow from "../components/AdvisingStudentNavigationRow";
import { useAdvisorNavigation } from "../components/advisorNavigationContext";
import HistoryBackLink from "../components/HistoryBackLink";
import { useAuth } from "../context/useAuth";
import StudentGraduationPlansPanel from "./StudentGraduationPlansPanel";
import StudentExitExamRequestsPanel from "./StudentExitExamRequestsPanel";
import "./advisorGraduationPlans.css";
import "./coordinatorGraduationPlans.css";
import "./advisorAdvisingStudents.css";
import "./directoryScrollbar.css";
import "./advisingAcademicPlans.css";

export default function AdvisingAcademicPlansPage() {
  const { user } = useAuth();
  return <AcademicPlans key={`${user?.id || user?._id || ""}:${user?.role || ""}`} user={user} />;
}

function AcademicPlans({ user }) {
  const showIsland = useAdvisorNavigation()?.enabled && user?.role === "STUDENT" && user.studentType === "ADVISING";
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [plansLoading, setPlansLoading] = useState(true);
  const [examsLoading, setExamsLoading] = useState(true);
  const loading = plansLoading || examsLoading;
  const home = showIsland ? <AdvisingStudentNavigationRow /> : <div className="student-academic-header-slot advisor-plans-home-slot is-home"><div className="student-academic-header-cutout advisor-plans-home-cutout">
    <HistoryBackLink className="page-back-button" to="/home" preferHistory={user?.role === "STUDENT" && user?.studentType === "ADVISING"}>
      <span aria-hidden="true">←</span>{user?.studentType === "ADVISING" ? "Back" : "Home"}
    </HistoryBackLink>
  </div></div>;
  const refresh = <div className="student-academic-header-slot advisor-plans-home-slot coordinator-filter-slot is-refresh"><div className="student-academic-header-cutout advisor-plans-home-cutout coordinator-filter-cutout">
    <button className="page-back-button student-academic-shared-refresh action-text-button" type="button" aria-label="Refresh both" disabled={loading}
      onClick={() => setRefreshVersion((value) => value + 1)}>{loading ? "Refreshing..." : "Refresh"}</button>
  </div></div>;
  return (
    <main className={`student-academic-page advisor-directory-page${showIsland ? " advisor-island-page advising-student-island-page" : ""}`}>
      <div className="student-academic-columns">
        <StudentGraduationPlansPanel refreshVersion={refreshVersion} onLoadingChange={setPlansLoading} headerLeading={home} />
        <StudentExitExamRequestsPanel refreshVersion={refreshVersion} onLoadingChange={setExamsLoading} headerTrailing={refresh} />
      </div>
    </main>
  );
}
