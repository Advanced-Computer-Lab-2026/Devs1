import { formatTime } from "../utils/timeFormat";
import { Fragment, useEffect, useRef, useState } from "react";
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
import { getApiErrorMessage } from "../api/authApi";
import { operationToast } from "../utils/operationToast";
import { COURSE_TYPE_LABELS, termLabel } from "./advisingFormat";
import BachelorOfferingChoices from "./BachelorOfferingChoices";

const MANDATORY_REASON_LABELS = { FAILED: "Failed", UNATTENDED: "Unattended" };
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

function AdvisingCourseSlotsPanel({ course, view, loading, onRetry, canEdit, isInDraft, draftVersion, saving, onSave, onRemove }) {
  const [selection, setSelection] = useState(() => ({
    lectureGroupNumber: view?.data?.assignment?.lectureGroupNumber ?? "",
    tutorialGroupNumber: view?.data?.assignment?.tutorialGroupNumber ?? "",
    labGroupNumber: view?.data?.assignment?.labGroupNumber ?? "",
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
  const optionsFor = (type) => {
    const byNumber = new Map();
    for (const group of groups.filter((item) => item.type === type)) {
      const current = byNumber.get(group.groupNumber);
      if (!current) byNumber.set(group.groupNumber, { groupNumber: group.groupNumber, remainingCapacity: group.remainingCapacity });
      else current.remainingCapacity = Math.min(current.remainingCapacity, group.remainingCapacity);
    }
    return [...byNumber.values()].sort((left, right) => left.groupNumber - right.groupNumber);
  };
  const hasAssignment = components.some((component) => assignment[component.field] != null);
  const selectionComplete = components.every((component) => Number.isInteger(Number(selection[component.field])) && Number(selection[component.field]) > 0);
  const submit = (event) => {
    event.preventDefault();
    if (!selectionComplete || !onSave) return;
    onSave(course, {
      lectureGroupNumber: courseInfo.lectureHours > 0 ? Number(selection.lectureGroupNumber) : null,
      tutorialGroupNumber: courseInfo.tutorialHours > 0 ? Number(selection.tutorialGroupNumber) : null,
      labGroupNumber: courseInfo.labHours > 0 ? Number(selection.labGroupNumber) : null,
    });
  };

  return (
    <div>
      <p className="detail-note">Remaining capacity is shown for each published slot. Full slots cannot be assigned; changing groups releases the student's previous seat.</p>
      {canEdit && isInDraft && components.length > 0 ? (
        <form className="advising-slot-assignment" onSubmit={submit}>
          <fieldset disabled={saving}>
            <legend>{hasAssignment ? "Change assigned groups" : "Assign groups to this draft course"}</legend>
            <div className="advising-slot-assignment-fields">
              {components.map((component) => {
                const options = optionsFor(component.type);
                return (
                  <label key={component.field}>
                    <span>{component.label} group</span>
                    <select value={selection[component.field] ?? ""}
                      onChange={(event) => setSelection((current) => ({
                        ...current,
                        [component.field]: event.target.value ? Number(event.target.value) : "",
                      }))}>
                      <option value="">Select a group</option>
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
            <button className="secondary-button" type="submit" disabled={!selectionComplete || saving || !draftVersion}>
              {saving ? "Saving slots..." : hasAssignment ? "Save slot changes" : "Assign selected slots"}
            </button>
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
        </form>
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
                <td>{group.type === "TUTORIAL" ? group.lectureGroupNumber : "?"}</td>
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

// Requirement 70: keep course eligibility separate from the existing details
// flow, and discard responses for a previous student, term or details snapshot.
export default function EligibleAdvisingCourses({ studentId, academicTerm, refreshKey, refreshVersion = 0, onCourseAdded, canRequestExtraHours }) {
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
  const [additionFeedback, setAdditionFeedback] = useState(null);
  const [selectedSlotsCourse, setSelectedSlotsCourse] = useState(null);
  const [slotsView, setSlotsView] = useState(null);
  const [slotsRetry, setSlotsRetry] = useState(0);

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
        if (!cancelled) setSlotsView({
          studentId,
          academicTermId: selectedTermId,
          courseOfferingId: selectedSlotsOfferingId,
          refreshKey,
          coursesRetry,
          data: response.data,
          error: "",
        });
      })
      .catch((error) => {
        if (!cancelled) setSlotsView({
          studentId,
          academicTermId: selectedTermId,
          courseOfferingId: selectedSlotsOfferingId,
          refreshKey,
          coursesRetry,
          data: null,
          error: getApiErrorMessage(error, "Unable to load available course slots."),
        });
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
  const currentSlotsView = slotsView?.studentId === studentId &&
    slotsView.academicTermId === selectedTermId &&
    slotsView.courseOfferingId === selectedSlotsOfferingId &&
    slotsView.refreshKey === refreshKey && slotsView.coursesRetry === coursesRetry
    ? slotsView : null;
  const loadingSlots = Boolean(selectedSlotsOfferingId && !currentSlotsView);
  const selectedCourses = data?.selectedCourses || [];
  const extraHours = data?.extraHours;
  // Requirement 63: mandatory courses have their own list, selected first.
  const mandatoryCourses = data?.mandatoryCourses || [];
  const mandatoryPending = mandatoryCourses.some((course) => course.selectable && !course.inDraft);
  const displayedCourses = [...(data?.courses || [])];
  for (const selectedCourse of selectedCourses) {
    if (!displayedCourses.some((course) => course.courseId === selectedCourse.courseId) &&
        !mandatoryCourses.some((course) => course.courseId === selectedCourse.courseId)) {
      displayedCourses.push({ ...selectedCourse, semester: null });
    }
  }

  const toggleCourseSlots = (course) => {
    if (!course.courseOfferingId) return;
    if (selectedSlotsOfferingId === course.courseOfferingId) {
      setSelectedSlotsCourse(null);
      return;
    }
    setSlotsView(null);
    setSlotsRetry(0);
    setSelectedSlotsCourse(course);
  };

  const retryCourseSlots = () => {
    setSlotsView(null);
    setSlotsRetry((retry) => retry + 1);
  };

  const handleAddCourse = async (course, { mandatory = false } = {}) => {
    if (courseMutationRef.current || !selection?.canAddCourses) return;
    // React state updates render after the current event. Hold an immediate
    // guard through the details refresh so repeated activations cannot race.
    courseMutationRef.current = true;
    setAddingCourse(course.courseOfferingId);
    setAdditionFeedback(null);
    try {
      const addCourse = mandatory ? addAdvisingDraftMandatoryCourse : addAdvisingDraftCourse;
      const response = await addCourse(studentId, selectedTermId, course.courseOfferingId, selection.draft.version);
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
      try {
        if (onCourseAdded) await onCourseAdded();
      } catch {
        text += " Reload the student's details to see the latest state.";
      }
      operationToast.success({ title: `${course.code} added to draft`, description: text });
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

  const handleSaveCourseSlots = async (course, groups) => {
    if (courseMutationRef.current || !selection?.canAddCourses || !selection.draft?.version) return;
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
      let message = response.data.message;
      try {
        if (onCourseAdded) await onCourseAdded();
      } catch {
        message += " Reload the student's details to see the latest state.";
      }
      operationToast.success({ title: `${course.code} slots assigned`, description: message });
    } catch (error) {
      setAdditionFeedback({ academicTermId: selectedTermId,
        text: getApiErrorMessage(error, "Unable to assign course slots."), type: "error" });
      if (error.response?.status === 409) {
        setCoursesRetry((retry) => retry + 1);
        setSlotsRetry((retry) => retry + 1);
      }
    } finally {
      courseMutationRef.current = false;
      setSavingSlotsCourseId("");
    }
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
      setAdditionFeedback({ academicTermId: selectedTermId,
        text: getApiErrorMessage(error, "Unable to remove the course from the draft schedule."), type: "error" });
      if (error.response?.status === 409) setCoursesRetry((retry) => retry + 1);
    } finally {
      courseMutationRef.current = false;
      setRemovingCourse("");
    }
  };

  return (
    <section className="admin-panel" aria-labelledby="eligible-courses-heading">
      <div className="panel-header">
        <h2 className="panel-title" id="eligible-courses-heading">Other eligible courses</h2>
        {terms.length > 0 ? (
          <label className="year-select">
            <span>Academic term</span>
            <select value={selectedTermId} onChange={(event) => {
              setSelectedTerm(event.target.value);
              setSelectedSlotsCourse(null);
              setSlotsView(null);
              // Re-entering a term still needs a fresh read: its earlier rows
              // may predate a completion, offering update or another edit.
              setCoursesRetry((retry) => retry + 1);
            }}
              disabled={Boolean(addingCourse || removingCourse || savingSlotsCourseId)}>
              {terms.map((term) => (
                <option key={term._id} value={term._id}>{termLabel(term)}</option>
              ))}
            </select>
          </label>
        ) : null}
      </div>
      <p className="detail-note eligible-courses-intro">
        Courses follow the student's recorded semester progression, completed prerequisites and published
        offerings for the selected term. Selected draft courses also appear here so they can be removed.
        Mandatory courses offered this term are listed first and must be added before other courses.
      </p>
      {!termsReady ? <p className="admin-hint loading-indicator">Loading academic terms...</p> : null}
      {termsMessage ? (
        <>
          <p className="eligible-courses-error" role="alert">{termsMessage}</p>
          <button className="secondary-button" type="button" onClick={() => setTermsRetry((retry) => retry + 1)}>
            Retry academic terms
          </button>
        </>
      ) : null}
      {termsReady && !termsMessage && terms.length === 0 ? (
        <p className="admin-hint">No academic terms are available to check course eligibility.</p>
      ) : null}
      {loadingCourses ? <p className="admin-hint loading-indicator">Loading eligible courses...</p> : null}
      {currentCourses?.message ? (
        <>
          <p className="eligible-courses-error" role="alert">{currentCourses.message}</p>
          <button className="secondary-button" type="button" onClick={() => setCoursesRetry((retry) => retry + 1)}>
            Retry eligible courses
          </button>
        </>
      ) : null}
      {feedback ? (
        <p className={feedback.type === "error" ? "eligible-courses-error" : "admin-hint"}
          role={feedback.type === "error" ? "alert" : "status"}>
          {feedback.text}
        </p>
      ) : null}
      {data ? (
        <>
          {/* Requirement 73: course-only totals use the current server allowance,
              including activated itemized approvals rather than request limits. */}
          <section className="advising-credit-hours" aria-label="Credit hours for the selected term">
            <div className="panel-header">
              <h3 className="detail-label">Credit hours</h3>
              <button className="secondary-button" type="button"
                disabled={Boolean(addingCourse || removingCourse || savingSlotsCourseId)}
                onClick={() => setCoursesRetry((retry) => retry + 1)}>
                Refresh credit hours
              </button>
            </div>
            <dl className="advising-credit-hours-totals">
              <div><dt>Selected</dt><dd>{creditHoursMatch && Number.isFinite(creditHours.selected) ? formatHours(creditHours.selected) : "—"}</dd></div>
              <div><dt>Allowed</dt><dd>{creditHoursAvailable ? formatHours(creditHours.allowed) : "—"}</dd></div>
              <div><dt>Extra</dt><dd>{creditHoursAvailable ? formatHours(creditHours.extra) : "—"}</dd></div>
              <div><dt>Remaining</dt><dd>{creditHoursAvailable ? formatHours(creditHours.remaining) : "—"}</dd></div>
            </dl>
            {!creditHoursAvailable ? (
              <p className="eligible-courses-error" role="alert">
                {displayMessage(creditHoursMatch ? creditHours.message : null, CREDIT_HOURS_UNAVAILABLE_MESSAGE)}
              </p>
            ) : (
              <>
                <p className="detail-note">
                  Totals count course credits only. Extra hours include approved and settled requests;
                  each extra course still needs its own valid approval. Refresh after an approval or settlement changes.
                </p>
                {creditHours.reservedForBachelor > 0 ? (
                  <p className="detail-note">
                    The bachelor project reserves all {formatHours(creditHours.reservedForBachelor)} standard credit hours separately.
                    Its reservation is excluded from these totals; companion courses require activated extra hours.
                  </p>
                ) : null}
                {creditHours.remaining < 0 ? (
                  <p className="eligible-courses-error" role="alert">
                    Selected course credits exceed the current allowance by {formatHours(-creditHours.remaining)} hours.
                    Review the draft and its extra-hours approvals before continuing.
                  </p>
                ) : null}
              </>
            )}
          </section>
          {/* Requirement 71: course selection does not assign timetable slots. */}
          {selection?.message ? <p className="admin-hint">{selection.message}</p> : null}
          {data.bachelorProject?.selected?.takenThisTerm ? (
            <>
              {/* Requirement 60: the project is chosen like a course, then up to four
                  other courses (two core, two humanities) through extra hours. */}
              <BachelorOfferingChoices
                studentId={studentId}
                academicTermId={selectedTermId}
                offerings={data.bachelorOfferings || []}
                draft={selection?.draft}
                canChange={Boolean(selection?.canAddCourses)}
                disabled={Boolean(addingCourse || removingCourse || savingSlotsCourseId)}
                onFeedback={(next) => setAdditionFeedback(next ? { academicTermId: selectedTermId, ...next } : null)}
                onChanged={async () => {
                  setCoursesRetry((retry) => retry + 1);
                  if (onCourseAdded) await onCourseAdded();
                }}
              />
              <p className="detail-note">
                With the bachelor project, at most four other courses can be added: at most two core and two humanities
                (German, Seminar, Introduction to Management, Project Management). Only those courses are listed, and each
                one needs an approved and settled extra-hours request before it can be added.
              </p>
            </>
          ) : null}
          {/* Requirement 63: mandatory courses are selected before other courses
              and use the same allowance and extra-hours rules. */}
          {mandatoryCourses.length > 0 ? (
            <>
              <h3 className="detail-label eligible-courses-subheading">Mandatory courses</h3>
              {mandatoryPending && selection?.canAddCourses ? (
                <p className="admin-hint">Add the mandatory courses offered this term before any other course.</p>
              ) : null}
              <table className="group-table eligible-courses-table mandatory-selection-table">
                <caption className="visually-hidden">
                  Mandatory courses for {termLabel(data.academicTerm)}
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Course</th>
                    <th scope="col">Why mandatory</th>
                    <th scope="col" className="num">Hours</th>
                    {selection?.draft?.status === "DRAFT" ? <th scope="col">Draft selection</th> : null}
                    <th scope="col">Available slots</th>
                  </tr>
                </thead>
                <tbody>
                  {mandatoryCourses.map((course) => {
                    const slotsOpen = selectedSlotsOfferingId === course.courseOfferingId;
                    return (
                      <Fragment key={course.courseId}>
                        <tr>
                          <td>
                            <span className="mandatory-badge">Mandatory</span>
                            <span className="mono">{course.code}</span>
                            <span className="cell-secondary">{course.name}</span>
                          </td>
                          <td>
                            {course.reasons.map((reason) => MANDATORY_REASON_LABELS[reason] || reason).join(" and ")}
                            {course.removalPending ? (
                              <span className="cell-secondary">Removal requested, awaiting Coordinator decision</span>
                            ) : null}
                          </td>
                          <td className="num">{formatHours(course.creditHours)}</td>
                          {selection?.draft?.status === "DRAFT" ? (
                            <td>
                              {course.inDraft ? (
                                <span className="cell-secondary">In draft</span>
                              ) : !course.selectable ? (
                                <span className="cell-secondary">{course.unavailableReason}</span>
                              ) : (
                                <button className="secondary-button" type="button"
                                  aria-label={`Add mandatory ${course.code} to draft`}
                                  disabled={Boolean(addingCourse || removingCourse || savingSlotsCourseId) || !selection.canAddCourses}
                                  onClick={() => handleAddCourse(course, { mandatory: true })}>
                                  {addingCourse === course.courseOfferingId ? "Adding course..." : "Add to draft"}
                                </button>
                              )}
                            </td>
                          ) : null}
                          <td>
                            {course.courseOfferingId ? (
                              <button className="secondary-button" type="button"
                                aria-label={`${slotsOpen ? "Hide" : "View"} available slots for ${course.code}`}
                                aria-expanded={slotsOpen}
                                onClick={() => toggleCourseSlots(course)}>
                                {slotsOpen ? "Hide slots" : "View slots"}
                              </button>
                            ) : <span className="cell-secondary">Unavailable</span>}
                          </td>
                        </tr>
                        {slotsOpen ? (
                          <tr>
                            <td colSpan={selection?.draft?.status === "DRAFT" ? 5 : 4}>
                              <AdvisingCourseSlotsPanel
                                key={`${course.courseOfferingId}:${coursesRetry}:${currentSlotsView?.data?.draftVersion ?? "loading"}`}
                                course={course} view={currentSlotsView} loading={loadingSlots} onRetry={retryCourseSlots}
                                canEdit={Boolean(selection?.draft?.status === "DRAFT" && selection.canAddCourses)}
                                isInDraft={Boolean(course.inDraft)} draftVersion={selection?.draft?.version}
                                saving={savingSlotsCourseId === course.courseId} onSave={handleSaveCourseSlots} onRemove={handleRemoveCourseSlot} />
                            </td>
                          </tr>
                        ) : null}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
              <h3 className="detail-label eligible-courses-subheading">Other courses</h3>
            </>
          ) : null}
          <p className="section-meta eligible-courses-summary">
            {termLabel(data.academicTerm)} · {data.count} eligible course{data.count === 1 ? "" : "s"}
          </p>
          {displayedCourses.length === 0 ? (
            <p className="admin-hint">No other eligible courses are available for this student in the selected term.</p>
          ) : (
            <table className="group-table eligible-courses-table">
              <caption className="visually-hidden">
                Eligible courses and selected draft courses for {termLabel(data.academicTerm)}
              </caption>
              <thead>
                <tr>
                  <th scope="col">Course</th>
                  <th scope="col">Type</th>
                  <th scope="col" className="num">Semester</th>
                  <th scope="col" className="num">Hours</th>
                  {selection?.draft?.status === "DRAFT" ? <th scope="col">Draft selection</th> : null}
                  <th scope="col">Available slots</th>
                </tr>
              </thead>
              <tbody>
                {displayedCourses.map((course) => {
                  const slotsOpen = selectedSlotsOfferingId === course.courseOfferingId;
                  const addStatus = draftAdditionStatus(course, currentCreditHourSummary, extraHours);
                  return (
                    <Fragment key={course.courseOfferingId || course.courseId}>
                      <tr>
                        <td>
                          <span className="mono">{course.code}</span>
                          <span className="cell-secondary">{course.name}</span>
                        </td>
                        <td>{COURSE_TYPE_LABELS[course.courseType] || course.courseType}</td>
                        <td className="num">{course.semester ?? "—"}</td>
                        <td className="num">{formatHours(course.creditHours)}</td>
                        {selection?.draft?.status === "DRAFT" ? (
                          <td>
                            {selection.draft.courseIds.includes(course.courseId) ? (
                              course.isMandatory === true ? (
                                <span className="cell-secondary">Mandatory course</span>
                              ) : (
                                <button className="secondary-button" type="button"
                                  aria-label={`Remove ${course.code} from draft`}
                                  disabled={Boolean(addingCourse || removingCourse || savingSlotsCourseId) || !selection.canAddCourses}
                                  onClick={() => handleRemoveCourse(course)}>
                                  {removingCourse === course.courseId ? "Removing course..." : "Remove from draft"}
                                </button>
                              )
                            ) : (
                              <>
                                <button className="secondary-button" type="button"
                                  aria-label={`Add ${course.code} to draft`}
                                  aria-describedby={!addStatus.allowed ? `course-add-guidance-${course.courseId}` : undefined}
                                  disabled={Boolean(addingCourse || removingCourse || savingSlotsCourseId) || !selection.canAddCourses || mandatoryPending || !addStatus.allowed}
                                onClick={() => handleAddCourse(course)}>
                                  {addingCourse === course.courseOfferingId ? "Adding course..." : "Add to draft"}
                                </button>
                                {!addStatus.allowed ? (
                                  <span className="cell-secondary course-add-guidance" id={`course-add-guidance-${course.courseId}`}>
                                    {mandatoryPending ? "Add the mandatory courses first." : addStatus.message}
                                  </span>
                                ) : addStatus.message ? (
                                  <span className="cell-secondary course-add-guidance">{addStatus.message}</span>
                                ) : null}
                              </>
                            )}
                          </td>
                        ) : null}
                        <td>
                          {course.courseOfferingId ? (
                            <button className="secondary-button" type="button"
                              aria-label={`${slotsOpen ? "Hide" : "View"} available slots for ${course.code}`}
                              aria-expanded={slotsOpen}
                              onClick={() => toggleCourseSlots(course)}>
                              {slotsOpen ? "Hide slots" : "View slots"}
                            </button>
                          ) : <span className="cell-secondary">Unavailable</span>}
                        </td>
                      </tr>
                      {slotsOpen ? (
                        <tr>
                          <td colSpan={selection?.draft?.status === "DRAFT" ? 6 : 5}>
                            <AdvisingCourseSlotsPanel
                              key={`${course.courseOfferingId}:${coursesRetry}:${currentSlotsView?.data?.draftVersion ?? "loading"}`}
                              course={course} view={currentSlotsView} loading={loadingSlots} onRetry={retryCourseSlots}
                              canEdit={Boolean(selection?.draft?.status === "DRAFT" && selection.canAddCourses)}
                              isInDraft={Boolean(selection?.draft?.courseIds?.includes(course.courseId))}
                              draftVersion={selection?.draft?.version}
                              saving={savingSlotsCourseId === course.courseId} onSave={handleSaveCourseSlots} onRemove={handleRemoveCourseSlot} />
                          </td>
                        </tr>
                      ) : null}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          )}
        </>
      ) : null}
      {canRequestExtraHours ? (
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
      ) : null}
    </section>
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
