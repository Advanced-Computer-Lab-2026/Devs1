import { useEffect, useState } from "react";
import { getMyExitExamRequests } from "../api/exitExamRequestApi";
import { getApiErrorMessage } from "../api/authApi";
import { useAuth } from "../context/useAuth";
import AppPageShell from "./AppPageShell";
import { formatDateTime } from "./advisingFormat";
import "./exitExamRequests.css";

const PAGE_SIZE = 10;
const STATUS_LABELS = { PENDING: "Pending", APPROVED: "Approved", REJECTED: "Rejected" };
const validDate = (value) => value === null || (typeof value === "string" && Number.isFinite(new Date(value).getTime()));
const validRequest = (request) => request && typeof request.id === "string" &&
  (request.status === null || (typeof request.status === "string" && Object.hasOwn(STATUS_LABELS, request.status))) &&
  typeof request.responseNote === "string" && validDate(request.submittedAt) && validDate(request.decidedAt) &&
  (request.course === null || (request.course && typeof request.course.id === "string" &&
    typeof request.course.code === "string" && typeof request.course.name === "string"));
const validPage = (data, page) => Array.isArray(data?.requests) && data.requests.length <= PAGE_SIZE &&
  data.requests.every(validRequest) && data.pagination?.page === page && data.pagination.limit === PAGE_SIZE &&
  Number.isSafeInteger(data.pagination.total) && data.pagination.total >= 0 &&
  data.pagination.totalPages === Math.ceil(data.pagination.total / PAGE_SIZE) &&
  // Requirement 115: inconsistent pages must not hide submitted requests or
  // display duplicate records after concurrent changes.
  data.requests.length === Math.min(PAGE_SIZE, Math.max(0, data.pagination.total - (page - 1) * PAGE_SIZE)) &&
  new Set(data.requests.map((request) => request.id)).size === data.requests.length;

// Requirement 115: isolate each account's reads and discard late page/account
// responses so another student's request history cannot replace the current view.
export default function ExitExamRequestsPage() {
  const { user } = useAuth();
  return <ExitExamRequests key={`${user?.id || user?._id || ""}:${user?.role || ""}`} />;
}

function ExitExamRequests() {
  const [page, setPage] = useState(1);
  const [attempt, setAttempt] = useState(0);
  const [view, setView] = useState(null);

  useEffect(() => {
    let cancelled = false;
    const invalidResponse = new Error("Invalid exit-exam request response.");
    getMyExitExamRequests(page, PAGE_SIZE)
      .then((response) => {
        if (cancelled) return;
        if (!validPage(response.data, page)) throw invalidResponse;
        const lastPage = Math.max(1, response.data.pagination.totalPages);
        if (page > lastPage) {
          setAttempt((value) => value + 1);
          setPage(lastPage);
          return;
        }
        setView({ page, attempt, data: response.data, message: "" });
      })
      .catch((error) => {
        const fallback = "Unable to load your exit-exam requests.";
        const message = error === invalidResponse ? fallback : getApiErrorMessage(error, fallback);
        if (!cancelled) setView({ page, attempt, data: null,
          message: typeof message === "string" ? message : fallback });
      });
    return () => { cancelled = true; };
  }, [page, attempt]);

  const current = view?.page === page && view.attempt === attempt ? view : null;
  const loading = !current;
  const data = current?.data;
  const pagination = data?.pagination || (loading ? view?.data?.pagination : null);
  const refresh = () => setAttempt((value) => value + 1);

  return (
    <div className="exit-exam-requests-page">
      <AppPageShell eyebrow="ADVISING STUDENT" title="My exit-exam requests"
        description="Track exit-exam requests submitted for you and read the Coordinator's response."
        backTo="/home" backLabel="Home" wide
        actions={<button className="secondary-button" type="button" onClick={refresh} disabled={loading}>Refresh requests</button>}>
        <section className="exit-exam-requests-list" aria-label="Exit-exam requests" aria-busy={loading}>
          {loading ? <p className="admin-hint loading-indicator" role="status">Loading exit-exam requests...</p> : null}
          {current?.message ? (
            <div className="exit-exam-message" role="alert">
              <p>{current.message}</p>
              <button className="secondary-button" type="button" onClick={refresh}>Try again</button>
            </div>
          ) : null}
          {data ? (
            <>
              <div className="panel-header exit-exam-requests-heading">
                <h2 className="panel-title">Exit-exam requests</h2>
                <span className="section-meta">{data.pagination.total} requests · Newest first</span>
              </div>
              {data.requests.length === 0 ? (
                <section className="admin-panel">
                  <p className="admin-hint">No exit-exam requests have been submitted for you yet.</p>
                </section>
              ) : data.requests.map((request) => (
                <article className="admin-panel exit-exam-request" key={request.id} aria-labelledby={`exit-exam-${request.id}`}>
                  <div className="panel-header">
                    <div>
                      <h3 className="panel-title" id={`exit-exam-${request.id}`}>{request.course?.code || "Course unavailable"}</h3>
                      {request.course ? <p className="admin-hint">{request.course.name}</p> : (
                        <p className="admin-hint">The course details are unavailable. Contact your advising team for help.</p>
                      )}
                    </div>
                    <span className="exit-exam-status" data-status={request.status || "UNAVAILABLE"}>
                      {STATUS_LABELS[request.status] || "Status unavailable"}
                    </span>
                  </div>
                  <dl className="exit-exam-dates">
                    <div><dt>Submitted</dt><dd>{request.submittedAt ? formatDateTime(request.submittedAt) : "Unavailable"}</dd></div>
                    <div><dt>Decision date</dt><dd>{request.decidedAt ? formatDateTime(request.decidedAt) :
                      request.status === "PENDING" ? "Awaiting Coordinator decision" : "Unavailable"}</dd></div>
                  </dl>
                  <div className="exit-exam-response">
                    <h4 className="detail-label">Coordinator response</h4>
                    <p>{request.responseNote.trim() ? request.responseNote : (request.status === "PENDING" ? "No Coordinator response yet." : "No Coordinator response recorded.")}</p>
                  </div>
                </article>
              ))}
            </>
          ) : null}
          {pagination?.totalPages > 1 ? (
            <nav className="exit-exam-pagination" aria-label="Exit-exam request pages" aria-busy={loading}>
              <button className="secondary-button" type="button" onClick={() => setPage(page - 1)} disabled={loading || page <= 1}>Previous</button>
              <span className="admin-hint">Page {page} of {pagination.totalPages}</span>
              <button className="secondary-button" type="button" onClick={() => setPage(page + 1)} disabled={loading || page >= pagination.totalPages}>Next</button>
            </nav>
          ) : null}
        </section>
      </AppPageShell>
    </div>
  );
}
