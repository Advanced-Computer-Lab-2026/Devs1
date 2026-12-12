import { useAuth } from "../context/useAuth";
import AppPageShell from "./AppPageShell";
import GpaWhatIfPanel from "./GpaWhatIfPanel";
import NormalStudentNavigationRow from "../components/NormalStudentNavigationRow";
import AdvisingStudentNavigationRow from "../components/AdvisingStudentNavigationRow";
import { useAdvisorNavigation } from "../components/advisorNavigationContext";
import "./advisorGraduationPlans.css";
import "./advisingStudentHome.css";
import "./standardStudentHome.css";
import "./directoryScrollbar.css";
import "./scheduleWorkspace.css";
import "./academicHistory.css";

// Extra feature: GPA what-if simulator for any signed-in student. Uses the
// shared student navigation island workspace so normal students (who do not
// have an Academic History page) get the same seamless layout as Schedule and CVs.
export default function GpaWhatIfPage() {
  const { user } = useAuth();
  const showIsland = useAdvisorNavigation()?.enabled;
  const isAdvisingStudent = user?.studentType === "ADVISING";

  if (!showIsland) {
    return (
      <AppPageShell
        eyebrow="Academic"
        title="GPA what-if"
        description="Plan your grades for this term and see whether you stay in, or reach, good academic standing."
      >
        <GpaWhatIfPanel />
      </AppPageShell>
    );
  }

  return (
    <main
      className={`student-home-page schedule-student-dashboard advisor-plans-workspace advisor-directory-page schedule-workspace gpa-what-if-page advisor-island-page ${isAdvisingStudent ? "advising-student-island-page" : "normal-student-island-page"}`}
    >
      <div className="advisor-plans-board">
        <section className="advisor-plan-block schedule-workspace-panel gpa-what-if-workspace-panel" aria-labelledby="gpa-what-if-page-heading">
          <header
            className={`advisor-plan-block-heading ${isAdvisingStudent ? "advising-student-navigation-header" : "normal-student-schedule-header"}`}
          >
            {isAdvisingStudent ? <AdvisingStudentNavigationRow /> : <NormalStudentNavigationRow />}
            <div className="schedule-page-heading gpa-what-if-page-heading">
              <h1 id="gpa-what-if-page-heading">GPA What-If</h1>
              <p>Plan expected grades for your current courses and see your projected GPA and academic standing.</p>
            </div>
          </header>
          <div className="advisor-plan-block-body schedule-page-content gpa-what-if-page-body directory-scrollbar">
            <GpaWhatIfPanel />
          </div>
        </section>
      </div>
    </main>
  );
}
