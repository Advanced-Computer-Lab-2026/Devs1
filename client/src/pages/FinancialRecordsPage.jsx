import { useEffect, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { listFinancialRecords, downloadFinancialRecords, getFinancialRecord, refundFinancialRecord, cancelDeferredCharge } from "../api/financialRecordApi";
import { getApiErrorMessage } from "../api/authApi";
import AppPageShell from "./AppPageShell";
import FilterPanel from "../components/FilterPanel";
import { termLabel } from "./advisingFormat";
import "./financialRecords.css";

const OPTIONS = ["WALLET", "GATEWAY", "DEFERRED"];
const STATUSES = ["PENDING", "PAID", "OUTSTANDING", "FAILED", "CANCELLED", "REFUNDED", "REVERSED"];
const label = (value) => value ? value.toLowerCase().replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase()) : "Unavailable";
const money = (value) => value == null ? "Unavailable" : `EGP ${Number(value).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const dateTime = (value) => value ? new Date(value).toLocaleString("en-GB", {
  timeZone: "Africa/Cairo", dateStyle: "medium", timeStyle: "short",
}) : "Unavailable";
const inputNames = ["search", "dateFrom", "dateTo", "settlementOption", "status"];

function FinancialFilters({ params, onApply }) {
  const formRef = useRef(null);
  const query = params.toString();
  const [previousQuery, setPreviousQuery] = useState(query);
  const [values, setValues] = useState(() => Object.fromEntries(inputNames.map((key) => [key, params.get(key) || ""])));
  const [error, setError] = useState("");
  // Sync history navigation without remounting the focused search/filter controls.
  if (previousQuery !== query) {
    setPreviousQuery(query);
    setValues(Object.fromEntries(inputNames.map((key) => [key, params.get(key) || ""])));
    setError("");
  }
  const change = (event) => {
    setValues((current) => ({ ...current, [event.target.name]: event.target.value }));
    setError("");
  };
  const apply = () => {
    if (values.dateFrom && values.dateTo && values.dateFrom > values.dateTo) {
      setError("The start date must not be after the end date.");
      const panel = formRef.current?.querySelector("details");
      if (panel) panel.open = true;
      formRef.current?.querySelector("#financial-date-to")?.focus();
      return false;
    }
    setError("");
    onApply(Object.fromEntries(Object.entries(values).map(([key, value]) => [key, value.trim()]).filter(([, value]) => value)));
    return true;
  };
  return <form ref={formRef} className="admin-panel financial-search-panel" aria-label="Financial record search and filters" onSubmit={(event) => {
    event.preventDefault();
    if (apply()) {
      const panel = formRef.current?.querySelector("details");
      if (panel?.open) {
        panel.open = false;
        panel.querySelector("summary").focus();
      }
    }
  }}>
    <div className="directory-toolbar financial-search-toolbar">
    <div className="directory-search financial-search-field"><label htmlFor="financial-search">Search financial records
      <input id="financial-search" name="search" type="search" value={values.search} onChange={change} maxLength={160}
        aria-describedby="financial-search-help" placeholder="Student ID or payment reference" /></label></div>
    <button className="primary-button" type="submit">Search</button>
    <FilterPanel activeCount={inputNames.filter((name) => name !== "search" && params.get(name)).length} onApply={apply} onReset={() => {
      const reset = Object.fromEntries(inputNames.map((name) => [name, name === "search" ? values.search : ""]));
      setValues(reset); setError(""); onApply(reset.search.trim() ? { search: reset.search.trim() } : {});
    }}>
    <div className="financial-record-filters">
    <div><label htmlFor="financial-date-from">From date (Cairo)</label>
      <input id="financial-date-from" name="dateFrom" type="date" value={values.dateFrom} onChange={change} /></div>
    <div><label htmlFor="financial-date-to">To date (Cairo)</label>
      <input id="financial-date-to" name="dateTo" type="date" value={values.dateTo} onChange={change}
        aria-invalid={error ? true : undefined} aria-describedby={error ? "financial-date-error" : undefined} /></div>
    <div><label htmlFor="financial-option">Settlement option</label>
      <select id="financial-option" name="settlementOption" value={values.settlementOption} onChange={change}>
        <option value="">All settlement options</option>{OPTIONS.map((value) => <option key={value} value={value}>{label(value)}</option>)}
      </select></div>
    <div><label htmlFor="financial-status">Status</label>
      <select id="financial-status" name="status" value={values.status} onChange={change}>
        <option value="">All statuses</option>{STATUSES.map((value) => <option key={value} value={value}>{label(value)}</option>)}
      </select></div>
    </div>
    {error ? <p id="financial-date-error" className="financial-inline-error" role="alert">{error}</p> : null}
    </FilterPanel>
    </div>
    <p id="financial-search-help" className="financial-help">Search by student ID, transaction reference, deferred-charge reference or complete request ID.</p>
  </form>;
}

function LoadError({ message, retry }) {
  return <div className="financial-inline-error" role="alert"><p>{message}</p>
    <button className="secondary-button" type="button" onClick={retry}>Try again</button></div>;
}

function FinancialRecordsList() {
  const [params, setParams] = useSearchParams();
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState(null);
  const [exporting, setExporting] = useState(false);
  const [exportMessage, setExportMessage] = useState(null);
  const query = params.toString();
  const key = `${query}:${attempt}`;
  useEffect(() => {
    let cancelled = false;
    listFinancialRecords(Object.fromEntries(new URLSearchParams(query)))
      .then((response) => { if (!cancelled) setResult({ key, data: response.data }); })
      .catch((error) => { if (!cancelled) setResult({ key, error: getApiErrorMessage(error, "Unable to load financial records.") }); });
    return () => { cancelled = true; };
  }, [query, key]);
  const loading = result?.key !== key;
  const data = !loading ? result?.data : null;
  const pageTo = (page) => { const next = new URLSearchParams(params); next.set("page", String(page)); setParams(next); };
  const suffix = query ? `?${query}` : "";
  const exportFilteredRecords = async () => {
    if (exporting) return;
    setExporting(true); setExportMessage(null);
    try {
      const filters = Object.fromEntries([...params.entries()].filter(([name, value]) => inputNames.includes(name) && value));
      const response = await downloadFinancialRecords(filters);
      const downloadUrl = window.URL.createObjectURL(response.data);
      const anchor = document.createElement("a");
      anchor.href = downloadUrl;
      anchor.download = "extra-hours-financial-records.csv";
      document.body.appendChild(anchor); anchor.click(); anchor.remove();
      window.URL.revokeObjectURL(downloadUrl);
      setExportMessage({ text: "Filtered financial records exported.", success: true });
    } catch {
      setExportMessage({ text: "Unable to export financial records.", success: false });
    } finally { setExporting(false); }
  };
  return <AppPageShell eyebrow="FINANCIAL RECORDS" title="Extra-hours financial records"
    description="Search payments, deferred charges, refunds and reversals. Dates are shown and filtered in Cairo time."
    backTo="/home" backLabel="Home" wide>
    <FinancialFilters params={params} onApply={(values) => {
      setParams(values); if (new URLSearchParams(values).toString() === query) setAttempt((current) => current + 1);
    }} />
    <section className="admin-panel" aria-busy={loading}>
      {loading ? <p role="status" className="admin-hint">Loading financial records...</p> : null}
      {!loading && result?.error ? <LoadError message={result.error} retry={() => setAttempt((current) => current + 1)} /> : null}
      {data ? <>
        <div className="panel-header"><h2 className="panel-title">Financial records</h2>
          <div className="financial-export-actions">
            <span className="section-meta">{data.total} record{data.total === 1 ? "" : "s"} · Newest first</span>
            <button className="secondary-button" type="button" onClick={exportFilteredRecords} disabled={exporting}>
              {exporting ? "Exporting..." : "Export CSV"}
            </button>
          </div>
        </div>
        {exportMessage ? <p className="financial-action-feedback" role={exportMessage.success ? "status" : "alert"}>{exportMessage.text}</p> : null}
        {data.records.length ? <div className="financial-table-scroll"><table className="group-table advising-table financial-records-table">
          <caption>Search and filter results</caption>
          <thead><tr>{["Student", "Payment", "Amount", "Reference", "Date & status (Cairo)", "Details"].map((name) =>
            <th scope="col" key={name}>{name}</th>)}</tr></thead>
          <tbody>{data.records.map((record) => <tr key={record.id}>
            <td><span className="cell-primary">{record.student?.fullName || "Unavailable"}</span>
              <span className="cell-secondary">{record.student?.studentId || "Unavailable"}</span></td>
            <td><span className="cell-primary">{label(record.recordType)}</span>
              <span className="cell-secondary">{label(record.settlementOption)}</span></td>
            <td className="financial-amount">{money(record.amount)}</td>
            <td className="financial-reference">{record.transactionReference || record.deferredChargeReference || "—"}</td>
            <td><span className="cell-primary">{dateTime(record.relevantDate)}</span>
              <span className="financial-status">{label(record.status)}</span></td>
            <td><Link className="secondary-button" aria-label={`Details for ${record.transactionReference || record.deferredChargeReference || record.id}`}
              to={`/financial-records/${record.id}${suffix}`}>Details</Link></td>
          </tr>)}</tbody>
        </table></div> : <p className="admin-hint">{data.total ? "No financial records on this page." : "No financial records match your search and filters."}</p>}
        <div className="financial-pagination" aria-label="Results pagination">
          {data.page > 1 ? <button className="secondary-button" type="button" onClick={() => pageTo(1)}>First page</button> : null}
          <button className="secondary-button" type="button" disabled={data.page <= 1} onClick={() => pageTo(data.page - 1)}>Previous</button>
          <span>Page {data.page} of {Math.max(1, data.totalPages)}</span>
          <button className="secondary-button" type="button" disabled={data.page >= data.totalPages} onClick={() => pageTo(data.page + 1)}>Next</button>
        </div>
      </> : null}
    </section>
  </AppPageShell>;
}

function Field({ name, children }) {
  return <div><dt>{name}</dt><dd>{children ?? "Unavailable"}</dd></div>;
}

function FinancialRecordDetails({ recordId }) {
  const [params] = useSearchParams();
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState(null);
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState("");
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const savingRef = useRef(false);
  const reasonInput = useRef(null);
  const key = `${recordId}:${attempt}`;
  useEffect(() => {
    let cancelled = false;
    getFinancialRecord(recordId)
      .then((response) => { if (!cancelled) setResult({ key, data: response.data }); })
      .catch((error) => { if (!cancelled) setResult({ key, error: getApiErrorMessage(error, "Unable to load this financial record.") }); });
    return () => { cancelled = true; };
  }, [recordId, key]);
  const loading = result?.key !== key;
  const record = !loading ? result?.data : null;
  const suffix = params.toString() ? `?${params}` : "";
  const handleAdjustment = async (event) => {
    event.preventDefault();
    if (savingRef.current || !record?.availableActions?.length) return;
    if (!reason.trim()) {
      setReasonError("Enter a reason before submitting this adjustment.");
      reasonInput.current?.focus();
      return;
    }
    setReasonError("");
    savingRef.current = true; setSaving(true); setFeedback(null);
    try {
      const action = record.availableActions.includes("REFUND") ? refundFinancialRecord : cancelDeferredCharge;
      const response = await action(recordId, reason.trim());
      setFeedback({ text: response.data.message, success: true }); setReason("");
      setAttempt((current) => current + 1);
    } catch (error) {
      setFeedback({ text: getApiErrorMessage(error, "Unable to complete this action."), success: false });
      if (error.response?.status === 409) setAttempt((current) => current + 1);
    } finally { savingRef.current = false; setSaving(false); }
  };
  return <AppPageShell eyebrow="FINANCIAL RECORD" title="Financial record details"
    backTo={`/financial-records${suffix}`} backLabel="Back to results" wide>
    {loading ? <p role="status" className="admin-hint">Loading financial record...</p> : null}
    {!loading && result?.error ? <LoadError message={result.error} retry={() => setAttempt((current) => current + 1)} /> : null}
    {feedback ? <p className="financial-action-feedback" role={feedback.success ? "status" : "alert"}>{feedback.text}</p> : null}
    {record ? <>
      {record.availableActions?.length ? <form className="admin-panel financial-adjustment-form" onSubmit={handleAdjustment} noValidate>
        <h2 className="panel-title">{record.availableActions.includes("REFUND") ? "Refund paid charge" : "Cancel unpaid deferred charge"}</h2>
        <p>{record.availableActions.includes("REFUND")
          ? `${money(record.amount)} will be credited to the student's wallet. The related extra hours and unapplied course additions will be revoked.`
          : `${money(record.amount)} will be removed from the next installment. The wallet stays unchanged. The related extra hours and unapplied course additions will be revoked.`}</p>
        <label htmlFor="financial-adjustment-reason">Reason (required)</label>
        <textarea ref={reasonInput} id="financial-adjustment-reason" value={reason} onChange={(event) => { setReason(event.target.value); setReasonError(""); }} required maxLength={2000} rows={3} disabled={saving}
          aria-invalid={reasonError ? true : undefined} aria-describedby={reasonError ? "financial-adjustment-reason-error" : undefined} />
        {reasonError ? <p id="financial-adjustment-reason-error" className="financial-inline-error" role="alert">{reasonError}</p> : null}
        <button type="submit" className="primary-button" disabled={saving}>
          {saving ? "Processing..." : record.availableActions.includes("REFUND") ? "Refund to wallet" : "Cancel deferred charge"}
        </button>
      </form> : null}
      <section className="admin-panel"><h2 className="panel-title">Financial record</h2>
        <dl className="financial-details-grid">
          <Field name="Record ID">{record.id}</Field><Field name="Record type">{label(record.recordType)}</Field>
          <Field name="Amount">{money(record.amount)}</Field><Field name="Settlement option">{label(record.settlementOption)}</Field>
          <Field name="Status">{label(record.status)}</Field><Field name="Relevant date (Cairo)">{dateTime(record.relevantDate)}</Field>
          <Field name="Transaction reference">{record.transactionReference}</Field><Field name="Deferred-charge reference">{record.deferredChargeReference}</Field>
          <Field name="Created (Cairo)">{dateTime(record.createdAt)}</Field><Field name="Last updated (Cairo)">{dateTime(record.updatedAt)}</Field>
          <Field name="Recorded by">{record.createdBy}</Field><Field name="Reversal reason">{record.reversalReason}</Field>
          {record.reversedFrom ? <Field name="Original financial record">
            <Link to={`/financial-records/${record.reversedFrom.id}${suffix}`}>{record.reversedFrom.id}</Link>
          </Field> : null}
        </dl>
      </section>
      {record.adjustments?.length ? <section className="admin-panel"><h2 className="panel-title">Adjustment history</h2>
        {record.adjustments.map((entry) => <div className="financial-adjustment-entry" key={entry.id}>
          <Link to={`/financial-records/${entry.id}${suffix}`}>{label(entry.recordType)} · {money(entry.amount)} · {label(entry.status)}</Link>
          <p>{dateTime(entry.date)} · {entry.createdBy || "Unavailable"}</p><p>{entry.reason || "No reason recorded"}</p>
        </div>)}
      </section> : null}
      <section className="admin-panel"><h2 className="panel-title">Student and extra-hours request</h2>
        <dl className="financial-details-grid">
          <Field name="Student">{record.student?.fullName}</Field><Field name="Student ID">{record.student?.studentId}</Field>
          <Field name="Student email">{record.student?.email}</Field><Field name="Major">{record.student?.major}</Field>
          <Field name="Request ID">{record.requestId}</Field><Field name="Academic term">{termLabel(record.academicTerm) || null}</Field>
          {record.request ? <>
            <Field name="Request status">{label(record.request.requestStatus)}</Field><Field name="Coordinator decision">{label(record.request.decisionStatus)}</Field>
            <Field name="Request settlement status">{label(record.request.settlementStatus)}</Field>
            <Field name="Requested hours">{record.request.totalRequestedHours}</Field><Field name="Request total">{money(record.request.totalCost)}</Field>
          </> : null}
        </dl>
        {!record.request ? <p className="admin-hint">Related request details are unavailable.</p> : <div className="financial-table-scroll">
          <table className="group-table advising-table"><caption>Requested courses and itemized cost</caption>
            <thead><tr>{["Course", "Hours", "Price per hour", "Subtotal"].map((name) => <th key={name} scope="col">{name}</th>)}</tr></thead>
            <tbody>{record.request.items.map((item, index) => <tr key={`${item.code}-${index}`}>
              <td>{item.code} · {item.name}</td><td>{item.requestedHours}</td><td>{money(item.pricePerHour)}</td><td>{money(item.subtotal)}</td>
            </tr>)}</tbody>
          </table></div>}
      </section>
    </> : null}
  </AppPageShell>;
}

export default function FinancialRecordsPage() {
  const { recordId } = useParams();
  return <div className="financial-records-page">{recordId ? <FinancialRecordDetails key={recordId} recordId={recordId} /> : <FinancialRecordsList />}</div>;
}
