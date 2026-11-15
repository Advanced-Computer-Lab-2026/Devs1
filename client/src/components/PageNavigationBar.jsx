import { Link } from "react-router-dom";
import BrandMark from "./BrandMark";
import HistoryBackLink from "./HistoryBackLink";

export default function PageNavigationBar() {
  return (
    <header className="standalone-page-nav">
      <HistoryBackLink to="/home" className="page-back-button">
        <span aria-hidden="true">←</span>Back
      </HistoryBackLink>
      <Link className="home-brand" to="/home" aria-label="Home">
        <BrandMark />
        <span>University Schedule<br /><strong>Management System</strong></span>
      </Link>
    </header>
  );
}
