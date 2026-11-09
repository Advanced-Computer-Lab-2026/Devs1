import { Link } from "react-router-dom";
import UiIcon from "./UiIcon";
import "../pages/adminOverview.css";
import "./workspaceWelcome.css";

export default function WorkspaceWelcome({ label, title, greeting, actions }) {
  return <header className="admin-overview-heading workspace-welcome">
    <div className="admin-overview-notch"><span>{label}</span></div>
    <div className="admin-overview-welcome">
      <div><p className="admin-overview-greeting">{greeting}</p><h1>{title}</h1></div>
      {actions && <div className="page-heading-actions">{actions}</div>}
    </div>
  </header>;
}

export function WorkspaceQuickAccess({ links }) {
  return <aside className="role-workspace-quick-access admin-overview-panel" aria-label="Quick access">
    <div className="admin-overview-section-heading"><h2>Quick access</h2></div>
    <ul>{links.map(link => <li key={link.to}><Link to={link.to}>
      <UiIcon name={link.icon || "requests"} size={18} /><span>{link.label}</span><UiIcon name="chevron" size={15} />
    </Link></li>)}</ul>
  </aside>;
}
