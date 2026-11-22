import { Link } from "react-router-dom";

export default function HistoryBackLink({ to = "/home", className = "page-back-button", children }) {
  return <Link className={className} to={to}>{children}</Link>;
}
