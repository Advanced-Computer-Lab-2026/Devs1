import { useLocation } from "react-router-dom";
import { useAuth } from "../context/useAuth";
import { getRoleStartPath } from "../app/roleNavigation";
import WorkspaceWelcome, { WorkspaceQuickAccess } from "../components/WorkspaceWelcome";
import PageHeadingFrame from "../components/PageHeadingFrame";
import "./courseOffering.css";
import "./advising.css";

// Page frame for any signed-in role. Every page gets an explicit back link so
// navigation never depends on the browser's back button.
export default function AppPageShell({ eyebrow, title, description, backTo, backLabel, backState, actions, wide = false, hideBack = false, welcome, quickLinks, children }) {
  const { user } = useAuth();
  const location = useLocation();
  const returnTo = user?.role === "COORDINATOR" && backTo === "/advising/students" ? "/coordinator/students?studentType=ADVISING" : backTo || "/home";
  const showReturn = !hideBack && !(returnTo === "/home" && location.pathname === getRoleStartPath(user?.role));
  return (
    <main className="home-shell">
      <section className={`admin-content${wide ? " is-wide" : ""}`}>
        {welcome ? <WorkspaceWelcome label={welcome.label} title={welcome.title || title}
          greeting={welcome.greeting || `Welcome back${user?.fullName ? `, ${user.fullName}` : ""}`} actions={actions} /> : <PageHeadingFrame
          eyebrow={eyebrow} title={title} description={description} actions={actions}
          backTo={showReturn ? returnTo : undefined} backLabel={backLabel} backState={backState} />}
        {quickLinks?.length ? <div className="role-workspace-columns">
          <WorkspaceQuickAccess links={quickLinks} />
          <div className="role-workspace-primary">{children}</div>
        </div> : children}
      </section>
    </main>
  );
}
