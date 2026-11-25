import "../pages/courseOfferingDirectory.css";

export default function DirectoryPagination({ pagination, label, noun, loading = false, busy = false, firstPage = false, arrows = false }) {
  const { page, pageSize, totalPages, firstIndex, total, pageTo, changePageSize } = pagination;
  if (loading || !total) return null;
  return <nav className="offering-pagination" aria-label={label} aria-busy={busy}>
    <label className="offering-page-size"><span className="offering-page-size-text">Rows per page</span>
      <select className="page-back-button" value={pageSize} disabled={busy} onChange={(event) => changePageSize(Number(event.target.value))}>
        {[...new Set([10, 25, 50, pageSize])].sort((a, b) => a - b).map((size) => <option key={size} value={size}>{size}</option>)}
      </select>
    </label>
    <span className="offering-page-range" role="status">{total ? firstIndex + 1 : 0}–{Math.min(firstIndex + pageSize, total)} of {total} {noun}</span>
    <div className="offering-page-controls">
      {firstPage && page > 1 && <button className="page-back-button pagination-first" type="button" disabled={busy} onClick={() => pageTo(1)}>First page</button>}
      <button className="page-back-button pagination-previous" type="button" aria-label="Previous" title="Previous page" disabled={busy || page <= 1} onClick={() => pageTo(page - 1)}>
        {arrows ? <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m14 6-6 6 6 6" /></svg> : "Previous"}
      </button>
      <span>Page {page} of {totalPages}</span>
      <button className="page-back-button pagination-next" type="button" aria-label="Next" title="Next page" disabled={busy || page >= totalPages} onClick={() => pageTo(page + 1)}>
        {arrows ? <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m10 6 6 6-6 6" /></svg> : "Next"}
      </button>
    </div>
  </nav>;
}
