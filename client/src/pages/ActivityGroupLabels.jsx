const displayNumber = (value) => value ?? "—";

export default function ActivityGroupLabels({ activity }) {
  const label = activity.type === "LECTURE"
    ? "Lecture group"
    : activity.type === "TUTORIAL"
      ? "Tutorial group"
      : "Lab group";
  const number = activity.type === "LECTURE"
    ? activity.lectureGroupNumber
    : activity.type === "TUTORIAL"
      ? activity.tutorialGroupNumber
      : activity.labGroupNumber;

  return (
    <div className="activity-groups" aria-label="Assigned schedule groups">
      <span>{label} {displayNumber(number)}</span>
    </div>
  );
}
