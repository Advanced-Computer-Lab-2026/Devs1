import { useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import HistoryBackLink from "../components/HistoryBackLink";
import { useAuth } from "../context/useAuth";
import { AdvisorNavigationRow } from "../components/AdvisorNavigationIsland";
import AdministratorNavigationRow from "../components/AdministratorNavigationRow";
import CoordinatorNavigationRow from "../components/CoordinatorNavigationRow";
import AdvisingStudentNavigationRow from "../components/AdvisingStudentNavigationRow";
import NormalStudentNavigationRow from "../components/NormalStudentNavigationRow";
import { useAdvisorNavigation } from "../components/advisorNavigationContext";
import "./adminFilters.css";
import "./advisorGraduationPlans.css";
import "./coordinatorGraduationPlans.css";
import "./advisorAdvisingStudents.css";

export default function AdvisingDirectoryLayout({ title = "Advising Students", className = "", backTo = "/home", backLabel = "Home", backState, preferHistory = false, filters, onResetFilters, busy, headerLeading, headerSummary, headerStudentCount, headerSearch, headerAction, filterAdjacentAction, filterHeaderAction, topContent, children }) {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const showAdvisorIsland = user?.role === "ADVISOR" && ["/advising/students", "/rooms", "/my/room-reservations"].includes(pathname);
  const island = useAdvisorNavigation();
  const showStudentIsland = user?.role === "STUDENT" && user.studentType === "ADVISING" && island?.enabled;
  const showNormalStudentIsland = user?.role === "STUDENT" && user.studentType === "NORMAL" && ["/rooms", "/my/room-reservations"].includes(pathname);
  const showCoordinatorIsland = user?.role === "COORDINATOR" && island?.enabled;
  const showAdministratorIsland = user?.role === "ADMINISTRATOR" && island?.enabled;
  const showIsland = showAdvisorIsland || showStudentIsland || showNormalStudentIsland || showCoordinatorIsland || showAdministratorIsland;
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filterToggleRef = useRef(null);
  const filterCloseRef = useRef(null);

  const toggleFilters = (open) => {
    setFiltersOpen(open);
    window.requestAnimationFrame(() => (open ? filterCloseRef : filterToggleRef).current?.focus());
  };

  return (
    <main className={`advisor-plans-workspace coordinator-graduation-plans-page coordinator-plan-list-page advisor-directory-page catalogue-filter-workspace${showIsland ? " advisor-island-page" : ""}${showStudentIsland ? " advising-student-island-page" : ""}${showNormalStudentIsland ? " normal-student-island-page" : ""}${showCoordinatorIsland ? " coordinator-island-page" : ""}${showAdministratorIsland ? " administrator-island-page" : ""}${user?.role === "ADMINISTRATOR" ? " admin-filter-workspace" : ""} ${className}`}>
      <div className="advisor-plans-board">
        {topContent}
        <div className={`coordinator-plan-list-layout${filtersOpen ? " is-filters-open" : ""}`}>
          <section className="advisor-plan-block coordinator-plans-card" aria-labelledby="advisor-directory-heading" aria-busy={busy}>
            <header className={`advisor-plan-block-heading${showAdministratorIsland ? " administrator-island-directory-header" : showCoordinatorIsland ? " coordinator-island-directory-header" : showAdvisorIsland || showNormalStudentIsland ? " advisor-island-directory-header" : showStudentIsland ? " advising-student-navigation-header" : ""}`}>
              {showAdministratorIsland ? <AdministratorNavigationRow /> : showCoordinatorIsland ? <CoordinatorNavigationRow /> : showStudentIsland ? <AdvisingStudentNavigationRow /> : showNormalStudentIsland ? <NormalStudentNavigationRow /> : showAdvisorIsland ? <AdvisorNavigationRow /> : <div className="advisor-plans-home-slot">
                <div className="advisor-plans-home-cutout">
                  {preferHistory
                    ? <HistoryBackLink className="page-back-button" to={backTo} state={backState} preferHistory><span aria-hidden="true">←</span>Back</HistoryBackLink>
                    : <Link className="page-back-button" to={backTo} state={backState}><span aria-hidden="true">←</span>{backLabel}</Link>}
                </div>
              </div>}
              {headerStudentCount || headerSearch || headerLeading || headerSummary ? (
                <div className="coordinator-directory-title-row">
                  {headerLeading}
                  <h2 id="advisor-directory-heading">{title}</h2>
                  {headerSearch ? <div className="table-header-tools"><span className="coordinator-directory-student-count">{headerStudentCount}</span>{headerSearch}</div> : <span className="coordinator-directory-student-count">{headerStudentCount}</span>}
                  {!showIsland && headerSummary}
                </div>
              ) : <h2 id="advisor-directory-heading">{title}</h2>}
              {(filterAdjacentAction || headerAction || (filters && !filtersOpen)) && (
                <div className="advisor-plans-home-slot coordinator-filter-slot">
                  <div className="advisor-plans-home-cutout coordinator-filter-cutout">
                    {filterAdjacentAction}
                    {headerAction || (filters && !filtersOpen && (
                      <button ref={filterToggleRef} className="page-back-button coordinator-filter-toggle" type="button"
                        aria-label="Open filters" title="Open filters" aria-controls="advisor-directory-filters"
                        aria-expanded={filtersOpen} onClick={() => toggleFilters(true)}>
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true">
                          <path d="M4 5h16l-6 7v6l-4 2v-8L4 5Z" />
                        </svg>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </header>
            {showIsland && headerSummary}
            <div className="advisor-plan-block-body coordinator-plan-list">{children}</div>
          </section>
          {filters && (
            <aside id="advisor-directory-filters" className="advisor-plan-block coordinator-filters-card" aria-labelledby="advisor-directory-filter-heading" hidden={!filtersOpen}>
              <header className="advisor-plan-block-heading coordinator-filters-heading">
                <h2 id="advisor-directory-filter-heading">Filters</h2>
                {filterHeaderAction || (onResetFilters && (
                  <button type="button" className="admin-filter-reset" aria-label="Reset filters" title="Reset filters" onClick={onResetFilters}>
                    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M3 10a9 9 0 1 1 2 8M3 4v6h6" />
                    </svg>
                  </button>
                ))}
                <button ref={filterCloseRef} className="coordinator-filter-close" type="button" aria-label="Close filters" title="Close filters" onClick={() => toggleFilters(false)}>
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
                    <path d="m6 6 12 12M18 6 6 18" />
                  </svg>
                </button>
              </header>
              <div className="advisor-plan-block-body coordinator-graduation-filters">{filters}</div>
            </aside>
          )}
        </div>
      </div>
    </main>
  );
}
