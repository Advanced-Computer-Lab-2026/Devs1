export const ADVISING_STUDENT_NAVIGATION_GROUPS = [
  ["Schedule", [["My Schedule", "/my/schedule"], ["My Events", "/my/events"], ["Scheduling Preferences", "/my/scheduling-preferences"], ["My Slot-Change Requests", "/my/slot-change-requests"], ["Find a Room", "/rooms"], ["My Room Reservations", "/my/room-reservations"]]],
  ["Academic", [["My Academic History", "/my/academic-history"], ["Graduation Plans & Exit Exams", "/my/graduation-plans-and-exit-exams"], ["My CVs", "/my/cvs"]]],
  ["Payments", [["Extra-Hours Requests", "/my/extra-hours-requests"], ["Payments & Deferred Charges", "/my/payment-history"], ["My Wallet", "/my/wallet"]]],
  ["Planner", [["Plan", "/my/planner"], ["Focus", "/my/planner/focus"]]],
];
export const ADVISING_STUDENT_ISLAND_PATHS = ["/home", "/my/gpa-what-if", "/my/cvs/new", ...ADVISING_STUDENT_NAVIGATION_GROUPS.flatMap(([, links]) => links.map(([, path]) => path))];
