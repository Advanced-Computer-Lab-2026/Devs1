import ContentSkeleton, { SkeletonLine } from "../components/ContentSkeleton";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import HistoryBackLink from "../components/HistoryBackLink";
import { getApiErrorMessage } from "../api/authApi";
import { operationToast } from "../utils/operationToast";
import { createExitExamRequest, getGraduationPlanBuilder, saveGraduationPlan } from "../api/graduationPlanApi";
import ConfirmDialog from "./ConfirmDialog";
import { formatHours } from "./advisingFormat";
import { GraduationPlanCourseCard, GraduationPlanGrid, GraduationPlanHeader, GraduationPlanSeason } from "./GraduationPlanLayout";

// A published offering in a summer term is sufficient for plan placement;
// the published-offering check below still prevents placing unavailable courses.
const isSeasonEligible = (course, term) => term.season === "SUMMER" || !course.offeringSeasons?.length || course.offeringSeasons.includes(term.season);

export default function GraduationPlanBuilderPage() {
  const { studentId } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const [workspace, setWorkspace] = useState(null);
  const [assignments, setAssignments] = useState({});
  const [exitExamCourse, setExitExamCourse] = useState("");
  const [draggingId, setDraggingId] = useState("");
  const [hoveredTermId, setHoveredTermId] = useState("");
  const [loading, setLoading] = useState(true);
  const [pendingAction, setPendingAction] = useState(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [feedback, setFeedback] = useState({ text: "", type: "" });
  const [examReason, setExamReason] = useState("");
  const [requestingExam, setRequestingExam] = useState(false);
  const exitExamDialog = useRef(null);
  const requestExamDialog = useRef(null);
  const unavailableDragAttempt = useRef(null);
  const saving = pendingAction !== null;
  const saveDraftLabel = pendingAction === "DRAFT" ? "Saving draft…" : "Save draft";

  const load = useCallback(async () => {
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
      setFeedback({ text: "", type: "" });
    } catch (error) {
      setFeedback({ text: getApiErrorMessage(error, "Unable to load the graduation plan."), type: "error" });
    } finally {
      setLoading(false);
    }
  }, [studentId]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void load(); }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const coursesById = useMemo(() => new Map((workspace?.remainingCourses || []).map((course) => [course.courseId, course])), [workspace]);
  const termById = useMemo(() => new Map((workspace?.terms || []).map((term) => [term.id, term])), [workspace]);
  const publishedTermsFor = (course) => (workspace?.terms || []).filter((term) =>
    term.availableCourseIds?.includes(course.courseId)
  );
  const totalsByTerm = useMemo(() => {
    const totals = Object.fromEntries((workspace?.terms || []).map((term) => [term.id, 0]));
    for (const [courseId, termId] of Object.entries(assignments)) {
      const course = coursesById.get(courseId);
      if (course && termId in totals) totals[termId] += course.creditHours;
    }
    return totals;
  }, [assignments, coursesById, workspace]);

  const validTermIds = (course) => (workspace?.terms || []).filter((term) =>
    isSeasonEligible(course, term) && term.availableCourseIds?.includes(course.courseId) &&
    (totalsByTerm[term.id] || 0) + course.creditHours <= term.creditHourLimit
  ).map((term) => term.id);

  const unmetPrerequisites = (course, termId = assignments[course.courseId]) => {
    if (!termId) return [];
    const courseTermIndex = workspace.terms.findIndex((term) => term.id === termId);
    return course.prerequisites.filter((prerequisite) => {
      if (prerequisite.completed) return false;
      const prereqTermId = assignments[prerequisite.courseId];
      return !prereqTermId || workspace.terms.findIndex((term) => term.id === prereqTermId) >= courseTermIndex;
    });
  };

  const placeCourse = (courseId, termId) => {
    const course = coursesById.get(courseId);
    const term = termById.get(termId);
    if (!course || !term) return;
    if (!term.availableCourseIds?.includes(courseId)) {
      operationToast.error({
        key: `graduation-course-unavailable-${courseId}`,
        title: "Course unavailable",
        description: `${course.code} has no published offering for this student's major in the next three academic terms.`,
      });
      return;
    }
    if (!validTermIds(course).includes(termId)) return;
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
  const candidateRequest = examCandidate && workspace?.exitExamRequests?.find((exam) => exam.courseId === examCandidate.courseId);
  const remainingFailedCount = workspace?.remainingCourses?.filter((course) => course.status === "FAILED").length || 0;
  const canRequestExam = Boolean(examCandidate?.status === "FAILED" && remainingFailedCount === 1 && workspace.terms.length && !candidateRequest);
  const canUseExam = Boolean(examCandidate?.status === "FAILED" && workspace.terms.length && candidateRequest);

  const handleSave = async (action) => {
    if (saving || workspace?.plan?.status === "SUBMITTED") return;
    if (action === "SUBMIT" && remainingCourses.length && !canUseExam) {
      setFeedback({ text: "Assign every remaining course before submitting, or leave one failed course covered by an approved exit exam.", type: "error" });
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
        operationToast.success({ title: "Graduation plan submitted", description: response.data.message });
      } else {
        operationToast.success({ title: "Draft plan saved", description: response.data.message });
      }
      navigate("/advising/graduation-plans", { replace: true });
    } catch (error) {
      setFeedback({ text: getApiErrorMessage(error, "Unable to save the graduation plan."), type: "error" });
    } finally {
      setPendingAction(null);
    }
  };

  const readOnly = workspace?.plan?.status === "SUBMITTED" || workspace?.canEdit === false;
  const placedCount = Object.keys(assignments).length + (exitExamCourse ? 1 : 0);
  const draggedCourse = coursesById.get(draggingId);
  const dropTermIds = draggedCourse ? validTermIds(draggedCourse) : null;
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

  const useExitExam = () => {
    if (!canUseExam || readOnly || saving) return;
    setExitExamCourse(examCandidate.courseId);
    setFeedback({ text: "", type: "" });
    exitExamDialog.current.close();
  };

  const submitExitExamRequest = async () => {
    if (!canRequestExam || !examReason.trim() || requestingExam) return;
    setRequestingExam(true);
    setFeedback({ text: "", type: "" });
    try {
      const response = await createExitExamRequest(studentId, examCandidate.courseId, examReason.trim());
      setExamReason("");
      requestExamDialog.current.close();
      await load();
      setFeedback({ text: response.data.message, type: "success" });
    } catch (error) {
      setFeedback({ text: getApiErrorMessage(error, "Unable to submit the exit-exam request."), type: "error" });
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
<<<<<<< HEAD
            back={<button className="page-back-button" type="button" onClick={() => navigate(-1)}><span aria-hidden="true">←</span> Back</button>}
            action={readOnly ? <span className="graduation-builder-status">{workspace?.plan?.status === "SUBMITTED" ? "Submitted · read only" : "View only · assigned to another Advisor"}</span> : (
=======
            back={<HistoryBackLink to={(typeof location.state?.returnTo === "string" && location.state.returnTo.startsWith("/advising/")) ? location.state.returnTo : "/advising/graduation-plans"} state={location.state?.returnState} preferHistory><span aria-hidden="true">←</span>Back</HistoryBackLink>}
            action={readOnly ? <span className="graduation-builder-status">Submitted · read only</span> : (
>>>>>>> 8b973aef0166ab714927e8227b1bfc3cfd0b6c20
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
              {loading ? <ContentSkeleton variant="graduation-plan-editor" label="Loading courses and future terms…">
                <GraduationPlanGrid summary={<SkeletonLine width="85px" />}>
                  {[0, 1, 2].map(index => <section className="graduation-builder-term" key={index}>
                    <div className="graduation-builder-season"><strong><SkeletonLine width="110px" /></strong><div className="graduation-builder-hours"><SkeletonLine width="80px" /></div></div>
                    <div className="graduation-builder-course-area"><p className="graduation-builder-drop-hint"><SkeletonLine width="135px" /></p></div>
                  </section>)}
                </GraduationPlanGrid>
              </ContentSkeleton> : null}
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
                              offeringLabel={term.availableCourseIds?.includes(course.courseId) ? undefined : "No longer published for this term"}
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
              <button className="secondary-button action-text-button" type="button" disabled={saving || !placedCount} onClick={() => setConfirmClear(true)}>Clear plan</button>
              <button className="primary-button action-text-button" type="button" disabled={saving} onClick={() => handleSave("SUBMIT")}>{pendingAction === "SUBMIT" ? "Submitting…" : "Submit plan"}</button>
            </footer> : null}
          </div>
        </section>

        <aside className="graduation-editor-remaining" aria-labelledby="graduation-remaining-heading" aria-busy={loading}>
          <div className="graduation-builder-panel-heading">
            <h2 id="graduation-remaining-heading">Remaining courses</h2>
            {loading ? <SkeletonLine width="45px" /> : workspace ? <span>{remainingCourses.length} left</span> : null}
          </div>
          {loading ? <div className="graduation-editor-scroll">
            <ContentSkeleton variant="graduation-remaining" label="Loading remaining courses…">
              <div className="graduation-builder-course-list">
                {[0, 1, 2].map(index => <article className="graduation-course-card is-remaining" key={index}>
                  <div className="graduation-course-card-meta"><SkeletonLine width="65px" /><SkeletonLine width="34px" /></div>
                  <div className="graduation-course-card-heading"><SkeletonLine width="82%" /></div>
                  <div className="graduation-course-card-details"><SkeletonLine width="60%" /></div>
                </article>)}
              </div>
            </ContentSkeleton>
          </div> : null}
          {!loading && workspace ? <>
            {exitExamCourse ? <div className="graduation-exam-selection">
              <span>Exit exam selected: <strong>{coursesById.get(exitExamCourse)?.code}</strong></span>
              {!readOnly ? <button className="action-text-button" type="button" onClick={() => setExitExamCourse("")}>Undo</button> : null}
            </div> : null}
            <div className="graduation-editor-scroll" role="group" aria-label="Remaining course cards" tabIndex={0}>
              <div className="graduation-builder-course-list">
                {remainingCourses.map((course) => (
                  <GraduationPlanCourseCard className={`${readOnly ? "is-read-only" : "is-remaining"}${!readOnly && !publishedTermsFor(course).length ? " is-unavailable" : ""}`} key={course.courseId} course={course} draggable={!readOnly && publishedTermsFor(course).length > 0} aria-disabled={!readOnly && !publishedTermsFor(course).length}
                    offeringLabel={course.offeringSeasons.length ? course.offeringSeasons.join(" · ") : "All seasons"}
                    onPointerDown={(event) => {
                      if (readOnly || publishedTermsFor(course).length || event.pointerType === "touch" || event.button !== 0) return;
                      unavailableDragAttempt.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, course };
                      event.currentTarget.setPointerCapture(event.pointerId);
                    }}
                    onPointerMove={(event) => {
                      const attempt = unavailableDragAttempt.current;
                      if (!attempt || attempt.pointerId !== event.pointerId || Math.hypot(event.clientX - attempt.x, event.clientY - attempt.y) < 6) return;
                      unavailableDragAttempt.current = null;
                      operationToast.error({
                        key: `graduation-course-unavailable-${attempt.course.courseId}`,
                        title: "Course unavailable",
                        description: `${attempt.course.code} has no published offering for this student's major in the next three academic terms.`,
                      });
                    }}
                    onPointerUp={(event) => {
                      if (unavailableDragAttempt.current?.pointerId === event.pointerId) unavailableDragAttempt.current = null;
                    }}
                    onPointerCancel={() => { unavailableDragAttempt.current = null; }}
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
            {!readOnly && (canRequestExam || canUseExam) ? <footer className="graduation-editor-exam-action">
              {canRequestExam ? <button className="secondary-button" type="button" disabled={saving} onClick={() => requestExamDialog.current.showModal()}>
                Request exit exam <span aria-hidden="true">→</span>
              </button> : null}
              {canUseExam ? <>
                {candidateRequest.status === "PENDING" ? <p role="status">Request pending. Include it in the submitted plan for Coordinator review.</p> : null}
                <button className="secondary-button" type="button" disabled={saving} onClick={() => exitExamDialog.current.showModal()}>
                  Use {candidateRequest.status === "APPROVED" ? "approved " : "pending "}exit exam <span aria-hidden="true">→</span>
                </button>
              </> : null}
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
      <dialog className="modal-content graduation-editor-exam-dialog" ref={exitExamDialog} aria-labelledby="graduation-exam-heading">
        <h2 className="modal-title" id="graduation-exam-heading">Use exit exam</h2>
        {examCandidate ? <p><strong>{examCandidate.code}</strong> · {examCandidate.name}</p> : null}
        <p className="modal-description">Represent this failed course with the {candidateRequest?.status === "APPROVED" ? "approved" : "pending"} exit-exam request in the graduation plan.</p>
        <div className="modal-footer">
          <button className="secondary-button" type="button" onClick={() => exitExamDialog.current.close()}>Cancel</button>
          <button className="primary-button action-text-button" type="button" onClick={useExitExam}>Use exit exam</button>
        </div>
      </dialog>
      <dialog className="modal-content graduation-editor-exam-dialog" ref={requestExamDialog} aria-labelledby="graduation-request-exam-heading">
        <h2 className="modal-title" id="graduation-request-exam-heading">Request an exit exam</h2>
        {examCandidate ? <p><strong>{examCandidate.code}</strong> · {examCandidate.name}</p> : null}
        <label className="field-label" htmlFor="graduation-exit-exam-reason">Reason</label>
        <textarea id="graduation-exit-exam-reason" value={examReason} onChange={(event) => setExamReason(event.target.value)} maxLength={2000} rows={4} required />
        <p className="modal-description">The Coordinator will review this request with the submitted graduation plan.</p>
        <div className="modal-footer">
          <button className="secondary-button" type="button" disabled={requestingExam} onClick={() => requestExamDialog.current.close()}>Cancel</button>
          <button className="primary-button action-text-button" type="button" disabled={requestingExam || !examReason.trim()} onClick={submitExitExamRequest}>{requestingExam ? "Submitting…" : "Submit request"}</button>
        </div>
      </dialog>
    </main>
  );
}
