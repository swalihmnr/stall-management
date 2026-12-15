import { ChevronLeft, ChevronRight } from 'lucide-react';

interface Props {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  onPageChange: (nextPage: number) => void;
  onLimitChange?: (nextLimit: 10 | 25 | 50 | 100) => void;
  pageSizeOptions?: Array<10 | 25 | 50 | 100>;
}

export function PaginationBar({
  page,
  limit,
  total,
  totalPages,
  onPageChange,
  onLimitChange,
  pageSizeOptions = [10, 25, 50, 100],
}: Props) {
  const safeTotalPages = Math.max(1, totalPages || 1);
  const safePage = Math.min(Math.max(1, page || 1), safeTotalPages);

  return (
    <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-700/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
      <div className="flex items-center gap-2">
        {onLimitChange && (
          <>
            <span>Rows:</span>
            <select
              value={limit}
              onChange={(e) => onLimitChange(Number(e.target.value) as 10 | 25 | 50 | 100)}
              className="px-2 py-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg font-bold text-slate-700 dark:text-slate-200"
            >
              {pageSizeOptions.map((sz) => (
                <option key={sz} value={sz}>
                  {sz}
                </option>
              ))}
            </select>
          </>
        )}
        <span>
          Total: <strong className="text-slate-700 dark:text-slate-200">{total}</strong>
        </span>
      </div>

      <div className="flex items-center gap-2">
        <span>
          Page <strong className="text-slate-700 dark:text-slate-200">{safePage}</strong> of{' '}
          <strong className="text-slate-700 dark:text-slate-200">{safeTotalPages}</strong>
        </span>
        <button
          type="button"
          disabled={safePage <= 1}
          onClick={() => onPageChange(Math.max(1, safePage - 1))}
          aria-label="Previous page"
          className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 hover:border-orange-500 transition"
        >
          <ChevronLeft size={14} />
        </button>
        <button
          type="button"
          disabled={safePage >= safeTotalPages}
          onClick={() => onPageChange(Math.min(safeTotalPages, safePage + 1))}
          aria-label="Next page"
          className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 hover:border-orange-500 transition"
        >
          <ChevronRight size={14} />
        </button>
      </div>
    </div>
  );
}

