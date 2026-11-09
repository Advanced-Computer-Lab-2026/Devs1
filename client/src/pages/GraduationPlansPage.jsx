import { useEffect, useState } from "react";
import { getMyGraduationPlans } from "../api/graduationPlanApi";
import { getApiErrorMessage } from "../api/authApi";
import { useAuth } from "../context/useAuth";
import AppPageShell from "./AppPageShell";
import { formatDateTime, termLabel } from "./advisingFormat";
import "./graduationPlans.css";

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

// Requirement 114: each account owns a separate request lifecycle. A late
// response from another account must never replace the current student's plans.
export default function GraduationPlansPage() {
  const { user } = useAuth();
  return <GraduationPlans key={`${user?.id || user?._id || ""}:${user?.role || ""}`} />;
}

function GraduationPlans() {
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
        setView({ page, attempt, data: response.data, message: "" });
      })
      .catch((error) => {
        // Requirement 114: malformed server errors must remain recoverable text.
        const fallback = "Unable to load your graduation plans.";
        const message = error === invalidResponse ? fallback : getApiErrorMessage(error, fallback);
        if (!cancelled) setView({ page, attempt, data: null,
          message: typeof message === "string" ? message : fallback });
      });
    return () => { cancelled = true; };
  }, [page, attempt]);

  const current = view?.page === page && view.attempt === attempt ? view : null;
  const loading = !current;
  const data = current?.data;
  const pagination = data?.pagination || (loading ? view?.data?.pagination : null);
  const refresh = () => setAttempt((value) => value + 1);

  return (
    <div className="graduation-plans-page">
      <AppPageShell eyebrow="ADVISING STUDENT" title="My graduation plans"
        description="View your accepted graduation plans and the courses planned for each academic term. Plans appear here after Coordinator acceptance."
        backTo="/home" backLabel="Home" wide
        actions={<button className="secondary-button" type="button" onClick={refresh} disabled={loading}>Refresh plans</button>}>
        <section className="graduation-plans-list" aria-label="Accepted graduation plans" aria-busy={loading}>
          {loading ? <p className="admin-hint loading-indicator" role="status">Loading graduation plans...</p> : null}
          {current?.message ? (
            <div className="graduation-plan-message" role="alert">
              <p>{current.message}</p>
              <button className="secondary-button" type="button" onClick={refresh}>Try again</button>
            </div>
          ) : null}
          {data ? (
            <>
              <div className="panel-header graduation-plans-heading">
                <h2 className="panel-title">Accepted graduation plans</h2>
                <span className="section-meta">{data.pagination.total} accepted · Newest first</span>
              </div>
              {data.plans.length === 0 ? (
                <section className="admin-panel">
                  <p className="admin-hint">No accepted graduation plan is available yet. Your plan will appear here after Coordinator acceptance.</p>
                </section>
              ) : data.plans.map((plan, planIndex) => (
                <article className="admin-panel graduation-plan" key={plan.id} aria-labelledby={`graduation-plan-${plan.id}`}>
                  <div className="panel-header">
                    <div>
                      <h3 className="panel-title" id={`graduation-plan-${plan.id}`}>Accepted plan {(page - 1) * PAGE_SIZE + planIndex + 1}</h3>
                      <p className="admin-hint">
                        {plan.acceptedAt && !Number.isNaN(new Date(plan.acceptedAt).getTime())
                          ? `Accepted ${formatDateTime(plan.acceptedAt)}` : "Acceptance date unavailable"}
                      </p>
                    </div>
                    {plan.detailsAvailable ? <span className="section-meta">{formatPlannedHours(plan.totalCreditHours)} planned credit hours</span> : null}
                  </div>
                  {plan.coordinatorNote ? (
                    <div className="graduation-plan-note">
                      <strong>Coordinator note</strong>
                      <p>{plan.coordinatorNote}</p>
                    </div>
                  ) : null}
                  {!plan.detailsAvailable ? (
                    <p className="graduation-plan-message" role="alert">{plan.message || "This accepted plan's details are unavailable. Please contact your advising team."}</p>
                  ) : plan.terms.length === 0 ? (
                    <p className="admin-hint">No academic terms are recorded in this accepted plan.</p>
                  ) : plan.terms.map((term, termIndex) => (
                    <section className="graduation-plan-term" key={`${term.academicTerm.id}:${termIndex}`}>
                      <div className="panel-header">
                        <h4 className="detail-label">{termLabel(term.academicTerm)}</h4>
                        <span className="section-meta">{formatPlannedHours(term.totalCreditHours)} planned credit hours</span>
                      </div>
                      {term.courses.length === 0 ? <p className="admin-hint">No courses are recorded for this term.</p> : (
                        <div className="graduation-plan-table-scroll" role="region" tabIndex={0}
                          aria-label={`Course details for ${termLabel(term.academicTerm)}`}>
                          <table className="group-table advising-table">
                            <caption className="visually-hidden">Courses planned for {termLabel(term.academicTerm)}</caption>
                            <thead><tr><th scope="col">Course code</th><th scope="col">Course name</th><th scope="col" className="num">Credit hours</th><th scope="col">Completion method</th></tr></thead>
                            <tbody>{term.courses.map((course, courseIndex) => (
                              <tr key={`${course.courseId}:${courseIndex}`}>
                                <td>{course.code}</td><td>{course.name}</td>
                                <td className="num">{formatPlannedHours(course.creditHours)}</td>
                                <td>{course.viaExitExam ? "Exit exam" : "Course"}</td>
                              </tr>
                            ))}</tbody>
                          </table>
                        </div>
                      )}
                    </section>
                  ))}
                </article>
              ))}
            </>
          ) : null}
          {pagination?.totalPages > 1 ? (
            <nav className="graduation-plans-pagination" aria-label="Graduation plan pages" aria-busy={loading}>
              <button className="secondary-button" type="button" onClick={() => setPage(page - 1)} disabled={loading || page <= 1}>Previous</button>
              <span className="admin-hint">Page {page} of {pagination.totalPages}</span>
              <button className="secondary-button" type="button" onClick={() => setPage(page + 1)} disabled={loading || page >= pagination.totalPages}>Next</button>
            </nav>
          ) : null}
        </section>
      </AppPageShell>
    </div>
  );
}
