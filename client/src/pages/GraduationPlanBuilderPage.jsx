import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { getApiErrorMessage } from "../api/authApi";
import { getGraduationPlanBuilder, requestGraduationExitExam, saveGraduationPlan } from "../api/graduationPlanApi";
import ConfirmDialog from "./ConfirmDialog";
import { formatHours } from "./advisingFormat";
import { GraduationPlanCourseCard, GraduationPlanGrid, GraduationPlanHeader, GraduationPlanSeason } from "./GraduationPlanLayout";

const isSeasonEligible = (course, term) => !course.offeringSeasons?.length || course.offeringSeasons.includes(term.season);

export default function GraduationPlanBuilderPage() {
  const { studentId } = useParams();
  const [workspace, setWorkspace] = useState(null);
  const [assignments, setAssignments] = useState({});
  const [exitExamCourse, setExitExamCourse] = useState("");
  const [draggingId, setDraggingId] = useState("");
  const [hoveredTermId, setHoveredTermId] = useState("");
  const [loading, setLoading] = useState(true);
  const [pendingAction, setPendingAction] = useState(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [examReason, setExamReason] = useState("");
  const [examRequestError, setExamRequestError] = useState("");
  const [requestingExam, setRequestingExam] = useState(false);
  const [feedback, setFeedback] = useState({ text: "", type: "" });
  const exitExamDialog = useRef(null);
  const saving = pendingAction !== null;
  const saveDraftLabel = pendingAction === "DRAFT" ? "Saving draft…" : "Save draft";

  const load = useCallback(async (successMessage = "") => {
    setLoading(true);
    try {
      const response = await getGraduationPlanBuilder(studentId);
      const data = response.data;
      const loaded = {};
      let examCourse = "";
      for (const term of data.plan?.terms || []) {
        for (const item of term.courses || []) {
          if (item.viaExitExam) examCourse = item.courseId;
          else loaded[item.courseId] = term.academicTerm;
        }
      }
      setWorkspace(data);
      setAssignments(loaded);
      setExitExamCourse(examCourse);
      setFeedback({ text: successMessage, type: successMessage ? "success" : "" });
    } catch (error) {
      setFeedback({ text: getApiErrorMessage(error, "Unable to load the graduation plan."), type: "error" });
    } finally {
      setLoading(false);
    }
  }, [studentId]);

  useEffect(() => { load(); }, [load]);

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

  const unmetPrerequisites = (course, termId = assignments[course.courseId]) => {
    if (!termId) return [];
    const courseTermIndex = workspace.terms.findIndex((term) => term.id === termId);
    return course.prerequisites.filter((prerequisite) => {
      if (prerequisite.completed || prerequisite.inProgress) return false;
      const prereqTermId = assignments[prerequisite.courseId];
      return !prereqTermId || workspace.terms.findIndex((term) => term.id === prereqTermId) >= courseTermIndex;
    });
  };

  const placeCourse = (courseId, termId) => {
    const course = coursesById.get(courseId);
    const term = termById.get(termId);
    if (!course || !term || !validTermIds(course).includes(termId)) return;
    setAssignments((current) => ({ ...current, [courseId]: termId }));
    setExitExamCourse((current) => current === courseId ? "" : current);
    setFeedback({ text: "", type: "" });
  };

  const removeCourse = (courseId) => {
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

  const remainingCourses = (workspace?.remainingCourses || []).filter((course) =>
    !assignments[course.courseId] && course.courseId !== exitExamCourse
  );
  const examCandidate = remainingCourses.length === 1 && !exitExamCourse ? remainingCourses[0] : null;
  const canUseExam = Boolean(examCandidate?.status === "FAILED" && workspace.terms.length &&
    workspace.approvedExitExams.some((exam) => exam.courseId === examCandidate.courseId));
  const examPending = Boolean(examCandidate?.status === "FAILED" && workspace.terms.length &&
    workspace.pendingExitExamCourseIds?.includes(examCandidate.courseId));

  const handleSave = async (action) => {
    if (saving || workspace?.plan?.status === "SUBMITTED") return;
    if (action === "SUBMIT" && remainingCourses.length && !examPending && !canUseExam) {
      setFeedback({ text: "Assign every remaining course before submitting, or leave one failed course with a pending or approved exit exam request.", type: "error" });
      return;
    }
    if (action === "SUBMIT" && Object.values(assignments).some((termId) => !termId)) return;
    if (action === "SUBMIT" && Object.keys(assignments).some((courseId) => unmetPrerequisites(coursesById.get(courseId)).length > 0)) {
      setFeedback({ text: "Resolve the prerequisite order warnings before submitting.", type: "error" });
      return;
    }
    setPendingAction(action);
    setFeedback({ text: "", type: "" });
    try {
      const response = await saveGraduationPlan(studentId, action, buildPayload());
      if (action === "SUBMIT") {
        setWorkspace((current) => ({
          ...current,
          plan: { id: response.data.id, status: response.data.status },
        }));
        setFeedback({ text: response.data.message, type: "success" });
      } else {
        await load(response.data.message);
      }
    } catch (error) {
      setFeedback({ text: getApiErrorMessage(error, "Unable to save the graduation plan."), type: "error" });
    } finally {
      setPendingAction(null);
    }
  };

  const readOnly = workspace?.plan?.status === "SUBMITTED";
  const placedCount = Object.keys(assignments).length + (exitExamCourse ? 1 : 0);
  const draggedCourse = coursesById.get(draggingId);
  const dropTermIds = draggedCourse ? validTermIds(draggedCourse) : null;
  const canRepeatExamCandidate = examCandidate && validTermIds(examCandidate).some((termId) =>
    unmetPrerequisites(examCandidate, termId).length === 0
  );
  const canRequestExam = Boolean(examCandidate?.status === "FAILED" && workspace.terms.length &&
    !canUseExam && !examPending && !canRepeatExamCandidate);

  const endCourseDrag = () => {
    setDraggingId("");
    setHoveredTermId("");
  };

  const clearPlan = () => {
    setAssignments({});
    setExitExamCourse("");
    setFeedback({ text: "", type: "" });
    setConfirmClear(false);
  };

  const useApprovedExam = () => {
    if (!canUseExam || readOnly || saving) return;
    setExitExamCourse(examCandidate.courseId);
    setFeedback({ text: "", type: "" });
    exitExamDialog.current.close();
  };

  const openExitExamDialog = () => {
    setExamReason("");
    setExamRequestError("");
    exitExamDialog.current.showModal();
  };

  const submitExitExamRequest = async (event) => {
    event.preventDefault();
    const reason = examReason.trim();
    if (!canRequestExam || requestingExam || readOnly || saving || !reason) return;
    setRequestingExam(true);
    setExamRequestError("");
    try {
      const { data } = await requestGraduationExitExam(studentId, examCandidate.courseId, reason, buildPayload());
      setWorkspace((current) => ({
        ...current,
        pendingExitExamCourseIds: [...(current.pendingExitExamCourseIds || []), data.courseId],
      }));
      setFeedback({ text: data.message, type: "success" });
      exitExamDialog.current.close();
    } catch (error) {
      setExamRequestError(getApiErrorMessage(error, "Unable to submit the exit exam request."));
    } finally {
      setRequestingExam(false);
    }
  };

  return (
    <main className="graduation-builder-page">
      <div className="graduation-builder-layout graduation-editor-layout">
        <section className="graduation-editor-plan" aria-labelledby="graduation-plan-heading" aria-busy={loading}>
          <GraduationPlanHeader
            titleId="graduation-plan-heading"
            title={workspace?.student ? `${workspace.student.fullName}'s graduation plan` : "Graduation plan"}
            back={<Link className="page-back-button" to="/advising/graduation-plans"><span aria-hidden="true">←</span> Graduation plans</Link>}
            action={readOnly ? <span className="graduation-builder-status">Submitted · read only</span> : (
              <button
                className="secondary-button graduation-editor-save"
                type="button"
                aria-label={saveDraftLabel}
                title={saveDraftLabel}
                disabled={!workspace || saving || loading}
                onClick={() => handleSave("DRAFT")}
              >
                <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" aria-hidden="true">
                  <path d="M4 4h13l3 3v13H4zM8 4v6h8V4M8 20v-6h8v6" />
                </svg>
              </button>
            )}
          />

          <div className="graduation-editor-body">
            <div className="graduation-editor-scroll graduation-editor-plan-content" role="group" aria-label="Plan contents" tabIndex={0}>
              {feedback.text ? <p className={`feedback feedback-${feedback.type}`} role={feedback.type === "error" ? "alert" : "status"}>{feedback.text}</p> : null}
              {workspace?.plan?.responseNote ? <p className="graduation-builder-response-note"><strong>Coordinator response</strong><span>{workspace.plan.responseNote}</span></p> : null}
              {loading ? <p className="admin-hint loading-indicator" role="status">Loading courses and future terms…</p> : null}
              {!loading && workspace ? (
                <GraduationPlanGrid
                  summary={`${placedCount} / ${workspace.remainingCourses.length} placed`}
                  emptyMessage={!workspace.terms.length ? "No future academic terms are configured yet." : ""}
                >
                  {workspace.terms.map((term) => {
                    const canDrop = !readOnly && dropTermIds?.includes(term.id);
                    const locked = dropTermIds && !canDrop;
                    const hovered = canDrop && hoveredTermId === term.id;
                    const termCourses = Object.entries(assignments).filter(([, assignedTerm]) => assignedTerm === term.id)
                      .map(([courseId]) => coursesById.get(courseId)).filter(Boolean);
                    const remainingHours = Math.max(0, term.creditHourLimit - (totalsByTerm[term.id] || 0));
                    return (
                      <GraduationPlanSeason
                        key={term.id}
                        term={term}
                        className={`${locked ? "is-locked" : ""}${canDrop ? " is-drop-valid" : ""}${hovered ? " is-drop-hovered" : ""}`}
                        dropLabel={canDrop ? (hovered ? "Drop now" : "Available") : ""}
                        creditSummary={<>{formatHours(remainingHours)} hrs remaining <span>of {term.creditHourLimit}</span></>}
                        emptyLabel={readOnly ? "No courses planned" : "Drop courses here"}
                        onDragOver={(event) => {
                          if (!canDrop) return;
                          event.preventDefault();
                          event.dataTransfer.dropEffect = "move";
                          setHoveredTermId(term.id);
                        }}
                        onDragLeave={(event) => {
                          if (event.currentTarget.contains(event.relatedTarget)) return;
                          setHoveredTermId((current) => current === term.id ? "" : current);
                        }}
                        onDrop={(event) => {
                          event.preventDefault();
                          if (canDrop) placeCourse(event.dataTransfer.getData("text/plain") || draggingId, term.id);
                          endCourseDrag();
                        }}
                      >
                        {termCourses.map((course) => {
                          const missing = unmetPrerequisites(course).map((prerequisite) => prerequisite.code).join(", ");
                          return (
                            <GraduationPlanCourseCard
                              key={course.courseId}
                              course={course}
                              className="is-placed"
                              onRemove={readOnly ? undefined : () => removeCourse(course.courseId)}
                              prerequisiteWarning={missing ? `Required earlier: ${missing}` : ""}
                            />
                          );
                        })}
                      </GraduationPlanSeason>
                    );
                  })}
                </GraduationPlanGrid>
              ) : null}
            </div>
            {!loading && workspace && !readOnly ? <footer className="graduation-builder-actions graduation-editor-actions">
              <button className="secondary-button" type="button" disabled={saving || !placedCount} onClick={() => setConfirmClear(true)}>Clear plan</button>
              <button className="primary-button" type="button" disabled={saving} onClick={() => handleSave("SUBMIT")}>{pendingAction === "SUBMIT" ? "Submitting…" : "Submit plan"}</button>
            </footer> : null}
          </div>
        </section>

        <aside className="graduation-editor-remaining" aria-labelledby="graduation-remaining-heading" aria-busy={loading}>
          <div className="graduation-builder-panel-heading">
            <h2 id="graduation-remaining-heading">Remaining courses</h2>
            {!loading && workspace ? <span>{remainingCourses.length} left</span> : null}
          </div>
          {!loading && workspace ? <>
            {exitExamCourse ? <div className="graduation-exam-selection">
              <span>Exit exam selected: <strong>{coursesById.get(exitExamCourse)?.code}</strong></span>
              {!readOnly ? <button type="button" onClick={() => setExitExamCourse("")}>Undo</button> : null}
            </div> : null}
            <div className="graduation-editor-scroll" role="group" aria-label="Remaining course cards" tabIndex={0}>
              <div className="graduation-builder-course-list">
                {remainingCourses.map((course) => (
                  <GraduationPlanCourseCard className={readOnly ? "is-read-only" : "is-remaining"} key={course.courseId} course={course} draggable={!readOnly}
                    offeringLabel={course.offeringSeasons.length ? course.offeringSeasons.join(" · ") : "All seasons"}
                    onDragStart={(event) => {
                      setDraggingId(course.courseId);
                      event.dataTransfer.setData("text/plain", course.courseId);
                      event.dataTransfer.effectAllowed = "move";
                    }}
                    onDragEnd={endCourseDrag}
                  >
                    {course.prerequisites.length ? (
                      <div className="graduation-course-prerequisites">
                        <strong>Prerequisites:</strong>
                        <ul role="list">
                          {course.prerequisites.map((item) => <li key={item.courseId}>{item.code}</li>)}
                        </ul>
                      </div>
                    ) : null}
                  </GraduationPlanCourseCard>
                ))}
                {!remainingCourses.length ? <p className="graduation-builder-empty">Every remaining course is placed.</p> : null}
              </div>
            </div>
            {!readOnly ? <footer className="graduation-editor-exam-action">
              {examPending ? <p className="graduation-builder-status">You can submit the plan while the exit exam request is under review.</p> : null}
              {!canUseExam && !examPending && examCandidate?.status === "FAILED" && canRepeatExamCandidate ? (
                <p className="graduation-builder-status">This course can still be repeated in a future term.</p>
              ) : null}
              <button className="secondary-button" type="button" disabled={(!canUseExam && !canRequestExam) || saving || requestingExam} onClick={openExitExamDialog}>
                {canUseExam ? "Use approved exit exam" : "Request exit exam"} <span aria-hidden="true">→</span>
              </button>
            </footer> : null}
          </> : null}
        </aside>
      </div>

      <ConfirmDialog
        isOpen={confirmClear}
        title="Clear this graduation plan?"
        description="This returns all courses to the remaining list. Save the draft to keep the cleared plan."
        confirmLabel="Clear plan"
        onConfirm={clearPlan}
        onCancel={() => setConfirmClear(false)}
      />
      <dialog className="modal-content graduation-editor-exam-dialog" ref={exitExamDialog} aria-labelledby="graduation-exam-heading"
        onCancel={(event) => { if (requestingExam) event.preventDefault(); }}>
        <h2 className="modal-title" id="graduation-exam-heading">{canUseExam ? "Use an approved exit exam" : "Exit Exam Request Form"}</h2>
        {examCandidate ? <p><strong>{examCandidate.code}</strong> · {examCandidate.name}</p> : null}
        {canUseExam ? <>
          <p className="modal-description">Use the approved exit exam for this remaining course.</p>
          <div className="modal-footer">
            <button className="secondary-button" type="button" onClick={() => exitExamDialog.current.close()}>Cancel</button>
            <button className="primary-button" type="button" onClick={useApprovedExam}>Use approved exam</button>
          </div>
        </> : (
          <form className="graduation-exam-request-form" onSubmit={submitExitExamRequest}>
            <label htmlFor="graduation-exam-reason">Reason for requesting the exit exam</label>
            <textarea id="graduation-exam-reason" rows={4} maxLength={2000} required
              value={examReason} onChange={(event) => setExamReason(event.target.value)} disabled={requestingExam} />
            {examRequestError ? <p className="feedback feedback-error" role="alert">{examRequestError}</p> : null}
            <div className="modal-footer">
              <button className="secondary-button" type="button" disabled={requestingExam} onClick={() => exitExamDialog.current.close()}>Cancel</button>
              <button className="primary-button" type="submit" disabled={!canRequestExam || !examReason.trim() || requestingExam}>
                {requestingExam ? "Submitting…" : "Submit request"}
              </button>
            </div>
          </form>
        )}
      </dialog>
    </main>
  );
}
