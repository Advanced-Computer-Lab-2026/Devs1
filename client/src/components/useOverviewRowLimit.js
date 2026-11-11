import { useEffect, useState } from "react";

// Fit real preview records above the footer without fetching or stretching rows.
export default function useOverviewRowLimit({ containerRef, tableRef, afterTableRef, recordCount, enabled = true }) {
  const [rowLimit, setRowLimit] = useState(3);
  useEffect(() => {
    if (!enabled || !recordCount) return undefined;
    let cancelled = false;
    const measure = () => {
      const row = tableRef.current?.tBodies[0]?.rows[0];
      const container = containerRef.current;
      if (cancelled || !row || !container) return;
      const footerHeight = document.querySelector(".workspace-footer")?.getBoundingClientRect().height || 42;
      const outerPadding = parseFloat(getComputedStyle(document.querySelector(".app-root")).paddingBottom) || 0;
      const bottomPadding = parseFloat(getComputedStyle(container).paddingBottom) || 0;
      const scroller = tableRef.current.parentElement;
      const scrollbarHeight = scroller.offsetHeight - scroller.clientHeight;
      const afterTableHeight = afterTableRef?.current?.getBoundingClientRect().height || 0;
      const remaining = innerHeight - (tableRef.current.tBodies[0].getBoundingClientRect().top + scrollY)
        - footerHeight - outerPadding - bottomPadding - scrollbarHeight - afterTableHeight - 1;
      const available = Math.max(1, Math.min(recordCount, Math.floor(remaining / row.getBoundingClientRect().height)));
      setRowLimit(current => current === available ? current : available);
    };
    const frame = requestAnimationFrame(measure);
    const observer = new ResizeObserver(measure);
    if (containerRef.current) observer.observe(containerRef.current);
    window.addEventListener("resize", measure);
    document.fonts?.ready.then(measure);
    return () => { cancelled = true; cancelAnimationFrame(frame); observer.disconnect(); window.removeEventListener("resize", measure); };
  }, [enabled, recordCount, containerRef, tableRef, afterTableRef]);
  return rowLimit;
}
