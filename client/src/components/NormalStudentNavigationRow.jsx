import AdvisingStudentNavigationRow from "./AdvisingStudentNavigationRow";
import "./normalStudentNavigationIsland.css";

const groups = [["Room", [["Find a Room", "/rooms"], ["My Reservations", "/my/room-reservations"]]]];
const leadingLinks = [["Schedule", "/my/schedule"]];

export default function NormalStudentNavigationRow() {
  return <AdvisingStudentNavigationRow groups={groups} leadingLinks={leadingLinks} label="Student pages" navigationClassName="normal-student-navigation" />;
}
