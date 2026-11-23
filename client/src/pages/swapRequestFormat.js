import { formatDateTime, termLabel } from "./advisingFormat";

export const requestFrom = (request) => request.currentOptionLabel || `Lecture ${request.currentGroupNumber ?? "—"}`;

export function requestDestinations(request) {
  if (request.status === "COMPLETED" && request.completedOptionLabel) return [request.completedOptionLabel];
  if (request.desiredOptionLabels?.length) return request.desiredOptionLabels;
  if (request.desiredOptions?.length) return request.desiredOptions.map((option) => {
    const groups = option.selectedGroups || [];
    const lectures = [...new Set(groups.map((group) => group.lectureGroupNumber).filter(Boolean))];
    const tutorials = [...new Set(groups.map((group) => group.tutorialGroupNumber).filter(Boolean))];
    return `Lecture ${lectures.length === 1 ? lectures[0] : option.groupNumber}${tutorials.length === 1 ? ` · Tutorial ${tutorials[0]}` : tutorials.length > 1 ? ` · Tutorials ${tutorials.join(", ")}` : ""}`;
  });
  return (request.desiredGroupNumbers || []).map((group) => `Lecture ${group}`);
}

export const requestTerm = (request) => termLabel(request.academicTerm) || "Term unavailable";
export const requestStatus = (request) => request.status || "OPEN";
export const requestStatusLabel = (request) => requestStatus(request).toLowerCase().replaceAll("_", " ").replace(/^./, (letter) => letter.toUpperCase());
export const requestDateTime = (value) => value && !Number.isNaN(new Date(value).getTime()) ? formatDateTime(value) : "Not available";
