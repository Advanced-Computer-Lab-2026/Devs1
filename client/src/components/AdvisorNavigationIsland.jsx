import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { useAdvisorNavigation } from "./advisorNavigationContext";
import "./advisorNavigationIsland.css";

const links = [
  ["Home", "/home"],
  ["Advising students", "/advising/students"],
  ["Graduation plans", "/advising/graduation-plans"],
  ["Slot-change requests", "/advising/slot-change-requests"],
];

const roomLinks = [
  ["Find a Room", "/rooms"],
  ["My Reservations", "/my/room-reservations"],
];

export default function AdvisorNavigationIsland({ destinations = links, roomDestinations = roomLinks, label = "Advisor pages", children, navigationClassName = "" }) {
  const { pathname } = useLocation();
  const { message, dismiss, setPaused } = useAdvisorNavigation();
  const navigationRef = useRef(null);
  const roomGroupRef = useRef(null);
  const roomToggleRef = useRef(null);
  const dismissRef = useRef(null);
  const restoreFocus = useRef(false);
  const [roomOpen, setRoomOpen] = useState(false);
  const hasRoomGroup = !children && destinations === links && roomDestinations?.length > 0;
  const isRoomCurrent = hasRoomGroup && roomDestinations.some(([, path]) => path === pathname);

  useLayoutEffect(() => {
    if (message && navigationRef.current?.contains(document.activeElement)) {
      restoreFocus.current = true;
      dismissRef.current?.focus();
    } else if (!message && restoreFocus.current) {
      restoreFocus.current = false;
      const navigation = navigationRef.current;
      (navigation?.querySelector("[data-navigation-current='true']") || navigation?.querySelector("[aria-current='page']") || navigation?.querySelector("a"))?.focus();
    }
  }, [message]);

  useEffect(() => () => setPaused(false), [setPaused]);

  useEffect(() => {
    if (!roomOpen) return undefined;
    const close = (event) => {
      const menu = roomGroupRef.current;
      if (!menu) return;
      if (event.type === "keydown") {
        if (event.key !== "Escape") return;
        setRoomOpen(false);
        roomToggleRef.current?.focus();
      } else if (!menu.contains(event.target)) {
        setRoomOpen(false);
      }
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("focusin", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("focusin", close);
      document.removeEventListener("keydown", close);
    };
  }, [roomOpen]);

  const showRoomDropdown = hasRoomGroup && roomOpen && !message;

  return <div className={`advisor-navigation-shell${message ? " is-message" : ""}`}
    onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}
    onFocusCapture={() => setPaused(true)} onBlurCapture={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setPaused(false); }}>
    <div className="advisor-nav advisor-navigation-island" data-state={message?.type || "navigation"}>
      <nav className={children ? `advisor-island-custom-links ${navigationClassName}` : `advisor-island-links${hasRoomGroup ? " has-room-group" : ""}`} aria-label={label} ref={navigationRef} aria-hidden={Boolean(message)} inert={Boolean(message)}>
        {children || <>
          {destinations.map(([itemLabel, to]) => <NavLink key={to} to={to} end={to !== "/my/cvs"} className={to === "/home" ? "advisor-island-home-link" : undefined} onClick={() => setRoomOpen(false)}>
            {to === "/home" ? <svg className="advisor-island-home-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="m3 11 9-8 9 8M5 10v11h5v-7h4v7h5V10" /></svg> : null}
            <span>{itemLabel}</span>
          </NavLink>)}
          {hasRoomGroup && (
            <div className={`advisor-room-group${showRoomDropdown ? " is-open" : ""}`} ref={roomGroupRef}>
              <button
                ref={roomToggleRef}
                type="button"
                className={`advisor-room-summary${isRoomCurrent ? " is-current" : ""}`}
                data-navigation-current={isRoomCurrent}
                aria-expanded={showRoomDropdown}
                aria-haspopup="true"
                onClick={() => setRoomOpen((open) => !open)}
              >
                <span>Room</span>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
              </button>
              {showRoomDropdown && (
                <ul className="advisor-room-dropdown">
                  {roomDestinations.map(([title, path]) => (
                    <li key={path}>
                      <NavLink to={path} end onClick={() => setRoomOpen(false)}>{title}</NavLink>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </>}
      </nav>
      {message ? <div className={`advisor-island-message${message.icon === "notification" ? " is-notification" : ""}${message.kind === "academic-standing" ? " is-academic-warning" : ""}`} key={message.id} role={message.type === "error" ? "alert" : "status"} aria-atomic="true">
        <span className={`advisor-island-status-icon status-${message.type}`} aria-hidden="true">{message.icon === "notification" ? <svg className="advisor-island-notification-bell" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" /></svg> : message.type === "loading" ? "" : message.type === "success" ? "✓" : message.type === "error" || message.type === "warning" ? "!" : "i"}</span>
        <div className="advisor-island-message-copy" title={[message.title, message.description].filter(Boolean).join(". ")}>
          <strong>{message.title}</strong>{message.description ? <span>{message.description}</span> : null}
        </div>
        {message.button ? <button className="advisor-island-message-action" type="button" onClick={() => { dismiss(message.id); message.button.onClick?.(); }}>{message.button.title}</button> : null}
        <button ref={dismissRef} className="advisor-island-dismiss" type="button" aria-label="Dismiss message and restore navigation" onClick={() => dismiss(message.id)}>×</button>
      </div> : null}
    </div>
  </div>;
}

export function AdvisorNavigationRow({ destinations, label, children, navigationClassName }) {
  return <div className="advisor-nav-row advisor-navigation-row">
    <div className="advisor-nav-notch advisor-navigation-notch"><div className="advisor-nav-cutout advisor-navigation-cutout"><AdvisorNavigationIsland destinations={destinations} label={label} navigationClassName={navigationClassName}>{children}</AdvisorNavigationIsland></div></div>
    <div className="advisor-nav-fill advisor-navigation-fill" aria-hidden="true" />
  </div>;
}
