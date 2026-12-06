// FullCalendar appends the floating copy to <body>, outside the planner styles.
export function createPlannerDragPreview(root, list) {
  let pointer = null;
  let active = null;
  let cleanupFrame = null;
  const hiddenSources = new Set();
  const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const restoreSource = (element, animate = true) => {
    if (!hiddenSources.delete(element)) return;
    element.classList.remove("planner-task-in-flight");
    if (animate && element.isConnected && !reducedMotion()) {
      element.animate([
        { opacity: 0, transform: "translateY(-4px) scale(.96)" },
        { opacity: 1, transform: "translateY(0) scale(1)" },
      ], { duration: 220, easing: "cubic-bezier(.16, 1, .3, 1)" });
    }
  };
  const rememberPointer = event => {
    const element = event.target.closest("[data-planner-draggable='true']");
    if (!element) return;
    const rect = element.getBoundingClientRect();
    pointer = { element, x: event.clientX - rect.left, y: event.clientY - rect.top };
  };
  const reset = () => {
    // Restore in place; never fly a floating copy toward a layout destination.
    if (active && !active.accepted) restoreSource(active.element);
    delete root.dataset.plannerExternalDrag;
    root.style.removeProperty("--planner-drag-color");
    root.style.removeProperty("--planner-drag-foreground");
    active = null;
    cleanupFrame = null;
  };
  const endDrag = () => {
    // Dismiss the preview before FullCalendar resets a canceled drag's geometry.
    // The source is collapsed, so its cleanup position must never be visible.
    if (active?.mirror?.isConnected) {
      active.mirror.style.visibility = "hidden";
      active.mirror.style.transition = "none";
      active.mirror.getAnimations({ subtree: true }).forEach(animation => animation.cancel());
    }
    if (cleanupFrame !== null) window.cancelAnimationFrame(cleanupFrame);
    cleanupFrame = window.requestAnimationFrame(() => {
      cleanupFrame = null;
      // FullCalendar removes its mirror before reporting an accepted drop.
      if (!active?.mirror?.isConnected) reset();
    });
  };
  const morph = element => {
    if (!active || element.classList.contains("planner-calendar-drag")) return;
    const spec = active;
    spec.mirror = element;
    spec.element.classList.add("planner-task-in-flight");
    hiddenSources.add(spec.element);
    element.classList.add("planner-calendar-drag");
    if (spec.task.durationMinutes === 15) element.classList.add("planner-quarter-hour-event");
    element.setAttribute("role", "presentation");
    const copy = document.createElement("div");
    copy.className = "planner-event-copy planner-task-event-copy";
    const title = document.createElement("strong");
    title.textContent = spec.task.title;
    copy.append(title);
    if (!spec.month) {
      const duration = document.createElement("span");
      duration.textContent = `, ${spec.task.durationMinutes ?? "N/A"} min`;
      copy.append(duration);
    }
    element.replaceChildren(copy);
    const left = spec.grabX - Math.min(spec.grabX, spec.width / 2);
    const top = spec.grabY - Math.min(spec.grabY, spec.height / 2);
    Object.assign(element.style, { width: `${spec.width}px`, height: `${spec.height}px`, marginLeft: `${left}px`, marginTop: `${top}px` });
    if (!reducedMotion()) {
      element.animate([
        { width: `${spec.source.width}px`, height: `${spec.source.height}px`, borderRadius: "14px", marginLeft: "0px", marginTop: "0px" },
        { width: `${spec.width}px`, height: `${spec.height}px`, borderRadius: "6px", marginLeft: `${left}px`, marginTop: `${top}px` },
      ], { duration: 240, easing: "cubic-bezier(.16, 1, .3, 1)" });
      copy.animate([{ opacity: 0, transform: "translateY(4px)" }, { opacity: 1, transform: "translateY(0)" }], { duration: 180, delay: 40, fill: "backwards", easing: "ease-out" });
    }
  };
  const observer = new MutationObserver(records => {
    for (const record of records) for (const element of record.addedNodes) {
      if (element instanceof HTMLElement && element.matches(".planner-task-card.fc-event-dragging")) morph(element);
    }
    if (active?.mirror && !active.mirror.isConnected) endDrag();
  });
  observer.observe(document.body, { childList: true });
  list.addEventListener("pointerdown", rememberPointer, { capture: true, passive: true });
  document.addEventListener("pointerup", endDrag, true);
  document.addEventListener("pointercancel", endDrag, true);
  window.addEventListener("blur", endDrag);
  return {
    eventData(element) {
      if (cleanupFrame !== null) { window.cancelAnimationFrame(cleanupFrame); cleanupFrame = null; }
      if (active) reset();
      const task = JSON.parse(element.dataset.task);
      const style = getComputedStyle(element);
      const color = style.getPropertyValue("--task-color").trim() || style.backgroundColor;
      const foreground = style.getPropertyValue("--task-foreground").trim() || style.color;
      const source = element.getBoundingClientRect();
      const timeColumn = root.querySelector(".fc-timegrid-col-events");
      const dayColumn = root.querySelector(".fc-daygrid-day-events");
      const slot = root.querySelector(".fc-timegrid-slot");
      const month = !timeColumn;
      const width = Math.max(48, (timeColumn || dayColumn)?.getBoundingClientRect().width || 140);
      const height = month ? 23 : Math.max(1, Math.round((slot?.getBoundingClientRect().height || 26) * (task.durationMinutes ?? 60) / 30) - 1);
      active = { element, task, source, color, foreground, month, width, height, grabX: pointer?.element === element ? pointer.x : source.width / 2, grabY: pointer?.element === element ? pointer.y : source.height / 2, entered: false };
      root.dataset.plannerExternalDrag = "true";
      root.style.setProperty("--planner-drag-color", color);
      root.style.setProperty("--planner-drag-foreground", foreground);
      return { id: task.id, title: task.title, duration: { minutes: task.durationMinutes ?? 60 }, backgroundColor: color, borderColor: color, textColor: foreground, classNames: task.durationMinutes === 15 ? ["planner-quarter-hour-event"] : [], extendedProps: { kind: "task", task } };
    },
    acceptDrop(element) {
      if (active?.element === element) active.accepted = true;
      return (animate = true) => restoreSource(element, animate);
    },
    styleCalendarMirror(element, event) {
      if (!active || event.id !== active.task.id) return;
      element.style.backgroundColor = active.color;
      element.style.borderColor = active.color;
      const content = element.querySelector(".fc-event-main");
      if (content) content.style.color = active.foreground;
      if (!active.entered && !reducedMotion()) element.animate([{ transform: "scale(.97)", borderRadius: "10px" }, { transform: "scale(1)", borderRadius: "6px" }], { duration: 140, easing: "ease-out" });
      active.entered = true;
    },
    destroy() {
      observer.disconnect();
      list.removeEventListener("pointerdown", rememberPointer, true);
      document.removeEventListener("pointerup", endDrag, true);
      document.removeEventListener("pointercancel", endDrag, true);
      window.removeEventListener("blur", endDrag);
      if (cleanupFrame !== null) window.cancelAnimationFrame(cleanupFrame);
      if (active) active.accepted = true;
      reset();
      for (const element of hiddenSources) restoreSource(element, false);
    },
  };
}
