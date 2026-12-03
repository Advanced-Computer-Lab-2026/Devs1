export const COORDINATOR_NAVIGATION_GROUPS = [
  ["Action Required", [["Pending work", "/coordinator/pending-work"], ["Reservation Requests", "/room-reservations"], ["Mandatory-course removals", "/coordinator/mandatory-course-removal-requests"]]],
  ["Students", [["Student Directory", "/coordinator/students"], ["Graduation Plans", "/coordinator/graduation-plans"]]],
  ["Schedules", [["Schedule activity history", "/coordinator/schedule-history"], ["Standard Schedule Templates", "/coordinator/standard-schedules"], ["Slot-Change Requests", "/advising/slot-change-requests"], ["Find a Room", "/rooms"], ["My Room Reservations", "/my/room-reservations"], ["Room Closures", "/room-closures"]]],
  ["Extra Hours", [["Extra-hours requests", "/coordinator/extra-hours-requests"], ["Extra-hours Financial Records", "/financial-records"]]],
];
export const COORDINATOR_ISLAND_PATHS = ["/home", ...COORDINATOR_NAVIGATION_GROUPS.flatMap(([, links]) => links.map(([, path]) => path))];
