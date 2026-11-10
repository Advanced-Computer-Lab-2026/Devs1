import { Link, useNavigate } from "react-router-dom";

export default function HistoryBackLink({ to = "/home", className = "page-back-button", directBack = false, children }) {
  const navigate = useNavigate();
  const handleClick = (event) => {
    if (directBack || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    const index = window.history.state?.idx;
    if (typeof index === "number" && index > 0) navigate(-1);
    else navigate(to);
  };
  return <Link className={className} to={to} onClick={handleClick}>{children}</Link>;
}
