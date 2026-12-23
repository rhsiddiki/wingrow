import type Database from 'better-sqlite3';
import { getUtcMinus5DateTimeStr } from '@/lib/timezone';

export interface SpamWoFields {
  parsed_wo_number?: string | null;
  parsed_address?: string | null;
  parsed_client_name?: string | null;
  parsed_llc_name?: string | null;
  parsed_work_type?: string | null;
  parsed_invoice_amount?: number | null;
  parsed_ppw?: string | null;
  parsed_ppw_date?: string | null;
  parsed_due_date?: string | null;
  parsed_priority?: string | null;
  cleanText: string;
}

export interface EnqueueSpamInput {
  department?: string;
  source?: 'MS_TEAMS' | 'API' | 'WEBHOOK' | 'WATCHER' | 'MANUAL';
  sender?: string | null;
  sender_email?: string | null;
  raw_message: string;
  raw_payload?: string | null;
  failure_reason: string;
  parsed_wo_number?: string | null;
  parsed_address?: string | null;
  parsed_client_name?: string | null;
  parsed_llc_name?: string | null;
  parsed_work_type?: string | null;
  parsed_invoice_amount?: number | null;
  parsed_ppw?: string | null;
  parsed_ppw_date?: string | null;
  parsed_due_date?: string | null;
  parsed_priority?: string | null;
  teams_message_id?: number | null;
  chat_id?: string | null;
  created_at?: string | null;
}

const INVALID_WO_WORDS = new Set([
  'WO', 'WORK', 'ORDER', 'NUMBER', 'STATUS', 'DETAILS', 'NEW',
  'IMPORT', 'EXPORT', 'CHECK', 'TEST', 'TESTING', 'ALERT',
  'CHAT', 'BOT', 'CHANNEL', 'MESSAGE', 'GROUP', 'UPDATE',
  'RECEIVED', 'DISPATCH', 'FILE', 'HELP', 'INFO', 'LOG',
  'VERIFICATION', 'NOTE', 'REQUEST', 'SUBMITTED', 'PENDING',
  'NA', 'N/A', 'NONE', 'TBD', 'UNKNOWN'
]);

export function cleanHtmlToPlainText(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|li|h[1-6])>/gi, '\n')
    .replace(/<(p|div|tr|li|h[1-6])[^>]*>/gi, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/\u2003|\u00a0/g, ' ')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .trim();
}

export function normalizeSpamDateString(d: string | null | undefined): string | null {
  if (!d) return null;
  const s = d.trim();
  const isoMatch = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2].padStart(2, '0')}-${isoMatch[3].padStart(2, '0')}`;
  }
  const usMatch = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (usMatch) {
    return `${usMatch[3]}-${usMatch[1].padStart(2, '0')}-${usMatch[2].padStart(2, '0')}`;
  }
  return s || null;
}

/**
 * Determines if an unstructured message looks like a Work Order dispatch rather than casual chat.
 * Avoids flooding the Spam folder with ordinary team conversation.
 */
export function looksLikeWorkOrderMessage(rawText: string): boolean {
  const text = cleanHtmlToPlainText(rawText);
  if (!text || text.length < 10) return false;

  // Ignore WinGrow/legacy bot error messages so bot replies never enter spam
  if (/Error:\s*(Client|LLC|Neither).*(needs to be created|not registered|deactivated)/i.test(text)) {
    return false;
  }

  const hasExplicitWoHeader = /(?:^|\n|\s)(?:wo\s*number|work\s*order\s*number|wo\s*#|work\s*order\s*#|wo\s*id)[\s:]+#?[A-Za-z0-9\-]{3,}/i.test(text);
  let indicators = 0;
  if (hasExplicitWoHeader) indicators += 2;
  if (/(?:^|\n|\s)(?:work\s*type|job\s*type|order\s*type)[\s:]+/i.test(text)) indicators += 1;
  if (/(?:^|\n|\s)(?:address|location)[\s:]+/i.test(text)) indicators += 1;
  if (/(?:^|\n|\s)(?:client|customer)[\s:]+/i.test(text)) indicators += 1;
  if (/(?:^|\n|\s)(?:llc|company|entity)[\s:]+/i.test(text)) indicators += 1;
  if (/(?:^|\n|\s)(?:ppw\s*(?:created\s*date|date)?|due\s*date)[\s:]+/i.test(text)) indicators += 1;
  if (/(?:^|\n|\s)(?:approval\s*amount|invoice\s*amount)[\s:]+/i.test(text)) indicators += 1;

  return hasExplicitWoHeader || indicators >= 2;
}

export function normalizeParsedWoNumber(raw: string): string {
  return (raw || '')
    .replace(/^#+/, '')
    .replace(/[ \t]*[-–—][ \t]*/g, '-')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

/**
 * Best-effort extractor for quarantine/spam rows, supporting alphanumeric, #-prefixed, and spaced-hyphen WO IDs.
 */
export function extractBestEffortWoFields(rawMessage: string): SpamWoFields {
  const cleanText = cleanHtmlToPlainText(rawMessage);
  let parsed_wo_number: string | null = null;
  let parsed_address: string | null = null;
  let parsed_client_name: string | null = null;
  let parsed_llc_name: string | null = null;
  let parsed_ppw: string | null = null;
  let parsed_ppw_date: string | null = null;
  let parsed_due_date: string | null = null;
  let parsed_priority: string | null = 'Medium';
  let parsed_work_type: string | null = 'Bid Request';
  let parsed_invoice_amount: number | null = null;

  // WO Number (supports optional # prefix, spaced-hyphen suffixes, and pure-alpha codes when explicitly labelled)
  const labelWoMatch = cleanText.match(/(?:wo\s*number|wo\s*#|work\s*order\s*number|work\s*order\s*#|wo\s*id)[ \t:#]+(#?[A-Za-z0-9\-]{3,}(?:[ \t]*[-–—][ \t]*[A-Za-z0-9]{1,8}(?:[ \t]+[0-9]{1,3})?(?![ \t]*:))*)/i);
  if (labelWoMatch) {
    const candidate = normalizeParsedWoNumber(labelWoMatch[1]);
    if (candidate && !INVALID_WO_WORDS.has(candidate.toUpperCase())) {
      parsed_wo_number = candidate;
    }
  }
  if (!parsed_wo_number) {
    const patternMatch = cleanText.match(/\b(WO-[A-Za-z0-9\-]+|[A-Za-z]{1,3}\d{4,}|\d{6,}(?:-\d+)?)\b/i);
    if (patternMatch && !INVALID_WO_WORDS.has(patternMatch[1].toUpperCase())) {
      parsed_wo_number = patternMatch[1].trim();
    }
  }

  // Address (multi-line safe)
  const lines = cleanText.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    const addrMatch = line.match(/^(?:address|location)[\s:]*(.*)$/i);
    if (addrMatch) {
      const parts: string[] = [];
      const inline = addrMatch[1].replace(/^(?:client|customer|llc|company|entity|ppw|due|priority|approval|amount|inv)\b.*$/i, '').trim();
      if (inline) parts.push(inline);
      for (let j = i + 1; j < lines.length; j++) {
        const next = lines[j].trim();
        if (!next) continue;
        if (/^(?:client|customer|llc|company|entity|work\s*type|job\s*type|ppw|due|priority|approval|wo|inv|order)[\s:#]/i.test(next)) break;
        parts.push(next);
      }
      if (parts.length > 0) {
        parsed_address = parts.join(', ').replace(/,\s*,/g, ',').replace(/\s+/g, ' ').trim();
        break;
      }
    }
  }
  if (!parsed_address) {
    const singleAddr = cleanText.match(/(?:address|location)[\s:]+(.+?)(?=\s*(?:\b(?:client|customer|llc|company|entity|ppw|due|priority|approval|amount|inv)\b|$))/i);
    if (singleAddr) parsed_address = singleAddr[1].trim();
  }

  // Client
  const clientMatch =
    cleanText.match(/(?:client|customer)[\s:]+([^,\n\r]+?)(?=\s*(?:,|;|\b(?:llc|company|entity|ppw|due|priority|address|work\s*type|approval|amount)\b|\n|\r|$))/i) ||
    cleanText.match(/(?:client|customer)[\s:]+([^\n\r]+)/i);
  if (clientMatch) parsed_client_name = clientMatch[1].trim() || null;

  // LLC
  const llcMatch =
    cleanText.match(/(?:llc|company|entity)[\s:]+([^,\n\r]+?)(?=\s*(?:,|;|\b(?:client|customer|ppw|due|priority|address|work\s*type|approval|amount)\b|\n|\r|$))/i) ||
    cleanText.match(/(?:llc|company|entity)[\s:]+([^\n\r]+)/i);
  if (llcMatch) parsed_llc_name = llcMatch[1].trim() || null;

  // PPW
  const ppwMatch = cleanText.match(/(?:ppw|paperwork)(?!\s*(?:created\s*date|created|date))[\s:#]+([^,\n\r;]+?)(?=\s*(?:\b(?:created|date|due|priority|approval|amount|client|llc)\b|$))/i);
  if (ppwMatch && !/^(?:created|date)$/i.test(ppwMatch[1].trim())) {
    parsed_ppw = ppwMatch[1].trim() || null;
  }

  // Dates
  const ppwDateMatch = cleanText.match(/(?:ppw\s*(?:created\s*date|created|date))[\s:]+([^,\n\r;]+?)(?=\s*(?:\b(?:due|priority|approval|amount|client|llc)\b|$))/i);
  if (ppwDateMatch) parsed_ppw_date = normalizeSpamDateString(ppwDateMatch[1]);

  const dueDateMatch = cleanText.match(/(?:due\s*date|due)[\s:]+([^,\n\r;]+?)(?=\s*(?:\b(?:priority|approval|amount|ppw|client|llc)\b|$))/i);
  if (dueDateMatch) parsed_due_date = normalizeSpamDateString(dueDateMatch[1]);

  // Priority
  const prioMatch = cleanText.match(/(?:priority)[\s:]+(low|medium|high|urgent)/i);
  if (prioMatch) {
    const p = prioMatch[1].toLowerCase();
    parsed_priority = p.charAt(0).toUpperCase() + p.slice(1);
  }

  // Work type
  const wtMatch = cleanText.match(/(?:work\s*type|job\s*type|order\s*type|worktype)[\s:]+([^\n\r,;]+)/i);
  if (wtMatch) {
    const wt = wtMatch[1].trim();
    if (/bid\s*approval/i.test(wt)) parsed_work_type = 'Bid Approval';
    else if (/bid\s*request/i.test(wt)) parsed_work_type = 'Bid Request';
    else if (wt) parsed_work_type = wt;
  } else if (/\bbid\s*approval\b/i.test(cleanText)) {
    parsed_work_type = 'Bid Approval';
  }

  // Approval / Invoice amount
  const amtMatch =
    cleanText.match(/(?:approval\s*amount|approved\s*amount|invoice\s*amount|inv\s*amount|invoice\s*total|invoice\s*amt|approved\s*inv|invoice)[\s:#]*\$?\s*([0-9]{1,3}(?:,[0-9]{3})*(?:\.[0-9]{1,2})?|[0-9]+(?:\.[0-9]{1,2})?)/i) ||
    cleanText.match(/(?:amount|total)[\s:#]*\$?\s*([0-9]{1,3}(?:,[0-9]{3})*(?:\.[0-9]{1,2})?|[0-9]+(?:\.[0-9]{1,2})?)/i);
  if (amtMatch) {
    const parsedNum = parseFloat(amtMatch[1].replace(/,/g, ''));
    if (!isNaN(parsedNum)) parsed_invoice_amount = parsedNum;
  }

  return {
    parsed_wo_number,
    parsed_address,
    parsed_client_name,
    parsed_llc_name,
    parsed_work_type,
    parsed_invoice_amount,
    parsed_ppw,
    parsed_ppw_date,
    parsed_due_date,
    parsed_priority,
    cleanText,
  };
}

/**
 * Inserts a failed/blocked Preservation WO attempt into wo_spam_queue with deduplication
 * so watcher polling or duplicate posts do not flood the queue.
 */
export function enqueueWorkOrderSpam(
  db: Database.Database,
  input: EnqueueSpamInput
): { id: number; deduplicated: boolean } {
  const department = (input.department || 'PRESERVATION').trim().toUpperCase();
  const source = input.source || 'MS_TEAMS';
  const rawMessage = (input.raw_message || '').trim() || '(Empty payload)';
  const nowUs = getUtcMinus5DateTimeStr();
  const createdAt = input.created_at?.trim() || nowUs;
  const trimmedWo = input.parsed_wo_number?.trim() || null;

  let existing: { id: number } | undefined;
  existing = db
    .prepare(
      `SELECT id FROM wo_spam_queue
       WHERE department = ? AND status = 'SPAM' AND TRIM(raw_message) = TRIM(?)
       ORDER BY id DESC LIMIT 1`
    )
    .get(department, rawMessage) as { id: number } | undefined;

  if (!existing && trimmedWo) {
    existing = db
      .prepare(
        `SELECT id FROM wo_spam_queue
         WHERE department = ? AND status = 'SPAM' AND source = ? AND LOWER(TRIM(parsed_wo_number)) = LOWER(TRIM(?))
         ORDER BY id DESC LIMIT 1`
      )
      .get(department, source, trimmedWo) as { id: number } | undefined;
  }

  if (existing) {
    db.prepare(
      `UPDATE wo_spam_queue
       SET sender = COALESCE(NULLIF(TRIM(?), ''), sender),
           sender_email = COALESCE(NULLIF(TRIM(?), ''), sender_email),
           raw_payload = COALESCE(?, raw_payload),
           failure_reason = ?,
           parsed_wo_number = COALESCE(NULLIF(TRIM(?), ''), parsed_wo_number),
           parsed_address = COALESCE(NULLIF(TRIM(?), ''), parsed_address),
           parsed_client_name = COALESCE(NULLIF(TRIM(?), ''), parsed_client_name),
           parsed_llc_name = COALESCE(NULLIF(TRIM(?), ''), parsed_llc_name),
           parsed_work_type = COALESCE(NULLIF(TRIM(?), ''), parsed_work_type),
           parsed_invoice_amount = COALESCE(?, parsed_invoice_amount),
           parsed_ppw = COALESCE(NULLIF(TRIM(?), ''), parsed_ppw),
           parsed_ppw_date = COALESCE(NULLIF(TRIM(?), ''), parsed_ppw_date),
           parsed_due_date = COALESCE(NULLIF(TRIM(?), ''), parsed_due_date),
           parsed_priority = COALESCE(NULLIF(TRIM(?), ''), parsed_priority),
           teams_message_id = COALESCE(?, teams_message_id),
           chat_id = COALESCE(NULLIF(TRIM(?), ''), chat_id),
           updated_at = ?
       WHERE id = ?`
    ).run(
      input.sender ?? null,
      input.sender_email ?? null,
      input.raw_payload ?? null,
      input.failure_reason,
      trimmedWo,
      input.parsed_address ?? null,
      input.parsed_client_name ?? null,
      input.parsed_llc_name ?? null,
      input.parsed_work_type ?? null,
      input.parsed_invoice_amount ?? null,
      input.parsed_ppw ?? null,
      input.parsed_ppw_date ?? null,
      input.parsed_due_date ?? null,
      input.parsed_priority ?? null,
      input.teams_message_id ?? null,
      input.chat_id ?? null,
      nowUs,
      existing.id
    );
    return { id: existing.id, deduplicated: true };
  }

  const res = db
    .prepare(
      `INSERT INTO wo_spam_queue (
        department, source, sender, sender_email, raw_message, raw_payload,
        failure_reason, parsed_wo_number, parsed_address, parsed_client_name, parsed_llc_name,
        parsed_work_type, parsed_invoice_amount, parsed_ppw, parsed_ppw_date, parsed_due_date,
        parsed_priority, teams_message_id, chat_id, status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'SPAM', ?, ?)`
    )
    .run(
      department,
      source,
      input.sender?.trim() || null,
      input.sender_email?.trim() || null,
      rawMessage,
      input.raw_payload ?? null,
      input.failure_reason,
      trimmedWo,
      input.parsed_address?.trim() || null,
      input.parsed_client_name?.trim() || null,
      input.parsed_llc_name?.trim() || null,
      input.parsed_work_type?.trim() || 'Bid Request',
      input.parsed_invoice_amount ?? null,
      input.parsed_ppw?.trim() || null,
      input.parsed_ppw_date?.trim() || null,
      input.parsed_due_date?.trim() || null,
      input.parsed_priority?.trim() || 'Medium',
      input.teams_message_id ?? null,
      input.chat_id?.trim() || null,
      createdAt,
      nowUs
    );

  return { id: Number(res.lastInsertRowid), deduplicated: false };
}

/**
 * Automatically resolves matching pending spam entries when a WO is successfully created.
 */
export function markSpamImportedByWoNumber(
  db: Database.Database,
  woNumber: string,
  woId: number,
  userId?: number | null
): number {
  const trimmed = (woNumber || '').trim();
  if (!trimmed) return 0;
  const nowUs = getUtcMinus5DateTimeStr();
  const info = db
    .prepare(
      `UPDATE wo_spam_queue
       SET status = 'IMPORTED',
           imported_wo_id = ?,
           reviewed_by_id = COALESCE(?, reviewed_by_id),
           reviewed_at = ?,
           updated_at = ?
       WHERE department = 'PRESERVATION'
         AND status = 'SPAM'
         AND LOWER(TRIM(parsed_wo_number)) = LOWER(TRIM(?))`
    )
    .run(woId, userId ?? null, nowUs, nowUs, trimmed);
  return info.changes;
}
