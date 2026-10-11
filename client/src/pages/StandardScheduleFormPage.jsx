import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { getApiErrorMessage } from "../api/authApi";
import { getAcademicTerms, getActiveAcademicTerm } from "../api/academicTermApi";
import { listCourseOfferings } from "../api/courseOfferingApi";
import {
  createStandardSchedule,
  getStandardSchedule,
  updateStandardSchedule,
} from "../api/standardScheduleApi";
import AppPageShell from "./AppPageShell";
import { MAJORS, statusLabel } from "./courseOfferingConstants";
import "./coordinator.css";

const termLabel = (term) => `${term.academicYear} ${statusLabel(term.season)}`;

const offeringId = (offering) => offering.id || offering._id;
const offeringCourse = (offering) =>
  typeof offering.course === "object"
    ? offering.course
    : offering.courseDetails || {};

// A selected group number represents the complete component group. A
// 3-hour course can therefore have two lecture rows with group number 1
// (weekly + biweekly), and a 4-hour tutorial can have two tutorial rows with
// the same number. The template stores the number once and includes all rows.
const groupOptions = (groups = []) => {
  const grouped = new Map();
  groups.forEach((group) => {
    const number = Number(group.groupNumber);
    if (!grouped.has(number)) grouped.set(number, []);
    grouped.get(number).push(group);
  });

  return [...grouped.entries()]
    .sort(([first], [second]) => first - second)
    .map(([groupNumber, rows]) => ({ groupNumber, rows }));
};

const selectorGroups = (groups = []) => {
  return groupOptions(groups).map(({ groupNumber, rows }) => ({
    id: rows[0].id || rows[0]._id,
    groupNumber,
    lectureGroupNumber: rows[0].lectureGroupNumber,
    day: rows.map((row) => row.day).join(" / "),
    startTime: rows.map((row) => row.startTime).join(" / "),
    endTime: rows.map((row) => row.endTime).join(" / "),
    room: rows
      .map(
        (row) =>
          `${row.room}${row.frequency === "BIWEEKLY" ? " (Biweekly)" : ""}`
      )
      .join(" / "),
  }));
};

export default function StandardScheduleFormPage() {
  const { templateId } = useParams();
  const isEditing = Boolean(templateId);
  const navigate = useNavigate();

  const [terms, setTerms] = useState([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState(null);

  // Template Form State
  const [formData, setFormData] = useState({
    name: "",
    academicTerm: "",
    major: "CS",
    semester: 7,
    groupNumber: 1,
    publicationStatus: "PUBLISHED",
  });

  const [assignedStudentsCount, setAssignedStudentsCount] = useState(0);

  // Course Offerings available for the selected term + major + semester
  const [availableOfferings, setAvailableOfferings] = useState([]);
  const [loadingOfferings, setLoadingOfferings] = useState(false);

  // Selected courses in the template: Array of {
  //   courseId,
  //   courseOfferingId,
  //   courseCode,
  //   courseName,
  //   creditHours,
  //   lectureGroupNumber,
  //   tutorialGroupNumber,
  //   labGroupNumber
  // }
  const [selectedCourses, setSelectedCourses] = useState([]);

  // Load initial reference data (terms, and existing template if editing)
  useEffect(() => {
    let cancelled = false;

    const initialize = async () => {
      setLoading(true);
      try {
        const termsRes = await getAcademicTerms();
        const termList = termsRes.data.terms || [];
        if (cancelled) return;
        setTerms(termList);

        if (isEditing) {
          const tmplRes = await getStandardSchedule(templateId);
          if (cancelled) return;
          const tmpl = tmplRes.data.template;

          setFormData({
            name: tmpl.name || "",
            academicTerm: tmpl.academicTerm?._id || tmpl.academicTerm,
            major: tmpl.major,
            semester: tmpl.semester,
            groupNumber: tmpl.groupNumber || tmpl.studyGroup || 1,
            publicationStatus: tmpl.publicationStatus || "PUBLISHED",
          });

          setAssignedStudentsCount(tmplRes.data.assignedStudentsCount || 0);

          // Populate existing courses
          const mappedCourses = (tmpl.courses || []).map((c) => ({
            courseId: c.course?._id || c.course,
            courseOfferingId: c.courseOffering?._id || c.courseOffering,
            courseCode: c.course?.code || "",
            courseName: c.course?.name || "",
            creditHours: c.creditHours || c.course?.creditHours || 0,
            lectureGroupNumber: c.lectureGroupNumber ? Number(c.lectureGroupNumber) : "",
            tutorialGroupNumber: c.tutorialGroupNumber ? Number(c.tutorialGroupNumber) : "",
            labGroupNumber: c.labGroupNumber ? Number(c.labGroupNumber) : "",
          }));
          setSelectedCourses(mappedCourses);
        } else {
          // Default to active term
          let defaultTermId = "";
          try {
            const activeRes = await getActiveAcademicTerm();
            defaultTermId = activeRes.data.term?._id || "";
          } catch {
            if (termList.length > 0) defaultTermId = termList[0]._id;
          }
          if (defaultTermId) {
            setFormData((cur) => ({ ...cur, academicTerm: defaultTermId }));
          }
        }
      } catch (err) {
        if (!cancelled) {
          setFeedback({
            type: "error",
            text: getApiErrorMessage(err, "Failed to load template data."),
          });
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void initialize();

    return () => {
      cancelled = true;
    };
  }, [templateId, isEditing]);

  // Load course offerings whenever academicTerm, major, or semester changes
  useEffect(() => {
    let cancelled = false;
    if (!formData.academicTerm || !formData.major || !formData.semester) {
      // Clear options when the filter is reset; this effect synchronizes the
      // async offering list with the selected term/cohort.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setAvailableOfferings([]);
      return;
    }

    const loadOfferings = async () => {
      setLoadingOfferings(true);
      try {
        const res = await listCourseOfferings({
          academicTerm: formData.academicTerm,
          major: formData.major,
          semester: formData.semester,
          schedulableOnly: true,
        });
        if (cancelled) return;
        setAvailableOfferings(
          (res.data.offerings || []).filter(
            (offering) => offering.isSchedulable !== false
          )
        );
      } catch {
        if (!cancelled) {
          setAvailableOfferings([]);
        }
      } finally {
        if (!cancelled) setLoadingOfferings(false);
      }
    };

    void loadOfferings();

    return () => {
      cancelled = true;
    };
  }, [formData.academicTerm, formData.major, formData.semester]);

  // Sync course codes/names from available offerings if they were loaded later
  useEffect(() => {
    if (availableOfferings.length === 0 || selectedCourses.length === 0) return;

    // Hydrate existing template rows after their referenced offerings load.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSelectedCourses((current) =>
      current.map((item) => {
        const offering = availableOfferings.find(
          (o) => String(offeringId(o)) === String(item.courseOfferingId)
        );
        if (offering) {
          const course = offeringCourse(offering);
          return {
            ...item,
            courseCode: course.code || "",
            courseName: course.name || "",
            creditHours: item.creditHours || course.creditHours || 0,
          };
        }
        return item;
      })
    );
  }, [availableOfferings, selectedCourses.length]);

  // Calculate total credit hours
  const totalCreditHours = useMemo(() => {
    return selectedCourses.reduce((sum, c) => sum + (Number(c.creditHours) || 0), 0);
  }, [selectedCourses]);

  // Calculate live timetable clash warnings
  const clashes = useMemo(() => {
    const slots = [];
    selectedCourses.forEach((sc) => {
      const offering = availableOfferings.find(
        (o) => String(offeringId(o)) === String(sc.courseOfferingId)
      );
      if (!offering || !offering.groups) return;

      const checkAndAddSlot = (type, groupNum) => {
        if (!groupNum) return;
        const groups = offering.groups.filter(
          (g) => g.type === type && Number(g.groupNumber) === Number(groupNum)
        );
        groups.forEach((group) => {
          slots.push({
            courseCode: sc.courseCode || offeringCourse(offering).code,
            type,
            groupNumber: group.groupNumber,
            day: group.day,
            startTime: group.startTime,
            endTime: group.endTime,
          });
        });
      };

      checkAndAddSlot("LECTURE", sc.lectureGroupNumber);
      checkAndAddSlot("TUTORIAL", sc.tutorialGroupNumber);
      checkAndAddSlot("LAB", sc.labGroupNumber);
    });

    const detectedClashes = [];
    for (let i = 0; i < slots.length; i++) {
      for (let j = i + 1; j < slots.length; j++) {
        const s1 = slots[i];
        const s2 = slots[j];
        if (s1.day === s2.day) {
          if (s1.startTime < s2.endTime && s2.startTime < s1.endTime) {
            detectedClashes.push(
              `${s1.courseCode} (${s1.type} G${s1.groupNumber}) overlaps with ${s2.courseCode} (${s2.type} G${s2.groupNumber}) on ${s1.day} (${s1.startTime}–${s1.endTime} vs ${s2.startTime}–${s2.endTime})`
            );
          }
        }
      }
    }
    return detectedClashes;
  }, [selectedCourses, availableOfferings]);

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setFormData((cur) => ({
      ...cur,
      [name]: name === "semester" || name === "groupNumber" ? Number(value) : value,
    }));
  };

  const handleToggleCourse = (offering) => {
    const course = offeringCourse(offering);
    const courseId = course._id || offering.course;
    const selectedOfferingId = offeringId(offering);

    const existsIndex = selectedCourses.findIndex(
      (c) => String(c.courseOfferingId) === String(selectedOfferingId)
    );

    if (existsIndex >= 0) {
      // Remove course
      setSelectedCourses((cur) => cur.filter((_, idx) => idx !== existsIndex));
    } else {
      // Add course with first available groups as defaults
      const lectureGroup = offering.groups?.find((g) => g.type === "LECTURE");
      const tutorialGroup = offering.groups?.find(
        (g) => g.type === "TUTORIAL" && (!lectureGroup || Number(g.lectureGroupNumber) === Number(lectureGroup.groupNumber))
      );
      const labGroup = offering.groups?.find((g) => g.type === "LAB");

      setSelectedCourses((cur) => [
        ...cur,
        {
          courseId,
          courseOfferingId: selectedOfferingId,
          courseCode: course.code || "",
          courseName: course.name || "",
          creditHours: course.creditHours || 0,
          lectureGroupNumber: lectureGroup ? lectureGroup.groupNumber : "",
          tutorialGroupNumber: tutorialGroup ? tutorialGroup.groupNumber : "",
          labGroupNumber: labGroup ? labGroup.groupNumber : "",
        },
      ]);
    }
  };

  const handleUpdateCourseGroup = (offeringId, groupField, value) => {
    setSelectedCourses((cur) =>
      cur.map((c) => {
        if (String(c.courseOfferingId) === String(offeringId)) {
          return {
            ...c,
            [groupField]: value === "" ? "" : Number(value),
            ...(groupField === "lectureGroupNumber"
              ? { tutorialGroupNumber: "" }
              : {}),
          };
        }
        return c;
      })
    );
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setFeedback(null);

    if (selectedCourses.length === 0) {
      setFeedback({
        type: "error",
        text: "Please select at least one course for this standard schedule template.",
      });
      setSubmitting(false);
      return;
    }

    if (clashes.length > 0) {
      setFeedback({
        type: "error",
        text: `Cannot save template due to timetable clash: ${clashes[0]}`,
      });
      setSubmitting(false);
      return;
    }

    const payload = {
      name: formData.name.trim() || undefined,
      academicTerm: formData.academicTerm,
      major: formData.major,
      semester: Number(formData.semester),
      groupNumber: Number(formData.groupNumber),
      publicationStatus: formData.publicationStatus,
      courses: selectedCourses.map((c) => ({
        courseOffering: c.courseOfferingId,
        course: c.courseId,
        creditHours: Number(c.creditHours),
        lectureGroupNumber: c.lectureGroupNumber ? Number(c.lectureGroupNumber) : undefined,
        tutorialGroupNumber: c.tutorialGroupNumber ? Number(c.tutorialGroupNumber) : undefined,
        labGroupNumber: c.labGroupNumber ? Number(c.labGroupNumber) : undefined,
      })),
    };

    try {
      if (isEditing) {
        await updateStandardSchedule(templateId, payload);
        navigate("/coordinator/standard-schedules", {
          state: { message: `Standard schedule template updated successfully.` },
        });
      } else {
        await createStandardSchedule(payload);
        navigate("/coordinator/standard-schedules", {
          state: {
            message: `Standard schedule template created successfully for Group ${formData.groupNumber}.`,
          },
        });
      }
    } catch (err) {
      setFeedback({
        type: "error",
        text: getApiErrorMessage(err, "Unable to save standard schedule template."),
      });
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <AppPageShell
        eyebrow="COORDINATOR"
        title={isEditing ? "Edit schedule template" : "Create schedule template"}
        backTo="/coordinator/standard-schedules"
        backLabel="Templates"
      >
        <div className="admin-panel">
          <p className="admin-hint loading-indicator">Loading template configuration…</p>
        </div>
      </AppPageShell>
    );
  }

  return (
    <AppPageShell
      eyebrow="COORDINATOR · SCHEDULE TEMPLATES"
      title={
        isEditing
          ? `Edit Group ${formData.groupNumber} template.`
          : "Create standard schedule template."
      }
      description="Configure standard schedule templates for normal students, including course groups and credit hours."
      backTo="/coordinator/standard-schedules"
      backLabel="Templates"
      wide
    >
      {feedback ? (
        <div
          className={`feedback feedback-${feedback.type}`}
          role="alert"
          style={{ marginBottom: 18 }}
        >
          {feedback.text}
        </div>
      ) : null}

      {isEditing && assignedStudentsCount > 0 ? (
        <div
          className="admin-panel"
          style={{
            borderLeft: "4px solid #ffc107",
            marginBottom: 20,
            background: "rgba(255, 193, 7, 0.08)",
          }}
        >
          <h3 style={{ margin: "0 0 6px 0", color: "#ffc107" }}>
            Active Student Assignments ({assignedStudentsCount})
          </h3>
          <p className="admin-hint" style={{ margin: 0 }}>
            This published template is actively assigned to {assignedStudentsCount} student(s).
            To protect existing student records and timetable stability, modifying courses,
            changing the group number, or unpublishing will require reassigning these students
            first.
          </p>
        </div>
      ) : null}

      <form className="standard-schedule-form" onSubmit={handleSubmit}>
        {/* Template Metadata Panel */}
        <section className="admin-panel" style={{ marginBottom: 20 }}>
          <h2 style={{ fontSize: "1.1rem", margin: "0 0 16px 0" }}>Template Details</h2>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
              gap: 16,
            }}
          >
            <label style={{ display: "grid", gap: 6, fontWeight: 650, fontSize: "0.85rem" }}>
              Academic term *
              <select
                name="academicTerm"
                value={formData.academicTerm}
                onChange={handleInputChange}
                required
                disabled={isEditing}
              >
                {terms.map((t) => (
                  <option key={t._id} value={t._id}>
                    {termLabel(t)} {t.status === "ACTIVE" ? "(Active)" : ""}
                  </option>
                ))}
              </select>
            </label>

            <label style={{ display: "grid", gap: 6, fontWeight: 650, fontSize: "0.85rem" }}>
              Major *
              <select
                name="major"
                value={formData.major}
                onChange={handleInputChange}
                required
                disabled={isEditing && assignedStudentsCount > 0}
              >
                {MAJORS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </label>

            <label style={{ display: "grid", gap: 6, fontWeight: 650, fontSize: "0.85rem" }}>
              Semester *
              <select
                name="semester"
                value={formData.semester}
                onChange={handleInputChange}
                required
                disabled={isEditing && assignedStudentsCount > 0}
              >
                {[...Array(10)].map((_, i) => (
                  <option key={i + 1} value={i + 1}>
                    Semester {i + 1}
                  </option>
                ))}
              </select>
            </label>

            <label style={{ display: "grid", gap: 6, fontWeight: 650, fontSize: "0.85rem" }}>
              Study group number *
              <input
                type="number"
                name="groupNumber"
                min="1"
                max="99"
                value={formData.groupNumber}
                onChange={handleInputChange}
                disabled={isEditing && assignedStudentsCount > 0}
                required
              />
              <span className="admin-hint" style={{ fontWeight: 400 }}>
                This identifies the complete weekly schedule. Use a different
                number for a second template, even when only the tutorial or
                lab choice changes; tutorial numbers are selected below.
              </span>
            </label>

            <label style={{ display: "grid", gap: 6, fontWeight: 650, fontSize: "0.85rem" }}>
              Publication status *
              <select
                name="publicationStatus"
                value={formData.publicationStatus}
                onChange={handleInputChange}
                required
              >
                <option value="DRAFT">Draft</option>
                <option value="PUBLISHED">Published</option>
              </select>
            </label>

            <label style={{ display: "grid", gap: 6, fontWeight: 650, fontSize: "0.85rem" }}>
              Template title (optional)
              <input
                type="text"
                name="name"
                value={formData.name}
                onChange={handleInputChange}
                placeholder="e.g. Regular Fall Cohort"
              />
            </label>
          </div>
        </section>

        {/* Selected Summary and Warnings */}
        <section className="admin-panel" style={{ marginBottom: 20 }}>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: 12,
            }}
          >
            <div>
              <h2 style={{ fontSize: "1.1rem", margin: 0 }}>Courses in Template</h2>
              <p className="admin-hint" style={{ margin: "4px 0 0" }}>
                Select offerings and assign lecture, tutorial, and lab groups.
              </p>
              <p className="admin-hint" style={{ margin: "4px 0 0" }}>
                A group number identifies the complete component group. Selecting one number includes every matching row, including weekly and biweekly rows.
              </p>
            </div>
            <div
              style={{
                background: "var(--ui-panel-raised)",
                padding: "8px 16px",
                borderRadius: 8,
                border: "1px solid var(--ui-line)",
              }}
            >
              <span style={{ fontSize: "0.9rem", color: "var(--ui-muted)" }}>
                Selected Courses:{" "}
                <strong style={{ color: "var(--ui-text)" }}>{selectedCourses.length}</strong> ·
                Total Registered Hours:{" "}
                <strong style={{ color: "#56c7a0" }}>{totalCreditHours} hrs</strong>
              </span>
            </div>
          </div>

          {clashes.length > 0 ? (
            <div
              className="feedback feedback-error"
              style={{ marginTop: 16 }}
              role="alert"
            >
              <strong>Timetable Clash Detected:</strong>
              <ul style={{ margin: "6px 0 0 16px", padding: 0 }}>
                {clashes.map((clash, idx) => (
                  <li key={idx}>{clash}</li>
                ))}
              </ul>
            </div>
          ) : null}
        </section>

        {/* Offerings Selector List */}
        <section className="admin-panel" style={{ marginBottom: 24 }}>
          <h3 style={{ margin: "0 0 14px 0", fontSize: "1rem" }}>
            Available Offerings ({formData.major} · Semester {formData.semester})
          </h3>

          {loadingOfferings ? (
            <p className="admin-hint loading-indicator">Loading published course offerings…</p>
          ) : availableOfferings.length === 0 ? (
            <p className="admin-hint">
              No published course offerings found for {formData.major} Semester {formData.semester}{" "}
              in this academic term. Please verify that offerings have been published first.
            </p>
          ) : (
            <div style={{ display: "grid", gap: 14 }}>
              {availableOfferings.map((offering) => {
                const isSelected = selectedCourses.some(
                  (c) => String(c.courseOfferingId) === String(offeringId(offering))
                );
                const currentSelection = selectedCourses.find(
                  (c) => String(c.courseOfferingId) === String(offeringId(offering))
                );
                const course = offeringCourse(offering);

                const lectureGroups = selectorGroups(
                  offering.groups?.filter((g) => g.type === "LECTURE") || []
                );
                const tutorialGroups = selectorGroups(
                  offering.groups?.filter(
                    (g) =>
                      g.type === "TUTORIAL" &&
                      (!currentSelection?.lectureGroupNumber ||
                        g.lectureGroupNumber === undefined ||
                        Number(g.lectureGroupNumber) === Number(currentSelection.lectureGroupNumber))
                  ) || []
                );
                const labGroups = selectorGroups(
                  offering.groups?.filter((g) => g.type === "LAB") || []
                );

                return (
                  <div
                    key={offeringId(offering)}
                    style={{
                      border: isSelected
                        ? "2px solid var(--ui-accent)"
                        : "1px solid var(--ui-line)",
                      borderRadius: 8,
                      padding: 16,
                      background: isSelected
                        ? "rgba(40, 189, 210, 0.04)"
                        : "var(--ui-panel-raised)",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: 12,
                      }}
                    >
                      <label
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 12,
                          cursor: "pointer",
                          fontWeight: 650,
                          fontSize: "1rem",
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => handleToggleCourse(offering)}
                          style={{ width: 18, height: 18, cursor: "pointer" }}
                        />
                        <span>
                          <strong>{course.code || "Unknown course"}</strong> ·{" "}
                          {course.name || "Course details unavailable"}
                        </span>
                      </label>
                      <span
                        style={{
                          fontSize: "0.85rem",
                          color: "var(--ui-muted)",
                          background: "var(--ui-bg)",
                          padding: "4px 10px",
                          borderRadius: 4,
                        }}
                      >
                        {course.creditHours || 0} Credit Hours
                      </span>
                    </div>

                    {isSelected && currentSelection ? (
                      <div
                        style={{
                          marginTop: 14,
                          paddingTop: 12,
                          borderTop: "1px solid var(--ui-line)",
                          display: "grid",
                          gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))",
                          gap: 12,
                        }}
                      >
                        {lectureGroups.length > 0 ? (
                          <label style={{ display: "grid", gap: 5, fontSize: "0.82rem" }}>
                            Lecture Group Set
                            <select
                              value={currentSelection.lectureGroupNumber}
                              onChange={(e) =>
                                handleUpdateCourseGroup(
                                  offeringId(offering),
                                  "lectureGroupNumber",
                                  e.target.value
                                )
                              }
                            >
                              <option value="">None</option>
                              {lectureGroups.map((lg) => (
                                <option key={lg.id || lg._id} value={lg.groupNumber}>
                                  Group {lg.groupNumber} ({lg.day} {lg.startTime}–{lg.endTime} ·{" "}
                                  {lg.room})
                                </option>
                              ))}
                            </select>
                          </label>
                        ) : null}

                        {tutorialGroups.length > 0 ? (
                          <label style={{ display: "grid", gap: 5, fontSize: "0.82rem" }}>
                            Tutorial Group Set
                            <select
                              value={currentSelection.tutorialGroupNumber}
                              onChange={(e) =>
                                handleUpdateCourseGroup(
                                  offeringId(offering),
                                  "tutorialGroupNumber",
                                  e.target.value
                                )
                              }
                            >
                              <option value="">None</option>
                              {tutorialGroups.map((tg) => (
                                <option key={tg.id || tg._id} value={tg.groupNumber}>
                                  Group {tg.groupNumber} ({tg.day} {tg.startTime}–{tg.endTime} ·{" "}
                                  {tg.room})
                                </option>
                              ))}
                            </select>
                          </label>
                        ) : null}

                        {labGroups.length > 0 ? (
                          <label style={{ display: "grid", gap: 5, fontSize: "0.82rem" }}>
                            Lab Group Set
                            <select
                              value={currentSelection.labGroupNumber}
                              onChange={(e) =>
                                handleUpdateCourseGroup(
                                  offeringId(offering),
                                  "labGroupNumber",
                                  e.target.value
                                )
                              }
                            >
                              <option value="">None</option>
                              {labGroups.map((lbg) => (
                                <option key={lbg.id || lbg._id} value={lbg.groupNumber}>
                                  Group {lbg.groupNumber} ({lbg.day} {lbg.startTime}–{lbg.endTime} ·{" "}
                                  {lbg.room})
                                </option>
                              ))}
                            </select>
                          </label>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Submit Actions */}
        <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
          <button
            type="submit"
            className="primary-button"
            disabled={submitting || selectedCourses.length === 0}
          >
            {submitting
              ? "Saving Template..."
              : isEditing
              ? "Save Changes"
              : "Create Standard Template"}
          </button>
          <button
            type="button"
            className="secondary-button"
            onClick={() => navigate("/coordinator/standard-schedules")}
          >
            Cancel
          </button>
        </div>
      </form>
    </AppPageShell>
  );
}
