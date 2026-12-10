import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import AdvisingDirectoryLayout from "./AdvisingDirectoryLayout";
import DirectoryPagination from "../components/DirectoryPagination";
import ContentSkeleton, { SkeletonRows } from "../components/ContentSkeleton";
import DatePicker from "../components/DatePicker";
import TableSearch from "../components/TableSearch";
import { useAuth } from "../context/useAuth";
import {
  createRoomReservation,
  findAvailableRooms,
  getRoomMetadata,
  getRooms,
  updateRoom,
} from "../api/roomApi";
import { formatDate } from "../utils/dateFormat";
import {
  ROOM_TYPE_LABELS,
  SLOT_TIMES,
  WEEKDAY_LABELS,
  formatAllowedDays,
  formatAllowedSlots,
  formatRoomType,
  formatSlotRange,
} from "../utils/roomLabels";
import { operationToast } from "../utils/operationToast";
import "./rooms.css";

const errorMessage = (error, fallback = "Unable to load rooms. Please try again.") =>
  error.response?.data?.message || fallback;

const initialFilters = {
  search: "",
  date: "",
  firstSlot: "1",
  lastSlot: "1",
  attendeeCount: "",
  roomType: "",
  building: "",
  section: "",
  floor: "",
};

const clean = (values) =>
  Object.fromEntries(Object.entries(values).filter(([, value]) => value !== "" && value !== undefined));

const defaultFiltersFromMeta = (data) => ({
  ...initialFilters,
  date: data?.defaultSearch?.date || data?.today || "",
  firstSlot: String(data?.defaultSearch?.firstSlot || 1),
  lastSlot: String(data?.defaultSearch?.lastSlot || 1),
});

function Pagination({ result, busy, onPage }) {
  if (!result) return null;
  return (
    <DirectoryPagination
      noun="rooms"
      label="Room results pages"
      busy={busy}
      arrows
      firstPage
      pagination={{
        page: result.page,
        pageSize: result.limit,
        total: result.total,
        totalPages: Math.max(1, Math.ceil(result.total / result.limit)),
        firstIndex: (result.page - 1) * result.limit,
        pageTo: (page) => onPage(page, result.limit),
        changePageSize: (limit) => onPage(1, limit),
      }}
    />
  );
}

function LocationFilters({ meta, form, onChange }) {
  return [
    ["building", "Building", meta.buildings],
    ["section", "Section", meta.sections],
    ["floor", "Floor", meta.floors],
  ].map(([name, label, values]) => (
    <label key={name}>
      {label}
      <select aria-label={label} name={name} value={form[name]} onChange={onChange}>
        <option value="">All {label.toLowerCase()}s</option>
        {values.map((value) => (
          <option key={value} value={value}>
            {value}
          </option>
        ))}
      </select>
    </label>
  ));
}

function RoomTypeFilter({ meta, value, onChange }) {
  return (
    <label>
      Room type
      <select aria-label="Room type" name="roomType" value={value} onChange={onChange}>
        <option value="">All room types</option>
        {(meta?.roomTypes || Object.keys(ROOM_TYPE_LABELS)).map((type) => (
          <option key={type} value={type}>
            {formatRoomType(type)}
          </option>
        ))}
      </select>
    </label>
  );
}

function SearchRoomTable({ rooms = [], loading = false, staff = false, onRequest }) {
  const columns = [
    "Room",
    "Building",
    "Section",
    "Floor",
    "Type",
    "Capacity",
    ...(staff ? ["Student visibility"] : []),
    "Action",
  ];
  return (
    <div className="advisor-plans-table-wrap rooms-table-wrap" role="region" aria-label="Available rooms" tabIndex={0}>
      {loading && <span className="skeleton-status" role="status">Loading rooms...</span>}
      <table className="advisor-plans-table advisor-directory-table advising-table rooms-table" aria-labelledby="advisor-directory-heading">
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column} scope="col">{column}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {loading && <SkeletonRows columns={columns.length} matchTable secondaryColumns={[]} />}
          {rooms.map((room) => (
            <tr key={room._id}>
              <td><strong>{room.code}</strong></td>
              <td>{room.building ?? "—"}</td>
              <td>{room.section ?? "—"}</td>
              <td>{room.floor ?? "—"}</td>
              <td>{formatRoomType(room.roomType)}</td>
              <td>{room.capacity ?? "—"}</td>
              {staff && <td>{room.isVisibleToStudents ? "Visible" : "Hidden"}</td>}
              <td>
                <button
                  type="button"
                  className="room-action-btn is-primary"
                  onClick={() => onRequest(room)}
                  aria-label={`Request ${room.code}`}
                >
                  Request
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ManagementRoomTable({ rooms = [], loading = false, busy, onToggle, onEdit }) {
  const columns = [
    "Room",
    "Type",
    "Capacity",
    "Booking hours",
    "Active",
    "Visible to students",
    "Bookable",
    "Action",
  ];
  return (
    <div className="advisor-plans-table-wrap rooms-table-wrap" role="region" aria-label="Room catalogue" tabIndex={0}>
      {loading && <span className="skeleton-status" role="status">Loading rooms...</span>}
      <table className="advisor-plans-table advisor-directory-table advising-table rooms-table" aria-labelledby="advisor-directory-heading">
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column} scope="col">{column}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {loading && <SkeletonRows columns={columns.length} matchTable secondaryColumns={[]} />}
          {rooms.map((room) => (
            <tr key={room._id}>
              <td><strong>{room.code}</strong></td>
              <td>{formatRoomType(room.roomType)}</td>
              <td>{room.capacity ?? "—"}</td>
              <td>
                <div className="room-hours-cell">
                  <span>{formatAllowedDays(room.allowedDays)}</span>
                  <span className="room-hours-sub">{formatAllowedSlots(room.allowedSlots)}</span>
                </div>
              </td>
              {[
                ["isActive", "Active"],
                ["isVisibleToStudents", "Visible to students"],
                ["isBookable", "Bookable"],
              ].map(([key, label]) => (
                <td key={key}>
                  <label className="room-toggle">
                    <input
                      type="checkbox"
                      checked={Boolean(room[key])}
                      disabled={busy}
                      onChange={() => onToggle(room, key)}
                      aria-label={`${label} ${room.code}`}
                    />
                    <span>{room[key] ? "Yes" : "No"}</span>
                  </label>
                </td>
              ))}
              <td>
                <button
                  type="button"
                  className="room-action-btn"
                  disabled={busy}
                  onClick={() => onEdit(room)}
                  aria-label={`Edit settings for ${room.code}`}
                >
                  Settings
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ReservationRequestModal({ room, searched, onClose, onSubmitted }) {
  const [attendeeCount, setAttendeeCount] = useState(
    searched?.attendeeCount ? String(searched.attendeeCount) : "1"
  );
  const [purpose, setPurpose] = useState("");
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
    const count = Number(attendeeCount);
    if (!Number.isInteger(count) || count < 1) {
      setError("Enter a valid number of attendees (at least 1).");
      return;
    }
    if (room.capacity && count > room.capacity) {
      setError(`Attendee count cannot exceed this room's capacity (${room.capacity}).`);
      return;
    }
    if (purpose.trim().length < 3) {
      setError("Enter a brief purpose (at least 3 characters).");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      const { data } = await createRoomReservation({
        roomId: room._id,
        date: searched.date,
        firstSlot: Number(searched.firstSlot),
        lastSlot: Number(searched.lastSlot),
        attendeeCount: count,
        purpose: purpose.trim(),
      });
      onSubmitted(data);
    } catch (err) {
      setError(errorMessage(err, "Unable to submit reservation request. Please try again."));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-overlay" role="presentation" onClick={(e) => { if (e.target === e.currentTarget && !submitting) onClose(); }}>
      <div className="modal-content room-modal" role="dialog" aria-modal="true" aria-labelledby="room-request-modal-title">
        <h2 id="room-request-modal-title" className="modal-title">Request room {room.code}</h2>
        <p className="modal-description">
          Submitting creates a pending request and does not reserve the room until staff approve it.
        </p>
        <dl className="room-modal-summary">
          <div><dt>Date</dt><dd>{formatDate(searched.date)}</dd></div>
          <div><dt>Time</dt><dd>{formatSlotRange(searched.firstSlot, searched.lastSlot)}</dd></div>
          <div><dt>Type</dt><dd>{formatRoomType(room.roomType)}</dd></div>
          <div><dt>Capacity</dt><dd>{room.capacity} people</dd></div>
        </dl>
        {error && <p className="feedback feedback-error" role="alert">{error}</p>}
        <form className="room-modal-form" onSubmit={handleSubmit}>
          <label>
            Attendees
            <input
              type="number"
              min={1}
              max={room.capacity || 2000}
              value={attendeeCount}
              onChange={(event) => setAttendeeCount(event.target.value)}
              disabled={submitting}
              required
            />
          </label>
          <label>
            Purpose
            <textarea
              rows={3}
              maxLength={500}
              placeholder="e.g. Graduation project team meeting"
              value={purpose}
              onChange={(event) => setPurpose(event.target.value)}
              disabled={submitting}
              required
            />
          </label>
          <div className="room-modal-actions">
            <button type="button" className="secondary-button" disabled={submitting} onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="primary-button" disabled={submitting}>
              {submitting ? "Submitting..." : "Submit request"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function EditRoomModal({ room, meta, onClose, onSaved }) {
  const [roomType, setRoomType] = useState(room.roomType || "CLASSROOM");
  const [capacity, setCapacity] = useState(room.capacity == null ? "" : String(room.capacity));
  const [isBookable, setIsBookable] = useState(Boolean(room.isBookable));
  const [allowedDays, setAllowedDays] = useState(room.allowedDays || []);
  const [allowedSlots, setAllowedSlots] = useState(room.allowedSlots || []);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === "Escape" && !saving) onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, saving]);

  const toggleItem = (list, setList, value) => {
    setList(list.includes(value) ? list.filter((item) => item !== value) : [...list, value]);
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    const parsedCapacity = capacity === "" ? null : Number(capacity);
    if (parsedCapacity !== null && (!Number.isInteger(parsedCapacity) || parsedCapacity < 1 || parsedCapacity > 2000)) {
      setError("Enter a whole capacity between 1 and 2000.");
      return;
    }
    if (isBookable && parsedCapacity === null) {
      setError("Set a positive room capacity before enabling reservations.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const { data } = await updateRoom(room._id, {
        roomType,
        capacity: parsedCapacity,
        isBookable,
        allowedDays,
        allowedSlots: [...allowedSlots].sort((a, b) => a - b),
      });
      onSaved(data.room);
    } catch (err) {
      setError(errorMessage(err, "Unable to save room settings. Please try again."));
    } finally {
      setSaving(false);
    }
  };

  const weekdays = meta?.weekdays || Object.keys(WEEKDAY_LABELS);

  return (
    <div className="modal-overlay" role="presentation" onClick={(e) => { if (e.target === e.currentTarget && !saving) onClose(); }}>
      <div className="modal-content room-modal" role="dialog" aria-modal="true" aria-labelledby="room-settings-modal-title">
        <h2 id="room-settings-modal-title" className="modal-title">Room settings · {room.code}</h2>
        {error && <p className="feedback feedback-error" role="alert">{error}</p>}
        <form className="room-modal-form" onSubmit={handleSubmit}>
          <div className="room-modal-grid">
            <label>
              Room type
              <select value={roomType} onChange={(event) => setRoomType(event.target.value)} disabled={saving}>
                {(meta?.roomTypes || Object.keys(ROOM_TYPE_LABELS)).map((type) => (
                  <option key={type} value={type}>{formatRoomType(type)}</option>
                ))}
              </select>
            </label>
            <label>
              Physical capacity
              <input
                type="number"
                min={1}
                max={2000}
                value={capacity}
                onChange={(event) => setCapacity(event.target.value)}
                disabled={saving}
                placeholder="e.g. 30"
              />
            </label>
          </div>
          <label className="room-toggle">
            <input
              type="checkbox"
              checked={isBookable}
              onChange={(event) => setIsBookable(event.target.checked)}
              disabled={saving}
            />
            <span>Open for reservation requests</span>
          </label>
          <fieldset className="room-check-group">
            <legend>Allowed booking days</legend>
            <div className="room-check-grid">
              {weekdays.map((day) => (
                <label key={day} className="room-chip-check">
                  <input
                    type="checkbox"
                    checked={allowedDays.includes(day)}
                    onChange={() => toggleItem(allowedDays, setAllowedDays, day)}
                    disabled={saving}
                  />
                  <span>{WEEKDAY_LABELS[day] || day}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset className="room-check-group">
            <legend>Allowed timetable slots</legend>
            <div className="room-check-grid">
              {SLOT_TIMES.map((slot) => (
                <label key={slot.number} className="room-chip-check">
                  <input
                    type="checkbox"
                    checked={allowedSlots.includes(slot.number)}
                    onChange={() => toggleItem(allowedSlots, setAllowedSlots, slot.number)}
                    disabled={saving}
                  />
                  <span>Slot {slot.number}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <div className="room-modal-actions">
            <button type="button" className="secondary-button" disabled={saving} onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="primary-button" disabled={saving}>
              {saving ? "Saving..." : "Save settings"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default function RoomsPage() {
  const { user } = useAuth();
  const [meta, setMeta] = useState(null);
  const [metaError, setMetaError] = useState("");
  const [form, setForm] = useState(initialFilters);
  const [result, setResult] = useState(null);
  const [searched, setSearched] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [requestRoom, setRequestRoom] = useState(null);
  const [submittedNotice, setSubmittedNotice] = useState(null);
  const request = useRef(null);
  const searchTimer = useRef(null);

  const search = useCallback(async (query, page = 1, limit = 25) => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError("");
    try {
      const { data } = await findAvailableRooms(clean({ ...query, page, limit }), { signal: controller.signal });
      if (!controller.signal.aborted) {
        setResult(data);
        setSearched(query);
      }
    } catch (err) {
      if (!controller.signal.aborted) {
        setError(errorMessage(err));
        setResult(null);
      }
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    getRoomMetadata({ signal: controller.signal })
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        const defaults = defaultFiltersFromMeta(data);
        setMeta(data);
        setForm(defaults);
        void search(defaults, 1, 25);
      })
      .catch((err) => {
        if (!controller.signal.aborted) setMetaError(errorMessage(err));
      });
    return () => {
      controller.abort();
      request.current?.abort();
      window.clearTimeout(searchTimer.current);
    };
  }, [search]);

  const change = (event) => {
    const { name, value } = event.target;
    setForm((old) => ({
      ...old,
      [name]: value,
      ...(name === "firstSlot" && Number(value) > Number(old.lastSlot) ? { lastSlot: value } : {}),
    }));
  };

  const handleRoomNameChange = (event) => {
    const value = event.target.value;
    setForm((old) => ({ ...old, search: value }));
    window.clearTimeout(searchTimer.current);
    const next = { ...(searched || form), search: value };
    if (!next.date) return;
    searchTimer.current = window.setTimeout(() => {
      void search(next, 1, result?.limit || 25);
    }, 250);
  };

  const handleRoomNameSubmit = (event) => {
    event.preventDefault();
    window.clearTimeout(searchTimer.current);
    const next = { ...(searched || form), search: form.search };
    if (next.date) void search(next, 1, result?.limit || 25);
  };

  const handleRoomNameClear = () => {
    window.clearTimeout(searchTimer.current);
    const next = { ...(searched || form), search: "" };
    setForm((old) => ({ ...old, search: "" }));
    if (next.date) void search(next, 1, result?.limit || 25);
  };

  const filters = meta ? (
    <form className="room-filters" onSubmit={(event) => { event.preventDefault(); void search(form); }}>
      <div>
        <label htmlFor="room-date">Date</label>
        <DatePicker id="room-date" name="date" label="Date" value={form.date} onChange={change} min={meta.defaultSearch?.date || meta.today} required />
      </div>
      <label>
        First slot
        <select aria-label="First slot" name="firstSlot" value={form.firstSlot} onChange={change}>
          {meta.slots.map((slot) => (
            <option key={slot.number} value={slot.number}>Slot {slot.number} · {slot.start}–{slot.end}</option>
          ))}
        </select>
      </label>
      <label>
        Last slot
        <select aria-label="Last slot" name="lastSlot" value={form.lastSlot} onChange={change}>
          {meta.slots.filter((slot) => slot.number >= Number(form.firstSlot)).map((slot) => (
            <option key={slot.number} value={slot.number}>Slot {slot.number} · {slot.start}–{slot.end}</option>
          ))}
        </select>
      </label>
      <label>
        Attendees
        <input
          type="number"
          aria-label="Attendees"
          name="attendeeCount"
          min={1}
          max={2000}
          placeholder="Any size"
          value={form.attendeeCount}
          onChange={change}
        />
      </label>
      <RoomTypeFilter meta={meta} value={form.roomType} onChange={change} />
      <LocationFilters meta={meta} form={form} onChange={change} />
      <button className="primary-button" disabled={busy}>{busy ? "Searching..." : "Find free rooms"}</button>
    </form>
  ) : (
    <p className="admin-hint">Loading room filters...</p>
  );

  return (
    <>
      <AdvisingDirectoryLayout
        title="Find a Room"
        className="rooms-directory"
        busy={busy}
        filters={filters}
        onResetFilters={() => {
          window.clearTimeout(searchTimer.current);
          const defaults = defaultFiltersFromMeta(meta);
          setForm(defaults);
          if (defaults.date) void search(defaults, 1, result?.limit || 25);
        }}
        headerStudentCount={result ? `${result.total} rooms available` : "Campus rooms"}
        headerSearch={
          <TableSearch
            label="Search by room name"
            onSubmit={handleRoomNameSubmit}
            onClear={handleRoomNameClear}
          >
            <input
              name="search"
              value={form.search}
              onChange={handleRoomNameChange}
              placeholder="Room name (e.g. B2.202, H1)"
              maxLength={100}
            />
          </TableSearch>
        }
        filterAdjacentAction={
          <div className="room-header-links">
            <Link className="page-back-button" to="/my/room-reservations">My reservations</Link>
            {user.role === "ADMINISTRATOR" && <Link className="page-back-button" to="/admin/rooms">Manage rooms</Link>}
          </div>
        }
      >
        {metaError && (
          <p role="alert" className="room-banner is-error">
            {metaError}{" "}
            <button className="secondary-button" onClick={() => window.location.reload()}>Retry</button>
          </p>
        )}
        {error && <p className="room-banner is-error" role="alert">{error}</p>}
        {submittedNotice && (
          <p className="room-banner is-success" role="status">
            Request submitted for <strong>{submittedNotice.roomCode}</strong> on {formatDate(submittedNotice.date)} ({formatSlotRange(submittedNotice.firstSlot, submittedNotice.lastSlot)}).{" "}
            <strong>{submittedNotice.statusNotice}</strong>{" "}
            <Link to="/my/room-reservations">View my reservations</Link>
          </p>
        )}
        {busy && result && <ContentSkeleton refreshing label="Checking room availability..." />}
        {result?.total === 0 ? (
          <p className="admin-hint">No rooms match this search. Try another date, slot or building.</p>
        ) : (result || busy || (!meta && !metaError)) ? (
          <SearchRoomTable
            rooms={result?.rooms}
            loading={!result}
            staff={user.role !== "STUDENT"}
            onRequest={(room) => setRequestRoom(room)}
          />
        ) : null}
        <Pagination result={result} busy={busy} onPage={(page, limit) => search(searched, page, limit)} />
      </AdvisingDirectoryLayout>

      {requestRoom && searched && (
        <ReservationRequestModal
          room={requestRoom}
          searched={searched}
          onClose={() => setRequestRoom(null)}
          onSubmitted={(data) => {
            setRequestRoom(null);
            setSubmittedNotice({
              roomCode: data.reservation.room?.code || requestRoom.code,
              date: data.reservation.date,
              firstSlot: data.reservation.firstSlot,
              lastSlot: data.reservation.lastSlot,
              statusNotice: data.statusNotice || "Pending approval — room not reserved",
            });
            operationToast.success({
              key: `room-request:${data.reservation._id}`,
              title: "Reservation request submitted",
              description: "Pending approval — room not reserved.",
            });
          }}
        />
      )}
    </>
  );
}

export function RoomManagementPage() {
  const [result, setResult] = useState(null);
  const [meta, setMeta] = useState(null);
  const [form, setForm] = useState({ search: "", building: "", section: "", floor: "", roomType: "", isBookable: "" });
  const [applied, setApplied] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [editingRoom, setEditingRoom] = useState(null);
  const searchTimer = useRef(null);

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      getRooms({ page: 1, limit: 25 }, { signal: controller.signal }),
      getRoomMetadata({ signal: controller.signal }),
    ])
      .then(([rooms, metadata]) => {
        setResult(rooms.data);
        setMeta(metadata.data);
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(errorMessage(err));
      });
    return () => {
      controller.abort();
      window.clearTimeout(searchTimer.current);
    };
  }, []);

  const load = async (page = 1, limit = result?.limit || 25, query = applied) => {
    const { data } = await getRooms(clean({ ...query, page, limit }));
    setResult(data);
    setApplied(query);
  };

  const act = async (action) => {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await action();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const toggle = (room, key) =>
    act(async () => {
      const { data } = await updateRoom(room._id, { [key]: !room[key] });
      setResult((old) => ({
        ...old,
        rooms: old.rooms.map((item) => (item._id === room._id ? data.room : item)),
      }));
      const statusText =
        key === "isActive"
          ? data.room.isActive ? "included in searches" : "excluded from searches"
          : key === "isVisibleToStudents"
            ? data.room.isVisibleToStudents ? "visible to students" : "hidden from students"
            : data.room.isBookable ? "open for reservations" : "closed to reservations";
      setMessage(`${room.code}: ${statusText}.`);
    });

  const reset = () => {
    window.clearTimeout(searchTimer.current);
    const next = { search: "", building: "", section: "", floor: "", roomType: "", isBookable: "" };
    setForm(next);
    void act(() => load(1, result?.limit || 25, next));
  };

  const handleFilterChange = (event) => {
    setForm((old) => ({ ...old, [event.target.name]: event.target.value }));
  };

  const handleRoomNameChange = (event) => {
    const value = event.target.value;
    setForm((old) => ({ ...old, search: value }));
    window.clearTimeout(searchTimer.current);
    const next = { ...applied, search: value };
    searchTimer.current = window.setTimeout(() => {
      void act(() => load(1, result?.limit || 25, next));
    }, 250);
  };

  const handleRoomNameSubmit = (event) => {
    event.preventDefault();
    window.clearTimeout(searchTimer.current);
    void act(() => load(1, result?.limit || 25, { ...applied, search: form.search }));
  };

  const handleRoomNameClear = () => {
    window.clearTimeout(searchTimer.current);
    setForm((old) => ({ ...old, search: "" }));
    void act(() => load(1, result?.limit || 25, { ...applied, search: "" }));
  };

  const filters = meta && (
    <form className="room-filters" onSubmit={(event) => { event.preventDefault(); void act(() => load(1, result?.limit || 25, form)); }}>
      <RoomTypeFilter meta={meta} value={form.roomType} onChange={handleFilterChange} />
      <label>
        Bookable
        <select aria-label="Bookable" name="isBookable" value={form.isBookable} onChange={handleFilterChange}>
          <option value="">All rooms</option>
          <option value="true">Bookable only</option>
          <option value="false">Not bookable</option>
        </select>
      </label>
      <LocationFilters meta={meta} form={form} onChange={handleFilterChange} />
      <button className="primary-button" disabled={busy}>Apply filters</button>
    </form>
  );

  return (
    <>
      <AdvisingDirectoryLayout
        title="Manage Rooms"
        className="rooms-directory"
        busy={busy}
        filters={filters}
        onResetFilters={reset}
        headerStudentCount={result ? `${result.total} rooms` : "Loading..."}
        headerSearch={
          <TableSearch
            label="Search by room name"
            onSubmit={handleRoomNameSubmit}
            onClear={handleRoomNameClear}
          >
            <input
              name="search"
              value={form.search}
              onChange={handleRoomNameChange}
              placeholder="Room name (e.g. B2.202, H1)"
              maxLength={100}
            />
          </TableSearch>
        }
        filterAdjacentAction={
          <div className="room-header-links">
            <Link className="page-back-button" to="/room-closures">Room Closures</Link>
          </div>
        }
      >
        {error && (
          <p className="room-banner is-error" role="alert">
            {error}{" "}
            <button className="secondary-button" disabled={busy} onClick={() => act(() => load(result?.page || 1))}>
              Reload rooms
            </button>
          </p>
        )}
        {message && <p className="room-banner is-success" role="status">{message}</p>}
        {busy && <ContentSkeleton refreshing label="Updating rooms..." />}
        {result?.total === 0 ? (
          <p className="admin-hint">No rooms match these filters.</p>
        ) : (
          <ManagementRoomTable
            rooms={result?.rooms}
            loading={!result && !error}
            busy={busy}
            onToggle={toggle}
            onEdit={(room) => setEditingRoom(room)}
          />
        )}
        <Pagination result={result} busy={busy} onPage={(page, limit) => act(() => load(page, limit))} />
      </AdvisingDirectoryLayout>

      {editingRoom && (
        <EditRoomModal
          room={editingRoom}
          meta={meta}
          onClose={() => setEditingRoom(null)}
          onSaved={(updatedRoom) => {
            setEditingRoom(null);
            setResult((old) => ({
              ...old,
              rooms: old.rooms.map((item) => (item._id === updatedRoom._id ? updatedRoom : item)),
            }));
            setMessage(`${updatedRoom.code}: settings updated.`);
            operationToast.success({
              key: `room-update:${updatedRoom._id}`,
              title: "Room settings saved",
              description: `${updatedRoom.code} updated.`,
            });
          }}
        />
      )}
    </>
  );
}
