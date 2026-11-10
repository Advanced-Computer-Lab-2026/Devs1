import { useCallback, useEffect, useRef, useState } from "react";
import { importCourses } from "../api/courseApi";
import useDialogFocus from "../components/useDialogFocus";

const SAMPLE_CSV = `code,name,creditHours,courseType,faculty,majors,recommendedSemester,offeringSeason,prerequisites,lectureHours,tutorialHours,labHours
CSEN 601,Advanced Topic,3,CORE,MET,CS;DMET,7,WINTER;SUMMER,MATH 103,4,2,0`;

const COLUMN_HELP = [
  ["code", "Yes", "Unique course code. Existing codes are updated, new ones added."],
  ["name", "Yes", "Full course title."],
  ["creditHours", "Yes", "Whole number, at least 1."],
  ["courseType", "Yes", "CORE, ELECTIVE or HUMA."],
  ["faculty", "No", "Defaults to MET."],
  ["majors", "No", "CS and/or DMET, separated by a semicolon."],
  ["recommendedSemester", "No", "A number from 1 to 10."],
  ["offeringSeason", "No", "WINTER, SPRING and/or SUMMER, separated by a semicolon."],
  ["prerequisites", "No", "Course codes separated by a semicolon. May appear later in the same file."],
  ["lectureHours", "No", "Drives the lecture group count in course offerings."],
  ["tutorialHours", "No", "Drives the tutorial group count in course offerings."],
  ["labHours", "No", "Drives the lab group count in course offerings."],
];

const readFile = (file) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("The file could not be read."));
    reader.readAsText(file);
  });

// Requirement 128. The whole file is validated server side before anything is
// written, so this panel only reports what the server decided.
function CourseImportModal({ isOpen, onClose, onImported }) {
  const [fileName, setFileName] = useState("");
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState(null);
  const [failure, setFailure] = useState("");
  const [copyFeedback, setCopyFeedback] = useState(null);
  const [copying, setCopying] = useState(false);
  const copyRequestRef = useRef(0);
  const fileInputRef = useRef(null);
  const dialogRef = useDialogFocus(isOpen);

  const handleClose = useCallback(() => {
    if (busy) return;
    setFileName("");
    setOutcome(null);
    setFailure("");
    copyRequestRef.current += 1;
    setCopyFeedback(null);
    setCopying(false);
    setBusy(false);
    if (fileInputRef.current) fileInputRef.current.value = "";
    onClose();
  }, [busy, onClose]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const onKeyDown = (event) => { if (event.key === "Escape") handleClose(); };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, handleClose]);

  if (!isOpen) return null;

  const handleFileChange = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!/\.csv$/i.test(file.name)) {
      setFailure("Please choose a .csv file.");
      setOutcome(null);
      return;
    }
    setFileName(file.name);
    setOutcome(null);
    setFailure("");
    try {
      setBusy(true);
      const response = await importCourses(await readFile(file), { dryRun: true });
      setOutcome({ dryRun: true, ...response.data });
    } catch (err) {
      setFailure(err.response?.data?.message || "The file could not be read.");
    } finally {
      setBusy(false);
    }
  };

  const handleConfirm = async () => {
    if (busy || outcome?.dryRun === false) return;
    const file = fileInputRef.current?.files?.[0];
    if (!file || !/\.csv$/i.test(file.name) || outcome?.dryRun !== true || outcome?.result?.errors?.length) {
      setFailure(!file ? "Choose a CSV file before importing." : !/\.csv$/i.test(file.name) ? "Please choose a .csv file."
        : outcome?.result?.errors?.length ? "Fix the listed CSV problems and choose the corrected file before importing." : "Choose a CSV file and wait for its validation to finish before importing.");
      fileInputRef.current?.focus();
      return;
    }
    try {
      setBusy(true);
      const response = await importCourses(await readFile(file), { dryRun: false });
      setOutcome({ dryRun: false, ...response.data });
      onImported?.();
    } catch (err) {
      setFailure(err.response?.data?.message || "The import failed.");
    } finally {
      setBusy(false);
    }
  };

  const handleCopySample = async () => {
    const requestId = ++copyRequestRef.current;
    setCopying(true);
    setCopyFeedback(null);
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(SAMPLE_CSV);
      if (copyRequestRef.current === requestId) {
        setCopyFeedback({ type: "success", text: "Sample CSV copied to the clipboard." });
      }
    } catch {
      if (copyRequestRef.current === requestId) {
        setCopyFeedback({ type: "error", text: "Could not copy the sample. Allow clipboard access in your browser and try again." });
      }
    } finally {
      if (copyRequestRef.current === requestId) setCopying(false);
    }
  };

  const result = outcome?.result;
  const rowErrors = result?.errors || [];
  const blocked = rowErrors.length > 0;

  return (
    <div className="modal-overlay" onClick={handleClose} role="dialog" aria-modal="true" aria-label="Import courses from CSV">
      <div className="modal-content import-modal" ref={dialogRef} tabIndex={-1} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header-row">
          <div>
            <h3 className="modal-title">Import courses from a CSV file</h3>
            <p className="modal-description">
              Every row is checked before anything is saved. If one row is invalid the whole file is
              rejected, so the catalogue is never left half updated.
            </p>
          </div>
        </div>

        <div className="import-file-row">
          <input
            ref={fileInputRef}
            type="file"
            disabled={busy}
            accept=".csv,text/csv"
            onChange={handleFileChange}
            className="import-file-input"
            aria-label="Choose a CSV file"
          />
          {fileName && <span className="import-file-name">{fileName}</span>}
        </div>

        {failure && (
          <div className="feedback feedback-error" role="alert">
            {failure}
          </div>
        )}
        {outcome && !blocked && (
          <div className="feedback feedback-success" role="alert">
            {outcome.message}
          </div>
        )}

        {blocked && (
          <div className="import-errors">
            <p className="import-errors-title">
              {rowErrors.length} problem{rowErrors.length === 1 ? "" : "s"} found. Nothing was imported.
            </p>
            <div className="import-errors-scroll">
              <table className="import-errors-table">
                <thead>
                  <tr>
                    <th scope="col">Row</th>
                    <th scope="col">Code</th>
                    <th scope="col">Problem</th>
                  </tr>
                </thead>
                <tbody>
                  {rowErrors.map((error, index) => (
                    <tr key={`${error.row}-${index}`}>
                      <td>{error.row}</td>
                      <td>{error.code || "—"}</td>
                      <td>{error.message}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {result && !blocked && result.created?.length > 0 && (
          <p className="import-summary">Would add: {result.created.map((c) => c.code).join(", ")}</p>
        )}
        {result && !blocked && result.updated?.length > 0 && (
          <p className="import-summary">Would update: {result.updated.map((c) => c.code).join(", ")}</p>
        )}

        <details className="import-help">
          <summary>Expected columns</summary>
          <div className="import-help-scroll">
            <table className="import-errors-table">
              <thead>
                <tr>
                  <th scope="col">Column</th>
                  <th scope="col">Required</th>
                  <th scope="col">Notes</th>
                </tr>
              </thead>
              <tbody>
                {COLUMN_HELP.map(([column, required, notes]) => (
                  <tr key={column}>
                    <td>
                      <code>{column}</code>
                    </td>
                    <td>{required}</td>
                    <td>{notes}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <button
              type="button"
              className="import-sample-btn"
              onClick={handleCopySample}
              disabled={copying}
            >
              {copying ? "Copying sample..." : "Copy sample CSV"}
            </button>
            {copyFeedback ? (
              <p className={`import-copy-feedback is-${copyFeedback.type}`} role={copyFeedback.type === "error" ? "alert" : "status"}>
                {copyFeedback.text}
              </p>
            ) : null}
          </div>
        </details>

        <div className="modal-footer">
          <button type="button" className="primary-button modal-close-btn" onClick={handleClose} disabled={busy}>
            Close
          </button>
          <button
            type="button"
            className="primary-button"
            onClick={handleConfirm}
            disabled={busy || outcome?.dryRun === false}
          >
            {busy ? "Working…" : outcome?.dryRun === false ? "Imported" : "Import now"}
          </button>
        </div>
      </div>
    </div>
  );
}

export default CourseImportModal;
