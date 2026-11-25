import "../pages/courseOfferingDirectory.css";

export default function DirectoryPagination({ pagination, label, noun, loading = false, arrows = false }) {
  const { page, pageSize, totalPages, firstIndex, total, pageTo, changePageSize } = pagination;
  if (loading || !total) return null;
  return <nav className="offering-pagination" aria-label={label}>
    <label className="offering-page-size">Rows per page
      <select className="page-back-button" value={pageSize} onChange={(event) => changePageSize(Number(event.target.value))}>
        {[10, 25, 50].map((size) => <option key={size} value={size}>{size}</option>)}
      </select>
    </label>
    <span className="offering-page-range" role="status">{firstIndex + 1}–{Math.min(firstIndex + pageSize, total)} of {total} {noun}</span>
    <div className="offering-page-controls">
      <button className="page-back-button" type="button" aria-label="Previous page" title="Previous page" disabled={page === 1} onClick={() => pageTo(page - 1)}>
        {arrows ? <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m14 6-6 6 6 6" /></svg> : "Previous"}
      </button>
      <span>Page {page} of {totalPages}</span>
      <button className="page-back-button" type="button" aria-label="Next page" title="Next page" disabled={page === totalPages} onClick={() => pageTo(page + 1)}>
        {arrows ? <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m10 6 6 6-6 6" /></svg> : "Next"}
      </button>
    </div>
  </nav>;
}
