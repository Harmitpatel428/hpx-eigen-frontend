import React, { ReactNode } from 'react';
import { ChevronUp, ChevronDown } from 'lucide-react';
import { EmptyState, NotLoaded } from './EmptyState';

export interface Column<T> {
  key: keyof T | string;
  label: string;
  render?: (value: any, row: T) => ReactNode;
  sortable?: boolean;
  width?: string;
  align?: 'left' | 'right' | 'center';
}

interface DataTableProps<T> {
  columns: Column<T>[];
  data: T[];
  rowKey: keyof T | ((row: T) => string);
  onRowClick?: (row: T) => void;
  onSort?: (key: string, order: 'asc' | 'desc') => void;
  sortKey?: string;
  sortOrder?: 'asc' | 'desc';
  isLoading?: boolean;
  /** Given when the rows could not be read: the table must not look empty then. */
  notLoaded?: { what: string; again: () => void };
  emptyMessage?: string;
  emptyTitle?: string;
  rowActions?: (row: T) => ReactNode;
  rowActionsAlign?: 'left' | 'right';
}

type RowProps<T> = { row: T; columns: Column<T>[]; onRowClick?: (row: T) => void; rowActions?: (row: T) => ReactNode; rowActionsAlign: 'left' | 'right' };

/** Drawn again only when its own data changes, so a list of a thousand rows stays quick. */
const Row = React.memo(<T,>({ row, columns, onRowClick, rowActions, rowActionsAlign }: RowProps<T>) => (
  <tr
    className={`transition-colors hover:bg-[var(--bg-subtle)] ${onRowClick ? 'cursor-pointer' : ''}`}
    onClick={() => onRowClick?.(row)}
  >
    {columns.map((col) => {
      const alignClass = col.align === 'right' ? 'text-right' : col.align === 'center' ? 'text-center' : 'text-left';
      return (
        <td key={String(col.key)} className={`px-4 py-3 text-sm text-[var(--text-primary)] ${alignClass}`}>
          {col.render ? col.render((row as any)[col.key], row) : String((row as any)[col.key] ?? '')}
        </td>
      );
    })}
    {rowActions && (
      <td className={`px-4 py-3 ${rowActionsAlign === 'right' ? 'text-right' : 'text-left'}`} onClick={(e) => e.stopPropagation()}>
        {rowActions(row)}
      </td>
    )}
  </tr>
)) as <T>(props: RowProps<T>) => React.ReactElement;

export const DataTable = React.memo(<T,>({
  columns,
  data,
  rowKey,
  onRowClick,
  onSort,
  sortKey,
  sortOrder = 'asc',
  isLoading,
  notLoaded,
  emptyMessage = 'No data',
  emptyTitle = 'Nothing here yet',
  rowActions,
  rowActionsAlign = 'left',
}: DataTableProps<T>) => {
  if (isLoading) {
    return (
      <div role="status" aria-label="Loading" className="sk-table overflow-hidden w-full bg-[var(--bg-app)]">
        {/* The same cells as below, so that the rows come in where these stood. */}
        <table className="w-full border-collapse" aria-hidden="true">
          <thead><tr className="border-b border-[var(--border-medium)]">
            {columns.map((col) => <th key={String(col.key)} style={{ width: col.width }} className={`px-4 py-3 text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider bg-[var(--bg-subtle)] ${col.align === 'right' ? 'text-right' : col.align === 'center' ? 'text-center' : 'text-left'}`}>{col.label}</th>)}
          </tr></thead>
          <tbody className="divide-y divide-[var(--border-light)]">
            {Array.from({ length: 6 }, (_, row) => (
              <tr key={row}>{columns.map((col, i) => <td key={String(col.key)} className={`px-4 py-3 text-sm ${col.align === 'right' ? 'text-right' : col.align === 'center' ? 'text-center' : 'text-left'}`}><span className="sk" style={{ width: `${40 + ((row * 3 + i * 5) % 7) * 7}%` }} /></td>)}</tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  if (notLoaded) return <NotLoaded {...notLoaded} />;

  if (!data || data.length === 0) {
    return (
      <div className="bg-[var(--bg-app)]">
        <EmptyState title={emptyTitle}>{emptyMessage}</EmptyState>
      </div>
    );
  }

  const getRowKey = (row: T): string => {
    return typeof rowKey === 'function' ? rowKey(row) : String(row[rowKey as keyof T]);
  };

  return (
    <div className="overflow-x-auto w-full bg-[var(--bg-app)]">
      <table className="w-full border-collapse">
        <thead>
          <tr className="border-b border-[var(--border-medium)]">
            {columns.map((col) => (
              <th
                key={String(col.key)}
                className={`px-4 py-3 text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider bg-[var(--bg-subtle)]
                  ${col.sortable ? 'cursor-pointer hover:text-[var(--text-primary)] transition-colors' : ''}
                  ${col.align === 'right' ? 'text-right' : col.align === 'center' ? 'text-center' : 'text-left'}`}
                style={{ width: col.width }}
                onClick={() => col.sortable && onSort?.(String(col.key), sortKey === String(col.key) && sortOrder === 'asc' ? 'desc' : 'asc')}
              >
                <div className={`flex items-center gap-1 ${col.align === 'right' ? 'justify-end' : col.align === 'center' ? 'justify-center' : 'justify-start'}`}>
                  {col.label}
                  {col.sortable && sortKey === String(col.key) && (
                    sortOrder === 'asc' ? <ChevronUp size={14} /> : <ChevronDown size={14} />
                  )}
                </div>
              </th>
            ))}
            {rowActions && <th className={`px-4 py-3 ${rowActionsAlign === 'right' ? 'text-right' : 'text-left'} text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider bg-[var(--bg-subtle)]`}>Actions</th>}
          </tr>
        </thead>
        <tbody className="divide-y divide-[var(--border-light)] bg-[var(--bg-app)]">
          {data.map((row) => (
            <Row key={getRowKey(row)} row={row} columns={columns} onRowClick={onRowClick} rowActions={rowActions} rowActionsAlign={rowActionsAlign} />
          ))}
        </tbody>
      </table>
    </div>
  );
}) as <T>(props: DataTableProps<T>) => React.ReactElement;
