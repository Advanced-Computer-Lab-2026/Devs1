import ContentSkeleton, { SkeletonLine } from "../components/ContentSkeleton";
import "./plannerSkeleton.css";

export default function PlannerSkeleton({ variant = "tasks", label = "Loading tasks…", columns = 7 }) {
  let content;
  if (variant === "calendar" || variant === "calendar-month") {
    const grid = { gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` };
    content = <div className="planner-skeleton-calendar"><div className="planner-skeleton-calendar-head" style={grid}>{Array.from({ length: columns }, (_, index) => <SkeletonLine key={index} width="52%" />)}</div>{variant === "calendar-month" ? <div className="planner-skeleton-month-grid">{Array.from({ length: 42 }, (_, index) => <div key={index}><SkeletonLine width="28%" />{index % 3 === 0 && <SkeletonLine width="85%" />}</div>)}</div> : <div className="planner-skeleton-calendar-grid" style={grid}>{Array.from({ length: columns }, (_, index) => <div key={index}><span className="skeleton-block planner-skeleton-calendar-event" style={{ marginTop: `${20 + index % 3 * 36}px`, height: `${50 + index % 2 * 30}px` }} /><span className="skeleton-block planner-skeleton-calendar-event" style={{ marginTop: `${34 + index % 2 * 35}px` }} /></div>)}</div>}</div>;
  } else if (variant === "timer") {
    content = <div className="planner-skeleton-timer"><div><SkeletonLine width="54%" /><SkeletonLine width="75%" className="planner-skeleton-digits" /><SkeletonLine width="44%" /></div><span className="skeleton-block planner-skeleton-dial" /></div>;
  } else if (variant === "details") {
    content = <div className="planner-skeleton-details"><SkeletonLine width="72%" className="planner-skeleton-title" /><SkeletonLine width="30%" /><SkeletonLine /><SkeletonLine width="82%" /><div>{Array.from({ length: 4 }, (_, index) => <div key={index}><SkeletonLine width="45%" /><SkeletonLine width="78%" /></div>)}</div></div>;
  } else if (variant === "categories") {
    content = <div className="planner-skeleton-categories">{[70, 55, 80].map(width => <div key={width}><span className="skeleton-block planner-skeleton-checkbox" /><SkeletonLine width={`${width}%`} /></div>)}</div>;
  } else {
    content = <div className={`planner-skeleton-cards planner-skeleton-cards-${variant}`}>{Array.from({ length: 4 }, (_, index) => <div className="planner-skeleton-card" key={index}><div><SkeletonLine width={`${[72, 88, 58, 78][index]}%`} /><SkeletonLine width="46%" className="skeleton-caption-line" />{variant === "sessions" && <SkeletonLine width="60%" className="skeleton-caption-line" />}</div><span className="skeleton-block planner-skeleton-circle" /></div>)}</div>;
  }
  return <ContentSkeleton variant={`planner-${variant}`} label={label}>{content}</ContentSkeleton>;
}
