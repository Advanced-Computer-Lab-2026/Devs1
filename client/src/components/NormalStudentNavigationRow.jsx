import { AdvisorNavigationRow } from "./AdvisorNavigationIsland";
import "./normalStudentNavigationIsland.css";

const destinations = [["Home", "/home"], ["Schedule", "/my/schedule"], ["Planner", "/my/planner"]];

export default function NormalStudentNavigationRow() {
  return <AdvisorNavigationRow destinations={destinations} label="Student pages" />;
}
