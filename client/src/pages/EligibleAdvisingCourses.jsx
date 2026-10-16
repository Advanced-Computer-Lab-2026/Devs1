import { useEffect, useState } from "react";
import { getEligibleAdvisingCourses } from "../api/advisingApi";
import { getAcademicTerms } from "../api/academicTermApi";
import { getApiErrorMessage } from "../api/authApi";
import { COURSE_TYPE_LABELS, formatHours, termLabel } from "./advisingFormat";

// Requirement 70: keep course eligibility separate from the existing details
// flow, and discard responses for a previous student, term or details snapshot.
export default function EligibleAdvisingCourses({ studentId, academicTerm, refreshKey }) {
  const [termsState, setTermsState] = useState(null);
  const [termsRetry, setTermsRetry] = useState(0);
  const [selectedTerm, setSelectedTerm] = useState("");
  const [coursesState, setCoursesState] = useState(null);
  const [coursesRetry, setCoursesRetry] = useState(0);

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

  return (
    <section className="admin-panel" aria-labelledby="eligible-courses-heading">
      <div className="panel-header">
        <h2 className="panel-title" id="eligible-courses-heading">Other eligible courses</h2>
        {terms.length > 0 ? (
          <label className="year-select">
            <span>Academic term</span>
            <select value={selectedTermId} onChange={(event) => setSelectedTerm(event.target.value)}>
              {terms.map((term) => (
                <option key={term._id} value={term._id}>{termLabel(term)}</option>
              ))}
            </select>
          </label>
        ) : null}
      </div>
      <p className="detail-note eligible-courses-intro">
        Courses follow the student's recorded semester progression, completed prerequisites and published
        offerings for the selected term. Mandatory courses are shown separately above.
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
      {data ? (
        <>
          <p className="section-meta eligible-courses-summary">
            {termLabel(data.academicTerm)} · {data.count} eligible course{data.count === 1 ? "" : "s"}
          </p>
          {data.courses.length === 0 ? (
            <p className="admin-hint">No other eligible courses are available for this student in the selected term.</p>
          ) : (
            <table className="group-table eligible-courses-table">
              <caption className="visually-hidden">Other eligible courses for {termLabel(data.academicTerm)}</caption>
              <thead>
                <tr>
                  <th scope="col">Course</th>
                  <th scope="col">Type</th>
                  <th scope="col" className="num">Semester</th>
                  <th scope="col" className="num">Hours</th>
                </tr>
              </thead>
              <tbody>
                {data.courses.map((course) => (
                  <tr key={course.courseOfferingId}>
                    <td>
                      <span className="mono">{course.code}</span>
                      <span className="cell-secondary">{course.name}</span>
                    </td>
                    <td>{COURSE_TYPE_LABELS[course.courseType] || course.courseType}</td>
                    <td className="num">{course.semester ?? "—"}</td>
                    <td className="num">{formatHours(course.creditHours)}</td>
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
