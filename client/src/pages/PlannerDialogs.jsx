import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { DateTime } from "luxon";
import { getApiErrorMessage } from "../api/authApi";
import { createPlannerTask, updatePlannerTask, deletePlannerTask, savePlannerCategory, deletePlannerCategory } from "../api/plannerApi";
import DatePicker from "../components/DatePicker";
import EditableTimeInput, { NumberWheel } from "../components/EditableTimeInput";
import PlannerColorPicker from "./PlannerColorPicker";

const ZONE = "Africa/Cairo";
const DURATIONS = [null, ...Array.from({ length: 96 }, (_, index) => (index + 1) * 15)];
const shakeField = field => {
  if (field && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    field.getAnimations().forEach(animation => animation.cancel());
    field.animate([0, -5, 5, -4, 4, 0].map(x => ({ transform: `translateX(${x}px)` })), { duration: 360, easing: "ease-in-out" });
  }
};
const animateInvalidField = event => shakeField(event.target.closest(".rounded-date-picker")?.querySelector(".rounded-date-trigger") || event.target);
export function PlannerDialog({ title, subtitle, children, onClose, busy = false, headerAction }) {
  const ref = useRef(null);
  const backdropPress = useRef(false);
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
      const colorPicker = ref.current.querySelector('.planner-color-trigger[aria-expanded="true"]');
      if (colorPicker && !busy) { event.preventDefault(); event.stopPropagation(); colorPicker.click(); colorPicker.focus(); return; }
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
    onPointerDown={event => {
      const rect = event.currentTarget.getBoundingClientRect();
      backdropPress.current = event.target === event.currentTarget && (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom);
    }}
    onClick={event => {
      const startedOutside = backdropPress.current;
      backdropPress.current = false;
      if (busy || event.target !== event.currentTarget || !startedOutside) return;
      const rect = event.currentTarget.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) onClose();
    }}>
    <header><div className="planner-dialog-heading"><h2>{title}</h2>{subtitle && <p className="planner-dialog-subtitle">{subtitle}</p>}</div><div className="planner-dialog-header-actions">{headerAction}<button className="planner-icon-button" type="button" aria-label={`Close ${title}`} disabled={busy} onClick={onClose}>✕</button></div></header>
    {ready && children}
  </dialog>;
}

function PlannerDescription(props) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const description = ref.current;
    const dialog = description.closest("dialog");
    const form = description.closest("form");
    const minimumHeight = parseFloat(getComputedStyle(description).minHeight);
    let frame = null;
    const limitHeight = () => {
      const style = getComputedStyle(dialog);
      const availableHeight = parseFloat(style.maxHeight) - parseFloat(style.borderTopWidth) - parseFloat(style.borderBottomWidth);
      const remainingHeight = availableHeight - (dialog.scrollHeight - description.offsetHeight);
      const maximum = `${Math.max(minimumHeight, Math.min(160, Math.floor(remainingHeight) - 4))}px`;
      if (description.style.maxHeight !== maximum) description.style.maxHeight = maximum;
    };
    const scheduleLimit = () => {
      if (frame !== null) return;
      frame = window.requestAnimationFrame(() => { frame = null; limitHeight(); });
    };
    limitHeight();
    const observer = new ResizeObserver(scheduleLimit);
    observer.observe(form);
    observer.observe(dialog);
    window.addEventListener("resize", scheduleLimit);
    return () => { observer.disconnect(); window.removeEventListener("resize", scheduleLimit); if (frame !== null) window.cancelAnimationFrame(frame); };
  }, []);
  return <textarea ref={ref} {...props} />;
}

export function PlannerTaskEditor({ task, categories, onClose, onSaved }) {
  const schedulingRef = useRef(null);
  const pendingDateRef = useRef(null);
  const pendingDateOrigin = useRef(null);
  const [placement, setPlacement] = useState(() => task?.completed ? "done" : task?.scheduleRequested || task?.suggestedStart || task?.scheduledStart ? "scheduled" : "pending");
  useLayoutEffect(() => {
    const origin = pendingDateOrigin.current;
    pendingDateOrigin.current = null;
    const field = placement === "pending" ? pendingDateRef.current
      : schedulingRef.current?.querySelector(".date-time-input-inline .planner-field");
    if (!origin || !field || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const destination = field.getBoundingClientRect();
    const contentTop = destination.top + parseFloat(getComputedStyle(field).paddingTop);
    const animation = field.animate([
      { width: `${origin.width}px`, transform: `translate(${origin.left - destination.left}px, ${origin.top - contentTop}px)`, zIndex: 1 },
      { width: `${destination.width}px`, transform: "translate(0, 0)", zIndex: 1 },
    ], { duration: 300, easing: "cubic-bezier(.16, 1, .3, 1)" });
    return () => animation.cancel();
  }, [placement]);
  const scheduling = placement === "scheduled";
  const showTiming = placement !== "pending";
  const [form, setForm] = useState(() => {
    const start = task?.suggestedStart || (task?.scheduledStart ? DateTime.fromISO(task.scheduledStart, { zone: ZONE }).toFormat("yyyy-LL-dd'T'HH:mm") : "");
    return { title: task?.title || "", description: task?.description || "", dueDate: task?.dueDate || "", category: task?.category || "",
      durationMinutes: task?.durationMinutes === undefined ? task?.id ? 60 : null : task.durationMinutes,
      scheduledDate: task?.suggestedStart ? start.split("T")[0] : task?.scheduledDate || start.split("T")[0] || "",
      scheduledTime: start.split("T")[1] || task?.scheduledTime || null };
  });
  const [requestId] = useState(() => crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const choosePlacement = value => {
    const source = value !== placement && (value === "pending" || placement === "pending")
      ? placement === "pending" ? pendingDateRef.current : schedulingRef.current?.querySelector(".date-time-input-inline .planner-field") : null;
    const bounds = source?.getBoundingClientRect();
    pendingDateOrigin.current = bounds ? { left: bounds.left, top: bounds.top + parseFloat(getComputedStyle(source).paddingTop), width: bounds.width } : null;
    setPlacement(value); setSubmitted(false); setError("");
  };
  const submitting = useRef(false);
  const set = event => setForm(value => ({ ...value, [event.target.name]: event.target.value }));
  const validateTiming = element => {
    setSubmitted(true);
    if (!scheduling) return;
    if (form.scheduledTime === null) shakeField(element.querySelector(".planner-time-control > .editable-time-input"));
    if (form.durationMinutes === null) shakeField(element.querySelector(".planner-duration-input"));
  };
  const save = async event => {
    event.preventDefault();
    if (submitting.current) return;
    setError("");
    validateTiming(event.currentTarget);
    if (scheduling && (!form.scheduledDate || form.scheduledTime === null || form.durationMinutes === null)) { setError("Choose a date, time and duration to schedule this task."); return; }
    const local = showTiming && form.scheduledDate && form.scheduledTime ? `${form.scheduledDate}T${form.scheduledTime}` : null;
    const date = local && DateTime.fromISO(local, { zone: ZONE });
    if (date && (!date.isValid || date.toFormat("yyyy-LL-dd'T'HH:mm") !== local)) { setError("Choose a valid Cairo time. That time may fall within a daylight-saving change."); return; }
    if (date && date.minute % 15 !== 0) { setError("Choose a time in 15-minute increments: 00, 15, 30 or 45 minutes."); return; }
    submitting.current = true; setBusy(true);
    try {
      const data = { ...form, completed: placement === "done", title: form.title.trim(), description: form.description.trim(), category: form.category || null, dueDate: form.dueDate || null,
        durationMinutes: form.durationMinutes === null ? null : Number(form.durationMinutes), scheduledDate: form.scheduledDate || null, scheduledTime: showTiming ? form.scheduledTime : null };
      const response = task?.id ? await updatePlannerTask(task, data) : await createPlannerTask({ ...data, requestId });
      onSaved(data.completed ? "done" : scheduling ? "todo" : "pending", response.data.task); onClose();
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
  return <PlannerDialog title={task?.id ? "Task details" : task?.suggestedStart ? "Schedule task" : "New task"} subtitle={task?.createdAt ? `Created ${DateTime.fromISO(task.createdAt, { zone: ZONE }).toLocaleString(DateTime.DATE_MED)}` : undefined} onClose={onClose} busy={busy}>
    <form onSubmit={save} onInvalid={event => { animateInvalidField(event); validateTiming(event.currentTarget); }} className="planner-form">
      {error && <p className="planner-error" role="alert">{error}</p>}
      <label><span className="planner-required-label">Title <span aria-hidden="true">*</span></span><input name="title" value={form.title} onChange={set} onInvalid={event => { event.preventDefault(); event.currentTarget.focus(); }} maxLength={160} required autoFocus disabled={busy} /></label>
      <label>Description<PlannerDescription name="description" value={form.description} onChange={set} maxLength={4000} rows={3} disabled={busy} /></label>
      <div className="planner-form-row">
        <div className="planner-field"><label htmlFor="planner-due-date">Due date</label><DatePicker id="planner-due-date" name="dueDate" label="Due date" value={form.dueDate} onChange={set} disabled={busy} /></div>
        <label>Category<select name="category" value={form.category} onChange={set} disabled={busy}><option value="">Uncategorized</option>{categories.map(item => <option key={item._id} value={item._id}>{item.name}</option>)}</select></label>
      </div>
      <div className="planner-scheduling" ref={schedulingRef}>
        <fieldset className="planner-placement" disabled={busy}>
          <legend>Task placement</legend>
          <div className="planner-placement-options">
            <label><input type="radio" name="placement" value="pending" checked={placement === "pending"} onChange={() => choosePlacement("pending")} /><span>Place in Pending</span></label>
            <label><input type="radio" name="placement" value="scheduled" checked={scheduling} onChange={() => choosePlacement("scheduled")} /><span>Schedule task</span></label>
            <label><input type="radio" name="placement" value="done" checked={placement === "done"} onChange={() => choosePlacement("done")} /><span>Mark as done</span></label>
          </div>
        </fieldset>
        {!showTiming && <div ref={pendingDateRef} className="planner-field planner-pending-date"><label htmlFor="planner-pending-date">Date</label><DatePicker id="planner-pending-date" name="scheduledDate" label="Pending task date" value={form.scheduledDate} onChange={set} disabled={busy} /></div>}
        <div className={`planner-schedule-reveal${showTiming ? " is-expanded" : ""}`} inert={!showTiming} aria-hidden={!showTiming}>
        <div className="planner-schedule-clip"><div className="planner-form-row planner-schedule-row">
        <div className="date-time-input-12 date-time-input-inline">
          <div className="planner-field"><label htmlFor="planner-scheduled-start">Date{scheduling && <span aria-hidden="true"> *</span>}</label><DatePicker hideRequiredMessage id="planner-scheduled-start" name="scheduledDate" label="Scheduled Start date" value={form.scheduledDate} onChange={set} required={scheduling} disabled={busy || !showTiming} /></div>
          <div className="planner-field"><span className="planner-time-label">Time{scheduling && <span aria-hidden="true"> *</span>}</span><div className="planner-time-control" data-invalid={scheduling && submitted && form.scheduledTime === null}><EditableTimeInput allowNA minuteStep={15} value={form.scheduledTime} label="scheduled Start" disabled={busy || !showTiming} onChange={event => setForm(form => ({ ...form, scheduledTime: event.target.value }))} /></div></div>
        </div>
        <div className="planner-field"><label htmlFor="planner-duration" className="planner-time-label">Duration{scheduling && <span aria-hidden="true"> *</span>}</label><div className="editable-time-input planner-duration-input" data-invalid={scheduling && submitted && form.durationMinutes === null}>
          <NumberWheel id="planner-duration" values={DURATIONS} value={form.durationMinutes} label="Duration" disabled={busy || !showTiming} wrap={false} padded={false} maxDigits={4}
            onChange={value => setForm(form => ({ ...form, durationMinutes: value === null ? null : Math.max(15, Math.round(value / 15) * 15) }))} />
          <span className="planner-duration-unit">min</span>
        </div></div>
        </div></div></div>
      </div>
      {deleting ? <div className="planner-delete-confirm"><p>Delete this task and its calendar block?</p><button type="button" className="planner-danger" disabled={busy} onClick={remove}>{busy ? "Deleting…" : "Confirm delete"}</button><button type="button" disabled={busy} onClick={() => setDeleting(false)}>Keep task</button></div> : <footer className="planner-task-footer">
        <div className="planner-task-actions">
          {task?.id && <button type="button" className="planner-danger" disabled={busy} onClick={() => setDeleting(true)}>Delete task</button>}
          <button type="submit" className="planner-primary" disabled={busy}>{busy ? "Saving…" : "Save task"}</button>
        </div>
      </footer>}
    </form>
  </PlannerDialog>;
}

export function PlannerCategoryManager({ categories, onClose, onSaved }) {
  const [editor, setEditor] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const lock = useRef(false);
  const run = async operation => {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError("");
    try { await operation(); setDeleting(null); await onSaved(); }
    catch (err) { setError(getApiErrorMessage(err, "Unable to update categories.")); }
    finally { lock.current = false; setBusy(false); }
  };
  return <><PlannerDialog title="Categories" onClose={onClose} busy={busy || !!editor}>
    {error && <p className="planner-error" role="alert">{error}</p>}
    <ul className="planner-category-list"><li><span className="planner-color-dot" style={{ backgroundColor: "#bae6fd" }} /><span>Uncategorized</span><span className="planner-hint">Default</span></li>{categories.map(item => <li key={item._id}>
      <span className="planner-color-dot" style={{ backgroundColor: item.color }} /><span>{item.name}</span>
      <button type="button" disabled={busy} aria-haspopup="dialog" aria-label={`Edit ${item.name}`} onClick={() => { setEditor(item); setDeleting(null); setError(""); }}>Edit</button>
      <button type="button" className="planner-danger" disabled={busy} aria-label={`Delete ${item.name}`} onClick={() => setDeleting(item)}>Delete</button>
    </li>)}</ul>
    {!categories.length && <p className="planner-empty">No custom categories yet. Use + to add one.</p>}
    {deleting && <div className="planner-delete-confirm"><p>Delete “{deleting.name}”? Its tasks will become uncategorized.</p><button type="button" className="planner-danger" disabled={busy} onClick={() => run(() => deletePlannerCategory(deleting))}>Confirm delete category</button><button type="button" disabled={busy} onClick={() => setDeleting(null)}>Keep category</button></div>}
    <footer className="planner-category-footer"><button type="button" className="planner-category-add" aria-label="New category" title="New category" aria-haspopup="dialog" disabled={busy || !!editor} onClick={() => { setDeleting(null); setError(""); setEditor({}); }}><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg></button></footer>
  </PlannerDialog>{editor && <PlannerCategoryEditor category={editor} onClose={() => setEditor(null)} onSaved={async () => { await onSaved(); setEditor(null); }} />}</>;
}

function PlannerCategoryEditor({ category, onClose, onSaved }) {
  const [name, setName] = useState(category.name || "");
  const [color, setColor] = useState(category.color || "#087f8c");
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const lock = useRef(false);
  const editing = !!category._id;
  const save = async event => {
    event.preventDefault();
    if (lock.current) return;
    if (!name.trim()) { setError("Enter a category name."); return; }
    lock.current = true; setBusy(true); setError("");
    try { await savePlannerCategory(editing ? category : null, { name: name.trim(), color }); await onSaved(); }
    catch (err) { setError(getApiErrorMessage(err, "Unable to save the category.")); }
    finally { lock.current = false; setBusy(false); }
  };
  return <PlannerDialog title={editing ? "Edit category" : "New category"} onClose={onClose} busy={busy}>
    <form className="planner-form" onInvalid={animateInvalidField} onSubmit={save}>
      {error && <p className="planner-error" role="alert">{error}</p>}
      <div className="planner-category-form"><label>Category name<input value={name} onChange={event => setName(event.target.value)} maxLength={60} required autoFocus disabled={busy} /></label><PlannerColorPicker value={color} onChange={setColor} disabled={busy} alwaysOpen /></div>
      <footer><button type="submit" className="planner-primary" disabled={busy}>{busy ? "Saving…" : editing ? "Save changes" : "Add category"}</button></footer>
    </form>
  </PlannerDialog>;
}
