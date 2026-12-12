import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import AdvisingDirectoryLayout from "./AdvisingDirectoryLayout";
import DirectoryPagination from "../components/DirectoryPagination";
import ContentSkeleton, { SkeletonRows } from "../components/ContentSkeleton";
import DatePicker from "../components/DatePicker";
import {
  approveRoomReservation,
  cancelRoomReservation,
  getRoomMetadata,
  getStaffRoomReservations,
  rejectRoomReservation,
} from "../api/roomApi";
import { formatDate } from "../utils/dateFormat";
import { RESERVATION_STATUS_LABELS, formatSlotRange } from "../utils/roomLabels";
import { operationToast } from "../utils/operationToast";
import { useAuth } from "../context/useAuth";
import "./rooms.css";

const errorMessage = (error, fallback = "Unable to load reservation requests. Please try again.") =>
  error.response?.data?.message || fallback;

const clean = (values) =>
  Object.fromEntries(Object.entries(values).filter(([, value]) => value !== "" && value !== undefined));

function DecisionModal({ mode, reservation, onClose, onCompleted }) {
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === "Escape" && !submitting) onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, submitting]);

  const requiresReason = mode === "reject" || mode === "cancel";
  const title =
    mode === "approve"
      ? `Approve reservation · ${reservation.room?.code}`
      : mode === "reject"
        ? `Reject request · ${reservation.room?.code}`
        : `Cancel approved reservation · ${reservation.room?.code}`;

  const handleSubmit = async (event) => {
    event.preventDefault();
    const trimmed = note.trim();
    if (requiresReason && trimmed.length < 3) {
      setError("Enter a clear reason (at least 3 characters).");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      const response =
        mode === "approve"
          ? await approveRoomReservation(reservation._id, { decisionNote: trimmed })
          : mode === "reject"
            ? await rejectRoomReservation(reservation._id, { decisionNote: trimmed })
            : await cancelRoomReservation(reservation._id, { reason: trimmed });
      onCompleted(response.data.reservation, mode);
    } catch (err) {
      setError(errorMessage(err, "Action failed. Reload and check current availability."));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-overlay" role="presentation" onClick={(e) => { if (e.target === e.currentTarget && !submitting) onClose(); }}>
      <div className="modal-content room-modal" role="dialog" aria-modal="true" aria-labelledby="staff-res-modal-title">
        <h2 id="staff-res-modal-title" className="modal-title">{title}</h2>
        <dl className="room-modal-summary">
          <div><dt>Requester</dt><dd>{reservation.requester?.fullName || "—"}</dd></div>
          <div><dt>Date</dt><dd>{formatDate(reservation.date)}</dd></div>
          <div><dt>Time</dt><dd>{formatSlotRange(reservation.firstSlot, reservation.lastSlot)}</dd></div>
          <div><dt>Attendees</dt><dd>{reservation.attendeeCount}</dd></div>
        </dl>
        {reservation.hasConflict && mode === "approve" && (
          <div className="room-conflict-box" role="alert">
            <strong>Conflict detected:</strong>
            <ul>
              {(reservation.conflicts || []).map((c, i) => <li key={i}>{c.message}</li>)}
            </ul>
          </div>
        )}
        {error && <p className="room-banner is-error" role="alert">{error}</p>}
        <form className="room-modal-form" onSubmit={handleSubmit}>
          <label>
            {mode === "approve" ? "Decision note (optional)" : mode === "reject" ? "Rejection reason" : "Cancellation reason"}
            <textarea
              rows={3}
              maxLength={500}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              disabled={submitting}
              required={requiresReason}
              placeholder={
                mode === "approve"
                  ? "Optional note for the requester"
                  : mode === "reject"
                    ? "Explain why this request was declined"
                    : "Explain why this approved reservation is being cancelled"
              }
            />
          </label>
          <div className="room-modal-actions">
            <button type="button" className="secondary-button" disabled={submitting} onClick={onClose}>
              Back
            </button>
            <button
              type="submit"
              className={`primary-button${requiresReason ? " danger-button" : ""}`}
              disabled={submitting}
            >
              {submitting
                ? "Saving..."
                : mode === "approve"
                  ? "Confirm approval"
                  : mode === "reject"
                    ? "Confirm rejection"
                    : "Confirm cancellation"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default function RoomReservationRequestsPage() {
  const { user } = useAuth();
  const [meta, setMeta] = useState(null);
  const [form, setForm] = useState({ status: "", date: "", building: "" });
  const [applied, setApplied] = useState({ status: "", date: "", building: "" });
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [modal, setModal] = useState(null);

  const load = useCallback(async (query, page = 1, limit = 25) => {
    setBusy(true);
    setError("");
    try {
      const { data } = await getStaffRoomReservations(clean({ ...query, page, limit }));
      setResult(data);
      setApplied(query);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    getRoomMetadata({ signal: controller.signal })
      .then(({ data }) => {
        if (!controller.signal.aborted) setMeta(data);
      })
      .catch(() => {});
    getStaffRoomReservations({ page: 1, limit: 25 }, { signal: controller.signal })
      .then(({ data }) => {
        if (!controller.signal.aborted) setResult(data);
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(errorMessage(err));
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusy(false);
      });
    return () => controller.abort();
  }, []);

  const reset = () => {
    const next = { status: "", date: "", building: "" };
    setForm(next);
    void load(next, 1, result?.limit || 25);
  };

  const filters = (
    <form className="room-filters" onSubmit={(event) => { event.preventDefault(); void load(form, 1, result?.limit || 25); }}>
      <label>
        Status
        <select aria-label="Status" value={form.status} onChange={(event) => setForm((old) => ({ ...old, status: event.target.value }))}>
          <option value="">All statuses</option>
          {Object.entries(RESERVATION_STATUS_LABELS).map(([value, label]) => (
            <option key={value} value={value}>{label}</option>
          ))}
        </select>
      </label>
      <div>
        <label htmlFor="staff-res-date">Date</label>
        <DatePicker id="staff-res-date" name="date" label="Date" value={form.date} onChange={(event) => setForm((old) => ({ ...old, date: event.target.value }))} />
      </div>
      {meta && (
        <label>
          Building
          <select aria-label="Building" value={form.building} onChange={(event) => setForm((old) => ({ ...old, building: event.target.value }))}>
            <option value="">All buildings</option>
            {meta.buildings.map((b) => <option key={b} value={b}>{b}</option>)}
          </select>
        </label>
      )}
      <button className="primary-button" disabled={busy}>Apply filters</button>
    </form>
  );

  const columns = ["Requester", "Room", "Date", "Slots", "Attendees", "Purpose", "Status", "Actions"];

  return (
    <>
      <AdvisingDirectoryLayout
        title="Reservation Requests"
        className="rooms-directory"
        busy={busy}
        filters={filters}
        onResetFilters={reset}
        headerStudentCount={result ? `${result.total} requests` : "Loading..."}
        filterAdjacentAction={
          <div className="room-header-links">
            {user?.role !== "ADMINISTRATOR" && <Link className="page-back-button" to="/rooms">Find a Room</Link>}
            <Link className="page-back-button" to="/room-closures">Room Closures</Link>
          </div>
        }
      >
        {error && (
          <p className="room-banner is-error" role="alert">
            {error}{" "}
            <button className="secondary-button" disabled={busy} onClick={() => load(applied, result?.page || 1, result?.limit || 25)}>
              Retry
            </button>
          </p>
        )}
        {busy && result && <ContentSkeleton refreshing label="Refreshing reservation requests..." />}
        <div className="advisor-plans-table-wrap rooms-table-wrap" role="region" aria-label="Reservation requests" tabIndex={0}>
          {busy && !result && <span className="skeleton-status" role="status">Loading reservation requests...</span>}
          <table className="advisor-plans-table advisor-directory-table advising-table rooms-table" aria-labelledby="advisor-directory-heading">
            <thead>
              <tr>{columns.map((column) => <th key={column} scope="col">{column}</th>)}</tr>
            </thead>
            <tbody>
              {busy && !result && <SkeletonRows columns={columns.length} matchTable secondaryColumns={[]} />}
              {!busy && !error && result?.total === 0 && (
                <tr>
                  <td colSpan={columns.length} className="room-reservations-empty-cell">
                    <div className="room-reservations-empty" role="status">
                      <h3>{applied.status || applied.date || applied.building ? "No reservation requests match your filters" : "No reservation requests yet"}</h3>
                      <p>
                        {applied.status || applied.date || applied.building
                          ? "Try another status, date, or building, or reset your filters to see all requests."
                          : "Submitted room reservation requests from students and staff will appear here for review."}
                      </p>
                      {(applied.status || applied.date || applied.building) && (
                        <button type="button" className="room-action-btn" onClick={reset}>Reset filters</button>
                      )}
                    </div>
                  </td>
                </tr>
              )}
              {(result?.reservations || []).map((item) => (
                  <tr key={item._id}>
                    <td>
                      <strong>{item.requester?.fullName || "—"}</strong>
                      <span className="room-note-text">{item.requester?.email || ""}</span>
                    </td>
                    <td><strong>{item.room?.code || "—"}</strong></td>
                    <td>{formatDate(item.date)}</td>
                    <td>{formatSlotRange(item.firstSlot, item.lastSlot)}</td>
                    <td>{item.attendeeCount}</td>
                    <td className="room-purpose-cell">
                      {item.purpose}
                      {item.decisionNote && <span className="room-note-text">Note: {item.decisionNote}</span>}
                      {item.cancellationReason && <span className="room-note-text">Cancelled: {item.cancellationReason}</span>}
                    </td>
                    <td>
                      <span className={`room-status-pill status-${item.status}`}>
                        {RESERVATION_STATUS_LABELS[item.status] || item.status}
                      </span>
                      {item.hasConflict && (
                        <span className="room-note-text">
                          <span className="room-status-pill is-conflict">Conflict</span>{" "}
                          {item.conflicts?.[0]?.message}
                        </span>
                      )}
                    </td>
                    <td>
                      <div className="room-row-actions">
                        {item.status === "PENDING" && (
                          <>
                            <button
                              type="button"
                              className="room-action-btn is-primary"
                              disabled={busy}
                              onClick={() => setModal({ mode: "approve", reservation: item })}
                              aria-label={`Approve ${item.room?.code} for ${item.requester?.fullName || "requester"}`}
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              className="room-action-btn is-danger"
                              disabled={busy}
                              onClick={() => setModal({ mode: "reject", reservation: item })}
                              aria-label={`Reject ${item.room?.code} for ${item.requester?.fullName || "requester"}`}
                            >
                              Reject
                            </button>
                          </>
                        )}
                        {item.status === "APPROVED" && (
                          <button
                            type="button"
                            className="room-action-btn is-danger"
                            disabled={busy}
                            onClick={() => setModal({ mode: "cancel", reservation: item })}
                            aria-label={`Cancel approved reservation for ${item.room?.code}`}
                          >
                            Cancel
                          </button>
                        )}
                        {!["PENDING", "APPROVED"].includes(item.status) && "—"}
                      </div>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
        {result && (
          <DirectoryPagination
            noun="requests"
            label="Reservation requests pages"
            busy={busy}
            arrows
            firstPage
            pagination={{
              page: result.page,
              pageSize: result.limit,
              total: result.total,
              totalPages: Math.max(1, Math.ceil(result.total / result.limit)),
              firstIndex: (result.page - 1) * result.limit,
              pageTo: (page) => load(applied, page, result.limit),
              changePageSize: (limit) => load(applied, 1, limit),
            }}
          />
        )}
      </AdvisingDirectoryLayout>

      {modal && (
        <DecisionModal
          mode={modal.mode}
          reservation={modal.reservation}
          onClose={() => setModal(null)}
          onCompleted={(updated, mode) => {
            setModal(null);
            const verb = mode === "approve" ? "approved" : mode === "reject" ? "rejected" : "cancelled";
            operationToast.success({
              key: `staff-res:${updated._id}:${mode}`,
              title: `Reservation ${verb}`,
              description: `${updated.room?.code || "Room"} on ${formatDate(updated.date)}.`,
            });
            void load(applied, result?.page || 1, result?.limit || 25);
          }}
        />
      )}
    </>
  );
}
