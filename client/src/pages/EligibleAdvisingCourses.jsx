import { formatTime } from "../utils/timeFormat";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  addAdvisingDraftCourse,
  addAdvisingDraftMandatoryCourse,
  getAdvisingCourseSlots,
  saveAdvisingCourseSlots,
  removeAdvisingCourseSlot,
  getEligibleAdvisingCourses,
  removeAdvisingDraftCourse,
  requestAdvisingExtraHours,
} from "../api/advisingApi";
import { getAcademicTerms } from "../api/academicTermApi";
import { getStudentSchedule } from "../api/scheduleApi";
import { getApiErrorMessage } from "../api/authApi";
import { operationToast } from "../utils/operationToast";
import StudentWeeklyTimetable from "./StudentWeeklyTimetable";
import BachelorOfferingChoices from "./BachelorOfferingChoices";
import { COURSE_TYPE_LABELS, termLabel } from "./advisingFormat";
import "./advisingDraftWorkspace.css";

const SLOT_TYPE_LABELS = { LECTURE: "Lecture", TUTORIAL: "Tutorial", LAB: "Lab" };
const CREDIT_HOURS_UNAVAILABLE_MESSAGE = "Credit hours are unavailable. Refresh to load the current totals.";

// Preserve precise stored course hours here without changing other pages'
// formatting or the catalogue's input rules.
const formatHours = (hours) => Number.isFinite(hours) ? String(hours) : "—";

// Requirement 73: malformed error/summary messages must not become React
// children or hide the controls needed to retry the read.
const displayMessage = (message, fallback) =>
  typeof message === "string" && message.trim() ? message : fallback;
const loadingErrorMessage = (error, fallback) =>
  displayMessage(getApiErrorMessage(error, fallback), fallback);

const draftAdditionStatus = (course, creditHourSummary, extraHours) => {
  const requestedState = extraHours?.courseRequestStatuses?.[course.courseId];
  if (requestedState === "PENDING_COORDINATOR") {
    return { allowed: false, message: "Extra-hours request submitted; waiting for Coordinator approval." };
  }
  if (!creditHourSummary?.available || !Number.isFinite(creditHourSummary.selected) ||
      !Number.isFinite(creditHourSummary.standardForCourses)) {
    return { allowed: false, message: CREDIT_HOURS_UNAVAILABLE_MESSAGE };
  }

  const resultingHours = creditHourSummary.selected + course.creditHours;
  if (resultingHours > 34) {
    return { allowed: false, message: "Adding this course would exceed the 34-hour maximum." };
  }
  const currentExtraHours = Math.max(0, creditHourSummary.selected - creditHourSummary.standardForCourses);
  const requiredExtraHours = Math.max(0, resultingHours - creditHourSummary.standardForCourses) - currentExtraHours;
  const activatedGrant = (creditHourSummary.activatedExtraHourGrants || []).some((grant) =>
    grant.courseId === course.courseId && grant.hours >= requiredExtraHours && grant.totalAllowed >= resultingHours
  );
  if (activatedGrant) return { allowed: true, message: "Approved and settled extra hours authorize this course." };
  if (requestedState === "AWAITING_SETTLEMENT") {
    return { allowed: false, message: "Approved; waiting for the student to pay or confirm deferred payment." };
  }
  if (requestedState === "SETTLEMENT_NOT_ACTIVE") {
    return { allowed: false, message: "Settlement is recorded, but the extra hours are not active yet. Refresh the course details." };
  }
  if (requiredExtraHours < 1) return { allowed: true, message: "" };
  if (!extraHours?.canRequest) {
    return { allowed: false, message: extraHours?.message || "Extra hours are not available for this student." };
  }

  return {
    allowed: false,
    message: "Request extra hours for this course below. It can be added after Coordinator approval and student settlement.",
  };
};

function AdvisingCourseSlotsPanel({ course, view, loading, onRetry, canEdit, isInDraft, draftVersion, saving, onRemove,
  selectedGroups, onSelectionChange }) {
  const [selection, setSelection] = useState(() => ({
    lectureGroupNumber: selectedGroups?.lectureGroupNumber ?? view?.data?.assignment?.lectureGroupNumber ?? "",
    tutorialGroupNumber: selectedGroups?.tutorialGroupNumber ?? view?.data?.assignment?.tutorialGroupNumber ?? "",
    labGroupNumber: selectedGroups?.labGroupNumber ?? view?.data?.assignment?.labGroupNumber ?? "",
  }));
  if (loading) {
    return <p className="admin-hint loading-indicator">Loading available slots for {course.code}...</p>;
  }
  if (view?.error) {
    return (
      <div>
        <p className="eligible-courses-error" role="alert">{view.error}</p>
        <button className="secondary-button" type="button" onClick={onRetry}>Retry available slots</button>
      </div>
    );
  }

  const groups = view?.data?.groups || [];
  if (groups.length === 0) {
    return <p className="admin-hint">No lecture, tutorial or lab slots are available for this student's major.</p>;
  }
  const assignment = view?.data?.assignment || {};
  const courseInfo = view?.data?.course || {};
  const components = [
    { type: "LECTURE", field: "lectureGroupNumber", label: "Lecture", hours: Number(courseInfo.lectureHours || 0) },
    { type: "TUTORIAL", field: "tutorialGroupNumber", label: "Tutorial", hours: Number(courseInfo.tutorialHours || 0) },
    { type: "LAB", field: "labGroupNumber", label: "Lab", hours: Number(courseInfo.labHours || 0) },
  ].filter((component) => component.hours > 0);
  // Requirements 75-77: tutorials belong to a lecture group and labs follow
  // their tutorial (or the lecture when the course has no tutorials), as in
  // the offering and standard schedule templates. Choose the lecture first.
  const hasComponent = (type) => components.some((component) => component.type === type);
  const lectureChoice = selection.lectureGroupNumber === "" ? null : Number(selection.lectureGroupNumber);
  const tutorialChoice = selection.tutorialGroupNumber === "" ? null : Number(selection.tutorialGroupNumber);
  const labsOfNumber = (number) => groups.some((item) => item.type === "LAB" && Number(item.groupNumber) === number);
  const belongsToSelection = (group) => {
    if (group.type === "TUTORIAL" && hasComponent("LECTURE")) return Number(group.lectureGroupNumber) === lectureChoice;
    if (group.type === "LAB" && hasComponent("TUTORIAL")) return Number(group.groupNumber) === tutorialChoice;
    if (group.type === "LAB" && hasComponent("LECTURE") && lectureChoice !== null && labsOfNumber(lectureChoice)) {
      return Number(group.groupNumber) === lectureChoice;
    }
    return true;
  };
  const waitingFor = (type) => {
    if (type === "TUTORIAL" && hasComponent("LECTURE") && lectureChoice === null) return "Select a lecture group first";
    if (type === "LAB" && hasComponent("TUTORIAL") && tutorialChoice === null) return "Select a tutorial group first";
    if (type === "LAB" && !hasComponent("TUTORIAL") && hasComponent("LECTURE") && lectureChoice === null) return "Select a lecture group first";
    return "";
  };
  const optionsFor = (type) => {
    const byNumber = new Map();
    for (const group of groups.filter((item) => item.type === type && belongsToSelection(item))) {
      const current = byNumber.get(group.groupNumber);
      if (!current) byNumber.set(group.groupNumber, { groupNumber: group.groupNumber, remainingCapacity: group.remainingCapacity });
      else current.remainingCapacity = Math.min(current.remainingCapacity, group.remainingCapacity);
    }
    return [...byNumber.values()].sort((left, right) => left.groupNumber - right.groupNumber);
  };
  const hasAssignment = components.some((component) => assignment[component.field] != null);
  return (
    <div>
      <p className="detail-note">Remaining capacity is shown for each published slot. Full slots cannot be assigned; changing groups releases the student's previous seat.</p>
      {canEdit && components.length > 0 ? (
        <div className="advising-slot-assignment">
          <fieldset disabled={saving}>
            <legend>{isInDraft
              ? hasAssignment ? "Change assigned groups" : "Assign groups to this draft course"
              : "Choose groups before adding this course to the draft"}</legend>
            <div className="advising-slot-assignment-fields">
              {components.map((component) => {
                const options = optionsFor(component.type);
                const waiting = waitingFor(component.type);
                return (
                  <label key={component.field}>
                    <span>{component.label} group</span>
                    <select value={selection[component.field] ?? ""} disabled={Boolean(waiting)}
                      onChange={(event) => {
                        const value = event.target.value ? Number(event.target.value) : "";
                        const nextSelection = { ...selection, [component.field]: value };
                        // A new lecture clears its dependent tutorial and lab; a new
                        // tutorial clears its lab. The matching lab is then chosen
                        // automatically when it is the only one with free seats.
                        if (component.type === "LECTURE") {
                          if (hasComponent("TUTORIAL")) nextSelection.tutorialGroupNumber = "";
                          if (hasComponent("LAB")) nextSelection.labGroupNumber = "";
                        }
                        if (component.type === "TUTORIAL" && hasComponent("LAB")) nextSelection.labGroupNumber = "";
                        const labDependsOnThis = hasComponent("LAB") && value !== "" &&
                          ((component.type === "TUTORIAL") || (component.type === "LECTURE" && !hasComponent("TUTORIAL")));
                        if (labDependsOnThis) {
                          const labs = [...new Set(groups.filter((item) => item.type === "LAB" && Number(item.groupNumber) === value)
                            .map((item) => Number(item.groupNumber)))];
                          const labFull = groups.some((item) => item.type === "LAB" && Number(item.groupNumber) === value &&
                            Number(item.remainingCapacity) <= 0 && Number(assignment.labGroupNumber) !== value);
                          if (labs.length === 1 && !labFull) nextSelection.labGroupNumber = labs[0];
                        }
                        setSelection(nextSelection);
                        onSelectionChange?.(course, nextSelection);
                      }}>
                      <option value="">{waiting || "Select a group"}</option>
                      {options.map((option) => {
                        const isCurrent = Number(selection[component.field]) === option.groupNumber;
                        const isFull = option.remainingCapacity <= 0 && !isCurrent;
                        return (
                          <option key={option.groupNumber} value={option.groupNumber} disabled={isFull}>
                            Group {option.groupNumber} ({isCurrent && option.remainingCapacity <= 0 ? "your assigned seat" : `${option.remainingCapacity} seats remaining`})
                          </option>
                        );
                      })}
                    </select>
                  </label>
                );
              })}
            </div>
            {components.filter((component) => assignment[component.field] != null).map((component) => (
              <button key={`remove-${component.field}`} className="secondary-button" type="button"
                aria-label={`Remove assigned ${component.label.toLowerCase()} group ${assignment[component.field]} from ${course.code}`}
                disabled={saving || !draftVersion}
                onClick={() => onRemove?.(course, component.type)}>
                {saving ? `Removing ${component.label.toLowerCase()} slot...` :
                  `Remove ${component.label.toLowerCase()} slot (group ${assignment[component.field]})`}
              </button>
            ))}
          </fieldset>
        </div>
      ) : null}
      <table className="group-table eligible-courses-table">
        <caption className="visually-hidden">Available lecture, tutorial and lab slots for {course.code}</caption>
        <thead>
          <tr>
            <th scope="col">Type</th>
            <th scope="col">Group</th>
            <th scope="col">Lecture group</th>
            <th scope="col">Day</th>
            <th scope="col">Time</th>
            <th scope="col">Room</th>
            <th scope="col" className="num">Remaining capacity</th>
          </tr>
        </thead>
        <tbody>
          {groups.map((group) => {
            const field = group.type === "LECTURE" ? "lectureGroupNumber" : group.type === "TUTORIAL" ? "tutorialGroupNumber" : "labGroupNumber";
            const selected = assignment[field] != null && Number(assignment[field]) === Number(group.groupNumber);
            return (
              <tr key={group.id}>
                <td>{SLOT_TYPE_LABELS[group.type] || group.type}{group.frequency === "BIWEEKLY" ? " (biweekly)" : ""}</td>
                <td>{group.groupNumber}{selected ? <span className="cell-secondary">Assigned</span> : null}</td>
                <td>{group.type === "TUTORIAL" ? group.lectureGroupNumber : "-"}</td>
                <td>{group.day.charAt(0) + group.day.slice(1).toLowerCase()}</td>
                <td>{formatTime(group.startTime)} – {formatTime(group.endTime)}</td>
                <td>{group.room}</td>
                <td className="num">
                  {group.remainingCapacity} remaining of {group.maximumCapacity}
                  {group.remainingCapacity === 0 ? <span className="cell-secondary">Full</span> : null}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function AdvisingCourseSlotsDialog({ course, isInDraft, saving, doneDisabled, feedback, onDone, onClose, children }) {
  const dialogRef = useRef(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => { if (dialog?.open) dialog.close(); };
  }, []);

  const dismiss = () => {
    if (dialogRef.current?.open) dialogRef.current.close();
    onClose();
  };

  return (
    <dialog className="advising-course-slots-dialog" ref={dialogRef}
      aria-labelledby="advising-course-slots-dialog-title"
      onCancel={(event) => { event.preventDefault(); dismiss(); }}
      onClick={(event) => { if (event.target === event.currentTarget) dismiss(); }}>
      <div className="advising-course-slots-dialog-content">
        <header className="advising-course-slots-dialog-header">
          <div>
            <p className="kicker">Course groups</p>
            <h2 id="advising-course-slots-dialog-title">{course.name}</h2>
            <p>{course.code} · {formatHours(course.creditHours)} credit hours</p>
          </div>
          <button className="advising-course-slots-dialog-close" type="button" onClick={dismiss} aria-label="Close course groups">×</button>
        </header>
        <div className="advising-course-slots-dialog-body">
          {feedback?.type === "error" ? <p className="eligible-courses-error" role="alert">{feedback.text}</p> : null}
          {children}
        </div>
        <footer className="advising-course-slots-dialog-footer">
          <p>{isInDraft
            ? "Choose groups, then click Done to update the timetable."
            : "Choose all required groups here, then click Add to draft on the course card."}</p>
          <button className="primary-button" type="button" disabled={saving || doneDisabled} onClick={onDone}>
            {saving ? "Updating schedule..." : "Done"}
          </button>
        </footer>
      </div>
    </dialog>
  );
}

// Requirement 70: keep course eligibility separate from the existing details
// flow, and discard responses for a previous student, term or details snapshot.
export default function EligibleAdvisingCourses({ studentId, academicTerm, refreshKey, refreshVersion = 0,
  draftSchedule, creatingDraft = false, draftFeedback, onCreateDraft, canCreateDraft = false,
  onCourseAdded, canRequestExtraHours, schedulingPreferences }) {
  const [termsState, setTermsState] = useState(null);
  const [termsRetry, setTermsRetry] = useState(0);
  const [selectedTerm, setSelectedTerm] = useState("");
  const [coursesState, setCoursesState] = useState(null);
  const [coursesRetry, setCoursesRetry] = useState(0);
  // Requirement 71: preserve the committed selection even if refreshing the
  // parent details fails, and prevent repeated submissions while saving.
  const [addingCourse, setAddingCourse] = useState("");
  const [removingCourse, setRemovingCourse] = useState("");
  const [savingSlotsCourseId, setSavingSlotsCourseId] = useState("");
  const courseMutationRef = useRef(false);
  const autoAddAttemptedRef = useRef(new Set());
  const [additionFeedback, setAdditionFeedback] = useState(null);
  const [selectedSlotsCourse, setSelectedSlotsCourse] = useState(null);
  // Keep each offering's slot data when its dialog closes so the Add button
  // can still validate the choices made before clicking Done.
  const [slotsViews, setSlotsViews] = useState({});
  const [slotsRetry, setSlotsRetry] = useState(0);
  const [courseGroupSelections, setCourseGroupSelections] = useState({});
  const [scheduleState, setScheduleState] = useState(null);
  const [scheduleRetry, setScheduleRetry] = useState(0);

  useEffect(() => {
    let cancelled = false;
    getAcademicTerms()
      .then((response) => {
        if (!cancelled) setTermsState({ studentId, retry: termsRetry, terms: response.data.terms, message: "" });
      })
      .catch((error) => {
        if (!cancelled) setTermsState({
          studentId,
          retry: termsRetry,
          terms: [],
          message: loadingErrorMessage(error, "Unable to load academic terms."),
        });
      });
    return () => { cancelled = true; };
  }, [studentId, termsRetry]);

  useEffect(() => {
    let cancelled = false;
    getStudentSchedule(studentId)
      .then((response) => {
        if (!cancelled) setScheduleState({ studentId, refreshVersion, retry: scheduleRetry, data: response.data, error: "" });
      })
      .catch((error) => {
        if (!cancelled) setScheduleState({
          studentId,
          refreshVersion,
          retry: scheduleRetry,
          data: null,
          error: loadingErrorMessage(error, "Unable to load the draft timetable."),
        });
      });
    return () => { cancelled = true; };
  }, [studentId, refreshVersion, scheduleRetry, draftSchedule?.version]);

  const termsReady = termsState?.studentId === studentId && termsState.retry === termsRetry;
  const terms = termsReady ? termsState.terms : [];
  const selectedTermId = terms.some((term) => String(term._id) === selectedTerm)
    ? selectedTerm
    : terms.some((term) => String(term._id) === academicTerm?.id)
      ? academicTerm.id
      : String(terms[0]?._id || "");
  const selectedSlotsOfferingId = selectedSlotsCourse?.courseOfferingId || "";

  useEffect(() => {
    if (!selectedTermId) return;
    let cancelled = false;
    const context = { studentId, academicTermId: selectedTermId, refreshKey, refreshVersion, retry: coursesRetry };
    getEligibleAdvisingCourses(studentId, selectedTermId)
      .then((response) => {
        if (!cancelled) setCoursesState({ ...context, data: response.data, message: "" });
      })
      .catch((error) => {
        if (!cancelled) setCoursesState({
          ...context,
          data: null,
          message: loadingErrorMessage(error, "Unable to load eligible courses."),
        });
      });
    return () => { cancelled = true; };
  }, [studentId, selectedTermId, refreshKey, refreshVersion, coursesRetry]);

  useEffect(() => {
    if (!selectedSlotsOfferingId) return undefined;
    let cancelled = false;
    getAdvisingCourseSlots(studentId, selectedTermId, selectedSlotsOfferingId)
      .then((response) => {
        if (!cancelled) setSlotsViews((current) => ({ ...current, [selectedSlotsOfferingId]: {
          studentId,
          academicTermId: selectedTermId,
          courseOfferingId: selectedSlotsOfferingId,
          refreshKey,
          coursesRetry,
          data: response.data,
          error: "",
        } }));
      })
      .catch((error) => {
        if (!cancelled) setSlotsViews((current) => ({ ...current, [selectedSlotsOfferingId]: {
          studentId,
          academicTermId: selectedTermId,
          courseOfferingId: selectedSlotsOfferingId,
          refreshKey,
          coursesRetry,
          data: null,
          error: getApiErrorMessage(error, "Unable to load available course slots."),
        } }));
      });
    return () => { cancelled = true; };
  }, [studentId, selectedTermId, selectedSlotsOfferingId, refreshKey, coursesRetry, slotsRetry]);

  const currentCourses = coursesState?.studentId === studentId &&
    coursesState.academicTermId === selectedTermId &&
    coursesState.refreshKey === refreshKey && coursesState.refreshVersion === refreshVersion && coursesState.retry === coursesRetry
    ? coursesState : null;
  const loadingCourses = Boolean(selectedTermId && !currentCourses);
  const data = currentCourses?.data;
  const termsMessage = termsReady ? termsState.message : "";
  const selection = data?.selection;
  // Requirement 73: only display a summary for the matching persisted draft.
  // A mutation invalidates the summary until a fresh server read arrives.
  const creditHours = data?.creditHourSummary;
  const creditHoursMatch = creditHours && creditHours.draftVersion === (selection?.draft?.version ?? null);
  const currentCreditHourSummary = creditHoursMatch ? creditHours : null;
  const creditHoursAvailable = creditHoursMatch && creditHours.available === true &&
    Number.isFinite(creditHours.reservedForBachelor) && creditHours.reservedForBachelor >= 0 &&
    [creditHours.selected, creditHours.allowed, creditHours.extra, creditHours.remaining].every(Number.isFinite);
  const feedback = additionFeedback?.academicTermId === selectedTermId ? additionFeedback : null;
  const getCourseSlotsView = (courseOfferingId) => {
    const slotsView = slotsViews[courseOfferingId];
    return slotsView?.studentId === studentId &&
      slotsView.academicTermId === selectedTermId &&
      slotsView.courseOfferingId === courseOfferingId &&
      slotsView.refreshKey === refreshKey && slotsView.coursesRetry === coursesRetry
      ? slotsView : null;
  };
  const currentSlotsView = selectedSlotsOfferingId ? getCourseSlotsView(selectedSlotsOfferingId) : null;
  const loadingSlots = Boolean(selectedSlotsOfferingId && !currentSlotsView);
  const currentSchedule = scheduleState?.studentId === studentId &&
    scheduleState.refreshVersion === refreshVersion && scheduleState.retry === scheduleRetry
    ? scheduleState : null;
  const scheduleData = currentSchedule?.data;
  const scheduleCourseDetails = Object.fromEntries((scheduleData?.courses || []).map((course) => [course.courseId, course]));
  const scheduleMatchesSelectedTerm = Boolean(scheduleData?.academicTermId && scheduleData.academicTermId === selectedTermId);
  const courseMutationBusy = Boolean(addingCourse || removingCourse || savingSlotsCourseId);
  const selectedCourses = data?.selectedCourses || [];
  const extraHours = data?.extraHours;
  // Requirement 63: mandatory courses have their own list, selected first.
  const mandatoryCourses = data?.mandatoryCourses || [];
  const mandatoryPending = mandatoryCourses.some((course) => course.selectable && !course.inDraft);
  const selectedCourseIds = new Set(selection?.draft?.courseIds || []);
  const availableCourses = (data?.courses || []).filter((course) => !selectedCourseIds.has(course.courseId));
  const coreCoursesThisSemester = availableCourses.filter((course) =>
    String(course.courseType).toUpperCase() === "CORE" && Number(course.semester) === Number(data?.currentSemester));
  const otherEligibleCourses = availableCourses.filter((course) => !coreCoursesThisSemester.includes(course));

  const retryEligibleCourses = () => {
    autoAddAttemptedRef.current.clear();
    setCoursesRetry((retry) => retry + 1);
  };

  const toggleCourseSlots = (course) => {
    if (!course.courseOfferingId) return;
    if (selectedSlotsOfferingId === course.courseOfferingId) {
      setSelectedSlotsCourse(null);
      return;
    }
    setSelectedSlotsCourse(course);
  };

  const updateCourseGroupSelection = (course, groups) => {
    setCourseGroupSelections((current) => ({ ...current, [course.courseOfferingId]: groups }));
  };

  const retryCourseSlots = () => {
    setSlotsViews((current) => {
      const next = { ...current };
      delete next[selectedSlotsOfferingId];
      return next;
    });
    setSlotsRetry((retry) => retry + 1);
  };

  const courseGroupSelectionIsComplete = (course, selected = courseGroupSelections[course.courseOfferingId]) => {
    const slotData = getCourseSlotsView(course.courseOfferingId)?.data;
    if (!slotData) return false;
    const courseInfo = slotData.course || {};
    const requirements = [
      { type: "LECTURE", field: "lectureGroupNumber", hours: Number(courseInfo.lectureHours || 0) },
      { type: "TUTORIAL", field: "tutorialGroupNumber", hours: Number(courseInfo.tutorialHours || 0) },
      { type: "LAB", field: "labGroupNumber", hours: Number(courseInfo.labHours || 0) },
    ].filter((item) => item.hours > 0);
    const chosen = selected || slotData.assignment || {};
    return requirements.every(({ type, field }) => {
      const groupNumber = Number(chosen[field]);
      return Number.isInteger(groupNumber) && groupNumber > 0 && slotData.groups.some((group) =>
        group.type === type && Number(group.groupNumber) === groupNumber &&
        (Number(group.remainingCapacity) > 0 || Number(slotData.assignment?.[field]) === groupNumber));
    });
  };
  const handleAddCourse = async (course, { mandatory = false, automatic = false } = {}) => {
    if (courseMutationRef.current || !selection?.canAddCourses ||
        (!automatic && !courseGroupSelectionIsComplete(course))) return;
    // React state updates render after the current event. Hold an immediate
    // guard through the details refresh so repeated activations cannot race.
    courseMutationRef.current = true;
    setAddingCourse(course.courseOfferingId);
    setAdditionFeedback(null);
    try {
      const addCourse = mandatory ? addAdvisingDraftMandatoryCourse : addAdvisingDraftCourse;
      // Requirement 76: the chosen groups are sent with the course so the server
      // saves both together; a clash or full group leaves the draft unchanged.
      const selectedGroups = courseGroupSelections[course.courseOfferingId] || {};
      const groupPayload = Object.fromEntries(["lectureGroupNumber", "tutorialGroupNumber", "labGroupNumber"]
        .filter((field) => selectedGroups[field] !== "" && selectedGroups[field] != null)
        .map((field) => [field, Number(selectedGroups[field])]));
      const response = await addCourse(studentId, selectedTermId, course.courseOfferingId, selection.draft.version, groupPayload);
      setCoursesState((current) => {
        // A concurrent removal decision may already have refreshed the panel,
        // or that refresh may have failed. Preserve a newer result or error.
        if (!current?.data || current.studentId !== studentId || current.academicTermId !== selectedTermId ||
            current.data.selection?.draft?.version > response.data.draft.version) return current;
        const selected = current.data.selectedCourses || [];
        return {
          ...current,
          data: {
            ...current.data,
            selectedCourses: [...selected.filter((item) => item.courseId !== course.courseId), {
              courseId: course.courseId,
              courseOfferingId: course.courseOfferingId,
              code: course.code,
              name: course.name,
              courseType: course.courseType,
              creditHours: course.creditHours,
              isMandatory: mandatory,
            }],
            mandatoryCourses: (current.data.mandatoryCourses || []).map((item) =>
              item.courseId === course.courseId ? { ...item, inDraft: true } : item),
            selection: { ...current.data.selection, draft: response.data.draft },
            creditHourSummary: null,
          },
        };
      });
      setCoursesRetry((retry) => retry + 1);
      let text = response.data.message;
      if (response.data.slotMessage) text += ` ${response.data.slotMessage}`;
      setCourseGroupSelections((current) => {
        const next = { ...current };
        delete next[course.courseOfferingId];
        return next;
      });
      try {
        if (onCourseAdded) await onCourseAdded();
      } catch {
        text += " Reload the student's details to see the latest state.";
      }
      if (!automatic) operationToast.success({ title: `${course.code} added to draft`, description: text });
    } catch (error) {
      setAdditionFeedback({ academicTermId: selectedTermId,
        text: getApiErrorMessage(error, "Unable to add the course to the draft schedule."), type: "error" });
      // A version conflict may come from another staff member's edit. Load
      // the current draft before offering another attempt.
      if (error.response?.status === 409) setCoursesRetry((retry) => retry + 1);
    } finally {
      courseMutationRef.current = false;
      setAddingCourse("");
    }
  };

  useEffect(() => {
    if (!data || !selection?.canAddCourses || selection.draft?.status !== "DRAFT" ||
        !creditHoursAvailable || courseMutationRef.current || courseMutationBusy) return;

    const course = mandatoryCourses.find((candidate) => candidate.selectable && !candidate.inDraft &&
      draftAdditionStatus(candidate, currentCreditHourSummary, extraHours).allowed);
    if (!course) return;
    const grant = (currentCreditHourSummary.activatedExtraHourGrants || []).find((item) => item.courseId === course.courseId);
    const requestState = extraHours?.courseRequestStatuses?.[course.courseId] || "";
    const attemptKey = [studentId, selectedTermId, selection.draft.version, course.courseId,
      requestState, grant?.hours ?? "", grant?.totalAllowed ?? ""].join(":");
    if (autoAddAttemptedRef.current.has(attemptKey)) return;
    autoAddAttemptedRef.current.add(attemptKey);
    void handleAddCourse(course, { mandatory: true, automatic: true });
  }, [
    data, selection?.canAddCourses, selection?.draft?.status, selection?.draft?.version,
    creditHoursAvailable, currentCreditHourSummary, courseMutationBusy, mandatoryCourses,
    extraHours, studentId, selectedTermId, coursesRetry, handleAddCourse,
  ]);

  const renderCourseCard = (course, { mandatory = false } = {}) => {
    const mandatoryReasons = Array.isArray(course.reasons) ? course.reasons : [];
    const isMandatory = mandatory || course.isMandatory === true || mandatoryReasons.some((reason) =>
      reason === "FAILED" || reason === "UNATTENDED");
    const inDraft = selectedCourseIds.has(course.courseId);
    const addStatus = isMandatory && !course.selectable
      ? { allowed: false, message: course.unavailableReason || "" }
      : draftAdditionStatus(course, currentCreditHourSummary, extraHours);
    const slotsOpen = selectedSlotsOfferingId === course.courseOfferingId;
    const slotSelectionComplete = courseGroupSelectionIsComplete(course);
    const blockedMessage = isMandatory
      ? !course.selectable ? course.unavailableReason
        : !addStatus.allowed ? addStatus.message
          : ""
      : mandatoryPending ? "Add the mandatory courses first."
        : !addStatus.allowed ? addStatus.message
          : "";
    const canChooseGroups = Boolean(course.courseOfferingId && !courseMutationBusy && selection?.canAddCourses &&
      (inDraft || (!isMandatory && !mandatoryPending && addStatus.allowed)));
    const canAdd = !inDraft && selection?.canAddCourses && !courseMutationBusy &&
      slotSelectionComplete && (isMandatory ? course.selectable && addStatus.allowed : !mandatoryPending && addStatus.allowed);
    const mandatoryTag = mandatoryReasons.includes("FAILED") && mandatoryReasons.includes("UNATTENDED")
      ? "Mandatory · Failed and unattended"
      : mandatoryReasons.includes("FAILED")
        ? "Mandatory · Failed"
        : mandatoryReasons.includes("UNATTENDED")
          ? "Mandatory · Unattended"
          : "Mandatory";

    return (
      <article
        className="advising-course-card"
        key={course.courseOfferingId || course.courseId}
        title={`${course.name} · ${formatHours(course.creditHours)} credit hours${course.courseType ? ` · ${COURSE_TYPE_LABELS[course.courseType] || course.courseType}` : ""}`}
      >
        <div className="advising-course-card-content">
          {isMandatory ? <span className="advising-course-card-tag">{mandatoryTag}</span> : null}
          <h3>{course.code}</h3>
          <span className="advising-course-card-hint">{course.name}</span>
          <div className="advising-course-card-tooltip" id={`course-card-details-${course.courseId}`} role="tooltip">
            <span>{formatHours(course.creditHours)} credit hours</span>
            {course.courseType ? <span>{COURSE_TYPE_LABELS[course.courseType] || course.courseType}</span> : null}
            {course.semester ? <span>Semester {course.semester}</span> : null}
          </div>
        </div>
        <div className="advising-course-card-actions">
          {course.courseOfferingId ? (
            <button className="secondary-button" type="button" aria-expanded={slotsOpen}
              aria-describedby={`course-card-details-${course.courseId}`}
              aria-label={`${slotsOpen ? "Close" : "Choose"} course groups for ${course.name}`}
              disabled={!canChooseGroups}
              title={!canChooseGroups && !inDraft ? blockedMessage : undefined}
              onClick={() => toggleCourseSlots(course)}>
              {slotsOpen ? "Close groups" : inDraft ? "Edit groups" : "Choose groups"}
            </button>
          ) : null}
          {!inDraft && !isMandatory && selection?.draft?.status === "DRAFT" ? (
            <button className="primary-button" type="button"
              aria-label={`Add ${course.name} to draft`}
              aria-describedby={[
                `course-card-details-${course.courseId}`,
                !canAdd && blockedMessage ? `course-card-guidance-${course.courseId}` : null,
              ].filter(Boolean).join(" ")}
              disabled={!canAdd}
              onClick={() => handleAddCourse(course, { mandatory: isMandatory })}>
              {addingCourse === course.courseOfferingId ? "Adding..." : "Add to draft"}
            </button>
          ) : null}
        </div>
        {!inDraft && blockedMessage ? <p className="advising-course-card-guidance" id={`course-card-guidance-${course.courseId}`}>{blockedMessage}</p> : null}
      </article>
    );
  };

  const renderDraftCourse = (course) => {
    const slotsOpen = selectedSlotsOfferingId === course.courseOfferingId;
    return (
      <li className="advising-draft-course" key={course.courseId}>
        <div className="advising-draft-course-main">
          <span><strong>{course.name}</strong><small>{formatHours(course.creditHours)} credit hours{course.isMandatory ? " · Mandatory" : ""}</small></span>
          <div className="advising-draft-course-actions">
            {course.courseOfferingId ? (
              <button className="secondary-button" type="button" aria-expanded={slotsOpen}
                aria-label={`${slotsOpen ? "Close" : "Change"} timetable groups for ${course.name}`}
                onClick={() => toggleCourseSlots(course)}>
                {slotsOpen ? "Edit groups" : "Change groups"}
              </button>
            ) : null}
            {!course.isMandatory && selection?.canAddCourses ? (
              <button className="secondary-button" type="button"
                aria-label={`Remove ${course.name} from draft`}
                disabled={courseMutationBusy || !selection?.canAddCourses}
                onClick={() => handleRemoveCourse(course)}>
                {removingCourse === course.courseId ? "Removing..." : "Remove"}
              </button>
            ) : null}
          </div>
        </div>
      </li>
    );
  };

  const handleSaveCourseSlots = async (course, groups) => {
    if (courseMutationRef.current || !selection?.canAddCourses || !selection.draft?.version) return false;
    courseMutationRef.current = true;
    setSavingSlotsCourseId(course.courseId);
    setAdditionFeedback(null);
    try {
      const response = await saveAdvisingCourseSlots(
        studentId,
        selectedTermId,
        course.courseId,
        selection.draft.version,
        groups
      );
      setCoursesRetry((retry) => retry + 1);
      setSlotsRetry((retry) => retry + 1);
      setScheduleRetry((retry) => retry + 1);
      let message = response.data.message;
      try {
        if (onCourseAdded) await onCourseAdded();
      } catch {
        message += " Reload the student's details to see the latest state.";
      }
      setCourseGroupSelections((current) => {
        const next = { ...current };
        delete next[course.courseOfferingId];
        return next;
      });
      operationToast.success({ title: `${course.code} slots assigned`, description: message });
      return true;
    } catch (error) {
      setAdditionFeedback({ academicTermId: selectedTermId,
        text: getApiErrorMessage(error, "Unable to assign course slots."), type: "error" });
      if (error.response?.status === 409) {
        setCoursesRetry((retry) => retry + 1);
        setSlotsRetry((retry) => retry + 1);
      }
      return false;
    } finally {
      courseMutationRef.current = false;
      setSavingSlotsCourseId("");
    }
  };

  const handleCourseSlotsDone = async () => {
    const course = selectedSlotsCourse;
    if (!course) return;
    const isInDraft = selectedCourseIds.has(course.courseId);
    const canEdit = selection?.draft?.status === "DRAFT" && selection.canAddCourses;
    if (!isInDraft || !canEdit) {
      setSelectedSlotsCourse(null);
      return;
    }

    const slotData = currentSlotsView?.data;
    const chosen = courseGroupSelections[course.courseOfferingId] || slotData?.assignment || {};
    if (!slotData || !courseGroupSelectionIsComplete(course, chosen)) return;
    const courseInfo = slotData.course || {};
    const groups = {
      lectureGroupNumber: Number(courseInfo.lectureHours) > 0 ? Number(chosen.lectureGroupNumber) : null,
      tutorialGroupNumber: Number(courseInfo.tutorialHours) > 0 ? Number(chosen.tutorialGroupNumber) : null,
      labGroupNumber: Number(courseInfo.labHours) > 0 ? Number(chosen.labGroupNumber) : null,
    };
    const assignment = slotData.assignment || {};
    const sameGroup = (field) => (groups[field] == null ? null : Number(groups[field])) ===
      (assignment[field] == null ? null : Number(assignment[field]));
    if (["lectureGroupNumber", "tutorialGroupNumber", "labGroupNumber"].every(sameGroup)) {
      setSelectedSlotsCourse(null);
      return;
    }

    if (await handleSaveCourseSlots(course, groups)) setSelectedSlotsCourse(null);
  };

  const handleRemoveCourseSlot = async (course, componentType) => {
    if (courseMutationRef.current || !selection?.canAddCourses || !selection.draft?.version) return;
    courseMutationRef.current = true;
    setSavingSlotsCourseId(course.courseId);
    setAdditionFeedback(null);
    try {
      const response = await removeAdvisingCourseSlot(
        studentId,
        selectedTermId,
        course.courseId,
        componentType,
        selection.draft.version
      );
      setCoursesRetry((retry) => retry + 1);
      setSlotsRetry((retry) => retry + 1);
      setScheduleRetry((retry) => retry + 1);
      let message = response.data.message;
      try {
        if (onCourseAdded) await onCourseAdded();
      } catch {
        message += " Reload the student's details to see the latest state.";
      }
      operationToast.success({ title: `${course.code} slot removed`, description: message });
    } catch (error) {
      setAdditionFeedback({ academicTermId: selectedTermId,
        text: getApiErrorMessage(error, "Unable to remove the assigned course slot."), type: "error" });
      if (error.response?.status === 409) {
        setCoursesRetry((retry) => retry + 1);
        setSlotsRetry((retry) => retry + 1);
      }
    } finally {
      courseMutationRef.current = false;
      setSavingSlotsCourseId("");
    }
  };

  const handleRemoveCourse = async (course) => {
    if (courseMutationRef.current || !selection?.canAddCourses || course.isMandatory) return;
    courseMutationRef.current = true;
    setRemovingCourse(course.courseId);
    setAdditionFeedback(null);
    try {
      const response = await removeAdvisingDraftCourse(
        studentId,
        selectedTermId,
        course.courseId,
        selection.draft.version
      );
      setCoursesState((current) => {
        if (!current?.data || current.studentId !== studentId || current.academicTermId !== selectedTermId ||
            current.data.selection?.draft?.version > response.data.draft.version) return current;
        return {
          ...current,
          data: {
            ...current.data,
            selectedCourses: (current.data.selectedCourses || [])
              .filter((item) => item.courseId !== course.courseId),
            selection: { ...current.data.selection, draft: response.data.draft },
            creditHourSummary: null,
          },
        };
      });
      setCoursesRetry((retry) => retry + 1);
      let text = response.data.message;
      try {
        if (onCourseAdded) await onCourseAdded();
      } catch {
        text += " Reload the student's details to see the latest state.";
      }
      operationToast.success({ title: `${course.code} removed from draft`, description: text });
    } catch (error) {
      const message = getApiErrorMessage(error, "Unable to remove the course from the draft schedule.");
      if (error.response?.status === 409) {
        // The server's draft or mandatory classification differs from what is
        // shown. Reload the course panel, timetable and student details so the
        // labels and Remove buttons match the server before another attempt.
        setAdditionFeedback({ academicTermId: selectedTermId, type: "error",
          text: `${message} The draft and course list have been reloaded with the latest data.` });
        setCoursesRetry((retry) => retry + 1);
        setScheduleRetry((retry) => retry + 1);
        try { if (onCourseAdded) await onCourseAdded(); } catch { /* The panel reload above still shows the latest draft. */ }
      } else {
        setAdditionFeedback({ academicTermId: selectedTermId, text: message, type: "error" });
      }
    } finally {
      courseMutationRef.current = false;
      setRemovingCourse("");
    }
  };

  return (
    <>
      <section className="advising-draft-workspace" aria-label="Draft schedule and eligible courses">
        <section className="admin-panel advising-draft-schedule-panel" aria-labelledby="advising-draft-schedule-heading">
          <div className="panel-header advising-draft-panel-heading">
            <div>
              <h2 className="panel-title" id="advising-draft-schedule-heading">Draft schedule</h2>
              <p className="section-meta">{academicTerm ? termLabel(academicTerm) : "Current academic term"}</p>
            </div>
            <div className="advising-draft-header-actions">
              {scheduleData?.status ? <span className={`status-badge workflow-${scheduleData.status.toLowerCase()}`}>
                {({ DRAFT: "Draft", READY_FOR_STUDENT_REVIEW: "Ready for student review", PROCESSED: "Processed" })[scheduleData.status] || scheduleData.status}
              </span> : null}
              {!draftSchedule && canCreateDraft ? (
                <button className="primary-button" type="button" onClick={onCreateDraft} disabled={creatingDraft}>
                  {creatingDraft ? "Creating draft..." : "Create draft schedule"}
                </button>
              ) : null}
              {draftSchedule && ["DRAFT", "READY_FOR_STUDENT_REVIEW", "PROCESSED"].includes(draftSchedule.status) ? (
                <Link className="secondary-button" to={`/advising/students/${encodeURIComponent(studentId)}/schedule`}>Open schedule</Link>
              ) : null}
            </div>
          </div>
          {draftFeedback?.text ? (
            <p className={`feedback feedback-${draftFeedback.type}`} role={draftFeedback.type === "error" ? "alert" : "status"}>
              {draftFeedback.text}
            </p>
          ) : null}
          {currentSchedule?.error ? (
            <div className="eligible-courses-error" role="alert">
              <p>{currentSchedule.error}</p>
              <button className="secondary-button" type="button" onClick={() => setScheduleRetry((retry) => retry + 1)}>Retry timetable</button>
            </div>
          ) : null}
          {!currentSchedule ? <p className="admin-hint loading-indicator" role="status">Loading the draft timetable...</p> : null}
          {currentSchedule && scheduleMatchesSelectedTerm ? (
            <>
              <p className="advising-draft-instruction">
                Mandatory courses are added to the draft automatically when credit limits allow; use Change groups to assign their slots. For other courses, choose groups before adding them to the draft.
              </p>
              <div className="advising-draft-timetable">
                <StudentWeeklyTimetable
                  activities={scheduleData.weeklyActivities || []}
                  daysOff={scheduleData.scheduleId ? scheduleData.daysOff || [] : []}
                  showEndTimes
                  courseDetails={scheduleCourseDetails}
                />
              </div>
            </>
          ) : null}
          {currentSchedule && !scheduleMatchesSelectedTerm ? (
            <p className="admin-hint">The timetable preview is for the active term. Select that term in the course panel to add courses from this schedule.</p>
          ) : null}
          {selection?.message ? <p className="admin-hint">{selection.message}</p> : null}
          <div className="advising-draft-roster">
            <div className="panel-header">
              <h3 className="panel-title">Courses in draft</h3>
              <span className="section-meta">{selectedCourses.length} course{selectedCourses.length === 1 ? "" : "s"}</span>
            </div>
            {selectedCourses.length ? (
              <ul className="advising-draft-course-list">{selectedCourses.map(renderDraftCourse)}</ul>
            ) : (
              <p className="admin-hint">No courses have been added to this draft yet.</p>
            )}
          </div>
        </section>

        <section className="admin-panel advising-course-picker" aria-labelledby="eligible-courses-heading">
          <div className="panel-header advising-draft-panel-heading">
            <div>
              <h2 className="panel-title" id="eligible-courses-heading">Courses to add</h2>
              {data?.academicTerm ? <p className="section-meta">{termLabel(data.academicTerm)} · {data.count} eligible course{data.count === 1 ? "" : "s"}</p> : null}
            </div>
            {terms.length > 0 ? (
              <label className="year-select advising-course-term">
                <span>Academic term</span>
                <select value={selectedTermId} onChange={(event) => {
                  setSelectedTerm(event.target.value);
                  setSelectedSlotsCourse(null);
                  setSlotsViews({});
                  setSlotsRetry(0);
                  setCourseGroupSelections({});
                  setCoursesRetry((retry) => retry + 1);
                }} disabled={courseMutationBusy}>
                  {terms.map((term) => <option key={term._id} value={term._id}>{termLabel(term)}</option>)}
                </select>
              </label>
            ) : null}
          </div>
          <p className="advising-course-picker-intro">Choose available lecture, tutorial and lab groups in a course card first, then add the course to the draft.</p>
          {!termsReady ? <p className="admin-hint loading-indicator" role="status">Loading academic terms...</p> : null}
          {termsMessage ? (
            <div className="eligible-courses-error" role="alert">
              <p>{termsMessage}</p>
              <button className="secondary-button" type="button" onClick={() => setTermsRetry((retry) => retry + 1)}>Retry academic terms</button>
            </div>
          ) : null}
          {termsReady && !termsMessage && terms.length === 0 ? <p className="admin-hint">No academic terms are available to check course eligibility.</p> : null}
          {loadingCourses ? <p className="admin-hint loading-indicator" role="status">Loading eligible courses...</p> : null}
          {currentCourses?.message ? (
            <div className="eligible-courses-error" role="alert">
              <p>{currentCourses.message}</p>
              <button className="secondary-button" type="button" onClick={retryEligibleCourses}>Retry eligible courses</button>
            </div>
          ) : null}
          {feedback ? <p className="eligible-courses-error" role="alert">{feedback.text}</p> : null}
          {data ? (
            <>
              {data.bachelorProject?.selected?.takenThisTerm ? (
                <div className="bachelor-offering-picker" role="group" aria-label="Bachelor project offerings" tabIndex={0}>
                  <BachelorOfferingChoices studentId={studentId} academicTermId={selectedTermId}
                    offerings={data.bachelorOfferings || []} draft={selection?.draft}
                    canChange={selection?.canAddCourses} disabled={courseMutationBusy || creatingDraft || loadingCourses}
                    onFeedback={(value) => setAdditionFeedback(value ? { ...value, academicTermId: selectedTermId } : null)}
                    onChanged={async () => {
                      setCoursesRetry((retry) => retry + 1);
                      setScheduleRetry((retry) => retry + 1);
                      if (onCourseAdded) await onCourseAdded();
                    }} />
                </div>
              ) : null}
              {creditHoursAvailable ? (
                <dl className="advising-course-picker-totals" aria-label="Credit hour totals">
                  <div><dt>Selected</dt><dd>{formatHours(creditHours.selected)}</dd></div>
                  <div><dt>Allowed</dt><dd>{formatHours(creditHours.allowed)}</dd></div>
                  <div><dt>Extra</dt><dd>{formatHours(creditHours.extra)}</dd></div>
                  <div><dt>Remaining</dt><dd>{formatHours(creditHours.remaining)}</dd></div>
                </dl>
              ) : <p className="eligible-courses-error" role="alert">{displayMessage(creditHoursMatch ? creditHours.message : null, CREDIT_HOURS_UNAVAILABLE_MESSAGE)}</p>}
              {mandatoryCourses.some((course) => !course.inDraft) ? (
                <div className="advising-course-group">
                  <h3>Mandatory courses</h3>
                  {mandatoryPending && selection?.canAddCourses ? <p className="admin-hint">Add these courses before other courses.</p> : null}
                  <div className="advising-course-card-list">
                    {mandatoryCourses.filter((course) => !course.inDraft).map((course) => renderCourseCard(course, { mandatory: true }))}
                  </div>
                </div>
              ) : null}
              {coreCoursesThisSemester.length ? (
                <div className="advising-course-group">
                  <h3>Core courses for semester {data.currentSemester}</h3>
                  <div className="advising-course-card-list">
                    {coreCoursesThisSemester.map((course) => renderCourseCard(course))}
                  </div>
                </div>
              ) : null}
              <div className="advising-course-group">
                <h3>Other eligible courses</h3>
                {otherEligibleCourses.length ? (
                  <div className="advising-course-card-list">
                    {otherEligibleCourses.map((course) => renderCourseCard(course))}
                  </div>
                ) : <p className="admin-hint">No other eligible courses are available for this student in the selected term.</p>}
              </div>
            </>
          ) : null}
        </section>
      </section>

      {canRequestExtraHours || schedulingPreferences ? (
        <div className={`advising-draft-followup${canRequestExtraHours ? "" : " preferences-only"}`}>
          {canRequestExtraHours ? (
            <section className="admin-panel advising-extra-hours-panel">
              <ExtraHoursRequestSection
                key={`${studentId}:${selectedTermId}:${coursesRetry}`}
                studentId={studentId}
                selectedTermId={selectedTermId}
                refreshKey={refreshKey}
                coursesRetry={coursesRetry}
                setCoursesRetry={setCoursesRetry}
                data={data}
                selection={selection}
                onCourseAdded={onCourseAdded}
              />
            </section>
          ) : null}
          {schedulingPreferences}
        </div>
      ) : null}
      {selectedSlotsCourse ? (
        <AdvisingCourseSlotsDialog
          course={selectedSlotsCourse}
          isInDraft={selectedCourseIds.has(selectedSlotsCourse.courseId)}
          saving={savingSlotsCourseId === selectedSlotsCourse.courseId}
          doneDisabled={Boolean(selectedCourseIds.has(selectedSlotsCourse.courseId) && selection?.draft?.status === "DRAFT" &&
            selection.canAddCourses && (!currentSlotsView || !courseGroupSelectionIsComplete(selectedSlotsCourse)))}
          feedback={feedback}
          onDone={handleCourseSlotsDone}
          onClose={() => setSelectedSlotsCourse(null)}>
          <AdvisingCourseSlotsPanel
            key={`${selectedSlotsCourse.courseOfferingId}:${coursesRetry}:${slotsRetry}:${currentSlotsView?.data?.draftVersion ?? "loading"}`}
            course={selectedSlotsCourse} view={currentSlotsView} loading={loadingSlots} onRetry={retryCourseSlots}
            canEdit={Boolean(selection?.draft?.status === "DRAFT" && selection.canAddCourses)}
            isInDraft={selectedCourseIds.has(selectedSlotsCourse.courseId)} draftVersion={selection?.draft?.version}
            saving={savingSlotsCourseId === selectedSlotsCourse.courseId}
            selectedGroups={courseGroupSelections[selectedSlotsCourse.courseOfferingId]}
            onRemove={handleRemoveCourseSlot}
            onSelectionChange={updateCourseGroupSelection} />
        </AdvisingCourseSlotsDialog>
      ) : null}
    </>
  );
}

function ExtraHoursRequestSection({
  studentId,
  selectedTermId,
  refreshKey,
  coursesRetry,
  setCoursesRetry,
  data,
  selection,
  onCourseAdded,
}) {
  const [extraHoursFeedback, setExtraHoursFeedback] = useState(null);
  const [requestingExtraHours, setRequestingExtraHours] = useState(false);
  const extraHours = data?.extraHours;

  if (!extraHours) return null;

  return (
    <div className="extra-hours-request" aria-labelledby="extra-hours-request-heading">
      <div className="panel-header">
        <h3 className="panel-title" id="extra-hours-request-heading">Request extra credit hours</h3>
        {extraHours.canRequest ? (
          <span className="section-meta">
            {extraHours.bachelorProject ? "Up to four courses with the bachelor project" : `Maximum ${extraHours.maximumCreditHours} hours`}
          </span>
        ) : null}
      </div>
      {extraHoursFeedback ? (
        <p className={extraHoursFeedback.type === "error" ? "eligible-courses-error" : "admin-hint"}
          role={extraHoursFeedback.type === "error" ? "alert" : "status"}>{extraHoursFeedback.text}</p>
      ) : null}
      {!extraHours.canRequest ? <p className="admin-hint">{extraHours.message}</p> : (
        <>
          {extraHours.bachelorProject ? (
            <p className="detail-note">
              The bachelor project uses the whole standard allowance, so every hour of a course taken with it is an
              extra hour: at most two core and two humanities courses. Repeated-course hours cost EGP 1,000 each;
              new-course hours cost EGP 800 each.
            </p>
          ) : (
            <p className="detail-note">
              Choose courses to add beyond the {extraHours.standardCreditHourAllowance}-hour standard allowance.
              Repeated-course hours cost EGP 1,000 each; new-course hours cost EGP 800 each.
              {extraHours.graduatingWithinOneYear ? " An accepted graduation plan ends within the next 12 months." : " The non-graduating limit is three hours above the standard allowance."}
            </p>
          )}
          {extraHours.pendingCoordinatorDecision ? (
            <p className="admin-hint" role="status">
              An extra-hours request is awaiting a Coordinator decision. The requested course will become addable only after approval and student settlement.
            </p>
          ) : (
            <ExtraHoursRequestControls
              key={`${refreshKey}:${coursesRetry}`}
              studentId={studentId}
              selectedTermId={selectedTermId}
              setCoursesRetry={setCoursesRetry}
              extraHours={extraHours}
              companions={data?.bachelorProject?.companions}
              selection={selection}
              onCourseAdded={onCourseAdded}
              requestingExtraHours={requestingExtraHours}
              setRequestingExtraHours={setRequestingExtraHours}
              setExtraHoursFeedback={setExtraHoursFeedback}
            />
          )}
        </>
      )}
    </div>
  );
}

function ExtraHoursRequestControls({
  studentId,
  selectedTermId,
  setCoursesRetry,
  extraHours,
  companions,
  selection,
  onCourseAdded,
  requestingExtraHours,
  setRequestingExtraHours,
  setExtraHoursFeedback,
}) {
  const [selectedExtraCourseIds, setSelectedExtraCourseIds] = useState([]);
  const extraOptions = extraHours.options || [];
  const selectedExtraCourses = selectedExtraCourseIds
    .map((id) => extraOptions.find((course) => course.courseId === id))
    .filter(Boolean);
  const allocation = selectedExtraCourses.reduce((totals, course) => {
    const projected = totals.projectedExtraHours + course.creditHours;
    const cumulativeOverAllowance = Math.max(
      0,
      projected - (extraHours.standardCreditHourAllowance || 0)
    );
    const requestedHours = cumulativeOverAllowance - totals.previouslyOverAllowance;
    return {
      projectedExtraHours: projected,
      previouslyOverAllowance: cumulativeOverAllowance,
      requestedItems: [...totals.requestedItems, { course, requestedHours }],
    };
  }, {
    projectedExtraHours: extraHours.currentCreditHours || 0,
    previouslyOverAllowance: Math.max(
      0,
      (extraHours.currentCreditHours || 0) - (extraHours.standardCreditHourAllowance || 0)
    ),
    requestedItems: [],
  });
  const { projectedExtraHours, requestedItems } = allocation;
  const estimatedRequestedHours = requestedItems.reduce((total, item) => total + item.requestedHours, 0);
  const estimatedAllowedHours = Math.max(
    (extraHours.standardCreditHourAllowance || 0) + estimatedRequestedHours,
    projectedExtraHours
  );
  const estimatedCost = requestedItems.reduce((total, item) => total + item.requestedHours *
    (item.course.pricingCategory === "REPEATED_COURSE" ? 1000 : 800), 0);
  // Requirement 60: a preview of the companion-course mix. Courses from
  // approved requests not yet in the draft are counted by the server.
  const limits = extraHours.bachelorProject ? extraHours.companionLimits : null;
  let companionMessage = "";
  if (limits) {
    const core = (companions?.core || 0) + selectedExtraCourses.filter((course) => course.bachelorCategory === "CORE").length;
    const humanities = (companions?.humanities || 0) +
      selectedExtraCourses.filter((course) => course.bachelorCategory === "HUMANITIES").length;
    if ((companions?.total || 0) + selectedExtraCourses.length > limits.maxCourses) {
      companionMessage = "At most four courses can be taken with the bachelor project.";
    } else if (core > limits.maxCore) {
      companionMessage = "At most two core courses can be taken with the bachelor project.";
    } else if (humanities > limits.maxHumanities) {
      companionMessage = "At most two humanities courses can be taken with the bachelor project.";
    }
  }

  const handleExtraCourseSelection = (courseId, checked) => {
    setExtraHoursFeedback(null);
    const next = checked
      ? [...selectedExtraCourseIds.filter((id) => id !== courseId), courseId]
      : selectedExtraCourseIds.filter((id) => id !== courseId);
    let projected = extraHours.currentCreditHours || 0;
    let overage = Math.max(0, projected - (extraHours.standardCreditHourAllowance || 0));
    for (const id of next) {
      const item = extraOptions.find((option) => option.courseId === id);
      if (!item) continue;
      projected += item.creditHours;
      const nextOverage = Math.max(0, projected - (extraHours.standardCreditHourAllowance || 0));
      const allocated = nextOverage - overage;
      overage = nextOverage;
      if (id === courseId && checked && allocated < 1) {
        setExtraHoursFeedback({
          type: "error",
          text: "This course fits within the standard allowance. Add it to the draft first, then request hours for a course that exceeds the allowance.",
        });
        return;
      }
    }
    setSelectedExtraCourseIds(next);
  };

  const handleRequestExtraHours = async () => {
    if (!extraHours.canRequest || requestingExtraHours || !selection?.draft ||
        requestedItems.length === 0 || requestedItems.some((item) => item.requestedHours < 1) ||
        estimatedAllowedHours > extraHours.maximumCreditHours || companionMessage) return;
    setRequestingExtraHours(true);
    setExtraHoursFeedback(null);
    try {
      const items = requestedItems.map(({ course, requestedHours }) => ({
        course: course.courseId,
        requestedHours,
      }));
      const response = await requestAdvisingExtraHours(studentId, selectedTermId, selection.draft.version, items);
      setSelectedExtraCourseIds([]);
      setCoursesRetry((retry) => retry + 1);
      operationToast.success({ key: `extra-hours-request-${studentId}`, title: "Extra-hours request submitted", description: response.data.message });
      if (onCourseAdded) {
        try { await onCourseAdded(); } catch {
          operationToast.warning({ key: `extra-hours-request-${studentId}`, title: "Request saved; view needs refresh", description: "Reload the student's details to see the latest state." });
        }
      }
    } catch (error) {
      setExtraHoursFeedback({
        type: "error",
        text: getApiErrorMessage(error, "Unable to submit the extra-hours request."),
      });
      if (error.response?.status === 409) setCoursesRetry((retry) => retry + 1);
    } finally {
      setRequestingExtraHours(false);
    }
  };

  return (
    <>
      {extraOptions.length === 0 ? <p className="admin-hint">No other eligible courses are available for an extra-hours request right now.</p> : (
        <>
          <div className="extra-hours-course-list">
            {extraOptions.map((course) => (
              <label className="extra-hours-course" key={course.courseId}>
                <input type="checkbox" checked={selectedExtraCourseIds.includes(course.courseId)}
                  disabled={requestingExtraHours}
                  onChange={(event) => handleExtraCourseSelection(course.courseId, event.target.checked)} />
                <span><strong>{course.code}</strong> · {course.name}</span>
                <span>
                  {course.pricingCategory === "REPEATED_COURSE" ? "Repeated" : "New"}
                  {limits && course.bachelorCategory ? ` · ${course.bachelorCategory === "CORE" ? "Core" : "Humanities"}` : ""}
                </span>
                <span>{course.creditHours} course hours</span>
              </label>
            ))}
          </div>
          {requestedItems.length > 0 ? (
            <div className="extra-hours-estimate">
              <p>{estimatedRequestedHours} extra hours · estimated cost EGP {estimatedCost.toLocaleString()}</p>
              <p>Resulting load: {projectedExtraHours} / {estimatedAllowedHours} allowed hours</p>
              <p>Add the requested courses in the order listed below so each course keeps its approved extra-hour allocation.</p>
              <ul>
                {requestedItems.map(({ course, requestedHours }) => (
                  <li key={course.courseId}>{course.code}: request {requestedHours} extra hour{requestedHours === 1 ? "" : "s"}</li>
                ))}
              </ul>
            </div>
          ) : null}
          {estimatedAllowedHours > (extraHours.maximumCreditHours || 0) ? (
            <p className="eligible-courses-error" role="alert">This selection exceeds the allowed credit-hour limit.</p>
          ) : null}
          {companionMessage ? <p className="eligible-courses-error" role="alert">{companionMessage}</p> : null}
          <button className="primary-button" type="button" onClick={handleRequestExtraHours}
            disabled={requestingExtraHours || selectedExtraCourses.length === 0 ||
              requestedItems.some((item) => item.requestedHours < 1) ||
              estimatedAllowedHours > extraHours.maximumCreditHours || Boolean(companionMessage)}>
            {requestingExtraHours ? "Submitting request..." : "Submit extra-hours request"}
          </button>
        </>
      )}
    </>
  );
}
