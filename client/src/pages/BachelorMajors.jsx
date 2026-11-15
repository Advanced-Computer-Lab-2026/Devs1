import { MAJOR_LABELS } from "./advisingFormat";

export function ProjectMajorTags({ majors }) {
  return (
    <div className="bachelor-major-tags">
      {majors.map((value) => (
        <span className="bachelor-major-tag" key={value}>{MAJOR_LABELS[value] || value}</span>
      ))}
    </div>
  );
}

export function BachelorMajorFilter({ selectedMajors, setSelectedMajors }) {
  return (
    <fieldset className="bachelor-major-filter">
      <legend>Major</legend>
      <div className="bachelor-major-filter-buttons">
        {Object.entries(MAJOR_LABELS).map(([value, label]) => (
          <button
            className="advisor-plan-action"
            key={value}
            type="button"
            aria-pressed={selectedMajors.includes(value)}
            onClick={() => setSelectedMajors((current) => current.includes(value)
              ? current.filter((item) => item !== value)
              : [...current, value])}
          >
            {label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}
