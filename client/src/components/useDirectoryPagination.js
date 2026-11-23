import { useState } from "react";

// Matches Course Offerings: paginate filtered results, reset on filter/size
// changes, clamp after deletions, and return the scrolling results to the top.
export default function useDirectoryPagination(rows, filterKey, onPageChange) {
  const [pageSize, setPageSize] = useState(10);
  const [pagination, setPagination] = useState({ filterKey, page: 1 });
  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
  const page = Math.min(pagination.filterKey === filterKey ? pagination.page : 1, totalPages);
  const firstIndex = (page - 1) * pageSize;
  const pageTo = (nextPage) => {
    setPagination({ filterKey, page: Math.max(1, Math.min(nextPage, totalPages)) });
    onPageChange?.();
  };
  return {
    visibleRows: rows.slice(firstIndex, firstIndex + pageSize),
    page, pageSize, totalPages, firstIndex, total: rows.length, pageTo,
    changePageSize: (size) => { setPageSize(size); pageTo(1); },
  };
}

