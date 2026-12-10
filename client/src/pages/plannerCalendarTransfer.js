import { DateTime } from "luxon";
import { PLANNER_TRANSFER_TIMING } from "./plannerPendingTransfer";

// Reveal the real time slot before measuring the flight's destination.
export function revealPlannerCalendarTransfer({ root, api, task, from, sourceCopy, colors, onFinish }) {
  const start = DateTime.fromISO(task.scheduledStart, { zone: "Africa/Cairo" });
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let copy = null, destination = null, animation = null, frame = null, timer = null, preparing = false, finished = false;
  const eventElements = () => [...root.querySelectorAll("[data-planner-event-id]")].filter(element => element.dataset.plannerEventId === task.id && !element.classList.contains("fc-event-mirror"));
  const finish = (notify = true) => {
    if (finished) return;
    finished = true;
    observer.disconnect();
    if (frame !== null) window.cancelAnimationFrame(frame);
    window.clearTimeout(timer);
    animation?.cancel();
    copy?.remove();
    for (const element of eventElements()) element.dataset.plannerFlight = "complete";
    if (notify) onFinish();
  };
  if (!reduced && from?.width && from?.height && sourceCopy) {
    copy = sourceCopy.cloneNode(true);
    copy.classList.remove("planner-task-in-flight", "planner-task-arriving");
    copy.classList.add("planner-calendar-transfer");
    copy.removeAttribute("data-planner-task-id");
    copy.setAttribute("aria-hidden", "true");
    copy.inert = true;
    const title = copy.querySelector(".planner-task-title");
    const duration = copy.querySelector(".planner-task-duration");
    if (title) title.textContent = task.title;
    if (duration) duration.textContent = `${task.durationMinutes} min`;
    Object.assign(copy.style, { position: "fixed", left: `${from.left}px`, top: `${from.top}px`, width: `${from.width}px`, height: `${from.height}px`, margin: "0", overflow: "hidden", pointerEvents: "none", zIndex: "9999", transition: "none", visibility: "visible", transform: "none", translate: "none" });
    copy.style.setProperty("--task-color", colors.backgroundColor);
    copy.style.setProperty("--task-foreground", colors.textColor);
    document.body.append(copy);
  }
  const prepare = () => {
    if (finished) return;
    if (animation && !destination?.isConnected) { finish(); return; }
    if (preparing) return;
    destination = eventElements().find(element => element.getBoundingClientRect().width > 0);
    if (!destination) return;
    preparing = true;
    destination.dataset.plannerFlight = "active";
    const bounds = destination.getBoundingClientRect();
    const scroller = destination.closest(".fc-scroller");
    const viewport = scroller?.getBoundingClientRect();
    if (api.view.type.startsWith("timeGrid") && viewport && (bounds.top < viewport.top + 8 || bounds.bottom > viewport.bottom - 8)) {
      const minutes = Math.max(0, start.hour * 60 + start.minute - 30);
      api.scrollToTime({ minutes });
    }
    frame = window.requestAnimationFrame(() => {
      if (!destination.isConnected) { preparing = false; prepare(); return; }
      destination.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
      frame = window.requestAnimationFrame(() => {
        if (!destination.isConnected) { preparing = false; prepare(); return; }
        const to = destination.getBoundingClientRect();
        if (!copy || !to.width || !to.height) { finish(); return; }
        animation = copy.animate([
          { transform: "translate(0, 0)", width: `${from.width}px`, height: `${from.height}px`, borderRadius: "14px" },
          { transform: `translate(${to.left - from.left}px, ${to.top - from.top}px)`, width: `${to.width}px`, height: `${to.height}px`, borderRadius: "6px" },
        ], PLANNER_TRANSFER_TIMING);
        animation.onfinish = () => finish();
      });
    });
  };
  const observer = new MutationObserver(prepare);
  observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-planner-event-id"] });
  timer = window.setTimeout(() => finish(), 2500);
  if (api.view.type === "dayGridMonth") api.changeView("timeGridWeek", start.toJSDate());
  else if (start.toMillis() < api.view.currentStart.getTime() || start.toMillis() >= api.view.currentEnd.getTime()) api.gotoDate(start.toJSDate());
  prepare();
  return () => finish(false);
}
