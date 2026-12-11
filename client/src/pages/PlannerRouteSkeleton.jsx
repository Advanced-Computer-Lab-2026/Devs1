import { Navigate, useLocation } from "react-router-dom";
import { useRef } from "react";
import PlannerNavigationRow from "../components/PlannerNavigationRow";
import useAdvisingFocusNavigationLayout from "../components/useAdvisingFocusNavigationLayout";
import { useAuth } from "../context/useAuth";
import { SkeletonLine } from "../components/ContentSkeleton";
import PlannerSkeleton from "./PlannerSkeleton";
import "./plannerRouteSkeleton.css";

// Eager route shell: available before the lazy Planner module is downloaded.
export default function PlannerRouteSkeleton() {
  const { pathname } = useLocation();
  const { user } = useAuth();
  const navigationGrid = useRef(null);
  useAdvisingFocusNavigationLayout(navigationGrid);
  if (user?.role !== "STUDENT" || !["NORMAL", "ADVISING"].includes(user.studentType)) return <Navigate to="/home" replace />;
  const focus = pathname === "/my/planner/focus";
  const navigationClass = user.studentType === "ADVISING" ? "advising-student-island-page" : "normal-student-island-page";
  if (focus) return <main className={`planner-route-skeleton planner-route-focus ${navigationClass}`} aria-busy="true" aria-label="Loading Focus">
    <div className="planner-route-focus-grid" ref={navigationGrid}>
      <aside className="planner-route-panel planner-route-sessions">
        <header className="planner-route-focus-navigation"><PlannerNavigationRow /></header>
        <h2>Sessions</h2><PlannerSkeleton variant="sessions" label="Loading sessions…" />
      </aside>
      <div className="planner-route-focus-main">
        <section className="planner-route-panel planner-route-focus-details"><h2>Task details</h2><PlannerSkeleton variant="details" label="Loading task details…" /></section>
        <PlannerSkeleton variant="timer" label="Loading your session…" />
      </div>
      <aside className="planner-route-panel planner-route-focus-tasks"><h2>Tasks</h2><PlannerSkeleton label="Loading tasks…" /></aside>
    </div>
  </main>;
  return <main className={`planner-route-skeleton planner-route-plan ${navigationClass}`} aria-busy="true" aria-label="Loading Plan">
    <div className="planner-route-plan-grid">
      <section className="planner-route-calendar">
        <header className="planner-route-plan-header"><PlannerNavigationRow /><div><SkeletonLine width="45%" /></div></header>
        <div className="planner-route-calendar-body"><PlannerSkeleton variant="calendar" label="Loading calendar…" /></div>
      </section>
      <aside className="planner-route-panel"><div className="planner-route-task-tabs" aria-hidden="true">{[0, 1, 2].map(index => <SkeletonLine key={index} width="28%" />)}</div><PlannerSkeleton label="Loading tasks…" /></aside>
    </div>
  </main>;
}
