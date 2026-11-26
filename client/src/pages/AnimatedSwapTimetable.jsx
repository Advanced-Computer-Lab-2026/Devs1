import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef } from "react";
import StudentWeeklyTimetable from "./StudentWeeklyTimetable";
import { DAYS, SLOT_TIME_PAIRS } from "./courseOfferingConstants";

function readCards(root) {
  const origin = root.getBoundingClientRect();
  return [...root.querySelectorAll(".student-home-table-scroll .student-home-class")].map((element) => {
    const rect = element.getBoundingClientRect();
    return {
      element, key: element.dataset.activityKey, slot: element.dataset.activitySlot,
      rect: { x: rect.x - origin.x, y: rect.y - origin.y, width: rect.width, height: rect.height },
    };
  });
}

// Reserve the same row space for every destination, including groups with
// several sessions in one cell, so changing groups never shifts the grid.
function previewRows(schedules) {
  return SLOT_TIME_PAIRS.map(({ start }) => {
    // Empty slots retain the space used by their initial loading placeholder.
    let count = 1;
    for (const activities of schedules) {
      const byDay = new Map();
      for (const activity of activities || []) {
        const day = activity.dayName.toUpperCase();
        if (activity.startTime !== start || !DAYS.includes(day)) continue;
        byDay.set(day, (byDay.get(day) || 0) + 1);
        count = Math.max(count, byDay.get(day));
      }
    }
    return `minmax(max(54px, calc(${count} * var(--swap-card-height, 54px) + 4px)), 1fr)`;
  }).join(" ");
}

const AnimatedSwapTimetable = forwardRef(function AnimatedSwapTimetable({ activities, schedules, onActivityClick, loading = false }, ref) {
  const root = useRef(null);
  const snapshot = useRef(null);
  const animations = useRef([]);
  const overlay = useRef(null);

  const stopAnimations = useCallback(() => {
    for (const animation of animations.current) animation.cancel();
    animations.current = [];
    overlay.current?.remove();
    overlay.current = null;
  }, []);

  useImperativeHandle(ref, () => ({
    capture() {
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        snapshot.current = null;
        stopAnimations();
        return;
      }
      // Read animated positions before cancelling an interrupted transition.
      snapshot.current = readCards(root.current).map((card) => ({ ...card, ghost: card.element.cloneNode(true) }));
    },
  }), [stopAnimations]);

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onMotionChange = () => { if (media.matches) { snapshot.current = null; stopAnimations(); } };
    media.addEventListener("change", onMotionChange);
    return () => { media.removeEventListener("change", onMotionChange); stopAnimations(); };
  }, [stopAnimations]);

  useLayoutEffect(() => {
    const previous = snapshot.current;
    snapshot.current = null;
    stopAnimations();
    if (!previous || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const next = readCards(root.current);
    const remaining = new Set(previous);
    const matches = new Map();

    // Keep unchanged sessions still before matching the remaining occurrences
    // of a course/type by their closest old and new positions.
    for (const card of next) {
      const sameSlot = [...remaining].find((old) => old.key === card.key && old.slot === card.slot);
      if (sameSlot) { matches.set(card, sameSlot); remaining.delete(sameSlot); }
    }
    for (const card of next) {
      if (matches.has(card)) continue;
      const closest = [...remaining].filter((old) => old.key === card.key).sort((a, b) =>
        Math.hypot(a.rect.x - card.rect.x, a.rect.y - card.rect.y) - Math.hypot(b.rect.x - card.rect.x, b.rect.y - card.rect.y))[0];
      if (closest) { matches.set(card, closest); remaining.delete(closest); }
    }

    const animate = (element, frames, duration) => {
      element.classList.add("swap-card-moving");
      const animation = element.animate(frames, { duration, easing: "cubic-bezier(.22, .61, .36, 1)" });
      animations.current.push(animation);
      const clearMoving = () => {
        if (!element.getAnimations().some((current) => current.playState === "running")) element.classList.remove("swap-card-moving");
      };
      animation.finished.then(clearMoving, clearMoving);
      return animation;
    };

    for (const card of next) {
      const old = matches.get(card);
      if (!old) {
        animate(card.element, [{ opacity: 0, transform: "translateY(5px)" }, { opacity: 1, transform: "none" }], 220);
        continue;
      }
      const dx = old.rect.x - card.rect.x, dy = old.rect.y - card.rect.y;
      if (Math.abs(dx) < .5 && Math.abs(dy) < .5) continue;
      animate(card.element, [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "translate(0, 0)" }], 380);
    }

    if (remaining.size) {
      const layer = document.createElement("div");
      layer.className = "swap-card-ghost-layer";
      layer.setAttribute("aria-hidden", "true");
      root.current.appendChild(layer);
      overlay.current = layer;
      for (const old of remaining) {
        old.ghost.setAttribute("tabindex", "-1");
        Object.assign(old.ghost.style, { position: "absolute", margin: "0", left: `${old.rect.x}px`, top: `${old.rect.y}px`, width: `${old.rect.width}px`, height: `${old.rect.height}px` });
        layer.appendChild(old.ghost);
        animate(old.ghost, [{ opacity: 1 }, { opacity: 0 }], 180).finished.then(() => old.ghost.remove(), () => old.ghost.remove());
      }
    }
  }, [activities, stopAnimations]);

  return (
    <div ref={root} className="swap-schedule-preview swap-animated-timetable" style={{ "--swap-preview-rows": previewRows(schedules) }}>
      <StudentWeeklyTimetable loading={loading} activities={activities || []} onActivityClick={onActivityClick} showEndTimes scrollClassName="directory-scrollbar" />
    </div>
  );
});

export default AnimatedSwapTimetable;
