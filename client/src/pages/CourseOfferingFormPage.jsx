import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { getApiErrorMessage } from "../api/authApi";
import { listAcademicTerms, listCatalogueCourses } from "../api/catalogueApi";
import {
  createCourseOffering,
  getCourseOffering,
  updateCourseOffering,
} from "../api/courseOfferingApi";
import AdminPageShell from "./AdminPageShell";
import {
  COMPONENT_TYPES,
  DAYS,
  MAJORS,
  PUBLICATION_STATUSES,
  requiredGroupCounts,
  statusLabel,
} from "./courseOfferingConstants";

const emptyInstructor = { fullName: "", email: "" };
const emptyEligibleGroup = { major: "CS", semester: "", studyGroup: "" };
const emptyGroup = {
  type: "LECTURE",
  groupNumber: "",
  day: "SUNDAY",
  startTime: "",
  endTime: "",
  room: "",
  maximumCapacity: "",
  assignedStudentCount: "",
};

const toNumber = (value) =>
  value === "" || value === null || value === undefined ? undefined : Number(value);

const buildCurriculumGroups = (course) => {
  if (!course) return [];

  const required = requiredGroupCounts(course);

  return COMPONENT_TYPES.flatMap((type) =>
    Array.from({ length: required[type] }, (_, index) => ({
      ...emptyGroup,
      type,
      groupNumber: String(index + 1),
    }))
  );
};

const buildCurriculumGroupsForStudyGroup = (course, groupNumber = "1") => {
  if (!course) {
    return [
      {
        ...emptyGroup,
        type: "LECTURE",
        groupNumber: String(groupNumber),
      },
    ];
  }

  const required = requiredGroupCounts(course);

  return COMPONENT_TYPES.flatMap((type) =>
    Array.from({ length: required[type] || (type === "LECTURE" ? 1 : 0) }, () => ({
      ...emptyGroup,
      type,
      groupNumber: String(groupNumber),
    }))
  );
};

const getNextStudyGroupNumber = (eligibleGroups, groups) => {
  const nums = [];
  (eligibleGroups || []).forEach((g) => {
    const val = String(g.studyGroup || "").trim();
    const match = val.match(/\d+/);
    if (match) nums.push(parseInt(match[0], 10));
  });
  (groups || []).forEach((g) => {
    const val = String(g.groupNumber || "").trim();
    const match = val.match(/\d+/);
    if (match) nums.push(parseInt(match[0], 10));
  });
  return nums.length > 0 ? Math.max(...nums) + 1 : 1;
};

const SEASON_ORDER = ["WINTER", "SPRING", "SUMMER"];

// "2025/2026" -> 2026: the last calendar year an academic year runs into.
const academicYearEnd = (academicYear) =>
  Math.max(0, ...(String(academicYear).match(/\d{4}/g) || []).map(Number));

// A course runs in the seasons the catalogue lists for it, and every course can
// also run in summer. Terms from academic years that ended before the current
// calendar year are hidden.
const termsForCourse = (terms, course) => {
  if (!course) return [];

  const seasons = course.offeringSeasons || [];
  const currentYear = new Date().getFullYear();

  return terms
    .filter(
      (term) =>
        (term.season === "SUMMER" || seasons.length === 0 || seasons.includes(term.season)) &&
        academicYearEnd(term.academicYear) >= currentYear
    )
    .sort(
      (a, b) =>
        academicYearEnd(a.academicYear) - academicYearEnd(b.academicYear) ||
        SEASON_ORDER.indexOf(a.season) - SEASON_ORDER.indexOf(b.season)
    );
};

const fromOffering = (offering) => ({
  course: offering.course,
  academicTerm: offering.academicTerm,
  courseDetailsLabel: offering.courseDetails
    ? `${offering.courseDetails.code} — ${offering.courseDetails.name}`
    : "",
  academicTermLabel: offering.academicTermDetails
    ? `${offering.academicTermDetails.academicYear} · ${statusLabel(offering.academicTermDetails.season)}`
    : "",
  publicationStatus: offering.publicationStatus,
  instructors: offering.instructors.length
    ? offering.instructors.map((instructor) => ({ ...instructor }))
    : [emptyInstructor],
  eligibleGroups: offering.eligibleGroups.length
    ? offering.eligibleGroups.map((group) => ({ ...group }))
    : [emptyEligibleGroup],
  groups: offering.groups.map((group) => ({
    id: group.id,
    type: group.type,
    groupNumber: String(group.groupNumber),
    day: group.day,
    startTime: group.startTime,
    endTime: group.endTime,
    room: group.room,
    maximumCapacity: String(group.maximumCapacity),
    assignedStudentCount: String(group.assignedStudentCount),
  })),
});

export default function CourseOfferingFormPage({ modal = false, onCreated, onCancel }) {
  const { offeringId } = useParams();
  const navigate = useNavigate();
  const isEdit = Boolean(offeringId) && offeringId !== "new";

  const [form, setForm] = useState({
    course: "",
    academicTerm: "",
    courseDetailsLabel: "",
    academicTermLabel: "",
    publicationStatus: "DRAFT",
    instructors: [emptyInstructor],
    eligibleGroups: [emptyEligibleGroup],
    groups: [],
  });
  const [courses, setCourses] = useState([]);
  const [terms, setTerms] = useState([]);
  const [message, setMessage] = useState("");
  const [feedbackType, setFeedbackType] = useState("error");
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(isEdit);

  useEffect(() => {
    listCatalogueCourses()
      .then((response) => setCourses(response.data.courses))
      .catch(() => setCourses([]));
    listAcademicTerms()
      .then((response) => setTerms(response.data.terms))
      .catch(() => setTerms([]));
  }, []);

  // Only runs for an existing offering. setState is confined to the async
  // callbacks, so React does not see a synchronous state update in the effect.
  useEffect(() => {
    if (!isEdit) return undefined;

    let cancelled = false;

    getCourseOffering(offeringId)
      .then((response) => {
        if (!cancelled) setForm(fromOffering(response.data.offering));
      })
      .catch((error) => {
        if (!cancelled) {
          setMessage(getApiErrorMessage(error, "Unable to load this course offering."));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isEdit, offeringId]);

  const selectedCourse = courses.find((course) => course.id === form.course);
  const availableTerms = termsForCourse(terms, selectedCourse);
  const required = requiredGroupCounts(selectedCourse);
  const actual = form.groups.reduce((counts, group) => {
    if (group.type) counts[group.type] += 1;
    return counts;
  }, { LECTURE: 0, TUTORIAL: 0, LAB: 0 });
  const curriculumComplete =
    required.LECTURE === actual.LECTURE &&
    required.TUTORIAL === actual.TUTORIAL &&
    required.LAB === actual.LAB;

  const updateField = (field, value) =>
    setForm((current) => ({ ...current, [field]: value }));

 
  const handleCourseChange = (courseId) => {
    const course = courses.find((item) => item.id === courseId);
    const validTermIds = termsForCourse(terms, course).map((term) => term.id);
    setForm((current) => ({
      ...current,
      course: courseId,
      // A term chosen for the previous course may not be valid for this one.
      academicTerm: validTermIds.includes(current.academicTerm) ? current.academicTerm : "",
      groups: isEdit ? current.groups : buildCurriculumGroups(course),
    }));
  };

  const updateRow = (collection, index, field, value) =>
    setForm((current) => ({
      ...current,
      [collection]: current[collection].map((row, rowIndex) =>
        rowIndex === index ? { ...row, [field]: value } : row
      ),
    }));

  const addRow = (collection, row) =>
    setForm((current) => ({
      ...current,
      [collection]: [...current[collection], { ...row }],
    }));

  const removeRow = (collection, index) =>
    setForm((current) => ({
      ...current,
      [collection]: current[collection].filter((_, rowIndex) => rowIndex !== index),
    }));

  const handleAddStudyGroup = () => {
    const nextStudyGroupNum = getNextStudyGroupNumber(form.eligibleGroups, form.groups);
    const studyGroupStr = String(nextStudyGroupNum);

    let updatedEligibleGroups = [...form.eligibleGroups];
    if (
      updatedEligibleGroups.length === 1 &&
      !updatedEligibleGroups[0].studyGroup &&
      !updatedEligibleGroups[0].semester
    ) {
      updatedEligibleGroups[0] = {
        ...updatedEligibleGroups[0],
        studyGroup: studyGroupStr,
      };
    } else {
      const prevGroup = updatedEligibleGroups[updatedEligibleGroups.length - 1];
      updatedEligibleGroups.push({
        major: prevGroup?.major || "CS",
        semester: prevGroup?.semester || "",
        studyGroup: studyGroupStr,
      });
    }

    const newSlots = buildCurriculumGroupsForStudyGroup(selectedCourse, studyGroupStr);

    setForm((current) => ({
      ...current,
      eligibleGroups: updatedEligibleGroups,
      groups: [...current.groups, ...newSlots],
    }));
  };

  const handleRemoveStudyGroup = (sgKey) => {
    setForm((current) => ({
      ...current,
      eligibleGroups:
        current.eligibleGroups.length > 1
          ? current.eligibleGroups.filter((g) => String(g.studyGroup) !== String(sgKey))
          : current.eligibleGroups,
      groups: current.groups.filter((g) => String(g.groupNumber || "1") !== String(sgKey)),
    }));
  };

  const buildPayload = () => ({
    course: form.course,
    academicTerm: form.academicTerm,
    publicationStatus: form.publicationStatus,
    instructors: form.instructors
      .filter((instructor) => instructor.fullName.trim() || instructor.email.trim())
      .map((instructor) => ({
        fullName: instructor.fullName.trim(),
        email: instructor.email.trim(),
      })),
    eligibleGroups: form.eligibleGroups
      .filter((group) => group.semester || group.studyGroup.trim())
      .map((group) => ({
        major: group.major,
        semester: toNumber(group.semester),
        studyGroup: group.studyGroup.trim(),
      })),
    groups: form.groups
      .filter((group) => group.type && group.room.trim())
      .map((group) => ({
        type: group.type,
        groupNumber: toNumber(group.groupNumber),
        day: group.day,
        startTime: group.startTime,
        endTime: group.endTime,
        room: group.room.trim(),
        maximumCapacity: toNumber(group.maximumCapacity),
        assignedStudentCount: toNumber(group.assignedStudentCount),
      })),
  });

  const handleSubmit = async (event) => {
    event.preventDefault();
    setMessage("");
    setSaving(true);
    try {
      if (isEdit) {
        // Course and term are fixed for the life of an offering, so they are
        // left out of the update payload entirely.
        const changes = { ...buildPayload() };
        delete changes.course;
        delete changes.academicTerm;
        await updateCourseOffering(offeringId, changes);
        setFeedbackType("success");
        setMessage("Course offering updated successfully.");
      } else {
        await createCourseOffering(buildPayload());
        if (modal) {
          onCreated?.();
          return;
        }
        navigate("/admin/course-offerings", {
          replace: true,
          state: { message: "Course offering created successfully." },
        });
        return;
      }
    } catch (error) {
      setFeedbackType("error");
      setMessage(getApiErrorMessage(error, "Unable to save the course offering."));
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <AdminPageShell eyebrow="COURSE OFFERING" title="Loading offering...">
        <p className="admin-hint loading-indicator">Please wait while the offering is loaded.</p>
      </AdminPageShell>
    );
  }

  return (
    <AdminPageShell
      eyebrow={isEdit ? "EDIT OFFERING" : "NEW OFFERING"}
      title={isEdit ? "Edit course offering." : "New course offering."}
      description="A course offering delivers one catalogue course in one academic term, with its assigned instructors, eligible major / semester groups and every lecture, tutorial and lab slot."
      actions={
        modal ? (
          <button className="ghost-button action-button" type="button" onClick={onCancel}>
            Close
          </button>
        ) : (
          <Link className="ghost-button action-button" to="/admin/course-offerings">
            Back to offerings
          </Link>
        )
      }
    >
      {message ? (
        <p className={`feedback feedback-${feedbackType}`} role="status">{message}</p>
      ) : null}

      <form className="offering-form" onSubmit={handleSubmit}>
        <section className="admin-panel">
          <h3 className="panel-title">Offering</h3>
          <div className="form-grid">
            <div>
              <label htmlFor="course">Catalogue course <span className="required-marker">*</span></label>
              {isEdit ? (
                <p className="static-value">
                  {form.courseDetailsLabel || "Course cannot be changed after creation."}
                </p>
              ) : (
                <select
                  id="course"
                  value={form.course}
                  onChange={(event) => handleCourseChange(event.target.value)}
                  required
                >
                  <option value="">Select a course</option>
                  {courses.map((course) => (
                    <option key={course.id} value={course.id}>
                      {course.code} — {course.name}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div>
              <label htmlFor="academicTerm">Academic term <span className="required-marker">*</span></label>
              {isEdit ? (
                <p className="static-value">{form.academicTermLabel}</p>
              ) : (
                <>
                  <select
                    id="academicTerm"
                    value={form.academicTerm}
                    onChange={(event) => updateField("academicTerm", event.target.value)}
                    disabled={!selectedCourse}
                    required
                  >
                    <option value="">
                      {!selectedCourse
                        ? "Select a course first"
                        : availableTerms.length === 0
                          ? "No valid academic term for this course"
                          : "Select an academic term"}
                    </option>
                    {availableTerms.map((term) => (
                      <option key={term.id} value={term.id}>
                        {term.academicYear} · {statusLabel(term.season)}
                      </option>
                    ))}
                  </select>
                  {selectedCourse ? (
                    <p className="field-hint">
                      {selectedCourse.code} runs in{" "}
                      {[...new Set([...(selectedCourse.offeringSeasons || []), "SUMMER"])]
                        .sort((a, b) => SEASON_ORDER.indexOf(a) - SEASON_ORDER.indexOf(b))
                        .map(statusLabel)
                        .join(", ")}
                      .
                    </p>
                  ) : null}
                </>
              )}
            </div>

            <div>
              <label htmlFor="publicationStatus">Publication status</label>
              <select
                id="publicationStatus"
                value={form.publicationStatus}
                onChange={(event) => updateField("publicationStatus", event.target.value)}
              >
                {PUBLICATION_STATUSES.map((status) => (
                  <option key={status} value={status}>{statusLabel(status)}</option>
                ))}
              </select>
              <p className="field-hint">Only a published offering can be scheduled.</p>
            </div>
          </div>
        </section>

        <InstructorsSection
          instructors={form.instructors}
          onChange={(index, field, value) => updateRow("instructors", index, field, value)}
          onAdd={() => addRow("instructors", emptyInstructor)}
          onRemove={(index) => removeRow("instructors", index)}
        />

        <EligibleGroupsSection
          eligibleGroups={form.eligibleGroups}
          onChange={(index, field, value) => updateRow("eligibleGroups", index, field, value)}
          onAdd={() => addRow("eligibleGroups", emptyEligibleGroup)}
          onAddStudyGroup={handleAddStudyGroup}
          onRemove={(index) => removeRow("eligibleGroups", index)}
        />

        <section className="admin-panel">
          <div className="panel-header">
            <h3 className="panel-title">Lecture, tutorial and lab slots</h3>
            <button
              className="ghost-button"
              type="button"
              onClick={() => {
                const defaultSg = form.eligibleGroups[0]?.studyGroup || "1";
                addRow("groups", { ...emptyGroup, groupNumber: String(defaultSg) });
              }}
            >
              Add slot
            </button>
          </div>

          <p className={`curriculum-note${curriculumComplete ? "" : " is-incomplete"}`}>
            <strong>Curriculum sheet</strong>
            {actual.LECTURE}/{required.LECTURE} lecture · {actual.TUTORIAL}/
            {required.TUTORIAL} tutorial · {actual.LAB}/{required.LAB} lab
            {curriculumComplete
              ? " — complete."
              : " — a published offering must match these counts."}
          </p>

          {form.groups.length === 0 ? (
            <p className="admin-hint">
              {selectedCourse
                ? "No slots yet. Click \"Add Study Group\" or \"Add slot\" to configure the slots this offering runs."
                : "Select a course to pre-create the slots the curriculum sheet requires."}
            </p>
          ) : null}

          {(() => {
            const studyGroupKeys = Array.from(
              new Set([
                ...form.eligibleGroups.map((eg) => eg.studyGroup?.trim()).filter(Boolean),
                ...form.groups.map((g) => g.groupNumber?.trim()).filter(Boolean),
              ])
            );
            if (studyGroupKeys.length === 0 && form.groups.length > 0) {
              studyGroupKeys.push("1");
            }

            const indexedGroups = form.groups.map((group, index) => ({ group, index }));
            const accountedIndices = new Set(
              studyGroupKeys.flatMap((key) =>
                indexedGroups
                  .filter((item) => String(item.group.groupNumber || "1").trim() === String(key).trim())
                  .map((item) => item.index)
              )
            );
            const unassignedSlots = indexedGroups.filter((item) => !accountedIndices.has(item.index));

            return (
              <>
                {studyGroupKeys.map((sgKey) => {
                  const sgSlots = indexedGroups.filter(
                    (item) => String(item.group.groupNumber || "1").trim() === String(sgKey).trim()
                  );

                  return (
                    <div className="study-group-slot-block" key={`study-group-block-${sgKey}`}>
                      <div className="study-group-slot-header">
                        <h4 className="study-group-slot-title">Study Group {sgKey}</h4>
                        <div className="study-group-slot-actions">
                          <button
                            className="ghost-button"
                            type="button"
                            onClick={() => addRow("groups", { ...emptyGroup, groupNumber: String(sgKey) })}
                          >
                            + Add slot
                          </button>
                          {studyGroupKeys.length > 1 && (
                            <button
                              className="ghost-button danger-button"
                              type="button"
                              onClick={() => handleRemoveStudyGroup(sgKey)}
                            >
                              Remove study group
                            </button>
                          )}
                        </div>
                      </div>

                      {sgSlots.length === 0 ? (
                        <p className="admin-hint">No slots assigned to Study Group {sgKey} yet.</p>
                      ) : (
                        sgSlots.map(({ group, index }) => {
                          const maximumCapacity = Number(group.maximumCapacity) || 0;
                          const assignedStudentCount = Number(group.assignedStudentCount) || 0;

                          return (
                            <fieldset className="slot-row" key={group.id || `slot-${index}`}>
                              <legend>Slot {index + 1} ({statusLabel(group.type)})</legend>
                              <div className="form-grid">
                                <div>
                                  <label htmlFor={`group-type-${index}`}>Type</label>
                                  <select
                                    id={`group-type-${index}`}
                                    value={group.type}
                                    onChange={(event) => updateRow("groups", index, "type", event.target.value)}
                                  >
                                    {COMPONENT_TYPES.map((type) => (
                                      <option key={type} value={type}>{statusLabel(type)}</option>
                                    ))}
                                  </select>
                                </div>

                                <div>
                                  <label htmlFor={`group-number-${index}`}>Group number <span className="required-marker">*</span></label>
                                  <input
                                    id={`group-number-${index}`}
                                    type="number"
                                    min="1"
                                    value={group.groupNumber}
                                    onChange={(event) => updateRow("groups", index, "groupNumber", event.target.value)}
                                    required
                                  />
                                </div>

                                <div>
                                  <label htmlFor={`group-day-${index}`}>Day <span className="required-marker">*</span></label>
                                  <select
                                    id={`group-day-${index}`}
                                    value={group.day}
                                    onChange={(event) => updateRow("groups", index, "day", event.target.value)}
                                  >
                                    {DAYS.map((day) => (
                                      <option key={day} value={day}>{statusLabel(day)}</option>
                                    ))}
                                  </select>
                                </div>

                                <div>
                                  <label htmlFor={`group-start-${index}`}>Start time <span className="required-marker">*</span></label>
                                  <input
                                    id={`group-start-${index}`}
                                    type="time"
                                    value={group.startTime}
                                    onChange={(event) => updateRow("groups", index, "startTime", event.target.value)}
                                    required
                                  />
                                </div>

                                <div>
                                  <label htmlFor={`group-end-${index}`}>End time <span className="required-marker">*</span></label>
                                  <input
                                    id={`group-end-${index}`}
                                    type="time"
                                    value={group.endTime}
                                    onChange={(event) => updateRow("groups", index, "endTime", event.target.value)}
                                    required
                                  />
                                </div>

                                <div>
                                  <label htmlFor={`group-room-${index}`}>Room <span className="required-marker">*</span></label>
                                  <input
                                    id={`group-room-${index}`}
                                    value={group.room}
                                    onChange={(event) => updateRow("groups", index, "room", event.target.value)}
                                    required
                                  />
                                </div>

                                <div>
                                  <label htmlFor={`group-max-${index}`}>Maximum capacity <span className="required-marker">*</span></label>
                                  <input
                                    id={`group-max-${index}`}
                                    type="number"
                                    min="0"
                                    value={group.maximumCapacity}
                                    onChange={(event) => updateRow("groups", index, "maximumCapacity", event.target.value)}
                                    required
                                  />
                                </div>

                                <div>
                                  <label htmlFor={`group-assigned-${index}`}>Assigned students</label>
                                  <input
                                    id={`group-assigned-${index}`}
                                    type="number"
                                    min="0"
                                    value={group.assignedStudentCount}
                                    onChange={(event) => updateRow("groups", index, "assignedStudentCount", event.target.value)}
                                  />
                                  <p className="field-hint">
                                    Remaining capacity: {Math.max(0, maximumCapacity - assignedStudentCount)}
                                  </p>
                                </div>
                              </div>

                              <button
                                className="ghost-button danger-button"
                                type="button"
                                onClick={() => removeRow("groups", index)}
                              >
                                Remove slot
                              </button>
                            </fieldset>
                          );
                        })
                      )}
                    </div>
                  );
                })}

                {unassignedSlots.length > 0 && (
                  <div className="study-group-slot-block" key="study-group-block-unassigned">
                    <div className="study-group-slot-header">
                      <h4 className="study-group-slot-title">Additional Slots</h4>
                    </div>
                    {unassignedSlots.map(({ group, index }) => {
                      const maximumCapacity = Number(group.maximumCapacity) || 0;
                      const assignedStudentCount = Number(group.assignedStudentCount) || 0;

                      return (
                        <fieldset className="slot-row" key={group.id || `slot-${index}`}>
                          <legend>Slot {index + 1} ({statusLabel(group.type)})</legend>
                          <div className="form-grid">
                            <div>
                              <label htmlFor={`group-type-${index}`}>Type</label>
                              <select
                                id={`group-type-${index}`}
                                value={group.type}
                                onChange={(event) => updateRow("groups", index, "type", event.target.value)}
                              >
                                {COMPONENT_TYPES.map((type) => (
                                  <option key={type} value={type}>{statusLabel(type)}</option>
                                ))}
                              </select>
                            </div>

                            <div>
                              <label htmlFor={`group-number-${index}`}>Group number <span className="required-marker">*</span></label>
                              <input
                                id={`group-number-${index}`}
                                type="number"
                                min="1"
                                value={group.groupNumber}
                                onChange={(event) => updateRow("groups", index, "groupNumber", event.target.value)}
                                required
                              />
                            </div>

                            <div>
                              <label htmlFor={`group-day-${index}`}>Day <span className="required-marker">*</span></label>
                              <select
                                id={`group-day-${index}`}
                                value={group.day}
                                onChange={(event) => updateRow("groups", index, "day", event.target.value)}
                              >
                                {DAYS.map((day) => (
                                  <option key={day} value={day}>{statusLabel(day)}</option>
                                ))}
                              </select>
                            </div>

                            <div>
                              <label htmlFor={`group-start-${index}`}>Start time <span className="required-marker">*</span></label>
                              <input
                                id={`group-start-${index}`}
                                type="time"
                                value={group.startTime}
                                onChange={(event) => updateRow("groups", index, "startTime", event.target.value)}
                                required
                              />
                            </div>

                            <div>
                              <label htmlFor={`group-end-${index}`}>End time <span className="required-marker">*</span></label>
                              <input
                                id={`group-end-${index}`}
                                type="time"
                                value={group.endTime}
                                onChange={(event) => updateRow("groups", index, "endTime", event.target.value)}
                                required
                              />
                            </div>

                            <div>
                              <label htmlFor={`group-room-${index}`}>Room <span className="required-marker">*</span></label>
                              <input
                                id={`group-room-${index}`}
                                value={group.room}
                                onChange={(event) => updateRow("groups", index, "room", event.target.value)}
                                required
                              />
                            </div>

                            <div>
                              <label htmlFor={`group-max-${index}`}>Maximum capacity <span className="required-marker">*</span></label>
                              <input
                                id={`group-max-${index}`}
                                type="number"
                                min="0"
                                value={group.maximumCapacity}
                                onChange={(event) => updateRow("groups", index, "maximumCapacity", event.target.value)}
                                required
                              />
                            </div>

                            <div>
                              <label htmlFor={`group-assigned-${index}`}>Assigned students</label>
                              <input
                                id={`group-assigned-${index}`}
                                type="number"
                                min="0"
                                value={group.assignedStudentCount}
                                onChange={(event) => updateRow("groups", index, "assignedStudentCount", event.target.value)}
                              />
                              <p className="field-hint">
                                Remaining capacity: {Math.max(0, maximumCapacity - assignedStudentCount)}
                              </p>
                            </div>
                          </div>

                          <button
                            className="ghost-button danger-button"
                            type="button"
                            onClick={() => removeRow("groups", index)}
                          >
                            Remove slot
                          </button>
                        </fieldset>
                      );
                    })}
                  </div>
                )}
              </>
            );
          })()}
        </section>

        <button className={`primary-button${saving ? " loading-button" : ""}`} type="submit" disabled={saving}>
          {saving
            ? "Saving..."
            : isEdit
              ? "Save course offering"
              : "Create course offering"}
          <span aria-hidden="true">→</span>
        </button>
      </form>
    </AdminPageShell>
  );
}

function InstructorsSection({ instructors, onChange, onAdd, onRemove }) {
  return (
    <section className="admin-panel">
      <div className="panel-header">
        <h3 className="panel-title">Assigned instructors</h3>
        <button className="ghost-button" type="button" onClick={onAdd}>Add instructor</button>
      </div>

      {instructors.map((instructor, index) => (
        <div className="inline-row" key={index}>
          <div>
            <label htmlFor={`instructor-name-${index}`}>Full name <span className="required-marker">*</span></label>
            <input
              id={`instructor-name-${index}`}
              value={instructor.fullName}
              onChange={(event) => onChange(index, "fullName", event.target.value)}
              required
            />
          </div>
          <div>
            <label htmlFor={`instructor-email-${index}`}>GUC email <span className="required-marker">*</span></label>
            <input
              id={`instructor-email-${index}`}
              type="email"
              value={instructor.email}
              onChange={(event) => onChange(index, "email", event.target.value)}
              placeholder="name@guc.edu.eg"
              required
            />
          </div>
          <button
            className="ghost-button danger-button"
            type="button"
            onClick={() => onRemove(index)}
            disabled={instructors.length === 1}
          >
            Remove
          </button>
        </div>
      ))}
    </section>
  );
}

function EligibleGroupsSection({
  eligibleGroups,
  onChange,
  onAdd,
  onAddStudyGroup,
  onRemove,
}) {
  return (
    <section className="admin-panel">
      <div className="panel-header">
        <h3 className="panel-title">Eligible major and semester groups</h3>
        <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
          <button className="ghost-button" type="button" onClick={onAddStudyGroup}>
            Add Study Group
          </button>
          <button className="ghost-button" type="button" onClick={onAdd}>
            Add group
          </button>
        </div>
      </div>

      {eligibleGroups.map((group, index) => (
        <div className="inline-row" key={index}>
          <div>
            <label htmlFor={`eligible-major-${index}`}>Major <span className="required-marker">*</span></label>
            <select
              id={`eligible-major-${index}`}
              value={group.major}
              onChange={(event) => onChange(index, "major", event.target.value)}
            >
              {MAJORS.map((major) => <option key={major} value={major}>{major}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor={`eligible-semester-${index}`}>Semester <span className="required-marker">*</span></label>
            <input
              id={`eligible-semester-${index}`}
              type="number"
              min="1"
              max="10"
              value={group.semester}
              onChange={(event) => onChange(index, "semester", event.target.value)}
              required
            />
          </div>
          <div>
            <label htmlFor={`eligible-study-group-${index}`}>Study group <span className="required-marker">*</span></label>
            <input
              id={`eligible-study-group-${index}`}
              value={group.studyGroup}
              onChange={(event) => onChange(index, "studyGroup", event.target.value)}
              required
            />
          </div>
          <button
            className="ghost-button danger-button"
            type="button"
            onClick={() => onRemove(index)}
            disabled={eligibleGroups.length === 1}
          >
            Remove
          </button>
        </div>
      ))}
    </section>
  );
}
