import StudentDataSkeleton from "../components/StudentDataSkeleton";
import DirectoryPagination from "../components/DirectoryPagination";
import { useEffect, useRef, useState } from "react";
import { getMyExitExamRequests } from "../api/exitExamRequestApi";
import { getApiErrorMessage } from "../api/authApi";
import { formatDateTime } from "./advisingFormat";
import "./exitExamRequests.css";

const STATUS_LABELS = { PENDING: "Pending", APPROVED: "Approved", REJECTED: "Rejected" };
const validDate = (value) => value === null || (typeof value === "string" && Number.isFinite(new Date(value).getTime()));
const validRequest = (request) => request && typeof request.id === "string" &&
  (request.status === null || (typeof request.status === "string" && Object.hasOwn(STATUS_LABELS, request.status))) &&
  typeof request.responseNote === "string" && validDate(request.submittedAt) && validDate(request.decidedAt) &&
  (request.course === null || (request.course && typeof request.course.id === "string" &&
    typeof request.course.code === "string" && typeof request.course.name === "string"));
const validPage = (data, page, pageSize) => Array.isArray(data?.requests) && data.requests.length <= pageSize &&
  data.requests.every(validRequest) && data.pagination?.page === page && data.pagination.limit === pageSize &&
  Number.isSafeInteger(data.pagination.total) && data.pagination.total >= 0 &&
  data.pagination.totalPages === Math.ceil(data.pagination.total / pageSize) &&
  // Requirement 115: inconsistent pages must not hide submitted requests or
  // display duplicate records after concurrent changes.
  data.requests.length === Math.min(pageSize, Math.max(0, data.pagination.total - (page - 1) * pageSize)) &&
  new Set(data.requests.map((request) => request.id)).size === data.requests.length;

const responseLabel = (request) => request.responseNote.trim() ? request.responseNote : (request.status === "PENDING"
  ? "No Coordinator response yet." : "No Coordinator response recorded.");
const decisionDate = (request) => request.decidedAt ? formatDateTime(request.decidedAt)
  : request.status === "PENDING" ? "Awaiting Coordinator decision" : "Unavailable";

export default function StudentExitExamRequestsPanel({ refreshVersion, onLoadingChange, headerTrailing }) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [attempt, setAttempt] = useState(0);
  const [view, setView] = useState(null);
  const scrollRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    const invalidResponse = new Error("Invalid exit-exam request response.");
    getMyExitExamRequests(page, pageSize)
      .then((response) => {
        if (cancelled) return;
        if (!validPage(response.data, page, pageSize)) throw invalidResponse;
        const lastPage = Math.max(1, response.data.pagination.totalPages);
        if (page > lastPage) {
          setAttempt((value) => value + 1);
          setPage(lastPage);
          return;
        }
        setView({ page, pageSize, attempt, refreshVersion, data: response.data, message: "" });
      })
      .catch((error) => {
        const fallback = "Unable to load your exit-exam requests.";
        const message = error === invalidResponse ? fallback : getApiErrorMessage(error, fallback);
        if (!cancelled) setView({ page, pageSize, attempt, refreshVersion, data: null,
          message: typeof message === "string" ? message : fallback });
      });
    return () => { cancelled = true; };
  }, [page, pageSize, attempt, refreshVersion]);

  const current = view?.page === page && view.pageSize === pageSize && view.attempt === attempt && view.refreshVersion === refreshVersion ? view : null;
  const loading = !current;
  useEffect(() => { onLoadingChange(loading); }, [loading, onLoadingChange]);
  const data = current?.data || (loading ? view?.data : null);
  const pagination = data?.pagination || (loading ? view?.data?.pagination : null);
  const refresh = () => setAttempt((value) => value + 1);

  const pageTo = (nextPage) => { setPage(nextPage); scrollRef.current?.scrollTo({ top: 0 }); };
  return (
    <section className="student-academic-column student-exit-exam-column" aria-labelledby="student-exit-exam-heading" aria-busy={loading}>
      <header className="student-academic-column-header">
        <div className="student-academic-column-heading"><h2 id="student-exit-exam-heading">Exit exam</h2><p>{loading ? "Loading..." : `${data?.pagination.total ?? 0} requests`}</p></div>
        {headerTrailing}
      </header>
      <div ref={scrollRef} className="student-academic-column-body directory-scrollbar" role="region" aria-label="Exit-exam requests" tabIndex={0}>
        {loading && <StudentDataSkeleton kind="exit-requests" refreshing={Boolean(data)} label="Loading exit-exam requests..." />}
        {current?.message && <div className="student-academic-message" role="alert"><p>{current.message}</p><button className="student-academic-refresh action-text-button" type="button" onClick={refresh}>Try again</button></div>}
        {data?.requests.length === 0 && <p className="student-academic-empty">No exit-exam requests have been submitted for you yet.</p>}
        {data?.requests.map((request) => <article key={request.id} data-request-id={request.id} className="student-exit-exam-card" aria-labelledby={`exit-exam-${request.id}`}>
          <div className="student-exit-exam-card-heading">
            <div><h3 id={`exit-exam-${request.id}`}>{request.course?.code || "Course unavailable"}</h3><p>{request.course?.name || "The course details are unavailable. Contact your advising team for help."}</p></div>
            <span className="exit-exam-status" data-status={request.status || "UNAVAILABLE"}>{STATUS_LABELS[request.status] || "Status unavailable"}</span>
          </div>
          <dl className="student-exit-exam-dates">
            <div><dt>Submitted</dt><dd>{request.submittedAt ? formatDateTime(request.submittedAt) : "Unavailable"}</dd></div>
            <div><dt>Decision date</dt><dd>{decisionDate(request)}</dd></div>
          </dl>
          <section className="student-exit-exam-response" aria-label="Coordinator response"><h4>Coordinator response</h4><p>{responseLabel(request)}</p></section>
        </article>)}
      </div>
      {pagination?.total > 0 && <DirectoryPagination label="Exit-exam request pages" noun="requests" busy={loading} pagination={{
        page, pageSize, totalPages: Math.max(1, pagination.totalPages), total: pagination.total,
        firstIndex: (page - 1) * pageSize, pageTo,
        changePageSize: (size) => { setPageSize(size); pageTo(1); },
      }} />}
    </section>
  );
}
