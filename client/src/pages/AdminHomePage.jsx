import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, NavLink } from "react-router-dom";
import DashboardNotifications from "./DashboardNotifications";
import ActivateUserModal from "./ActivateUserModal";
import { SkeletonLine } from "../components/ContentSkeleton";
import { getAcademicTerms } from "../api/academicTermApi";
import { listCourseOfferings } from "../api/courseOfferingApi";
import { getFinancialAdjustmentCounts } from "../api/financialRecordApi";
import { listScheduleActivities } from "../api/scheduleActivityApi";
import { formatTimestamp } from "../utils/dateFormat";
import { termLabel } from "./advisingFormat";
import "./adminHome.css";

/* ── SVG icon helper (matching the mockup's icon set) ────────────────────── */

const iconPaths = {
  chevron: <path d="m9 18 6-6-6-6" />,
  users: (
    <>
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M19 8v6M16 11h6" />
    </>
  ),
};

function Icon({ name, size = 18 }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {iconPaths[name]}
    </svg>
  );
}

const navigationGroups = [
  { label: "Academic", links: [
    { label: "Academic Terms", to: "/admin/terms" },
    { label: "Course Catalogue", to: "/courses" },
    { label: "Course Offerings", to: "/admin/course-offerings" },
  ] },
  { label: "Bachelor", links: [
    { label: "Bachelor Catalogue", to: "/admin/bachelor-projects" },
    { label: "Bachelor Offerings", to: "/admin/bachelor-offerings" },
  ] },
  { label: "Students", links: [
    { label: "Student Directory", to: "/admin/students" },
    { label: "Financial Records", to: "/financial-records" },
  ] },
];
const CAIRO_TIME = { timeZone: "Africa/Cairo" };
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

function OverviewMetric({ label, loading, comparisonMax, children }) {
  const hasComparison = comparisonMax !== undefined;
  return (
    <div className="admin-overview-metric" aria-busy={loading || undefined}>
      <dt>{label}</dt>
      <dd className={hasComparison ? "admin-overview-comparison" : undefined}>
        {loading ? <><SkeletonLine width="14ch" /><span className="skeleton-status" role="status">Loading {label.toLowerCase()}</span></>
          : children}
        {hasComparison && (loading || Number.isFinite(children)) ? (
          <div className="admin-overview-bar" aria-hidden="true">
            {loading ? <SkeletonLine width="100%" />
              : <div style={{ inlineSize: `${children / comparisonMax * 100}%` }} />}
          </div>
        ) : null}
      </dd>
    </div>
  );
}

function summarizeTerms(terms, now) {
  const current = terms.find((term) => Date.parse(term.termStartDate) <= now && Date.parse(term.termEndDate) >= now);
  const upcoming = terms.filter((term) => Date.parse(term.termStartDate) > now)
    .sort((first, second) => Date.parse(first.termStartDate) - Date.parse(second.termStartDate))[0];
  const nextDeadline = [current, upcoming].filter(Boolean).flatMap((term) => [
    { label: "Registration deadline", date: term.registrationEndDate, term },
    { label: "Advising deadline", date: term.advisingDeadline, term },
  ]).filter(({ date }) => Date.parse(date) >= now)
    .sort((first, second) => Date.parse(first.date) - Date.parse(second.date))[0];
  const term = upcoming || current;
  return {
    current, upcoming, nextDeadline,
    deadlineNeedsReview: Boolean(nextDeadline && Date.parse(nextDeadline.date) - now <= SEVEN_DAYS_MS),
    readiness: term ? {
      term,
      registration: term.registrationStartDate
        ? summarizeWindow(term.registrationStartDate, term.registrationEndDate, now)
        : "Dates need review",
      advising: summarizeWindow(term.advisingStartDate, term.advisingDeadline, now),
    } : null,
  };
}

function summarizeWindow(start, end, now) {
  if (!Number.isFinite(Date.parse(end))) return "Dates need review";
  if (Date.parse(end) < now) return "Closed";
  if (Date.parse(start) > now) return `Opens ${formatTimestamp(start, CAIRO_TIME)}`;
  return `Open until ${formatTimestamp(end, CAIRO_TIME)}`;
}

function countRecentActivity(activities, start, end) {
  const counts = { processed: 0, reopened: 0 };
  for (const activity of activities) {
    const occurredAt = Date.parse(activity.occurredAt);
    if (!(occurredAt >= start && occurredAt <= end)) continue;
    if (activity.action === "PROCESSED") counts.processed += 1;
    if (activity.action === "REOPENED") counts.reopened += 1;
  }
  return counts;
}

function AdminWorkList({ terms, offeringCounts }) {
  const termActions = [];
  if (terms && !terms.upcoming) termActions.push({
    title: "Set up the next academic term", detail: "No upcoming term is configured.",
    to: "/admin/terms", state: { termAction: { type: "create" } }, action: "Create term",
  });
  if (terms?.deadlineNeedsReview) {
    const { label, date, term } = terms.nextDeadline;
    termActions.push({
      title: `${label} · ${termLabel(term)}`, detail: formatTimestamp(date, CAIRO_TIME),
      to: "/admin/terms", state: { termAction: { type: "edit", termId: term._id } }, action: "Review dates",
    });
  }
  const offerings = offeringCounts?.review || [];
  const loading = terms === null ||
    Boolean((terms?.upcoming || terms?.current) && offeringCounts === null);
  const partial = terms === false || offeringCounts?.partial;
  const renderOffering = ({ id, courseDetails, curriculumWarnings, term }) => (
    <li className="admin-work-item" key={id}>
      <div><strong>{[courseDetails?.code, courseDetails?.name].filter(Boolean).join(" · ") || "Course offering"}</strong>
        <small>{termLabel(term)} · {curriculumWarnings?.[0] || "Review before publishing"}</small></div>
      <Link to={`/admin/course-offerings/${encodeURIComponent(id)}/edit`}
        aria-label={courseDetails?.code ? `${curriculumWarnings?.length ? "Review slots" : "Review publication"} for ${courseDetails.code}` : undefined}>
        {curriculumWarnings?.length ? "Review slots" : "Review publication"}
      </Link>
    </li>
  );
  return (
    <div className="admin-work-list" aria-busy={loading}>
      {termActions.length || offerings.length ? (
        <ul>
          {termActions.map(({ title, detail, to, state, action }) => <li className="admin-work-item" key={title}>
            <div><strong>{title}</strong><small>{detail}</small></div>
            <Link to={to} state={state}>{action}</Link>
          </li>)}
          {offerings.slice(0, 3).map(renderOffering)}
        </ul>
      ) : !loading && !partial ? <p>No items need review right now.</p> : null}
      {offerings.length > 3 ? <details className="admin-work-more">
        <summary>Show {offerings.length - 3} more course offerings</summary>
        <ul>{offerings.slice(3).map(renderOffering)}</ul>
      </details> : null}
      {loading ? <div role="status" className="admin-work-loading"><SkeletonLine width="100%" />
        <span className="skeleton-status">Loading items that need attention</span></div> : null}
      {partial ? <p role="status">Some items could not be loaded. See the overview below for availability.</p> : null}
    </div>
  );
}

/* ── Main admin dashboard ────────────────────────────────────────────────── */

export default function AdminHomePage({ user, onLogout, loggingOut }) {
  const [activatingUser, setActivatingUser] = useState(false);
  const [terms, setTerms] = useState(null);
  const [offeringCounts, setOfferingCounts] = useState(null);
  const [financialCounts, setFinancialCounts] = useState(null);
  const [scheduleActivity, setScheduleActivity] = useState(null);
  const dashboardRef = useRef(null);
  const navigationRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    const now = Date.now();
    const activityStart = now - SEVEN_DAYS_MS;
    getAcademicTerms().then(async ({ data }) => {
      if (cancelled) return;
      const overview = summarizeTerms(data.terms || [], now);
      setTerms(overview);
      const termsToCheck = [overview.current, overview.upcoming].filter(Boolean);
      if (!termsToCheck.length) return;
      const results = await Promise.allSettled(termsToCheck.map(async (term) => {
        const { data: result } = await listCourseOfferings({ academicTerm: term._id });
        return result.offerings.map((offering) => ({ ...offering, term }));
      }));
      if (cancelled) return;
      const focus = results.at(-1);
      const allOfferings = results.flatMap((result) => result.status === "fulfilled" ? result.value : []);
      const hasWarnings = (offering) => offering.curriculumWarnings?.length > 0;
      const unpublished = (offering) => offering.publicationStatus !== "PUBLISHED";
      setOfferingCounts({
        unpublished: focus.status === "fulfilled" ? focus.value.filter(unpublished).length : null,
        needsReview: focus.status === "fulfilled" ? focus.value.filter(hasWarnings).length : null,
        partial: results.some((result) => result.status === "rejected"),
        review: [
          ...allOfferings.filter(hasWarnings),
          ...allOfferings.filter((offering) => unpublished(offering) && !hasWarnings(offering)),
        ],
      });
    }).catch(() => { if (!cancelled) setTerms(false); });
    getFinancialAdjustmentCounts().then(({ data }) => {
      if (!cancelled) setFinancialCounts(data);
    }).catch(() => { if (!cancelled) setFinancialCounts(false); });
    listScheduleActivities({
      from: new Date(activityStart).toISOString().slice(0, 10),
      to: new Date(now).toISOString().slice(0, 10),
    }).then(({ data }) => {
      if (!cancelled) setScheduleActivity(countRecentActivity(data.activities, activityStart, now));
    }).catch(() => { if (!cancelled) setScheduleActivity(false); });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    const navigation = navigationRef.current;
    const closeOutsideMenu = (event) => {
      const openMenu = navigation.querySelector("details[open]");
      if (openMenu && !openMenu.contains(event.target)) openMenu.open = false;
    };
    const closeOnEscape = (event) => {
      if (event.key !== "Escape") return;
      const openMenu = navigation.querySelector("details[open]");
      if (!openMenu) return;
      event.stopPropagation();
      openMenu.open = false;
      openMenu.querySelector("summary").focus();
    };

    document.addEventListener("pointerdown", closeOutsideMenu);
    document.addEventListener("focusin", closeOutsideMenu);
    navigation.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOutsideMenu);
      document.removeEventListener("focusin", closeOutsideMenu);
      navigation.removeEventListener("keydown", closeOnEscape);
    };
  }, []);

  useLayoutEffect(() => {
    const dashboard = dashboardRef.current;
    const navigation = navigationRef.current;
    const matchNavigationHeight = () => {
      dashboard.style.setProperty("--dashboard-control-height", `${navigation.getBoundingClientRect().height}px`);
    };

    matchNavigationHeight();
    const observer = new ResizeObserver(matchNavigationHeight);
    observer.observe(navigation, { box: "border-box" });
    return () => observer.disconnect();
  }, []);

  const firstName = user?.fullName?.split(" ")[0] || "Admin";
  const offeringTerm = terms?.upcoming || terms?.current;
  const deadline = terms?.nextDeadline;
  const readiness = terms?.readiness;
  const loadingOfferings = terms === null || Boolean(offeringTerm && offeringCounts === null);
  const financialMax = Math.max(1, financialCounts?.refunds ?? 0, financialCounts?.deferredCancellations ?? 0);
  const activityMax = Math.max(1, scheduleActivity?.processed ?? 0, scheduleActivity?.reopened ?? 0);
  const initials =
    user?.fullName
      ?.split(" ")
      .map((n) => n[0])
      .join("")
      .slice(0, 2)
      .toUpperCase() || "AD";

  return (
    <div className="admin-home-page page">
      <main className="dashboard-shell" ref={dashboardRef}>
        <section className="greeting-card">
          <div className="greeting-container">
            <div className="greeting-top-row">
              <div className="greeting-notch-wrapper">
                <div className="padder-greeting">
                  <div className="greeting-notch">
                    <span>Welcome back,</span>
                    <strong>{firstName}</strong>
                  </div>
                </div>
              </div>
              <div className="greeting-empty" aria-hidden="true" />
            </div>
            <section className="admin-action-group greeting-body admin-term-overview" aria-labelledby="admin-term-overview">
              <h2 id="admin-term-overview">Term overview</h2>
              <dl>
                <div><dt>Current term</dt><dd>{terms === null ? <SkeletonLine width="15ch" />
                  : terms === false ? "Unavailable" : termLabel(terms.current) || "No term in progress"}</dd></div>
                <div><dt>Next term</dt><dd>{terms === null ? <SkeletonLine width="15ch" />
                  : terms === false ? "Unavailable" : termLabel(terms.upcoming) || "No upcoming term configured"}</dd></div>
              </dl>
              <section className="admin-term-readiness" aria-labelledby="admin-term-readiness">
                <h3 id="admin-term-readiness">Term readiness</h3>
                {readiness ? <p>{termLabel(readiness.term)}</p> : null}
                <dl>
                  <OverviewMetric label="Registration" loading={terms === null}>
                    {terms === false ? "Unavailable" : readiness?.registration || "No term configured"}
                  </OverviewMetric>
                  <OverviewMetric label="Advising" loading={terms === null}>
                    {terms === false ? "Unavailable" : readiness?.advising || "No term configured"}
                  </OverviewMetric>
                </dl>
              </section>
            </section>
            <div className="admin-account-actions">
              <button type="button" className="admin-account-control" onClick={() => setActivatingUser(true)}>
                <Icon name="users" size={16} />
                <span>Activate / deactivate user</span>
              </button>
            </div>
          </div>
        </section>

        <section className="assessment-panel panel">
          <div className="assessment-top-row">
            <div className="empty-space-assessment-left" aria-hidden="true" />
            <div className="assessment-notch-wrapper">
              <div className="padder-assessment">
                <nav className="view-switcher" aria-label="Admin pages" ref={navigationRef}>
                  <NavLink className="admin-nav-item" to="/home" end>Home</NavLink>
                  {navigationGroups.map(({ label, links }) => (
                    <details className="admin-nav-group" key={label} name="admin-navigation">
                      <summary className="admin-nav-item">
                        {label}
                        <Icon name="chevron" size={12} />
                      </summary>
                      <ul className="admin-nav-dropdown">
                        {links.map(({ label: linkLabel, to }) => (
                          <li key={to}><Link to={to}>{linkLabel}</Link></li>
                        ))}
                      </ul>
                    </details>
                  ))}
                  <NavLink className="admin-nav-item" to="/admin/schedule-history">Schedule History</NavLink>
                </nav>
              </div>
            </div>
            <div className="empty-space-assessment-right" aria-hidden="true" />
          </div>
          <section className="admin-action-group admin-attention-summary" aria-labelledby="admin-needs-attention">
            <h2 id="admin-needs-attention">Needs attention</h2>
            <AdminWorkList terms={terms} offeringCounts={offeringCounts} />
            <h3 className="admin-overview-heading">Overview</h3>
            <dl>
              <OverviewMetric label="Next registration or advising deadline" loading={terms === null}>
                {terms === false ? "Unavailable"
                  : deadline ? <>
                    <time dateTime={deadline.date}>{formatTimestamp(deadline.date, CAIRO_TIME)}</time>
                    <span>{deadline.label} · {termLabel(deadline.term)}</span>
                  </> : terms?.upcoming ? "No upcoming deadlines" : "No upcoming term configured"}
              </OverviewMetric>
              <OverviewMetric label="Unpublished course offerings" loading={loadingOfferings}>
                {terms === false || (offeringTerm && offeringCounts?.unpublished === null) ? "Unavailable"
                  : offeringTerm ? <>{offeringCounts?.unpublished}<span>{termLabel(offeringTerm)}</span></> : "No current or upcoming term configured"}
              </OverviewMetric>
              <OverviewMetric label="Course offerings with validation warnings" loading={loadingOfferings}>
                {terms === false || (offeringTerm && offeringCounts?.needsReview === null) ? "Unavailable"
                  : offeringTerm ? <>{offeringCounts?.needsReview}<span>{termLabel(offeringTerm)}</span></> : "No term configured"}
              </OverviewMetric>
            </dl>
            <section className="admin-schedule-activity" aria-labelledby="admin-schedule-activity">
              <h3 id="admin-schedule-activity">Schedule activity · Last 7 days</h3>
              <dl>
                <OverviewMetric label="Processed" loading={scheduleActivity === null} comparisonMax={activityMax}>
                  {scheduleActivity === false ? "Unavailable" : scheduleActivity?.processed}
                </OverviewMetric>
                <OverviewMetric label="Reopened" loading={scheduleActivity === null} comparisonMax={activityMax}>
                  {scheduleActivity === false ? "Unavailable" : scheduleActivity?.reopened}
                </OverviewMetric>
              </dl>
            </section>
            <section className="admin-dashboard-comparison" aria-labelledby="admin-payment-review">
              <h3 id="admin-payment-review">Payment records that need review</h3>
              <dl>
                <OverviewMetric label="Refunds" loading={financialCounts === null} comparisonMax={financialMax}>
                  {financialCounts === false ? "Unavailable" : financialCounts?.refunds}
                </OverviewMetric>
                <OverviewMetric label="Deferred-charge cancellations" loading={financialCounts === null} comparisonMax={financialMax}>
                  {financialCounts === false ? "Unavailable" : financialCounts?.deferredCancellations}
                </OverviewMetric>
              </dl>
            </section>
          </section>
        </section>

        <DashboardNotifications
          initials={initials}
          skeletonCards={6}
          onLogout={onLogout}
          loggingOut={loggingOut}
        />

      </main>
      {activatingUser && <ActivateUserModal onClose={() => setActivatingUser(false)} />}

    </div>
  );
}
