import { useMemo, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, Search } from 'lucide-react';

export interface ColumnDef<T> {
  key: string;
  header: string;
  align?: 'left' | 'right';
  sortable?: boolean;
  sortValue?: (row: T) => string | number;
  render: (row: T) => ReactNode;
}

interface DataTableProps<T> {
  rows: T[];
  columns: ColumnDef<T>[];
  rowKey: (row: T, index: number) => string;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  searchPlaceholder?: string;
  searchValue?: string;
  onSearchChange?: (val: string) => void;
  filterControls?: ReactNode;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyAction?: ReactNode;
  pageSize?: number;
}

export function DataTable<T>({
  rows,
  columns,
  rowKey,
  loading = false,
  error = null,
  onRetry,
  searchPlaceholder = 'Search records...',
  searchValue,
  onSearchChange,
  filterControls,
  emptyTitle = 'No records found',
  emptyDescription = 'No rows match the current query or database filter.',
  emptyAction,
  pageSize = 12,
}: DataTableProps<T>) {
  const [sortKey, setSortKey] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(1);

  const sortedRows = useMemo(() => {
    if (!sortKey) return rows;
    const col = columns.find((c) => c.key === sortKey);
    if (!col?.sortValue) return rows;
    const getVal = col.sortValue;
    return [...rows].sort((a, b) => {
      const va = getVal(a);
      const vb = getVal(b);
      if (typeof va === 'number' && typeof vb === 'number') {
        return sortDir === 'asc' ? va - vb : vb - va;
      }
      return sortDir === 'asc'
        ? String(va).localeCompare(String(vb))
        : String(vb).localeCompare(String(va));
    });
  }, [rows, columns, sortKey, sortDir]);

  const totalPages = Math.max(1, Math.ceil(sortedRows.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedRows = sortedRows.slice((safePage - 1) * pageSize, safePage * pageSize);

  const handleSort = (key: string) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
    setPage(1);
  };

  return (
    <div
      className="rounded-xl border border-erp-border bg-erp-surface text-erp-ink"
      style={{ boxShadow: 'var(--erp-card-shadow)' }}
    >
      {(onSearchChange || filterControls) && (
        <div className="flex flex-col gap-3 border-b border-erp-border px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
          {onSearchChange ? (
            <div className="relative w-full sm:max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-erp-muted" />
              <input
                type="search"
                value={searchValue ?? ''}
                onChange={(e) => {
                  onSearchChange(e.target.value);
                  setPage(1);
                }}
                placeholder={searchPlaceholder}
                className="w-full rounded-lg border border-erp-border bg-erp-surface-2 py-2 pl-9 pr-3 text-sm text-erp-ink placeholder:text-erp-muted transition-colors focus:border-erp-accent focus:bg-erp-surface focus:outline-none"
              />
            </div>
          ) : (
            <div />
          )}
          {filterControls && (
            <div className="flex flex-wrap items-center gap-2.5">{filterControls}</div>
          )}
        </div>
      )}

      {error ? (
        <div className="p-6 text-center">
          <p className="text-sm font-medium text-red-700 dark:text-red-400">{error}</p>
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="mt-3 rounded-lg border border-erp-border bg-erp-surface px-4 py-2 text-xs font-medium text-erp-ink-2 transition-colors hover:bg-erp-surface-hover"
            >
              Retry Query
            </button>
          )}
        </div>
      ) : loading ? (
        <div className="divide-y divide-erp-border-subtle p-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="flex items-center gap-4 py-3">
              <div className="h-4 w-1/5 animate-pulse rounded bg-erp-surface-2" />
              <div className="h-4 w-1/4 animate-pulse rounded bg-erp-surface-2" />
              <div className="h-4 w-1/5 animate-pulse rounded bg-erp-surface-2" />
              <div className="h-4 flex-1 animate-pulse rounded bg-erp-surface-2" />
            </div>
          ))}
        </div>
      ) : pagedRows.length === 0 ? (
        <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
          <p className="text-base font-semibold text-erp-ink">{emptyTitle}</p>
          <p className="mt-1 max-w-md text-sm text-erp-muted">{emptyDescription}</p>
          {emptyAction && <div className="mt-4">{emptyAction}</div>}
        </div>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-erp-border bg-erp-surface-2 text-xs font-semibold text-erp-muted">
                  {columns.map((col) => (
                    <th
                      key={col.key}
                      className={`px-4 py-3 whitespace-nowrap ${
                        col.align === 'right' ? 'text-right' : 'text-left'
                      }`}
                    >
                      {col.sortable && col.sortValue ? (
                        <button
                          type="button"
                          onClick={() => handleSort(col.key)}
                          className={`inline-flex items-center gap-1.5 font-semibold text-erp-ink-2 transition-colors hover:text-erp-accent-text ${
                            col.align === 'right' ? 'flex-row-reverse' : ''
                          }`}
                        >
                          <span>{col.header}</span>
                          {sortKey === col.key ? (
                            sortDir === 'asc' ? (
                              <ArrowUp className="h-3.5 w-3.5 text-erp-accent-text" />
                            ) : (
                              <ArrowDown className="h-3.5 w-3.5 text-erp-accent-text" />
                            )
                          ) : (
                            <ArrowUpDown className="h-3.5 w-3.5 text-erp-muted" />
                          )}
                        </button>
                      ) : (
                        col.header
                      )}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-erp-border-subtle">
                {pagedRows.map((row, idx) => (
                  <tr
                    key={rowKey(row, idx)}
                    className="transition-colors duration-150 hover:bg-erp-surface-hover"
                  >
                    {columns.map((col) => (
                      <td
                        key={col.key}
                        className={`px-4 py-3 text-erp-ink-2 ${
                          col.align === 'right' ? 'text-right tabular-nums' : ''
                        }`}
                      >
                        {col.render(row)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex flex-col gap-3 border-t border-erp-border px-4 py-3 text-xs text-erp-muted sm:flex-row sm:items-center sm:justify-between">
            <span className="tabular-nums">
              Showing {(safePage - 1) * pageSize + 1}–
              {Math.min(safePage * pageSize, sortedRows.length)} of {sortedRows.length} records
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={safePage <= 1}
                className="inline-flex items-center gap-1 rounded-lg border border-erp-border bg-erp-surface px-2.5 py-1.5 font-medium text-erp-ink-2 transition-all hover:bg-erp-surface-hover active:scale-[0.98] disabled:opacity-40 whitespace-nowrap"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                <span>Previous</span>
              </button>
              <span className="px-2 font-mono tabular-nums text-erp-ink-2">
                {safePage} / {totalPages}
              </span>
              <button
                type="button"
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                disabled={safePage >= totalPages}
                className="inline-flex items-center gap-1 rounded-lg border border-erp-border bg-erp-surface px-2.5 py-1.5 font-medium text-erp-ink-2 transition-all hover:bg-erp-surface-hover active:scale-[0.98] disabled:opacity-40 whitespace-nowrap"
              >
                <span>Next</span>
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
