import { useState, useEffect, useMemo } from "react";
import { Link } from "react-router-dom";
import {
  getCourses,
  createCourse,
  updateCourse,
  deleteCourse,
} from "../api/courseApi";
import { useAuth } from "../context/useAuth";
import CourseImportModal from "./CourseImportModal";

const initialFormState = {
  code: "",
  name: "",
  creditHours: 3,
  courseType: "CORE",
  faculty: "MET",
  majors: ["CS", "DMET"],
  recommendedSemester: 1,
  offeringSeasons: ["WINTER", "SPRING"],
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

// Course Form Modal (Add / Edit)
function CourseFormModal({
  isOpen,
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

  if (!isOpen) return null;

  const handleInputChange = (e) => {
    const { name, value, type } = e.target;
    setForm((prev) => ({
      ...prev,
      [name]: type === "number" ? (value === "" ? "" : Number(value)) : value,
    }));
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
    setForm((prev) => {
      const seasons = prev.offeringSeasons.includes(season)
        ? prev.offeringSeasons.filter((s) => s !== season)
        : [...prev.offeringSeasons, season];
      return { ...prev, offeringSeasons: seasons };
    });
  };

  const handlePrereqToggle = (courseId) => {
    setForm((prev) => {
      const prerequisites = prev.prerequisites.includes(courseId)
        ? prev.prerequisites.filter((id) => id !== courseId)
        : [...prev.prerequisites, courseId];
      return { ...prev, prerequisites };
    });
  };

  // Filter available prerequisites (exclude the course itself when editing)
  const availablePrereqs = allCourses.filter(
    (c) =>
      c._id !== editingCourseId &&
      (c.code.toLowerCase().includes(prereqSearch.toLowerCase()) ||
        c.name.toLowerCase().includes(prereqSearch.toLowerCase()))
  );

  return (
    <div className="modal-overlay" onClick={onClose} role="dialog" aria-modal="true">
      <div className="modal-content course-modal-content" onClick={(e) => e.stopPropagation()}>
        <div className="course-modal-header">
          <div>
            <span className="step-label">{isEditing ? "EDIT COURSE" : "NEW COURSE"}</span>
            <h2 className="modal-title">
              {isEditing ? `Edit Course: ${form.code}` : "Add Course to Catalogue"}
            </h2>
          </div>
          <button type="button" className="close-icon-btn" onClick={onClose} aria-label="Close">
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

            <div className="form-group">
              <label htmlFor="creditHours">
                Credit Hours <span className="required-marker">*</span>
              </label>
              <input
                id="creditHours"
                name="creditHours"
                type="number"
                step="1"
                min="1"
                value={form.creditHours}
                onChange={handleInputChange}
                required
              />
            </div>

            <div className="form-group">
              <label htmlFor="faculty">Faculty</label>
              <input
                id="faculty"
                name="faculty"
                type="text"
                value={form.faculty}
                onChange={handleInputChange}
                required
              />
            </div>

            <div className="form-group">
              <label htmlFor="recommendedSemester">Recommended Semester (1-10)</label>
              <input
                id="recommendedSemester"
                name="recommendedSemester"
                type="number"
                min="1"
                max="10"
                value={form.recommendedSemester || ""}
                onChange={handleInputChange}
              />
            </div>

            {/* Majors Multi-Select */}
            <div className="form-group">
              <label>Applicable Majors</label>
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

            {/* Offering Seasons Multi-Select */}
            <div className="form-group">
              <label>Offering Seasons</label>
              <div className="checkbox-group">
                {["WINTER", "SPRING", "SUMMER"].map((season) => (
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

            {/* Contact Hours Breakdown */}
            <div className="form-group">
              <label htmlFor="lectureHours">Lecture Hours / Week</label>
              <input
                id="lectureHours"
                name="lectureHours"
                type="number"
                min="0"
                value={form.lectureHours}
                onChange={handleInputChange}
              />
            </div>

            <div className="form-group">
              <label htmlFor="tutorialHours">Tutorial Hours / Week</label>
              <input
                id="tutorialHours"
                name="tutorialHours"
                type="number"
                min="0"
                value={form.tutorialHours}
                onChange={handleInputChange}
              />
            </div>

            <div className="form-group">
              <label htmlFor="labHours">Lab Hours / Week</label>
              <input
                id="labHours"
                name="labHours"
                type="number"
                min="0"
                value={form.labHours}
                onChange={handleInputChange}
              />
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
              />
              <div className="prereq-selector-list">
                {availablePrereqs.length === 0 ? (
                  <div className="no-prereq-msg">No matching courses found.</div>
                ) : (
                  availablePrereqs.slice(0, 15).map((c) => {
                    const isSelected = form.prerequisites.includes(c._id);
                    return (
                      <button
                        key={c._id}
                        type="button"
                        className={`prereq-tag-btn ${isSelected ? "selected" : ""}`}
                        onClick={() => handlePrereqToggle(c._id)}
                      >
                        <span className="prereq-check">{isSelected ? "✓" : "+"}</span>
                        <strong>{c.code}</strong> — {c.name}
                      </button>
                    );
                  })
                )}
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
      </div>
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
  const [importOpen, setImportOpen] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [editingCourseId, setEditingCourseId] = useState(null);
  const [form, setForm] = useState(initialFormState);

  const [errorModal, setErrorModal] = useState({
    isOpen: false,
    title: "",
    errors: [],
  });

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
    // fetchCourses sets loading itself; calling it synchronously from the effect
    // body is what React flags, so the call is wrapped in a microtask.
    Promise.resolve().then(fetchCourses);
  }, []);

  const openAddModal = () => {
    setIsEditing(false);
    setEditingCourseId(null);
    setForm(initialFormState);
    setModalOpen(true);
  };

  const openEditModal = (course) => {
    setIsEditing(true);
    setEditingCourseId(course._id);
    setForm({
      code: course.code,
      name: course.name,
      creditHours: course.creditHours,
      courseType: course.courseType,
      faculty: course.faculty || "MET",
      majors: course.majors || [],
      recommendedSemester: course.recommendedSemester || "",
      offeringSeasons: course.offeringSeasons || ["WINTER", "SPRING"],
      lectureHours: course.lectureHours || 0,
      tutorialHours: course.tutorialHours || 0,
      labHours: course.labHours || 0,
      prerequisites: (course.prerequisites || []).map((p) => (typeof p === "object" ? p._id : p)),
    });
    setModalOpen(true);
  };

  const closeModal = () => {
    setModalOpen(false);
  };

  const handleFormSubmit = async (e) => {
    e.preventDefault();
    setMessage({ text: "", type: "" });

    // Client side validation
    const errors = [];
    if (!form.code.trim()) errors.push("Course code is required.");
    if (!form.name.trim()) errors.push("Course name is required.");
    if (form.creditHours < 0) errors.push("Credit hours cannot be negative.");
    if (isEditing && form.prerequisites.includes(editingCourseId)) {
      errors.push("A course cannot list itself as a prerequisite.");
    }

    if (errors.length > 0) {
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
        await updateCourse(editingCourseId, form);
        setMessage({ text: `Course ${form.code} updated successfully!`, type: "success" });
      } else {
        await createCourse(form);
        setMessage({ text: `Course ${form.code} added to catalogue!`, type: "success" });
      }
      setModalOpen(false);
      await fetchCourses();
    } catch (err) {
      const backendErrors =
        err.response?.data?.errors?.map((e) => e.message) ||
        (err.response?.data?.message ? [err.response.data.message] : ["Failed to save course."]);

      setErrorModal({
        isOpen: true,
        title: isEditing ? "Unable to Update Course" : "Unable to Create Course",
        errors: backendErrors,
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (courseId, courseCode) => {
    if (!window.confirm(`Are you sure you want to delete course ${courseCode}?`)) return;
    try {
      await deleteCourse(courseId);
      setMessage({ text: `Course ${courseCode} deleted successfully.`, type: "success" });
      await fetchCourses();
    } catch (err) {
      setErrorModal({
        isOpen: true,
        title: "Unable to Delete Course",
        errors: [err.response?.data?.message || "Failed to delete course."],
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
    <div className="catalogue-page">
      <ErrorModal
        isOpen={errorModal.isOpen}
        title={errorModal.title}
        errors={errorModal.errors}
        onClose={() => setErrorModal({ isOpen: false, title: "", errors: [] })}
      />

      <CourseFormModal
        isOpen={modalOpen}
        isEditing={isEditing}
        form={form}
        setForm={setForm}
        allCourses={courses}
        editingCourseId={editingCourseId}
        onClose={closeModal}
        onSubmit={handleFormSubmit}
        submitting={submitting}
      />

      <CourseImportModal
        isOpen={importOpen}
        onClose={() => setImportOpen(false)}
        onImported={fetchCourses}
      />

      {/* Header Banner */}
      <div className="catalogue-header-row">
        <div>
          <Link to="/home" className="back-link">← Back to Overview</Link>
          <h1 className="catalogue-title">University Course Catalogue</h1>
          <p className="catalogue-subtitle">
            Explore and manage core subjects, electives, and humanities across faculties and majors.
          </p>
        </div>
        {isAdmin && (
          <div className="catalogue-header-actions">
            <button
              type="button"
              className="secondary-button add-course-header-btn"
              onClick={() => setImportOpen(true)}
            >
              Import from CSV
            </button>
            <button type="button" className="primary-button add-course-header-btn" onClick={openAddModal}>
              + Add New Course
            </button>
          </div>
        )}
      </div>

      {message.text && (
        <div className={`feedback feedback-${message.type}`} role="alert">
          {message.text}
        </div>
      )}

      {/* Search & Filter Controls */}
      <section className="catalogue-controls-card">
        <div className="search-bar-wrap">
          <span className="search-icon" aria-hidden="true">🔍</span>
          <input
            type="text"
            placeholder="Search by course code or title (e.g., CSEN 501, Data Base)..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="search-input"
          />
          {searchQuery && (
            <button
              type="button"
              className="clear-search-btn"
              onClick={() => setSearchQuery("")}
            >
              ✕
            </button>
          )}
        </div>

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

      {/* Courses List */}
      <section className="catalogue-results-section">
        <div className="results-topline">
          <span>Showing <strong>{filteredCourses.length}</strong> of {courses.length} courses</span>
        </div>

        {loading ? (
          <div className="loading-state">Loading course catalogue...</div>
        ) : filteredCourses.length === 0 ? (
          <div className="empty-state">
            <p>No courses match your filter or search criteria.</p>
            {isAdmin && (
              <button type="button" className="primary-button create-first-btn" onClick={openAddModal}>
                + Create Course
              </button>
            )}
          </div>
        ) : (
          <div className="courses-grid">
            {filteredCourses.map((course) => {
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

                  {/* Admin Actions */}
                  {isAdmin && (
                    <div className="course-card-actions">
                      <button
                        type="button"
                        className="edit-course-btn"
                        onClick={() => openEditModal(course)}
                      >
                        Edit Details
                      </button>
                      <button
                        type="button"
                        className="delete-course-btn"
                        onClick={() => handleDelete(course._id, course.code)}
                        title="Delete course"
                      >
                        ✕
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
