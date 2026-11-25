import ContentSkeleton from "../components/ContentSkeleton";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { getMyExtraHoursRequestHistory } from "../api/advisingApi";
import { getApiErrorMessage } from "../api/authApi";
import AdvisingDirectoryLayout from "./AdvisingDirectoryLayout";
import ExtraHoursRequestDetails from "./ExtraHoursRequestDetails";
import { formatDateTime, seasonLabel } from "./advisingFormat";
import "./courseOfferingDirectory.css";
import "./directoryScrollbar.css";
import "./extraHoursRequestDirectory.css";

const termLabel = (term) => term ? `${seasonLabel(term.season)} ${term.academicYear}` : "Term unavailable";
const money = (amount) => `EGP ${Number(amount || 0).toLocaleString("en-US")}`;

// The choice endpoint contains only open, approved requests. Keep those
// actionable even when history is temporarily unavailable or still updating.
const choiceSummary = (request) => ({
  ...request,
  requestStatus: "OPEN",
  requestStatusLabel: "Open",
  decision: { status: "APPROVED", label: "Approved", actorRole: "COORDINATOR", date: request.decidedAt, note: request.decisionNote },
  settlement: { status: request.settlementStatus, label: request.settlementStatus === "AWAITING_PAYMENT_CHOICE" ? "Awaiting Payment Choice" : request.settlementStatus?.toLowerCase().replaceAll("_", " ") },
  statusHistory: [],
});

function RequestDialog({ request, onClose, busy, children, overlay, onCloseOverlay }) {
  const dialogRef = useRef(null);
  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    const previousFocus = document.activeElement;
    dialog.showModal();
    return () => {
      dialog.close();
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, []);

  return (
    <dialog ref={dialogRef} className="extra-hours-request-dialog directory-scrollbar" aria-labelledby="extra-hours-request-dialog-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) { if (overlay) onCloseOverlay(); else onClose(); }
      }}
      onClick={(event) => {
        if (event.target !== event.currentTarget || busy || overlay) return;
        const bounds = event.currentTarget.getBoundingClientRect();
        if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) onClose();
      }}>
      <header className="extra-hours-request-dialog-header">
        <div>
          <h2 id="extra-hours-request-dialog-title">Extra-hours request details</h2>
          <p className="section-meta">{termLabel(request.academicTerm)}</p>
        </div>
        <button className="secondary-button" type="button" onClick={onClose} disabled={busy}>Close details</button>
      </header>
      <div className="extra-hours-request-dialog-body">{children}</div>
      {overlay}
    </dialog>
  );
}

export default function ExtraHoursRequestDirectory({ actionableRequests, choicesLoading, choiceMessage, refreshVersion, feedback, busy, renderSettlement, paymentOverlay, onClosePayment }) {
  const [requests, setRequests] = useState([]);
  const [loadingRequest, setLoading] = useState(true);
  const [loadedVersion, setLoadedVersion] = useState(null);
  const loading = loadingRequest || loadedVersion !== refreshVersion;
  const [message, setMessage] = useState("");
  const [reload, setReload] = useState(0);
  const [selectedId, setSelectedId] = useState(null);
  const [pageSize, setPageSize] = useState(10);
  const [page, setPage] = useState(1);
  const scrollRef = useRef(null);

  useEffect(() => {
    let active = true;
    getMyExtraHoursRequestHistory()
      .then(({ data }) => { if (active) { setRequests(data.requests || []); setMessage(""); } })
      .catch((error) => { if (active) setMessage(getApiErrorMessage(error, "Unable to load extra-hours request history.")); })
      .finally(() => { if (active) { setLoading(false); setLoadedVersion(refreshVersion); } });
    return () => { active = false; };
  }, [refreshVersion, reload]);

  const knownIds = new Set(requests.map((request) => request.requestId));
  const rows = [...actionableRequests.filter((request) => !knownIds.has(request.requestId)).map(choiceSummary), ...requests];
  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const firstIndex = (currentPage - 1) * pageSize;
  const visibleRows = rows.slice(firstIndex, firstIndex + pageSize);
  const selected = rows.find((request) => request.requestId === selectedId);
  const pageTo = (next) => { setPage(next); scrollRef.current?.scrollTo({ top: 0, left: 0 }); };
  const renderFeedback = () => feedback ? <p className="feedback feedback-error" role="alert">{feedback.text}</p> : null;

  return (
    <div className="course-offering-directory extra-hours-request-directory">
      <AdvisingDirectoryLayout title="Extra-hours requests" busy={loading || choicesLoading}
        headerStudentCount={loading ? "Loading…" : `${rows.length} request${rows.length === 1 ? "" : "s"}`}
        filterAdjacentAction={<Link className="page-back-button extra-hours-teal-action" to="/my/payment-history">Payment history</Link>}>
        {choiceMessage && <p className="offering-directory-feedback is-error" role="alert">{choiceMessage}</p>}
        {message && <p className="offering-directory-feedback is-error" role="alert">{message}
          <button className="advisor-plan-action" type="button" onClick={() => { setLoading(true); setReload((value) => value + 1); }}>Retry</button>
        </p>}
        {!selected && renderFeedback()}
        {loading && <ContentSkeleton variant="table" tableClassName="advisor-plans-table advisor-directory-table offering-directory-table extra-hours-request-table" tableWrapClassName="advisor-plans-table-wrap directory-scrollbar" columns={["Academic term", "Submitted", "Courses", "Hours", "Total cost", "Decision", "Settlement", "Receipt"]} refreshing={rows.length > 0} label="Loading extra-hours requests…" />}
        {choicesLoading && !loading && <p className="admin-hint loading-indicator" role="status">Refreshing payment options...</p>}
        {!loading && !message && rows.length === 0 && <p className="admin-hint">No extra-hours requests have been submitted.</p>}
        {rows.length > 0 && <>
          <div ref={scrollRef} className="advisor-plans-table-wrap directory-scrollbar" role="group" aria-label="Extra-hours requests table" tabIndex={0}>
            <table className="advisor-plans-table advisor-directory-table offering-directory-table extra-hours-request-table" aria-labelledby="advisor-directory-heading">
              <thead><tr>{["Academic term", "Submitted", "Courses", "Hours", "Total cost", "Decision", "Settlement", "Receipt"].map((label) => <th scope="col" key={label}>{label}</th>)}</tr></thead>
              <tbody>
                {visibleRows.map((request) => <tr className="offering-directory-row" key={request.requestId} data-request-id={request.requestId}
                  tabIndex={0} aria-label={`View extra-hours request for ${termLabel(request.academicTerm)}`}
                  onClick={(event) => { if (!event.target.closest("button, a")) setSelectedId(request.requestId); }}
                  onKeyDown={(event) => {
                    if (event.target === event.currentTarget && ["Enter", " "].includes(event.key)) { event.preventDefault(); setSelectedId(request.requestId); }
                  }}>
                  <td><span className="cell-primary">{termLabel(request.academicTerm)}</span></td>
                  <td>{request.submittedAt ? formatDateTime(request.submittedAt) : "Date unavailable"}</td>
                  <td>{request.requestedItems?.length ? request.requestedItems.map((item) => item.code).join(", ") : "No courses listed"}</td>
                  <td>{request.totalRequestedHours}</td>
                  <td>{money(request.totalCost)}</td>
                  <td>{request.requestStatus === "WITHDRAWN" ? request.requestStatusLabel : request.decision.label}</td>
                  <td><span className={`status-badge status-${request.settlement.status?.toLowerCase() || "none"}`}>{request.settlement.label}</span></td>
                  <td className="cell-action">
                    {request.receiptType ? (
                      <Link className="advisor-plan-action extra-hours-receipt-action"
                        to={`/my/extra-hours-requests/${encodeURIComponent(request.requestId)}/receipt`}
                        title={request.receiptType === "PAYMENT_RECEIPT" ? undefined : "View deferred-payment confirmation"}>
                        {request.receiptType === "PAYMENT_RECEIPT" ? "Payment receipt" : "Confirmation"}
                      </Link>
                    ) : <span className="cell-muted">Not available</span>}
                  </td>
                </tr>)}
                <tr className="advisor-plans-grid-fill" aria-hidden="true">{Array.from({ length: 8 }, (_, index) => <td key={index} />)}</tr>
              </tbody>
            </table>
          </div>
          <nav className="offering-pagination" aria-label="Extra-hours request pages">
            <label className="offering-page-size">Rows per page
              <select className="page-back-button" value={pageSize} onChange={(event) => { setPageSize(Number(event.target.value)); pageTo(1); }}>
                {[10, 25, 50].map((size) => <option key={size} value={size}>{size}</option>)}
              </select>
            </label>
            <span className="offering-page-range" role="status">{firstIndex + 1}–{Math.min(firstIndex + pageSize, rows.length)} of {rows.length} requests</span>
            <div className="offering-page-controls">
              <button className="page-back-button" type="button" disabled={currentPage === 1} onClick={() => pageTo(currentPage - 1)}>Previous</button>
              <span>Page {currentPage} of {totalPages}</span>
              <button className="page-back-button" type="button" disabled={currentPage === totalPages} onClick={() => pageTo(currentPage + 1)}>Next</button>
            </div>
          </nav>
        </>}
        {selected && <RequestDialog request={selected} onClose={() => setSelectedId(null)} busy={busy} overlay={paymentOverlay} onCloseOverlay={onClosePayment}>
          {renderFeedback()}
          <ExtraHoursRequestDetails request={selected} />
          {renderSettlement(selected.requestId)}
        </RequestDialog>}
      </AdvisingDirectoryLayout>
    </div>
  );
}
