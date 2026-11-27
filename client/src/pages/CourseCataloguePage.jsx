import TableSearch from "../components/TableSearch";
import StudentDataSkeleton from "../components/StudentDataSkeleton";
import ContentSkeleton from "../components/ContentSkeleton";
import { useState, useEffect, useMemo, useRef } from "react";
import PageNavigationBar from "../components/PageNavigationBar";
import { operationToast } from "../utils/operationToast";
import {
  getCourses,
  createCourse,
  updateCourse,
  deleteCourse,
} from "../api/courseApi";
import { useAuth } from "../context/useAuth";
import AdvisingDirectoryLayout from "./AdvisingDirectoryLayout";
import DirectoryPagination from "../components/DirectoryPagination";
import { NumberWheel } from "../components/EditableTimeInput";
import useDirectoryPagination from "../components/useDirectoryPagination";
import CourseImportModal from "./CourseImportModal";
import "./courseCatalogue.css";
import "./courseOfferingDirectory.css";
import "./courseEntryForm.css";
import "./directoryScrollbar.css";

// Every season a course can be offered in (E19 "offering season"). Winter runs
// the odd semesters and Spring the even ones, so only those two drive the
// recommended semester picker. Summer is an additional offering season with no
// semester of its own: ticking it never adds or removes semester options.
const OFFERING_SEASONS = ["WINTER", "SPRING", "SUMMER"];
// New courses keep the long-standing Winter + Spring default, which matches the
// server's Joi default for a course created without offeringSeasons.
const DEFAULT_OFFERING_SEASONS = ["WINTER", "SPRING"];
const ALL_SEMESTERS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

// Selecting Winter and Spring offers the union of the two, i.e. every semester.
// Summer is ignored here because it does not bear a semester.
const semestersForSeasons = (seasons) =>
  ALL_SEMESTERS.filter((semester) => {
    const isOdd = semester % 2 === 1;
    return seasons.some((season) =>
      season === "WINTER" ? isOdd : season === "SPRING" ? !isOdd : false,
    );
  });

// The semester a major takes a course in, mirroring curriculumService.js on the
// server: the major-specific override when the curriculum sheet lists one,
// otherwise the course's recommended semester.
const semesterForMajor = (course, major) =>
  course.majorSemesters?.find((entry) => entry.major === major)?.semester ??
  course.recommendedSemester ??
  null;

// A prerequisite has to run for every major the course itself runs for, and to
// sit in a strictly earlier semester for each of them. A CS+DMET course
// therefore never accepts a CS-only prerequisite, because a CS student taking it
// would not satisfy the DMET half of the curriculum. Taking the strictest
// semester across the majors keeps a course with a per-major override (DMET 502
// is semester 5 for DMET but 7 for CS) from being offered as a prerequisite a
// CS student has not reached yet.
const isEligiblePrerequisite = (candidate, { courseSemester, majors }) =>
  majors.every((major) => (candidate.majors || []).includes(major)) &&
  majors.every((major) => {
    const semester = semesterForMajor(candidate, major);
    return semester !== null && semester < courseSemester;
  });

// Credit hours are lecture + tutorial + lab hours, and a course carries at most 8.
const MAX_CREDIT_HOURS = 8;
const CONTACT_HOUR_FIELDS = ["lectureHours", "tutorialHours", "labHours"];

// The most a contact-hours field can take before the total passes MAX_CREDIT_HOURS.
const maxContactHours = (form, field) =>
  Math.max(
    0,
    MAX_CREDIT_HOURS -
      CONTACT_HOUR_FIELDS.filter((other) => other !== field).reduce(
        (sum, other) => sum + (Number(form[other]) || 0),
        0,
      ),
  );

const initialFormState = {
  code: "",
  name: "",
  creditHours: 4,
  courseType: "CORE",
  faculty: "MET",
  majors: ["CS", "DMET"],
  recommendedSemester: 1,
  offeringSeasons: [...DEFAULT_OFFERING_SEASONS],
  lectureHours: 2,
  tutorialHours: 2,
  labHours: 0,
  prerequisites: [],
};

// Error Dialog Modal
function ErrorModal({ isOpen, title, errors, onClose }) {
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === "Escape" && isOpen) onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div className="modal-overlay" onClick={onClose} role="alertdialog" aria-modal="true">
      <div className="modal-content" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header-row">
          <div className="modal-icon-badge" aria-hidden="true">✕</div>
          <div>
            <h3 className="modal-title">{title || "Validation Error"}</h3>
          </div>
        </div>
        <p className="modal-description">
          Please review and fix the following issues:
        </p>
        <ul className="modal-error-list">
          {errors.map((errorText, idx) => (
            <li key={idx}>{errorText}</li>
          ))}
        </ul>
        <div className="modal-footer">
          <button
            type="button"
            className="primary-button modal-close-btn"
            onClick={onClose}
            autoFocus
          >
            Understood
          </button>
        </div>
      </div>
    </div>
  );
}

// Confirmation Dialog Modal
function ConfirmModal({ isOpen, title, description, details, confirmLabel, onConfirm, onCancel, busy = false }) {
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === "Escape" && isOpen && !busy) onCancel();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onCancel, busy]);

  if (!isOpen) return null;

  return (
    <div className="modal-overlay" onClick={busy ? undefined : onCancel} role="alertdialog" aria-modal="true">
      <div className="modal-content" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header-row">
          <div className="modal-icon-badge" aria-hidden="true">!</div>
          <div>
            <h3 className="modal-title">{title}</h3>
          </div>
        </div>
        <p className="modal-description">{description}</p>
        {details.length > 0 && (
          <ul className="modal-error-list">
            {details.map((detail, idx) => (
              <li key={idx}>{detail}</li>
            ))}
          </ul>
        )}
        <div className="modal-footer">
          <button type="button" className="secondary-button" onClick={onCancel} disabled={busy} autoFocus>
            Cancel
          </button>
          <button type="button" className="primary-button modal-close-btn action-text-button" onClick={onConfirm} disabled={busy}>
            {busy ? "Deleting..." : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

// Course Form Modal (Add / Edit)
function CourseFormModal({
  isOpen,
  isClosing,
  isEditing,
  form,
  setForm,
  allCourses,
  editingCourseId,
  onClose,
  onSubmit,
  submitting,
}) {
  const [prereqSearch, setPrereqSearch] = useState("");
  const [prereqOpen, setPrereqOpen] = useState(false);
  const prereqControlRef = useRef(null);
  const prereqPopupRef = useRef(null);
  const prereqInputRef = useRef(null);
  useEffect(() => {
    if (!prereqOpen) return;
    const closeOnOutsideClick = (event) => {
      if (!prereqControlRef.current?.contains(event.target) && !prereqPopupRef.current?.contains(event.target)) {
        prereqPopupRef.current?.hidePopover();
      }
    };
    const closeOnEscape = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        prereqInputRef.current?.focus();
        prereqPopupRef.current?.hidePopover();
      }
    };
    document.addEventListener("pointerdown", closeOnOutsideClick);
    document.addEventListener("focusin", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape, true);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsideClick);
      document.removeEventListener("focusin", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape, true);
    };
  }, [prereqOpen]);
  const [showRequiredErrors, setShowRequiredErrors] = useState(false);
  // Holds a semester change that would drop prerequisites, so the form is only
  // touched once the administrator has confirmed it.
  const [pendingPrereqChange, setPendingPrereqChange] = useState(null);

  // The recommended semester can only be one the selected offering seasons
  // actually run, so the picker's options are derived from them.
  const semesterOptions = useMemo(
    () => semestersForSeasons(form.offeringSeasons || []),
    [form.offeringSeasons],
  );

  // Prerequisites must run for the same majors and sit in an earlier semester.
  const eligiblePrereqs = useMemo(() => {
    const courseSemester = Number(form.recommendedSemester) || null;
    const majors = form.majors || [];

    return allCourses.filter((course) => {
      if (course._id === editingCourseId) return false;
      const matchesSearch =
        course.code.toLowerCase().includes(prereqSearch.toLowerCase()) ||
        course.name.toLowerCase().includes(prereqSearch.toLowerCase());
      if (!matchesSearch) return false;
      if (courseSemester === null || majors.length === 0) return false;
      return isEligiblePrerequisite(course, { courseSemester, majors });
    });
  }, [allCourses, editingCourseId, form.recommendedSemester, form.majors, prereqSearch]);

  // Prerequisites already chosen stay listed even when the new semester makes
  // them ineligible, so an administrator changing the semester can see exactly
  // what a change would drop instead of having it happen silently.
  const selectablePrereqs = useMemo(() => {
    const alreadyListed = form.prerequisites
      .map((id) => allCourses.find((course) => course._id === id))
      .filter(Boolean);
    return [
      ...eligiblePrereqs,
      ...alreadyListed.filter((c) => !eligiblePrereqs.some((e) => e._id === c._id)),
    ];
  }, [eligiblePrereqs, form.prerequisites, allCourses]);

  const courseSemester = Number(form.recommendedSemester) || null;
  const majors = form.majors || [];

  const prereqEmptyMessage = !majors.length
    ? "Select the applicable majors to see eligible prerequisites."
    : courseSemester === null
      ? "Select a recommended semester to see eligible prerequisites."
      : courseSemester === 1
        ? "Semester 1 courses have no earlier semesters to take."
        : "No earlier-semester courses in the same major match your search.";

  if (!isOpen) return null;

  // Applies a semester change, dropping the prerequisites it invalidates. The
  // caller has already asked the administrator to confirm that drop.
  const applySemesterChange = (nextSemester, invalidatedIds, nextSeasons) => {
    setForm((prev) => ({
      ...prev,
      offeringSeasons: nextSeasons ?? prev.offeringSeasons,
      recommendedSemester: nextSemester,
      prerequisites: prev.prerequisites.filter((id) => !invalidatedIds.includes(id)),
    }));
    setPendingPrereqChange(null);
  };

  // Gates a semester change behind a confirmation when it would invalidate
  // already-selected prerequisites. Nothing is written until the administrator
  // chooses to continue, so cancelling leaves the form exactly as it was.
  const requestSemesterChange = (nextSemester, nextSeasons) => {
    const courseSemester = Number(nextSemester) || null;
    const majors = form.majors || [];
    const invalidatedIds =
      courseSemester === null || majors.length === 0
        ? []
        : form.prerequisites.filter((id) => {
          const course = allCourses.find((item) => item._id === id);
          if (!course) return false;
          return !isEligiblePrerequisite(course, { courseSemester, majors });
        });

    if (invalidatedIds.length === 0) {
      applySemesterChange(nextSemester, [], nextSeasons);
      return;
    }

    setPendingPrereqChange({
      nextSemester,
      nextSeasons,
      invalidatedIds,
      details: invalidatedIds.map((id) => {
        const course = allCourses.find((item) => item._id === id);
        return course ? `${course.code} — ${course.name}` : id;
      }),
    });
  };

  const handleInputChange = (e) => {
    const { name, value, type } = e.target;
    const parsedVal = type === "number" ? (value === "" ? "" : Number(value)) : value;

    setForm((prev) => {
      const nextState = {
        ...prev,
        [name]: parsedVal,
      };

      if (CONTACT_HOUR_FIELDS.includes(name)) {
        // Typed values are clamped so the total never passes MAX_CREDIT_HOURS.
        if (parsedVal !== "") {
          nextState[name] = Math.min(Math.max(parsedVal, 0), maxContactHours(prev, name));
        }
        nextState.creditHours = CONTACT_HOUR_FIELDS.reduce(
          (sum, field) => sum + (Number(nextState[field]) || 0),
          0,
        );
      }

      // The semester is applied through requestSemesterChange instead, so an
      // invalidating change can be confirmed before anything is written.
      if (name === "recommendedSemester") return prev;

      return nextState;
    });

    if (name === "recommendedSemester") {
      requestSemesterChange(parsedVal);
    }
  };

  const handleMajorToggle = (major) => {
    setForm((prev) => {
      const majors = prev.majors.includes(major)
        ? prev.majors.filter((m) => m !== major)
        : [...prev.majors, major];
      return { ...prev, majors };
    });
  };

  const handleSeasonToggle = (season) => {
    const seasons = form.offeringSeasons.includes(season)
      ? form.offeringSeasons.filter((s) => s !== season)
      : OFFERING_SEASONS.filter(
          (candidate) => candidate === season || form.offeringSeasons.includes(candidate),
        );
    // A semester the new season selection can no longer offer is cleared. That
    // can invalidate prerequisites, so the whole change is confirmed first.
    const nextSemester = semestersForSeasons(seasons).includes(
      Number(form.recommendedSemester),
    )
      ? form.recommendedSemester
      : "";

    if (nextSemester === form.recommendedSemester) {
      setForm((prev) => ({ ...prev, offeringSeasons: seasons }));
      return;
    }

    requestSemesterChange(nextSemester, seasons);
  };

  const handlePrereqToggle = (courseId) => {
    setForm((prev) => {
      const prerequisites = prev.prerequisites.includes(courseId)
        ? prev.prerequisites.filter((id) => id !== courseId)
        : [...prev.prerequisites, courseId];
      return { ...prev, prerequisites };
    });
  };

  return (
    <div
      className="course-form-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={isEditing ? "Edit course" : "Add course"}
      onClick={onClose}
    >
    <section
      className={`admin-card create-course-card course-entry-dialog${isClosing ? " closing" : ""}`}
      onClick={(event) => event.stopPropagation()}
    >
      <ConfirmModal
        isOpen={pendingPrereqChange !== null}
        title="Prerequisites Will Be Removed"
        description="Changing the semester makes the following prerequisites invalid, because a prerequisite must sit in an earlier semester and cover every major this course runs for. Do you want to continue?"
        details={pendingPrereqChange?.details || []}
        confirmLabel="Remove & Continue"
        onConfirm={() =>
          applySemesterChange(
            pendingPrereqChange.nextSemester,
            pendingPrereqChange.invalidatedIds,
            pendingPrereqChange.nextSeasons,
          )
        }
        onCancel={() => setPendingPrereqChange(null)}
      />
      <div className="course-modal-header">
        <div>
          <span className="step-label">{isEditing ? "EDIT COURSE" : "NEW COURSE"}</span>
          <h2 className="modal-title">
            {isEditing ? `Edit Course: ${form.code}` : "Add Course to Catalogue"}
          </h2>
        </div>
        <button type="button" className="close-icon-btn" onClick={onClose} aria-label="Close" disabled={submitting}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
        </button>
      </div>

      <form noValidate onSubmit={(event) => {
        event.preventDefault();
        if (submitting) return;
        const invalid = [...event.currentTarget.querySelectorAll("input:invalid, select:invalid")];
        event.currentTarget.querySelectorAll("input[required][type='text']").forEach((field) => {
          if (!field.value.trim() && !invalid.includes(field)) invalid.push(field);
        });
        if (!form.majors.length) invalid.push(event.currentTarget.querySelector(".course-majors-group"));
        if (!form.offeringSeasons.length) invalid.push(event.currentTarget.querySelector(".course-seasons-group"));
        if (!form.recommendedSemester) invalid.push(event.currentTarget.querySelector("#recommendedSemester"));
        if (invalid.length) {
          setShowRequiredErrors(true);
          if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
            [...new Set(invalid)].forEach((field) => {
              field.getAnimations().forEach((animation) => animation.cancel());
              field.animate([0, -5, 5, -4, 4, 0].map((x) => ({ transform: `translateX(${x}px)` })), { duration: 360, easing: "ease-in-out" });
            });
          }
          return;
        }
        onSubmit(event);
      }} className={`course-form${showRequiredErrors ? " show-required-errors" : ""}`}>
        <div className="course-form-columns">
          <fieldset className="course-form-column">
            <legend>Course information</legend>
          <div className="form-group">
            <label htmlFor="courseCode">
              Course Code <span className="required-marker">*</span>
            </label>
            <input
              id="courseCode"
              name="code"
              type="text"
              placeholder="e.g. CSEN 501"
              aria-invalid={showRequiredErrors && !form.code.trim() || undefined}
              value={form.code}
              onChange={handleInputChange}
              required
            />
          </div>

          <div className="form-group">
            <label htmlFor="courseName">
              Course Name <span className="required-marker">*</span>
            </label>
            <input
              id="courseName"
              name="name"
              type="text"
              placeholder="e.g. Data Base I"
              aria-invalid={showRequiredErrors && !form.name.trim() || undefined}
              value={form.name}
              onChange={handleInputChange}
              required
            />
          </div>

          <div className="form-group">
            <label htmlFor="courseType">
              Course Type <span className="required-marker">*</span>
            </label>
            <select
              id="courseType"
              name="courseType"
              value={form.courseType}
              onChange={handleInputChange}
              required
              className="select-input"
            >
              <option value="CORE">Core Course</option>
              <option value="ELECTIVE">Elective Course</option>
              <option value="HUMA">Humanities Course</option>
            </select>
          </div>
          
          </fieldset>
          <fieldset className="course-form-column">
            <legend>Provided by / to</legend>
            <div className="form-group">
            <label htmlFor="faculty">
              Faculty <span className="required-marker">*</span>
            </label>
            <input
              id="faculty"
              name="faculty"
              type="text"
              aria-invalid={showRequiredErrors && !form.faculty.trim() || undefined}
              value={form.faculty}
              onChange={handleInputChange}
              required
            />
          </div>

          {/* Majors Multi-Select */}
          <div className="form-group">
            <label>
              Applicable Majors <span className="required-marker">*</span>
            </label>
            <div className="checkbox-group course-majors-group" aria-invalid={showRequiredErrors && !form.majors.length || undefined}>
              {["CS", "DMET"].map((major) => (
                <label key={major} className="checkbox-pill">
                  <input
                    type="checkbox"
                    checked={form.majors.includes(major)}
                    onChange={() => handleMajorToggle(major)}
                  />
                  <span>{major}</span>
                </label>
              ))}
            </div>
          </div>
          </fieldset>
          <fieldset className="course-form-column">
            <legend>Weekly hours</legend>
          {/* Contact Hours Breakdown */}
          <div className="form-group">
            <label htmlFor="lectureHours">
              Lecture Hours / Week <span className="required-marker">*</span>
            </label>
            <div className="course-number-control">
              <NumberWheel id="lectureHours" label="Lecture hours per week" values={Array.from({ length: maxContactHours(form, "lectureHours") + 1 }, (_, index) => index)}
                value={Number(form.lectureHours) || 0} wrap={false} padded={false} disabled={submitting}
                onChange={(next) => handleInputChange({ target: { name: "lectureHours", type: "number", value: String(next) } })} />
            </div>
          </div>

          <div className="form-group">
            <label htmlFor="tutorialHours">
              Tutorial Hours / Week <span className="required-marker">*</span>
            </label>
            <div className="course-number-control">
              <NumberWheel id="tutorialHours" label="Tutorial hours per week" values={Array.from({ length: maxContactHours(form, "tutorialHours") + 1 }, (_, index) => index)}
                value={Number(form.tutorialHours) || 0} wrap={false} padded={false} disabled={submitting}
                onChange={(next) => handleInputChange({ target: { name: "tutorialHours", type: "number", value: String(next) } })} />
            </div>
          </div>

          <div className="form-group">
            <label htmlFor="labHours">
              Lab Hours / Week <span className="required-marker">*</span>
            </label>
            <div className="course-number-control">
              <NumberWheel id="labHours" label="Lab hours per week" values={Array.from({ length: maxContactHours(form, "labHours") + 1 }, (_, index) => index)}
                value={Number(form.labHours) || 0} wrap={false} padded={false} disabled={submitting}
                onChange={(next) => handleInputChange({ target: { name: "labHours", type: "number", value: String(next) } })} />
            </div>
          </div>

          <div className="form-group">
            <label htmlFor="creditHours">
              Credit Hours <span className="required-marker">*</span>
            </label>
            <input
              id="creditHours"
              name="creditHours"
              type="number"
              value={
                Number(form.lectureHours || 0) +
                Number(form.tutorialHours || 0) +
                Number(form.labHours || 0)
              }
              readOnly
              disabled
              className="readonly-input"
              style={{
                backgroundColor: "var(--ui-bg)",
                cursor: "not-allowed",
                fontWeight: "600",
              }}
              title="Credit hours is automatically calculated as Lecture + Tutorial + Lab hours"
            />
            <span style={{ fontSize: "0.75rem", color: "var(--muted, #64748b)", marginTop: "4px", display: "block" }}>
              Auto-calculated (Lecture + Tutorial + Lab hours), maximum {MAX_CREDIT_HOURS}
            </span>
          </div>

          </fieldset>
          <fieldset className="course-form-column">
            <legend>Eligibility</legend>
          {/* Offering Seasons Multi-Select */}
          <div className="form-group">
            <label>
              Offering Seasons <span className="required-marker">*</span>
            </label>
            <div className="checkbox-group course-seasons-group" aria-invalid={showRequiredErrors && !form.offeringSeasons.length || undefined}>
              {OFFERING_SEASONS.map((season) => (
                <label key={season} className="checkbox-pill">
                  <input
                    type="checkbox"
                    checked={form.offeringSeasons.includes(season)}
                    onChange={() => handleSeasonToggle(season)}
                  />
                  <span>{season}</span>
                </label>
              ))}
            </div>
          </div>

          {/* Recommended Semester, restricted to the semesters the selected
                offering seasons can actually run. */}
          <div className="form-group">
            <label htmlFor="recommendedSemester">
              Recommended Semester <span className="required-marker">*</span>
            </label>
            <select
              id="recommendedSemester"
              name="recommendedSemester"
              className="select-input"
              value={form.recommendedSemester ?? ""}
              aria-invalid={showRequiredErrors && !form.recommendedSemester || undefined}
              onChange={handleInputChange}
              disabled={semesterOptions.length === 0}
              required
            >
              <option value="">
                {semesterOptions.length === 0
                  ? "Select Winter or Spring first"
                  : "Select a semester..."}
              </option>
              {semesterOptions.map((semester) => (
                <option key={semester} value={semester}>
                  Semester {semester}
                </option>
              ))}
            </select>
            <span className="semester-rule-hint">
              Winter: 1, 3, 5, 7, 9 &middot; Spring: 2, 4, 6, 8, 10
            </span>
          </div>

          {/* Prerequisites Picker */}
          <div className="form-group full-width">
            <label htmlFor="course-prerequisite-trigger">Prerequisites</label>
            <div ref={prereqControlRef} className={`course-prerequisite-control course-prerequisite-trigger${prereqOpen ? " is-searching" : ""}`} style={{ anchorName: "--course-prerequisites" }}>
              <span className="course-prerequisite-placeholder" aria-hidden="true">{form.prerequisites.length ? `${form.prerequisites.length} selected` : "Choose prerequisites"}</span>
              <input ref={prereqInputRef} id="course-prerequisite-trigger" type="text" autoComplete="off"
                aria-label="Search prerequisites" aria-haspopup="dialog" aria-expanded={prereqOpen} aria-controls="course-prerequisite-options"
                placeholder={prereqOpen ? "Search for prerequisite" : ""} value={prereqSearch} disabled={submitting}
                onFocus={() => prereqPopupRef.current?.showPopover()}
                onClick={() => prereqPopupRef.current?.showPopover()}
                onChange={(event) => setPrereqSearch(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "ArrowDown") {
                    event.preventDefault();
                    prereqPopupRef.current?.showPopover();
                    prereqPopupRef.current?.querySelector("button")?.focus();
                  }
                }} className="course-prerequisite-search" />
              <svg className="course-prerequisite-chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
              <svg className="course-prerequisite-search-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 4 4" /></svg>
            </div>
            <div ref={prereqPopupRef} id="course-prerequisite-options" className="course-prerequisite-popup" popover="manual" role="dialog" aria-label="Choose prerequisites"
              onToggle={(event) => {
                const open = event.currentTarget.matches(":popover-open");
                setPrereqOpen(open);
                if (!open) setPrereqSearch("");
              }}>
            <div className="prereq-selector-list">
              {selectablePrereqs.length === 0 ? (
                <div className="no-prereq-msg">{prereqEmptyMessage}</div>
              ) : (
                selectablePrereqs.slice(0, 15).map((c) => {
                  const isSelected = form.prerequisites.includes(c._id);
                  return (
                    <button
                      key={c._id}
                      type="button"
                      className={`prereq-tag-btn ${isSelected ? "selected" : ""}`}
                      aria-pressed={isSelected}
                      onClick={() => handlePrereqToggle(c._id)}
                    >
                      <strong>{c.code}</strong>
                      {c.recommendedSemester && (
                        <span className="meta-tag sem-tag prereq-sem-tag">Sem {c.recommendedSemester}</span>
                      )}
                    </button>
                  );
                })
              )}
            </div>
            </div>
            {form.prerequisites.length > 0 && (
              <div className="selected-prereqs-summary">
                <span className="summary-label">Selected Prerequisites ({form.prerequisites.length}):</span>
                {form.prerequisites.map((pId) => {
                  const c = allCourses.find((item) => item._id === pId);
                  return (
                    <span key={pId} className="selected-prereq-chip">
                      {c ? c.code : pId}
                      <button
                        type="button"
                        onClick={() => handlePrereqToggle(pId)}
                        className="remove-chip-btn"
                      >
                        ✕
                      </button>
                    </span>
                  );
                })}
              </div>
            )}
          </div>
          </fieldset>
        </div>

        <div className="modal-footer">
          <button type="button" className="secondary-button" onClick={onClose} disabled={submitting}>
            Cancel
          </button>
          <button type="submit" className="primary-button save-course-btn action-text-button" disabled={submitting}
            aria-disabled={submitting || !form.code.trim() || !form.name.trim() || !form.faculty.trim() || !form.majors.length || !form.offeringSeasons.length || !form.recommendedSemester}>
            {submitting ? "Saving Course..." : isEditing ? "Update Course" : "Add to Catalogue"}
          </button>
        </div>
      </form>
    </section>
    </div>
  );
}

export default function CourseCataloguePage() {
  const { user } = useAuth();
  const isAdmin = user?.role === "ADMINISTRATOR";

  const [courses, setCourses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState({ text: "", type: "" });

  // Filters & Search
  const [searchQuery, setSearchQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState("ALL");
  const [majorFilter, setMajorFilter] = useState("ALL");
  const [semesterFilter, setSemesterFilter] = useState("ALL");

  // Modal State
  const [modalOpen, setModalOpen] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [isCourseFormClosing, setIsCourseFormClosing] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [editingCourseId, setEditingCourseId] = useState(null);
  const [form, setForm] = useState(initialFormState);

  const [errorModal, setErrorModal] = useState({
    isOpen: false,
    title: "",
    errors: [],
  });
  const [deleteConfirmation, setDeleteConfirmation] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const fetchCourses = async () => {
    setLoading(true);
    try {
      const response = await getCourses();
      setCourses(response.data.courses || []);
    } catch (err) {
      setMessage({
        text: err.response?.data?.message || "Failed to load course catalogue.",
        type: "error",
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    Promise.resolve().then(fetchCourses);
  }, []);

  const openAddModal = () => {
    setIsCourseFormClosing(false);
    setIsEditing(false);
    setEditingCourseId(null);
    setForm(initialFormState);
    setModalOpen(true);
  };

  const openEditModal = (course) => {
    setIsCourseFormClosing(false);
    const lec = course.lectureHours ?? 0;
    const tut = course.tutorialHours ?? 0;
    const lab = course.labHours ?? 0;
    const calculatedCredits = lec + tut + lab;

    // Every stored season, Summer included, is kept so saving the form never
    // silently drops one. A stored semester may not match the stored seasons,
    // so that is normalised here rather than opening the form in a state the
    // picker cannot represent.
    const offeringSeasons = OFFERING_SEASONS.filter((season) =>
      (course.offeringSeasons || DEFAULT_OFFERING_SEASONS).includes(season),
    );
    const storedSemester = course.recommendedSemester || "";
    const recommendedSemester = semestersForSeasons(offeringSeasons).includes(
      Number(storedSemester),
    )
      ? storedSemester
      : "";

    setIsEditing(true);
    setEditingCourseId(course._id);
    setForm({
      code: course.code,
      name: course.name,
      creditHours: calculatedCredits || course.creditHours || 0,
      courseType: course.courseType,
      faculty: course.faculty || "MET",
      majors: course.majors || [],
      recommendedSemester,
      offeringSeasons,
      lectureHours: lec,
      tutorialHours: tut,
      labHours: lab,
      prerequisites: (course.prerequisites || []).map((p) => (typeof p === "object" ? p._id : p)),
    });
    setModalOpen(true);
  };

  const closeModal = () => {
    setMessage({ text: "", type: "" });
    setIsCourseFormClosing(true);
    window.setTimeout(() => {
      setModalOpen(false);
      setIsCourseFormClosing(false);
    }, 320);
  };

  const handleFormSubmit = async (e) => {
    e.preventDefault();
    setMessage({ text: "", type: "" });

    const calculatedCreditHours =
      Number(form.lectureHours || 0) +
      Number(form.tutorialHours || 0) +
      Number(form.labHours || 0);

    const payload = {
      ...form,
      creditHours: calculatedCreditHours,
      lectureHours: Number(form.lectureHours || 0),
      tutorialHours: Number(form.tutorialHours || 0),
      labHours: Number(form.labHours || 0),
      recommendedSemester:
        form.recommendedSemester === "" || form.recommendedSemester === null
          ? null
          : Number(form.recommendedSemester),
    };

    // Client side validation
    const errors = [];
    if (!payload.code.trim()) errors.push("Course code is required.");
    if (!payload.name.trim()) errors.push("Course name is required.");
    if (!payload.faculty.trim()) errors.push("Faculty is required.");
    if (payload.majors.length === 0)
      errors.push("At least one applicable major is required.");
    if (payload.offeringSeasons.length === 0)
      errors.push("At least one offering season is required.");
    if (payload.recommendedSemester === null)
      errors.push("A recommended semester is required.");
    if (form.lectureHours === "" || form.lectureHours === null)
      errors.push("Lecture hours are required (use 0 if there are none).");
    if (form.tutorialHours === "" || form.tutorialHours === null)
      errors.push("Tutorial hours are required (use 0 if there are none).");
    if (form.labHours === "" || form.labHours === null)
      errors.push("Lab hours are required (use 0 if there are none).");

    // Every prerequisite must cover the course's majors and sit in an earlier
    // semester, the same rule the picker applies when offering options.
    if (payload.recommendedSemester !== null && payload.majors.length > 0) {
      for (const prereqId of payload.prerequisites) {
        const prereq = courses.find((item) => item._id === prereqId);
        if (!prereq) continue;
        if (
          !isEligiblePrerequisite(prereq, {
            courseSemester: payload.recommendedSemester,
            majors: payload.majors,
          })
        ) {
          errors.push(
            `${prereq.code} is not a valid prerequisite: it must cover ${payload.majors.join(
              " and ",
            )} and be in a semester before ${payload.recommendedSemester}.`,
          );
        }
      }
    }
    if (payload.creditHours < 1) errors.push("Credit hours must be at least 1 (sum of lecture, tutorial, and lab hours).");
    if (payload.creditHours > MAX_CREDIT_HOURS)
      errors.push(`Credit hours cannot exceed ${MAX_CREDIT_HOURS} (sum of lecture, tutorial, and lab hours).`);
    if (
      payload.recommendedSemester !== null &&
      !semestersForSeasons(payload.offeringSeasons || []).includes(payload.recommendedSemester)
    ) {
      errors.push(
        "Recommended semester must be a semester the selected offering seasons run (Winter takes odd, Spring takes even).",
      );
    }
    if (isEditing && payload.prerequisites.includes(editingCourseId)) {
      errors.push("A course cannot list itself as a prerequisite.");
    }

    if (errors.length > 0) {
      setMessage({ text: errors[0], type: "error" });
      setErrorModal({
        isOpen: true,
        title: "Validation Error",
        errors,
      });
      return;
    }

    setSubmitting(true);
    try {
      if (isEditing) {
        await updateCourse(editingCourseId, payload);
        operationToast.success({ title: "Course updated", description: `Course ${payload.code} updated successfully.` });
      } else {
        await createCourse(payload);
        operationToast.success({ title: "Course added", description: `Course ${payload.code} added to the catalogue.` });
      }
      setModalOpen(false);
      await fetchCourses();
    } catch (err) {
      const backendErrors =
        err.response?.data?.errors?.map((e) => e.message) ||
        (err.response?.data?.message ? [err.response.data.message] : ["Failed to save course."]);

      setMessage({ text: backendErrors[0], type: "error" });

      setErrorModal({
        isOpen: true,
        title: isEditing ? "Unable to Update Course" : "Unable to Create Course",
        errors: backendErrors,
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (deleting || !deleteConfirmation) return;
    const { courseId, courseCode } = deleteConfirmation;
    setDeleting(true);
    try {
      await deleteCourse(courseId);
      operationToast.success({ title: "Course deleted", description: `Course ${courseCode} deleted successfully.` });
      await fetchCourses();
    } catch (err) {
      const errorMessage = err.response?.data?.message || "Failed to delete course.";
      setMessage({ text: errorMessage, type: "error" });
      setErrorModal({
        isOpen: true,
        title: "Unable to Delete Course",
        errors: [errorMessage],
      });
    } finally {
      setDeleting(false);
      setDeleteConfirmation(null);
    }
  };

  // Filtered Course List
  const filteredCourses = useMemo(() => {
    return courses.filter((course) => {
      // Type filter
      if (typeFilter !== "ALL" && course.courseType !== typeFilter) {
        return false;
      }
      // Major filter
      if (majorFilter !== "ALL" && !course.majors?.includes(majorFilter)) {
        return false;
      }
      // Semester filter
      if (semesterFilter !== "ALL" && course.recommendedSemester !== Number(semesterFilter)) {
        return false;
      }
      // Search query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const codeMatch = course.code?.toLowerCase().includes(q);
        const nameMatch = course.name?.toLowerCase().includes(q);
        return codeMatch || nameMatch;
      }
      return true;
    });
  }, [courses, typeFilter, majorFilter, semesterFilter, searchQuery]);
  const tableScrollRef = useRef(null);
  const paging = useDirectoryPagination(filteredCourses, JSON.stringify([typeFilter, majorFilter, semesterFilter, searchQuery]), () => tableScrollRef.current?.scrollTo({ top: 0 }));

  const dialogs = (
    <>
      <ErrorModal
        isOpen={errorModal.isOpen}
        title={errorModal.title}
        errors={errorModal.errors}
        onClose={() => setErrorModal({ isOpen: false, title: "", errors: [] })}
      />
      <ConfirmModal
        isOpen={deleteConfirmation !== null}
        title="Delete course?"
        description={`Are you sure you want to delete course ${deleteConfirmation?.courseCode || "this course"}? This action cannot be undone.`}
        confirmLabel="Delete"
        busy={deleting}
        details={[]}
        onConfirm={handleDelete}
        onCancel={() => {
          setDeleteConfirmation(null);
          setMessage({ text: "", type: "" });
        }}
      />
      <CourseImportModal
        isOpen={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        onImported={() => {
          fetchCourses();
        }}
      />
      <CourseFormModal
        key={`${modalOpen}-${editingCourseId || "new"}`}
        isOpen={modalOpen}
        isClosing={isCourseFormClosing}
        isEditing={isEditing}
        form={form}
        setForm={setForm}
        allCourses={courses}
        editingCourseId={editingCourseId}
        onClose={closeModal}
        onSubmit={handleFormSubmit}
        submitting={submitting}
      />
    </>
  );

  const feedback = message.text && (
    <div className={`feedback feedback-${message.type}`} role="alert">
      {message.text}
    </div>
  );

  const catalogueSearch = (
    <TableSearch label="Search courses">
      <input type="search" aria-label="Search courses by code or title" placeholder="Search course code or title…"
        value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} />
    </TableSearch>
  );

  const filters = (
    <section className={isAdmin ? "catalogue-directory-filters" : "catalogue-controls-card"}>
      <div className="filter-bar">
        <div className="type-tabs">
          {["ALL", "CORE", "ELECTIVE", "HUMA"].map((t) => (
            <button
              key={t}
              type="button"
              className={`type-tab ${typeFilter === t ? "active" : ""}`}
              onClick={() => setTypeFilter(t)}
            >
              {t === "ALL" ? "All Courses" : t === "HUMA" ? "Humanities" : t.charAt(0) + t.slice(1).toLowerCase() + "s"}
            </button>
          ))}
        </div>

        <div className="select-filters">
          <select
            value={majorFilter}
            onChange={(e) => setMajorFilter(e.target.value)}
            className="filter-select"
          >
            <option value="ALL">All Majors</option>
            <option value="CS">Computer Science (CS)</option>
            <option value="DMET">Media Engineering (DMET)</option>
          </select>

          <select
            value={semesterFilter}
            onChange={(e) => setSemesterFilter(e.target.value)}
            className="filter-select"
          >
            <option value="ALL">All Semesters</option>
            {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((sem) => (
              <option key={sem} value={sem}>
                Semester {sem}
              </option>
            ))}
          </select>
        </div>
      </div>
    </section>
  );

  if (isAdmin) {
    return (
      <div className="course-catalogue-page admin-course-catalogue">
        {dialogs}
        <AdvisingDirectoryLayout
          title="University Course Catalogue"
          busy={loading}
          headerSearch={catalogueSearch}
          filters={filters}
          onResetFilters={() => { setTypeFilter("ALL"); setMajorFilter("ALL"); setSemesterFilter("ALL"); }}
          filterAdjacentAction={
            <>
              <button type="button" className="page-back-button standard-template-create action-text-button" aria-label="Import CSV"
                title="Import CSV" onClick={() => setImportModalOpen(true)} disabled={modalOpen || importModalOpen}>
                <span className="standard-template-create-label">Import CSV</span>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                  strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M12 3v12m-4-4 4 4 4-4M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" />
                </svg>
              </button>
              <button type="button" className="page-back-button standard-template-create" aria-label="Add New Course"
                title="Add New Course" onClick={openAddModal} disabled={modalOpen || importModalOpen}>
                <span className="standard-template-create-label">Add New Course</span><span aria-hidden="true">+</span>
              </button>
            </>
          }
        >
          {feedback}
          {loading ? (
            <ContentSkeleton variant="table" tableClassName="advisor-plans-table advisor-directory-table advising-table" tableWrapClassName="advisor-plans-table-wrap" columns={["Course", "Type", "Credits / contact hours", "Faculty / majors", "Semester / seasons", "Prerequisites", "Actions"]} label="Loading course catalogue…" />
          ) : filteredCourses.length === 0 ? (
            <p className="admin-hint">No courses match your filter or search criteria.</p>
          ) : (
            <div ref={tableScrollRef} className="advisor-plans-table-wrap directory-scrollbar" role="group" aria-label="Course catalogue table" tabIndex={0}>
              <table className="advisor-plans-table advisor-directory-table advising-table" aria-labelledby="advisor-directory-heading">
                <thead>
                  <tr>
                    <th scope="col">Course</th>
                    <th scope="col">Type</th>
                    <th scope="col">Credits / contact hours</th>
                    <th scope="col">Faculty / majors</th>
                    <th scope="col">Semester / seasons</th>
                    <th scope="col">Prerequisites</th>
                    <th scope="col">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {paging.visibleRows.map((course) => (
                    <tr key={course._id}>
                      <td><strong>{course.code}</strong><small>{course.name}</small></td>
                      <td>{course.courseType}</td>
                      <td>
                        {course.creditHours} credits
                        <small>Lec {course.lectureHours || 0}h · Tut {course.tutorialHours || 0}h · Lab {course.labHours || 0}h</small>
                      </td>
                      <td>{course.faculty || "—"}<small>{course.majors?.join(" / ") || "—"}</small></td>
                      <td>
                        {course.recommendedSemester || "—"}
                        <small>{course.offeringSeasons?.map((season) => season.charAt(0) + season.slice(1).toLowerCase()).join(", ") || "—"}</small>
                      </td>
                      <td>
                        {course.prerequisites?.length > 0 ? (
                          <div className="prereq-chips-wrap">
                            {course.prerequisites.map((prerequisite) => (
                              <span key={prerequisite._id ?? prerequisite} className="prereq-chip">
                                {typeof prerequisite === "string" ? prerequisite : prerequisite.code}
                              </span>
                            ))}
                          </div>
                        ) : "None"}
                      </td>
                      <td>
                        <div className="catalogue-row-actions">
                          <button type="button" className="offering-icon-action is-edit" aria-label={`Edit details for ${course.code}`} title="Edit details"
                            onClick={() => openEditModal(course)}>
                            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                              <path d="m16 3 5 5-12 12-6 1 1-6L16 3ZM14 5l5 5" />
                            </svg>
                          </button>
                          <button type="button" className="delete-course-btn" aria-label={`Delete ${course.code}`}
                            onClick={() => setDeleteConfirmation({ courseId: course._id, courseCode: course.code })}>
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                              strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                              <path d="M4 7h16m-14 0 1 13h10l1-13M9 7V4h6v3m-5 4v5m4-5v5" />
                            </svg>
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                  <tr className="advisor-plans-grid-fill" aria-hidden="true"><td /><td /><td /><td /><td /><td /><td /></tr>
                </tbody>
              </table>
            </div>
          )}
          <DirectoryPagination arrows pagination={paging} label="Course catalogue pages" noun="courses" loading={loading} />
        </AdvisingDirectoryLayout>
      </div>
    );
  }

  return (
    <div className="course-catalogue-page">
      <PageNavigationBar />
      {dialogs}

      {/* Header Banner */}
      <div className="catalogue-header-row">
        <div>
          <h1 className="catalogue-title">University Course Catalogue</h1>
          <p className="catalogue-subtitle">
            Explore and manage core subjects, electives, and humanities across faculties and majors.
          </p>
        </div>
        {catalogueSearch}
      </div>

      {feedback}

      {/* Search & Filter Controls */}
      {filters}

      {/* Courses List */}
      <section ref={tableScrollRef} className="catalogue-results-section">
        <div className="results-topline">
          <span>Showing <strong>{filteredCourses.length}</strong> of {courses.length} courses</span>
        </div>

        {loading ? (
          <StudentDataSkeleton kind="catalogue" label="Loading course catalogue..." />
        ) : filteredCourses.length === 0 ? (
          <div className="empty-state">
            <p>No courses match your filter or search criteria.</p>
          </div>
        ) : (
          <div className="courses-grid">
            {paging.visibleRows.map((course) => {
              const typeClass =
                course.courseType === "ELECTIVE"
                  ? "type-elective"
                  : course.courseType === "HUMA"
                    ? "type-huma"
                    : "type-core";

              return (
                <div key={course._id} className="course-card">
                  <div className="course-card-top">
                    <div>
                      <span className={`course-type-pill ${typeClass}`}>
                        {course.courseType}
                      </span>
                      <h3 className="course-code">{course.code}</h3>
                      <h4 className="course-name">{course.name}</h4>
                    </div>
                    <div className="credits-badge">
                      <span className="credits-num">{course.creditHours}</span>
                      <span className="credits-label">CR</span>
                    </div>
                  </div>

                  <div className="course-meta-tags">
                    {course.faculty && (
                      <span className="meta-tag faculty-tag" title="Faculty">
                        {course.faculty}
                      </span>
                    )}
                    {course.recommendedSemester && (
                      <span className="meta-tag sem-tag">
                        Sem {course.recommendedSemester}
                      </span>
                    )}
                    {course.majors?.length > 0 && (
                      <span className="meta-tag major-tag">
                        {course.majors.join(" / ")}
                      </span>
                    )}
                    {course.offeringSeasons?.length > 0 && (
                      <span className="meta-tag season-tag">
                        {course.offeringSeasons.map((s) => s.charAt(0) + s.slice(1).toLowerCase()).join(", ")}
                      </span>
                    )}
                  </div>

                  <div className="contact-hours-bar">
                    <span>Lec: <strong>{course.lectureHours || 0}h</strong></span>
                    <span>Tut: <strong>{course.tutorialHours || 0}h</strong></span>
                    <span>Lab: <strong>{course.labHours || 0}h</strong></span>
                  </div>

                  {/* Prerequisites */}
                  <div className="course-prereqs-section">
                    <span className="prereq-heading">Prerequisites:</span>
                    {course.prerequisites?.length > 0 ? (
                      <div className="prereq-chips-wrap">
                        {course.prerequisites.map((p) => {
                          const pCode = typeof p === "object" ? p.code : p;
                          return (
                            <span key={typeof p === "object" ? p._id : p} className="prereq-chip">
                              {pCode}
                            </span>
                          );
                        })}
                      </div>
                    ) : (
                      <span className="no-prereq-text">None (Direct Entry)</span>
                    )}
                  </div>

                </div>
              );
            })}
          </div>
        )}
        <DirectoryPagination pagination={paging} label="Course catalogue pages" noun="courses" loading={loading} />
      </section>
    </div>
  );
}
