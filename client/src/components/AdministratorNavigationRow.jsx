import AdvisingStudentNavigationRow from "./AdvisingStudentNavigationRow";
import { ADMINISTRATOR_NAVIGATION_GROUPS, ADMINISTRATOR_NAVIGATION_LINKS } from "./administratorNavigation";
import "./administratorNavigationIsland.css";

export default function AdministratorNavigationRow({ home = false }) {
  return <AdvisingStudentNavigationRow groups={ADMINISTRATOR_NAVIGATION_GROUPS} trailingLinks={ADMINISTRATOR_NAVIGATION_LINKS}
    inline={home} label="Admin pages" navigationClassName="administrator-navigation view-switcher" />;
}
