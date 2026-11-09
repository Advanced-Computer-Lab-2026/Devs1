import { Link } from "react-router-dom";

// One return cutout and one full-width heading layout for all work pages.
export default function PageHeadingFrame({ eyebrow, title, description, actions, backTo, backLabel, backState, titleClassName = "" }) {
  return <div className={`page-heading-frame${backTo ? " has-return" : ""}`}>
    {backTo && <div className="page-return-row"><header className="home-header">
      <Link className="page-back-button" to={backTo} state={backState}><span aria-hidden="true">←</span>{backTo === "/home" ? "Home" : backLabel || "Back"}</Link>
    </header>{eyebrow && <p className="kicker">{eyebrow}</p>}</div>}
    <div className="page-heading"><div>
      {!backTo && <p className="kicker">{eyebrow}</p>}
      <h1 className={`admin-title${titleClassName ? ` ${titleClassName}` : ""}`}>{title}</h1>
    </div>{actions && <div className="page-heading-actions">{actions}</div>}</div>
    {description && <p className="page-description">{description}</p>}
  </div>;
}
