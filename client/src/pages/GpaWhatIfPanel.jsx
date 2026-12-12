import { useCallback, useEffect, useRef, useState } from "react";
import { getApiErrorMessage } from "../api/authApi";
import { simulateGpaWhatIf } from "../api/advisingApi";
import { formatHours } from "./advisingFormat";
import "./gpaWhatIf.css";

const STANDING_LABELS = {
  PROBATION: { label: "On probation", className: "gpa-what-if-standing-probation" },
  GOOD_ACADEMIC_STANDING: { label: "Good standing", className: "gpa-what-if-standing-good" },
};
const SOURCE_LABELS = { CURRENT: "In progress", RETAKE: "Retake", NEW: "New" };

const formatGpa = (gpa) => (gpa === null || gpa === undefined ? "—" : gpa.toFixed(2));
const worstGradeLabel = (grade) => {
  if (grade === "PENDING") return "Set other grades";
  if (grade === "ANY") return "Any grade";
  if (grade === null) return "Not reachable";
  return `${grade} or better`;
};

function Standing({ value }) {
  const standing = STANDING_LABELS[value];
  return standing ? <span className={standing.className}>{standing.label}</span> : null;
}

// Extra feature: GPA what-if simulator. Lets a student, or an Advisor or
// Coordinator viewing them, plan grades for in-progress courses and see the
// projected GPA and the worst grade per course that keeps good standing.
// Nothing is saved; every projection is calculated by the server.
export default function GpaWhatIfPanel({ studentId, hidden = false }) {
  const [result, setResult] = useState(null);
  const [grades, setGrades] = useState({});
  const [loading, setLoading] = useState(true);
  const [simulating, setSimulating] = useState(false);
  const [message, setMessage] = useState("");
  const requestRef = useRef(0);

  const run = useCallback(async (plannedGrades) => {
    const requestId = ++requestRef.current;
    setSimulating(true);
    setMessage("");
    const hypotheticals = Object.entries(plannedGrades)
      .filter(([, grade]) => grade)
      .map(([courseId, grade]) => ({ courseId, grade }));
    try {
      const response = await simulateGpaWhatIf(studentId, hypotheticals);
      if (requestId === requestRef.current) setResult(response.data);
    } catch (error) {
      if (requestId === requestRef.current) setMessage(getApiErrorMessage(error, "Unable to simulate the GPA."));
    } finally {
      if (requestId === requestRef.current) {
        setSimulating(false);
        setLoading(false);
      }
    }
  }, [studentId]);

  // First load: no planned grades, so the server returns the courses to plan.
  useEffect(() => {
    const requestId = ++requestRef.current;
    simulateGpaWhatIf(studentId, [])
      .then((response) => {
        if (requestId === requestRef.current) setResult(response.data);
      })
      .catch((error) => {
        if (requestId === requestRef.current) setMessage(getApiErrorMessage(error, "Unable to simulate the GPA."));
      })
      .finally(() => {
        if (requestId === requestRef.current) setLoading(false);
      });
    return () => {
      requestRef.current += 1;
    };
  }, [studentId]);

  const setGrade = (courseId, grade) => setGrades((current) => ({ ...current, [courseId]: grade }));
  const reset = () => {
    setGrades({});
    run({});
  };
  const hasPlan = Object.values(grades).some(Boolean);

  return (
    <section className="admin-panel gpa-what-if" aria-labelledby="gpa-what-if-heading" hidden={hidden} aria-busy={simulating}>
      <div className="panel-header">
        <h2 className="panel-title" id="gpa-what-if-heading">GPA what-if</h2>
        <span className="section-meta">
          {result ? `Probation at ${result.threshold.toFixed(2)} or above` : "Plan grades to see your projected GPA"}
        </span>
      </div>
      <p className="admin-hint">
        Choose an expected grade for every course, then click Simulate to see your projected GPA and the lowest grade each course can take while your other chosen grades stay fixed. Nothing is saved.
      </p>

      {message ? <p className="feedback feedback-error" role="alert">{message}</p> : null}
      {loading ? <p className="admin-hint" role="status">Loading courses...</p> : null}

      {result ? (
        <>
          <div className="gpa-what-if-summary" role="status" aria-live="polite">
            <div>
              <p className="detail-label">Current GPA</p>
              <p className="detail-value">{formatGpa(result.current.gpa)}</p>
              <p className="detail-sub"><Standing value={result.current.academicStanding} /></p>
            </div>
            <div>
              <p className="detail-label">Projected GPA</p>
              <p className="detail-value">{formatGpa(result.projected.gpa)}</p>
              <p className="detail-sub">
                <Standing value={result.projected.academicStanding} />
                {result.projected.delta ? ` (${result.projected.delta > 0 ? "+" : ""}${result.projected.delta.toFixed(2)})` : ""}
                {result.projected.plannedCourseCount > 0 && result.projected.plannedCourseCount < result.projected.totalCourseCount
                  ? ` · ${result.projected.plannedCourseCount} of ${result.projected.totalCourseCount} courses set`
                  : ""}
              </p>
            </div>
          </div>
          <p className="gpa-what-if-plan">{result.escapePlan.message}</p>
          {result.current.source === "PROFILE_ESTIMATED" && result.current.priorCreditHours ? (
            <p className="admin-hint gpa-what-if-note">
              Using your profile GPA with {formatHours(result.current.priorCreditHours)} estimated prior curriculum credit hours because earlier semester records are not on file.
            </p>
          ) : null}

          {result.courses.length > 0 ? (
            <div className="history-table-scroll">
              <table className="group-table history-table gpa-what-if-table">
                <caption className="visually-hidden">Planned grades and the worst grade that keeps good standing</caption>
                <thead>
                  <tr>
                    <th scope="col">Code</th>
                    <th scope="col">Course</th>
                    <th scope="col" className="num">Hours</th>
                    <th scope="col">Previous grade</th>
                    <th scope="col">Expected grade</th>
                    <th
                      scope="col"
                      title="Lowest grade needed in this course assuming your other expected grades stay as chosen"
                    >
                      {result.current.academicStanding === "PROBATION"
                        ? "Lowest grade to reach good standing"
                        : "Lowest grade to stay in good standing"}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {result.courses.map((course) => (
                    <tr key={course.courseId}>
                      <td className="mono">{course.code}</td>
                      <td>{course.name} <span className="admin-hint">· {SOURCE_LABELS[course.source]}</span></td>
                      <td className="num">{formatHours(course.creditHours)}</td>
                      <td>{course.previousGrade || "—"}</td>
                      <td>
                        <select
                          aria-label={`Expected grade for ${course.code}`}
                          value={grades[course.courseId] || ""}
                          onChange={(event) => setGrade(course.courseId, event.target.value)}
                          disabled={simulating}
                        >
                          <option value="">Not set</option>
                          {result.gradeScale.map((grade) => <option key={grade} value={grade}>{grade}</option>)}
                        </select>
                      </td>
                      <td>{worstGradeLabel(course.worstGradeToStayGood)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}

          {result.courses.length > 0 ? (
            <div className="gpa-what-if-actions">
              <button className="page-back-button" type="button" onClick={reset} disabled={simulating || !hasPlan}>
                Clear grades
              </button>
              <button className="primary-button" type="button" onClick={() => run(grades)} disabled={simulating || !hasPlan}>
                {simulating ? "Calculating..." : "Simulate"}
              </button>
            </div>
          ) : null}
        </>
      ) : null}
    </section>
  );
}
