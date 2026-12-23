import { getDb, getSetting, setSetting } from './db';
import { syncQuoMetrics } from './quo';
import { syncGmailMetrics } from './gmail';
import { formatUtcMinus5DateTime, getUtcMinus5DateStr } from './timezone';

export const COMM_SYNC_INTERVAL_MS = 15 * 60 * 1000; // 15 minutes
const COMM_BOOT_DELAY_MS = 20 * 1000; // 20s after server boot so startup traffic isn't slowed

export type CommunicationSyncSummary = {
  quoSyncedCount: number;
  gmailSyncedCount: number;
  dates?: string[];
  durationMs?: number;
  quoMessage?: string;
  gmailMessage?: string;
  error?: string;
};

export type CommunicationSyncRunResult = {
  success: boolean;
  alreadyRunning?: boolean;
  dates: string[];
  quo: { success: boolean; syncedCount: number; message: string };
  gmail: { success: boolean; syncedCount: number; message: string };
  completedAt: string | null;
  completedAtFormatted: string;
  durationMs: number;
  source: 'auto' | 'manual';
  error?: string;
};

export type CommunicationSyncStatus = {
  active: boolean;
  isRunning: boolean;
  intervalMinutes: number;
  lastSyncAt: string | null;
  lastSyncAtFormatted: string;
  lastQuoSyncAt: string | null;
  lastQuoSyncAtFormatted: string;
  lastGmailSyncAt: string | null;
  lastGmailSyncAtFormatted: string;
  nextSyncAt: string | null;
  nextSyncAtFormatted: string;
  lastSyncSource: 'auto' | 'manual' | null;
  lastSyncStatus: 'success' | 'partial' | 'error' | null;
  lastSyncSummary: CommunicationSyncSummary | null;
};

declare global {
  var __commAutoSyncTimer: NodeJS.Timeout | undefined;
  var __commAutoSyncBootTimeout: NodeJS.Timeout | undefined;
  var __commAutoSyncRunning: boolean | undefined;
  var __commNextSyncAt: string | undefined;
  var __commLastSyncAt: string | undefined;
  var __commLastSyncResult: CommunicationSyncRunResult | undefined;
}

const SETTING_LAST_SYNC_AT = 'comm_last_sync_at';
const SETTING_LAST_SYNC_QUO_AT = 'comm_last_sync_quo_at';
const SETTING_LAST_SYNC_GMAIL_AT = 'comm_last_sync_gmail_at';
const SETTING_LAST_SYNC_SOURCE = 'comm_last_sync_source';
const SETTING_LAST_SYNC_STATUS = 'comm_last_sync_status';
const SETTING_LAST_SYNC_SUMMARY = 'comm_last_sync_summary';

/**
 * Normalizes a timestamp into a strict UTC ISO string ending in 'Z'.
 * Bare SQLite datetime('now') values like '2026-11-27 13:18:45' are UTC,
 * so converting them to '...T...Z' prevents formatUtcMinus5DateTime from
 * treating them as already shifted Eastern Time.
 */
export function normalizeUtcIso(ts?: string | null): string | null {
  if (!ts || typeof ts !== 'string') return null;
  const trimmed = ts.trim();
  if (!trimmed) return null;

  let isoCandidate = trimmed;
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(trimmed)) {
    isoCandidate = trimmed.replace(' ', 'T') + 'Z';
  } else if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(trimmed)) {
    isoCandidate = trimmed + 'Z';
  }

  const d = new Date(isoCandidate);
  if (isNaN(d.getTime())) return null;
  return d.toISOString();
}

function getDefaultSyncDates(): string[] {
  const today = getUtcMinus5DateStr();
  const yesterday = new Date(Date.now() - 5 * 3600 * 1000 - 24 * 3600 * 1000).toISOString().slice(0, 10);
  return [today, yesterday];
}

function getFallbackStatsTimestamps(): { quoTs: string | null; gmailTs: string | null; latestTs: string | null } {
  try {
    const db = getDb();
    const qRow = db.prepare('SELECT MAX(last_synced_at) as ts FROM quo_daily_stats').get() as { ts: string | null } | undefined;
    const gRow = db.prepare('SELECT MAX(last_synced_at) as ts FROM gmail_daily_stats').get() as { ts: string | null } | undefined;

    const quoTs = normalizeUtcIso(qRow?.ts);
    const gmailTs = normalizeUtcIso(gRow?.ts);

    let latestTs: string | null = null;
    if (quoTs && gmailTs) {
      latestTs = Date.parse(quoTs) >= Date.parse(gmailTs) ? quoTs : gmailTs;
    } else {
      latestTs = quoTs || gmailTs;
    }

    return { quoTs, gmailTs, latestTs };
  } catch {
    return { quoTs: null, gmailTs: null, latestTs: null };
  }
}

export function isCommunicationSyncRunning(): boolean {
  return Boolean(global.__commAutoSyncRunning);
}

/**
 * Executes a single synchronization pass for Quo (OpenPhone) and Gmail.
 * Concurrency-locked so overlapping auto and manual syncs never collide.
 */
export async function runCommunicationSyncOnce(options?: {
  dates?: string[];
  llcId?: number;
  department?: string;
  source?: 'auto' | 'manual';
}): Promise<CommunicationSyncRunResult> {
  const source: 'auto' | 'manual' = options?.source || 'auto';

  if (global.__commAutoSyncRunning) {
    const lastIso = global.__commLastSyncAt || normalizeUtcIso(getSetting(SETTING_LAST_SYNC_AT)) || getFallbackStatsTimestamps().latestTs;
    return {
      success: true,
      alreadyRunning: true,
      dates: options?.dates && options.dates.length > 0 ? options.dates : [],
      quo: { success: true, syncedCount: 0, message: 'Sync already in progress' },
      gmail: { success: true, syncedCount: 0, message: 'Sync already in progress' },
      completedAt: lastIso,
      completedAtFormatted: lastIso ? formatUtcMinus5DateTime(lastIso, { shortTz: true }) : '—',
      durationMs: 0,
      source,
    };
  }

  global.__commAutoSyncRunning = true;
  const startedMs = Date.now();
  const datesToSync = options?.dates && options.dates.length > 0
    ? Array.from(new Set(options.dates.filter(Boolean)))
    : getDefaultSyncDates();

  try {
    const [quoSettled, gmailSettled] = await Promise.allSettled([
      syncQuoMetrics(datesToSync, options?.llcId, options?.department),
      syncGmailMetrics(datesToSync, options?.llcId, options?.department),
    ]);

    const quoResult = quoSettled.status === 'fulfilled'
      ? quoSettled.value
      : {
          success: false,
          syncedCount: 0,
          message: quoSettled.reason?.message || 'Quo sync failed',
        };

    const gmailResult = gmailSettled.status === 'fulfilled'
      ? gmailSettled.value
      : {
          success: false,
          syncedCount: 0,
          message: gmailSettled.reason?.message || 'Gmail sync failed',
        };

    const completedAt = new Date().toISOString();
    const durationMs = Date.now() - startedMs;

    const quoOk = Boolean(quoResult.success);
    const gmailOk = Boolean(gmailResult.success);
    const status: 'success' | 'partial' | 'error' = (quoOk && gmailOk)
      ? 'success'
      : (quoOk || gmailOk ? 'partial' : 'error');

    const errorMessages = [
      !quoOk ? `Quo: ${quoResult.message}` : null,
      !gmailOk ? `Gmail: ${gmailResult.message}` : null,
    ].filter(Boolean);
    const errorText = errorMessages.length > 0 ? errorMessages.join(' | ') : undefined;

    const summary: CommunicationSyncSummary = {
      quoSyncedCount: quoResult.syncedCount || 0,
      gmailSyncedCount: gmailResult.syncedCount || 0,
      dates: datesToSync,
      durationMs,
      quoMessage: quoResult.message,
      gmailMessage: gmailResult.message,
      ...(errorText ? { error: errorText } : {}),
    };

    try {
      setSetting(SETTING_LAST_SYNC_AT, completedAt);
      if (quoOk) setSetting(SETTING_LAST_SYNC_QUO_AT, completedAt);
      if (gmailOk) setSetting(SETTING_LAST_SYNC_GMAIL_AT, completedAt);
      setSetting(SETTING_LAST_SYNC_SOURCE, source);
      setSetting(SETTING_LAST_SYNC_STATUS, status);
      setSetting(SETTING_LAST_SYNC_SUMMARY, JSON.stringify(summary));
    } catch (persistErr: any) {
      console.error('[Comm Auto-Sync] Failed to persist sync metadata:', persistErr?.message || persistErr);
    }

    const result: CommunicationSyncRunResult = {
      success: status !== 'error',
      dates: datesToSync,
      quo: quoResult,
      gmail: gmailResult,
      completedAt,
      completedAtFormatted: formatUtcMinus5DateTime(completedAt, { shortTz: true }),
      durationMs,
      source,
      ...(errorText ? { error: errorText } : {}),
    };

    global.__commLastSyncAt = completedAt;
    global.__commLastSyncResult = result;

    if (status === 'error') {
      console.error(`[Comm Auto-Sync] Sync (${source}) finished with errors in ${durationMs}ms: ${errorText}`);
    } else {
      console.log(
        `[Comm Auto-Sync] Sync (${source}) ${status} in ${durationMs}ms — Quo: ${quoResult.syncedCount} line(s), Gmail: ${gmailResult.syncedCount} inbox(es) [${datesToSync.join(', ')}].`
      );
    }

    return result;
  } catch (err: any) {
    const completedAt = new Date().toISOString();
    const durationMs = Date.now() - startedMs;
    const errMsg = err?.message || 'Unexpected communication sync error';
    console.error('[Comm Auto-Sync] Fatal error during sync:', errMsg);

    const summary: CommunicationSyncSummary = {
      quoSyncedCount: 0,
      gmailSyncedCount: 0,
      dates: datesToSync,
      durationMs,
      error: errMsg,
    };

    try {
      setSetting(SETTING_LAST_SYNC_AT, completedAt);
      setSetting(SETTING_LAST_SYNC_SOURCE, source);
      setSetting(SETTING_LAST_SYNC_STATUS, 'error');
      setSetting(SETTING_LAST_SYNC_SUMMARY, JSON.stringify(summary));
    } catch {}

    const result: CommunicationSyncRunResult = {
      success: false,
      dates: datesToSync,
      quo: { success: false, syncedCount: 0, message: errMsg },
      gmail: { success: false, syncedCount: 0, message: errMsg },
      completedAt,
      completedAtFormatted: formatUtcMinus5DateTime(completedAt, { shortTz: true }),
      durationMs,
      source,
      error: errMsg,
    };

    global.__commLastSyncAt = completedAt;
    global.__commLastSyncResult = result;
    return result;
  } finally {
    global.__commAutoSyncRunning = false;
  }
}

/**
 * Starts the persistent background communication sync daemon (runs every 15 minutes).
 * Uses smart boot delay based on the last persisted sync timestamp and unrefs timers
 * so CLI scripts / builds are never kept alive.
 */
export function startCommunicationAutoSyncService(intervalMs = COMM_SYNC_INTERVAL_MS): void {
  if (global.__commAutoSyncTimer || global.__commAutoSyncBootTimeout) {
    return;
  }

  let initialDelayMs = COMM_BOOT_DELAY_MS;
  try {
    const lastSettingIso = normalizeUtcIso(getSetting(SETTING_LAST_SYNC_AT));
    const lastIso = lastSettingIso || getFallbackStatsTimestamps().latestTs;
    if (lastIso) {
      global.__commLastSyncAt = lastIso;
      const elapsedMs = Date.now() - Date.parse(lastIso);
      if (elapsedMs >= 0 && elapsedMs < intervalMs) {
        initialDelayMs = Math.max(COMM_BOOT_DELAY_MS, intervalMs - elapsedMs);
      }
    }
  } catch {
    initialDelayMs = COMM_BOOT_DELAY_MS;
  }

  global.__commNextSyncAt = new Date(Date.now() + initialDelayMs).toISOString();

  console.log(
    `[Comm Auto-Sync] Background daemon initialized (interval: ${Math.round(intervalMs / 60000)}m, first run in ${Math.round(initialDelayMs / 1000)}s).`
  );

  const bootTimeout = setTimeout(() => {
    global.__commAutoSyncBootTimeout = undefined;
    global.__commNextSyncAt = new Date(Date.now() + intervalMs).toISOString();

    const recurringTimer = setInterval(() => {
      global.__commNextSyncAt = new Date(Date.now() + intervalMs).toISOString();
      runCommunicationSyncOnce({ source: 'auto' }).catch(err => {
        console.error('[Comm Auto-Sync] Recurring run error:', err?.message || err);
      });
    }, intervalMs);
    recurringTimer.unref?.();
    global.__commAutoSyncTimer = recurringTimer;

    runCommunicationSyncOnce({ source: 'auto' }).catch(err => {
      console.error('[Comm Auto-Sync] Initial run error:', err?.message || err);
    });
  }, initialDelayMs);

  bootTimeout.unref?.();
  global.__commAutoSyncBootTimeout = bootTimeout;
}

/**
 * Returns live status + persisted last sync timestamps in US Eastern Time (UTC - 5).
 */
export function getCommunicationSyncStatus(): CommunicationSyncStatus {
  const settingLastAt = normalizeUtcIso(getSetting(SETTING_LAST_SYNC_AT));
  const settingQuoAt = normalizeUtcIso(getSetting(SETTING_LAST_SYNC_QUO_AT));
  const settingGmailAt = normalizeUtcIso(getSetting(SETTING_LAST_SYNC_GMAIL_AT));
  const rawSource = getSetting(SETTING_LAST_SYNC_SOURCE);
  const rawStatus = getSetting(SETTING_LAST_SYNC_STATUS);
  const rawSummary = getSetting(SETTING_LAST_SYNC_SUMMARY);

  const fallback = (!settingLastAt || !settingQuoAt || !settingGmailAt)
    ? getFallbackStatsTimestamps()
    : { quoTs: null, gmailTs: null, latestTs: null };

  const lastSyncAt = settingLastAt || global.__commLastSyncAt || fallback.latestTs || null;
  const lastQuoSyncAt = settingQuoAt || fallback.quoTs || null;
  const lastGmailSyncAt = settingGmailAt || fallback.gmailTs || null;
  const nextSyncAt = global.__commNextSyncAt || null;

  let lastSyncSummary: CommunicationSyncSummary | null = null;
  if (rawSummary) {
    try {
      lastSyncSummary = JSON.parse(rawSummary) as CommunicationSyncSummary;
    } catch {
      lastSyncSummary = null;
    }
  }

  const lastSyncSource = rawSource === 'auto' || rawSource === 'manual' ? rawSource : null;
  const lastSyncStatus = rawStatus === 'success' || rawStatus === 'partial' || rawStatus === 'error'
    ? rawStatus
    : null;

  return {
    active: Boolean(global.__commAutoSyncTimer || global.__commAutoSyncBootTimeout),
    isRunning: Boolean(global.__commAutoSyncRunning),
    intervalMinutes: Math.round(COMM_SYNC_INTERVAL_MS / 60000),
    lastSyncAt,
    lastSyncAtFormatted: lastSyncAt ? formatUtcMinus5DateTime(lastSyncAt, { shortTz: true }) : '—',
    lastQuoSyncAt,
    lastQuoSyncAtFormatted: lastQuoSyncAt ? formatUtcMinus5DateTime(lastQuoSyncAt, { shortTz: true }) : '—',
    lastGmailSyncAt,
    lastGmailSyncAtFormatted: lastGmailSyncAt ? formatUtcMinus5DateTime(lastGmailSyncAt, { shortTz: true }) : '—',
    nextSyncAt,
    nextSyncAtFormatted: nextSyncAt ? formatUtcMinus5DateTime(nextSyncAt, { shortTz: true }) : '—',
    lastSyncSource,
    lastSyncStatus,
    lastSyncSummary,
  };
}
