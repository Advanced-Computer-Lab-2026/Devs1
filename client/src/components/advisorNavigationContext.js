import { createContext, useContext } from "react";

export const ADVISOR_ISLAND_PATHS = ["/home", "/advising/students", "/advising/graduation-plans", "/advising/slot-change-requests", "/rooms", "/my/room-reservations"];
export const NORMAL_STUDENT_ISLAND_PATHS = ["/home", "/my/schedule", "/rooms", "/my/room-reservations", "/my/events", "/my/gpa-what-if", "/my/cvs", "/my/cvs/new", "/my/planner", "/my/planner/focus"];
export const AdvisorNavigationContext = createContext(null);

export function useAdvisorNavigation() {
  return useContext(AdvisorNavigationContext);
}
