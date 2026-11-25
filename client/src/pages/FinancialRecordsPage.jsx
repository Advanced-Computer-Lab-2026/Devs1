import ContentSkeleton from "../components/ContentSkeleton";
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { listFinancialRecords, downloadFinancialRecords, getFinancialRecord, refundFinancialRecord, cancelDeferredCharge } from "../api/financialRecordApi";
import { getApiErrorMessage } from "../api/authApi";
import { operationToast } from "../utils/operationToast";
import AdvisingDirectoryLayout from "./AdvisingDirectoryLayout";
import DirectoryPagination from "../components/DirectoryPagination";
import { termLabel } from "./advisingFormat";
import "./financialRecords.css";
import "./directoryScrollbar.css";

const OPTIONS = ["WALLET", "GATEWAY", "DEFERRED"];
const STATUSES = ["PENDING", "PAID", "OUTSTANDING", "FAILED", "CANCELLED", "REFUNDED"];
const label = (value) => value ? value.toLowerCase().replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase()) : "Unavailable";
const money = (value) => value == null ? "Unavailable" : `EGP ${Number(value).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const dateTime = (value) => value ? new Date(value).toLocaleString("en-GB", {
  timeZone: "Africa/Cairo", dateStyle: "medium", timeStyle: "short", hour12: true,
}) : "Unavailable";
const inputNames = ["search", "dateFrom", "dateTo", "settlementOption", "status"];

function FinancialFilters({ params, onApply }) {
  const [values, setValues] = useState(() => Object.fromEntries(inputNames.map((key) => [key, params.get(key) || ""])));
  const [error, setError] = useState("");
  const change = (event) => setValues((current) => ({ ...current, [event.target.name]: event.target.value }));
  return <form className="directory-record-filters financial-record-filters" aria-label="Financial record search and filters" onSubmit={(event) => {
    event.preventDefault();
    if (values.dateFrom && values.dateTo && values.dateFrom > values.dateTo) {
      setError("The start date must not be after the end date."); return;
    }
    setError("");
    onApply(Object.fromEntries(Object.entries(values).map(([key, value]) => [key, value.trim()]).filter(([, value]) => value)));
  }}>
    <div className="financial-search-field"><label htmlFor="financial-search">Search financial records</label>
      <input id="financial-search" name="search" type="search" value={values.search} onChange={change} maxLength={160}
        placeholder="Student ID, request ID, transaction or deferred-charge reference" />
      <p className="financial-help">Search matches student IDs and references, or a complete request ID.</p></div>
    <div><label htmlFor="financial-date-from">From date (Cairo)</label>
      <input id="financial-date-from" name="dateFrom" type="date" value={values.dateFrom} onChange={change} /></div>
    <div><label htmlFor="financial-date-to">To date (Cairo)</label>
      <input id="financial-date-to" name="dateTo" type="date" value={values.dateTo} onChange={change} /></div>
    <div><label htmlFor="financial-option">Settlement option</label>
      <select id="financial-option" name="settlementOption" value={values.settlementOption} onChange={change}>
        <option value="">All settlement options</option>{OPTIONS.map((value) => <option key={value} value={value}>{label(value)}</option>)}
      </select></div>
    <div><label htmlFor="financial-status">Status</label>
      <select id="financial-status" name="status" value={values.status} onChange={change}>
        <option value="">All statuses</option>{STATUSES.map((value) => <option key={value} value={value}>{label(value)}</option>)}
      </select></div>
    {error ? <p className="financial-inline-error" role="alert">{error}</p> : null}
    <div className="directory-filter-actions"><button className="primary-button" type="submit">Search & filter</button>
      <button className="secondary-button" type="button" onClick={() => {
        setValues(Object.fromEntries(inputNames.map((name) => [name, ""]))); setError(""); onApply({});
      }}>Reset</button></div>
  </form>;
}

function LoadError({ message, retry }) {
  return <div className="financial-inline-error" role="alert"><p>{message}</p>
    <button className="secondary-button" type="button" onClick={retry}>Try again</button></div>;
}

function FinancialRecordsList() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState(null);
  const [exporting, setExporting] = useState(false);
  const exportRef = useRef(false);
  const tableScrollRef = useRef(null);
  const pageSize = [10, 25, 50].includes(Number(params.get("pageSize"))) ? Number(params.get("pageSize")) : 10;
  const query = params.toString();
  const key = `${query}:${attempt}`;
  useEffect(() => {
    let cancelled = false;
    listFinancialRecords({ ...Object.fromEntries(new URLSearchParams(query)), pageSize })
      .then((response) => { if (!cancelled) setResult({ key, data: response.data }); })
      .catch((error) => { if (!cancelled) setResult({ key, error: getApiErrorMessage(error, "Unable to load financial records.") }); });
    return () => { cancelled = true; };
  }, [query, key, pageSize]);
  const loading = result?.key !== key;
  const data = !loading ? result?.data : null;
  const pageTo = (page) => {
    const next = new URLSearchParams(params);
    next.set("page", String(page));
    setParams(next);
    tableScrollRef.current?.scrollTo({ top: 0 });
  };
  const suffix = query ? `?${query}` : "";
  const exportFilteredRecords = async () => {
    if (exportRef.current) return;
    exportRef.current = true;
    setExporting(true);
    operationToast.loading({ key: "financial-records-export", title: "Exporting financial records", description: "Preparing the filtered CSV file." });
    try {
      const filters = Object.fromEntries([...params.entries()].filter(([name, value]) => inputNames.includes(name) && value));
      const response = await downloadFinancialRecords(filters);
      const downloadUrl = window.URL.createObjectURL(response.data);
      const anchor = document.createElement("a");
      anchor.href = downloadUrl;
      anchor.download = "extra-hours-financial-records.csv";
      document.body.appendChild(anchor); anchor.click(); anchor.remove();
      window.URL.revokeObjectURL(downloadUrl);
      operationToast.success({ key: "financial-records-export", title: "Financial records exported", description: "The filtered CSV file has been downloaded." });
    } catch {
      operationToast.error({ key: "financial-records-export", title: "Export failed",
        description: "The financial records CSV could not be downloaded. Try again.",
        button: { title: "Retry", onClick: () => { void exportFilteredRecords(); } },
      });
    } finally { exportRef.current = false; setExporting(false); }
  };
  const recordCount = data ? `${data.total} record${data.total === 1 ? "" : "s"}` : null;
  const filters = (
    <FinancialFilters key={query} params={params} onApply={(values) => {
      const next = { ...values, pageSize: String(pageSize) };
      setParams(next); if (new URLSearchParams(next).toString() === query) setAttempt((current) => current + 1);
    }} />
  );

  return (
    <AdvisingDirectoryLayout title="Extra-hours Financial Records" filters={filters} busy={loading}
      headerStudentCount={recordCount}
      filterAdjacentAction={data && (
        <button className="page-back-button directory-export-button" type="button" onClick={exportFilteredRecords} disabled={exporting}
          aria-label={exporting ? "Exporting..." : "Export CSV"} title={exporting ? "Exporting..." : "Export CSV"}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
            strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4" />
          </svg>
          <span className="directory-export-label">{exporting ? "Exporting..." : "Export CSV"}</span>
        </button>
      )}
    >
      {loading ? <ContentSkeleton variant="table" columns={["Student", "Type", "Amount", "Settlement option", "Date", "Status"]} refreshing={Boolean(data)} label="Loading financial records..." /> : null}
      {!loading && result?.error ? <LoadError message={result.error} retry={() => setAttempt((current) => current + 1)} /> : null}
      {data ? <>
        {data.records.length ? <div ref={tableScrollRef} className="advisor-plans-table-wrap directory-scrollbar" role="group" aria-label="Financial records table" tabIndex={0}>
          <table className="advisor-plans-table advisor-directory-table advising-table">
            <caption className="visually-hidden">Search and filter results</caption>
            <thead><tr>{["Student", "Type", "Amount", "Settlement option", "Date", "Status"].map((name) =>
              <th scope="col" key={name}>{name}</th>)}</tr></thead>
            <tbody>{data.records.map((record) => <tr key={record.id} className="financial-record-row"
              onClick={(event) => {
                if (!event.target.closest("a")) navigate(`/financial-records/${record.id}${suffix}`);
              }}>
              <td><Link className="cell-primary financial-record-link" to={`/financial-records/${record.id}${suffix}`}
                aria-label={`View financial record for ${record.student?.fullName || record.student?.studentId || "student"}`}>
                {record.student?.fullName || "Unavailable"}</Link>
                <span className="cell-secondary">{record.student?.studentId || "Unavailable"}</span></td>
              <td><FinancialTag value={record.recordType} /></td>
              <td className="financial-amount">{money(record.amount)}</td><td><FinancialTag value={record.settlementOption} /></td>
              <td><FinancialTableDate value={record.relevantDate} /></td><td><FinancialTag value={record.status} /></td>
            </tr>)}
              <tr className="advisor-plans-grid-fill" aria-hidden="true">
                <td /><td /><td /><td /><td /><td />
              </tr>
            </tbody>
          </table>
        </div> : <p className="admin-hint">{data.total ? "No financial records on this page." : "No financial records match your search and filters."}</p>}
        <DirectoryPagination arrows label="Financial record pages" noun="records" pagination={{
          page: data.page, pageSize: data.pageSize, totalPages: Math.max(1, data.totalPages),
          firstIndex: (data.page - 1) * data.pageSize, total: data.total, pageTo,
          changePageSize: (size) => {
            const next = new URLSearchParams(params);
            next.set("pageSize", String(size)); next.set("page", "1");
            setParams(next);
            tableScrollRef.current?.scrollTo({ top: 0 });
          },
        }} />
      </> : null}
    </AdvisingDirectoryLayout>
  );
}

function FinancialTableDate({ value }) {
  if (!value) return "Unavailable";
  const date = new Date(value);
  return <time className="financial-table-date" dateTime={date.toISOString()}>
    <span>{date.toLocaleDateString("en-GB", { timeZone: "Africa/Cairo", dateStyle: "medium" })}</span>
    <span className="financial-table-time">{date.toLocaleTimeString("en-GB", {
      timeZone: "Africa/Cairo", hour: "2-digit", minute: "2-digit", hour12: true,
    }).toLowerCase()}</span>
  </time>;
}

function FinancialTag({ value }) {
  return <span className="financial-tag" data-value={value}>{label(value)}</span>;
}

function Field({ name, children }) {
  return <div><dt>{name}</dt><dd>{children ?? "Unavailable"}</dd></div>;
}

function FinancialRecordDetails({ recordId }) {
  const [params] = useSearchParams();
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState(null);
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const savingRef = useRef(false);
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
    if (savingRef.current || !reason.trim() || !record?.availableActions?.length) return;
    savingRef.current = true; setSaving(true); setFeedback(null);
    try {
      const action = record.availableActions.includes("REFUND") ? refundFinancialRecord : cancelDeferredCharge;
      const response = await action(recordId, reason.trim());
      operationToast.success({ title: record.availableActions.includes("REFUND") ? "Refund completed" : "Deferred charge cancelled",
        description: response.data.message,
      });
      setReason("");
      setAttempt((current) => current + 1);
    } catch (error) {
      setFeedback({ text: getApiErrorMessage(error, "Unable to complete this action."), success: false });
      if (error.response?.status === 409) setAttempt((current) => current + 1);
    } finally { savingRef.current = false; setSaving(false); }
  };
  return <AdvisingDirectoryLayout title="Financial record details" busy={loading}
    backTo={`/financial-records${suffix}`} backLabel="Back to results"
    headerStudentCount={record ? <FinancialTag value={record.status} /> : null}>
    {loading ? <ContentSkeleton variant="details" fields={8} refreshing={Boolean(record)} label="Loading financial record..." /> : null}
    {!loading && result?.error ? <LoadError message={result.error} retry={() => setAttempt((current) => current + 1)} /> : null}
    {feedback ? <p className="financial-action-feedback" role={feedback.success ? "status" : "alert"}>{feedback.text}</p> : null}
    {record ? <>
      <section className="financial-record-overview" aria-label="Record summary">
        <div><span className="financial-summary-label">Amount</span><strong className="financial-summary-amount">{money(record.amount)}</strong></div>
        <div><span className="financial-summary-label">Record type</span><FinancialTag value={record.recordType} /></div>
        <div><span className="financial-summary-label">Settlement option</span><FinancialTag value={record.settlementOption} /></div>
        <div><span className="financial-summary-label">Student</span><strong>{record.student?.fullName || "Unavailable"}</strong><span className="financial-summary-student-id">{record.student?.studentId}</span></div>
      </section>
      {record.availableActions?.length ? <form className="admin-panel financial-adjustment-form" onSubmit={handleAdjustment}>
        <h2 className="panel-title">{record.availableActions.includes("REFUND") ? "Refund paid charge" : "Cancel unpaid deferred charge"}</h2>
        <p>{record.availableActions.includes("REFUND")
          ? `${money(record.amount)} will be credited to the student's wallet. The related extra hours and unapplied course additions will be revoked.`
          : `${money(record.amount)} will be removed from the next installment. The wallet stays unchanged. The related extra hours and unapplied course additions will be revoked.`}</p>
        <label htmlFor="financial-adjustment-reason">Reason (required)</label>
        <textarea id="financial-adjustment-reason" value={reason} onChange={(event) => setReason(event.target.value)} required maxLength={2000} rows={3} disabled={saving} />
        <button type="submit" className="primary-button" disabled={saving || !reason.trim()}>
          {saving ? "Processing..." : record.availableActions.includes("REFUND") ? "Refund to wallet" : "Cancel deferred charge"}
        </button>
      </form> : null}
      <section className="admin-panel"><h2 className="panel-title">Financial record</h2>
        <dl className="financial-details-grid">
          <Field name="Record ID">{record.id}</Field><Field name="Record type">{label(record.recordType)}</Field>
          <Field name="Amount">{money(record.amount)}</Field><Field name="Settlement option">{label(record.settlementOption)}</Field>
          <Field name="Status"><FinancialTag value={record.status} /></Field><Field name="Relevant date (Cairo)">{dateTime(record.relevantDate)}</Field>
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
          <table className="advisor-plans-table advising-table"><caption>Requested courses and itemized cost</caption>
            <thead><tr>{["Course", "Hours", "Price per hour", "Subtotal"].map((name) => <th key={name} scope="col">{name}</th>)}</tr></thead>
            <tbody>{record.request.items.map((item, index) => <tr key={`${item.code}-${index}`}>
              <td>{item.code} · {item.name}</td><td>{item.requestedHours}</td><td>{money(item.pricePerHour)}</td><td>{money(item.subtotal)}</td>
            </tr>)}</tbody>
          </table></div>}
      </section>
    </> : null}
  </AdvisingDirectoryLayout>;
}

export default function FinancialRecordsPage() {
  const { recordId } = useParams();
  return <div className={`financial-records-page${recordId ? " financial-record-details-page directory-body-scroll" : ""}`}>{recordId ? <FinancialRecordDetails key={recordId} recordId={recordId} /> : <FinancialRecordsList />}</div>;
}
