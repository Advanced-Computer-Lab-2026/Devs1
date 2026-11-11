import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { getApiErrorMessage } from "../api/authApi";
import { getGraduationPlanBuilder, saveGraduationPlan } from "../api/graduationPlanApi";
import AppPageShell from "./AppPageShell";
import "./graduationPlanBuilder.css";

const hours = (value) => Number.isInteger(value) ? String(value) : Number(value || 0).toFixed(1);
const isSeasonEligible = (course, term) => !course.offeringSeasons?.length || course.offeringSeasons.includes(term.season);

export default function GraduationPlanBuilderPage() {
  const { studentId } = useParams();
  const [workspace, setWorkspace] = useState(null);
  const [assignments, setAssignments] = useState({});
  const [exitExamCourse, setExitExamCourse] = useState("");
  const [draggingId, setDraggingId] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState({ text: "", type: "" });
  const [loadError, setLoadError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const savingRef = useRef(false);

  const load = useCallback(() => getGraduationPlanBuilder(studentId)
    .then(({ data }) => {
      const loaded = {};
      let examCourse = "";
      for (const term of data.plan?.terms || []) for (const item of term.courses || []) {
        if (item.viaExitExam) examCourse = item.courseId;
        else loaded[item.courseId] = term.academicTerm;
      }
      setWorkspace(data); setAssignments(loaded); setExitExamCourse(examCourse);
      setLoadError("");
    }), [studentId]);

  useEffect(() => {
    let cancelled = false;
    load().catch(error => { if (!cancelled) setLoadError(getApiErrorMessage(error, "Unable to load the graduation plan.")); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [load, attempt]);

  const coursesById = useMemo(() => new Map((workspace?.remainingCourses || []).map((course) => [course.courseId, course])), [workspace]);
  const termById = useMemo(() => new Map((workspace?.terms || []).map((term) => [term.id, term])), [workspace]);
  const totalsByTerm = useMemo(() => {
    const totals = Object.fromEntries((workspace?.terms || []).map((term) => [term.id, 0]));
    for (const [courseId, termId] of Object.entries(assignments)) {
      const course = coursesById.get(courseId);
      if (course && termId in totals) totals[termId] += course.creditHours;
    }
    return totals;
  }, [assignments, coursesById, workspace]);

  const validTermIds = (course) => (workspace?.terms || []).filter((term) =>
    isSeasonEligible(course, term) && (totalsByTerm[term.id] || 0) + course.creditHours <= term.creditHourLimit
  ).map((term) => term.id);

  const isPrerequisiteInvalid = (course) => {
    const termId = assignments[course.courseId];
    if (!termId) return false;
    const courseTermIndex = workspace.terms.findIndex((term) => term.id === termId);
    return course.prerequisites.some((prerequisite) => {
      if (prerequisite.completed) return false;
      const prereqTermId = assignments[prerequisite.courseId];
      return !prereqTermId || workspace.terms.findIndex((term) => term.id === prereqTermId) >= courseTermIndex;
    });
  };

  const placeCourse = (courseId, termId) => {
    if (savingRef.current || workspace?.plan?.status === "SUBMITTED") return;
    const course = coursesById.get(courseId);
    const term = termById.get(termId);
    if (!course || !term || !validTermIds(course).includes(termId)) return;
    setAssignments((current) => ({ ...current, [courseId]: termId }));
    setExitExamCourse((current) => current === courseId ? "" : current);
    setFeedback({ text: `${course.code} placed in ${term.season} ${term.academicYear}.`, type: "success" });
    requestAnimationFrame(() => document.getElementById(`planned-course-${courseId}`)?.focus({ preventScroll: true }));
  };

  const removeCourse = (courseId) => {
    if (savingRef.current || workspace?.plan?.status === "SUBMITTED") return;
    setAssignments((current) => {
      const next = { ...current };
      delete next[courseId];
      return next;
    });
  };

  const buildPayload = () => {
    const planned = (workspace?.terms || []).map((term) => ({
      academicTerm: term.id,
      courses: Object.entries(assignments)
        .filter(([, termId]) => termId === term.id)
        .map(([courseId]) => ({ courseId, viaExitExam: false })),
    }));
    if (exitExamCourse && planned.length) {
      planned[planned.length - 1].courses.push({ courseId: exitExamCourse, viaExitExam: true });
    }
    return planned;
  };

  const handleSave = async (action) => {
    if (savingRef.current || loading || !workspace || workspace?.plan?.status === "SUBMITTED") return;
    const unassignedCount = (workspace?.remainingCourses || []).filter((course) =>
      !assignments[course.courseId] && course.courseId !== exitExamCourse
    ).length;
    if (action === "SUBMIT" && unassignedCount > 0) {
      setFeedback({ text: "Assign every remaining course before submitting, or select one approved exit exam.", type: "error" });
      document.querySelector(".graduation-course-placement select")?.focus();
      return;
    }
    if (action === "SUBMIT" && Object.values(assignments).some((termId) => !termId)) return;
    if (action === "SUBMIT" && Object.keys(assignments).some((courseId) => isPrerequisiteInvalid(coursesById.get(courseId)))) {
      setFeedback({ text: "Resolve the prerequisite order warnings before submitting.", type: "error" });
      document.querySelector(".graduation-course-card.is-prerequisite-invalid")?.focus();
      return;
    }
    savingRef.current = true;
    setSaving(true);
    setFeedback({ text: "", type: "" });
    try {
      const response = await saveGraduationPlan(studentId, action, buildPayload());
      setWorkspace(current => current ? { ...current, plan: { ...current.plan, id: response.data.id, status: response.data.status } } : current);
      try {
        await load();
        setFeedback({ text: response.data.message, type: "success" });
      } catch {
        setFeedback({ text: `${response.data.message} The latest details could not be refreshed. Return to your plans to reload them.`, type: "success" });
      }
    } catch (error) {
      setFeedback({ text: getApiErrorMessage(error, "Unable to save the graduation plan."), type: "error" });
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const remainingCourses = (workspace?.remainingCourses || []).filter((course) =>
    !assignments[course.courseId] && course.courseId !== exitExamCourse
  );
  const readOnly = workspace?.plan?.status === "SUBMITTED";

  return (
    <div className="graduation-builder-page">
      <AppPageShell
        eyebrow={`GRADUATION PLAN · ${studentId}`}
        title={workspace?.student ? `${workspace.student.fullName}'s graduation plan.` : "Graduation plan."}
        backTo={`/advising/students/${encodeURIComponent(studentId)}`}
        backLabel="Student details"
        wide
        actions={<div className="graduation-builder-actions">
          {!readOnly ? <>
            <button className="secondary-button" type="button" disabled={saving || loading || !workspace} onClick={() => handleSave("DRAFT")}>{saving ? "Saving…" : "Save draft"}</button>
            <button className="primary-button" type="button" disabled={saving || loading || !workspace} onClick={() => handleSave("SUBMIT")}>{saving ? "Submitting…" : "Submit plan"}</button>
          </> : <span className="graduation-builder-status">Submitted · read only</span>}
        </div>}
      >
        <p className="graduation-builder-intro">Choose a term beside each course, or drag it into the plan. Only terms matching its offering season and credit-hour limit are available.</p>
        {loadError ? <div className="feedback feedback-error" role="alert"><p>{loadError}</p><button className="secondary-button" type="button" onClick={() => { setLoading(true); setLoadError(""); setAttempt(value => value + 1); }}>Retry graduation plan</button></div> : null}
        {feedback.text ? <p className={`feedback feedback-${feedback.type}`} role={feedback.type === "error" ? "alert" : "status"}>{feedback.text}</p> : null}
        {workspace?.plan?.responseNote ? <p className="graduation-builder-response-note"><strong>Coordinator response</strong><span>{workspace.plan.responseNote}</span></p> : null}
        {loading ? <p className="admin-hint loading-indicator" role="status">Loading courses and future terms…</p> : null}
        {!loading && workspace ? <div className="graduation-builder-layout">
          <section className="admin-panel graduation-builder-plan" aria-labelledby="graduation-plan-heading">
            <div className="graduation-builder-panel-heading">
              <div><span className="graduation-builder-kicker">PLANNED TERMS</span><h2 id="graduation-plan-heading">Graduation plan</h2></div>
              <span>{Object.keys(assignments).length + (exitExamCourse ? 1 : 0)} / {workspace.remainingCourses.length} courses placed</span>
            </div>
            {!workspace.terms.length ? <p className="graduation-builder-empty">No future academic terms are configured yet.</p> : null}
            <div className="graduation-builder-term-list">
              {workspace.terms.map((term) => {
                const disabled = Boolean(draggingId && !validTermIds(coursesById.get(draggingId))?.includes(term.id));
                const termCourses = Object.entries(assignments).filter(([, assignedTerm]) => assignedTerm === term.id)
                  .map(([courseId]) => coursesById.get(courseId)).filter(Boolean);
                return <section
                  className={`graduation-builder-term${disabled ? " is-locked" : ""}${draggingId && !disabled ? " is-drop-valid" : ""}`}
                  key={term.id}
                  onDragOver={(event) => { if (!disabled && !readOnly && !saving) event.preventDefault(); }}
                  onDrop={(event) => { event.preventDefault(); if (!readOnly && !saving) placeCourse(event.dataTransfer.getData("text/plain") || draggingId, term.id); setDraggingId(""); }}
                  aria-label={`${term.season} ${term.academicYear}`}
                >
                  <div className="graduation-builder-season"><span>{term.season}</span><strong>{term.academicYear}</strong></div>
                  <div className="graduation-builder-course-area">
                    {termCourses.length ? <div className="graduation-builder-placed-grid">{termCourses.map((course) => <article id={`planned-course-${course.courseId}`} tabIndex={-1} className={`graduation-course-card is-placed${isPrerequisiteInvalid(course) ? " is-prerequisite-invalid" : ""}`} key={course.courseId}>
                      {!readOnly ? <button className="graduation-course-remove" type="button" aria-label={`Remove ${course.code} from plan`} disabled={saving} onClick={() => removeCourse(course.courseId)}>×</button> : null}
                      <strong>{course.code}</strong><span>{course.name}</span><small>{hours(course.creditHours)} credit hours</small>
                      {isPrerequisiteInvalid(course) ? <small className="graduation-prereq-warning">Prerequisite must be planned earlier</small> : null}
                    </article>)}</div> : <p className="graduation-builder-drop-hint">Drop courses here</p>}
                    <div className="graduation-builder-hours">{hours(Math.max(0, term.creditHourLimit - (totalsByTerm[term.id] || 0)))} hrs remaining <span>of {term.creditHourLimit}</span></div>
                  </div>
                </section>;
              })}
            </div>
          </section>

          <aside className="admin-panel graduation-builder-remaining" aria-labelledby="graduation-remaining-heading">
            <div className="graduation-builder-panel-heading"><div><span className="graduation-builder-kicker">COURSE CATALOGUE</span><h2 id="graduation-remaining-heading">Remaining courses</h2></div><span>{remainingCourses.length} left</span></div>
            {exitExamCourse ? <div className="graduation-exam-selection"><span>Exit exam selected: <strong>{coursesById.get(exitExamCourse)?.code}</strong></span>{!readOnly ? <button type="button" disabled={saving} onClick={() => setExitExamCourse("")}>Undo</button> : null}</div> : null}
            <div className="graduation-builder-course-list">
              {remainingCourses.map((course) => {
                const examAvailable = workspace.approvedExitExams.some((exam) => exam.courseId === course.courseId);
                const canChooseExam = examAvailable && !exitExamCourse && course.status === "FAILED";
                return <article className="graduation-course-card is-remaining" key={course.courseId} draggable={!readOnly && !saving}
                  onDragStart={(event) => { setDraggingId(course.courseId); event.dataTransfer.setData("text/plain", course.courseId); event.dataTransfer.effectAllowed = "move"; }}
                  onDragEnd={() => setDraggingId("")}
                >
                  <strong>{course.code}</strong><span>{course.name}</span><small>{hours(course.creditHours)} credit hours</small>
                  <small>Offered: {course.offeringSeasons.length ? course.offeringSeasons.join(" · ") : "All seasons"}</small>
                  {course.prerequisites.length ? <small>Prerequisites: {course.prerequisites.map((item) => item.code).join(", ")}</small> : null}
                  {!readOnly ? <label className="graduation-course-placement">Plan {course.code} in
                    <select value="" disabled={saving} onChange={event => { if (event.target.value) placeCourse(course.courseId, event.target.value); }}>
                      <option value="">Choose a term</option>
                      {workspace.terms.map(term => <option key={term.id} value={term.id} disabled={!validTermIds(course).includes(term.id)}>{term.season} {term.academicYear}</option>)}
                    </select>
                  </label> : null}
                  {!readOnly && canChooseExam ? <button className="graduation-exam-button" type="button" disabled={saving} onClick={() => setExitExamCourse(course.courseId)}>Use approved exit exam</button> : null}
                </article>;
              })}
              {!remainingCourses.length ? <p className="graduation-builder-empty">Every remaining course is placed.</p> : null}
            </div>
          </aside>
        </div> : null}
      </AppPageShell>
    </div>
  );
}
