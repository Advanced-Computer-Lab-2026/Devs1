import { useLayoutEffect } from "react";

export default function useAdvisingFocusNavigationLayout(gridRef, active = true) {
  useLayoutEffect(() => {
    const grid = gridRef.current;
    if (!active || !grid?.closest(".advising-student-island-page")) return;
    const navigation = grid.querySelector(".planner-focus-navigation, .planner-route-focus-navigation");
    const details = grid.querySelector(".planner-focus-details, .planner-route-focus-details");
    if (!navigation || !details) return;
    let frame;
    const update = () => {
      const nav = navigation.getBoundingClientRect(), panel = details.getBoundingClientRect();
      const height = Math.max(0, nav.bottom - panel.top);
      const overlap = height > 0 && nav.top < panel.bottom ? Math.max(0, nav.right - panel.left) : 0;
      const values = { "--advising-focus-nav-overhang": `${Math.ceil(overlap)}px`, "--advising-focus-nav-height": `${Math.ceil(height)}px`, "--advising-focus-navigation-height": `${Math.ceil(nav.height)}px` };
      for (const [key, value] of Object.entries(values)) if (grid.style.getPropertyValue(key) !== value) grid.style.setProperty(key, value);
      grid.toggleAttribute("data-navigation-overhang", overlap > 0);
    };
    const schedule = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(update); };
    const observer = new ResizeObserver(schedule);
    observer.observe(grid); observer.observe(navigation); observer.observe(details);
    update();
    return () => {
      observer.disconnect(); cancelAnimationFrame(frame);
      grid.style.removeProperty("--advising-focus-nav-overhang"); grid.style.removeProperty("--advising-focus-nav-height");
      grid.style.removeProperty("--advising-focus-navigation-height");
      grid.removeAttribute("data-navigation-overhang");
    };
  }, [gridRef, active]);
}
