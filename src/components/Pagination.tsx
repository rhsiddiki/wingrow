'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';

export interface PaginationProps {
  currentPage: number;
  totalPages: number;
  totalItems: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onPageSizeChange?: (size: number) => void;
  pageSizeOptions?: number[];
  itemName?: string;
  compact?: boolean;
  style?: React.CSSProperties;
  className?: string;
}

export function Pagination({
  currentPage,
  totalPages,
  totalItems,
  pageSize,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = [10, 25, 50, 100],
  itemName = 'work orders',
  compact = false,
  style,
  className = '',
}: PaginationProps) {
  if (totalItems <= 0) return null;

  const startItem = totalItems === 0 ? 0 : (currentPage - 1) * pageSize + 1;
  const endItem = Math.min(currentPage * pageSize, totalItems);

  // Calculate visible page numbers
  const getPageNumbers = (): (number | string)[] => {
    if (totalPages <= 7) {
      return Array.from({ length: totalPages }, (_, i) => i + 1);
    }

    if (currentPage <= 4) {
      return [1, 2, 3, 4, 5, '...', totalPages];
    }

    if (currentPage >= totalPages - 3) {
      return [1, '...', totalPages - 4, totalPages - 3, totalPages - 2, totalPages - 1, totalPages];
    }

    return [1, '...', currentPage - 1, currentPage, currentPage + 1, '...', totalPages];
  };

  const pages = getPageNumbers();

  return (
    <div
      className={`table-pagination ${className}`}
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: '12px',
        padding: compact ? '8px 12px' : '14px 20px',
        borderTop: '1px solid var(--border-secondary)',
        background: 'var(--bg-card)',
        fontSize: compact ? '12px' : '13px',
        ...style,
      }}
    >
      {/* Left side: Item count info & page size selector */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '16px', flexWrap: 'wrap' }}>
        <span style={{ color: 'var(--text-muted)' }}>
          Showing <strong style={{ color: 'var(--text-primary)' }}>{startItem}</strong> to{' '}
          <strong style={{ color: 'var(--text-primary)' }}>{endItem}</strong> of{' '}
          <strong style={{ color: 'var(--text-primary)' }}>{totalItems}</strong> {itemName}
        </span>

        {onPageSizeChange && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <span style={{ color: 'var(--text-muted)', fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              Per page:
            </span>
            <select
              className="form-select form-input-sm"
              value={pageSize}
              onChange={(e) => {
                const newSize = Number(e.target.value);
                onPageSizeChange(newSize);
                onPageChange(1);
              }}
              style={{
                width: 'auto',
                padding: '2px 8px',
                fontSize: compact ? '11px' : '12px',
                height: compact ? '26px' : '30px',
                cursor: 'pointer',
              }}
            >
              {pageSizeOptions.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Right side: Page navigation buttons */}
      {totalPages > 1 && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
          {/* First Page button */}
          {!compact && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => onPageChange(1)}
              disabled={currentPage <= 1}
              style={{
                padding: compact ? '2px 6px' : '4px 8px',
                fontSize: '11px',
                minWidth: '28px',
                height: compact ? '26px' : '30px',
                opacity: currentPage <= 1 ? 0.4 : 1,
                cursor: currentPage <= 1 ? 'not-allowed' : 'pointer',
              }}
              title="First page"
            >
              «
            </button>
          )}

          {/* Previous Page button */}
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => onPageChange(Math.max(1, currentPage - 1))}
            disabled={currentPage <= 1}
            style={{
              padding: compact ? '2px 8px' : '4px 10px',
              fontSize: '12px',
              height: compact ? '26px' : '30px',
              opacity: currentPage <= 1 ? 0.4 : 1,
              cursor: currentPage <= 1 ? 'not-allowed' : 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '2px',
            }}
            title="Previous page"
          >
            ‹ Prev
          </button>

          {/* Page Number Buttons */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
            {pages.map((p, idx) => {
              if (p === '...') {
                return (
                  <span
                    key={`ellipsis-${idx}`}
                    style={{
                      padding: '0 4px',
                      color: 'var(--text-muted)',
                      userSelect: 'none',
                    }}
                  >
                    …
                  </span>
                );
              }

              const pageNum = Number(p);
              const isActive = pageNum === currentPage;

              return (
                <button
                  key={pageNum}
                  type="button"
                  onClick={() => onPageChange(pageNum)}
                  style={{
                    minWidth: compact ? '26px' : '30px',
                    height: compact ? '26px' : '30px',
                    padding: '0 6px',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: compact ? '11px' : '12px',
                    fontWeight: isActive ? 700 : 500,
                    borderRadius: '6px',
                    border: isActive
                      ? '1px solid var(--accent-primary)'
                      : '1px solid var(--border-secondary)',
                    background: isActive
                      ? 'var(--accent-primary)'
                      : 'var(--bg-tertiary)',
                    color: isActive ? '#ffffff' : 'var(--text-secondary)',
                    cursor: 'pointer',
                    transition: 'all 0.15s ease',
                  }}
                  title={`Page ${pageNum}`}
                >
                  {pageNum}
                </button>
              );
            })}
          </div>

          {/* Next Page button */}
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => onPageChange(Math.min(totalPages, currentPage + 1))}
            disabled={currentPage >= totalPages}
            style={{
              padding: compact ? '2px 8px' : '4px 10px',
              fontSize: '12px',
              height: compact ? '26px' : '30px',
              opacity: currentPage >= totalPages ? 0.4 : 1,
              cursor: currentPage >= totalPages ? 'not-allowed' : 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '2px',
            }}
            title="Next page"
          >
            Next ›
          </button>

          {/* Last Page button */}
          {!compact && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => onPageChange(totalPages)}
              disabled={currentPage >= totalPages}
              style={{
                padding: compact ? '2px 6px' : '4px 8px',
                fontSize: '11px',
                minWidth: '28px',
                height: compact ? '26px' : '30px',
                opacity: currentPage >= totalPages ? 0.4 : 1,
                cursor: currentPage >= totalPages ? 'not-allowed' : 'pointer',
              }}
              title="Last page"
            >
              »
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Custom hook to easily manage client-side table pagination
 */
export function usePagination<T>(items: T[], defaultPageSize = 25) {
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(defaultPageSize);

  const totalPages = Math.max(1, Math.ceil(items.length / pageSize));

  // If item list shrinks and current page exceeds total pages, jump to last page
  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [totalPages, currentPage]);

  const paginatedItems = useMemo(() => {
    const startIndex = (currentPage - 1) * pageSize;
    return items.slice(startIndex, startIndex + pageSize);
  }, [items, currentPage, pageSize]);

  const resetPage = useCallback(() => {
    setCurrentPage(1);
  }, []);

  return {
    currentPage,
    setCurrentPage,
    pageSize,
    setPageSize,
    totalPages,
    totalItems: items.length,
    paginatedItems,
    resetPage,
  };
}

export interface PaginatedTableSectionProps<T> {
  items: T[];
  defaultPageSize?: number;
  pageSizeOptions?: number[];
  itemName?: string;
  compact?: boolean;
  resetKey?: any;
  style?: React.CSSProperties;
  className?: string;
  children: (paginatedItems: T[]) => React.ReactNode;
}

/**
 * Reusable wrapper that handles internal pagination state and renders
 * a table alongside a compact/standard pagination bar.
 */
export function PaginatedTableSection<T>({
  items,
  defaultPageSize = 10,
  pageSizeOptions = [5, 10, 20, 50],
  itemName = 'work orders',
  compact = true,
  resetKey,
  style,
  className = '',
  children,
}: PaginatedTableSectionProps<T>) {
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(defaultPageSize);

  const totalPages = Math.max(1, Math.ceil(items.length / pageSize));

  useEffect(() => {
    if (resetKey !== undefined) {
      setCurrentPage(1);
    }
  }, [resetKey]);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [totalPages, currentPage]);

  const paginatedItems = useMemo(() => {
    const startIndex = (currentPage - 1) * pageSize;
    return items.slice(startIndex, startIndex + pageSize);
  }, [items, currentPage, pageSize]);

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        width: '100%',
        minWidth: 0,
        border: '1px solid var(--border-secondary)',
        borderRadius: 'var(--radius-md)',
        overflow: 'hidden',
        ...style,
      }}
      className={className}
    >
      {children(paginatedItems)}
      {items.length > 0 && (
        <Pagination
          currentPage={currentPage}
          totalPages={totalPages}
          totalItems={items.length}
          pageSize={pageSize}
          onPageChange={setCurrentPage}
          onPageSizeChange={setPageSize}
          pageSizeOptions={pageSizeOptions}
          itemName={itemName}
          compact={compact}
        />
      )}
    </div>
  );
}

export default Pagination;
