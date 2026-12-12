import AdvisingStudentNavigationRow from "./AdvisingStudentNavigationRow";
import "./normalStudentNavigationIsland.css";

const groups = [
  ["Room", [["Find a Room", "/rooms"], ["My Reservations", "/my/room-reservations"]]],
  ["Planner", [["Plan", "/my/planner"], ["Focus", "/my/planner/focus"]]],
];
const leadingLinks = [["Schedule", "/my/schedule"], ["Events", "/my/events"], ["GPA What-If", "/my/gpa-what-if"], ["My CVs", "/my/cvs"]];

export default function NormalStudentNavigationRow() {
  return <AdvisingStudentNavigationRow groups={groups} leadingLinks={leadingLinks} label="Student pages" navigationClassName="normal-student-navigation" />;
}
