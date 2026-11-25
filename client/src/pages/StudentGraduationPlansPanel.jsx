import ContentSkeleton from "../components/ContentSkeleton";
import { useEffect, useRef, useState } from "react";
import { getMyGraduationPlans } from "../api/graduationPlanApi";
import { getApiErrorMessage } from "../api/authApi";
import { formatDateTime } from "./advisingFormat";
import { GraduationPlanCourseCard, GraduationPlanGrid, GraduationPlanSeason } from "./GraduationPlanLayout";

const PAGE_SIZE = 10;
// Accepted plans retain their recorded credit precision, including fractions.
const formatPlannedHours = (hours) => String(hours);
const validHours = (value) => Number.isFinite(value) && value >= 0;
const validPlan = (plan) => plan && typeof plan.id === "string" && typeof plan.detailsAvailable === "boolean" &&
  (plan.acceptedAt === null || typeof plan.acceptedAt === "string") && typeof plan.message === "string" &&
  typeof plan.coordinatorNote === "string" && Array.isArray(plan.terms) &&
  (!plan.detailsAvailable ? plan.totalCreditHours === null && plan.terms.length === 0 :
    (validHours(plan.totalCreditHours) && plan.terms.every((term) =>
    term?.academicTerm && typeof term.academicTerm.id === "string" &&
    typeof term.academicTerm.academicYear === "string" && typeof term.academicTerm.season === "string" &&
    validHours(term.totalCreditHours) && Array.isArray(term.courses) && term.courses.every((course) =>
      course && typeof course.courseId === "string" && typeof course.code === "string" &&
      typeof course.name === "string" && validHours(course.creditHours) && typeof course.viaExitExam === "boolean"))));
const validPage = (data, page) => Array.isArray(data?.plans) &&
  data.plans.every(validPlan) &&
  data.pagination?.page === page && data.pagination.limit === PAGE_SIZE &&
  Number.isSafeInteger(data.pagination.total) && data.pagination.total >= 0 &&
  data.pagination.totalPages === Math.ceil(data.pagination.total / PAGE_SIZE) &&
  // Requirement 114: inconsistent counts must not masquerade as an empty or
  // complete collection, including after an acceptance changes between reads.
  data.plans.length === Math.min(PAGE_SIZE, Math.max(0, data.pagination.total - (page - 1) * PAGE_SIZE)) &&
  new Set(data.plans.map((plan) => plan.id)).size === data.plans.length;

export default function StudentGraduationPlansPanel({ refreshVersion, onLoadingChange, headerLeading }) {
  const [page, setPage] = useState(1);
  const [attempt, setAttempt] = useState(0);
  const [view, setView] = useState(null);

  useEffect(() => {
    let cancelled = false;
    const invalidResponse = new Error("Invalid graduation-plan response.");
    getMyGraduationPlans(page, PAGE_SIZE)
      .then((response) => {
        if (cancelled) return;
        if (!validPage(response.data, page)) throw invalidResponse;
        // Acceptance can change between visits. Return to an available page
        // instead of showing an empty page as an empty collection.
        const lastPage = Math.max(1, response.data.pagination.totalPages);
        if (page > lastPage) {
          setAttempt((value) => value + 1);
          setPage(lastPage);
          return;
        }
        setView({ page, attempt, refreshVersion, data: response.data, message: "" });
      })
      .catch((error) => {
        // Requirement 114: malformed server errors must remain recoverable text.
        const fallback = "Unable to load your graduation plans.";
        const message = error === invalidResponse ? fallback : getApiErrorMessage(error, fallback);
        if (!cancelled) setView({ page, attempt, refreshVersion, data: null,
          message: typeof message === "string" ? message : fallback });
      });
    return () => { cancelled = true; };
  }, [page, attempt, refreshVersion]);

  const current = view?.page === page && view.attempt === attempt && view.refreshVersion === refreshVersion ? view : null;
  const loading = !current;
  useEffect(() => { onLoadingChange(loading); }, [loading, onLoadingChange]);
  const data = current?.data;
  const pagination = data?.pagination || (loading ? view?.data?.pagination : null);
  const refresh = () => setAttempt((value) => value + 1);

  const scrollRef = useRef(null);
  const pageTo = (nextPage) => { setPage(nextPage); scrollRef.current?.scrollTo({ top: 0 }); };
  return (
    <section className="student-academic-column student-graduation-column" aria-labelledby="student-graduation-heading" aria-busy={loading}>
      <header className="student-academic-column-header">
        {headerLeading}
        <div className="student-academic-column-heading"><h2 id="student-graduation-heading">Graduation plans</h2></div>
      </header>
      <div ref={scrollRef} className="student-academic-column-body directory-scrollbar" role="region" aria-label="Accepted graduation plans" tabIndex={0}>
        {loading && <ContentSkeleton variant="cards" cards={2} label="Loading graduation plans..." />}
        {current?.message && <div className="student-academic-message" role="alert"><p>{current.message}</p><button type="button" className="student-academic-refresh" onClick={refresh}>Try again</button></div>}
        {data?.plans.length === 0 && <p className="student-academic-empty">No accepted graduation plan is available yet. Your plan will appear here after Coordinator acceptance.</p>}
        {data?.plans.map((plan, planIndex) => (
          <article className="student-graduation-plan-card" key={plan.id} aria-labelledby={`graduation-plan-${plan.id}`}>
            <header className="student-academic-card-heading">
              <div><h3 id={`graduation-plan-${plan.id}`}>Accepted plan {(page - 1) * PAGE_SIZE + planIndex + 1}</h3>
                <p>{plan.acceptedAt && !Number.isNaN(new Date(plan.acceptedAt).getTime()) ? `Accepted ${formatDateTime(plan.acceptedAt)}` : "Acceptance date unavailable"}</p></div>
              {plan.detailsAvailable && <span>{formatPlannedHours(plan.totalCreditHours)} planned credit hours</span>}
            </header>
            {!plan.detailsAvailable ? <p className="student-academic-message" role="alert">{plan.message || "This accepted plan's details are unavailable. Please contact your advising team."}</p> : (
              <GraduationPlanGrid summary={`${plan.terms.reduce((count, term) => count + term.courses.length, 0)} courses planned`}
                emptyMessage={plan.terms.length ? "" : "No academic terms are recorded in this accepted plan."}>
                {plan.terms.map((term, termIndex) => (
                  <GraduationPlanSeason key={`${term.academicTerm.id}:${termIndex}`} term={term.academicTerm}
                    creditSummary={`${formatPlannedHours(term.totalCreditHours)} hrs planned`} emptyLabel="No courses planned">
                    {term.courses.map((course, courseIndex) => <GraduationPlanCourseCard key={`${course.courseId}:${courseIndex}`} course={course} className="is-placed is-read-only">
                      {course.viaExitExam && <small className="student-plan-exit-method">Exit exam</small>}
                    </GraduationPlanCourseCard>)}
                  </GraduationPlanSeason>
                ))}
              </GraduationPlanGrid>
            )}
            {plan.coordinatorNote && <p className="graduation-builder-response-note student-academic-coordinator-note"><strong>Coordinator note</strong><span>{plan.coordinatorNote}</span></p>}
          </article>
        ))}
      </div>
      {pagination?.totalPages > 1 && <nav className="student-academic-pagination" aria-label="Graduation plan pages" aria-busy={loading}>
        <button type="button" onClick={() => pageTo(page - 1)} disabled={loading || page <= 1}>Previous</button>
        <span>Page {page} of {pagination.totalPages}</span>
        <button type="button" onClick={() => pageTo(page + 1)} disabled={loading || page >= pagination.totalPages}>Next</button>
      </nav>}
    </section>
  );
}
