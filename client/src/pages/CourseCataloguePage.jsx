import { Fragment, useState, useEffect, useMemo, useRef } from "react";
import { Link } from "react-router-dom";
import useDialogFocus from "../components/useDialogFocus";
import {
  getCourses,
  createCourse,
  updateCourse,
  deleteCourse,
} from "../api/courseApi";
import { useAuth } from "../context/useAuth";
import CourseImportModal from "./CourseImportModal";
import FilterPanel from "../components/FilterPanel";
import UiIcon from "../components/UiIcon";
import "./courseCatalogue.css";

// Winter runs the odd semesters and Spring the even ones, so the recommended
// semester picker only offers semesters that can actually run in the selected
// season(s). Summer is deliberately absent from the catalogue form: it is not a
// semester-bearing season here, and it stays in the API enums so summer course
// offerings can still be created later.
const OFFERING_SEASONS = ["WINTER", "SPRING"];
const ALL_SEMESTERS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

// Selecting both seasons offers the union of the two, i.e. every semester.
const semestersForSeasons = (seasons) =>
  ALL_SEMESTERS.filter((semester) => {
    const isOdd = semester % 2 === 1;
    return seasons.some((season) => (season === "WINTER" ? isOdd : !isOdd));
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
  offeringSeasons: [...OFFERING_SEASONS],
  lectureHours: 2,
  tutorialHours: 2,
  labHours: 0,
  prerequisites: [],
};

// Error Dialog Modal
function ErrorModal({ isOpen, title, errors, onClose }) {
  const dialogRef = useDialogFocus(isOpen);
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === "Escape" && isOpen) onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div ref={dialogRef} tabIndex={-1} className="modal-overlay" onClick={onClose} role="alertdialog" aria-modal="true" aria-label={title || "Validation error"}>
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
function ConfirmModal({ isOpen, title, description, details, confirmLabel, onConfirm, onCancel }) {
  const dialogRef = useDialogFocus(isOpen);
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === "Escape" && isOpen) onCancel();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onCancel]);

  if (!isOpen) return null;

  return (
    <div ref={dialogRef} tabIndex={-1} className="modal-overlay" onClick={onCancel} role="alertdialog" aria-modal="true" aria-label={title || "Confirm action"}>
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
          <button type="button" className="secondary-button" onClick={onCancel} autoFocus>
            Cancel
          </button>
          <button type="button" className="primary-button modal-close-btn" onClick={onConfirm}>
            {confirmLabel}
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
  const dialogRef = useDialogFocus(isOpen);
  const [prereqSearch, setPrereqSearch] = useState("");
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
      : [...form.offeringSeasons, season];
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
      ref={dialogRef}
      tabIndex={-1}
      className="course-form-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={isEditing ? "Edit course" : "Add course"}
      onClick={() => { if (!submitting && !pendingPrereqChange) onClose(); }}
      onKeyDown={(event) => { if (event.key === "Escape" && !submitting && !pendingPrereqChange) onClose(); }}
    >
    <section
      className={`admin-card create-course-card${isClosing ? " closing" : ""}`}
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
        <button type="button" className="close-icon-btn" onClick={onClose} aria-label="Close course form" disabled={submitting}>
          ✕
        </button>
      </div>

      <form onSubmit={onSubmit} className="course-form">
        <div className="form-grid">
          <div className="form-group">
            <label htmlFor="courseCode">
              Course Code <span className="required-marker">*</span>
            </label>
            <input
              id="courseCode"
              name="code"
              type="text"
              placeholder="e.g. CSEN 501"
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
          
          <div className="form-row">
            <div className="form-group">
            <label htmlFor="faculty">
              Faculty <span className="required-marker">*</span>
            </label>
            <input
              id="faculty"
              name="faculty"
              type="text"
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
            <div className="checkbox-group">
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
          </div>
          

          {/* Contact Hours Breakdown */}
          <div className="form-group">
            <label htmlFor="lectureHours">
              Lecture Hours / Week <span className="required-marker">*</span>
            </label>
            <input
              id="lectureHours"
              name="lectureHours"
              type="number"
              min="0"
              max={maxContactHours(form, "lectureHours")}
              value={form.lectureHours}
              onChange={handleInputChange}
              required
            />
          </div>

          <div className="form-group">
            <label htmlFor="tutorialHours">
              Tutorial Hours / Week <span className="required-marker">*</span>
            </label>
            <input
              id="tutorialHours"
              name="tutorialHours"
              type="number"
              min="0"
              max={maxContactHours(form, "tutorialHours")}
              value={form.tutorialHours}
              onChange={handleInputChange}
              required
            />
          </div>

          <div className="form-group">
            <label htmlFor="labHours">
              Lab Hours / Week <span className="required-marker">*</span>
            </label>
            <input
              id="labHours"
              name="labHours"
              type="number"
              min="0"
              max={maxContactHours(form, "labHours")}
              value={form.labHours}
              onChange={handleInputChange}
              required
            />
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
                cursor: "not-allowed",
                fontWeight: "600",
              }}
              title="Credit hours is automatically calculated as Lecture + Tutorial + Lab hours"
            />
            <span style={{ fontSize: "0.75rem", color: "var(--muted, #64748b)", marginTop: "4px", display: "block" }}>
              Auto-calculated (Lecture + Tutorial + Lab hours), maximum {MAX_CREDIT_HOURS}
            </span>
          </div>

          {/* Offering Seasons Multi-Select */}
          <div className="form-group">
            <label>
              Offering Seasons <span className="required-marker">*</span>
            </label>
            <div className="checkbox-group">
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
              onChange={handleInputChange}
              disabled={semesterOptions.length === 0}
              required
            >
              <option value="">
                {semesterOptions.length === 0
                  ? "Select an offering season first"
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
            <label>Prerequisites</label>
            <input
              type="text"
              placeholder="Search existing courses to add as prerequisite..."
              value={prereqSearch}
              onChange={(e) => setPrereqSearch(e.target.value)}
              className="prereq-search-input"
              aria-label="Search eligible prerequisite courses"
            />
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
                      <span className="prereq-check">{isSelected ? "✓" : "+"}</span>
                      <strong>{c.code}</strong> — {c.name}
                      {c.recommendedSemester && (
                        <span className="meta-tag sem-tag prereq-sem-tag">
                          Sem {c.recommendedSemester}
                        </span>
                      )}
                    </button>
                  );
                })
              )}
            </div>
            <span className="semester-rule-hint">
              A prerequisite must cover {form.majors.join(" and ")} and sit in a
              semester before {form.recommendedSemester || "this course"}.
            </span>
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
                        aria-label={`Remove ${c?.code || "course"} prerequisite`}
                      >
                        ✕
                      </button>
                    </span>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <div className="modal-footer">
          <button type="button" className="secondary-button" onClick={onClose} disabled={submitting}>
            Cancel
          </button>
          <button type="submit" className="primary-button save-course-btn" disabled={submitting}>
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
  const [loadError, setLoadError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState({ text: "", type: "" });

  // Filters & Search
  const [searchQuery, setSearchQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState("ALL");
  const [majorFilter, setMajorFilter] = useState("ALL");
  const [semesterFilter, setSemesterFilter] = useState("ALL");
  const [expandedCourseId, setExpandedCourseId] = useState(null);
  const searchInput = useRef(null);

  const resetFilters = () => {
    setTypeFilter("ALL");
    setMajorFilter("ALL");
    setSemesterFilter("ALL");
  };
  const activeFilterCount = [typeFilter, majorFilter, semesterFilter].filter((value) => value !== "ALL").length;
  const activeFilters = [
    { key: "type", label: "Course type", value: typeFilter, text: { CORE: "Core", ELECTIVE: "Elective", HUMA: "Humanities" }[typeFilter], remove: () => setTypeFilter("ALL") },
    { key: "major", label: "Major", value: majorFilter, text: majorFilter, remove: () => setMajorFilter("ALL") },
    { key: "semester", label: "Semester", value: semesterFilter, text: semesterFilter, remove: () => setSemesterFilter("ALL") },
  ].filter((filter) => filter.value !== "ALL");
  const clearSearch = () => {
    setSearchQuery("");
    searchInput.current?.focus();
  };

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

  const fetchCourses = async () => {
    setLoading(true);
    setLoadError("");
    try {
      const response = await getCourses();
      setCourses(response.data.courses || []);
    } catch (err) {
      setLoadError(err.response?.data?.message || "Failed to load course catalogue.");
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

    // Courses stored before Summer left the form may still list it, and a stored
    // semester may not match the stored seasons, so normalise both here rather
    // than opening the form in a state the picker cannot represent.
    const offeringSeasons = (course.offeringSeasons || OFFERING_SEASONS).filter(
      (season) => OFFERING_SEASONS.includes(season),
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
    setMessage({ text: `${isEditing ? "Edit" : "Creation"} cancelled.`, type: "info" });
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
        setMessage({ text: `Course ${payload.code} updated successfully!`, type: "success" });
      } else {
        await createCourse(payload);
        setMessage({ text: `Course ${payload.code} added to catalogue!`, type: "success" });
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
    const { courseId, courseCode } = deleteConfirmation;
    setDeleteConfirmation(null);
    try {
      await deleteCourse(courseId);
      setMessage({ text: `Course ${courseCode} deleted successfully.`, type: "success" });
      await fetchCourses();
    } catch (err) {
      const errorMessage = err.response?.data?.message || "Failed to delete course.";
      setMessage({ text: errorMessage, type: "error" });
      setErrorModal({
        isOpen: true,
        title: "Unable to Delete Course",
        errors: [errorMessage],
      });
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

  return (
    <div className="course-catalogue-page">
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
        details={[]}
        onConfirm={handleDelete}
        onCancel={() => {
          setDeleteConfirmation(null);
          setMessage({ text: "Deletion cancelled.", type: "info" });
        }}
      />

      {/* Header Banner */}
      <div className="catalogue-header-row">
        <div>
          <Link to="/home" className="back-link">← Workspace</Link>
          <h1 className="catalogue-title">Course catalogue</h1>
          <p className="catalogue-subtitle">
            Browse course records, credit hours and curriculum requirements.
          </p>
        </div>
        {isAdmin && !modalOpen && (
          <div className="catalogue-header-actions">
            <button
              type="button"
              className="secondary-button import-course-header-btn"
              onClick={() => setImportModalOpen(true)}
            >
              Import CSV
            </button>
            <button type="button" className="primary-button add-course-header-btn" onClick={openAddModal}>
              + Add course
            </button>
          </div>
        )}
      </div>
      <CourseImportModal
        isOpen={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        onImported={() => {
          fetchCourses();
          setMessage({ text: "Courses imported successfully.", type: "success" });
        }}
      />
      <CourseFormModal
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

      {message.text && (
        <div className={`feedback feedback-${message.type}`} role={message.type === "error" ? "alert" : "status"}>
          {message.text}
        </div>
      )}

      <section className="catalogue-results-section" aria-labelledby="catalogue-results-heading" aria-busy={loading}>
        <div className="results-topline">
          <h2 id="catalogue-results-heading">Course records</h2>
          <span role="status">{loading ? "Loading catalogue…" : loadError ? "Records unavailable" : searchQuery.trim() || activeFilterCount > 0 ? `${filteredCourses.length} of ${courses.length} courses` : `${courses.length} course${courses.length === 1 ? "" : "s"}`}</span>
        </div>
      <div className="catalogue-search-toolbar" aria-label="Find courses">
        <div className="catalogue-search-field">
          <label htmlFor="catalogue-search">Search courses</label>
          <div className="search-bar-wrap">
          <UiIcon name="search" size={20} />
          <input
            ref={searchInput}
            id="catalogue-search"
            type="search"
            placeholder="Course code or title"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            className="search-input"
          />
          {searchQuery ? <button className="catalogue-search-clear" type="button" aria-label="Clear course search" onClick={clearSearch}>Clear</button> : null}
          </div>
        </div>
        <FilterPanel activeCount={activeFilterCount} onReset={resetFilters}>
          <div className="catalogue-filter-fields">
            <label htmlFor="catalogue-type">Course type
              <select id="catalogue-type" value={typeFilter} onChange={(event) => setTypeFilter(event.target.value)}>
                <option value="ALL">All course types</option>
                <option value="CORE">Core</option>
                <option value="ELECTIVE">Elective</option>
                <option value="HUMA">Humanities</option>
              </select>
            </label>
            <label htmlFor="catalogue-major">Major
              <select id="catalogue-major" value={majorFilter} onChange={(event) => setMajorFilter(event.target.value)}>
                <option value="ALL">All majors</option>
                <option value="CS">Computer Science (CS)</option>
                <option value="DMET">Media Engineering (DMET)</option>
              </select>
            </label>
            <label htmlFor="catalogue-semester">Recommended semester
              <select id="catalogue-semester" value={semesterFilter} onChange={(event) => setSemesterFilter(event.target.value)}>
                <option value="ALL">All semesters</option>
                {ALL_SEMESTERS.map((semester) => <option key={semester} value={semester}>Semester {semester}</option>)}
              </select>
            </label>
          </div>
        </FilterPanel>
      </div>
      {activeFilters.length ? <div className="catalogue-active-filters" aria-label="Applied course filters"><span>Filtered by</span>{activeFilters.map((filter) => <button key={filter.key} type="button" onClick={filter.remove} aria-label={`Remove ${filter.label.toLowerCase()} filter`}>{filter.label}: {filter.text} <span aria-hidden="true">×</span></button>)}</div> : null}
        {loading ? (
          <div className="loading-state" role="status">Loading course catalogue...</div>
        ) : loadError ? (
          <div className="empty-state" role="alert">
            <h3>Catalogue unavailable</h3>
            <p>{loadError}</p>
            <button type="button" className="secondary-button" onClick={fetchCourses}>Retry catalogue</button>
          </div>
        ) : filteredCourses.length === 0 ? (
          <div className="empty-state">
            <h3>{courses.length ? "No matching courses" : "No courses yet"}</h3>
            <p>{courses.length ? "Try a different course code or title, or clear your filters." : "Add a course or import a CSV file to start the catalogue."}</p>
            {(searchQuery || activeFilterCount > 0) ? (
              <button type="button" className="secondary-button" onClick={() => { setSearchQuery(""); resetFilters(); }}>
                Clear search and filters
              </button>
            ) : isAdmin ? (
              <button type="button" className="primary-button" onClick={openAddModal}>Add course</button>
            ) : null}
          </div>
        ) : (
          <div className="catalogue-table-scroll" tabIndex={0} role="region" aria-label="Course catalogue table">
            <table className="catalogue-table">
              <caption className="visually-hidden">Course catalogue. Open Details for contact hours, offering seasons and prerequisites.</caption>
              <thead>
                <tr>
                  <th scope="col">Course</th>
                  <th scope="col">Type</th>
                  <th scope="col">Major</th>
                  <th scope="col">Semester</th>
                  <th scope="col" className="numeric-column">Credits</th>
                  <th scope="col" className="actions-column">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredCourses.map((course) => {
                  const expanded = expandedCourseId === course._id;
                  const detailsId = `catalogue-details-${course._id}`;
                  return (
                    <Fragment key={course._id}>
                      <tr className={expanded ? "catalogue-row-expanded" : ""}>
                        <th scope="row" className="catalogue-course-cell">
                          <span className="catalogue-course-code">{course.code}</span>
                          <span className="catalogue-course-name">{course.name}</span>
                        </th>
                        <td>{course.courseType === "HUMA" ? "Humanities" : course.courseType === "ELECTIVE" ? "Elective" : "Core"}</td>
                        <td>{course.majors?.join(" / ") || "—"}</td>
                        <td>{course.recommendedSemester || "—"}</td>
                        <td className="numeric-column">{course.creditHours}</td>
                        <td className="actions-column">
                          <div className="catalogue-row-actions">
                            <button type="button" className="catalogue-details-btn" aria-expanded={expanded}
                              aria-controls={detailsId} aria-label={`${course.code} details`}
                              onClick={() => setExpandedCourseId(expanded ? null : course._id)}>
                              {expanded ? "Close details" : "Details"}
                            </button>
                            {isAdmin && <>
                              <button type="button" className="edit-course-btn" aria-label={`Edit ${course.code}`}
                                onClick={() => openEditModal(course)}>Edit</button>
                              <button type="button" className="delete-course-btn" aria-label={`Delete ${course.code}`}
                                onClick={() => setDeleteConfirmation({ courseId: course._id, courseCode: course.code })}>Delete</button>
                            </>}
                          </div>
                        </td>
                      </tr>
                      <tr id={detailsId} hidden={!expanded} className="catalogue-detail-row">
                        <td colSpan={6}>
                          <div className="catalogue-detail-content">
                            <h3>{course.code} · {course.name}</h3>
                            <dl className="catalogue-detail-grid">
                              <div><dt>Faculty</dt><dd>{course.faculty || "Not specified"}</dd></div>
                              <div><dt>Offering seasons</dt><dd>{course.offeringSeasons?.map((season) => season.charAt(0) + season.slice(1).toLowerCase()).join(", ") || "Not specified"}</dd></div>
                              <div><dt>Weekly contact hours</dt><dd>Lecture {course.lectureHours || 0}h · Tutorial {course.tutorialHours || 0}h · Lab {course.labHours || 0}h</dd></div>
                              <div><dt>Prerequisites</dt><dd>{course.prerequisites?.length
                                ? course.prerequisites.map((prerequisite) => prerequisite && typeof prerequisite === "object" ? prerequisite.code || "Unavailable course" : courses.find((item) => item._id === prerequisite)?.code || prerequisite).join(", ")
                                : "None"}</dd></div>
                              {course.majorSemesters?.length > 0 && <div><dt>Semester by major</dt><dd>{course.majorSemesters.map((entry) => `${entry.major}: semester ${entry.semester}`).join(" · ")}</dd></div>}
                            </dl>
                          </div>
                        </td>
                      </tr>
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
