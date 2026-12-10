export function animatePlannerPendingTransfer(destination, from, onFinish) {
  if (!from || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return null;
  destination.dataset.plannerFlight = "complete";
  const to = destination.getBoundingClientRect();
  // Never animate toward a missing, collapsed, or offscreen destination.
  if (!from.width || !from.height || !to.width || !to.height || to.bottom <= 0 || to.top >= window.innerHeight) { delete destination.dataset.plannerFlight; return null; }
  const copy = destination.cloneNode(true);
  copy.classList.remove("planner-task-arriving");
  copy.classList.add("planner-pending-transfer");
  copy.removeAttribute("data-planner-task-id");
  copy.setAttribute("aria-hidden", "true");
  copy.inert = true;
  Object.assign(copy.style, { position: "fixed", left: `${from.left}px`, top: `${from.top}px`, width: `${from.width}px`, height: `${from.height}px`, margin: "0", overflow: "hidden", pointerEvents: "none", zIndex: "9999", transition: "none" });
  destination.dataset.plannerFlight = "active";
  document.body.append(copy);
  const animation = copy.animate([
    { transform: "translate(0, 0)", width: `${from.width}px`, height: `${from.height}px`, borderRadius: "6px" },
    { transform: `translate(${to.left - from.left}px, ${to.top - from.top}px)`, width: `${to.width}px`, height: `${to.height}px`, borderRadius: "14px" },
  ], PLANNER_TRANSFER_TIMING);
  const finish = () => { copy.remove(); destination.dataset.plannerFlight = "complete"; };
  animation.onfinish = () => { finish(); onFinish?.(); };
  return () => { animation.cancel(); finish(); };
}
export const PLANNER_TRANSFER_TIMING = { duration: 480, easing: "cubic-bezier(.4, 0, .2, 1)", fill: "forwards" };

