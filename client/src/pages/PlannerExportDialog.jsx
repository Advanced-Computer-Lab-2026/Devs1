import { useEffect, useRef, useState } from "react";
import { DateTime } from "luxon";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { downloadPlannerPdf } from "../api/plannerApi";
import { getApiErrorMessage } from "../api/authApi";
import { operationToast } from "../utils/operationToast";
import DatePicker from "../components/DatePicker";
import { PlannerDialog } from "./PlannerDialogs";
import "./plannerExport.css";

const ZONE = "Africa/Cairo";
export default function PlannerExportDialog({ kind, initialDate, initialView = "weekly", filters = null, hasFilters = false, applyFilters = false, onClose }) {
  const [view, setView] = useState(initialView), [date, setDate] = useState(initialDate);
  const [filtered, setFiltered] = useState(hasFilters && applyFilters), [retry, setRetry] = useState(0);
  const [ready, setReady] = useState(null), [failure, setFailure] = useState(null);
  const [previewHost, setPreviewHost] = useState(null);
  const [pageSelection, setPageSelection] = useState(null);
  const downloadStarted = useRef(false);
  const start = DateTime.fromISO(date, { zone: ZONE });
  const rangeStart = kind === "plan" && view === "weekly" ? start.minus({ days: start.weekday % 7 }) : start;
  const rangeLabel = kind === "plan" && view === "weekly" ? `${rangeStart.toFormat("d LLL")} – ${rangeStart.plus({ days: 6 }).toFormat("d LLL yyyy")}` : start.toFormat("cccc, d LLLL yyyy");
  const exportFilters = Object.fromEntries(Object.entries(filters || {}).filter(([key]) =>
    !["sort", "invalidDateRange"].includes(key) &&
    (!["dateFrom", "dateTo"].includes(key) || filters.dateFilter === "custom") &&
    (!["completionFrom", "completionTo"].includes(key) || filters.completionFilter === "custom")
  ));
  const request = kind === "focus" ? { date } : { date, view, ...(filtered && hasFilters ? { filters: exportFilters } : {}) };
  const key = JSON.stringify([kind, request, retry]);
  const current = ready?.key === key ? ready : null;
  const error = failure?.key === key ? failure.message : "";
  const pageNumber = pageSelection?.key === key ? pageSelection.page : 1;

  useEffect(() => {
    if (!previewHost) return;
    for (const canvas of previewHost.children) canvas.hidden = Number(canvas.dataset.page) !== pageNumber;
  }, [current, pageNumber, previewHost]);

  useEffect(() => {
    if (!previewHost) return;
    const controller = new AbortController();
    let disposed = false, loadingTask, renderTask;
    const host = previewHost;
    host.replaceChildren();
    const load = async () => {
      try {
        const [, body] = JSON.parse(key);
        const response = await downloadPlannerPdf(kind, body, controller.signal);
        if (disposed) return;
        const pdfjs = await import("pdfjs-dist");
        if (disposed) return;
        pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
        const bytes = await response.data.arrayBuffer();
        if (disposed) return;
        loadingTask = pdfjs.getDocument({ data: new Uint8Array(bytes) });
        const pdf = await loadingTask.promise;
        for (let index = 1; index <= pdf.numPages; index++) {
          if (disposed) return;
          const page = await pdf.getPage(index);
          const viewport = page.getViewport({ scale: 1.5 });
          const canvas = document.createElement("canvas");
          canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
          canvas.setAttribute("role", "img"); canvas.setAttribute("aria-label", `PDF page ${index} of ${pdf.numPages}`);
          canvas.dataset.page = String(index);
          canvas.hidden = index !== 1;
          renderTask = page.render({ canvasContext: canvas.getContext("2d"), viewport });
          await renderTask.promise;
          if (disposed) return;
          host.append(canvas);
        }
        if (!disposed) setReady({ key, blob: response.data, pages: pdf.numPages });
      } catch (err) {
        if (disposed || err.code === "ERR_CANCELED") return;
        let message = getApiErrorMessage(err, "Unable to prepare the PDF preview. Please try again.");
        if (err.response?.data instanceof Blob) {
          try { message = JSON.parse(await err.response.data.text()).message || message; } catch { /* Keep the useful fallback for non-JSON failures. */ }
        }
        if (!disposed) setFailure({ key, message });
      }
    };
    void load();
    return () => { disposed = true; controller.abort(); renderTask?.cancel(); void loadingTask?.destroy(); host.replaceChildren(); };
  }, [key, kind, previewHost]);

  const download = () => {
    if (!current || downloadStarted.current) return;
    downloadStarted.current = true;
    const blob = current.blob;
    const filename = `${kind}-${kind === "plan" ? `${view}-` : ""}${rangeStart.toISODate()}.pdf`;
    const feedbackKey = `planner-${kind}-pdf-download`;
    const label = kind === "focus" ? "Focus sheet" : "Calendar";
    const startDownload = () => {
      operationToast.loading({ key: feedbackKey, title: `Downloading ${label.toLowerCase()}`, description: "Saving your PDF.", soundAt: "start" });
      // Let the closed modal reveal the island before its loading state morphs.
      requestAnimationFrame(() => requestAnimationFrame(() => {
        let url, anchor;
        try {
          url = URL.createObjectURL(blob);
          anchor = document.createElement("a");
          anchor.href = url; anchor.download = filename;
          document.body.appendChild(anchor);
          anchor.click();
          operationToast.success({ key: feedbackKey, title: `${label} downloaded`, description: filename, sound: false });
        } catch (err) {
          operationToast.error({ key: feedbackKey, title: "PDF download failed", description: getApiErrorMessage(err, "Unable to download the PDF. Please try again."), button: { title: "Retry", onClick: startDownload } });
        } finally {
          anchor?.remove();
          if (url) setTimeout(() => URL.revokeObjectURL(url), 1000);
        }
      }));
    };
    onClose();
    startDownload();
  };
  return <PlannerDialog title={kind === "plan" ? "Download calendar" : "Download Focus sheet"} className={`planner-export-dialog ${kind === "plan" ? "planner-plan-export-dialog" : "planner-focus-export-dialog"}`} onClose={onClose}>
    <div className="planner-export-options">
      {kind === "plan" && <div className="planner-export-controls">
        <div className="planner-export-view" role="group" aria-label="Calendar PDF format">{[["daily", "Daily"], ["weekly", "Weekly"]].map(([value, label]) => <button key={value} type="button" aria-pressed={view === value} onClick={() => { if (view !== value) { setView(value); setRetry(value => value + 1); } }}>{label}</button>)}</div>
        <div className="planner-export-date"><DatePicker label="Export date" value={date} required onChange={event => { if (event.target.value && event.target.value !== date) { setDate(event.target.value); setRetry(value => value + 1); } }} /></div>
        <label className="planner-export-filter"><input type="checkbox" checked={filtered} disabled={!hasFilters} onChange={event => { setFiltered(event.target.checked); setRetry(value => value + 1); }} /><span><span className="planner-export-filter-title">Apply current calendar filters</span><small>{hasFilters ? "University classes are always included." : "No calendar filters are active."}</small></span></label>
      </div>}
      <div className={`planner-export-summary${kind === "focus" ? " planner-focus-export-summary" : ""}`}>
        <div className="planner-export-summary-copy"><strong>{rangeLabel}</strong><span>A4 · {kind === "focus" || view === "weekly" ? "Landscape" : "Portrait"} · Cairo time{kind === "focus" ? " · Tasks and notes" : ""}</span></div>
        {kind === "focus" && <div className="planner-focus-export-date"><DatePicker label="Focus export date" value={date} required onChange={event => { if (event.target.value && event.target.value !== date) { setDate(event.target.value); setRetry(value => value + 1); } }} /></div>}
      </div>
    </div>
    <div className="planner-export-preview-wrap" aria-label="PDF preview" aria-busy={!current && !error}>
      {!current && !error && <p className="planner-export-status" role="status">Preparing PDF preview…</p>}
      {error && <div className="planner-export-status"><p role="alert">{error}</p><button type="button" onClick={() => setRetry(value => value + 1)}>Retry preview</button></div>}
      <div className="planner-export-pages" ref={setPreviewHost} />
    </div>
    <footer className="planner-export-footer">
      <nav className="planner-export-paging" aria-label="PDF pages">
        <button type="button" aria-label="Previous PDF page" disabled={!current || pageNumber <= 1} onClick={() => setPageSelection({ key, page: pageNumber - 1 })}><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m12 5-5 5 5 5" /></svg></button>
        <span aria-live="polite">{current ? `Page ${pageNumber} of ${current.pages}` : "Preparing…"}</span>
        <button type="button" aria-label="Next PDF page" disabled={!current || pageNumber >= current.pages} onClick={() => setPageSelection({ key, page: pageNumber + 1 })}><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m8 5 5 5-5 5" /></svg></button>
      </nav>
      <button type="button" className="planner-primary" disabled={!current} onClick={download}>Download PDF</button>
    </footer>
  </PlannerDialog>;
}
