'use client';

import React from 'react';
import {
  getSortCriteriaFromHandler,
  type SortCriterion,
  type SortDirection,
} from '@/lib/tableSort';

export interface SortableThProps extends React.ThHTMLAttributes<HTMLTableCellElement> {
  label: React.ReactNode;
  columnKey: string;
  sortKey?: string | null;
  sortDirection?: SortDirection | null;
  sortCriteria?: SortCriterion[];
  onSort: (key: string) => void;
  align?: 'left' | 'center' | 'right';
  className?: string;
  style?: React.CSSProperties;
}

export function SortableTh({
  label,
  columnKey,
  sortKey,
  sortDirection,
  sortCriteria,
  onSort,
  align = 'left',
  className = '',
  style,
  children,
  ...rest
}: SortableThProps) {
  const activeCriteria: SortCriterion[] =
    sortCriteria ??
    getSortCriteriaFromHandler(onSort) ??
    (sortKey && sortDirection ? [{ key: sortKey, direction: sortDirection }] : []);

  const matchIndex = activeCriteria.findIndex(c => c.key === columnKey);
  const isSorted = matchIndex !== -1;
  const currentDirection = isSorted ? activeCriteria[matchIndex].direction : null;
  const priorityNumber = activeCriteria.length > 1 && isSorted ? matchIndex + 1 : null;

  const colName = typeof label === 'string' ? label : columnKey;
  const prioritySuffix = priorityNumber !== null ? ` (priority #${priorityNumber})` : '';
  const tooltipText = !currentDirection
    ? activeCriteria.length > 0
      ? `Add ${colName} as secondary sort #${activeCriteria.length + 1} (ascending)`
      : `Sort by ${colName} (ascending)`
    : currentDirection === 'asc'
      ? `Sorted ascending${prioritySuffix}. Click to sort ${colName} (descending)`
      : `Sorted descending${prioritySuffix}. Click to remove ${colName} from sort`;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onSort(columnKey);
    }
  };

  return (
    <th
      className={`th-sortable ${isSorted ? 'th-sorted' : ''} ${className}`}
      style={{
        textAlign: align,
        ...style,
      }}
      onClick={() => onSort(columnKey)}
      onKeyDown={handleKeyDown}
      tabIndex={0}
      role="columnheader"
      aria-sort={
        currentDirection === 'asc'
          ? 'ascending'
          : currentDirection === 'desc'
          ? 'descending'
          : 'none'
      }
      {...rest}
    >
      <div
        className="th-sort-wrapper"
        style={{
          justifyContent: align === 'right' ? 'flex-end' : align === 'center' ? 'center' : 'flex-start',
        }}
      >
        <span className="th-sort-label">{label || children}</span>
        <button
          type="button"
          tabIndex={-1}
          className={`sort-arrow-btn ${currentDirection ? `active sort-${currentDirection}` : ''} ${priorityNumber !== null ? 'multi' : ''}`}
          onClick={(e) => {
            e.stopPropagation();
            onSort(columnKey);
          }}
          title={tooltipText}
          aria-label={tooltipText}
        >
          <SortArrowIcon direction={currentDirection} />
          {priorityNumber !== null && (
            <span className="sort-priority-num">{priorityNumber}</span>
          )}
        </button>
      </div>
    </th>
  );
}

function SortArrowIcon({ direction }: { direction: SortDirection | null | undefined }) {
  if (direction === 'asc') {
    return (
      <svg
        className="sort-icon sort-icon-asc"
        width="13"
        height="13"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <line x1="12" y1="19" x2="12" y2="5" />
        <polyline points="5 12 12 5 19 12" />
      </svg>
    );
  }

  if (direction === 'desc') {
    return (
      <svg
        className="sort-icon sort-icon-desc"
        width="13"
        height="13"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <line x1="12" y1="5" x2="12" y2="19" />
        <polyline points="19 12 12 19 5 12" />
      </svg>
    );
  }

  // Neutral (not sorted) state: dual up and down arrows
  return (
    <svg
      className="sort-icon sort-icon-neutral"
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <polyline points="8 9 12 5 16 9" />
      <polyline points="16 15 12 19 8 15" />
    </svg>
  );
}

export default SortableTh;
