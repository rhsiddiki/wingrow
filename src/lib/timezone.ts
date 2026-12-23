/**
 * WinGrow Timezone Utilities
 * Standardized to US Time (UTC - 5) / Eastern Time (US & Canada) across all modules as specified.
 */

/**
 * Returns the current date formatted as 'YYYY-MM-DD' in US Eastern Time (UTC - 5)
 */
export function getUtcMinus5DateStr(d: Date = new Date()): string {
  const shifted = new Date(d.getTime() - 5 * 3600 * 1000);
  return shifted.toISOString().slice(0, 10);
}

/**
 * Returns the current date & time formatted as 'YYYY-MM-DD HH:mm:ss' in US Eastern Time (UTC - 5)
 */
export function getUtcMinus5DateTimeStr(d: Date = new Date()): string {
  const shifted = new Date(d.getTime() - 5 * 3600 * 1000);
  return shifted.toISOString().replace('T', ' ').slice(0, 19);
}

export const getUsEasternDateStr = getUtcMinus5DateStr;
export const getUsEasternDateTimeStr = getUtcMinus5DateTimeStr;

/**
 * Returns the current Date object shifted to UTC - 5
 */
export function getUtcMinus5Now(): Date {
  return new Date(Date.now() - 5 * 3600 * 1000);
}

export const getUsEasternNow = getUtcMinus5Now;

/**
 * Converts an ISO string or Date to 'YYYY-MM-DD' in UTC - 5
 */
export function toUtcMinus5DateStr(isoStringOrDate: string | Date): string {
  if (typeof isoStringOrDate === 'string') {
    const trimmed = isoStringOrDate.trim();
    // If it's already 'YYYY-MM-DD ...' without timezone, the date part is already Eastern Time
    if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) {
      return trimmed.slice(0, 10);
    }
  }
  const d = typeof isoStringOrDate === 'string' ? new Date(isoStringOrDate) : isoStringOrDate;
  if (isNaN(d.getTime())) return getUtcMinus5DateStr();
  const shifted = new Date(d.getTime() - 5 * 3600 * 1000);
  return shifted.toISOString().slice(0, 10);
}

export type FormatOptions = {
  includeSeconds?: boolean;
  suffix?: boolean;
  shortTz?: boolean;
};

/**
 * Formats a Date/ISO string to human-readable US Eastern Time string (UTC - 5)
 * Handles both:
 *  - Pre-shifted database strings: 'YYYY-MM-DD HH:mm:ss' (avoids double shifting)
 *  - UTC ISO strings: '2026-11-20T22:11:21.000Z'
 *  - Date objects
 * Example: 'Nov 20, 2026, 05:11:21 PM (US / UTC-5)' or 'Nov 20, 2026, 05:11:21 PM EST'
 */
export function formatUtcMinus5DateTime(
  isoOrDate?: string | Date | null,
  options: FormatOptions = {}
): string {
  if (!isoOrDate) return '—';

  const includeSeconds = options.includeSeconds !== false;
  let tzSuffix = '';
  if (options.suffix !== false) {
    tzSuffix = options.shortTz ? ' EST' : ' (US / UTC-5)';
  }

  // 1. If string is already in 'YYYY-MM-DD HH:mm:ss' or 'YYYY-MM-DDTHH:mm:ss' without timezone offset
  if (typeof isoOrDate === 'string') {
    const trimmed = isoOrDate.trim();
    if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2})?$/.test(trimmed)) {
      const [dPart, tPart] = trimmed.replace('T', ' ').split(' ');
      const [y, m, d] = dPart.split('-').map(Number);
      const [hh, mm, ss] = tPart.split(':').map(Number);
      const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      const ampm = hh >= 12 ? 'PM' : 'AM';
      const h12 = hh % 12 || 12;
      const secStr = (includeSeconds && ss !== undefined) ? ':' + String(ss).padStart(2, '0') : '';
      return `${months[m - 1]} ${d}, ${y}, ${h12}:${String(mm).padStart(2, '0')}${secStr} ${ampm}${tzSuffix}`;
    }
  }

  // 2. Parse Date object or UTC/offset ISO string
  const hasExplicitTz = (s: string) => s.endsWith('Z') || /[+-]\d{2}:\d{2}$/.test(s);
  const d = typeof isoOrDate === 'string'
    ? new Date(hasExplicitTz(isoOrDate.trim()) ? isoOrDate.trim() : isoOrDate.trim() + 'Z')
    : isoOrDate;
  if (isNaN(d.getTime())) return '—';

  // Shift UTC by -5 hours
  const shifted = new Date(d.getTime() - 5 * 3600 * 1000);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const m = months[shifted.getUTCMonth()];
  const day = shifted.getUTCDate();
  const year = shifted.getUTCFullYear();
  let hours = shifted.getUTCHours();
  const minutes = String(shifted.getUTCMinutes()).padStart(2, '0');
  const seconds = String(shifted.getUTCSeconds()).padStart(2, '0');
  const ampm = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12 || 12;
  const secStr = includeSeconds ? `:${seconds}` : '';

  return `${m} ${day}, ${year}, ${hours}:${minutes}${secStr} ${ampm}${tzSuffix}`;
}

export const formatUsEasternDateTime = formatUtcMinus5DateTime;

/**
 * Formats a Date or ISO/EST string to 'Nov 27, 2026' strictly in USA Time (UTC - 5).
 * Pure dates ('YYYY-MM-DD') and bare EST timestamps ('YYYY-MM-DD HH:mm:ss') keep their exact calendar date.
 */
export function formatUtcMinus5Date(isoOrDate?: string | Date | null): string {
  if (!isoOrDate) return '—';
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  if (typeof isoOrDate === 'string') {
    const trimmed = isoOrDate.trim();
    if (!trimmed) return '—';
    // Pure date or bare EST datetime without explicit timezone offset
    if (/^\d{4}-\d{2}-\d{2}($|[ T]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$)/.test(trimmed)) {
      const [y, m, d] = trimmed.slice(0, 10).split('-').map(Number);
      if (y && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
        return `${months[m - 1]} ${d}, ${y}`;
      }
    }
  }

  const d = typeof isoOrDate === 'string'
    ? new Date((isoOrDate.trim().endsWith('Z') || /[+-]\d{2}:\d{2}$/.test(isoOrDate.trim())) ? isoOrDate.trim() : isoOrDate.trim() + 'Z')
    : isoOrDate;
  if (isNaN(d.getTime())) return '—';

  const shifted = new Date(d.getTime() - 5 * 3600 * 1000);
  return `${months[shifted.getUTCMonth()]} ${shifted.getUTCDate()}, ${shifted.getUTCFullYear()}`;
}

/**
 * Parses a timestamp into epoch milliseconds, treating bare 'YYYY-MM-DD HH:mm:ss'
 * strings as USA Eastern Time (UTC - 5) rather than UTC or machine local time.
 */
export function parseUsEasternToEpochMs(isoOrDate?: string | Date | null): number | null {
  if (!isoOrDate) return null;
  if (isoOrDate instanceof Date) {
    return isNaN(isoOrDate.getTime()) ? null : isoOrDate.getTime();
  }
  const trimmed = String(isoOrDate).trim();
  if (!trimmed) return null;

  let normalized = trimmed;
  if (trimmed.endsWith('Z') || /[+-]\d{2}:\d{2}$/.test(trimmed)) {
    normalized = trimmed;
  } else if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(trimmed)) {
    normalized = trimmed.replace(' ', 'T') + '-05:00';
  } else if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    normalized = `${trimmed}T00:00:00-05:00`;
  }

  const ms = new Date(normalized).getTime();
  return isNaN(ms) ? null : ms;
}

/**
 * Formats an ISO timestamp or Date as a short relative age string (e.g., 'Just now', '5 mins ago', '1h 12m ago').
 */
export function formatRelativeTimeAgo(isoOrDate?: string | Date | null): string {
  if (!isoOrDate) return '';
  let d: Date;
  if (typeof isoOrDate === 'string') {
    const trimmed = isoOrDate.trim();
    if (!trimmed) return '';
    if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(trimmed)) {
      d = new Date(trimmed.replace(' ', 'T') + 'Z');
    } else if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(trimmed)) {
      d = new Date(trimmed + 'Z');
    } else {
      d = new Date(trimmed);
    }
  } else {
    d = isoOrDate;
  }

  if (isNaN(d.getTime())) return '';

  const diffSec = Math.floor((Date.now() - d.getTime()) / 1000);
  if (diffSec < 45) return 'Just now';

  const diffMin = Math.floor(diffSec / 60);
  if (diffMin === 1) return '1 min ago';
  if (diffMin < 60) return `${diffMin} mins ago`;

  const diffHours = Math.floor(diffMin / 60);
  const remMins = diffMin % 60;
  if (diffHours < 24) {
    return remMins > 0 ? `${diffHours}h ${remMins}m ago` : `${diffHours}h ago`;
  }

  const diffDays = Math.floor(diffHours / 24);
  return diffDays === 1 ? '1 day ago' : `${diffDays} days ago`;
}

/**
 * Formats a US Eastern (UTC - 5) or ISO timestamp as a concise relative age string
 * using parseUsEasternToEpochMs (preventing the 5-hour offset bug on bare EST strings).
 * Falls back to formatted EST calendar date after 7 days.
 */
export function formatUsEasternRelativeTime(isoOrDate?: string | Date | null): string {
  if (!isoOrDate) return '—';
  const epochMs = parseUsEasternToEpochMs(isoOrDate);
  if (epochMs == null) return '—';

  const diffSec = Math.floor((Date.now() - epochMs) / 1000);
  if (diffSec < 45) return 'Just now';

  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;

  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours}h ago`;

  const diffDays = Math.floor(diffHours / 24);
  if (diffDays <= 7) return `${diffDays}d ago`;

  return formatUtcMinus5Date(isoOrDate);
}

/**
 * Splits date and time for clean multi-line UI table display in US Eastern Time
 */
export function formatUsEasternParts(
  isoOrDate?: string | Date | null
): { dateStr: string; timeStr: string; fullStr: string } {
  if (!isoOrDate) return { dateStr: '—', timeStr: '—', fullStr: '—' };
  const fullStr = formatUtcMinus5DateTime(isoOrDate, { includeSeconds: true, suffix: false });
  // Example: 'Nov 20, 2026, 5:11:21 PM'
  const commaIdx = fullStr.lastIndexOf(', ');
  if (commaIdx > 0) {
    const dateStr = fullStr.substring(0, commaIdx);
    const timeStr = fullStr.substring(commaIdx + 2) + ' EST';
    return { dateStr, timeStr, fullStr };
  }
  return { dateStr: fullStr, timeStr: '', fullStr };
}

export type PeriodType = 'today' | 'yesterday' | 'week' | 'month' | 'quarter' | 'year' | 'custom';

/**
 * Computes start date and end date strings (YYYY-MM-DD) for a given period in UTC - 5
 */
export function getPeriodDateRange(period: PeriodType, customStart?: string, customEnd?: string): { startDate: string; endDate: string; label: string } {
  const todayStr = getUtcMinus5DateStr();
  const [yearStr, monthStr, dayStr] = todayStr.split('-');
  const y = Number(yearStr);
  const m = Number(monthStr); // 1-12
  const d = Number(dayStr);   // 1-31

  if (period === 'today') {
    return { startDate: todayStr, endDate: todayStr, label: `Today (${todayStr})` };
  }

  if (period === 'yesterday') {
    const yestStr = new Date(Date.now() - 5 * 3600 * 1000 - 24 * 3600 * 1000).toISOString().slice(0, 10);
    return { startDate: yestStr, endDate: yestStr, label: `Yesterday (${yestStr})` };
  }

  if (period === 'week') {
    // Current week starting from Monday (UTC-5)
    const nowShifted = new Date(Date.now() - 5 * 3600 * 1000);
    const dayOfWeek = nowShifted.getUTCDay(); // 0 is Sun, 1 is Mon...
    const diffToMonday = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
    const mondayMs = nowShifted.getTime() - diffToMonday * 24 * 3600 * 1000;
    const startStr = new Date(mondayMs).toISOString().slice(0, 10);
    return { startDate: startStr, endDate: todayStr, label: `This Week (${startStr} to ${todayStr})` };
  }

  if (period === 'month') {
    const startStr = `${yearStr}-${monthStr}-01`;
    return { startDate: startStr, endDate: todayStr, label: `This Month (${startStr} to ${todayStr})` };
  }

  if (period === 'quarter') {
    const quarterStartMonth = Math.floor((m - 1) / 3) * 3 + 1;
    const qStr = String(quarterStartMonth).padStart(2, '0');
    const startStr = `${yearStr}-${qStr}-01`;
    const qNum = Math.floor((m - 1) / 3) + 1;
    return { startDate: startStr, endDate: todayStr, label: `Q${qNum} ${yearStr} (${startStr} to ${todayStr})` };
  }

  if (period === 'year') {
    const startStr = `${yearStr}-01-01`;
    return { startDate: startStr, endDate: todayStr, label: `Year ${yearStr} (${startStr} to ${todayStr})` };
  }

  if (period === 'custom' && customStart && customEnd) {
    return { startDate: customStart, endDate: customEnd, label: `${customStart} to ${customEnd}` };
  }

  return { startDate: todayStr, endDate: todayStr, label: `Today (${todayStr})` };
}
