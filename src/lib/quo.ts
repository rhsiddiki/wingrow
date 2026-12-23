import { getDb, upsertQuoDailyStats, getQuoPhoneNumbers } from './db';
import { getUtcMinus5DateStr, toUtcMinus5DateStr } from './timezone';

const QUO_API_BASE_URL = 'https://api.quo.com/v1';
const QUO_FETCH_TIMEOUT_MS = 15000;
const yieldToEventLoop = () => new Promise<void>(resolve => setImmediate(resolve));

export type QuoConfig = {
  apiKey: string;
  webhookSecret: string;
};

export function getQuoConfig(llcId?: number): QuoConfig {
  const db = getDb();
  if (llcId) {
    const acc = db.prepare('SELECT api_key, webhook_secret FROM quo_accounts WHERE llc_id = ?').get(llcId) as { api_key: string | null; webhook_secret: string | null } | undefined;
    if (acc?.api_key) {
      return {
        apiKey: acc.api_key,
        webhookSecret: acc.webhook_secret || '',
      };
    }
  }

  const apiKeyRow = db.prepare("SELECT value FROM system_settings WHERE key = 'quo_api_key'").get() as { value: string } | undefined;
  const secretRow = db.prepare("SELECT value FROM system_settings WHERE key = 'quo_webhook_secret'").get() as { value: string } | undefined;

  return {
    apiKey: apiKeyRow?.value || process.env.QUO_API_KEY || process.env.OPENPHONE_API_KEY || '',
    webhookSecret: secretRow?.value || process.env.QUO_WEBHOOK_SECRET || '',
  };
}

export function formatDuration(seconds: number): string {
  if (!seconds || seconds <= 0) return '0m';
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remainingSeconds = seconds % 60;

  if (hours > 0) {
    return `${hours}h ${minutes > 0 ? `${minutes}m` : ''}`.trim();
  }
  if (minutes > 0) {
    return `${minutes}m ${remainingSeconds > 0 ? `${remainingSeconds}s` : ''}`.trim();
  }
  return `${remainingSeconds}s`;
}

export function formatHoursDecimal(seconds: number): string {
  if (!seconds || seconds <= 0) return '0.0 hrs';
  const hours = seconds / 3600;
  return `${hours.toFixed(1)} hrs`;
}

/**
 * Fetch available phone numbers from Quo / OpenPhone API for a specific LLC or direct API key
 */
export async function fetchRemoteQuoPhoneNumbers(apiKeyOrLlcId?: string | number): Promise<{ success: boolean; numbers?: any[]; error?: string }> {
  let apiKey: string = '';
  if (typeof apiKeyOrLlcId === 'number') {
    apiKey = getQuoConfig(apiKeyOrLlcId).apiKey;
  } else if (typeof apiKeyOrLlcId === 'string' && apiKeyOrLlcId) {
    apiKey = apiKeyOrLlcId;
  } else {
    apiKey = getQuoConfig().apiKey;
  }

  if (!apiKey) {
    return { success: false, error: 'Quo API key is not configured for this account' };
  }

  try {
    const res = await fetch(`${QUO_API_BASE_URL}/phone-numbers`, {
      method: 'GET',
      headers: {
        'Authorization': apiKey,
        'Quo-Api-Version': '2026-03-30',
        'Content-Type': 'application/json',
      },
      signal: AbortSignal.timeout(QUO_FETCH_TIMEOUT_MS),
    });

    if (!res.ok) {
      const errText = await res.text();
      return { success: false, error: `Quo API error (${res.status}): ${errText}` };
    }

    const data = await res.json();
    return { success: true, numbers: data.data || data };
  } catch (err: any) {
    return { success: false, error: err.message || 'Failed to connect to Quo API' };
  }
}

/**
 * Automatically import all phone numbers from Quo into WinGrow for a specific LLC
 */
export async function importRemoteQuoPhoneNumbers(llcId: number): Promise<{ success: boolean; importedCount: number; numbers?: any[]; error?: string }> {
  const remote = await fetchRemoteQuoPhoneNumbers(llcId);
  if (!remote.success || !remote.numbers) {
    return { success: false, importedCount: 0, error: remote.error || 'Failed to fetch numbers from Quo' };
  }

  const db = getDb();
  let count = 0;

  for (const p of remote.numbers) {
    const formatted = p.formattedNumber || p.number;
    const label = p.name || 'Main Line';
    const opId = p.id;

    // Check if number already exists for this LLC
    const existing = db.prepare('SELECT id FROM quo_phone_numbers WHERE llc_id = ? AND (phone_number = ? OR openphone_id = ?)').get(llcId, formatted, opId) as { id: number } | undefined;
    if (existing) {
      db.prepare(`
        UPDATE quo_phone_numbers 
        SET phone_number = ?, label = ?, openphone_id = ?, active = 1, updated_at = datetime('now')
        WHERE id = ?
      `).run(formatted, label, opId, existing.id);
    } else {
      db.prepare(`
        INSERT INTO quo_phone_numbers (llc_id, phone_number, label, openphone_id, active)
        VALUES (?, ?, ?, ?, 1)
      `).run(llcId, formatted, label, opId);
    }
    count++;
  }

  return { success: true, importedCount: count, numbers: remote.numbers };
}

/**
 * Sync metrics from Quo API for specific date(s) (defaults to today and yesterday), using each LLC's individual Quo account
 */
export async function syncQuoMetrics(targetDateOrDates?: string | string[], targetLlcId?: number, department?: string): Promise<{ success: boolean; syncedCount: number; message: string }> {
  const targetDates: string[] = Array.isArray(targetDateOrDates)
    ? targetDateOrDates.filter(Boolean)
    : [targetDateOrDates || getUtcMinus5DateStr()];

  const uniqueDates = Array.from(new Set(targetDates)).sort();
  if (uniqueDates.length === 0) {
    uniqueDates.push(getUtcMinus5DateStr());
  }
  const minDate = uniqueDates[0];
  const db = getDb();

  // 1. Auto-import remote phone numbers to ensure no lines are missed
  if (targetLlcId) {
    try {
      await importRemoteQuoPhoneNumbers(targetLlcId);
    } catch (e) {
      console.warn(`Failed to auto-import numbers for LLC ${targetLlcId}:`, e);
    }
  } else {
    try {
      let accQuery = 'SELECT qa.llc_id FROM quo_accounts qa JOIN llcs l ON qa.llc_id = l.id WHERE qa.api_key IS NOT NULL AND qa.api_key != ""';
      const accParams: any[] = [];
      if (department && department !== 'ALL') {
        accQuery += ' AND l.department = ?';
        accParams.push(department);
      }
      const activeAccounts = db.prepare(accQuery).all(...accParams) as { llc_id: number }[];
      for (const a of activeAccounts) {
        try {
          await importRemoteQuoPhoneNumbers(a.llc_id);
        } catch (err) {
          console.warn(`Failed to auto-import numbers for LLC ${a.llc_id}:`, err);
        }
        await yieldToEventLoop();
      }
    } catch (e) {
      console.warn('Failed to auto-import numbers for active accounts:', e);
    }
  }

  const numbers = getQuoPhoneNumbers(targetLlcId, department);
  if (numbers.length === 0) {
    return { success: true, syncedCount: 0, message: 'No Quo phone numbers configured for this scope.' };
  }

  // Cache remote numbers and conversations per LLC to minimize API calls
  const llcRemoteCache: Record<number, any[]> = {};
  const llcConvCache: Record<number, any[]> = {};

  let liveSynced = 0;

  for (const num of numbers) {
    await yieldToEventLoop();
    const llcConfig = getQuoConfig(num.llc_id);
    const apiKey = llcConfig.apiKey;

    if (!apiKey) {
      continue;
    }

    try {
      // 1. If openphone_id is missing, auto-resolve it from Quo /phone-numbers
      let openphoneId = num.openphone_id;
      if (!openphoneId) {
        if (!llcRemoteCache[num.llc_id]) {
          const remoteRes = await fetch(`${QUO_API_BASE_URL}/phone-numbers`, {
            headers: { 'Authorization': apiKey, 'Quo-Api-Version': '2026-03-30' },
            signal: AbortSignal.timeout(QUO_FETCH_TIMEOUT_MS),
          });
          if (remoteRes.ok) {
            const rJson = await remoteRes.json();
            llcRemoteCache[num.llc_id] = rJson.data || rJson || [];
          } else {
            llcRemoteCache[num.llc_id] = [];
          }
        }

        const cleanDigits = num.phone_number.replace(/\D/g, '');
        const matched = llcRemoteCache[num.llc_id].find((rp: any) => {
          const rpDigits = (rp.number || rp.formattedNumber || '').replace(/\D/g, '');
          return rpDigits.includes(cleanDigits) || cleanDigits.includes(rpDigits);
        });

        if (matched) {
          openphoneId = matched.id;
          db.prepare('UPDATE quo_phone_numbers SET openphone_id = ? WHERE id = ?').run(openphoneId, num.id);
        }
      }

      if (!openphoneId) {
        console.warn(`Could not resolve Quo Phone ID for number: ${num.phone_number}`);
        continue;
      }

      // 2. Fetch conversations for this LLC with pagination if not already cached
      if (!llcConvCache[num.llc_id]) {
        const convList: any[] = [];
        let pageToken: string | null = null;
        let page = 0;
        const maxPages = 20;

        do {
          let url = `${QUO_API_BASE_URL}/conversations?limit=25`;
          if (pageToken) url += `&pageToken=${encodeURIComponent(pageToken)}`;

          const convRes = await fetch(url, {
            headers: { 'Authorization': apiKey, 'Quo-Api-Version': '2026-03-30' },
            signal: AbortSignal.timeout(QUO_FETCH_TIMEOUT_MS),
          });

          if (convRes.ok) {
            const cJson = await convRes.json();
            const data = cJson.data || [];
            convList.push(...data);
            pageToken = cJson.nextPageToken || null;
            page++;

            // Early exit optimization: Quo conversations are returned in descending order of lastActivityAt.
            // If the oldest item on this page is already older than minDate, older pages cannot contain activity for minDate.
            if (data.length > 0) {
              const lastItem = data[data.length - 1];
              if (lastItem.lastActivityAt) {
                const lastItemDate = toUtcMinus5DateStr(lastItem.lastActivityAt);
                if (lastItemDate < minDate) {
                  pageToken = null;
                  break;
                }
              }
            }
          } else {
            pageToken = null;
          }
        } while (pageToken && page < maxPages);

        llcConvCache[num.llc_id] = convList;
      }

      const allConvs = llcConvCache[num.llc_id];
      const matchedConvs = allConvs.filter((c: any) => c.phoneNumberId === openphoneId);

      // Initialize stats buckets for all requested dates
      const statsByDate: Record<string, { totalCalls: number; callsMissed: number; callDurationSeconds: number; messagesSent: number }> = {};
      for (const d of uniqueDates) {
        statsByDate[d] = { totalCalls: 0, callsMissed: 0, callDurationSeconds: 0, messagesSent: 0 };
      }

      // 3. For each active conversation on this line, fetch calls and messages
      for (const conv of matchedConvs) {
        // Skip conversations with no activity on or after minDate in US Time (UTC-5)
        if (conv.lastActivityAt) {
          const actDate = toUtcMinus5DateStr(conv.lastActivityAt);
          if (actDate < minDate) continue;
        }

        for (const participant of (conv.participants || [])) {
          if (!participant) continue;

          // Fetch calls and messages concurrently
          const [callsRes, msgsRes] = await Promise.all([
            fetch(
              `${QUO_API_BASE_URL}/calls?phoneNumberId=${openphoneId}&participants=${encodeURIComponent(participant)}`,
              {
                headers: { 'Authorization': apiKey, 'Quo-Api-Version': '2026-03-30' },
                signal: AbortSignal.timeout(QUO_FETCH_TIMEOUT_MS),
              }
            ),
            fetch(
              `${QUO_API_BASE_URL}/messages?phoneNumberId=${openphoneId}&participants=${encodeURIComponent(participant)}`,
              {
                headers: { 'Authorization': apiKey, 'Quo-Api-Version': '2026-03-30' },
                signal: AbortSignal.timeout(QUO_FETCH_TIMEOUT_MS),
              }
            ),
          ]);

          if (callsRes.ok) {
            const cData = await callsRes.json();
            const callList: any[] = cData.data || [];
            for (const call of callList) {
              if (!call.createdAt) continue;
              const callUsDate = toUtcMinus5DateStr(call.createdAt);
              if (statsByDate[callUsDate]) {
                statsByDate[callUsDate].totalCalls++;
                const isMissed = call.status === 'missed' || call.status === 'abandoned' || call.status === 'no-answer' || call.answered === false;
                if (isMissed) {
                  statsByDate[callUsDate].callsMissed++;
                }
                if (call.duration) {
                  statsByDate[callUsDate].callDurationSeconds += Number(call.duration);
                }
              }
            }
          }

          if (msgsRes.ok) {
            const mData = await msgsRes.json();
            const msgList: any[] = mData.data || [];
            for (const msg of msgList) {
              if (!msg.createdAt) continue;
              const msgUsDate = toUtcMinus5DateStr(msg.createdAt);
              if (statsByDate[msgUsDate] && msg.direction === 'outgoing') {
                statsByDate[msgUsDate].messagesSent++;
              }
            }
          }
        }
      }

      // 4. Upsert into daily stats for each target date
      for (const d of uniqueDates) {
        upsertQuoDailyStats(d, num.id, num.llc_id, statsByDate[d]);
      }

      liveSynced++;
    } catch (e) {
      console.error(`Error syncing Quo metrics for ${num.phone_number}:`, e);
    }
  }

  const dateSpanText = uniqueDates.length === 1 ? uniqueDates[0] : `${uniqueDates[0]} to ${uniqueDates[uniqueDates.length - 1]}`;

  return {
    success: true,
    syncedCount: liveSynced,
    message: liveSynced > 0 
      ? `Successfully synced ${liveSynced} active lines via Quo API for ${dateSpanText}.`
      : `No lines synced. Ensure Quo API keys are saved for your LLCs in Admin > Communications.`,
  };
}

/**
 * Handle real-time webhook event from Quo (OpenPhone)
 */
export function handleQuoWebhookEvent(event: any): { success: boolean; action: string } {
  const db = getDb();
  const eventType = event.type || event.event;
  const data = event.data || event;
  const today = new Date().toISOString().slice(0, 10);

  if (!eventType || !data) {
    return { success: false, action: 'ignored_invalid_payload' };
  }

  const openphoneId = data.phoneNumberId || data.phoneNumber?.id;
  const rawNumber = data.from || data.to || data.phoneNumber?.phoneNumber;

  // Find phone number in database
  let phoneRow: any = null;
  if (openphoneId) {
    phoneRow = db.prepare('SELECT id, llc_id FROM quo_phone_numbers WHERE openphone_id = ?').get(openphoneId);
  }
  if (!phoneRow && rawNumber) {
    phoneRow = db.prepare('SELECT id, llc_id FROM quo_phone_numbers WHERE phone_number LIKE ?').get(`%${rawNumber.slice(-10)}%`);
  }

  if (!phoneRow) {
    return { success: false, action: 'phone_number_not_mapped' };
  }

  // Ensure record exists for today
  db.prepare(`
    INSERT OR IGNORE INTO quo_daily_stats (date, phone_number_id, llc_id, total_calls, messages_sent, calls_missed, call_duration_seconds)
    VALUES (?, ?, ?, 0, 0, 0, 0)
  `).run(today, phoneRow.id, phoneRow.llc_id);

  if (eventType === 'call.completed') {
    const duration = Number(data.duration || 0);
    db.prepare(`
      UPDATE quo_daily_stats 
      SET total_calls = total_calls + 1, 
          call_duration_seconds = call_duration_seconds + ?,
          last_synced_at = datetime('now')
      WHERE date = ? AND phone_number_id = ?
    `).run(duration, today, phoneRow.id);
    return { success: true, action: 'recorded_completed_call' };
  }

  if (eventType === 'call.missed') {
    db.prepare(`
      UPDATE quo_daily_stats 
      SET total_calls = total_calls + 1, 
          calls_missed = calls_missed + 1,
          last_synced_at = datetime('now')
      WHERE date = ? AND phone_number_id = ?
    `).run(today, phoneRow.id);
    return { success: true, action: 'recorded_missed_call' };
  }

  if (eventType === 'message.received' || eventType === 'message.delivered') {
    if (data.direction === 'outgoing' || eventType === 'message.delivered') {
      db.prepare(`
        UPDATE quo_daily_stats 
        SET messages_sent = messages_sent + 1,
            last_synced_at = datetime('now')
        WHERE date = ? AND phone_number_id = ?
      `).run(today, phoneRow.id);
      return { success: true, action: 'recorded_outgoing_message' };
    }
  }

  return { success: true, action: `processed_${eventType}` };
}
