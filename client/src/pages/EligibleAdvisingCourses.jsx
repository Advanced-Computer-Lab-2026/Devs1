import { useEffect, useState } from "react";
import {
  addAdvisingDraftCourse,
  getEligibleAdvisingCourses,
  removeAdvisingDraftCourse,
} from "../api/advisingApi";
import { getAcademicTerms } from "../api/academicTermApi";
import { getApiErrorMessage } from "../api/authApi";
import { COURSE_TYPE_LABELS, formatHours, termLabel } from "./advisingFormat";

// Requirement 70: keep course eligibility separate from the existing details
// flow, and discard responses for a previous student, term or details snapshot.
export default function EligibleAdvisingCourses({ studentId, academicTerm, refreshKey, onCourseAdded }) {
  const [termsState, setTermsState] = useState(null);
  const [termsRetry, setTermsRetry] = useState(0);
  const [selectedTerm, setSelectedTerm] = useState("");
  const [coursesState, setCoursesState] = useState(null);
  const [coursesRetry, setCoursesRetry] = useState(0);
  // Requirement 71: preserve the committed selection even if refreshing the
  // parent details fails, and prevent repeated submissions while saving.
  const [addingCourse, setAddingCourse] = useState("");
  const [removingCourse, setRemovingCourse] = useState("");
  const [additionFeedback, setAdditionFeedback] = useState(null);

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
          message: getApiErrorMessage(error, "Unable to load academic terms."),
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

  useEffect(() => {
    if (!selectedTermId) return;
    let cancelled = false;
    const context = { studentId, academicTermId: selectedTermId, refreshKey, retry: coursesRetry };
    getEligibleAdvisingCourses(studentId, selectedTermId)
      .then((response) => {
        if (!cancelled) setCoursesState({ ...context, data: response.data, message: "" });
      })
      .catch((error) => {
        if (!cancelled) setCoursesState({
          ...context,
          data: null,
          message: getApiErrorMessage(error, "Unable to load eligible courses."),
        });
      });
    return () => { cancelled = true; };
  }, [studentId, selectedTermId, refreshKey, coursesRetry]);

  const currentCourses = coursesState?.studentId === studentId &&
    coursesState.academicTermId === selectedTermId &&
    coursesState.refreshKey === refreshKey && coursesState.retry === coursesRetry
    ? coursesState : null;
  const loadingCourses = Boolean(selectedTermId && !currentCourses);
  const data = currentCourses?.data;
  const termsMessage = termsReady ? termsState.message : "";
  const selection = data?.selection;
  const feedback = additionFeedback?.academicTermId === selectedTermId ? additionFeedback : null;
  const selectedCourses = data?.selectedCourses || [];
  const displayedCourses = [...(data?.courses || [])];
  for (const selectedCourse of selectedCourses) {
    if (!displayedCourses.some((course) => course.courseId === selectedCourse.courseId)) {
      displayedCourses.push({ ...selectedCourse, semester: null });
    }
  }

  const handleAddCourse = async (course) => {
    if (addingCourse || removingCourse || !selection?.canAddCourses) return;
    setAddingCourse(course.courseOfferingId);
    setAdditionFeedback(null);
    try {
      const response = await addAdvisingDraftCourse(studentId, selectedTermId, course.courseOfferingId, selection.draft.version);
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
              code: course.code,
              name: course.name,
              courseType: course.courseType,
              creditHours: course.creditHours,
              isMandatory: false,
            }],
            selection: { ...current.data.selection, draft: response.data.draft },
          },
        };
      });
      let text = response.data.message;
      try {
        if (onCourseAdded) await onCourseAdded();
      } catch {
        text += " Reload the student's details to see the latest state.";
      }
      setAdditionFeedback({ academicTermId: selectedTermId, text, type: "success" });
    } catch (error) {
      setAdditionFeedback({ academicTermId: selectedTermId,
        text: getApiErrorMessage(error, "Unable to add the course to the draft schedule."), type: "error" });
      // A version conflict may come from another staff member's edit. Load
      // the current draft before offering another attempt.
      if (error.response?.status === 409) setCoursesRetry((retry) => retry + 1);
    } finally {
      setAddingCourse("");
    }
  };

  const handleRemoveCourse = async (course) => {
    if (addingCourse || removingCourse || !selection?.canAddCourses || course.isMandatory) return;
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
          },
        };
      });
      let text = response.data.message;
      try {
        if (onCourseAdded) await onCourseAdded();
      } catch {
        text += " Reload the student's details to see the latest state.";
      }
      setAdditionFeedback({ academicTermId: selectedTermId, text, type: "success" });
    } catch (error) {
      setAdditionFeedback({ academicTermId: selectedTermId,
        text: getApiErrorMessage(error, "Unable to remove the course from the draft schedule."), type: "error" });
      if (error.response?.status === 409) setCoursesRetry((retry) => retry + 1);
    } finally {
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
            <select value={selectedTermId} onChange={(event) => setSelectedTerm(event.target.value)}
              disabled={Boolean(addingCourse || removingCourse)}>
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
        Mandatory courses are shown separately above.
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
          {/* Requirement 71: course selection does not assign timetable slots. */}
          {selection?.message ? <p className="admin-hint">{selection.message}</p> : null}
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
                </tr>
              </thead>
              <tbody>
                {displayedCourses.map((course) => (
                  <tr key={course.courseOfferingId || course.courseId}>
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
                              disabled={Boolean(addingCourse || removingCourse) || !selection.canAddCourses}
                              onClick={() => handleRemoveCourse(course)}>
                              {removingCourse === course.courseId ? "Removing course..." : "Remove from draft"}
                            </button>
                          )
                        ) : (
                          <button className="secondary-button" type="button"
                            aria-label={`Add ${course.code} to draft`}
                            disabled={Boolean(addingCourse || removingCourse) || !selection.canAddCourses}
                            onClick={() => handleAddCourse(course)}>
                            {addingCourse === course.courseOfferingId ? "Adding course..." : "Add to draft"}
                          </button>
                        )}
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      ) : null}
    </section>
  );
}
