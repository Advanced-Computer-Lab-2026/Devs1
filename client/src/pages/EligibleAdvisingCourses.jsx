import ContentSkeleton, { SkeletonLine, SkeletonRows } from "../components/ContentSkeleton";
import { formatTime } from "../utils/timeFormat";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  addAdvisingDraftCourse,
  addAdvisingDraftMandatoryCourse,
  getAdvisingCourseSlots,
  saveAdvisingCourseSlots,
  getEligibleAdvisingCourses,
  removeAdvisingDraftCourse,
  requestAdvisingExtraHours,
  addAdvisingBachelorOffering,
  removeAdvisingBachelorOffering,
  clearAdvisingDraft,
} from "../api/advisingApi";
import { getAcademicTerms } from "../api/academicTermApi";
import { getStudentSchedule } from "../api/scheduleApi";
import { getApiErrorMessage } from "../api/authApi";
import { operationToast } from "../utils/operationToast";
import StudentWeeklyTimetable from "./StudentWeeklyTimetable";
import BachelorOfferingChoices from "./BachelorOfferingChoices";
import ConfirmDialog from "./ConfirmDialog";
import AdvisorExtraHoursModal from "./AdvisorExtraHoursModal";
import { COURSE_TYPE_LABELS, termLabel } from "./advisingFormat";
import "./advisingDraftWorkspace.css";

const SLOT_TYPE_LABELS = { LECTURE: "Lecture", TUTORIAL: "Tutorial", LAB: "Lab" };
const CREDIT_HOURS_UNAVAILABLE_MESSAGE = "Credit hours are unavailable. Refresh to load the current totals.";
// Mirrors the server's two-elective-per-term draft limit for planning only;
// the add endpoints remain authoritative when a suggestion is applied.
const MAX_ELECTIVES_PER_TERM = 2;

// Preserve precise stored course hours here without changing other pages'
// formatting or the catalogue's input rules.
const formatHours = (hours) => Number.isFinite(hours) ? String(hours) : "—";

const timeToMinutes = (value) => {
  if (typeof value !== "string") return null;
  const match = value.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  return hours < 24 && minutes < 60 ? hours * 60 + minutes : null;
};

const meetingOverlaps = (first, second) => {
  const firstDay = String(first.day || first.dayName || "").toUpperCase();
  const secondDay = String(second.day || second.dayName || "").toUpperCase();
  const firstStart = timeToMinutes(first.startTime);
  const firstEnd = timeToMinutes(first.endTime);
  const secondStart = timeToMinutes(second.startTime);
  const secondEnd = timeToMinutes(second.endTime);
  return Boolean(firstDay && firstDay === secondDay && firstStart !== null && firstEnd !== null &&
    secondStart !== null && secondEnd !== null && firstStart < secondEnd && secondStart < firstEnd);
};

const findFreeCourseGroups = (slotData, existingActivities, preferred = {}) => {
  const specs = [
    { type: "LECTURE", field: "lectureGroupNumber", hours: Number(slotData.course?.lectureHours || 0) },
    { type: "TUTORIAL", field: "tutorialGroupNumber", hours: Number(slotData.course?.tutorialHours || 0) },
    { type: "LAB", field: "labGroupNumber", hours: Number(slotData.course?.labHours || 0) },
  ].filter((spec) => spec.hours > 0);
  if (!specs.length) return {};

  const choicesByType = new Map();
  for (const spec of specs) {
    const groupsByNumber = new Map();
    for (const group of slotData.groups || []) {
      if (group.type !== spec.type || !Number.isInteger(Number(group.groupNumber))) continue;
      const number = Number(group.groupNumber);
      if (!groupsByNumber.has(number)) groupsByNumber.set(number, []);
      groupsByNumber.get(number).push(group);
    }
    const choices = [...groupsByNumber.entries()]
      .filter(([, rows]) => rows.length > 0 && rows.every((row) => Number(row.remainingCapacity) > 0))
      .map(([groupNumber, rows]) => ({ groupNumber, rows }))
      .sort((left, right) => Number(right.groupNumber === Number(preferred[spec.field])) -
        Number(left.groupNumber === Number(preferred[spec.field])) || left.groupNumber - right.groupNumber);
    if (!choices.length) return null;
    choicesByType.set(spec.type, choices);
  }

  const assignment = {};
  const selectedRows = [];
  const search = (index) => {
    if (index >= specs.length) return { ...assignment };
    const spec = specs[index];
    for (const choice of choicesByType.get(spec.type) || []) {
      if (spec.type === "TUTORIAL" && assignment.lectureGroupNumber != null &&
          choice.rows.some((row) => Number(row.lectureGroupNumber) !== Number(assignment.lectureGroupNumber))) continue;
      const candidateRows = choice.rows.map((row) => ({ ...row, assignmentKey: `${spec.type}:${choice.groupNumber}` }));
      const clashesWithExisting = candidateRows.some((row) => existingActivities.some((activity) => meetingOverlaps(row, activity)));
      const clashesWithSelected = candidateRows.some((row) => selectedRows.some((other) =>
        row.assignmentKey !== other.assignmentKey && meetingOverlaps(row, other)));
      if (clashesWithExisting || clashesWithSelected) continue;

      assignment[spec.field] = choice.groupNumber;
      selectedRows.push(...candidateRows);
      const result = search(index + 1);
      if (result) return result;
      selectedRows.splice(selectedRows.length - candidateRows.length, candidateRows.length);
      delete assignment[spec.field];
    }
    return null;
  };

  return search(0);
};

const findCourseGroupOptions = (slotData, existingActivities, preferred = {}) => {
  const specs = [
    { type: "LECTURE", field: "lectureGroupNumber", hours: Number(slotData.course?.lectureHours || 0) },
    { type: "TUTORIAL", field: "tutorialGroupNumber", hours: Number(slotData.course?.tutorialHours || 0) },
    { type: "LAB", field: "labGroupNumber", hours: Number(slotData.course?.labHours || 0) },
  ].filter((spec) => spec.hours > 0);
  if (!specs.length) return [];

  const choicesByType = new Map();
  for (const spec of specs) {
    const groupsByNumber = new Map();
    for (const group of slotData.groups || []) {
      if (group.type !== spec.type || !Number.isInteger(Number(group.groupNumber))) continue;
      const number = Number(group.groupNumber);
      if (!groupsByNumber.has(number)) groupsByNumber.set(number, []);
      groupsByNumber.get(number).push(group);
    }
    const choices = [...groupsByNumber.entries()]
      .filter(([, rows]) => rows.length > 0 && rows.every((row) => Number(row.remainingCapacity) > 0))
      .map(([groupNumber, rows]) => ({ groupNumber, rows }))
      .sort((left, right) => Number(right.groupNumber === Number(preferred[spec.field])) -
        Number(left.groupNumber === Number(preferred[spec.field])) || left.groupNumber - right.groupNumber);
    if (!choices.length) return [];
    choicesByType.set(spec.type, choices);
  }

  const options = [];
  const assignment = {};
  const selectedRows = [];
  const search = (index) => {
    if (index >= specs.length) {
      options.push({ assignment: { ...assignment }, rows: [...selectedRows] });
      return;
    }
    const spec = specs[index];
    for (const choice of choicesByType.get(spec.type) || []) {
      if (spec.type === "TUTORIAL" && assignment.lectureGroupNumber != null &&
          choice.rows.some((row) => Number(row.lectureGroupNumber) !== Number(assignment.lectureGroupNumber))) continue;
      const candidateRows = choice.rows.map((row) => ({ ...row, assignmentKey: `${spec.type}:${choice.groupNumber}` }));
      if (candidateRows.some((row) => existingActivities.some((activity) => meetingOverlaps(row, activity))) ||
          candidateRows.some((row) => selectedRows.some((other) =>
            row.assignmentKey !== other.assignmentKey && meetingOverlaps(row, other)))) continue;

      assignment[spec.field] = choice.groupNumber;
      selectedRows.push(...candidateRows);
      search(index + 1);
      selectedRows.splice(selectedRows.length - candidateRows.length, candidateRows.length);
      delete assignment[spec.field];
    }
  };

  search(0);
  return options;
};

const buildExistingCourseActivities = (slotResponses, courses) => {
  const activities = [];
  slotResponses.forEach((response, index) => {
    const selectedCourse = courses[index];
    const slotData = response.data;
    const components = [
      ["LECTURE", "lectureGroupNumber"],
      ["TUTORIAL", "tutorialGroupNumber"],
      ["LAB", "labGroupNumber"],
    ];
    for (const [type, field] of components) {
      const groupNumber = slotData.assignment?.[field];
      if (groupNumber == null) continue;
      activities.push(...(slotData.groups || [])
        .filter((group) => group.type === type && Number(group.groupNumber) === Number(groupNumber))
        .map((group) => ({ ...group, courseId: selectedCourse.courseId })));
    }
  });
  return activities;
};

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
    message: "Request extra hours for this course. It can be added after Coordinator approval and student settlement.",
  };
};

const compareSuggestionScores = (left, right) => {
  for (let index = 0; index < left.length; index += 1) {
    if (left[index] !== right[index]) return left[index] - right[index];
  }
  return 0;
};

const preferenceDayMatches = (row, day) =>
  String(row?.day || row?.dayName || "").toUpperCase() === String(day || "").toUpperCase();

const preferenceTimeMatches = (row, range) => {
  if (range?.day && !preferenceDayMatches(row, range.day)) return false;
  const rowStart = timeToMinutes(row?.startTime);
  const rowEnd = timeToMinutes(row?.endTime);
  const rangeStart = timeToMinutes(range?.start);
  const rangeEnd = timeToMinutes(range?.end);
  return rowStart !== null && rowEnd !== null && rangeStart !== null && rangeEnd !== null &&
    rowStart < rangeEnd && rangeStart < rowEnd;
};

const schedulePreferenceIsSatisfied = (preference, scheduleRows, plan) => {
  const { type, value } = preference;
  if (["PREFERRED_DAY", "AVOIDED_DAY", "DESIRED_DAY_OFF"].includes(type)) {
    const hasMeetingOnDay = scheduleRows.some((row) => preferenceDayMatches(row, value));
    return type === "PREFERRED_DAY" ? hasMeetingOnDay : !hasMeetingOnDay;
  }
  if (["PREFERRED_TIME_RANGE", "AVOIDED_TIME_RANGE"].includes(type)) {
    const hasMeetingInRange = scheduleRows.some((row) => preferenceTimeMatches(row, value));
    return type === "PREFERRED_TIME_RANGE" ? hasMeetingInRange : !hasMeetingInRange;
  }
  if (type === "PREFERRED_GROUP") {
    const targetCode = String(value?.courseCode || "").trim().toUpperCase();
    const groupField = {
      LECTURE: "lectureGroupNumber",
      TUTORIAL: "tutorialGroupNumber",
      LAB: "labGroupNumber",
    }[value?.componentType];
    const matchingCourse = plan.find((item) => String(item.course.code || "").trim().toUpperCase() === targetCode);
    return Boolean(matchingCourse && groupField &&
      Number(matchingCourse.assignment[groupField]) === Number(value.groupNumber));
  }
  return true;
};

const findScheduleSuggestion = ({ candidates, slotDataByOffering, existingActivities, creditHourSummary, extraHours,
  mandatoryPending, electivesAlreadySelected = 0, preferences = [] }) => {
  const rankedPreferences = [...preferences].sort((left, right) => Number(left.priority) - Number(right.priority));
  const ordered = candidates.map((candidate) => ({
    ...candidate,
    options: candidate.slotError ? [] : findCourseGroupOptions(
      slotDataByOffering[candidate.course.courseOfferingId], existingActivities, candidate.preferredGroups || {}
    ),
  })).sort((left, right) => Number(right.mandatory) - Number(left.mandatory) ||
    Number(right.core) - Number(left.core) || left.options.length - right.options.length ||
    Number(right.course.creditHours) - Number(left.course.creditHours));
  const mandatoryIds = new Set(ordered.filter((item) => item.mandatory).map((item) => item.course.courseId));
  let best = [];
  let bestScore = [-1, -1, -1, ...rankedPreferences.map(() => -1), -1];
  let visited = 0;
  let searchLimitReached = false;
  let foundCompletePlan = false;
  const plan = [];
  const selectedIds = new Set();

  const visit = (index, occupiedActivities, plannedHours) => {
    if (foundCompletePlan && rankedPreferences.length === 0) return;
    if (visited >= 50000) {
      searchLimitReached = true;
      return;
    }
    visited += 1;
    if (index >= ordered.length) {
      const mandatoryCount = plan.filter((item) => item.mandatory).length;
      const coreCount = plan.filter((item) => item.core).length;
      const totalHours = plan.reduce((total, item) => total + Number(item.course.creditHours || 0), 0);
      const scheduleRows = [...existingActivities, ...plan.flatMap((item) => item.rows)];
      const preferenceScores = rankedPreferences.map((preference) =>
        Number(schedulePreferenceIsSatisfied(preference, scheduleRows, plan))
      );
      const score = [mandatoryCount, coreCount, plan.length, ...preferenceScores, totalHours];
      if (compareSuggestionScores(score, bestScore) > 0) {
        best = [...plan];
        bestScore = score;
      }
      if (plan.length === ordered.length && mandatoryCount === mandatoryIds.size) foundCompletePlan = true;
      return;
    }

    const candidate = ordered[index];
    const mustFinishMandatory = mandatoryPending && !candidate.mandatory &&
      [...mandatoryIds].some((id) => !selectedIds.has(id));
    if (!mustFinishMandatory) {
      for (const option of candidate.options) {
        if (option.rows.some((row) => occupiedActivities.some((activity) => meetingOverlaps(row, activity)))) continue;
        const virtualCreditSummary = {
          ...creditHourSummary,
          selected: Number(creditHourSummary.selected) + plannedHours,
        };
        const plannedElectives = plan.filter((item) => String(item.course.courseType).toUpperCase() === "ELECTIVE").length;
        if (String(candidate.course.courseType).toUpperCase() === "ELECTIVE" &&
            electivesAlreadySelected + plannedElectives >= MAX_ELECTIVES_PER_TERM) continue;
        if (!draftAdditionStatus(candidate.course, virtualCreditSummary, extraHours).allowed) continue;
        plan.push({ ...candidate, assignment: option.assignment, rows: option.rows });
        selectedIds.add(candidate.course.courseId);
        visit(index + 1, [...occupiedActivities, ...option.rows], plannedHours + Number(candidate.course.creditHours || 0));
        selectedIds.delete(candidate.course.courseId);
        plan.pop();
        if ((foundCompletePlan && rankedPreferences.length === 0) || searchLimitReached) return;
      }
    }

    visit(index + 1, occupiedActivities, plannedHours);
  };

  visit(0, existingActivities, 0);
  return { courses: best, searchLimitReached, visited };
};

function AdvisingCourseSlotsPanel({ course, view, loading, onRetry, canEdit, isInDraft, saving,
  selectedGroups, onSelectionChange }) {
  const [selection, setSelection] = useState(() => ({
    lectureGroupNumber: selectedGroups?.lectureGroupNumber ?? view?.data?.assignment?.lectureGroupNumber ?? "",
    tutorialGroupNumber: selectedGroups?.tutorialGroupNumber ?? view?.data?.assignment?.tutorialGroupNumber ?? "",
    labGroupNumber: selectedGroups?.labGroupNumber ?? view?.data?.assignment?.labGroupNumber ?? "",
  }));
  if (view?.error) {
    return (
      <div>
        <p className="eligible-courses-error" role="alert">{view.error}</p>
        <button className="secondary-button action-text-button" type="button" onClick={onRetry}>Retry available slots</button>
      </div>
    );
  }

  const groups = view?.data?.groups || [];
  if (!loading && groups.length === 0) {
    return <p className="admin-hint">No lecture, tutorial or lab slots are available for this student's major.</p>;
  }
  const assignment = view?.data?.assignment || {};
  const courseInfo = view?.data?.course || {};
  const components = [
    { type: "LECTURE", field: "lectureGroupNumber", label: "Lecture", hours: Number(courseInfo.lectureHours ?? course.lectureHours ?? Number(loading)) },
    { type: "TUTORIAL", field: "tutorialGroupNumber", label: "Tutorial", hours: Number(courseInfo.tutorialHours ?? course.tutorialHours ?? Number(loading)) },
    { type: "LAB", field: "labGroupNumber", label: "Lab", hours: Number(courseInfo.labHours ?? course.labHours ?? Number(loading)) },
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
  return (
    <div aria-busy={loading}>
      {loading && <span className="skeleton-status" role="status">Loading available slots for {course.code}…</span>}
      <p className="detail-note">Remaining capacity is shown for each published slot. Full slots cannot be assigned; changing groups releases the student's previous seat.</p>
      {canEdit && components.length > 0 ? (
        <div className="advising-slot-assignment">
          <fieldset disabled={loading || saving}>
            <legend>{isInDraft
              ? hasAssignment ? "Change assigned groups" : "Assign groups to this draft course"
              : "Choose groups before adding this course to the draft"}</legend>
            <div className="advising-slot-assignment-fields">
              {components.map((component) => {
                const options = optionsFor(component.type);
                return (
                  <label key={component.field}>
                    <span>{component.label} group</span>
                    <select value={selection[component.field] ?? ""}
                      onChange={(event) => {
                        const nextSelection = {
                          ...selection,
                          [component.field]: event.target.value ? Number(event.target.value) : "",
                        };
                        setSelection(nextSelection);
                        onSelectionChange?.(course, nextSelection);
                      }}>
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
          </fieldset>
        </div>
      ) : null}
      <div className="advising-course-slots-table-scroll" tabIndex={0} role="region" aria-label={`Available groups for ${course.code}`}>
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
          {loading && <SkeletonRows columns={7} rows={3} matchTable secondaryColumns={[]} />}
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
    </div>
  );
}

function AdvisingCourseSlotsDialog({ course, isInDraft, canEdit, saving, doneDisabled, feedback, onDone, onClose,
  resolveClash, resolutionPending, resolvingClash, resolutionAvailable, resolutionMessage, children }) {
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
          <p>{!canEdit ? "View published groups. Changes require an open advising draft." : isInDraft
            ? "Choose groups, then click Done to update the timetable."
            : "Choose all required groups here, then click Add to draft on the course card."}</p>
          <div className="advising-course-slots-dialog-actions">
            {feedback?.canResolve && feedback.courseOfferingId === course.courseOfferingId && canEdit && !isInDraft ? (
              <>
                <span className="advising-clash-resolution-status" role="status" aria-live="polite">
                  {resolvingClash ? "Applying a clash-free group combination…" :
                    resolutionPending ? "Checking available group combinations…" : resolutionMessage}
                </span>
                <button className="secondary-button action-text-button" type="button"
                  aria-label={`${resolvingClash ? "Resolving" : "Resolve"} timetable clash for ${course.name}`}
                  aria-busy={resolvingClash || undefined}
                  disabled={resolutionPending || resolvingClash || !resolutionAvailable || saving}
                  onClick={resolveClash}>
                  {resolvingClash ? <><span className="advising-inline-spinner" aria-hidden="true" />Resolving clash…</> :
                    resolutionPending ? "Checking group combinations..." : "Resolve clash"}
                </button>
              </>
            ) : null}
            <button className="primary-button action-text-button" type="button" aria-disabled={saving || doneDisabled || undefined} onClick={onDone}>
              {saving ? "Updating schedule..." : canEdit ? "Done" : "Close"}
            </button>
          </div>
        </footer>
      </div>
    </dialog>
  );
}

function ScheduleSuggestionDialog({ suggestion, applying, onApply, onClose }) {
  const dialogRef = useRef(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => { if (dialog?.open) dialog.close(); };
  }, []);

  const close = () => {
    if (applying) return;
    if (dialogRef.current?.open) dialogRef.current.close();
    onClose();
  };

  const groupLabels = [
    ["lectureGroupNumber", "Lecture"],
    ["tutorialGroupNumber", "Tutorial"],
    ["labGroupNumber", "Lab"],
  ];
  const groupFieldByType = { LECTURE: "lectureGroupNumber", TUTORIAL: "tutorialGroupNumber", LAB: "labGroupNumber" };
  // Place only the suggested courses on the shared weekly timetable, in the
  // slots of the groups the suggestion chose.
  const suggestedActivities = suggestion.courses.flatMap((item) => item.rows.map((row) => ({
    courseId: item.course.courseId,
    courseCode: item.course.code,
    courseName: item.course.name,
    type: row.type,
    frequency: row.frequency,
    dayName: row.day,
    startTime: row.startTime,
    endTime: row.endTime,
    room: row.room,
    [groupFieldByType[row.type]]: row.groupNumber,
  })));

  return (
    <dialog className="advising-schedule-suggestion-dialog" ref={dialogRef}
      aria-labelledby="advising-schedule-suggestion-title"
      onCancel={(event) => { event.preventDefault(); close(); }}
      onClick={(event) => { if (event.target === event.currentTarget) close(); }}>
      <div className="advising-schedule-suggestion-content">
        <header className="advising-schedule-suggestion-header">
          <div>
            <p className="kicker">Draft schedule</p>
            <h2 id="advising-schedule-suggestion-title">Schedule suggestion</h2>
            <p>{suggestion.courses.length} course{suggestion.courses.length === 1 ? "" : "s"} suggested · {formatHours(suggestion.creditHours)} additional credit hours</p>
          </div>
          <button className="advising-course-slots-dialog-close" type="button" onClick={close}
            disabled={applying} aria-label="Close schedule suggestion">×</button>
        </header>
        <div className="advising-schedule-suggestion-body">
          <p className="detail-note">{suggestion.existingCount} course{suggestion.existingCount === 1 ? "" : "s"} already in the draft will stay as they are. Review the proposed groups before applying them.</p>
          {suggestion.preferencesUsed > 0 ? <p className="detail-note">The suggestion considered {suggestion.preferencesUsed} ranked student preference{suggestion.preferencesUsed === 1 ? "" : "s"}, while keeping course, capacity, timetable and credit-hour rules in place.</p> : null}
          {suggestedActivities.length ? (
            <div className="advising-draft-timetable advising-suggestion-timetable">
              <StudentWeeklyTimetable activities={suggestedActivities} showEndTimes showDetails />
            </div>
          ) : null}
          {suggestion.courses.length ? (
            <ul className="advising-suggestion-course-list">
              {suggestion.courses.map((item) => (
                <li key={item.course.courseOfferingId}>
                  <strong>{item.course.code}</strong>
                  <span>{item.course.name}</span>
                  <div className="advising-suggestion-groups">
                    {groupLabels.filter(([field]) => item.assignment[field] != null)
                      .map(([field, label]) => <span key={field}>{label} {item.assignment[field]}</span>)}
                  </div>
                  <small>{item.rows.length ? item.rows.map((row) =>
                    `${row.day.charAt(0) + row.day.slice(1).toLowerCase()} ${formatTime(row.startTime)}–${formatTime(row.endTime)}${row.room ? ` · ${row.room}` : ""}`
                  ).join(" · ") : "No scheduled meetings"}</small>
                </li>
              ))}
            </ul>
          ) : <p className="admin-hint">No additional eligible courses can be added with the current timetable and credit-hour limits.</p>}
          {suggestion.excluded.length ? (
            <div className="advising-suggestion-excluded">
              <h3>Not included</h3>
              <ul>{suggestion.excluded.map((item) => <li key={item.course.courseOfferingId || item.course.courseId}>
                <strong>{item.course.code}:</strong> {item.reason}
              </li>)}</ul>
            </div>
          ) : null}
          {suggestion.searchLimitReached ? <p className="admin-hint">The search reached its limit, so this preview may not include every possible compatible course.</p> : null}
        </div>
        <footer className="advising-schedule-suggestion-footer">
          <button className="secondary-button action-text-button" type="button" onClick={close} disabled={applying}>Cancel</button>
          <button className="primary-button action-text-button" type="button" onClick={onApply}
            disabled={applying || suggestion.courses.length === 0} aria-busy={applying || undefined}>
            {applying ? <><span className="advising-inline-spinner" aria-hidden="true" />Applying suggestion…</> : "Apply suggestion"}
          </button>
        </footer>
      </div>
    </dialog>
  );
}

// Requirement 70: keep course eligibility separate from the existing details
// flow, and discard responses for a previous student, term or details snapshot.
export default function EligibleAdvisingCourses({ studentId, academicTerm, refreshKey, refreshVersion = 0, detailsLoading = false,
  draftSchedule, creatingDraft = false, draftFeedback, onCreateDraft, canCreateDraft = false,
  onCourseAdded, canRequestExtraHours, schedulingPreferences, schedulePreferences = [], schedulePreferenceTermId,
  showScheduleLink = true, showPickerIntro = true, showDraftHeading = true, compactDraftCards = false, showCourseTooltips = true,
  extraHoursInModal = false, extraHoursModalOpen = false, onCloseExtraHoursModal }) {
  const [termsState, setTermsState] = useState(null);
  const [termsRetry, setTermsRetry] = useState(0);
  const [selectedTerm, setSelectedTerm] = useState("");
  const [pickerStep, setPickerStep] = useState("bachelor");
  const [coursesState, setCoursesState] = useState(null);
  const [coursesRetry, setCoursesRetry] = useState(0);
  // Requirement 71: preserve the committed selection even if refreshing the
  // parent details fails, and prevent repeated submissions while saving.
  const [addingCourse, setAddingCourse] = useState("");
  const [clashResolution, setClashResolution] = useState(null);
  const [resolvingClashCourseId, setResolvingClashCourseId] = useState(null);
  const [buildingScheduleSuggestion, setBuildingScheduleSuggestion] = useState(false);
  const [scheduleSuggestion, setScheduleSuggestion] = useState(null);
  const [applyingScheduleSuggestion, setApplyingScheduleSuggestion] = useState(false);
  const [removingCourse, setRemovingCourse] = useState("");
  const [savingSlotsCourseId, setSavingSlotsCourseId] = useState("");
  const courseMutationRef = useRef(false);
  const [additionFeedback, setAdditionFeedback] = useState(null);
  const [selectedSlotsCourse, setSelectedSlotsCourse] = useState(null);
  const [selectedBachelorOfferingId, setSelectedBachelorOfferingId] = useState(null);
  const [busyBachelorOfferingId, setBusyBachelorOfferingId] = useState("");
  const [clearDialogOpen, setClearDialogOpen] = useState(false);
  const [clearingDraft, setClearingDraft] = useState(false);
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
    if (!selectedTermId || detailsLoading) return;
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
  }, [studentId, selectedTermId, refreshKey, refreshVersion, coursesRetry, detailsLoading]);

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
  const loadingCourses = detailsLoading || !termsReady || Boolean(selectedTermId && !currentCourses);
  const data = detailsLoading ? null : currentCourses?.data;
  const hasBachelorProject = Boolean(data?.bachelorProject?.selected?.takenThisTerm);
  const termsMessage = termsReady ? termsState.message : "";
  const selection = data?.selection;
  const canEditCourseGroups = Boolean(selection?.draft?.status === "DRAFT" && selection.canAddCourses);
  const isFinalizedSchedule = Boolean(selection?.draft?.status && selection.draft.status !== "DRAFT");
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
  const courseMutationBusy = Boolean(addingCourse || removingCourse || savingSlotsCourseId || busyBachelorOfferingId || clearingDraft ||
    buildingScheduleSuggestion || applyingScheduleSuggestion);

  const resolutionKey = selectedSlotsCourse
    ? `${studentId}:${selectedTermId}:${selectedSlotsCourse.courseOfferingId}:${refreshKey}:${coursesRetry}:${JSON.stringify(courseGroupSelections[selectedSlotsCourse.courseOfferingId] || {})}`
    : "";
  const currentClashResolution = clashResolution?.key === resolutionKey ? clashResolution : null;
  const checkingClashResolution = Boolean(selectedSlotsCourse && currentSlotsView?.data && data &&
    feedback?.canResolve && feedback.courseOfferingId === selectedSlotsCourse.courseOfferingId && !currentClashResolution);
  const clashResolutionMessage = currentClashResolution?.message || (loadingSlots
    ? "Loading course groups…"
    : currentSlotsView?.error ? "Course groups could not be loaded. Retry available slots." : "");
  const currentPreferredGroups = selectedSlotsCourse
    ? courseGroupSelections[selectedSlotsCourse.courseOfferingId]
    : null;
  useEffect(() => {
    if (!selectedSlotsCourse || !currentSlotsView?.data || !data ||
        feedback?.courseOfferingId !== selectedSlotsCourse.courseOfferingId || !feedback.canResolve) {
      return undefined;
    }

    let cancelled = false;
    const key = resolutionKey;
    const existingCourses = data.selectedCourses || [];
    Promise.all(existingCourses.map((course) =>
      getAdvisingCourseSlots(studentId, selectedTermId, course.courseOfferingId)))
      .then((responses) => {
        if (cancelled) return;
        const existingActivities = buildExistingCourseActivities(responses, existingCourses);
        if (data.bachelorProject?.selected?.takenThisTerm) {
          existingActivities.push(...(data.bachelorProject.selected.offering?.meetings || []));
        }
        const assignment = findFreeCourseGroups(currentSlotsView.data, existingActivities, currentPreferredGroups || {});
        setClashResolution({
          key,
          assignment,
          message: assignment ? "A clash-free group combination with remaining seats is available." :
            "No lecture, tutorial, and lab group combination has remaining seats without a timetable clash.",
        });
      })
      .catch(() => {
        if (!cancelled) setClashResolution({
          key,
          assignment: null,
          message: "Could not check the selected courses' groups. Retry loading the course slots.",
        });
      });
    return () => { cancelled = true; };
  }, [selectedSlotsCourse, currentSlotsView?.data, data, feedback, resolutionKey, currentPreferredGroups,
    studentId, selectedTermId]);
  const selectedCourses = data?.selectedCourses || [];
  const bachelorOfferings = data?.bachelorOfferings || [];
  const selectedBachelorOffering = hasBachelorProject ? bachelorOfferings.find(offering => offering.inDraft) || data?.bachelorProject?.selected?.offering : null;
  const draftItemCount = selectedCourses.length + (selectedBachelorOffering ? 1 : 0);
  const extraHours = data?.extraHours;
  // Requirement 63: mandatory courses have their own list, selected first.
  const mandatoryCourses = data?.mandatoryCourses || [];
  const availableMandatoryCourses = mandatoryCourses.filter((course) => course.selectable && !course.inDraft);
  const mandatoryPending = mandatoryCourses.some((course) => course.selectable && !course.inDraft);
  const selectedCourseIds = new Set(selection?.draft?.courseIds || []);
  const availableCourses = (data?.courses || []).filter((course) => !selectedCourseIds.has(course.courseId));
  const coreCoursesThisSemester = availableCourses.filter((course) =>
    String(course.courseType).toUpperCase() === "CORE" && Number(course.semester) === Number(data?.currentSemester));
  const otherEligibleCourses = availableCourses.filter((course) => !coreCoursesThisSemester.includes(course));
  const scheduleSuggestionCandidates = (() => {
    const candidates = new Map();
    availableMandatoryCourses.forEach((course) => candidates.set(course.courseId, {
      course, mandatory: true, core: String(course.courseType).toUpperCase() === "CORE",
      preferredGroups: courseGroupSelections[course.courseOfferingId],
    }));
    availableCourses.forEach((course) => {
      if (!candidates.has(course.courseId)) candidates.set(course.courseId, {
        course, mandatory: false,
        core: String(course.courseType).toUpperCase() === "CORE" && Number(course.semester) === Number(data?.currentSemester),
        preferredGroups: courseGroupSelections[course.courseOfferingId],
      });
    });
    return [...candidates.values()];
  })();

  const retryEligibleCourses = () => {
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
  const courseAdditionBlockReason = (course, { mandatory = false, groups = courseGroupSelections[course.courseOfferingId] } = {}) => {
    if (!selection?.canAddCourses || selection.draft?.status !== "DRAFT") {
      return displayMessage(selection?.message, "This draft is not currently available for course additions.");
    }
    if (!course.courseOfferingId) return "No published offering is available for this course.";
    if (mandatory && !course.selectable) return displayMessage(course.unavailableReason, "This mandatory course is not currently available.");
    if (!mandatory && mandatoryPending) return "Add the mandatory courses first.";
    const status = draftAdditionStatus(course, currentCreditHourSummary, extraHours);
    if (!status.allowed) return status.message;
    if (!courseGroupSelectionIsComplete(course, groups)) return "Choose all required course groups before adding this course to the draft.";
    return "";
  };

  const handleBuildScheduleSuggestion = async () => {
    if (buildingScheduleSuggestion || courseMutationBusy || courseMutationRef.current ||
        !selection?.canAddCourses || !creditHoursAvailable || scheduleSuggestionCandidates.length === 0) return;
    setBuildingScheduleSuggestion(true);
    setAdditionFeedback(null);
    try {
      const candidates = scheduleSuggestionCandidates.map((candidate) => ({
        ...candidate,
        slotError: !candidate.course.courseOfferingId ? "No published offering is available." : "",
      }));
      const selectedCourses = data.selectedCourses || [];
      const existingResponses = await Promise.all(selectedCourses.map((course) =>
        getAdvisingCourseSlots(studentId, selectedTermId, course.courseOfferingId)));
      const slotResults = await Promise.all(candidates.map(async (candidate) => {
        if (candidate.slotError) return { candidate, error: candidate.slotError };
        try {
          const response = await getAdvisingCourseSlots(studentId, selectedTermId, candidate.course.courseOfferingId);
          return { candidate, data: response.data };
        } catch (error) {
          return { candidate, error: getApiErrorMessage(error, "Could not load available groups.") };
        }
      }));
      const slotDataByOffering = {};
      const existingActivities = buildExistingCourseActivities(existingResponses, selectedCourses);
      if (data.bachelorProject?.selected?.takenThisTerm) {
        existingActivities.push(...(data.bachelorProject.selected.offering?.meetings || []));
      }
      const candidatesWithSlots = slotResults.map(({ candidate, data: slotData, error }) => {
        if (error) return { ...candidate, slotError: error };
        slotDataByOffering[candidate.course.courseOfferingId] = slotData;
        return candidate;
      });
      const plan = findScheduleSuggestion({
        candidates: candidatesWithSlots,
        slotDataByOffering,
        existingActivities,
        creditHourSummary: currentCreditHourSummary,
        extraHours,
        mandatoryPending,
        electivesAlreadySelected: selectedCourses.filter((course) => String(course.courseType).toUpperCase() === "ELECTIVE").length,
        preferences: String(selectedTermId) === String(schedulePreferenceTermId) ? schedulePreferences : [],
      });
      const preferencesUsed = String(selectedTermId) === String(schedulePreferenceTermId) ? schedulePreferences.length : 0;
      const plannedIds = new Set(plan.courses.map((item) => item.course.courseId));
      const suggestedHours = plan.courses.reduce((total, item) => total + Number(item.course.creditHours || 0), 0);
      const mandatoryWasSkipped = candidatesWithSlots.some((item) => item.mandatory && !plannedIds.has(item.course.courseId));
      const excluded = candidatesWithSlots.filter((item) => !plannedIds.has(item.course.courseId)).map((item) => {
        let reason = item.slotError || "No clash-free group combination with available seats was found.";
        if (!item.slotError && mandatoryPending && !item.mandatory && mandatoryWasSkipped) {
          reason = "Add all selectable mandatory courses before other courses.";
        } else if (!item.slotError && String(item.course.courseType).toUpperCase() === "ELECTIVE" &&
            selectedCourses.filter((course) => String(course.courseType).toUpperCase() === "ELECTIVE").length +
              plan.courses.filter((planned) => String(planned.course.courseType).toUpperCase() === "ELECTIVE").length >= MAX_ELECTIVES_PER_TERM) {
          reason = "At most two elective courses can be added to the draft schedule.";
        } else if (!item.slotError && currentCreditHourSummary) {
          const virtualSummary = { ...currentCreditHourSummary, selected: currentCreditHourSummary.selected + suggestedHours };
          const creditStatus = draftAdditionStatus(item.course, virtualSummary, extraHours);
          if (!creditStatus.allowed) reason = creditStatus.message;
        }
        return { course: item.course, reason };
      });
      setScheduleSuggestion({
        courses: plan.courses,
        excluded,
        creditHours: suggestedHours,
        existingCount: selectedCourses.length,
        preferencesUsed,
        searchLimitReached: plan.searchLimitReached,
      });
    } catch (error) {
      const text = getApiErrorMessage(error, "Unable to build a schedule suggestion. Refresh the draft and try again.");
      setAdditionFeedback({ academicTermId: selectedTermId, type: "error", text });
      operationToast.error({ title: "Schedule suggestion unavailable", description: text });
    } finally {
      setBuildingScheduleSuggestion(false);
    }
  };

  const handleApplyScheduleSuggestion = async () => {
    if (applyingScheduleSuggestion || courseMutationRef.current || !scheduleSuggestion?.courses.length ||
        !Number.isSafeInteger(selection?.draft?.version)) return;
    courseMutationRef.current = true;
    setApplyingScheduleSuggestion(true);
    let version = selection.draft.version;
    let appliedCount = 0;
    const appliedItems = [];
    try {
      for (const item of scheduleSuggestion.courses) {
        const groups = Object.fromEntries(["lectureGroupNumber", "tutorialGroupNumber", "labGroupNumber"]
          .filter((field) => item.assignment[field] != null)
          .map((field) => [field, Number(item.assignment[field])]));
        const addCourse = item.mandatory ? addAdvisingDraftMandatoryCourse : addAdvisingDraftCourse;
        const response = await addCourse(studentId, selectedTermId, item.course.courseOfferingId, version, groups);
        version = response.data.draft.version;
        appliedCount += 1;
        appliedItems.push(item);
      }
      const completedCount = scheduleSuggestion.courses.length;
      setScheduleSuggestion(null);
      setCourseGroupSelections((current) => {
        const next = { ...current };
        scheduleSuggestion.courses.forEach((item) => delete next[item.course.courseOfferingId]);
        return next;
      });
      setCoursesRetry((retry) => retry + 1);
      let description = `${completedCount} suggested course${completedCount === 1 ? "" : "s"} added to the draft.`;
      try {
        if (onCourseAdded) await onCourseAdded();
      } catch {
        description += " Reload the student's details to see the latest timetable.";
      }
      operationToast.success({ title: "Schedule suggestion applied", description });
    } catch (error) {
      const failure = getApiErrorMessage(error, "The next suggested course could not be added.");
      const totalCount = scheduleSuggestion.courses.length;
      const text = appliedCount
        ? `Added ${appliedCount} of ${totalCount} suggested courses before stopping. ${failure}`
        : `No suggested courses were added. ${failure}`;
      setScheduleSuggestion(null);
      setAdditionFeedback({ academicTermId: selectedTermId, type: "error", text });
      setCourseGroupSelections((current) => {
        const next = { ...current };
        appliedItems.forEach((item) => delete next[item.course.courseOfferingId]);
        return next;
      });
      setCoursesRetry((retry) => retry + 1);
      try { if (onCourseAdded) await onCourseAdded(); } catch { /* the retry refresh remains available */ }
      operationToast.error({ title: "Schedule suggestion stopped", description: text });
    } finally {
      courseMutationRef.current = false;
      setApplyingScheduleSuggestion(false);
    }
  };

  // Requirement 63: the Advisor or Coordinator selects each mandatory course
  // (with its groups) before other courses; nothing is added automatically.
  const handleAddCourse = async (course, { mandatory = false, groupsOverride } = {}) => {
    if (courseMutationRef.current || courseMutationBusy) return;
    const blockedReason = courseAdditionBlockReason(course, {
      mandatory,
      groups: groupsOverride || courseGroupSelections[course.courseOfferingId],
    });
    if (blockedReason) {
      operationToast.error({ key: `draft-course-blocked-${studentId}-${course.courseOfferingId || course.courseId}`, title: "Course cannot be added", description: blockedReason });
      return;
    }
    // React state updates render after the current event. Hold an immediate
    // guard through the details refresh so repeated activations cannot race.
    courseMutationRef.current = true;
    setAddingCourse(course.courseOfferingId);
    setAdditionFeedback(null);
    try {
      const addCourse = mandatory ? addAdvisingDraftMandatoryCourse : addAdvisingDraftCourse;
      // Requirement 76: the chosen groups are sent with the course so the server
      // saves both together; a clash or full group leaves the draft unchanged.
      const selectedGroups = groupsOverride || courseGroupSelections[course.courseOfferingId] || {};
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
      operationToast.success({ title: `${course.code} added to draft`, description: text });
    } catch (error) {
      const text = getApiErrorMessage(error, "Unable to add the course to the draft schedule.");
      const canResolve = error.response?.status === 409 && /clash|overlap/i.test(text);
      setAdditionFeedback({ academicTermId: selectedTermId, courseOfferingId: course.courseOfferingId,
        canResolve, text, type: "error" });
      // A version conflict may come from another staff member's edit. Load
      // the current draft before offering another attempt.
      if (error.response?.status === 409 && !canResolve) setCoursesRetry((retry) => retry + 1);
    } finally {
      courseMutationRef.current = false;
      setAddingCourse("");
    }
  };

  const handleResolveCourseClash = async (course, { mandatory = false } = {}) => {
    const assignment = currentClashResolution?.assignment;
    if (courseMutationRef.current || courseMutationBusy || !assignment) return;
    setResolvingClashCourseId(course.courseOfferingId);
    setCourseGroupSelections((current) => ({ ...current, [course.courseOfferingId]: assignment }));
    try {
      await handleAddCourse(course, { mandatory, groupsOverride: assignment });
    } finally {
      setResolvingClashCourseId(null);
    }
  };

  const renderCourseCard = (course, { mandatory = false } = {}) => {
    const mandatoryReasons = Array.isArray(course.reasons) ? course.reasons : [];
    const isMandatory = mandatory || course.isMandatory === true || mandatoryReasons.some((reason) =>
      reason === "FAILED" || reason === "UNATTENDED");
    const inDraft = selectedCourseIds.has(course.courseId);
    const slotsOpen = selectedSlotsOfferingId === course.courseOfferingId;
    const blockedMessage = courseAdditionBlockReason(course, { mandatory: isMandatory });
    const canChooseGroups = Boolean(course.courseOfferingId && !courseMutationBusy);
    const canAdd = !inDraft && !courseMutationBusy && !blockedMessage;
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
        title={showCourseTooltips ? `${course.name} · ${formatHours(course.creditHours)} credit hours${course.courseType ? ` · ${COURSE_TYPE_LABELS[course.courseType] || course.courseType}` : ""}` : undefined}
      >
        <div className="advising-course-card-content">
          {isMandatory ? <span className="advising-course-card-tag">{mandatoryTag}</span> : null}
          <h3>{course.code}</h3>
          <span className="advising-course-card-hint">{course.name}</span>
          <div className={showCourseTooltips ? "advising-course-card-tooltip" : "visually-hidden"} id={`course-card-details-${course.courseId}`} role={showCourseTooltips ? "tooltip" : undefined}>
            <span>{formatHours(course.creditHours)} credit hours</span>
            {course.courseType ? <span>{COURSE_TYPE_LABELS[course.courseType] || course.courseType}</span> : null}
            {course.semester ? <span>Semester {course.semester}</span> : null}
          </div>
        </div>
        <div className="advising-course-card-actions">
          {course.courseOfferingId ? (
            <button className="secondary-button" type="button" aria-expanded={slotsOpen}
              aria-describedby={`course-card-details-${course.courseId}`}
              aria-label={`${!canEditCourseGroups ? "View" : slotsOpen ? "Close" : "Choose"} course groups for ${course.name}`}
              disabled={!canChooseGroups}
              title={showCourseTooltips && !canChooseGroups && !inDraft ? blockedMessage : undefined}
              onClick={() => toggleCourseSlots(course)}>
              {!canEditCourseGroups ? "View groups" : slotsOpen ? "Close groups" : inDraft ? "Edit groups" : "Choose groups"}
            </button>
          ) : null}
          {!inDraft && (!isMandatory || course.selectable) && selection?.draft?.status === "DRAFT" ? (
            <button className="primary-button action-text-button" type="button"
              aria-label={`Add ${course.name} to draft`}
              aria-describedby={`course-card-details-${course.courseId}`}
              disabled={courseMutationBusy}
              aria-disabled={!canAdd || undefined}
              onClick={() => handleAddCourse(course, { mandatory: isMandatory })}>
              {addingCourse === course.courseOfferingId ? "Adding..." : "Add to draft"}
            </button>
          ) : null}
        </div>
      </article>
    );
  };

  const renderDraftCourse = (course) => {
    const slotsOpen = selectedSlotsOfferingId === course.courseOfferingId;
    return (
      <li className="advising-draft-course" key={course.courseId}>
        {compactDraftCards ? <span className="advising-draft-credit-badge" aria-label={`${formatHours(course.creditHours)} credit hours`} title={`${formatHours(course.creditHours)} credit hours`}>{formatHours(course.creditHours)}</span> : null}
        <div className="advising-draft-course-main">
          <span><strong>{compactDraftCards ? course.code : course.name}</strong>
            {compactDraftCards ? <span className="advising-draft-course-name">{course.name}</span> : null}
            {compactDraftCards ? course.isMandatory ? <small>Mandatory</small> : null : <small>{formatHours(course.creditHours)} credit hours{course.isMandatory ? " · Mandatory" : ""}</small>}</span>
          <div className="advising-draft-course-actions">
            {course.courseOfferingId ? (
              <button className="secondary-button" type="button" aria-expanded={slotsOpen}
                aria-label={`${!canEditCourseGroups ? "View" : slotsOpen ? "Close" : "Change"} timetable groups for ${course.name}`}
                onClick={() => toggleCourseSlots(course)}>
                {!canEditCourseGroups ? "View groups" : slotsOpen ? "Edit groups" : "Change groups"}
              </button>
            ) : null}
            {!course.isMandatory && selection?.canAddCourses ? (
              <button className="secondary-button action-text-button advising-draft-remove" type="button"
                aria-label={`Remove ${course.name} from draft`}
                disabled={courseMutationBusy || !selection?.canAddCourses}
                onClick={() => handleRemoveCourse(course)}>
                {removingCourse === course.courseId ? "Removing..." : compactDraftCards ? "Delete" : "Remove"}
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
    const explainBlocked = description => operationToast.error({ key: `course-groups-blocked-${studentId}-${course.courseId}`, title: "Course groups cannot be saved", description });
    if (courseMutationRef.current || savingSlotsCourseId) {
      explainBlocked("A schedule update is in progress. Wait for it to finish before saving groups.");
      return;
    }
    const isInDraft = selectedCourseIds.has(course.courseId);
    const canEdit = selection?.draft?.status === "DRAFT" && selection.canAddCourses;
    if (!isInDraft || !canEdit) {
      setSelectedSlotsCourse(null);
      return;
    }

    const slotData = currentSlotsView?.data;
    const chosen = courseGroupSelections[course.courseOfferingId] || slotData?.assignment || {};
    if (!slotData) {
      explainBlocked(currentSlotsView?.error ? "Available groups could not be loaded. Click Retry available slots, then try again." : "Available groups are still loading. Wait for them to load, then choose your groups.");
      return;
    }
    if (!courseGroupSelectionIsComplete(course, chosen)) {
      const missing = [["lecture", "lectureGroupNumber", "lectureHours"], ["tutorial", "tutorialGroupNumber", "tutorialHours"], ["lab", "labGroupNumber", "labHours"]]
        .filter(([, field, hours]) => Number(slotData.course?.[hours] || 0) > 0 && !chosen[field])
        .map(([label]) => label);
      explainBlocked(missing.length ? `Choose a ${missing.join(" and ")} group before saving your changes.` : "One or more selected groups are unavailable. Choose groups with remaining seats, then try again.");
      return;
    }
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

  const handleBachelorOfferingChange = async (offering, remove = false) => {
    if (courseMutationRef.current || courseMutationBusy || !selection?.canAddCourses || selection.draft?.status !== "DRAFT" || !selection.draft.version) return false;
    if (!remove && selectedBachelorOffering) return false;
    courseMutationRef.current = true;
    setBusyBachelorOfferingId(offering.offeringId);
    setAdditionFeedback(null);
    try {
      const response = remove
        ? await removeAdvisingBachelorOffering(studentId, selectedTermId, selection.draft.version)
        : await addAdvisingBachelorOffering(studentId, selectedTermId, offering.offeringId, selection.draft.version);
      setSelectedBachelorOfferingId(null);
      setCoursesRetry(retry => retry + 1);
      setScheduleRetry(retry => retry + 1);
      try {
        if (onCourseAdded) await onCourseAdded();
        operationToast.success({ title: remove ? "Bachelor offering removed" : "Bachelor offering added", description: response.data.message });
      } catch {
        operationToast.warning({ title: "Project saved; refresh needed", description: "Reload the draft to see its latest state." });
      }
      return true;
    } catch (error) {
      const text = getApiErrorMessage(error, remove ? "Unable to remove the bachelor project from the draft schedule." : "Unable to add the bachelor project to the draft schedule.");
      setAdditionFeedback({ academicTermId: selectedTermId, type: "error", text });
      operationToast.error({ title: "Bachelor project could not be updated", description: text });
      if (error.response?.status === 409) {
        setCoursesRetry(retry => retry + 1);
        setScheduleRetry(retry => retry + 1);
      }
      return false;
    } finally {
      courseMutationRef.current = false;
      setBusyBachelorOfferingId("");
    }
  };
  // Clearing needs an open draft during the advising period; the server
  // rechecks the status, deadline and version before removing anything.
  const clearDraftReason = loadingCourses
    ? "Checking the draft and the advising deadline..."
    : !data
      ? "The draft could not be loaded. Retry loading the courses."
      : !selection?.draft
        ? "There is no draft to clear for this term."
        : displayMessage(data.clearDraft?.message, data.clearDraft ? "" : "Only an open draft can be cleared.");
  const canClearDraft = !clearDraftReason && !courseMutationBusy;
  const handleClearDraft = async () => {
    if (courseMutationRef.current || !canClearDraft || !selection?.draft?.version) return;
    courseMutationRef.current = true;
    setClearingDraft(true);
    setAdditionFeedback(null);
    try {
      const response = await clearAdvisingDraft(studentId, selectedTermId, selection.draft.version);
      setClearDialogOpen(false);
      setSelectedSlotsCourse(null);
      setSelectedBachelorOfferingId(null);
      setCourseGroupSelections({});
      setPickerStep("bachelor");
      setCoursesRetry(retry => retry + 1);
      setSlotsRetry(retry => retry + 1);
      setScheduleRetry(retry => retry + 1);
      let description = "Add the mandatory courses again first, or add the bachelor project to the empty draft.";
      try {
        if (onCourseAdded) await onCourseAdded();
      } catch {
        description += " Reload the student's details to see the latest state.";
      }
      operationToast.success({ key: `draft-cleared-${studentId}`, title: response.data.message || "Draft cleared", description });
    } catch (error) {
      const text = getApiErrorMessage(error, "Unable to clear the draft schedule.");
      setClearDialogOpen(false);
      setAdditionFeedback({ academicTermId: selectedTermId, type: "error", text });
      operationToast.error({ key: `draft-cleared-${studentId}`, title: "Draft could not be cleared", description: text });
      if (error.response?.status === 409) {
        setCoursesRetry(retry => retry + 1);
        setScheduleRetry(retry => retry + 1);
      }
    } finally {
      courseMutationRef.current = false;
      setClearingDraft(false);
    }
  };
  const openBachelorOffering = offeringId => {
    setAdditionFeedback(null);
    setSelectedBachelorOfferingId(offeringId);
  };
  const bachelorDraftCard = selectedBachelorOffering ? <li className="advising-draft-course bachelor-draft-course" key={selectedBachelorOffering.offeringId}>
    {compactDraftCards && Number.isFinite(creditHours?.reservedForBachelor) ? <span className="advising-draft-credit-badge" aria-label={`${creditHours.reservedForBachelor} credit hours reserved for bachelor project`}>{formatHours(creditHours.reservedForBachelor)}</span> : null}
    <div className="advising-draft-course-main">
      <span><strong>{selectedBachelorOffering.code}</strong><span className="advising-draft-course-name">{selectedBachelorOffering.title}</span></span>
      <div className="advising-draft-course-actions">
        <button type="button" className="secondary-button" aria-label={`View details for ${selectedBachelorOffering.code} in draft`} onClick={() => openBachelorOffering(selectedBachelorOffering.offeringId)}>Details</button>
        {selection?.canAddCourses ? <button type="button" className="secondary-button action-text-button advising-draft-remove" aria-label={`Remove ${selectedBachelorOffering.code} from draft`} disabled={courseMutationBusy}
          onClick={() => handleBachelorOfferingChange(selectedBachelorOffering, true)}>{busyBachelorOfferingId === selectedBachelorOffering.offeringId ? "Removing..." : "Delete"}</button> : null}
      </div>
    </div>
  </li> : null;

  const academicTermControl = !termsReady ? <SkeletonLine className="advising-course-term student-skeleton-input" width="190px" /> : terms.length > 0 ? (
    <label className="year-select advising-course-term">
      {showDraftHeading ? <span>Academic term</span> : null}
      <select aria-label="Academic term" title={showDraftHeading ? undefined : "Academic term"} value={selectedTermId} onChange={(event) => {
        setSelectedTerm(event.target.value);
        setPickerStep("bachelor");
        setSelectedSlotsCourse(null);
        setSelectedBachelorOfferingId(null);
        setSlotsViews({});
        setSlotsRetry(0);
        setCourseGroupSelections({});
        setCoursesRetry((retry) => retry + 1);
      }} disabled={courseMutationBusy}>
        {terms.map((term) => <option key={term._id} value={term._id}>{termLabel(term)}</option>)}
      </select>
    </label>
  ) : null;

  return (
    <>
      <section className="advising-draft-workspace" aria-label="Draft schedule and eligible courses">
        <section className="admin-panel advising-draft-schedule-panel" aria-labelledby={showDraftHeading ? "advising-draft-schedule-heading" : undefined} aria-label={showDraftHeading ? undefined : "Draft schedule"}>
          {showDraftHeading || (!draftSchedule && canCreateDraft) ? <div className="panel-header advising-draft-panel-heading">
            {showDraftHeading ? <div>
              <h2 className="panel-title" id="advising-draft-schedule-heading">Draft schedule</h2>
              <p className="section-meta">{academicTerm ? termLabel(academicTerm) : "Current academic term"}</p>
            </div> : null}
            <div className="advising-draft-header-actions">
              {showDraftHeading && scheduleData?.status ? <span className={`status-badge workflow-${scheduleData.status.toLowerCase()}`}>
                {({ DRAFT: "Draft", READY_FOR_STUDENT_REVIEW: "Ready for student review", PROCESSED: "Processed" })[scheduleData.status] || scheduleData.status}
              </span> : null}
              {!draftSchedule && canCreateDraft ? (
                <button className="primary-button" type="button" onClick={onCreateDraft} disabled={creatingDraft}>
                  {creatingDraft ? "Creating draft..." : "Create draft schedule"}
                </button>
              ) : null}
              {showScheduleLink && draftSchedule && ["DRAFT", "READY_FOR_STUDENT_REVIEW", "PROCESSED"].includes(draftSchedule.status) ? (
                <Link className="secondary-button" to={`/advising/students/${encodeURIComponent(studentId)}/schedule`}>Open schedule</Link>
              ) : null}
            </div>
          </div> : null}
          {draftFeedback?.text ? (
            <p className={`feedback feedback-${draftFeedback.type}`} role={draftFeedback.type === "error" ? "alert" : "status"}>
              {draftFeedback.text}
            </p>
          ) : null}
          {currentSchedule?.error ? (
            <div className="eligible-courses-error" role="alert">
              <p>{currentSchedule.error}</p>
              <button className="secondary-button action-text-button" type="button" onClick={() => setScheduleRetry((retry) => retry + 1)}>Retry timetable</button>
            </div>
          ) : null}
          {!currentSchedule || (!termsReady && scheduleData) ? <>
            {showDraftHeading && <p className="advising-draft-instruction"><SkeletonLine width="88%" /><SkeletonLine width="62%" /></p>}
            <div className="advising-draft-timetable"><ContentSkeleton variant="timetable" label="Loading the draft timetable..." /></div>
          </> : null}
          {currentSchedule && termsReady && scheduleMatchesSelectedTerm ? (
            <>
              {showDraftHeading ? <p className="advising-draft-instruction">
                Add the mandatory courses first: choose groups for each one, then add it to the draft. Other courses can be added once every mandatory course is in the draft.
              </p> : null}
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
          {currentSchedule && termsReady && !scheduleMatchesSelectedTerm && !currentSchedule.error ? (
            <p className="admin-hint">The timetable preview is for the active term. Select that term in the course panel to add courses from this schedule.</p>
          ) : null}
          <div className="advising-draft-roster">
            <div className="panel-header">
              <h3 className="panel-title">{isFinalizedSchedule ? "Courses in schedule" : "Courses in draft"}</h3>
              <div className="advising-draft-roster-actions">
                <span className="section-meta">{loadingCourses ? <SkeletonLine width="65px" /> : <>{draftItemCount} course{draftItemCount === 1 ? "" : "s"}</>}</span>
                <button className="secondary-button action-text-button advising-draft-clear" type="button"
                  disabled={!canClearDraft} aria-describedby={clearDraftReason ? `advising-draft-clear-reason-${studentId}` : undefined}
                  onClick={() => setClearDialogOpen(true)}>
                  {clearingDraft ? "Clearing..." : "Clear draft"}
                </button>
              </div>
            </div>
            {clearDraftReason ? <p className="advising-draft-clear-reason" id={`advising-draft-clear-reason-${studentId}`}>{loadingCourses ? <SkeletonLine width="180px" /> : clearDraftReason}</p> : null}
            {loadingCourses ? <ul className="advising-draft-course-list" aria-hidden="true">
              {[0, 1].map(index => <li className="advising-draft-course" key={index}>
                {compactDraftCards && <span className="advising-draft-credit-badge"><SkeletonLine width="12px" /></span>}
                <div className="advising-draft-course-main">
                  <span><strong><SkeletonLine width="85px" /></strong><span className="advising-draft-course-name"><SkeletonLine width="110px" /></span></span>
                  <div className="advising-draft-course-actions"><SkeletonLine width="88px" /></div>
                </div>
              </li>)}
            </ul> : draftItemCount ? (
              <ul className="advising-draft-course-list">{bachelorDraftCard}{selectedCourses.map(renderDraftCourse)}</ul>
            ) : (
              <p className="admin-hint">{isFinalizedSchedule ? "No courses are in this schedule." : "No courses have been added to this draft yet."}</p>
            )}
          </div>
        </section>
        <ConfirmDialog isOpen={clearDialogOpen} title="Clear the draft schedule?"
          description={`This removes every course, assigned group and the bachelor project from the draft. Mandatory courses must be added again first.${data?.bachelorProject?.selected && !data.bachelorProject.selected.takenThisTerm ? " The bachelor project planned for a later term is kept." : ""}`}
          confirmLabel="Clear draft" busyLabel="Clearing..." busy={clearingDraft}
          onConfirm={handleClearDraft} onCancel={() => { if (!clearingDraft) setClearDialogOpen(false); }} />
        {scheduleSuggestion ? <ScheduleSuggestionDialog suggestion={scheduleSuggestion}
          applying={applyingScheduleSuggestion}
          onApply={handleApplyScheduleSuggestion} onClose={() => setScheduleSuggestion(null)} /> : null}

        <section className="admin-panel advising-course-picker" aria-labelledby="eligible-courses-heading">
          {selection?.message ? <p className="advising-course-picker-notice" role="status">{selection.message}</p> : null}
          <div className="panel-header advising-draft-panel-heading">
            {hasBachelorProject ? <>
              {academicTermControl}
              <h2 className="visually-hidden" id="eligible-courses-heading">Bachelor project and courses</h2>
              <nav className="draft-picker-step-navigation" aria-label="Draft selection steps">
                <ol className="draft-picker-step-list" data-active-step={pickerStep}>
                  {[["bachelor", "Bachelor"], ["courses", "Courses"]].map(([step, label], index) => <li key={step} className={index === 0 || pickerStep === "courses" ? "is-reached" : undefined}>
                    <button type="button" className="draft-picker-step-button" aria-label={label}
                      aria-current={pickerStep === step ? "step" : undefined} aria-controls={`draft-picker-${step}-${studentId}`}
                      disabled={courseMutationBusy} onClick={() => setPickerStep(step)}>
                      <span className="draft-picker-step-circle" aria-hidden="true">{index + 1}</span>
                      <span>{label}</span>
                    </button>
                  </li>)}
                </ol>
              </nav>
            </> : <div>
              <h2 className="panel-title" id="eligible-courses-heading">Courses to add</h2>
              {data?.academicTerm ? <p className="section-meta">{termLabel(data.academicTerm)} · {data.count} eligible course{data.count === 1 ? "" : "s"}</p> : loadingCourses ? <p className="section-meta"><SkeletonLine width="150px" /></p> : null}
            </div>}
            {!hasBachelorProject ? academicTermControl : null}
          </div>
          {showPickerIntro && canEditCourseGroups && (!hasBachelorProject || pickerStep === "courses") ? <p className="advising-course-picker-intro">Choose available lecture, tutorial and lab groups in a course card first, then add the course to the draft.</p> : null}
          {canEditCourseGroups && scheduleSuggestionCandidates.length > 0 && (!hasBachelorProject || pickerStep === "courses") ? (
            <div className="advising-schedule-suggestion-toolbar">
              <p>Build a clash-free timetable from eligible courses, then review the proposed groups before adding them.</p>
              <button className="secondary-button action-text-button" type="button"
                onClick={handleBuildScheduleSuggestion}
                disabled={courseMutationBusy || !creditHoursAvailable}
                aria-busy={buildingScheduleSuggestion || undefined}>
                {buildingScheduleSuggestion ? <><span className="advising-inline-spinner" aria-hidden="true" />Building suggestion…</> : "Suggest schedule"}
              </button>
            </div>
          ) : null}
          {termsMessage ? (
            <div className="eligible-courses-error" role="alert">
              <p>{termsMessage}</p>
              <button className="secondary-button action-text-button" type="button" onClick={() => setTermsRetry((retry) => retry + 1)}>Retry academic terms</button>
            </div>
          ) : null}
          {termsReady && !termsMessage && terms.length === 0 ? <p className="admin-hint">No academic terms are available to check course eligibility.</p> : null}
          {loadingCourses ? <ContentSkeleton variant="eligible-courses" label="Loading eligible courses...">
            <dl className="advising-course-picker-totals">
              {["Selected", "Allowed", "Extra", "Remaining"].map(label => <div key={label}><dt>{label}</dt><dd><SkeletonLine width="35px" /></dd></div>)}
            </dl>
            <div className="advising-course-group">
              <h3>Other eligible courses</h3>
              <div className="advising-course-card-list">
                {[0, 1, 2].map(index => <article className="advising-course-card" key={index}>
                  <div className="advising-course-card-content"><h3><SkeletonLine width="90px" /></h3><SkeletonLine width="75%" /></div>
                  <div className="advising-course-card-actions"><SkeletonLine width="105px" className="draft-action-skeleton" /></div>
                </article>)}
              </div>
            </div>
          </ContentSkeleton> : null}
          {currentCourses?.message ? (
            <div className="eligible-courses-error" role="alert">
              <p>{currentCourses.message}</p>
              <button className="secondary-button action-text-button" type="button" onClick={retryEligibleCourses}>Retry eligible courses</button>
            </div>
          ) : null}
          {feedback ? <p className="eligible-courses-error" role="alert">{feedback.text}</p> : null}
          {data ? (
            <>
              {hasBachelorProject ? (
                <div className="bachelor-offering-picker draft-picker-step-panel" id={`draft-picker-bachelor-${studentId}`} hidden={pickerStep !== "bachelor"} role="group" aria-label="Bachelor project offerings">
                  <BachelorOfferingChoices offerings={bachelorOfferings} selectedDraftOffering={selectedBachelorOffering} selectedOfferingId={selectedBachelorOfferingId}
                    onSelectOffering={openBachelorOffering} onCloseDetails={() => setSelectedBachelorOfferingId(null)} busyId={busyBachelorOfferingId}
                    canChange={selection?.canAddCourses} disabled={courseMutationBusy || creatingDraft || loadingCourses} feedback={feedback}
                    onAdd={offering => handleBachelorOfferingChange(offering)} onRemove={offering => handleBachelorOfferingChange(offering, true)} />
                </div>
              ) : null}
              <div className="draft-picker-step-panel" id={`draft-picker-courses-${studentId}`} hidden={hasBachelorProject && pickerStep !== "courses"}>
              {creditHoursAvailable ? (
                <dl className="advising-course-picker-totals" aria-label="Credit hour totals">
                  <div><dt>Selected</dt><dd>{formatHours(creditHours.selected)}</dd></div>
                  <div><dt>Allowed</dt><dd>{formatHours(creditHours.allowed)}</dd></div>
                  <div><dt>Extra</dt><dd>{formatHours(creditHours.extra)}</dd></div>
                  <div><dt>Remaining</dt><dd>{formatHours(creditHours.remaining)}</dd></div>
                </dl>
              ) : <p className="eligible-courses-error" role="alert">{displayMessage(creditHoursMatch ? creditHours.message : null, CREDIT_HOURS_UNAVAILABLE_MESSAGE)}</p>}
              {availableMandatoryCourses.length > 0 ? (
                <div className="advising-course-group">
                  <h3>Mandatory courses</h3>
                  {mandatoryPending && selection?.canAddCourses ? <p className="admin-hint">Add these courses before other courses.</p> : null}
                  <div className="advising-course-card-list">
                    {availableMandatoryCourses.map((course) => renderCourseCard(course, { mandatory: true }))}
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
              </div>
            </>
          ) : null}
        </section>
      </section>

      {canRequestExtraHours && extraHoursInModal ? <AdvisorExtraHoursModal open={extraHoursModalOpen} onClose={onCloseExtraHoursModal}>
        {loadingCourses ? <ContentSkeleton variant="extra-hours-form" label="Loading extra-hours request data…">
          <div className="extra-hours-request">
            <div className="panel-header"><h3 className="panel-title">Request extra credit hours</h3></div>
            <p className="advisor-extra-intro">Select the courses that need additional credit hours.</p>
            <dl className="advisor-extra-allowance">
              {["Current load", "Standard allowance", "Maximum load"].map(label => <div key={label}><dt>{label}</dt><dd><SkeletonLine width="50px" /></dd></div>)}
            </dl>
            <div className="advisor-extra-policy"><SkeletonLine width="90%" /></div>
            <div className="advisor-extra-section-heading"><h4>Courses to request</h4><SkeletonLine width="65px" /></div>
            <div className="extra-hours-course-list">
              {[0, 1].map(row => <div className="extra-hours-course" key={row}>
                <SkeletonLine width="16px" /><SkeletonLine width="65%" /><SkeletonLine width="55px" /><SkeletonLine width="70px" />
              </div>)}
            </div>
          </div>
        </ContentSkeleton> : !data?.extraHours ? <p className="admin-hint">Extra-hours request data is unavailable. Refresh the course list to try again.</p> :
          <ExtraHoursRequestSection key={`${studentId}:${selectedTermId}:${coursesRetry}`} studentId={studentId} selectedTermId={selectedTermId}
            refreshKey={refreshKey} coursesRetry={coursesRetry} setCoursesRetry={setCoursesRetry} data={data} selection={selection}
            onCourseAdded={onCourseAdded} autoScroll={false} organized />}
      </AdvisorExtraHoursModal> : null}
      {(canRequestExtraHours && !extraHoursInModal) || schedulingPreferences ? (
        <div className={`advising-draft-followup${canRequestExtraHours && !extraHoursInModal ? "" : " preferences-only"}`}>
          {canRequestExtraHours && !extraHoursInModal ? (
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
          canEdit={canEditCourseGroups}
          isInDraft={selectedCourseIds.has(selectedSlotsCourse.courseId)}
          saving={savingSlotsCourseId === selectedSlotsCourse.courseId}
          doneDisabled={Boolean(selectedCourseIds.has(selectedSlotsCourse.courseId) && selection?.draft?.status === "DRAFT" &&
            selection.canAddCourses && (!currentSlotsView?.data || !courseGroupSelectionIsComplete(selectedSlotsCourse)))}
          feedback={feedback}
          resolutionPending={loadingSlots || checkingClashResolution}
          resolvingClash={resolvingClashCourseId === selectedSlotsCourse.courseOfferingId}
          resolutionAvailable={Boolean(currentClashResolution?.assignment)}
          resolutionMessage={clashResolutionMessage}
          resolveClash={() => handleResolveCourseClash(selectedSlotsCourse, {
            mandatory: mandatoryCourses.some((course) => course.courseId === selectedSlotsCourse.courseId),
          })}
          onDone={handleCourseSlotsDone}
          onClose={() => setSelectedSlotsCourse(null)}>
          <AdvisingCourseSlotsPanel
            key={`${selectedSlotsCourse.courseOfferingId}:${coursesRetry}:${slotsRetry}:${currentSlotsView?.data?.draftVersion ?? "loading"}`}
            course={selectedSlotsCourse} view={currentSlotsView} loading={loadingSlots} onRetry={retryCourseSlots}
            canEdit={Boolean(selection?.draft?.status === "DRAFT" && selection.canAddCourses)}
            isInDraft={selectedCourseIds.has(selectedSlotsCourse.courseId)}
            saving={savingSlotsCourseId === selectedSlotsCourse.courseId}
            selectedGroups={courseGroupSelections[selectedSlotsCourse.courseOfferingId]}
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
  autoScroll = true,
  organized = false,
}) {
  const [extraHoursFeedback, setExtraHoursFeedback] = useState(null);
  const [requestingExtraHours, setRequestingExtraHours] = useState(false);
  const extraHours = data?.extraHours;
  const sectionRef = useRef(null);
  const scrolledToRequest = useRef(false);
  useEffect(() => {
    if (autoScroll && extraHours && !scrolledToRequest.current && window.location.hash === "#extra-hours-request-heading") {
      sectionRef.current?.scrollIntoView({ block: "start" });
      scrolledToRequest.current = true;
    }
  }, [autoScroll, extraHours]);

  if (!extraHours) return null;

  return (
    <div ref={sectionRef} className="extra-hours-request" aria-labelledby="extra-hours-request-heading">
      <div className="panel-header">
        <h3 className="panel-title" id="extra-hours-request-heading">Request extra credit hours</h3>
        {extraHours.canRequest && !organized ? (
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
          {organized ? <>
            <p className="advisor-extra-intro">Select the courses that need additional credit hours.</p>
            <dl className="advisor-extra-allowance">
              <div><dt>Current load</dt><dd>{extraHours.currentCreditHours ?? 0}<span> hours</span></dd></div>
              <div><dt>Standard allowance</dt><dd>{extraHours.standardCreditHourAllowance ?? 0}<span> hours</span></dd></div>
              <div><dt>Maximum load</dt><dd>{extraHours.maximumCreditHours ?? 0}<span> hours</span></dd></div>
            </dl>
            <div className="advisor-extra-policy">
              <p>{extraHours.bachelorProject ? "The bachelor project uses the standard allowance. You may request up to two core and two humanities courses." : extraHours.graduatingWithinOneYear ? "Your accepted graduation plan ends within the next 12 months." : "You may request up to three hours above the standard allowance."}</p>
              <div><span>Per extra hour</span><span>New course <strong>EGP 800</strong></span><span>Repeated course <strong>EGP 1,000</strong></span></div>
            </div>
          </> : extraHours.bachelorProject ? (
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
              organized={organized}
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
  organized = false,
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
          {organized ? <div className="advisor-extra-section-heading"><h4>Courses to request</h4><span>{selectedExtraCourses.length} selected</span></div> : null}
          <div className="extra-hours-course-list">
            {extraOptions.map((course) => (
              <label className="extra-hours-course" key={course.courseId}>
                <input type="checkbox" checked={selectedExtraCourseIds.includes(course.courseId)}
                  disabled={requestingExtraHours}
                  onChange={(event) => handleExtraCourseSelection(course.courseId, event.target.checked)} />
                {organized ? <span className="advisor-extra-course-name"><strong>{course.code}</strong><span>{course.name}</span></span> : <span><strong>{course.code}</strong> · {course.name}</span>}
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
              {organized ? <>
                <h4>Request summary</h4>
                <dl className="advisor-extra-request-totals">
                  <div><dt>Extra hours</dt><dd>{estimatedRequestedHours}</dd></div>
                  <div><dt>Resulting load</dt><dd>{projectedExtraHours}<span> / {estimatedAllowedHours} hours</span></dd></div>
                  <div><dt>Estimated cost</dt><dd><span>EGP </span>{estimatedCost.toLocaleString()}</dd></div>
                </dl>
                <ol className="advisor-extra-allocations">{requestedItems.map(({ course, requestedHours }) => <li key={course.courseId}><strong>{course.code}</strong><span>{requestedHours} extra hour{requestedHours === 1 ? "" : "s"}</span></li>)}</ol>
                <p className="advisor-extra-allocation-note">After approval and settlement, add these courses in the order shown to keep their approved extra-hour allocations.</p>
              </> : <>
              <p>{estimatedRequestedHours} extra hours · estimated cost EGP {estimatedCost.toLocaleString()}</p>
              <p>Resulting load: {projectedExtraHours} / {estimatedAllowedHours} allowed hours</p>
              <p>Add the requested courses in the order listed below so each course keeps its approved extra-hour allocation.</p>
              <ul>
                {requestedItems.map(({ course, requestedHours }) => (
                  <li key={course.courseId}>{course.code}: request {requestedHours} extra hour{requestedHours === 1 ? "" : "s"}</li>
                ))}
              </ul>
              </>}
            </div>
          ) : null}
          {estimatedAllowedHours > (extraHours.maximumCreditHours || 0) ? (
            <p className="eligible-courses-error" role="alert">This selection exceeds the allowed credit-hour limit.</p>
          ) : null}
          {companionMessage ? <p className="eligible-courses-error" role="alert">{companionMessage}</p> : null}
          <button className="primary-button action-text-button" type="button" onClick={handleRequestExtraHours}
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
