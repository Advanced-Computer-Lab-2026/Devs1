import { useRef, useState } from "react";
import { importCourses } from "../api/courseApi";
import { operationToast } from "../utils/operationToast";
import "./courseImportModal.css";
import "./directoryScrollbar.css";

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
  ["offeringSeason", "No", "WINTER, SPRING and/or SUMMER (any letter case), separated by a semicolon. If blank, new courses get WINTER;SPRING and existing courses keep their seasons."],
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

const importErrorDescription = (data, fallback) => {
  const fileErrors = (data?.result?.errors || []).filter((error) => error.row == null);
  const missingColumns = [...new Set(fileErrors.flatMap((error) => {
    const match = error.message?.match(/^The file is missing the required column "([^"]+)"\.$/);
    return match ? [match[1]] : [];
  }))];
  const messages = fileErrors
    .filter((error) => !/^The file is missing the required column "/.test(error.message))
    .map((error) => error.message);
  if (missingColumns.length) {
    messages.unshift(`The file is missing the required column${missingColumns.length === 1 ? "" : "s"} ${missingColumns.map((column) => `"${column}"`).join(", ")}.`);
  }
  return [...new Set(messages)].join(" ") || data?.message || fallback;
};

// Requirement 128. The whole file is validated server side before anything is
// written, so this panel only reports what the server decided.
function CourseImportModal({ isOpen, onClose, onImported }) {
  const [fileName, setFileName] = useState("");
  const [busy, setBusy] = useState(false);
  const [copying, setCopying] = useState(false);
  const [outcome, setOutcome] = useState(null);
  const [showFileError, setShowFileError] = useState(false);
  const fileInputRef = useRef(null);
  const uploadRef = useRef(null);

  if (!isOpen) return null;

  const handleClose = () => {
    setFileName("");
    setOutcome(null);
    setShowFileError(false);
    setBusy(false);
    if (fileInputRef.current) fileInputRef.current.value = "";
    onClose();
  };

  const handleFileChange = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setShowFileError(false);
    if (!/\.csv$/i.test(file.name)) {
      operationToast.error({ key: "course-csv-import", title: "Invalid file type", description: "Please choose a .csv file." });
      setFileName("");
      setOutcome(null);
      return;
    }
    setFileName(file.name);
    setOutcome(null);
    operationToast.loading({ key: "course-csv-import", title: "Checking your file", description: "Validating the CSV before importing." });
    try {
      setBusy(true);
      const response = await importCourses(await readFile(file), { dryRun: true });
      setOutcome({ dryRun: true, ...response.data });
      operationToast.success({ key: "course-csv-import", title: "File checked", description: response.data.message });
    } catch (err) {
      if (err.response?.data?.result) setOutcome({ dryRun: true, ...err.response.data });
      operationToast.error({ key: "course-csv-import", title: "File could not be validated", description: importErrorDescription(err.response?.data, "The file could not be read. Please try again.") });
    } finally {
      setBusy(false);
    }
  };

  const handleConfirm = async () => {
    const file = fileInputRef.current?.files?.[0];
    if (busy || outcome?.dryRun === false) return;
    if (!file || !fileName || !outcome?.dryRun || outcome.result?.errors?.length) {
      setShowFileError(true);
      const field = uploadRef.current;
      if (field && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        field.getAnimations().forEach((animation) => animation.cancel());
        field.animate([0, -5, 5, -4, 4, 0].map((x) => ({ transform: `translateX(${x}px)` })), { duration: 360, easing: "ease-in-out" });
      }
      operationToast.error({ key: "course-csv-import", title: "Choose a valid CSV file", description: outcome?.result?.errors?.length
        ? importErrorDescription(outcome, "Correct the errors and upload the file again.")
        : "Choose a CSV file and wait for it to pass validation before importing." });
      return;
    }
    operationToast.loading({ key: "course-csv-import", title: "Importing courses", description: "Saving the courses from your CSV file." });
    try {
      setBusy(true);
      const response = await importCourses(await readFile(file), { dryRun: false });
      setOutcome({ dryRun: false, ...response.data });
      if (!(response.data.result?.errors || []).length) {
        operationToast.success({ key: "course-csv-import", title: "Courses imported", description: response.data.message });
        onImported?.();
        handleClose();
      }
    } catch (err) {
      if (err.response?.data?.result) setOutcome({ dryRun: true, ...err.response.data });
      operationToast.error({ key: "course-csv-import", title: "Import failed", description: importErrorDescription(err.response?.data, "The import failed. Please try again.") });
    } finally {
      setBusy(false);
    }
  };

  const result = outcome?.result;
  const rowErrors = (result?.errors || []).filter((error) => error.row != null);
  const blocked = (result?.errors || []).length > 0;

  return (
    <div className="modal-overlay course-import-overlay" onClick={handleClose} role="dialog" aria-modal="true" aria-labelledby="course-import-title">
      <div className="modal-content import-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header-row">
          <div>
            <span className="import-step-label">COURSE CATALOGUE</span>
            <h3 id="course-import-title" className="modal-title">Import courses from CSV</h3>
          </div>
          <button type="button" className="import-close-icon" onClick={handleClose} aria-label="Close import">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
          </button>
        </div>

        <div ref={uploadRef} className={`import-file-row${showFileError ? " has-error" : ""}`}>
          <div className="import-upload-heading">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 16V4m-4 4 4-4 4 4M4 16v4h16v-4" /></svg>
            <div><label htmlFor="course-import-file">Choose your CSV file</label><p>The file will be checked before you import.</p></div>
          </div>
          <input
            id="course-import-file"
            ref={fileInputRef}
            type="file"
            accept=".csv,text/csv"
            onChange={handleFileChange}
            disabled={busy}
            aria-invalid={showFileError || undefined}
            className="import-file-input"
            aria-label="Choose a CSV file"
          />
        </div>
        {rowErrors.length > 0 && (
          <div className="import-errors">
            <div className="import-errors-scroll directory-scrollbar" role="group" aria-label="Import validation errors" tabIndex={0}>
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

        <h4 id="import-columns-title" className="import-columns-label">Expected columns</h4>
        <section className="import-help import-help-scroll directory-scrollbar" aria-labelledby="import-columns-title" tabIndex={0}>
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
        </section>

        <div className="modal-footer">
            <button
              type="button"
              className="import-sample-btn action-text-button"
              disabled={copying}
              onClick={async () => {
                setCopying(true);
                try {
                  if (!navigator.clipboard?.writeText) throw new Error("Clipboard unavailable");
                  await navigator.clipboard.writeText(SAMPLE_CSV);
                  operationToast.success({ key: "copy-course-csv", title: "Sample CSV copied", description: "Sample CSV copied to the clipboard." });
                } catch {
                  operationToast.error({ key: "copy-course-csv", title: "Could not copy sample CSV", description: "Allow clipboard access and try again." });
                } finally {
                  setCopying(false);
                }
              }}
            >
              {copying ? "Copying..." : "Copy a sample header row"}
            </button>
          <button
            type="button"
            className="primary-button action-text-button"
            onClick={handleConfirm}
            disabled={busy || outcome?.dryRun === false}
            aria-disabled={busy || blocked || !fileName || !outcome?.dryRun}
          >
            {busy ? (outcome?.dryRun ? "Importing..." : "Validating...") : outcome?.dryRun === false ? "Imported" : "Import now"}
          </button>
        </div>
      </div>
    </div>
  );
}

export default CourseImportModal;
