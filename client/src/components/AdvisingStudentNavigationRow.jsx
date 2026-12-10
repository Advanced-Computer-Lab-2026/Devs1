import { useEffect, useRef } from "react";
import { NavLink, useLocation } from "react-router-dom";
import AdvisorNavigationIsland, { AdvisorNavigationRow } from "./AdvisorNavigationIsland";
import { useAdvisorNavigation } from "./advisorNavigationContext";
import { ADVISING_STUDENT_NAVIGATION_GROUPS } from "./advisingStudentNavigation";
import "./advisingStudentNavigationIsland.css";

export default function AdvisingStudentNavigationRow({ groups = ADVISING_STUDENT_NAVIGATION_GROUPS, label = "Student pages", trailingLinks = [], leadingLinks = [], inline = false, navigationClassName = "advising-home-navigation view-switcher" }) {
  const { pathname } = useLocation();
  const { message } = useAdvisorNavigation();
  const items = useRef(null);
  useEffect(() => {
    const element = items.current;
    const close = (event) => {
      const menu = element.querySelector("details[open]");
      if (!menu) return;
      if (event.type === "keydown") {
        if (event.key !== "Escape") return;
        menu.open = false; menu.querySelector("summary").focus();
      } else if (!menu.contains(event.target)) menu.open = false;
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("focusin", close);
    element.addEventListener("keydown", close);
    return () => { document.removeEventListener("pointerdown", close); document.removeEventListener("focusin", close); element.removeEventListener("keydown", close); };
  }, []);
  useEffect(() => { items.current?.querySelectorAll("details[open]").forEach(menu => { menu.open = false; }); }, [pathname, message]);
  const Frame = inline ? AdvisorNavigationIsland : AdvisorNavigationRow;
  return <Frame label={label} navigationClassName={navigationClassName}>
    <div className="advising-student-navigation-items" ref={items}>
      <NavLink className="admin-nav-item" to="/home" end data-navigation-current={pathname === "/home"}>Home</NavLink>
      {leadingLinks.map(([title, path]) => <NavLink key={path} className="admin-nav-item" to={path} end={path !== "/my/cvs"} data-navigation-current={pathname === path || (path === "/my/cvs" && pathname.startsWith(`${path}/`))}>{title}</NavLink>)}
      {groups.map(([label, links]) => {
        const current = links.some(([, path]) => path === pathname || pathname.startsWith(`${path}/`));
        return <details className="admin-nav-group" key={label} name="student-navigation">
          <summary className={`admin-nav-item${current ? " is-current" : ""}`} data-navigation-current={current}>
            {label}<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6" /></svg>
          </summary>
          <ul className="admin-nav-dropdown">{links.map(([title, path]) => <li key={path}><NavLink to={path} end={path !== "/my/cvs"}>{title}</NavLink></li>)}</ul>
        </details>;
      })}
      {trailingLinks.map(([title, path]) => <NavLink key={path} className="admin-nav-item" to={path} end data-navigation-current={pathname === path}>{title}</NavLink>)}
    </div>
  </Frame>;
}
