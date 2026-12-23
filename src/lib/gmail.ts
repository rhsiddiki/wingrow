import tls from 'tls';
import { getDb, upsertGmailDailyStats, getGmailAccounts } from './db';
import { getUtcMinus5DateStr } from './timezone';

const GMAIL_API_BASE_URL = 'https://gmail.googleapis.com/gmail/v1/users/me';
const GMAIL_FETCH_TIMEOUT_MS = 15000;
const yieldToEventLoop = () => new Promise<void>(resolve => setImmediate(resolve));

export type GmailConfig = {
  clientId: string;
  clientSecret: string;
  excludedKeywords: string;
};

export function getGmailConfig(): GmailConfig {
  const db = getDb();
  const cidRow = db.prepare("SELECT value FROM system_settings WHERE key = 'gmail_client_id'").get() as { value: string } | undefined;
  const csecRow = db.prepare("SELECT value FROM system_settings WHERE key = 'gmail_client_secret'").get() as { value: string } | undefined;
  const excRow = db.prepare("SELECT value FROM system_settings WHERE key = 'gmail_excluded_keywords'").get() as { value: string } | undefined;

  return {
    clientId: cidRow?.value || process.env.GMAIL_CLIENT_ID || '',
    clientSecret: csecRow?.value || process.env.GMAIL_CLIENT_SECRET || '',
    excludedKeywords: excRow?.value || 'ppw, auth code, verification code, otp, security code, login code',
  };
}

/**
 * Builds the Gmail search query for received emails excluding codes and PPW
 */
export function buildReceivedQuery(dateStr: string, excludedKeywordsStr?: string): string {
  const formattedDate = dateStr.replace(/-/g, '/');
  const keywords = (excludedKeywordsStr || getGmailConfig().excludedKeywords)
    .split(',')
    .map(k => k.trim())
    .filter(Boolean);

  const excludeClauses = keywords.map(kw => `!"${kw}"`).join(' ');
  return `after:${formattedDate} !from:ppw ${excludeClauses}`.trim();
}

/**
 * Connect to Gmail IMAP server using Google App Password and pull daily metrics
 */
export function fetchGmailStatsViaImap(
  email: string,
  password: string,
  dateStr: string
): Promise<{
  receivedCount: number;
  sentCount: number;
  repliedCount: number;
  draftedCount: number;
  unreadCount: number;
}> {
  return new Promise((resolve) => {
    const d = new Date(dateStr);
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const imapDate = d.getUTCDate() + '-' + months[d.getUTCMonth()] + '-' + d.getUTCFullYear();

    const socket = tls.connect(993, 'imap.gmail.com', { rejectUnauthorized: false });
    socket.setEncoding('utf8');

    let currentStep = 'init';
    let buffer = '';
    let isResolved = false;
    const stats = {
      receivedCount: 0,
      sentCount: 0,
      repliedCount: 0,
      draftedCount: 0,
      unreadCount: 0,
    };

    const timer = setTimeout(() => {
      if (!isResolved) {
        isResolved = true;
        try {
          socket.destroy();
        } catch {}
        resolve(stats);
      }
    }, GMAIL_FETCH_TIMEOUT_MS);

    socket.on('data', (chunk) => {
      buffer += chunk;

      if (currentStep === 'init' && buffer.includes('* OK Gimap ready')) {
        currentStep = 'login';
        buffer = '';
        socket.write('a1 LOGIN ' + email + ' ' + password.replace(/\s+/g, '') + '\r\n');
      } else if (currentStep === 'login' && buffer.includes('a1 OK')) {
        currentStep = 'select_inbox';
        buffer = '';
        socket.write('a2 EXAMINE INBOX\r\n');
      } else if (currentStep === 'select_inbox' && buffer.includes('a2 OK')) {
        currentStep = 'search_unread';
        buffer = '';
        socket.write('a3 SEARCH UNSEEN\r\n');
      } else if (currentStep === 'search_unread' && buffer.includes('a3 OK')) {
        const m = buffer.match(/\* SEARCH([ 0-9]*)/);
        if (m) stats.unreadCount = m[1].trim().split(/\s+/).filter(Boolean).length;
        currentStep = 'search_received';
        buffer = '';
        socket.write('a4 SEARCH SINCE ' + imapDate + '\r\n');
      } else if (currentStep === 'search_received' && buffer.includes('a4 OK')) {
        const m = buffer.match(/\* SEARCH([ 0-9]*)/);
        if (m) stats.receivedCount = m[1].trim().split(/\s+/).filter(Boolean).length;
        currentStep = 'select_sent';
        buffer = '';
        socket.write('a5 EXAMINE "[Gmail]/Sent Mail"\r\n');
      } else if (currentStep === 'select_sent' && buffer.includes('a5 OK')) {
        currentStep = 'search_sent';
        buffer = '';
        socket.write('a6 SEARCH SINCE ' + imapDate + '\r\n');
      } else if (currentStep === 'search_sent' && buffer.includes('a6 OK')) {
        const m = buffer.match(/\* SEARCH([ 0-9]*)/);
        if (m) {
          const sentIds = m[1].trim().split(/\s+/).filter(Boolean);
          stats.sentCount = sentIds.length;
        }
        currentStep = 'search_replied';
        buffer = '';
        socket.write('a7 SEARCH SINCE ' + imapDate + ' HEADER Subject "Re:"\r\n');
      } else if (currentStep === 'search_replied' && buffer.includes('a7 OK')) {
        const m = buffer.match(/\* SEARCH([ 0-9]*)/);
        if (m) stats.repliedCount = m[1].trim().split(/\s+/).filter(Boolean).length;
        currentStep = 'select_drafts';
        buffer = '';
        socket.write('a8 EXAMINE "[Gmail]/Drafts"\r\n');
      } else if (currentStep === 'select_drafts' && buffer.includes('a8 OK')) {
        currentStep = 'search_drafts';
        buffer = '';
        socket.write('a9 SEARCH ALL\r\n');
      } else if (currentStep === 'search_drafts' && buffer.includes('a9 OK')) {
        const m = buffer.match(/\* SEARCH([ 0-9]*)/);
        if (m) stats.draftedCount = m[1].trim().split(/\s+/).filter(Boolean).length;
        if (!isResolved) {
          isResolved = true;
          clearTimeout(timer);
          try {
            socket.write('a10 LOGOUT\r\n');
            socket.end();
          } catch {}
          resolve(stats);
        }
      } else if (buffer.includes('NO') || buffer.includes('BAD')) {
        console.error('IMAP error during step:', currentStep, buffer);
        if (!isResolved) {
          isResolved = true;
          clearTimeout(timer);
          try { socket.destroy(); } catch {}
          resolve(stats);
        }
      }
    });

    socket.on('error', (err) => {
      if (!isResolved) {
        isResolved = true;
        console.error('IMAP socket error:', err);
        clearTimeout(timer);
        try { socket.destroy(); } catch {}
        resolve(stats);
      }
    });

    socket.on('close', () => {
      if (!isResolved) {
        isResolved = true;
        clearTimeout(timer);
        resolve(stats);
      }
    });
  });
}

/**
 * Sync metrics from Gmail API or IMAP for specific date(s) (defaults to today and yesterday)
 */
export async function syncGmailMetrics(targetDateOrDates?: string | string[], targetLlcId?: number, department?: string): Promise<{ success: boolean; syncedCount: number; message: string }> {
  const targetDates: string[] = Array.isArray(targetDateOrDates)
    ? targetDateOrDates.filter(Boolean)
    : [targetDateOrDates || getUtcMinus5DateStr()];

  const uniqueDates = Array.from(new Set(targetDates)).sort();
  if (uniqueDates.length === 0) {
    uniqueDates.push(getUtcMinus5DateStr());
  }

  const accounts = getGmailAccounts(targetLlcId, department);
  const config = getGmailConfig();

  if (accounts.length === 0) {
    return { success: true, syncedCount: 0, message: 'No Gmail accounts configured for this scope.' };
  }

  let synced = 0;

  for (const acct of accounts) {
    await yieldToEventLoop();
    let acctSynced = false;
    for (const dateStr of uniqueDates) {
      const formattedDate = dateStr.replace(/-/g, '/');

      // 1. If App Password is provided, fetch via Google IMAP
      if (acct.app_password) {
        try {
          const imapStats = await fetchGmailStatsViaImap(acct.email_address, acct.app_password, dateStr);
          upsertGmailDailyStats(dateStr, acct.id, acct.llc_id, imapStats);
          acctSynced = true;
          continue;
        } catch (err) {
          console.error(`Error querying Gmail IMAP for ${acct.email_address} on ${dateStr}:`, err);
        }
      }

      // 2. If OAuth access token is provided, fetch via Google REST API
      const token = (acct as any).access_token;
      if (token) {
        try {
          const headers = {
            'Authorization': `Bearer ${token}`,
            'Content-Type': 'application/json',
          };

          // 1. Received emails (excluding PPW and security codes)
          const qReceived = buildReceivedQuery(dateStr, config.excludedKeywords);
          const resReceived = await fetch(`${GMAIL_API_BASE_URL}/messages?q=${encodeURIComponent(qReceived)}`, { headers, signal: AbortSignal.timeout(GMAIL_FETCH_TIMEOUT_MS) });
          const dataReceived = resReceived.ok ? await resReceived.json() : { resultSizeEstimate: 0 };
          const receivedCount = dataReceived.resultSizeEstimate || (dataReceived.messages?.length ?? 0);

          // 2. Sent emails today
          const qSent = `after:${formattedDate} from:me`;
          const resSent = await fetch(`${GMAIL_API_BASE_URL}/messages?q=${encodeURIComponent(qSent)}`, { headers, signal: AbortSignal.timeout(GMAIL_FETCH_TIMEOUT_MS) });
          const dataSent = resSent.ok ? await resSent.json() : { resultSizeEstimate: 0 };
          const sentCount = dataSent.resultSizeEstimate || (dataSent.messages?.length ?? 0);

          // 3. Replied emails today
          const qReplied = `after:${formattedDate} from:me (subject:Re: OR has:references)`;
          const resReplied = await fetch(`${GMAIL_API_BASE_URL}/messages?q=${encodeURIComponent(qReplied)}`, { headers, signal: AbortSignal.timeout(GMAIL_FETCH_TIMEOUT_MS) });
          const dataReplied = resReplied.ok ? await resReplied.json() : { resultSizeEstimate: 0 };
          const repliedCount = dataReplied.resultSizeEstimate || (dataReplied.messages?.length ?? 0);

          // 4. Drafted emails today
          const resDrafts = await fetch(`${GMAIL_API_BASE_URL}/drafts`, { headers, signal: AbortSignal.timeout(GMAIL_FETCH_TIMEOUT_MS) });
          const dataDrafts = resDrafts.ok ? await resDrafts.json() : { drafts: [] };
          const draftedCount = dataDrafts.drafts?.length ?? 0;

          // 5. Unread emails
          const qUnread = `is:unread`;
          const resUnread = await fetch(`${GMAIL_API_BASE_URL}/messages?q=${encodeURIComponent(qUnread)}`, { headers, signal: AbortSignal.timeout(GMAIL_FETCH_TIMEOUT_MS) });
          const dataUnread = resUnread.ok ? await resUnread.json() : { resultSizeEstimate: 0 };
          const unreadCount = dataUnread.resultSizeEstimate || (dataUnread.messages?.length ?? 0);

          upsertGmailDailyStats(dateStr, acct.id, acct.llc_id, {
            receivedCount,
            sentCount,
            repliedCount,
            draftedCount,
            unreadCount,
          });

          acctSynced = true;
        } catch (err) {
          console.error(`Error querying Gmail REST API for ${acct.email_address} on ${dateStr}:`, err);
        }
      }
    }
    if (acctSynced) synced++;
  }

  const dateSpanText = uniqueDates.length === 1 ? uniqueDates[0] : `${uniqueDates[0]} to ${uniqueDates[uniqueDates.length - 1]}`;

  return {
    success: true,
    syncedCount: synced,
    message: synced > 0
      ? `Successfully synced ${synced} email account(s) via Gmail for ${dateSpanText}.`
      : `No accounts synced. Add Google App Password or OAuth token in Admin > Communications.`,
  };
}
