import { useEffect, useLayoutEffect, useRef } from "react";
import { useLocation } from "react-router-dom";
import { useAuth } from "../context/useAuth";
import { ADMINISTRATOR_ISLAND_PATHS } from "./administratorNavigation";

// Animate the new live capsule from its previous route position. Menus remain
// interactive and keep their final dimensions throughout the translation.
export default function AdministratorNavigationMotion() {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const previous = useRef(null);
  const enabled = user?.role === "ADMINISTRATOR" && ADMINISTRATOR_ISLAND_PATHS.includes(pathname);
  useEffect(() => {
    const remember = () => {
      const current = previous.current;
      if (current?.element.isConnected) current.rect = current.element.getBoundingClientRect();
    };
    document.addEventListener("pointerdown", remember, true);
    document.addEventListener("keydown", remember, true);
    window.addEventListener("popstate", remember);
    window.addEventListener("scroll", remember, true);
    return () => {
      document.removeEventListener("pointerdown", remember, true);
      document.removeEventListener("keydown", remember, true);
      window.removeEventListener("popstate", remember);
      window.removeEventListener("scroll", remember, true);
    };
  }, []);
  useLayoutEffect(() => {
    const element = enabled && document.querySelector('.administrator-island-page .advisor-navigation-shell');
    if (!element) { previous.current = null; return; }
    const from = previous.current;
    const rect = element.getBoundingClientRect();
    const current = { element, rect, pathname, viewport: window.innerWidth };
    previous.current = current;
    let animation;
    const observer = new ResizeObserver(() => {
      if (!animation || animation.playState !== "running") current.rect = element.getBoundingClientRect();
    });
    observer.observe(element);
    if (from && from.pathname !== pathname && from.viewport === window.innerWidth && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const dx = from.rect.x - rect.x;
      const dy = from.rect.y - rect.y;
      if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
        animation = element.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "translate(0, 0)" }], {
          duration: 420, easing: "cubic-bezier(.2,.8,.2,1)",
        });
        animation.finished.then(() => { current.rect = element.getBoundingClientRect(); }).catch(() => {});
      }
    }
    return () => { observer.disconnect(); animation?.cancel(); };
  }, [enabled, pathname]);
  return null;
}
