import ContentSkeleton from "../components/ContentSkeleton";
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { getApiErrorMessage } from "../api/authApi";
import { operationToast } from "../utils/operationToast";
import { completeSwapRequest, getEligibleSwapRequests, getMySwapRequests, withdrawSwapRequest } from "../api/scheduleApi";
import SwapPageLayout from "./SwapPageLayout";
import SwapDialog from "./SwapDialog";
import SwapRequestTable from "./SwapRequestTable";
import SwapRequestDetails from "./SwapRequestDetails";
import "./schedule.css";
import "./swapRequests.css";

export default function SwapRequestsPage() {
  const navigate = useNavigate();
  const [openData, setOpenData] = useState(null);
  const [mineData, setMineData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [pendingRequestId, setPendingRequestId] = useState(null);
  const [selection, setSelection] = useState(null);
  const [attempt, setAttempt] = useState(0);

  const refreshRequests = async () => {
    const [openResponse, mineResponse] = await Promise.all([getEligibleSwapRequests(), getMySwapRequests()]);
    setOpenData(openResponse.data);
    setMineData(mineResponse.data);
  };

  useEffect(() => {
    let cancelled = false;
    Promise.all([getEligibleSwapRequests(), getMySwapRequests()])
      .then(([openResponse, mineResponse]) => {
        if (cancelled) return;
        setOpenData(openResponse.data);
        setMineData(mineResponse.data);
      })
      .catch((error) => {
        if (!cancelled) setMessage(getApiErrorMessage(error, "Unable to load swap requests."));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [attempt]);

  useEffect(() => {
    let cancelled = false;
    const refreshOnFocus = () => {
      Promise.all([getEligibleSwapRequests(), getMySwapRequests()])
        .then(([openResponse, mineResponse]) => {
          if (cancelled) return;
          setOpenData(openResponse.data);
          setMineData(mineResponse.data);
          setMessage("");
        })
        .catch((error) => {
          if (!cancelled) setMessage(getApiErrorMessage(error, "Unable to refresh swap requests."));
        });
    };
    window.addEventListener("focus", refreshOnFocus);
    return () => {
      cancelled = true;
      window.removeEventListener("focus", refreshOnFocus);
    };
  }, []);

  const handleComplete = async (requestId) => {
    if (pendingRequestId) return;
    setPendingRequestId(requestId);
    try {
      const response = await completeSwapRequest(requestId);
      setSelection((current) => current?.request.requestId === requestId ? null : current);
      operationToast.success({ key: `swap-complete-${requestId}`, title: "Swap completed", description: `Your schedule changed from ${response.data.yourPreviousOptionLabel || `Lecture ${response.data.yourPreviousGroupNumber}`} to ${response.data.yourNewOptionLabel || `Lecture ${response.data.yourNewGroupNumber}`}.`, button: { title: "View schedule", onClick: () => navigate("/my/schedule") } });
      try {
        await refreshRequests();
      } catch {
        operationToast.warning({ key: `swap-complete-${requestId}`, title: "Swap completed; list needs refresh", description: "Open your schedule to see the completed swap.", button: { title: "View schedule", onClick: () => navigate("/my/schedule") } });
      }
    } catch (error) {
      operationToast[error.response?.status === 409 ? "warning" : "error"]({ title: error.response?.status === 409 ? "Swap no longer available" : "Swap failed", description: getApiErrorMessage(error, "Unable to complete this swap.") });
      await refreshRequests().catch(() => {});
    } finally {
      setPendingRequestId(null);
    }
  };

  const handleWithdraw = async (requestId) => {
    if (pendingRequestId) return;
    setPendingRequestId(requestId);
    try {
      await withdrawSwapRequest(requestId);
      setSelection((current) => current?.request.requestId === requestId ? null : current);
      operationToast.success({ key: `swap-withdraw-${requestId}`, title: "Swap request withdrawn", description: "Your swap request was withdrawn." });
      try {
        await refreshRequests();
      } catch {
        operationToast.warning({ key: `swap-withdraw-${requestId}`, title: "Request withdrawn; list needs refresh", description: "Reload the page to see the latest request list." });
      }
    } catch (error) {
      operationToast[error.response?.status === 409 ? "warning" : "error"]({ title: "Withdrawal failed", description: getApiErrorMessage(error, "Unable to withdraw this request.") });
      await refreshRequests().catch(() => {});
    } finally {
      setPendingRequestId(null);
    }
  };

  const openRequests = openData?.requests || [];
  const submittedRequests = mineData?.requests?.filter((request) => request.submittedByMe || request.completedByMe) || [];
  const selectedLiveRequest = selection && (selection.kind === "open" ? openRequests : submittedRequests)
    .find((request) => request.requestId === selection.request.requestId);
  const selectedRequest = selectedLiveRequest || selection?.request;
  const openRequest = (kind) => (request, sourceElement) => {
    sourceElement.focus({ preventScroll: true });
    setSelection({ kind, request, sourceElement });
  };

  return (
    <SwapPageLayout className="is-requests-page" title="Swap requests" standalonePanels>
      {(loading || message) && <nav className="swap-request-state-actions" aria-label="Swap navigation">
        <Link className="page-back-button" to="/my/schedule"><span aria-hidden="true">←</span>My schedule</Link>
        <Link className="primary-button" to="/schedule/swap-groups">New swap request</Link>
      </nav>}
      {loading && <div className="admin-panel"><ContentSkeleton variant="cards" cards={2} label="Loading swap requests..." /></div>}
      {message && <div className="admin-panel error-panel"><p className="error-message" role="alert">{message}</p>
        <button className="secondary-button" type="button" onClick={() => { setLoading(true); setMessage(""); setAttempt((current) => current + 1); }}>Try again</button>
      </div>}
      {!loading && !message && <div className="swap-request-columns">
        <SwapRequestTable title="Open requests" headingId="swap-open-requests-heading" requests={openRequests}
          action={<Link className="page-back-button" to="/my/schedule"><span aria-hidden="true">←</span>My schedule</Link>}
          emptyMessage={openData?.message || "No open requests currently match your lecture, term, and registered courses."}
          onOpen={openRequest("open")} selectedId={selection?.kind === "open" ? selection.request.requestId : null} />
        <SwapRequestTable title="Submitted requests" headingId="swap-submitted-requests-heading" requests={submittedRequests}
          actionSide="right" action={<Link className="primary-button" to="/schedule/swap-groups">New swap request</Link>}
          emptyMessage="You have not submitted or completed any whole-schedule swap requests."
          onOpen={openRequest("submitted")} selectedId={selection?.kind === "submitted" ? selection.request.requestId : null} />
      </div>}
      {selection && selectedRequest && <SwapDialog title="Swap request details" large className="is-request-details" sourceElement={selection.sourceElement} onClose={() => setSelection(null)}>
        <SwapRequestDetails key={selectedRequest.requestId} request={selectedRequest} kind={selection.kind} available={Boolean(selectedLiveRequest)}
          activeTermId={mineData?.academicTerm?.id} pendingRequestId={pendingRequestId} onComplete={handleComplete} onWithdraw={handleWithdraw} />
      </SwapDialog>}
    </SwapPageLayout>
  );
}
