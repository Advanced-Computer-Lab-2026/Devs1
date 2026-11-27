import StudentDataSkeleton from "../components/StudentDataSkeleton";
import { useEffect, useRef, useState } from "react";
import { useLocation, useSearchParams } from "react-router-dom";
import { getApiErrorMessage } from "../api/authApi";
import { getTranscript } from "../api/advisingApi";
import { COURSE_TYPE_LABELS, formatHours, seasonLabel } from "./advisingFormat";

const STATUS_LABELS = {
  COMPLETED: "Passed",
  FAILED: "Failed",
  UNATTENDED: "Unattended",
  CURRENT: "In progress",
  DROPPED: "Dropped",
};

// Requirement 55: select an attended academic year and view its transcript,
// with the Winter, Spring and Summer results and the year's first and second
// makeup results. The selected year is kept in the page address (?year=).
// `studentId` is omitted for an advising student viewing their own transcript.
export default function TranscriptByYear({ studentId }) {
  const { state } = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const selectedYear = searchParams.get("year") || "";
  const [transcript, setTranscript] = useState(null);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const requestSerial = useRef(0);

  useEffect(() => {
    const serial = requestSerial.current + 1;
    requestSerial.current = serial;

    getTranscript(studentId, selectedYear)
      .then((response) => {
        if (requestSerial.current !== serial) return;
        setTranscript(response.data);
        setMessage("");
      })
      .catch((error) => {
        if (requestSerial.current === serial) {
          setMessage(getApiErrorMessage(error, "Unable to load the transcript."));
        }
      })
      .finally(() => {
        if (requestSerial.current === serial) setLoading(false);
      });
  }, [studentId, selectedYear]);

  const selectYear = (year) => {
    setLoading(true);
    const next = new URLSearchParams(window.location.search);
    next.set("year", year);
    setSearchParams(next, { replace: true, state });
  };

  const years = transcript?.attendedYears || [];
  const shownYear = transcript?.academicYear || selectedYear;

  return (
    <section className="admin-panel" aria-labelledby="transcript-year-heading">
      <div className="panel-header">
        <h2 className="panel-title" id="transcript-year-heading">Transcript by academic year</h2>
        {loading || years.length > 0 ? (
          <label className="year-select">
            <span>Academic year</span>
            <select value={shownYear} onChange={(event) => selectYear(event.target.value)} disabled={loading}>
              {loading && !years.length && <option value="">Loading...</option>}
              {years.map((year) => (
                <option key={year} value={year}>{year}</option>
              ))}
            </select>
          </label>
        ) : null}
      </div>

      {message ? <p className="feedback feedback-error" role="alert">{message}</p> : null}
      {loading ? <StudentDataSkeleton kind="transcript" refreshing={Boolean(transcript)} label={transcript ? "Refreshing transcript..." : "Loading transcript..."} /> : null}
      {transcript && years.length === 0 ? (
        <p className="admin-hint">This student has no attended academic years on record yet.</p>
      ) : null}

      {transcript && transcript.academicYear ? (
        <div className={`transcript-year${loading ? " is-refreshing" : ""}`}>
          <p className="section-meta transcript-year-summary">
            {transcript.academicYear} · {transcript.totals.results} result
            {transcript.totals.results === 1 ? "" : "s"} · {formatHours(transcript.totals.creditHoursPassed)} credit
            hours passed
          </p>
          {transcript.sections.map((section) => (
            <div className="term-block" key={section.key}>
              <h3 className="term-heading">
                {section.label}
                <span>
                  {section.courses.length === 0
                    ? "No results"
                    : `${formatHours(section.creditHoursPassed)} credit hours passed`}
                </span>
              </h3>
              {section.courses.length > 0 ? (
                <div className="history-table-scroll">
                  <table className="group-table history-table year-table">
                    <caption className="visually-hidden">
                      {section.label} results, {transcript.academicYear}
                    </caption>
                    <thead>
                      <tr>
                        <th scope="col">Code</th>
                        <th scope="col">Course</th>
                        <th scope="col">Type</th>
                        <th scope="col">Term</th>
                        <th scope="col" className="num">Hours</th>
                        <th scope="col" className="num">Grade</th>
                        <th scope="col">Result</th>
                      </tr>
                    </thead>
                    <tbody>
                      {section.courses.map((course) => (
                        <tr
                          key={course.recordId}
                          className={course.status === "FAILED" || course.status === "UNATTENDED" ? "is-failed" : undefined}
                        >
                          <td className="mono">{course.code}</td>
                          <td>
                            {course.name}
                            {course.isRetake ? (
                              <span className="attempt-badge retake-badge inline-badge">Retake</span>
                            ) : null}
                          </td>
                          <td>{COURSE_TYPE_LABELS[course.courseType] || course.courseType}</td>
                          <td>{seasonLabel(course.season)}</td>
                          <td className="num">{formatHours(course.creditHours)}</td>
                          <td className="num">
                            <span
                              className={`grade${course.status === "FAILED" || course.status === "UNATTENDED" ? " grade-fail" : ""}`}
                            >
                              {course.grade || "—"}
                            </span>
                          </td>
                          <td>{STATUS_LABELS[course.status] || course.status}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}
    </section>
  );
}
