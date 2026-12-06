// Animate surviving cards from their previous layout positions into new slots.
export function createPlannerListMotion(list) {
  let positions = new Map();
  const animations = new Map();
  const update = records => {
    if (records?.some(record => record.target === list && record.attributeName === "aria-labelledby")) positions.clear();
    const next = new Map();
    const moves = [];
    for (const element of list.querySelectorAll("[data-planner-task-id]")) {
      if (getComputedStyle(element).display === "none") continue;
      const id = element.dataset.plannerTaskId;
      const top = element.offsetTop;
      const previous = positions.get(id);
      next.set(id, top);
      if (previous !== undefined && previous !== top) {
        const translate = getComputedStyle(element).translate;
        const currentY = translate === "none" ? 0 : parseFloat(translate.split(" ")[1]) || 0;
        moves.push({ element, distance: previous + currentY - top });
      }
    }
    positions = next;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    for (const [element, animation] of animations) {
      if (!element.isConnected || reduced) { animation.cancel(); animations.delete(element); }
    }
    for (const { element, distance } of moves) {
      animations.get(element)?.cancel();
      if (reduced) continue;
      const animation = element.animate([
        { translate: `0 ${distance}px` }, { translate: "0 0" },
      ], { duration: 280, easing: "cubic-bezier(.22, 1, .36, 1)" });
      animations.set(element, animation);
      animation.onfinish = () => { if (animations.get(element) === animation) animations.delete(element); };
    }
  };
  const observer = new MutationObserver(update);
  observer.observe(list, { childList: true, subtree: true, attributes: true, attributeFilter: ["class", "aria-labelledby"] });
  update();
  return {
    destroy() {
      observer.disconnect();
      for (const animation of animations.values()) animation.cancel();
      animations.clear();
    },
  };
}
