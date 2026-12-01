import React from 'react';
import { ChevronLeft, ChevronRight, Inbox } from 'lucide-react';

interface DataTableShellProps {
  loading?: boolean;
  isEmpty?: boolean;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyAction?: React.ReactNode;
  page: number;
  pageSize: number;
  totalItems: number;
  onPageChange: (page: number) => void;
  children: React.ReactNode;
}

export function DataTableShell({
  loading = false,
  isEmpty = false,
  emptyTitle = 'No records found',
  emptyDescription = 'Try adjusting your filters or create a new entry.',
  emptyAction,
  page,
  pageSize,
  totalItems,
  onPageChange,
  children,
}: DataTableShellProps) {
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const start = totalItems === 0 ? 0 : (page - 1) * pageSize + 1;
  const end = Math.min(totalItems, page * pageSize);

  if (loading) {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="divide-y divide-slate-200 dark:divide-slate-800">
          {[0, 1, 2, 3, 4].map((idx) => (
            <div key={idx} className="h-11 px-4 flex items-center gap-4">
              <div className="h-3.5 w-24 bg-slate-100 dark:bg-slate-800 rounded animate-pulse" />
              <div className="h-3.5 w-48 bg-slate-100 dark:bg-slate-800 rounded animate-pulse" />
              <div className="h-3.5 w-20 bg-slate-100 dark:bg-slate-800 rounded animate-pulse ml-auto" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (isEmpty) {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl py-14 px-6 text-center">
        <div className="w-11 h-11 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 flex items-center justify-center mx-auto mb-3">
          <Inbox className="w-5 h-5" />
        </div>
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{emptyTitle}</h3>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-md mx-auto">{emptyDescription}</p>
        {emptyAction && <div className="mt-4">{emptyAction}</div>}
      </div>
    );
  }

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
      <div className="overflow-x-auto max-h-[600px] overflow-y-auto">{children}</div>
      {totalItems > pageSize && (
        <div className="flex items-center justify-between px-4 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/70 text-xs text-slate-600 dark:text-slate-400">
          <span className="tabular-nums">
            Showing <strong className="text-slate-900 dark:text-slate-100">{start}–{end}</strong> of{' '}
            <strong className="text-slate-900 dark:text-slate-100">{totalItems}</strong>
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => onPageChange(page - 1)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-40 whitespace-nowrap"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              Previous
            </button>
            <span className="font-mono tabular-nums px-1.5">
              {page} / {totalPages}
            </span>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => onPageChange(page + 1)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-40 whitespace-nowrap"
            >
              Next
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
