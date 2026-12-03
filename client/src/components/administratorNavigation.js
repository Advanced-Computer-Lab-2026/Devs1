export const ADMINISTRATOR_NAVIGATION_GROUPS = [
  ["Academic", [["Academic Terms", "/admin/terms"], ["Course Catalogue", "/courses"], ["Course Offerings", "/admin/course-offerings"]]],
  ["Rooms", [["Find a Room", "/rooms"], ["My Room Reservations", "/my/room-reservations"], ["Reservation Requests", "/room-reservations"], ["Room Closures", "/room-closures"], ["Manage Rooms", "/admin/rooms"]]],
  ["Bachelor", [["Bachelor Catalogue", "/admin/bachelor-projects"], ["Bachelor Offerings", "/admin/bachelor-offerings"]]],
  ["Students", [["Student Directory", "/admin/students"], ["Financial Records", "/financial-records"]]],
];
export const ADMINISTRATOR_NAVIGATION_LINKS = [["Schedule History", "/admin/schedule-history"]];
export const ADMINISTRATOR_ISLAND_PATHS = ["/home", ...ADMINISTRATOR_NAVIGATION_GROUPS.flatMap(([, links]) => links.map(([, path]) => path)), ...ADMINISTRATOR_NAVIGATION_LINKS.map(([, path]) => path)];
