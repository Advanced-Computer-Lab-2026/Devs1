import { AdvisorNavigationRow } from "./AdvisorNavigationIsland";
import "./normalStudentNavigationIsland.css";

const destinations = [["Home", "/home"], ["Schedule", "/my/schedule"], ["Events", "/my/events"]];

export default function NormalStudentNavigationRow() {
  return <AdvisorNavigationRow destinations={destinations} label="Student pages" />;
}
