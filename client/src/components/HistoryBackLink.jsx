import { Link, useNavigate } from "react-router-dom";

export default function HistoryBackLink({ to = "/home", className = "page-back-button", children, backToPrevious = false }) {
  const navigate = useNavigate();

  const handleClick = (event) => {
    if (!backToPrevious || event.defaultPrevented || event.button !== 0 ||
        event.metaKey || event.altKey || event.ctrlKey || event.shiftKey) return;
    const historyIndex = window.history.state?.idx;
    if (!Number.isInteger(historyIndex) || historyIndex <= 0) return;
    event.preventDefault();
    navigate(-1);
  };

  return <Link className={className} to={to} onClick={handleClick}>{children}</Link>;
}
