// FullCalendar appends the floating copy to <body>, outside the planner styles.
export function createPlannerDragPreview(root, list) {
  let pointer = null;
  let active = null;
  let cleanupFrame = null;
  const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const rememberPointer = event => {
    const element = event.target.closest("[data-planner-draggable='true']");
    if (!element) return;
    const rect = element.getBoundingClientRect();
    pointer = { element, x: event.clientX - rect.left, y: event.clientY - rect.top };
  };
  const reset = () => {
    delete root.dataset.plannerExternalDrag;
    root.style.removeProperty("--planner-drag-color");
    root.style.removeProperty("--planner-drag-foreground");
    active = null;
    cleanupFrame = null;
  };
  const endDrag = () => {
    if (cleanupFrame !== null) window.cancelAnimationFrame(cleanupFrame);
    cleanupFrame = window.requestAnimationFrame(reset);
  };
  const morph = element => {
    if (!active || element.classList.contains("planner-calendar-drag")) return;
    const spec = active;
    element.classList.add("planner-calendar-drag");
    element.setAttribute("role", "presentation");
    const copy = document.createElement("div");
    copy.className = "planner-event-copy";
    if (!spec.month) {
      const duration = document.createElement("span");
      duration.textContent = `${spec.task.durationMinutes ?? "N/A"} min`;
      copy.append(duration);
    }
    const title = document.createElement("strong");
    title.textContent = spec.task.title;
    copy.append(title);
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
  });
  observer.observe(document.body, { childList: true });
  list.addEventListener("pointerdown", rememberPointer, { capture: true, passive: true });
  document.addEventListener("pointerup", endDrag);
  document.addEventListener("pointercancel", endDrag);
  window.addEventListener("blur", endDrag);
  return {
    eventData(element) {
      if (cleanupFrame !== null) { window.cancelAnimationFrame(cleanupFrame); cleanupFrame = null; }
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
      const height = month ? 23 : Math.max(15, Math.round((slot?.getBoundingClientRect().height || 26) * (task.durationMinutes ?? 60) / 30) - 1);
      active = { task, source, color, foreground, month, width, height, grabX: pointer?.element === element ? pointer.x : source.width / 2, grabY: pointer?.element === element ? pointer.y : source.height / 2, entered: false };
      root.dataset.plannerExternalDrag = "true";
      root.style.setProperty("--planner-drag-color", color);
      root.style.setProperty("--planner-drag-foreground", foreground);
      return { id: task.id, title: task.title, duration: { minutes: task.durationMinutes ?? 60 }, backgroundColor: color, borderColor: color, textColor: foreground, extendedProps: { kind: "task", task } };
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
      document.removeEventListener("pointerup", endDrag);
      document.removeEventListener("pointercancel", endDrag);
      window.removeEventListener("blur", endDrag);
      if (cleanupFrame !== null) window.cancelAnimationFrame(cleanupFrame);
      reset();
    },
  };
}
