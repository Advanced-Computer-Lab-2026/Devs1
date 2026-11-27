import { Link, useNavigate } from "react-router-dom";

export default function HistoryBackLink({ to = "/home", className = "page-back-button", children, preferHistory = false }) {
  const navigate = useNavigate();
  const handleClick = (event) => {
    if (!preferHistory || event.defaultPrevented || event.button !== 0 ||
        event.metaKey || event.altKey || event.ctrlKey || event.shiftKey) return;
    const historyIndex = window.history.state?.idx;
    event.preventDefault();
    if (Number.isInteger(historyIndex) && historyIndex > 0) {
      navigate(-1);
    } else {
      navigate(to, { replace: true });
    }
  };

  return <Link className={className} to={to} onClick={handleClick}>{children}</Link>;
}
