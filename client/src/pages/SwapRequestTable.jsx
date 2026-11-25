import { SkeletonRows, SkeletonLine } from "../components/ContentSkeleton";
import { requestDestinations, requestFrom, requestStatus, requestStatusLabel, requestTerm } from "./swapRequestFormat";

function SubmissionTime({ value }) {
  const date = value ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) return "Not available";
  return <time dateTime={date.toISOString()}>
    {date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}
    <small>{date.toLocaleTimeString("en-GB", { hour: "numeric", minute: "2-digit", hour12: true })}</small>
  </time>;
}

export default function SwapRequestTable({ title, headingId, requests, emptyMessage, onOpen, selectedId, action, actionSide = "left", loading = false }) {
  const actionSlot = action && <div className={`advisor-plans-home-slot${actionSide === "right" ? " coordinator-filter-slot" : ""}`}>
    <div className={`advisor-plans-home-cutout${actionSide === "right" ? " coordinator-filter-cutout" : ""}`}>{action}</div>
  </div>;
  return <section className="admin-panel swap-request-table-panel" aria-labelledby={headingId}>
    <header className="advisor-plan-block-heading swap-request-panel-heading">
      {actionSide === "left" && actionSlot}
      <div className="swap-compare-cap swap-request-table-heading">
        <h2 className="panel-title" id={headingId}>{title}</h2>
        <span className="swap-request-count" aria-label={loading ? "Loading request count" : `${requests.length} requests`}>{loading ? <SkeletonLine width="12px" /> : requests.length}</span>
      </div>
      {actionSide === "right" && actionSlot}
    </header>
    <div className="swap-request-table-body">
    <p className="swap-request-table-hint">Select a request to view its details and schedule.</p>
    <div className="swap-request-table-scroll directory-scrollbar" tabIndex={0} role="region" aria-label={`${title} table`}>
      <table className="swap-requests-table" aria-labelledby={headingId} aria-busy={loading}>
        <colgroup>{[23, 24, 18, 16, 19].map((width, index) => <col key={index} style={{ width: `${width}%` }} />)}</colgroup>
        <thead><tr>{["From", "To", "Status", "Term", "Submitted"].map((label) => <th key={label} scope="col">{label}</th>)}</tr></thead>
        <tbody>
          {loading && <SkeletonRows columns={5} rows={3} />}
          {requests.map((request) => <tr key={request.requestId} data-request-id={request.requestId} tabIndex={0} className={`swap-request-row${selectedId === request.requestId ? " is-selected" : ""}`}
            aria-haspopup="dialog" aria-label={`View swap request from ${requestFrom(request)} to ${requestDestinations(request).join("; ")}`}
            onClick={(event) => onOpen(request, event.currentTarget)}
            onKeyDown={(event) => {
              if (event.target === event.currentTarget && ["Enter", " "].includes(event.key)) {
                event.preventDefault();
                onOpen(request, event.currentTarget);
              }
            }}>
            <td><strong>{requestFrom(request)}</strong></td>
            <td>{requestDestinations(request).map((label) => <span className="swap-request-destination" key={label}>{label}</span>)}</td>
            <td><span className="status-badge" data-status={requestStatus(request).toLowerCase()}>{requestStatusLabel(request)}</span></td>
            <td>{requestTerm(request)}</td>
            <td><SubmissionTime value={request.submittedAt} /></td>
          </tr>)}
          {!loading && !requests.length && <tr><td colSpan={5} className="swap-request-table-empty">{emptyMessage}</td></tr>}
        </tbody>
      </table>
    </div>
    </div>
  </section>;
}
