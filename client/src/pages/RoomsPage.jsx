import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import AdvisingDirectoryLayout from "./AdvisingDirectoryLayout";
import DirectoryPagination from "../components/DirectoryPagination";
import ContentSkeleton, { SkeletonRows } from "../components/ContentSkeleton";
import DatePicker from "../components/DatePicker";
import { useAuth } from "../context/useAuth";
import { formatDate } from "../utils/dateFormat";
import { findAvailableRooms, getRoomMetadata, getRooms, importCampusRooms, updateRoom } from "../api/roomApi";
import "./rooms.css";

const errorMessage = (error) => error.response?.data?.message || "Unable to load rooms. Please try again.";
const initialFilters = { date: "", firstSlot: "1", lastSlot: "1", building: "", section: "", floor: "" };
const clean = (values) => Object.fromEntries(Object.entries(values).filter(([, value]) => value !== ""));

function Pagination({ result, busy, onPage }) {
  if (!result) return null;
  return <DirectoryPagination noun="rooms" label="Room results pages" busy={busy} arrows firstPage pagination={{
    page: result.page, pageSize: result.limit, total: result.total,
    totalPages: Math.max(1, Math.ceil(result.total / result.limit)), firstIndex: (result.page - 1) * result.limit,
    pageTo: (page) => onPage(page, result.limit), changePageSize: (limit) => onPage(1, limit),
  }} />;
}

function RoomTable({ rooms = [], loading = false, busy, management = false, staff = false, onToggle }) {
  const columns = ["Room", "Building", "Section", "Floor", "Room number", ...(management ? ["Active", "Visible to students"] : staff ? ["Student visibility"] : [])];
  return <div className="advisor-plans-table-wrap rooms-table-wrap" role="region" aria-label={management ? "Room catalogue" : "Available rooms"} tabIndex={0}>
    {loading && <span className="skeleton-status" role="status">Loading rooms...</span>}
    <table className="advisor-plans-table advisor-directory-table advising-table rooms-table" aria-labelledby="advisor-directory-heading">
      <thead><tr>{columns.map((column) => <th key={column} scope="col">{column}</th>)}</tr></thead>
      <tbody>
        {loading && <SkeletonRows columns={columns.length} matchTable secondaryColumns={[]} />}
        {rooms.map((room) => <tr key={room._id}>
          <td><strong>{room.code}</strong></td><td>{room.building ?? "—"}</td><td>{room.section ?? "—"}</td><td>{room.floor ?? "—"}</td><td>{room.roomNumber ?? "—"}</td>
          {management ? ["isActive", "isVisibleToStudents"].map((key) => <td key={key}><label className="room-toggle"><input type="checkbox" checked={room[key]} disabled={busy}
            onChange={() => onToggle(room, key)} aria-label={`${key === "isActive" ? "Active" : "Visible to students"} ${room.code}`} /><span>{room[key] ? "Yes" : "No"}</span></label></td>)
            : staff && <td>{room.isVisibleToStudents ? "Visible" : "Hidden"}</td>}
        </tr>)}
      </tbody>
    </table>
  </div>;
}

function LocationFilters({ meta, form, onChange }) {
  return [['building', 'Building', meta.buildings], ['section', 'Section', meta.sections], ['floor', 'Floor', meta.floors]].map(([name, label, values]) =>
    <label key={name}>{label}<select aria-label={label} name={name} value={form[name]} onChange={onChange}><option value="">All {label.toLowerCase()}s</option>{values.map((value) => <option key={value} value={value}>{value}</option>)}</select></label>);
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
  const request = useRef(null);
  useEffect(() => {
    const controller = new AbortController();
    getRoomMetadata({ signal: controller.signal }).then(({ data }) => { setMeta(data); setForm((old) => ({ ...old, date: old.date || data.today })); })
      .catch((err) => { if (!controller.signal.aborted) setMetaError(errorMessage(err)); });
    return () => { controller.abort(); request.current?.abort(); };
  }, []);
  const change = (event) => {
    const { name, value } = event.target;
    setForm((old) => ({ ...old, [name]: value, ...(name === "firstSlot" && Number(value) > Number(old.lastSlot) ? { lastSlot: value } : {}) }));
  };
  const search = async (query = form, page = 1, limit = 25) => {
    request.current?.abort();
    const controller = new AbortController(); request.current = controller;
    setBusy(true); setError("");
    try {
      const { data } = await findAvailableRooms(clean({ ...query, page, limit }), { signal: controller.signal });
      if (!controller.signal.aborted) { setResult(data); setSearched(query); }
    } catch (err) { if (!controller.signal.aborted) { setError(errorMessage(err)); setResult(null); } }
    finally { if (!controller.signal.aborted) setBusy(false); }
  };
  const filters = meta ? <form className="room-filters" onSubmit={(event) => { event.preventDefault(); void search(); }}>
    <div><label htmlFor="room-date">Date</label><DatePicker id="room-date" name="date" label="Date" value={form.date} onChange={change} min={meta.today} required /></div>
    <label>First slot<select aria-label="First slot" name="firstSlot" value={form.firstSlot} onChange={change}>{meta.slots.map((slot) => <option key={slot.number} value={slot.number}>Slot {slot.number} · {slot.start}–{slot.end}</option>)}</select></label>
    <label>Last slot<select aria-label="Last slot" name="lastSlot" value={form.lastSlot} onChange={change}>{meta.slots.filter((slot) => slot.number >= Number(form.firstSlot)).map((slot) => <option key={slot.number} value={slot.number}>Slot {slot.number} · {slot.start}–{slot.end}</option>)}</select></label>
    <LocationFilters meta={meta} form={form} onChange={change} />
    <button className="primary-button" disabled={busy}>{busy ? "Searching..." : "Find free rooms"}</button>
  </form> : <p className="admin-hint">Loading room filters...</p>;
  return <AdvisingDirectoryLayout title="Find a Room" className="rooms-directory" busy={busy} filters={filters}
    onResetFilters={() => setForm({ ...initialFilters, date: meta?.today || "" })}
    headerStudentCount={result ? `${result.total} rooms available` : "Campus rooms"}
    filterAdjacentAction={user.role === "ADMINISTRATOR" ? <Link className="page-back-button" to="/admin/rooms">Manage rooms</Link> : null}>
    <p className="admin-hint room-intro">Choose a date and consecutive slots in Filters. Times are in Cairo local time.</p>
    <p className="admin-hint room-note">Based on published classes and meetings with recognizable room locations. Biweekly classes block both weeks; unrecorded events are not included. Searching does not reserve a room.</p>
    {metaError && <p role="alert" className="feedback feedback-error">{metaError} <button className="secondary-button" onClick={() => window.location.reload()}>Retry</button></p>}
    {error && <p className="feedback feedback-error" role="alert">{error}</p>}
    {busy && result && <ContentSkeleton refreshing label="Checking room availability..." />}
    {result && <p className="admin-hint" role="status">Results for {formatDate(searched.date)}, slots {searched.firstSlot}–{searched.lastSlot}{searched.building ? `, building ${searched.building}` : ""}{searched.section ? `, section ${searched.section}` : ""}{searched.floor !== "" ? `, floor ${searched.floor}` : ""}.</p>}
    {result?.total === 0 ? <p className="admin-hint">No rooms match this search. Try another date, slot or building.</p>
      : (result || busy) ? <RoomTable rooms={result?.rooms} loading={busy && !result} staff={user.role !== "STUDENT"} />
      : !error && <p className="admin-hint">Open Filters to find available rooms.</p>}
    <Pagination result={result} busy={busy} onPage={(page, limit) => search(searched, page, limit)} />
  </AdvisingDirectoryLayout>;
}

export function RoomManagementPage() {
  const [result, setResult] = useState(null);
  const [meta, setMeta] = useState(null);
  const [form, setForm] = useState({ building: "", section: "", floor: "" });
  const [applied, setApplied] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    Promise.all([getRooms({ page: 1, limit: 25 }, { signal: controller.signal }), getRoomMetadata({ signal: controller.signal })])
      .then(([rooms, metadata]) => { setResult(rooms.data); setMeta(metadata.data); }).catch((err) => { if (!controller.signal.aborted) setError(errorMessage(err)); });
    return () => controller.abort();
  }, []);
  const load = async (page = 1, limit = result?.limit || 25, query = applied) => {
    const { data } = await getRooms(clean({ ...query, page, limit })); setResult(data); setApplied(query);
  };
  const act = async (action) => {
    setBusy(true); setError(""); setMessage("");
    try { await action(); } catch (err) { setError(errorMessage(err)); } finally { setBusy(false); }
  };
  const toggle = (room, key) => act(async () => {
    const { data } = await updateRoom(room._id, { [key]: !room[key] });
    setResult((old) => ({ ...old, rooms: old.rooms.map((item) => item._id === room._id ? data.room : item) }));
    setMessage(`${room.code}: ${key === "isActive" ? (data.room.isActive ? "included in searches" : "excluded from searches") : (data.room.isVisibleToStudents ? "visible to students" : "hidden from students")}.`);
  });
  const reset = () => { const next = { building: "", section: "", floor: "" }; setForm(next); void act(() => load(1, result?.limit || 25, next)); };
  const filters = meta && <form className="room-filters" onSubmit={(event) => { event.preventDefault(); void act(() => load(1, result?.limit || 25, form)); }}>
    <LocationFilters meta={meta} form={form} onChange={(event) => setForm((old) => ({ ...old, [event.target.name]: event.target.value }))} />
    <button className="primary-button" disabled={busy}>Apply filters</button>
  </form>;
  return <AdvisingDirectoryLayout title="Manage Rooms" className="rooms-directory" busy={busy} filters={filters} onResetFilters={reset}
    headerStudentCount={result ? `${result.total} rooms` : "Loading..."}
    filterAdjacentAction={<Link className="page-back-button" to="/rooms">Find a Room</Link>}>
    <div className="room-seed-actions"><p className="admin-hint">Load the bundled room catalogue. Existing room settings are preserved.</p><button className="secondary-button" disabled={busy} onClick={() => act(async () => {
      const { data } = await importCampusRooms(); await load(); const metadata = await getRoomMetadata(); setMeta(metadata.data);
      setMessage(`${data.inserted} rooms imported; ${data.existing} already existed.`);
    })}>Load room seed</button></div>
    <p className="admin-hint room-note">Active rooms appear in searches. Hidden rooms remain visible to staff, but not students. These settings do not change existing class timetables.</p>
    {error && <p className="feedback feedback-error" role="alert">{error} <button className="secondary-button" disabled={busy} onClick={() => act(() => load(result?.page || 1))}>Reload rooms</button></p>}
    {message && <p className="feedback feedback-success" role="status">{message}</p>}
    {busy && <ContentSkeleton refreshing label="Updating rooms..." />}
    {result?.total === 0 ? <p className="admin-hint">No rooms match these filters. Clear the filters or load the room seed if the catalogue is empty.</p>
      : <RoomTable rooms={result?.rooms} loading={!result && !error} busy={busy} management onToggle={toggle} />}
    <Pagination result={result} busy={busy} onPage={(page, limit) => act(() => load(page, limit))} />
  </AdvisingDirectoryLayout>;
}
