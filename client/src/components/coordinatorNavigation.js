export const COORDINATOR_NAVIGATION_GROUPS = [
  ["Action Required", [["Pending work", "/coordinator/pending-work"], ["Mandatory-course removals", "/coordinator/mandatory-course-removal-requests"]]],
  ["Students", [["Student Directory", "/coordinator/students"], ["Graduation Plans", "/coordinator/graduation-plans"]]],
  ["Schedules", [["Schedule activity history", "/coordinator/schedule-history"], ["Standard Schedule Templates", "/coordinator/standard-schedules"], ["Slot-Change Requests", "/advising/slot-change-requests"], ["Find a Room", "/rooms"]]],
  ["Extra Hours", [["Extra-hours requests", "/coordinator/extra-hours-requests"], ["Extra-hours Financial Records", "/financial-records"]]],
];
export const COORDINATOR_ISLAND_PATHS = ["/home", ...COORDINATOR_NAVIGATION_GROUPS.flatMap(([, links]) => links.map(([, path]) => path))];
