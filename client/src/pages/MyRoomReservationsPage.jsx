import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import AdvisingDirectoryLayout from "./AdvisingDirectoryLayout";
import DirectoryPagination from "../components/DirectoryPagination";
import ContentSkeleton, { SkeletonRows } from "../components/ContentSkeleton";
import DatePicker from "../components/DatePicker";
import { cancelRoomReservation, getMyRoomReservations } from "../api/roomApi";
import { formatDate } from "../utils/dateFormat";
import {
  RESERVATION_STATUS_LABELS,
  formatRoomType,
  formatSlotRange,
} from "../utils/roomLabels";
import { operationToast } from "../utils/operationToast";
import { useAuth } from "../context/useAuth";
import "./rooms.css";

const errorMessage = (error, fallback = "Unable to load your room reservations. Please try again.") =>
  error.response?.data?.message || fallback;

const clean = (values) =>
  Object.fromEntries(Object.entries(values).filter(([, value]) => value !== "" && value !== undefined));

function CancelOwnModal({ reservation, onClose, onCancelled }) {
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === "Escape" && !submitting) onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, submitting]);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setSubmitting(true);
    setError("");
    try {
      const { data } = await cancelRoomReservation(reservation._id, { reason: reason.trim() });
      onCancelled(data.reservation);
    } catch (err) {
      setError(errorMessage(err, "Unable to cancel this reservation."));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-overlay" role="presentation" onClick={(e) => { if (e.target === e.currentTarget && !submitting) onClose(); }}>
      <div className="modal-content room-modal" role="dialog" aria-modal="true" aria-labelledby="cancel-own-res-title">
        <h2 id="cancel-own-res-title" className="modal-title">Cancel reservation · {reservation.room?.code}</h2>
        <p className="modal-description">
          {reservation.status === "APPROVED"
            ? "Cancelling an approved booking releases the room immediately for others to request."
            : "This withdraws your pending reservation request."}
        </p>
        <dl className="room-modal-summary">
          <div><dt>Date</dt><dd>{formatDate(reservation.date)}</dd></div>
          <div><dt>Time</dt><dd>{formatSlotRange(reservation.firstSlot, reservation.lastSlot)}</dd></div>
        </dl>
        {error && <p className="feedback feedback-error" role="alert">{error}</p>}
        <form className="room-modal-form" onSubmit={handleSubmit}>
          <label>
            Reason (optional)
            <textarea
              rows={2}
              maxLength={500}
              placeholder="Optional cancellation note"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              disabled={submitting}
            />
          </label>
          <div className="room-modal-actions">
            <button type="button" className="secondary-button" disabled={submitting} onClick={onClose}>
              Keep request
            </button>
            <button type="submit" className="primary-button danger-button" disabled={submitting}>
              {submitting ? "Cancelling..." : "Confirm cancellation"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default function MyRoomReservationsPage() {
  const { user } = useAuth();
  const showRoomSearch = user?.role !== "ADMINISTRATOR";
  const [form, setForm] = useState({ status: "", date: "" });
  const [applied, setApplied] = useState({ status: "", date: "" });
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [cancelling, setCancelling] = useState(null);

  const load = useCallback(async (query, page = 1, limit = 25) => {
    setBusy(true);
    setError("");
    try {
      const { data } = await getMyRoomReservations(clean({ ...query, page, limit }));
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
    getMyRoomReservations({ page: 1, limit: 25 }, { signal: controller.signal })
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
    const next = { status: "", date: "" };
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
        <label htmlFor="my-res-date">Date</label>
        <DatePicker id="my-res-date" name="date" label="Date" value={form.date} onChange={(event) => setForm((old) => ({ ...old, date: event.target.value }))} />
      </div>
      <button className="primary-button" disabled={busy}>Apply filters</button>
    </form>
  );

  const columns = ["Room", "Date", "Slots", "Attendees", "Purpose", "Status", "Action"];
  const hasAppliedFilters = Boolean(applied.status || applied.date);

  return (
    <>
      <AdvisingDirectoryLayout
        title="My Room Reservations"
        className="rooms-directory"
        busy={busy}
        filters={filters}
        onResetFilters={reset}
        headerStudentCount={result ? `${result.total} requests` : "Loading..."}
        filterAdjacentAction={showRoomSearch && <Link className="page-back-button" to="/rooms">Find a Room</Link>}
      >
        {error && (
          <p className="room-banner is-error" role="alert">
            {error}{" "}
            <button className="secondary-button" disabled={busy} onClick={() => load(applied, result?.page || 1, result?.limit || 25)}>
              Retry
            </button>
          </p>
        )}
        {busy && result && <ContentSkeleton refreshing label="Refreshing your reservations..." />}
          <div className="advisor-plans-table-wrap rooms-table-wrap" role="region" aria-label="My room reservations" tabIndex={0}>
            {busy && !result && <span className="skeleton-status" role="status">Loading reservations...</span>}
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
                        <h3>{hasAppliedFilters ? "No reservations match your filters" : "No room reservations yet"}</h3>
                        <p>{hasAppliedFilters
                          ? "Try another status or date, or reset your filters to see all requests."
                          : showRoomSearch ? "Find an available room and submit a request. Your reservations and their approval status will appear here."
                          : "Your reservations and their approval status will appear here."}</p>
                        {hasAppliedFilters ? (
                          <button type="button" className="room-action-btn" onClick={reset}>Reset filters</button>
                        ) : showRoomSearch && (
                          <Link className="room-action-btn is-primary" to="/rooms">Find a Room</Link>
                        )}
                      </div>
                    </td>
                  </tr>
                )}
                {(result?.reservations || []).map((item) => {
                  const canCancel = item.status === "PENDING" || item.status === "APPROVED";
                  return (
                    <tr key={item._id}>
                      <td>
                        <strong>{item.room?.code || "—"}</strong>
                        <span className="room-note-text">{formatRoomType(item.room?.roomType)}</span>
                      </td>
                      <td>{formatDate(item.date)}</td>
                      <td>{formatSlotRange(item.firstSlot, item.lastSlot)}</td>
                      <td>{item.attendeeCount}</td>
                      <td className="room-purpose-cell">
                        {item.purpose}
                        {item.decisionNote && <span className="room-note-text">Staff note: {item.decisionNote}</span>}
                        {item.cancellationReason && <span className="room-note-text">Cancelled: {item.cancellationReason}</span>}
                      </td>
                      <td>
                        <span className={`room-status-pill status-${item.status}`}>
                          {RESERVATION_STATUS_LABELS[item.status] || item.status}
                        </span>
                        {item.status === "PENDING" && <span className="room-note-text">Not reserved until approved</span>}
                      </td>
                      <td>
                        {canCancel ? (
                          <button
                            type="button"
                            className="room-action-btn is-danger"
                            disabled={busy}
                            onClick={() => setCancelling(item)}
                            aria-label={`Cancel reservation for ${item.room?.code}`}
                          >
                            Cancel
                          </button>
                        ) : "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        {result && (
          <DirectoryPagination
            noun="requests"
            label="My reservations pages"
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

      {cancelling && (
        <CancelOwnModal
          reservation={cancelling}
          onClose={() => setCancelling(null)}
          onCancelled={(updated) => {
            setCancelling(null);
            setResult((old) =>
              old ? { ...old, reservations: old.reservations.map((row) => (row._id === updated._id ? updated : row)) } : old
            );
            operationToast.success({
              key: `cancel-own:${updated._id}`,
              title: "Reservation cancelled",
              description: `${updated.room?.code || "Room"} reservation cancelled.`,
            });
          }}
        />
      )}
    </>
  );
}
