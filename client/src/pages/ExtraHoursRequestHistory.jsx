import StudentDataSkeleton from "../components/StudentDataSkeleton";
import { SkeletonLine } from "../components/ContentSkeleton";
import { useEffect, useState } from "react";
import {
  getAdvisingStudentExtraHoursRequestHistory,
  getMyExtraHoursRequestHistory,
  withdrawExtraHoursRequest,
} from "../api/advisingApi";
import { getApiErrorMessage } from "../api/authApi";
import { operationToast } from "../utils/operationToast";
import ExtraHoursRequestDetails from "./ExtraHoursRequestDetails";
import "./extraHoursRequestHistory.css";

export default function ExtraHoursRequestHistory({ studentId, canWithdraw = false }) {
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [actionMessage, setActionMessage] = useState(null);
  const [withdrawingId, setWithdrawingId] = useState("");
  const [attempt, setAttempt] = useState(0);
  const studentView = !studentId;

  useEffect(() => {
    let cancelled = false;
    const load = studentView
      ? getMyExtraHoursRequestHistory
      : () => getAdvisingStudentExtraHoursRequestHistory(studentId);
    load()
      .then((response) => {
        if (!cancelled) {
          setRequests(response.data.requests || []);
          setMessage("");
        }
      })
      .catch((error) => {
        if (!cancelled) {
          setRequests([]);
          setMessage(getApiErrorMessage(error, "Unable to load extra-hours request history."));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [studentId, studentView, attempt]);

  const refreshHistory = async () => {
    setLoading(true);
    try {
      const response = studentView
        ? await getMyExtraHoursRequestHistory()
        : await getAdvisingStudentExtraHoursRequestHistory(studentId);
      setRequests(response.data.requests || []);
    } finally { setLoading(false); }
  };

  const withdraw = async (request) => {
    if (withdrawingId || !request.canWithdraw) return;
    setWithdrawingId(request.requestId);
    setActionMessage(null);
    try {
      await withdrawExtraHoursRequest(studentId, request.requestId);
      operationToast.success({ key: `extra-hours-withdraw-${request.requestId}`, title: "Extra-hours request withdrawn", description: "The pending request was withdrawn." });
      try {
        await refreshHistory();
      } catch {
        operationToast.warning({ key: `extra-hours-withdraw-${request.requestId}`, title: "Request withdrawn; history needs refresh", description: "Reload the page to see the latest request history." });
      }
    } catch (error) {
      setActionMessage({
        type: "error",
        text: getApiErrorMessage(error, "Unable to withdraw this extra-hours request."),
      });
      if (error.response?.status === 409) {
        try { await refreshHistory(); } catch { /* Keep the server error visible. */ }
      }
    } finally {
      setWithdrawingId("");
    }
  };

  return (
    <section className="extra-hours-history" aria-labelledby={studentView ? "my-extra-hours-history-title" : "student-extra-hours-history-title"} aria-busy={loading}>
      <div className="panel-header">
        <div>
          <h2 className="panel-title" id={studentView ? "my-extra-hours-history-title" : "student-extra-hours-history-title"}>Requests</h2>
          <p className="section-meta">Decisions and payment activity, newest requests first.</p>
        </div>
        <span className="section-meta">{loading && requests.length === 0 ? <SkeletonLine width="65px" /> : <>{requests.length} request{requests.length === 1 ? "" : "s"}</>}</span>
      </div>

      {actionMessage ? <p className={`feedback feedback-${actionMessage.type}`} role={actionMessage.type === "error" ? "alert" : "status"}>{actionMessage.text}</p> : null}
      {loading ? <StudentDataSkeleton kind="request-history" refreshing={requests.length > 0} label="Loading request history..." /> : null}
      {message ? <div className="extra-hours-history-error" role="alert">
        <p>{message}</p>
        <button className="secondary-button action-text-button" type="button" onClick={() => {
          setLoading(true);
          setAttempt((current) => current + 1);
        }}>Try again</button>
      </div> : null}
      {!loading && !message && requests.length === 0 ? <p className="admin-hint">No extra-hours requests are available to show yet.</p> : null}

      {!message && requests.length > 0 ? (
        <div className="extra-hours-history-list">
          {requests.map((request) => (
            <ExtraHoursRequestDetails request={request} key={request.requestId} studentView={studentView}
              canWithdraw={canWithdraw} withdrawingId={withdrawingId} onWithdraw={withdraw} />
          ))}
        </div>
      ) : null}
    </section>
  );
}
