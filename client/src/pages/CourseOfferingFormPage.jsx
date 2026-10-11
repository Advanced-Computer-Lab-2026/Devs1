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
  HOURS_PER_GROUP,
  MAJORS,
  PUBLICATION_STATUSES,
  requiredGroupCounts,
  statusLabel,
} from "./courseOfferingConstants";

const emptyInstructor = { fullName: "", email: "" };
const emptyEligibleGroup = { major: "CS", semester: "", studyGroup: "1" };
const emptyGroup = {
  type: "LECTURE",
  frequency: "WEEKLY",
  groupNumber: "1",
  day: "SUNDAY",
  startTime: "",
  endTime: "",
  room: "",
  maximumCapacity: "",
  assignedStudentCount: "",
};

const toNumber = (value) =>
  value === "" || value === null || value === undefined ? undefined : Number(value);

const parseGroupNumber = (studyGroup, fallback = 1) => {
  if (studyGroup === null || studyGroup === undefined || studyGroup === "") {
    return fallback;
  }
  const match = String(studyGroup).match(/\d+/);
  return match ? parseInt(match[0], 10) : fallback;
};

const toMinutes = (time) => {
  if (!time || typeof time !== "string" || !time.includes(":")) return null;
  const [hours, minutes] = time.split(":").map(Number);
  if (Number.isNaN(hours) || Number.isNaN(minutes)) return null;
  return hours * 60 + minutes;
};

const sameRoomName = (first, second) =>
  String(first || "").trim().toLowerCase() ===
  String(second || "").trim().toLowerCase();

// Mirrors server/src/services/courseOfferingService.js assertGroupsAreValid:
// same room double booking, same study-group clash, shared lecture clashing
// with any tutorial/lab, and same type taught twice at once are all blocked.
const findSlotClashes = (groups) => {
  const clashes = [];
  const timed = (groups || []).filter(
    (group) =>
      group &&
      group.day &&
      group.startTime &&
      group.endTime &&
      toMinutes(group.startTime) !== null &&
      toMinutes(group.endTime) !== null
  );

  for (let first = 0; first < timed.length; first += 1) {
    for (let second = first + 1; second < timed.length; second += 1) {
      const earlier = timed[first];
      const later = timed[second];
      if (earlier.day !== later.day) continue;
      const earlierStart = toMinutes(earlier.startTime);
      const earlierEnd = toMinutes(earlier.endTime);
      const laterStart = toMinutes(later.startTime);
      const laterEnd = toMinutes(later.endTime);
      if (!(earlierStart < laterEnd && laterStart < earlierEnd)) continue;

      const earlierLabel = `${earlier.type} group ${earlier.groupNumber} (${earlier.day} ${earlier.startTime}-${earlier.endTime})`;
      const laterLabel = `${later.type} group ${later.groupNumber} (${later.day} ${later.startTime}-${later.endTime})`;

      if (
        earlier.room &&
        later.room &&
        sameRoomName(earlier.room, later.room)
      ) {
        clashes.push(
          `Room ${String(earlier.room).trim()} is double booked: ${earlierLabel} overlaps ${laterLabel}.`
        );
        continue;
      }

      if (String(earlier.groupNumber) === String(later.groupNumber)) {
        clashes.push(
          `${earlierLabel} clashes with ${laterLabel}: a student in group ${earlier.groupNumber} cannot attend both at once.`
        );
        continue;
      }

      if (earlier.type === "LECTURE" || later.type === "LECTURE") {
        clashes.push(
          `${earlierLabel} clashes with ${laterLabel}: the shared lecture overlaps a tutorial/lab slot.`
        );
        continue;
      }

      if (earlier.type === later.type) {
        clashes.push(
          `${earlierLabel} overlaps ${laterLabel}: the same ${String(
            earlier.type
          ).toLowerCase()} cannot run twice at once.`
        );
      }
    }
  }

  return clashes;
};

// Generates lecture, tutorial and lab slots for a given groupNumber
const createGroupSlots = (course, groupNumber) => {
  const gNum = String(groupNumber);
  const slots = [];

  const lectureSlotsCount = Math.ceil((course?.lectureHours ?? 0) / HOURS_PER_GROUP);
  for (let i = 0; i < lectureSlotsCount; i += 1) {
    slots.push({
      ...emptyGroup,
      type: "LECTURE",
      frequency:
        course?.lectureHours % HOURS_PER_GROUP === 1 && i === lectureSlotsCount - 1
          ? "BIWEEKLY"
          : "WEEKLY",
      groupNumber: gNum,
    });
  }

  const tutorialSlotsCount = Math.round((course?.tutorialHours ?? 0) / HOURS_PER_GROUP);
  for (let i = 0; i < tutorialSlotsCount; i += 1) {
    slots.push({
      ...emptyGroup,
      type: "TUTORIAL",
      groupNumber: gNum,
    });
  }

  const labSlotsCount = Math.round((course?.labHours ?? 0) / HOURS_PER_GROUP);
  for (let i = 0; i < labSlotsCount; i += 1) {
    slots.push({
      ...emptyGroup,
      type: "LAB",
      groupNumber: gNum,
    });
  }

  // If the course has no contact hours, still create a placeholder lecture slot
  if (slots.length === 0) {
    slots.push({
      ...emptyGroup,
      type: "LECTURE",
      groupNumber: gNum,
    });
  }

  return slots;
};

// Existing helper for tutorial/lab only (used by "Create slot" button)
const createTutorialAndLabSlots = (course, groupNumber) => {
  const gNum = String(groupNumber);
  const slots = [];

  const tutorialSlotsCount = Math.round((course?.tutorialHours ?? 0) / HOURS_PER_GROUP);
  const labSlotsCount = Math.round((course?.labHours ?? 0) / HOURS_PER_GROUP);

  for (let i = 0; i < tutorialSlotsCount; i += 1) {
    slots.push({
      ...emptyGroup,
      type: "TUTORIAL",
      groupNumber: gNum,
    });
  }

  for (let i = 0; i < labSlotsCount; i += 1) {
    slots.push({
      ...emptyGroup,
      type: "LAB",
      groupNumber: gNum,
    });
  }

  if (slots.length === 0) {
    slots.push({
      ...emptyGroup,
      type: (course?.lectureHours ?? 0) > 0 ? "LECTURE" : "TUTORIAL",
      groupNumber: gNum,
    });
  }

  return slots;
};



const buildCurriculumGroups = (course, eligibleGroups = [{ studyGroup: "1" }]) => {
  if (!course) return [];
  const slots = [];
  const lectureSlotsCount = Math.ceil((course.lectureHours ?? 0) / HOURS_PER_GROUP);

  for (let i = 0; i < lectureSlotsCount; i += 1) {
    slots.push({
      ...emptyGroup,
      type: "LECTURE",
      frequency:
        course.lectureHours % HOURS_PER_GROUP === 1 && i === lectureSlotsCount - 1
          ? "BIWEEKLY"
          : "WEEKLY",
      groupNumber: "1",
    });
  }

  const groupsToUse =
    eligibleGroups && eligibleGroups.length > 0
      ? eligibleGroups
      : [{ studyGroup: "1" }];

  groupsToUse.forEach((group, index) => {
    const gNum = parseGroupNumber(group.studyGroup, index + 1);
    slots.push(...createTutorialAndLabSlots(course, gNum));
  });

  return slots;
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
    frequency: group.frequency || "WEEKLY",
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
  const distinctGroupNumbers = new Set(
    form.groups.map((g) => g.groupNumber).filter(Boolean)
  );
  const eligibleStudyGroupCount = form.eligibleGroups.filter(
    (g) => g.studyGroup && String(g.studyGroup).trim()
  ).length;
  const numGroups = Math.max(1, distinctGroupNumbers.size, eligibleStudyGroupCount);
  const required = requiredGroupCounts(selectedCourse, numGroups);
  const actual = form.groups.reduce((counts, group) => {
    if (group.type) counts[group.type] += 1;
    return counts;
  }, { LECTURE: 0, TUTORIAL: 0, LAB: 0 });
  const curriculumComplete =
    Boolean(selectedCourse) &&
    required.LECTURE === actual.LECTURE &&
    required.TUTORIAL === actual.TUTORIAL &&
    required.LAB === actual.LAB;

  const slotClashes = findSlotClashes(form.groups);
  const invalidTimeRanges = form.groups.filter(
    (group) =>
      group.startTime &&
      group.endTime &&
      toMinutes(group.startTime) !== null &&
      toMinutes(group.endTime) !== null &&
      toMinutes(group.endTime) <= toMinutes(group.startTime)
  );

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
      groups: isEdit ? current.groups : buildCurriculumGroups(course, current.eligibleGroups),
    }));
  };

  const handleCreateSlot = () => {
    const existingGroupNumbers = form.groups
      .filter((g) => g.type === "TUTORIAL" || g.type === "LAB")
      .map((g) => Number(g.groupNumber))
      .filter((n) => !isNaN(n) && n > 0);
    // Determine next group number based only on tutorial/lab slots
    const nextGroupNumber = existingGroupNumbers.length > 0
      ? Math.max(...existingGroupNumbers) + 1
      : 1;

    const newSlots = createTutorialAndLabSlots(selectedCourse, nextGroupNumber);

    // Append only tutorial/lab slots; eligible groups unchanged
    setForm((current) => ({
      ...current,
      groups: [...current.groups, ...newSlots],
    }));
  };

  const handleAddEligibleGroup = () => {
    // Determine next group number from all existing slots
    const existingGroupNumbers = form.groups
      .map((g) => Number(g.groupNumber))
      .filter((n) => !isNaN(n) && n > 0);
    const nextGroupNumber = existingGroupNumbers.length > 0
      ? Math.max(...existingGroupNumbers) + 1
      : 1;

    const newSlots = createGroupSlots(selectedCourse, nextGroupNumber);
    const newEligibleGroup = {
      major: form.eligibleGroups[0]?.major || "CS",
      semester: form.eligibleGroups[0]?.semester || "",
      studyGroup: String(nextGroupNumber),
    };

    setForm((current) => ({
      ...current,
      eligibleGroups: [...current.eligibleGroups, newEligibleGroup],
      groups: [...current.groups, ...newSlots],
    }));
  };

  const handleUpdateEligibleGroup = (index, field, value) => {
    if (field === "studyGroup") {
      const oldGroup = form.eligibleGroups[index];
      const oldNum = String(parseGroupNumber(oldGroup?.studyGroup, index + 1));
      const newNum = String(parseGroupNumber(value, ""));

      setForm((current) => {
        let updatedGroups = [...current.groups];

        if (newNum) {
          const matchingOldSlots = updatedGroups.filter(
            (g) => String(g.groupNumber) === oldNum
          );

          if (matchingOldSlots.length > 0) {
            updatedGroups = updatedGroups.map((g) =>
              String(g.groupNumber) === oldNum ? { ...g, groupNumber: newNum } : g
            );
          } else {
            const hasNewSlots = updatedGroups.some(
              (g) => String(g.groupNumber) === newNum
            );
            if (!hasNewSlots && selectedCourse) {
              const newSlots = createTutorialAndLabSlots(selectedCourse, newNum);
              updatedGroups = [...updatedGroups, ...newSlots];
            }
          }
        }

        return {
          ...current,
          eligibleGroups: current.eligibleGroups.map((row, rowIndex) =>
            rowIndex === index ? { ...row, [field]: value } : row
          ),
          groups: updatedGroups,
        };
      });
      return;
    }

    updateRow("eligibleGroups", index, field, value);
  };

  const handleRemoveEligibleGroup = (index) => {
    const groupToRemove = form.eligibleGroups[index];
    const groupNumberStr = String(
      parseGroupNumber(groupToRemove?.studyGroup, index + 1)
    );

    setForm((current) => ({
      ...current,
      eligibleGroups: current.eligibleGroups.filter((_, rowIndex) => rowIndex !== index),
      groups: current.groups.filter(
        (g) => String(g.groupNumber) !== groupNumberStr
      ),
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
        frequency: group.frequency || "WEEKLY",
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
    const liveClashes = findSlotClashes(form.groups);
    const badRanges = form.groups.filter(
      (group) =>
        group.startTime &&
        group.endTime &&
        toMinutes(group.startTime) !== null &&
        toMinutes(group.endTime) !== null &&
        toMinutes(group.endTime) <= toMinutes(group.startTime)
    );
    if (badRanges.length > 0) {
      setFeedbackType("error");
      setMessage(
        `Each slot must end after it starts. Please fix ${badRanges.length} slot(s) before saving.`
      );
      return;
    }
    if (liveClashes.length > 0) {
      setFeedbackType("error");
      setMessage(
        `These timings clash and cannot be saved: ${liveClashes.join(" ")}`
      );
      return;
    }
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
          onChange={handleUpdateEligibleGroup}
          onAdd={handleAddEligibleGroup}
          onRemove={handleRemoveEligibleGroup}
        />

        <section className="admin-panel">
          <div className="panel-header">
            <h3 className="panel-title">Lecture, tutorial and lab slots</h3>
            <button
              className="ghost-button"
              type="button"
              onClick={handleCreateSlot}
            >
              Create slot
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

          {invalidTimeRanges.length > 0 ? (
            <p className="feedback feedback-error" role="alert">
              Each slot must end after it starts. Please fix {invalidTimeRanges.length}{" "}
              slot(s):{" "}
              {invalidTimeRanges
                .map(
                  (group) =>
                    `${group.type} group ${group.groupNumber} (${group.day} ${group.startTime}-${group.endTime})`
                )
                .join("; ")}
              .
            </p>
          ) : null}

          {slotClashes.length > 0 ? (
            <div className="feedback feedback-error" role="alert">
              <strong>
                These timings clash and cannot be saved ({slotClashes.length}):
              </strong>
              <ul>
                {slotClashes.map((clash, clashIndex) => (
                  <li key={clashIndex}>{clash}</li>
                ))}
              </ul>
            </div>
          ) : null}

          {form.groups.length === 0 ? (
            <p className="admin-hint">
              {selectedCourse
                ? "No slots yet. Add the lecture, tutorial and lab groups this offering runs."
                : "Select a course to pre-create the slots the curriculum sheet requires."}
            </p>
          ) : null}

          {form.groups.map((group, index) => {
            const maximumCapacity = Number(group.maximumCapacity) || 0;
            const assignedStudentCount = Number(group.assignedStudentCount) || 0;

            return (
              <fieldset className="slot-row" key={group.id || `new-${index}`}>
                <legend>Slot {index + 1}</legend>
                <div className="form-grid">
                  <div>
                    <label htmlFor={`group-type-${index}`}>Type</label>
                    <select
                      id={`group-type-${index}`}
                      value={group.type}
                      onChange={(event) => updateRow("groups", index, "type", event.target.value)}
                      disabled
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
                      disabled
                      required
                    />
                  </div>

                  {group.type === "LECTURE" ? (
                    <div>
                      <label htmlFor={`group-frequency-${index}`}>Frequency</label>
                      <select
                        id={`group-frequency-${index}`}
                        value={group.frequency || "WEEKLY"}
                        onChange={(event) => updateRow("groups", index, "frequency", event.target.value)}
                      >
                        <option value="WEEKLY">Weekly</option>
                        <option value="BIWEEKLY">Biweekly</option>
                      </select>
                      <p className="field-hint">Biweekly lectures remain reserved and visible on the weekly schedule.</p>
                    </div>
                  ) : null}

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
        </section>

        <button
          className={`primary-button${saving ? " loading-button" : ""}`}
          type="submit"
          disabled={saving || slotClashes.length > 0 || invalidTimeRanges.length > 0}
          title={
            slotClashes.length > 0 || invalidTimeRanges.length > 0
              ? "Fix the clashing timings above before saving."
              : undefined
          }
        >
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

function EligibleGroupsSection({ eligibleGroups, onChange, onAdd, onRemove }) {
  return (
    <section className="admin-panel">
      <div className="panel-header">
        <h3 className="panel-title">Eligible major and semester groups</h3>
        <button className="ghost-button" type="button" onClick={onAdd}>Add group</button>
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
