import { useEffect, useRef, useState } from "react";
import { DateTime } from "luxon";
import { getApiErrorMessage } from "../api/authApi";
import { createPlannerTask, updatePlannerTask, deletePlannerTask, savePlannerCategory, deletePlannerCategory } from "../api/plannerApi";
import DatePicker from "../components/DatePicker";
import DateTimeInput from "../components/DateTimeInput";

const ZONE = "Africa/Cairo";
const animateInvalidField = event => {
  const field = event.target.closest(".rounded-date-picker")?.querySelector(".rounded-date-trigger") || event.target;
  if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    field.getAnimations().forEach(animation => animation.cancel());
    field.animate([0, -5, 5, -4, 4, 0].map(x => ({ transform: `translateX(${x}px)` })), { duration: 360, easing: "ease-in-out" });
  }
};
export function PlannerDialog({ title, children, onClose, busy = false }) {
  const ref = useRef(null);
  const [ready, setReady] = useState(false);
  const [returnFocus] = useState(() => document.activeElement);
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => {
      dialog.close();
      if (returnFocus?.isConnected) returnFocus.focus();
      else document.querySelector(".planner-add-button")?.focus();
    };
  }, [returnFocus]);
  return <dialog ref={ref} className="planner-dialog directory-scrollbar" aria-label={title}
    onToggle={event => { if (event.currentTarget.open) setReady(true); }}
    onKeyDownCapture={event => {
      if (event.key !== "Escape") return;
      const popup = ref.current.querySelector(".rounded-calendar:popover-open");
      if (popup) {
        event.preventDefault(); event.stopPropagation(); popup.hidePopover();
        popup.closest(".rounded-date-picker")?.querySelector(".rounded-date-calendar-button")?.focus();
      } else if (event.target.classList.contains("time-wheel-edit")) event.preventDefault();
      else if (!event.target.matches("select:open")) {
        event.preventDefault(); event.stopPropagation();
        if (!busy) onClose();
      }
    }}
    onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}
    onClick={event => {
      if (busy || event.target !== event.currentTarget) return;
      const rect = event.currentTarget.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) onClose();
    }}>
    <header><h2>{title}</h2><button className="planner-icon-button" type="button" aria-label={`Close ${title}`} disabled={busy} onClick={onClose}>✕</button></header>
    {ready && children}
  </dialog>;
}

export function PlannerTaskEditor({ task, categories, onClose, onSaved }) {
  const [form, setForm] = useState(() => ({ title: task?.title || "", description: task?.description || "", dueDate: task?.dueDate || "", category: task?.category || "", durationMinutes: task?.durationMinutes || 60,
    scheduledStart: task?.suggestedStart || (task?.scheduledStart ? DateTime.fromISO(task.scheduledStart, { zone: ZONE }).toFormat("yyyy-LL-dd'T'HH:mm") : ""), completed: task?.completed || false }));
  const [requestId] = useState(() => crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [deleting, setDeleting] = useState(false);
  const submitting = useRef(false);
  const set = event => setForm(value => ({ ...value, [event.target.name]: event.target.type === "checkbox" ? event.target.checked : event.target.value }));
  const save = async event => {
    event.preventDefault();
    if (submitting.current) return;
    setError("");
    const date = form.scheduledStart && DateTime.fromISO(form.scheduledStart, { zone: ZONE });
    if (date && (!date.isValid || date.toFormat("yyyy-LL-dd'T'HH:mm") !== form.scheduledStart)) { setError("Choose a valid Cairo time. That time may fall within a daylight-saving change."); return; }
    if (date && date.minute % 15 !== 0) { setError("Choose a time in 15-minute increments: 00, 15, 30 or 45 minutes."); return; }
    submitting.current = true; setBusy(true);
    try {
      const data = { ...form, title: form.title.trim(), description: form.description.trim(), category: form.category || null, dueDate: form.dueDate || null, durationMinutes: Number(form.durationMinutes), scheduledStart: date ? date.toUTC().toISO() : null };
      if (task?.id) await updatePlannerTask(task, data);
      else await createPlannerTask({ ...data, requestId });
      onSaved(form.completed ? "done" : data.scheduledStart ? "todo" : "pending"); onClose();
    } catch (err) { setError(getApiErrorMessage(err, "Unable to save the task.")); }
    finally { submitting.current = false; setBusy(false); }
  };
  const remove = async () => {
    if (submitting.current) return;
    submitting.current = true; setBusy(true); setError("");
    try { await deletePlannerTask(task); onSaved(); onClose(); }
    catch (err) { setError(getApiErrorMessage(err, "Unable to delete the task.")); }
    finally { submitting.current = false; setBusy(false); }
  };
  const locked = Boolean(task?.completed && form.completed);
  return <PlannerDialog title={task?.id ? "Task details" : task?.suggestedStart ? "Schedule task" : "New task"} onClose={onClose} busy={busy}>
    <form onSubmit={save} onInvalid={animateInvalidField} className="planner-form">
      {error && <p className="planner-error" role="alert">{error}</p>}
      <label>Title<input name="title" value={form.title} onChange={set} maxLength={160} required autoFocus disabled={busy} /></label>
      <label>Description<textarea name="description" value={form.description} onChange={set} maxLength={4000} rows={3} disabled={busy} /></label>
      <div className="planner-form-row">
        <div className="planner-field"><label htmlFor="planner-due-date">Due date (optional)</label><DatePicker id="planner-due-date" name="dueDate" label="Due date" value={form.dueDate} onChange={set} disabled={busy} /></div>
        <label>Category<select name="category" value={form.category} onChange={set} disabled={busy}><option value="">Uncategorized</option>{categories.map(item => <option key={item._id} value={item._id}>{item.name}</option>)}</select></label>
      </div>
      <div className="planner-form-row">
        <label>Duration (minutes)<input name="durationMinutes" type="number" min={15} max={1440} step={15} value={form.durationMinutes} onChange={set} required disabled={busy || locked} /></label>
        <div className="planner-field"><label htmlFor="planner-scheduled-start">Schedule (Cairo time)</label><DateTimeInput styledCalendar id="planner-scheduled-start" name="scheduledStart" value={form.scheduledStart} onChange={set} disabled={busy || locked} /></div>
      </div>
      <p className="planner-hint">Leave the scheduled time empty to keep this task in Pending. The due date is a separate deadline.</p>
      <label className="planner-checkbox"><input type="checkbox" name="completed" checked={form.completed} onChange={set} disabled={busy} />Mark as done</label>
      {task?.createdAt && <p className="planner-hint">Created {DateTime.fromISO(task.createdAt, { zone: ZONE }).toLocaleString(DateTime.DATE_MED)}</p>}
      {deleting ? <div className="planner-delete-confirm"><p>Delete this task and its calendar block?</p><button type="button" className="planner-danger" disabled={busy} onClick={remove}>{busy ? "Deleting…" : "Confirm delete"}</button><button type="button" disabled={busy} onClick={() => setDeleting(false)}>Keep task</button></div> : <footer>
        {task?.id && <button type="button" className="planner-danger" disabled={busy} onClick={() => setDeleting(true)}>Delete task</button>}
        <button type="button" disabled={busy} onClick={onClose}>Cancel</button>
        <button type="submit" className="planner-primary" disabled={busy}>{busy ? "Saving…" : "Save task"}</button>
      </footer>}
    </form>
  </PlannerDialog>;
}

export function PlannerCategoryManager({ categories, onClose, onSaved }) {
  const [editing, setEditing] = useState(null);
  const [name, setName] = useState("");
  const [color, setColor] = useState("#087f8c");
  const [deleting, setDeleting] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const lock = useRef(false);
  const reset = () => { setEditing(null); setName(""); setColor("#087f8c"); };
  const run = async operation => {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError("");
    try { await operation(); reset(); setDeleting(null); await onSaved(); }
    catch (err) { setError(getApiErrorMessage(err, "Unable to update categories.")); }
    finally { lock.current = false; setBusy(false); }
  };
  return <PlannerDialog title="Categories" onClose={onClose} busy={busy}>
    <p className="planner-hint">Choose a name and color. Categories are private to your Planner.</p>
    {error && <p className="planner-error" role="alert">{error}</p>}
    <ul className="planner-category-list">{categories.map(item => <li key={item._id}>
      <span className="planner-color-dot" style={{ backgroundColor: item.color }} /><span>{item.name}</span>
      <button type="button" disabled={busy} aria-label={`Edit ${item.name}`} onClick={() => { setEditing(item); setName(item.name); setColor(item.color); setDeleting(null); }}>Edit</button>
      <button type="button" className="planner-danger" disabled={busy} aria-label={`Delete ${item.name}`} onClick={() => setDeleting(item)}>Delete</button>
    </li>)}</ul>
    {!categories.length && <p className="planner-empty">No categories yet. Add your first one below.</p>}
    {deleting ? <div className="planner-delete-confirm"><p>Delete “{deleting.name}”? Its tasks will become uncategorized.</p><button type="button" className="planner-danger" disabled={busy} onClick={() => run(() => deletePlannerCategory(deleting))}>Confirm delete category</button><button type="button" disabled={busy} onClick={() => setDeleting(null)}>Keep category</button></div> : <form className="planner-form" onInvalid={animateInvalidField} onSubmit={event => { event.preventDefault(); run(() => savePlannerCategory(editing, { name: name.trim(), color })); }}>
      <div className="planner-category-form"><label>{editing ? "Category name" : "New category"}<input value={name} onChange={event => setName(event.target.value)} maxLength={60} required disabled={busy} /></label><label>Color<input type="color" value={color} onChange={event => setColor(event.target.value)} disabled={busy} /></label></div>
      <footer>{editing && <button type="button" disabled={busy} onClick={reset}>Cancel editing</button>}<button type="submit" className="planner-primary" disabled={busy}>{busy ? "Saving…" : editing ? "Save category" : "Add category"}</button></footer>
    </form>}
  </PlannerDialog>;
}
