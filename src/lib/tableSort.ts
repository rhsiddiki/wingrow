import { useState, useMemo, useCallback, useRef } from 'react';

export type SortDirection = 'asc' | 'desc';

export interface SortCriterion {
  key: string;
  direction: SortDirection;
}

export interface SortState {
  key: string | null;
  direction: SortDirection | null;
  criteria?: SortCriterion[];
}

export type SortHandler = ((key: string) => void) & {
  __sortCriteria?: SortCriterion[];
};

export type ValueExtractor<T> = (item: T) => any;

export interface UseTableSortOptions<T> {
  initialKey?: string | null;
  initialDirection?: SortDirection | null;
  extractors?: Record<string, ValueExtractor<T>>;
}

export const PRIORITY_RANK: Record<string, number> = {
  Urgent: 1,
  High: 2,
  Medium: 3,
  Low: 4,
};

const NUMERIC_STRING_RE = /^[-+]?\s*\$?\s*(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?\s*%?$/;
const DATE_KEY_RE = /(?:date|_at|time|deadline|submitted|requested|created|sent|updated|target)/i;
const ISO_DATE_PREFIX_RE = /^\d{4}-\d{2}-\d{2}/;

function parseNumericString(val: string): number | null {
  const trimmed = val.trim();
  if (!NUMERIC_STRING_RE.test(trimmed)) return null;
  const cleaned = trimmed.replace(/[$,%\s]/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

/**
 * Cumulative multi-column sort transition:
 * - Clicking an unsorted column appends { key, direction: 'asc' } without resetting other sorted columns.
 * - Clicking an 'asc' column toggles it to 'desc' in place.
 * - Clicking a 'desc' column removes only that column from the sort chain.
 */
export function nextSortCriteria(current: SortCriterion[], clickedKey: string): SortCriterion[] {
  const idx = current.findIndex(c => c.key === clickedKey);
  if (idx === -1) {
    return [...current, { key: clickedKey, direction: 'asc' }];
  }
  const entry = current[idx];
  if (entry.direction === 'asc') {
    const next = [...current];
    next[idx] = { key: clickedKey, direction: 'desc' };
    return next;
  }
  return current.filter(c => c.key !== clickedKey);
}

export function getSortCriteriaFromHandler(handler?: unknown): SortCriterion[] | undefined {
  if (typeof handler === 'function' && Array.isArray((handler as SortHandler).__sortCriteria)) {
    return (handler as SortHandler).__sortCriteria;
  }
  return undefined;
}

function compareTableValues(
  rawA: any,
  rawB: any,
  sortKey: string,
  sortDirection: SortDirection
): number {
  const isEmpty = (v: any) =>
    v === null || v === undefined || v === '' || (typeof v === 'number' && Number.isNaN(v));
  const aEmpty = isEmpty(rawA);
  const bEmpty = isEmpty(rawB);

  if (aEmpty && bEmpty) return 0;
  if (aEmpty) return 1;
  if (bEmpty) return -1;

  // Handle priority rank
  if (
    sortKey === 'priority' ||
    (typeof rawA === 'string' && typeof rawB === 'string' && (rawA in PRIORITY_RANK || rawB in PRIORITY_RANK))
  ) {
    const rankA = PRIORITY_RANK[String(rawA)] ?? 99;
    const rankB = PRIORITY_RANK[String(rawB)] ?? 99;
    return sortDirection === 'asc' ? rankA - rankB : rankB - rankA;
  }

  // Handle Date objects
  if (rawA instanceof Date && rawB instanceof Date) {
    const tA = rawA.getTime();
    const tB = rawB.getTime();
    if (Number.isNaN(tA) && Number.isNaN(tB)) return 0;
    if (Number.isNaN(tA)) return 1;
    if (Number.isNaN(tB)) return -1;
    return sortDirection === 'asc' ? tA - tB : tB - tA;
  }

  // Handle numbers
  if (typeof rawA === 'number' && typeof rawB === 'number') {
    return sortDirection === 'asc' ? rawA - rawB : rawB - rawA;
  }

  // Handle date strings (either by column key or ISO date prefix)
  const isDateKey = DATE_KEY_RE.test(sortKey);
  if (typeof rawA === 'string' && typeof rawB === 'string') {
    if (isDateKey || (ISO_DATE_PREFIX_RE.test(rawA.trim()) && ISO_DATE_PREFIX_RE.test(rawB.trim()))) {
      const timeA = Date.parse(rawA);
      const timeB = Date.parse(rawB);
      if (!Number.isNaN(timeA) && !Number.isNaN(timeB)) {
        return sortDirection === 'asc' ? timeA - timeB : timeB - timeA;
      }
    }

    // Handle formatted numeric strings ($1,250.50, 85.4%, -450, etc.)
    const numA = parseNumericString(rawA);
    const numB = parseNumericString(rawB);
    if (numA !== null && numB !== null) {
      return sortDirection === 'asc' ? numA - numB : numB - numA;
    }
  }

  // Handle booleans
  if (typeof rawA === 'boolean' && typeof rawB === 'boolean') {
    const numA = rawA ? 1 : 0;
    const numB = rawB ? 1 : 0;
    return sortDirection === 'asc' ? numB - numA : numA - numB; // Active (true) first on asc
  }

  // Natural alphanumeric string comparison
  const strA = String(rawA).trim();
  const strB = String(rawB).trim();
  const cmp = strA.localeCompare(strB, undefined, { numeric: true, sensitivity: 'base' });
  return sortDirection === 'asc' ? cmp : -cmp;
}

/**
 * Pure multi-column comparator/sorter shared by both useTableSort and useMultiTableSort.
 * Evaluates criteria in priority order (index 0 first, subsequent columns break ties).
 */
export function sortTableItemsByCriteria<T>(
  items: T[],
  criteria: SortCriterion[],
  extractors?: Record<string, ValueExtractor<T>>
): T[] {
  if (!criteria || criteria.length === 0 || !items || items.length === 0) {
    return items;
  }

  const resolved = criteria.map((criterion) => ({
    key: criterion.key,
    direction: criterion.direction,
    extractor: extractors?.[criterion.key] ?? ((item: any) => item?.[criterion.key]),
  }));

  return [...items].sort((a, b) => {
    for (let i = 0; i < resolved.length; i++) {
      const { key, direction, extractor } = resolved[i];
      const cmp = compareTableValues(extractor(a), extractor(b), key, direction);
      if (cmp !== 0) return cmp;
    }
    return 0;
  });
}

/**
 * Single-column convenience wrapper kept for backward compatibility.
 */
export function sortTableItems<T>(
  items: T[],
  sortKey: string | null,
  sortDirection: SortDirection | null,
  extractors?: Record<string, ValueExtractor<T>>
): T[] {
  if (!sortKey || !sortDirection) {
    return items;
  }
  return sortTableItemsByCriteria(items, [{ key: sortKey, direction: sortDirection }], extractors);
}

export function useTableSort<T>(
  items: T[],
  options?: UseTableSortOptions<T>
) {
  const initialCriteria: SortCriterion[] =
    options?.initialKey && options?.initialDirection
      ? [{ key: options.initialKey, direction: options.initialDirection }]
      : options?.initialKey
        ? [{ key: options.initialKey, direction: 'asc' }]
        : [];

  const [sortCriteria, setSortCriteria] = useState<SortCriterion[]>(initialCriteria);

  const extractorsRef = useRef(options?.extractors);
  extractorsRef.current = options?.extractors;

  const sortKey = sortCriteria[0]?.key ?? null;
  const sortDirection = sortCriteria[0]?.direction ?? null;

  const handleSort = useMemo<SortHandler>(() => {
    const fn: SortHandler = (key: string) => {
      setSortCriteria((prev) => nextSortCriteria(prev, key));
    };
    fn.__sortCriteria = sortCriteria;
    return fn;
  }, [sortCriteria]);

  const sortedItems = useMemo(() => {
    return sortTableItemsByCriteria(items, sortCriteria, extractorsRef.current);
  }, [items, sortCriteria]);

  const setSortKey = useCallback((key: string | null) => {
    if (!key) {
      setSortCriteria([]);
    } else {
      setSortCriteria((prev) => [{ key, direction: prev[0]?.direction ?? 'asc' }]);
    }
  }, []);

  const setSortDirection = useCallback((dir: SortDirection | null) => {
    setSortCriteria((prev) => {
      if (!dir || prev.length === 0) return [];
      return [{ key: prev[0].key, direction: dir }, ...prev.slice(1)];
    });
  }, []);

  const resetSort = useCallback(() => {
    setSortCriteria([]);
  }, []);

  return {
    sortedItems,
    sortKey,
    sortDirection,
    sortCriteria,
    handleSort,
    setSortKey,
    setSortDirection,
    resetSort,
  };
}

/**
 * Multi-table sorting hook for pages/components with multiple or looped tables
 * (e.g., Analytics dynamic widgets, Reports multi-tabs, Communications sub-tables).
 * Supports cumulative multi-column sorting per tableId.
 */
export function useMultiTableSort() {
  const [sortStates, setSortStates] = useState<Record<string, SortCriterion[]>>({});

  const handleSort = useCallback((tableId: string, key: string) => {
    setSortStates((prev) => ({
      ...prev,
      [tableId]: nextSortCriteria(prev[tableId] || [], key),
    }));
  }, []);

  const getSortState = useCallback(
    (tableId: string): SortState => {
      const list = sortStates[tableId] || [];
      return {
        key: list[0]?.key ?? null,
        direction: list[0]?.direction ?? null,
        criteria: list,
      };
    },
    [sortStates]
  );

  const sortItems = useCallback(
    <T,>(tableId: string, items: T[], extractors?: Record<string, ValueExtractor<T>>): T[] => {
      const list = sortStates[tableId];
      if (!list || list.length === 0) return items;
      return sortTableItemsByCriteria(items, list, extractors);
    },
    [sortStates]
  );

  return {
    getSortState,
    handleSort,
    sortItems,
    resetTableSort: useCallback((tableId: string) => {
      setSortStates((prev) => ({
        ...prev,
        [tableId]: [],
      }));
    }, []),
  };
}
