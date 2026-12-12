import { useAuth } from "../context/useAuth";
import AdvisingStudentNavigationRow from "./AdvisingStudentNavigationRow";
import NormalStudentNavigationRow from "./NormalStudentNavigationRow";
import "./plannerNavigation.css";

export default function PlannerNavigationRow() {
  const { user } = useAuth();
  return user?.studentType === "ADVISING" ? <AdvisingStudentNavigationRow /> : <NormalStudentNavigationRow />;
}
