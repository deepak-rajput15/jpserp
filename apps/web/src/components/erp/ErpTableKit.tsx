import React, { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, FileSpreadsheet } from 'lucide-react';
import { ErpSelect } from './ErpFormKit';

export const ERP_THEAD_TR_CLS = 'bg-slate-50 border-b border-slate-200 text-xs text-slate-500';
export const ERP_STICKY_THEAD_CLS = 'sticky top-0 z-10 bg-slate-50 shadow-[0_1px_0_0_rgb(226,232,240)]';

export interface PaginationState<T> {
  page: number;
  setPage: (p: number) => void;
  pageSize: number;
  setPageSize: (size: number) => void;
  totalItems: number;
  totalPages: number;
  startIndex: number;
  endIndex: number;
  pagedItems: T[];
  resetPage: () => void;
}

export function usePagination<T>(items: T[], defaultPageSize = 25): PaginationState<T> {
  const [page, setPageRaw] = useState(1);
  const [pageSize, setPageSizeRaw] = useState(defaultPageSize);

  const totalItems = items.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);

  useEffect(() => {
    if (page !== safePage) {
      setPageRaw(safePage);
    }
  }, [page, safePage]);

  const startIndex = totalItems === 0 ? 0 : (safePage - 1) * pageSize;
  const endIndex = Math.min(startIndex + pageSize, totalItems);

  const pagedItems = useMemo(
    () => items.slice(startIndex, endIndex),
    [items, startIndex, endIndex]
  );

  function setPage(next: number) {
    setPageRaw(Math.min(Math.max(1, next), totalPages));
  }

  function setPageSize(nextSize: number) {
    setPageSizeRaw(nextSize);
    setPageRaw(1);
  }

  function resetPage() {
    setPageRaw(1);
  }

  return {
    page: safePage,
    setPage,
    pageSize,
    setPageSize,
    totalItems,
    totalPages,
    startIndex,
    endIndex,
    pagedItems,
    resetPage,
  };
}

function buildPageNumbers(current: number, total: number): Array<number | 'ellipsis'> {
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }
  const pages: Array<number | 'ellipsis'> = [1];
  const left = Math.max(2, current - 1);
  const right = Math.min(total - 1, current + 1);

  if (left > 2) pages.push('ellipsis');
  for (let p = left; p <= right; p++) pages.push(p);
  if (right < total - 1) pages.push('ellipsis');
  pages.push(total);
  return pages;
}

export function ErpPagination<T>({
  pagination,
  pageSizeOptions = [10, 25, 50, 100],
  itemLabel = 'records',
}: {
  pagination: PaginationState<T>;
  pageSizeOptions?: number[];
  itemLabel?: string;
}) {
  const { page, setPage, pageSize, setPageSize, totalItems, totalPages, startIndex, endIndex } = pagination;
  const pageNumbers = buildPageNumbers(page, totalPages);

  return (
    <div className="shrink-0 px-4 py-2.5 border-t border-slate-200 bg-slate-50/90 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600 select-none">
      <div className="flex flex-wrap items-center gap-3">
        <span>
          {totalItems === 0 ? (
            <>No {itemLabel}</>
          ) : (
            <>
              Showing <strong className="text-slate-900 tabular-nums">{startIndex + 1}</strong>–
              <strong className="text-slate-900 tabular-nums">{endIndex}</strong> of{' '}
              <strong className="text-slate-900 tabular-nums">{totalItems}</strong> {itemLabel}
            </>
          )}
        </span>
        <div className="flex items-center gap-1.5">
          <span className="text-slate-400">Rows:</span>
          <ErpSelect
            uiSize="xs"
            value={pageSize}
            onChange={(e) => setPageSize(Number(e.target.value))}
          >
            {pageSizeOptions.map((sz) => (
              <option key={sz} value={sz}>
                {sz} / page
              </option>
            ))}
          </ErpSelect>
        </div>
      </div>

      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => setPage(1)}
          disabled={page <= 1}
          title="First page"
          className="h-7 w-7 inline-flex items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 disabled:opacity-40 disabled:pointer-events-none"
        >
          <ChevronsLeft className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => setPage(page - 1)}
          disabled={page <= 1}
          title="Previous page"
          className="h-7 px-2 inline-flex items-center gap-0.5 rounded-md border border-slate-200 bg-white text-slate-600 font-medium hover:bg-slate-100 disabled:opacity-40 disabled:pointer-events-none"
        >
          <ChevronLeft className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Prev</span>
        </button>

        <div className="flex items-center gap-1 mx-0.5">
          {pageNumbers.map((p, idx) =>
            p === 'ellipsis' ? (
              <span key={`e-${idx}`} className="px-1 text-slate-400">
                …
              </span>
            ) : (
              <button
                key={p}
                type="button"
                onClick={() => setPage(p)}
                className={`h-7 min-w-[28px] px-2 rounded-md text-xs font-semibold tabular-nums border transition-colors ${
                  p === page
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {p}
              </button>
            )
          )}
        </div>

        <button
          type="button"
          onClick={() => setPage(page + 1)}
          disabled={page >= totalPages}
          title="Next page"
          className="h-7 px-2 inline-flex items-center gap-0.5 rounded-md border border-slate-200 bg-white text-slate-600 font-medium hover:bg-slate-100 disabled:opacity-40 disabled:pointer-events-none"
        >
          <span className="hidden sm:inline">Next</span>
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => setPage(totalPages)}
          disabled={page >= totalPages}
          title="Last page"
          className="h-7 w-7 inline-flex items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 disabled:opacity-40 disabled:pointer-events-none"
        >
          <ChevronsRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}

export function ErpExcelButton({
  onClick,
  disabled = false,
  label = 'Export Excel',
  compact = false,
  title = 'Export full filtered listing to Excel (.xlsx)',
}: {
  onClick: () => void;
  disabled?: boolean;
  label?: string;
  compact?: boolean;
  title?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      className={`inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-600 hover:text-white hover:border-emerald-600 text-emerald-800 font-semibold transition-colors disabled:opacity-40 disabled:pointer-events-none cursor-pointer shrink-0 whitespace-nowrap ${
        compact ? 'h-7 px-2 text-[10px]' : 'h-8 px-2.5 text-[11px]'
      }`}
    >
      <FileSpreadsheet className={compact ? 'w-3 h-3 shrink-0' : 'w-3.5 h-3.5 shrink-0'} />
      <span>{label}</span>
    </button>
  );
}

export function ErpTableCard<T>({
  header,
  pagination,
  itemLabel = 'records',
  pageSizeOptions,
  children,
}: {
  header?: React.ReactNode;
  pagination: PaginationState<T>;
  itemLabel?: string;
  pageSizeOptions?: number[];
  children: React.ReactNode;
}) {
  return (
    <div className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs flex-1 min-h-[240px] flex flex-col overflow-hidden">
      {header && <div className="shrink-0">{header}</div>}
      <div className="flex-1 min-h-0 overflow-auto">{children}</div>
      <ErpPagination pagination={pagination} itemLabel={itemLabel} pageSizeOptions={pageSizeOptions} />
    </div>
  );
}
