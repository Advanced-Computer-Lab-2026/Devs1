import AdvisingStudentNavigationRow from "./AdvisingStudentNavigationRow";
import "./normalStudentNavigationIsland.css";

const groups = [["Planner", [["Plan", "/my/planner"], ["Focus", "/my/planner/focus"]]]];
const leadingLinks = [["Schedule", "/my/schedule"], ["GPA What-If", "/my/gpa-what-if"], ["My CVs", "/my/cvs"]];

export default function NormalStudentNavigationRow() {
  return <AdvisingStudentNavigationRow groups={groups} leadingLinks={leadingLinks} label="Student pages" navigationClassName="normal-student-navigation" />;
}
