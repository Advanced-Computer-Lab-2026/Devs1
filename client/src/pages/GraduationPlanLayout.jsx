import { Children, useEffect, useId, useRef, useState } from "react";
import { formatHours } from "./advisingFormat";
import "./graduationPlanBuilder.css";

export function GraduationPlanHeader({ title, titleId, heading: Heading = "h1", back, action }) {
  return (
    <header className="graduation-editor-header">
      {back ? (
        <div className="graduation-editor-back-slot">
          <div className="graduation-editor-back">{back}</div>
        </div>
      ) : null}
      <div className="graduation-editor-heading">
        <Heading className="graduation-editor-title" id={titleId}>{title}</Heading>
        {action}
      </div>
    </header>
  );
}

export function GraduationPlanGrid({ summary, emptyMessage, children }) {
  return (
    <div className="graduation-editor-table">
      <div className="graduation-editor-columns">
        <span>Season</span>
        <div><span>Courses</span><small>{summary}</small></div>
      </div>
      {emptyMessage ? <p className="graduation-builder-empty">{emptyMessage}</p> : null}
      <div className="graduation-builder-term-list">{children}</div>
    </div>
  );
}

function GraduationPlanCourseStrip({ children }) {
  const stripId = useId();
  const stripRef = useRef(null);
  const previousRef = useRef(null);
  const nextRef = useRef(null);
  const [edges, setEdges] = useState({ previous: false, next: false });

  useEffect(() => {
    const strip = stripRef.current;
    const updateEdges = () => {
      const previous = strip.scrollLeft > 1;
      const next = strip.scrollWidth - strip.clientWidth - strip.scrollLeft > 1;
      if ((!previous && document.activeElement === previousRef.current) ||
          (!next && document.activeElement === nextRef.current)) {
        strip.focus({ preventScroll: true });
      }
      setEdges((current) => current.previous === previous && current.next === next ? current : { previous, next });
    };

    const observer = new ResizeObserver(updateEdges);
    observer.observe(strip);
    for (const card of strip.children) observer.observe(card);
    strip.addEventListener("scroll", updateEdges, { passive: true });
    return () => {
      observer.disconnect();
      strip.removeEventListener("scroll", updateEdges);
    };
  }, [children]);

  const scroll = (direction) => {
    const strip = stripRef.current;
    const stripLeft = strip.getBoundingClientRect().left;
    const offsets = Array.from(strip.children, (card) => card.getBoundingClientRect().left - stripLeft);
    const offset = direction > 0 ? offsets.find((left) => left > 1) : offsets.findLast((left) => left < -1);
    strip.scrollBy({
      left: offset ?? direction * strip.clientWidth,
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
    });
  };

  return (
    <div className="graduation-course-strip">
      <div className="graduation-course-strip-viewport">
        <div ref={stripRef} id={stripId} className="graduation-builder-placed-grid" role="group" aria-label="Planned courses" tabIndex={0}>
          {children}
        </div>
      </div>
      {edges.previous ? (
        <div className="graduation-course-strip-edge is-previous">
          <button ref={previousRef} type="button" aria-label="Previous courses" aria-controls={stripId} onClick={() => scroll(-1)}>
            <svg viewBox="0 0 18 18" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="m10 5-4 4 4 4" />
            </svg>
          </button>
        </div>
      ) : null}
      {edges.next ? (
        <div className="graduation-course-strip-edge is-next">
          <button ref={nextRef} type="button" aria-label="Next courses" aria-controls={stripId} onClick={() => scroll(1)}>
            <svg viewBox="0 0 18 18" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="m8 5 4 4-4 4" />
            </svg>
          </button>
        </div>
      ) : null}
    </div>
  );
}

export function GraduationPlanSeason({ term, className = "", dropLabel, creditSummary, emptyLabel, children, ...dragHandlers }) {
  return (
    <section className={`graduation-builder-term ${className}`} aria-label={`${term.season} ${term.academicYear}`} {...dragHandlers}>
      <div className="graduation-builder-season">
        <span>{term.season}</span><strong>{term.academicYear}</strong>
        <div className="graduation-builder-hours">{creditSummary}</div>
        {dropLabel ? <small className="graduation-editor-drop-label">{dropLabel}</small> : null}
      </div>
      <div className="graduation-builder-course-area">
        {Children.count(children) ? (
          <GraduationPlanCourseStrip>{children}</GraduationPlanCourseStrip>
        ) : <p className="graduation-builder-drop-hint">{emptyLabel}</p>}
      </div>
    </section>
  );
}

export function GraduationPlanCourseCard({ course, className, offeringLabel, onRemove, prerequisiteWarning, children, ...dragHandlers }) {
  const credits = Number.isFinite(course.creditHours) ? (
    <span className="graduation-course-credits" title="Credit hours">
      {formatHours(course.creditHours)}<span className="visually-hidden"> credit hours</span>
    </span>
  ) : null;
  const details = <>
    <span>{course.name}</span>
    {prerequisiteWarning ? <small className="graduation-prereq-warning">{prerequisiteWarning}</small> : null}
    {children}
  </>;

  return (
    <article className={`graduation-course-card ${className}${course.status === "FAILED" ? " is-failed" : ""}${onRemove ? " is-editable" : ""}${prerequisiteWarning ? " is-prerequisite-invalid" : ""}`} {...dragHandlers}>
      {offeringLabel || onRemove ? (
        <div className="graduation-course-card-meta">
          {offeringLabel ? (
            <small className="graduation-course-offering">
              <span className="visually-hidden">Offered: </span>{offeringLabel}
            </small>
          ) : null}
          {credits}
          {onRemove ? (
            <button className="graduation-course-remove" type="button" aria-label={`Remove ${course.code} from plan`} onClick={onRemove}>
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                <path d="m6 6 12 12M18 6 6 18" />
              </svg>
            </button>
          ) : null}
        </div>
      ) : null}
      <div className="graduation-course-card-heading">
        <strong>{course.code}</strong>
        {!offeringLabel && !onRemove ? credits : null}
      </div>
      {onRemove ? (
        <div className="graduation-course-card-details">{details}</div>
      ) : details}
    </article>
  );
}
