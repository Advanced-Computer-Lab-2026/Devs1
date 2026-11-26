import DatePicker from "../components/DatePicker";
import DateTimeInput from "../components/DateTimeInput";

export default function AcademicTermForm({ values, onChange, onSubmit, onCancel, submitting, mode = "edit", closing = false }) {
  const idFor = (name) => mode === "edit" ? `edit-${name}` : name;
  const dateField = (name, label, withTime = false, required = true) => (
    <div className="form-group" key={name}>
      <label htmlFor={idFor(name)}>{label}{required && <> <span className="required-marker">*</span></>}</label>
      {withTime
        ? <DateTimeInput styledCalendar id={idFor(name)} name={name} value={values[name]} onChange={onChange} required={required} disabled={submitting} />
        : <DatePicker id={idFor(name)} name={name} label={label} value={values[name]} onChange={onChange} required={required} disabled={submitting} />}
    </div>
  );
  return <div className={`term-card editing-card term-edit-dialog${closing ? " closing" : ""}`} onClick={(event) => event.stopPropagation()}>
    <header className="term-edit-heading">
      <p>{mode === "edit" ? "Edit" : "New"} academic term &amp; deadlines</p>
      <h3>{values.season.charAt(0) + values.season.slice(1).toLowerCase()} {values.academicYear}</h3>
      <button type="button" className="term-edit-close" aria-label={mode === "edit" ? "Close edit term" : "Close term creation form"} onClick={onCancel} disabled={submitting}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
      </button>
    </header>
    <form onSubmit={onSubmit} className="edit-form-grid" onInvalid={(event) => {
      const field = event.target.closest(".rounded-date-picker")?.querySelector(".rounded-date-trigger") || event.target;
      if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        field.getAnimations().forEach((animation) => animation.cancel());
        field.animate([0, -5, 5, -4, 4, 0].map((x) => ({ transform: `translateX(${x}px)` })),
          { duration: 360, easing: "ease-in-out" });
      }
    }}>
      <div className="term-edit-columns">
        <fieldset className="term-edit-column">
          <legend>General information</legend>
          <div className="form-group">
            <label htmlFor={idFor("academicYear")}>Academic Year <span className="required-marker">*</span></label>
            <input id={idFor("academicYear")} name="academicYear" type="text" placeholder="e.g. 2026/2027"
              pattern="[0-9]{4}/[0-9]{4}" title="Use YYYY/YYYY, for example 2026/2027." maxLength={9}
              value={values.academicYear} onChange={onChange} autoFocus required disabled={submitting} />
          </div>
          <div className="form-group">
            <label htmlFor={idFor("season")}>Season <span className="required-marker">*</span></label>
            <select id={idFor("season")} name="season" value={values.season} onChange={onChange} className="select-input" required disabled={submitting}>
              <option value="WINTER">Winter</option><option value="SPRING">Spring</option><option value="SUMMER">Summer</option>
            </select>
          </div>
          {dateField("wholeScheduleSwapDeadline", "Normal Student Schedule Swap Deadline", true)}
        </fieldset>
        <fieldset className="term-edit-column">
          <legend>Term &amp; teaching dates</legend>
          {dateField("termStartDate", "Term Start Date")}
          {dateField("termEndDate", "Term End Date")}
          {dateField("teachingStartDate", "Teaching Start Date")}
          {dateField("teachingEndDate", "Teaching End Date")}
        </fieldset>
        <fieldset className="term-edit-column">
          <legend>Registration</legend>
          {dateField("registrationStartDate", "Registration Start", true)}
          {dateField("registrationEndDate", "Registration Deadline", true)}
        </fieldset>
        <fieldset className="term-edit-column">
          <legend>Advising</legend>
          {dateField("advisingStartDate", "Advising Start Date", true, false)}
          {dateField("advisingDeadline", "Advising Deadline", true)}
        </fieldset>
      </div>
      <div className="edit-actions full-width">
        {mode === "edit" && <button type="button" className="secondary-button" onClick={onCancel} disabled={submitting}>Cancel</button>}
        <button type="submit" className="primary-button save-btn action-text-button" disabled={submitting}>
          {submitting ? "Saving..." : mode === "edit" ? "Save Updates" : "Create Academic Term"}
        </button>
      </div>
    </form>
  </div>;
}
