import { Link, useNavigate } from "react-router-dom";

export default function HistoryBackLink({ to = "/home", className = "page-back-button", children, preferHistory = false }) {
  const navigate = useNavigate();
  const handleClick = (event) => {
    if (!preferHistory) return;

    event.preventDefault();
    if (window.history.state?.idx > 0) {
      navigate(-1);
    } else {
      navigate(to);
    }
  };

  return <Link className={className} to={to} onClick={handleClick}>{children}</Link>;
}
