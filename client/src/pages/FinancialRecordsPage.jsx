import TableSearch from "../components/TableSearch";
import { SkeletonLine, SkeletonRows } from "../components/ContentSkeleton";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { listFinancialRecords, downloadFinancialRecords, getFinancialRecord, refundFinancialRecord, cancelDeferredCharge } from "../api/financialRecordApi";
import { getApiErrorMessage } from "../api/authApi";
import { operationToast } from "../utils/operationToast";
import AdvisingDirectoryLayout from "./AdvisingDirectoryLayout";
import DirectoryPagination from "../components/DirectoryPagination";
import DatePicker from "../components/DatePicker";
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
const filterNames = inputNames.filter((name) => name !== "search");

function FinancialHeaderSearch({ value, onSearch }) {
  const [draft, setDraft] = useState({ applied: value, text: value });
  const text = draft.applied === value ? draft.text : value;
  const timerRef = useRef(null);
  useEffect(() => () => window.clearTimeout(timerRef.current), []);
  return <TableSearch label="Search financial records"><input id="financial-header-search" type="search" maxLength={160}
        aria-label="Search financial records" placeholder="Student ID or reference…" value={text}
        onChange={(event) => {
          const next = event.target.value;
          setDraft({ applied: value, text: next });
          window.clearTimeout(timerRef.current);
          timerRef.current = window.setTimeout(() => onSearch(next.trim()), 300);
        }}/></TableSearch>;
}

function FinancialFilters({ params, onApply }) {
  const appliedValues = Object.fromEntries(filterNames.map((key) => [key, params.get(key) || ""]));
  const filterKey = JSON.stringify(appliedValues);
  const [draft, setDraft] = useState(() => ({ filterKey, values: appliedValues }));
  const values = draft.filterKey === filterKey ? draft.values : appliedValues;
  const [error, setError] = useState("");
  const timerRef = useRef(null);
  useEffect(() => () => window.clearTimeout(timerRef.current), []);
  const apply = (next) => {
    if (next.dateFrom && next.dateTo && next.dateFrom > next.dateTo) {
      setError("The start date must not be after the end date."); return;
    }
    setError("");
    onApply(Object.fromEntries(Object.entries(next).map(([key, value]) => [key, value.trim()]).filter(([, value]) => value)));
  };
  const change = (event) => {
    const next = { ...values, [event.target.name]: event.target.value };
    setDraft({ filterKey, values: next });
    window.clearTimeout(timerRef.current);
    if (event.target.name === "search") timerRef.current = window.setTimeout(() => apply(next), 300);
    else apply(next);
  };
  return <form className="directory-record-filters financial-record-filters" aria-label="Financial record search and filters" onSubmit={(event) => {
    event.preventDefault();
    window.clearTimeout(timerRef.current);
    apply(values);
  }}>
    <div><label htmlFor="financial-date-from">From date</label>
      <DatePicker id="financial-date-from" name="dateFrom" label="From date" value={values.dateFrom} onChange={change} /></div>
    <div><label htmlFor="financial-date-to">To date</label>
      <DatePicker id="financial-date-to" name="dateTo" label="To date" value={values.dateTo} onChange={change} /></div>
    <div><label htmlFor="financial-option">Settlement option</label>
      <select id="financial-option" name="settlementOption" value={values.settlementOption} onChange={change}>
        <option value="">All settlement options</option>{OPTIONS.map((value) => <option key={value} value={value}>{label(value)}</option>)}
      </select></div>
    <div><label htmlFor="financial-status">Status</label>
      <select id="financial-status" name="status" value={values.status} onChange={change}>
        <option value="">All statuses</option>{STATUSES.map((value) => <option key={value} value={value}>{label(value)}</option>)}
      </select></div>
    {error ? <p className="financial-inline-error" role="alert">{error}</p> : null}
  </form>;
}

function LoadError({ message, retry }) {
  return <div className="financial-inline-error" role="alert"><p>{message}</p>
    <button className="secondary-button action-text-button" type="button" onClick={retry}>Try again</button></div>;
}

function FinancialRecordsList() {
  const [filterResetKey, setFilterResetKey] = useState(0);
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
  const filters = (
    <FinancialFilters key={filterResetKey} params={params} onApply={(values) => {
      const next = { ...values, ...(params.get("search") ? { search: params.get("search") } : {}), pageSize: String(pageSize) };
      setParams(next); if (new URLSearchParams(next).toString() === query) setAttempt((current) => current + 1);
    }} />
  );

  return (
    <AdvisingDirectoryLayout title="Extra-hours Financial Records" filters={filters} busy={loading}
      onResetFilters={() => {
        setParams((current) => {
          const next = new URLSearchParams(current);
          filterNames.forEach((name) => next.delete(name));
          next.delete("page");
          return next;
        });
        setFilterResetKey((key) => key + 1);
      }}
      headerSearch={<FinancialHeaderSearch value={params.get("search") || ""} onSearch={(search) => {
        setParams((current) => {
          const next = new URLSearchParams(current);
          if (search) next.set("search", search); else next.delete("search");
          next.delete("page");
          return next;
        });
        tableScrollRef.current?.scrollTo({ top: 0 });
      }} />}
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
      {!loading && result?.error ? <LoadError message={result.error} retry={() => setAttempt((current) => current + 1)} /> : null}
      {(loading || data) ? <>
        {loading || data.records.length ? <div ref={tableScrollRef} className="advisor-plans-table-wrap directory-scrollbar" role="group" aria-label="Financial records table" tabIndex={0}>
          {loading && <span className="skeleton-status" role="status">Loading financial records…</span>}
          <table className="advisor-plans-table advisor-directory-table advising-table">
            <caption className="visually-hidden">Search and filter results</caption>
            <thead><tr>{["Student", "Type", "Amount", "Settlement option", "Date", "Status"].map((name) =>
              <th scope="col" key={name}>{name}</th>)}</tr></thead>
            <tbody>{loading ? <SkeletonRows columns={6} matchTable secondaryColumns={[0, 4]} /> : data.records.map((record) => <tr key={record.id} className="financial-record-row"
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
        {data && <DirectoryPagination arrows firstPage label="Results pagination" noun="records" pagination={{
          page: data.page, pageSize: data.pageSize, totalPages: Math.max(1, data.totalPages),
          firstIndex: (data.page - 1) * data.pageSize, total: data.total, pageTo,
          changePageSize: (size) => {
            const next = new URLSearchParams(params);
            next.set("pageSize", String(size)); next.set("page", "1");
            setParams(next);
            tableScrollRef.current?.scrollTo({ top: 0 });
          },
        }} />}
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
  const emphasis = ["Amount", "Request total"].includes(name) ? "amount"
    : name === "Student" ? "student"
      : /ID|reference|Recorded by|Created|updated|date/i.test(name) ? "secondary" : "normal";
  return <div data-emphasis={emphasis}><dt>{name}</dt><dd>{children ?? "Unavailable"}</dd></div>;
}

function FinancialRecordDetails({ recordId }) {
  const navigate = useNavigate();
  const [adjustmentOpen, setAdjustmentOpen] = useState(false);
  const [showReasonError, setShowReasonError] = useState(false);
  const adjustmentDialogRef = useRef(null);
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
  const adjustmentAvailable = Boolean(record?.availableActions?.length);
  useLayoutEffect(() => {
    if (!adjustmentOpen || !adjustmentAvailable) return undefined;
    const dialog = adjustmentDialogRef.current;
    dialog.showModal();
    return () => dialog.close();
  }, [adjustmentOpen, adjustmentAvailable]);
  const suffix = params.toString() ? `?${params}` : "";
  const handleAdjustment = async (event) => {
    event.preventDefault();
    if (savingRef.current || !record?.availableActions?.length) return;
    if (!reason.trim()) {
      setShowReasonError(true);
      const field = event.currentTarget.querySelector("textarea");
      field.focus();
      if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        field.getAnimations().forEach((animation) => animation.cancel());
        field.animate([0, -5, 5, -4, 4, 0].map((x) => ({ transform: `translateX(${x}px)` })),
          { duration: 360, easing: "ease-in-out" });
      }
      return;
    }
    savingRef.current = true; setSaving(true); setFeedback(null);
    try {
      const action = record.availableActions.includes("REFUND") ? refundFinancialRecord : cancelDeferredCharge;
      const response = await action(recordId, reason.trim());
      operationToast.success({ title: record.availableActions.includes("REFUND") ? "Refund completed" : "Deferred charge cancelled",
        description: response.data.message,
      });
      navigate(`/financial-records${suffix}`, { replace: true });
    } catch (error) {
      setFeedback({ text: getApiErrorMessage(error, "Unable to complete this action."), success: false });
      if (error.response?.status === 409) {
        setAdjustmentOpen(false);
        setAttempt((current) => current + 1);
      }
    } finally { savingRef.current = false; setSaving(false); }
  };
  return <main className="financial-details-workspace advisor-directory-page" aria-label="Financial record details">
    {!record && !loading && <nav className="financial-details-navigation" aria-label="Financial record navigation">
      <Link className="page-back-button" to={`/financial-records${suffix}`}><span aria-hidden="true">←</span>Back to results</Link>
    </nav>}
    {loading ? <div className="financial-record-sections" aria-busy="true">
      <span className="skeleton-status" role="status">Loading financial record…</span>
      <section className="admin-panel financial-main-panel advisor-plan-block">
        <header className="advisor-plan-block-heading">
          <div className="advisor-plans-home-slot"><div className="advisor-plans-home-cutout">
            <Link className="page-back-button" to={`/financial-records${suffix}`}><span aria-hidden="true">←</span>Back to results</Link>
          </div></div>
          <h2 className="panel-title">Financial record</h2>
        </header>
        <div className="financial-panel-body"><dl className="financial-details-grid">
          {["Amount", "Record type", "Settlement option", "Record ID", "Status", "Relevant date", "Transaction reference",
            "Deferred-charge reference", "Created", "Last updated", "Recorded by", "Reversal reason"].map(name => (
            <Field key={name} name={name}><SkeletonLine width="65%" /></Field>
          ))}
        </dl></div>
      </section>
      <section className="admin-panel financial-main-panel financial-student-panel advisor-plan-block">
        <header className="advisor-plan-block-heading"><h2 className="panel-title">Student and extra-hours request</h2></header>
        <div className="financial-panel-body">
          <dl className="financial-student-strip">{["Student", "Student ID", "Student email", "Major"].map(name => (
            <Field key={name} name={name}><SkeletonLine width="70%" /></Field>
          ))}</dl>
          <dl className="financial-details-grid">{["Request ID", "Academic term", "Request status", "Coordinator decision",
            "Request settlement status", "Requested hours", "Request total"].map(name => (
            <Field key={name} name={name}><SkeletonLine width="65%" /></Field>
          ))}</dl>
          <div className="financial-table-scroll">
            <table className="advisor-plans-table advising-table"><caption>Requested courses and itemized cost</caption>
              <colgroup><col className="financial-course-column" /><col className="financial-hours-column" /><col className="financial-price-column" /><col className="financial-subtotal-column" /></colgroup>
              <thead><tr>{["Course", "Hours", "Price per hour", "Subtotal"].map(name => <th key={name} scope="col">{name}</th>)}</tr></thead>
              <tbody><SkeletonRows columns={4} rows={2} matchTable secondaryColumns={[]} /></tbody>
            </table>
          </div>
        </div>
      </section>
    </div> : null}
    {!loading && result?.error ? <LoadError message={result.error} retry={() => setAttempt((current) => current + 1)} /> : null}
    {feedback && !adjustmentOpen ? <p className="financial-action-feedback" role={feedback.success ? "status" : "alert"}>{feedback.text}</p> : null}
    {record ? <>
      {adjustmentAvailable && adjustmentOpen ? <dialog ref={adjustmentDialogRef} className="financial-adjustment-dialog"
        aria-labelledby="financial-adjustment-title" aria-describedby="financial-adjustment-description"
        onCancel={(event) => { event.preventDefault(); if (!savingRef.current) setAdjustmentOpen(false); }}>
        <button type="button" className="financial-adjustment-close" aria-label="Close" disabled={saving}
          onClick={() => setAdjustmentOpen(false)}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
        </button>
        <form className="financial-adjustment-form" onSubmit={handleAdjustment} noValidate>
        <h2 className="panel-title" id="financial-adjustment-title">{record.availableActions.includes("REFUND") ? "Refund paid charge" : "Cancel unpaid deferred charge"}</h2>
        <p id="financial-adjustment-description">{record.availableActions.includes("REFUND")
          ? `${money(record.amount)} will be credited to the student's wallet. The related extra hours and unapplied course additions will be revoked.`
          : `${money(record.amount)} will be removed from the next installment. The wallet stays unchanged. The related extra hours and unapplied course additions will be revoked.`}</p>
        <label htmlFor="financial-adjustment-reason">Reason</label>
        <textarea id="financial-adjustment-reason" value={reason} onChange={(event) => setReason(event.target.value)}
          aria-invalid={showReasonError && !reason.trim() || undefined}
          onPointerDown={(event) => {
            const field = event.currentTarget;
            const fixedHeight = adjustmentDialogRef.current.scrollHeight - field.getBoundingClientRect().height;
            field.style.maxHeight = `${Math.max(100, Math.min(180, window.innerHeight * .9 - fixedHeight - 4))}px`;
          }} required maxLength={2000} rows={3} disabled={saving} />
        {feedback ? <p className="financial-action-feedback" role="alert">{feedback.text}</p> : null}
        <button type="submit" className="primary-button action-text-button" disabled={saving} aria-disabled={saving || !reason.trim()}>
          {saving ? "Processing..." : record.availableActions.includes("REFUND") ? "Refund to wallet" : "Cancel deferred charge"}
        </button>
      </form></dialog> : null}
      <div className="financial-record-sections">
      <section className="admin-panel financial-main-panel advisor-plan-block">
        <header className="advisor-plan-block-heading">
          <div className="advisor-plans-home-slot"><div className="advisor-plans-home-cutout">
            <Link className="page-back-button" to={`/financial-records${suffix}`}><span aria-hidden="true">←</span>Back to results</Link>
          </div></div>
          <h2 className="panel-title">Financial record</h2>
        </header>
        <div className="financial-panel-body">
        <dl className="financial-details-grid">
          <Field name="Amount">{money(record.amount)}</Field><Field name="Record type">{label(record.recordType)}</Field>
          <Field name="Settlement option">{label(record.settlementOption)}</Field><Field name="Record ID">{record.id}</Field>
          <Field name="Status"><FinancialTag value={record.status} /></Field><Field name="Relevant date">{dateTime(record.relevantDate)}</Field>
          <Field name="Transaction reference">{record.transactionReference}</Field><Field name="Deferred-charge reference">{record.deferredChargeReference}</Field>
          <Field name="Created">{dateTime(record.createdAt)}</Field><Field name="Last updated">{dateTime(record.updatedAt)}</Field>
          <Field name="Recorded by">{record.createdBy}</Field><Field name="Reversal reason">{record.reversalReason}</Field>
          {record.reversedFrom ? <Field name="Original financial record">
            <Link to={`/financial-records/${record.reversedFrom.id}${suffix}`}>{record.reversedFrom.id}</Link>
          </Field> : null}
        </dl>
        </div>
      </section>
      {record.adjustments?.length ? <section className="admin-panel financial-adjustment-history"><h2 className="panel-title">Adjustment history</h2>
        {record.adjustments.map((entry) => <div className="financial-adjustment-entry" key={entry.id}>
          <Link to={`/financial-records/${entry.id}${suffix}`}>{label(entry.recordType)} · {money(entry.amount)} · {label(entry.status)}</Link>
          <p>{dateTime(entry.date)} · {entry.createdBy || "Unavailable"}</p><p>{entry.reason || "No reason recorded"}</p>
        </div>)}
      </section> : null}
      <section className="admin-panel financial-main-panel financial-student-panel advisor-plan-block">
        <header className="advisor-plan-block-heading">
          <h2 className="panel-title">Student and extra-hours request</h2>
          {adjustmentAvailable && <div className="advisor-plans-home-slot coordinator-filter-slot"><div className="advisor-plans-home-cutout coordinator-filter-cutout">
            <button type="button" className="page-back-button financial-adjustment-open" aria-haspopup="dialog"
              onClick={() => { setFeedback(null); setShowReasonError(false); setAdjustmentOpen(true); }}>
              {record.availableActions.includes("REFUND") ? "Refund paid charge" : "Cancel unpaid deferred charge"}
            </button>
          </div></div>}
        </header>
        <div className="financial-panel-body">
        <dl className="financial-student-strip">
          <Field name="Student">{record.student?.fullName}</Field><Field name="Student ID">{record.student?.studentId}</Field>
          <Field name="Student email">{record.student?.email}</Field><Field name="Major">{record.student?.major}</Field>
        </dl>
        <dl className="financial-details-grid">
          <Field name="Request ID">{record.requestId}</Field><Field name="Academic term">{termLabel(record.academicTerm) || null}</Field>
          {record.request ? <>
            <Field name="Request status">{label(record.request.requestStatus)}</Field><Field name="Coordinator decision">{label(record.request.decisionStatus)}</Field>
            <Field name="Request settlement status">{label(record.request.settlementStatus)}</Field>
            <Field name="Requested hours">{record.request.totalRequestedHours}</Field><Field name="Request total">{money(record.request.totalCost)}</Field>
          </> : null}
        </dl>
        {!record.request ? <p className="admin-hint">Related request details are unavailable.</p> : <div className="financial-table-scroll">
          <table className="advisor-plans-table advising-table"><caption>Requested courses and itemized cost</caption>
            <colgroup><col className="financial-course-column" /><col className="financial-hours-column" /><col className="financial-price-column" /><col className="financial-subtotal-column" /></colgroup>
            <thead><tr>{["Course", "Hours", "Price per hour", "Subtotal"].map((name) => <th key={name} scope="col">{name}</th>)}</tr></thead>
            <tbody>{record.request.items.map((item, index) => <tr key={`${item.code}-${index}`}>
              <td>{item.code} · {item.name}</td><td>{item.requestedHours}</td><td>{money(item.pricePerHour)}</td><td>{money(item.subtotal)}</td>
            </tr>)}</tbody>
          </table></div>}
        </div>
      </section>
      </div>
    </> : null}
  </main>;
}

export default function FinancialRecordsPage() {
  const { recordId } = useParams();
  return <div className={`financial-records-page${recordId ? " financial-record-details-page directory-body-scroll" : ""}`}>{recordId ? <FinancialRecordDetails key={recordId} recordId={recordId} /> : <FinancialRecordsList />}</div>;
}
