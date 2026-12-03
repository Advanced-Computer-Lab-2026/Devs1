import { AdvisorNavigationRow } from "./AdvisorNavigationIsland";
import "./normalStudentNavigationIsland.css";

const destinations = [["Home", "/home"], ["Schedule", "/my/schedule"], ["Find a Room", "/rooms"], ["My Reservations", "/my/room-reservations"]];

export default function NormalStudentNavigationRow() {
  return <AdvisorNavigationRow destinations={destinations} label="Student pages" />;
}
