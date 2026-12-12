import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import AdvisingDirectoryLayout from "./AdvisingDirectoryLayout";
import DirectoryPagination from "../components/DirectoryPagination";
import ContentSkeleton, { SkeletonRows } from "../components/ContentSkeleton";
import DatePicker from "../components/DatePicker";
import {
  cancelRoomClosure,
  createRoomClosure,
  getClosureRooms,
  getRoomClosures,
  getRoomMetadata,
} from "../api/roomApi";
import { formatDate } from "../utils/dateFormat";
import {
  CLOSURE_REASON_LABELS,
  CLOSURE_STATUS_LABELS,
  SLOT_TIMES,
  formatSlotRange,
} from "../utils/roomLabels";
import { operationToast } from "../utils/operationToast";
import "./rooms.css";

const errorMessage = (error, fallback = "Unable to load room closures. Please try again.") =>
  error.response?.data?.message || fallback;

const clean = (values) =>
  Object.fromEntries(Object.entries(values).filter(([, value]) => value !== "" && value !== undefined));

function CreateClosureModal({ rooms, meta, onClose, onCreated }) {
  const defaultDate = meta?.defaultSearch?.date || meta?.today || "";
  const defaultSlot = String(meta?.defaultSearch?.firstSlot || 1);
  const [roomId, setRoomId] = useState(rooms[0]?._id || "");
  const [date, setDate] = useState(defaultDate);
  const [firstSlot, setFirstSlot] = useState(defaultSlot);
  const [lastSlot, setLastSlot] = useState(defaultSlot);
  const [reasonType, setReasonType] = useState("MAINTENANCE");
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [conflicts, setConflicts] = useState([]);

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === "Escape" && !submitting) onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, submitting]);

  const handleFirstSlotChange = (value) => {
    setFirstSlot(value);
    if (Number(value) > Number(lastSlot)) setLastSlot(value);
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!roomId) {
      setError("Select a room to close.");
      return;
    }
    if (reason.trim().length < 3) {
      setError("Enter a closure reason of at least 3 characters.");
      return;
    }
    setSubmitting(true);
    setError("");
    setConflicts([]);
    try {
      const { data } = await createRoomClosure({
        roomId,
        date,
        firstSlot: Number(firstSlot),
        lastSlot: Number(lastSlot),
        reasonType,
        reason: reason.trim(),
      });
      onCreated(data.closure);
    } catch (err) {
      setError(errorMessage(err, "Unable to create room closure."));
      setConflicts(err.response?.data?.conflicts || []);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-overlay" role="presentation" onClick={(e) => { if (e.target === e.currentTarget && !submitting) onClose(); }}>
      <div className="modal-content room-modal" role="dialog" aria-modal="true" aria-labelledby="add-closure-title">
        <h2 id="add-closure-title" className="modal-title">Add room closure</h2>
        <p className="modal-description">
          Close a room for exams, maintenance, or university events. Any conflicting approved reservations must be cancelled first.
        </p>
        {error && <p className="room-banner is-error" role="alert">{error}</p>}
        {conflicts.length > 0 && (
          <div className="room-conflict-box" role="alert">
            <strong>Conflicting approved reservations:</strong>
            <ul>
              {conflicts.map((item) => (
                <li key={item._id}>
                  {item.room?.code || "Room"} · {formatDate(item.date)} · {formatSlotRange(item.firstSlot, item.lastSlot)}
                  {item.requester?.fullName ? ` (${item.requester.fullName})` : ""}
                </li>
              ))}
            </ul>
            <p><Link to="/room-reservations">Open Reservation Requests</Link> to cancel conflicting bookings first.</p>
          </div>
        )}
        <form className="room-modal-form" onSubmit={handleSubmit}>
          <label>
            Room
            <select aria-label="Room" value={roomId} onChange={(event) => setRoomId(event.target.value)} disabled={submitting} required>
              {rooms.map((room) => (
                <option key={room._id} value={room._id}>{room.code}</option>
              ))}
            </select>
          </label>
          <div className="room-modal-grid">
            <div>
              <label htmlFor="closure-date">Date</label>
              <DatePicker id="closure-date" name="date" label="Date" value={date} onChange={(event) => setDate(event.target.value)} min={meta?.defaultSearch?.date || meta?.today} required />
            </div>
            <label>
              Reason type
              <select aria-label="Reason type" value={reasonType} onChange={(event) => setReasonType(event.target.value)} disabled={submitting}>
                {Object.entries(CLOSURE_REASON_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </label>
          </div>
          <div className="room-modal-grid">
            <label>
              First slot
              <select aria-label="First slot" value={firstSlot} onChange={(event) => handleFirstSlotChange(event.target.value)} disabled={submitting}>
                {SLOT_TIMES.map((slot) => (
                  <option key={slot.number} value={slot.number}>Slot {slot.number} · {slot.start}–{slot.end}</option>
                ))}
              </select>
            </label>
            <label>
              Last slot
              <select aria-label="Last slot" value={lastSlot} onChange={(event) => setLastSlot(event.target.value)} disabled={submitting}>
                {SLOT_TIMES.filter((slot) => slot.number >= Number(firstSlot)).map((slot) => (
                  <option key={slot.number} value={slot.number}>Slot {slot.number} · {slot.start}–{slot.end}</option>
                ))}
              </select>
            </label>
          </div>
          <label>
            Reason
            <textarea
              rows={3}
              maxLength={500}
              placeholder="e.g. Midterm exam setup or AC maintenance"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              disabled={submitting}
              required
            />
          </label>
          <div className="room-modal-actions">
            <button type="button" className="secondary-button" disabled={submitting} onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="primary-button" disabled={submitting || !rooms.length}>
              {submitting ? "Saving..." : "Save closure"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default function RoomClosuresPage() {
  const [meta, setMeta] = useState(null);
  const [rooms, setRooms] = useState([]);
  const [form, setForm] = useState({ status: "", date: "", building: "" });
  const [applied, setApplied] = useState({ status: "", date: "", building: "" });
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);

  const load = useCallback(async (query, page = 1, limit = 25) => {
    setBusy(true);
    setError("");
    try {
      const { data } = await getRoomClosures(clean({ ...query, page, limit }));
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
    Promise.all([
      getRoomMetadata({ signal: controller.signal }),
      getClosureRooms({ signal: controller.signal }),
    ])
      .then(([metaRes, roomsRes]) => {
        if (!controller.signal.aborted) {
          setMeta(metaRes.data);
          setRooms(roomsRes.data.rooms || []);
        }
      })
      .catch(() => {});
    getRoomClosures({ page: 1, limit: 25 }, { signal: controller.signal })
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

  const handleCancelClosure = async (closure) => {
    setBusy(true);
    setError("");
    try {
      const { data } = await cancelRoomClosure(closure._id);
      setResult((old) =>
        old ? { ...old, closures: old.closures.map((row) => (row._id === closure._id ? data.closure : row)) } : old
      );
      operationToast.success({
        key: `cancel-closure:${closure._id}`,
        title: "Room closure cancelled",
        description: `${closure.room?.code || "Room"} is open for availability search again.`,
      });
    } catch (err) {
      setError(errorMessage(err, "Unable to cancel room closure."));
    } finally {
      setBusy(false);
    }
  };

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
          {Object.entries(CLOSURE_STATUS_LABELS).map(([value, label]) => (
            <option key={value} value={value}>{label}</option>
          ))}
        </select>
      </label>
      <div>
        <label htmlFor="closure-filter-date">Date</label>
        <DatePicker id="closure-filter-date" name="date" label="Date" value={form.date} onChange={(event) => setForm((old) => ({ ...old, date: event.target.value }))} />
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

  const columns = ["Room", "Date", "Slots", "Type", "Reason", "Created by", "Status", "Action"];
  const hasAppliedFilters = Boolean(applied.status || applied.date || applied.building);

  return (
    <>
      <AdvisingDirectoryLayout
        title="Room Closures"
        className="rooms-directory"
        busy={busy}
        filters={filters}
        onResetFilters={reset}
        headerStudentCount={result ? `${result.total} closures` : "Loading..."}
        filterAdjacentAction={
          <div className="room-header-links">
            <button type="button" className="page-back-button" onClick={() => setCreating(true)} disabled={!rooms.length}>
              Add closure
            </button>
            <Link className="page-back-button" to="/room-reservations">Reservation Requests</Link>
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
        {busy && result && <ContentSkeleton refreshing label="Refreshing room closures..." />}
        <div className="advisor-plans-table-wrap rooms-table-wrap" role="region" aria-label="Room closures" tabIndex={0}>
          {busy && !result && <span className="skeleton-status" role="status">Loading room closures...</span>}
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
                      <h3>{hasAppliedFilters ? "No room closures match your filters" : "No room closures scheduled"}</h3>
                      <p>
                        {hasAppliedFilters
                          ? "Try another status, date, or building, or reset your filters to see all closures."
                          : "Block rooms temporarily for exams, maintenance, or university events. Active closures appear here and exclude those slots from availability search."}
                      </p>
                      {hasAppliedFilters ? (
                        <button type="button" className="room-action-btn" onClick={reset}>Reset filters</button>
                      ) : (
                        <button type="button" className="room-action-btn is-primary" onClick={() => setCreating(true)} disabled={!rooms.length}>
                          Schedule a closure
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              )}
              {(result?.closures || []).map((item) => (
                <tr key={item._id}>
                  <td><strong>{item.room?.code || "—"}</strong></td>
                  <td>{formatDate(item.date)}</td>
                  <td>{formatSlotRange(item.firstSlot, item.lastSlot)}</td>
                  <td>{CLOSURE_REASON_LABELS[item.reasonType] || item.reasonType}</td>
                  <td className="room-purpose-cell">{item.reason}</td>
                  <td>{item.createdBy?.fullName || "—"}</td>
                  <td>
                    <span className={`room-status-pill status-${item.status}`}>
                      {CLOSURE_STATUS_LABELS[item.status] || item.status}
                    </span>
                  </td>
                  <td>
                    {item.status === "ACTIVE" ? (
                      <button
                        type="button"
                        className="room-action-btn is-danger"
                        disabled={busy}
                        onClick={() => handleCancelClosure(item)}
                        aria-label={`Cancel closure for ${item.room?.code}`}
                      >
                        Cancel
                      </button>
                    ) : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {result && (
          <DirectoryPagination
            noun="closures"
            label="Room closures pages"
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

      {creating && (
        <CreateClosureModal
          rooms={rooms}
          meta={meta}
          onClose={() => setCreating(false)}
          onCreated={(closure) => {
            setCreating(false);
            operationToast.success({
              key: `create-closure:${closure._id}`,
              title: "Room closure added",
              description: `${closure.room?.code || "Room"} closed on ${formatDate(closure.date)}.`,
            });
            void load(applied, 1, result?.limit || 25);
          }}
        />
      )}
    </>
  );
}
