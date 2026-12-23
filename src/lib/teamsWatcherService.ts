import { getDb, getSetting, setSetting } from './db';
import { markSpamImportedByWoNumber } from './spamQueue';
import {
  fetchTeamsChatMessages,
  ingestTeamsMessage,
  getActiveTeamsChatId,
  splitTeamsMessageIntoWOBlocks,
  parseTeamsMessage,
  findMatchingEntity,
  findEntityInText,
  formatSenderWithEmail,
} from './azureTeams';

export type WatcherMissedItem = {
  wo_number: string;
  sender: string;
  senderEmail?: string;
  rawMessage: string;
  unmatchedClient?: string | null;
  unmatchedLlc?: string | null;
  createdAt: string;
  source: 'database' | 'graph_api';
  graphMessageId?: string;
};

export type WatcherResult = {
  timestamp: string;
  durationMs: number;
  success: boolean;
  messagesScanned: number;
  missedFound: number;
  recoveredCount: number;
  stillPendingCount: number;
  recoveredWorkOrders: Array<{
    wo_number: string;
    wo_id?: number;
    clientName?: string;
    llcName?: string;
    sender: string;
    source: string;
  }>;
  pendingItems: Array<{
    wo_number: string;
    sender: string;
    missingReason: string;
    missingClientName?: string | null;
    missingLlcName?: string | null;
    createdAt: string;
    rawSnippet: string;
  }>;
  error?: string;
};

declare global {
  var __teamsWatcherTimer: NodeJS.Timeout | undefined;
  var __teamsWatcherRunning: boolean | undefined;
  var __teamsWatcherLastRunTime: string | undefined;
  var __teamsWatcherLastResult: WatcherResult | undefined;
}

/**
 * Searches for all Teams chat messages from "that day" (today / past 24 hours)
 * that have not resulted in a created Work Order in WinGrow.
 * Covers both local rejected/uncreated messages and live Graph API chat messages.
 */
export async function findMissedTeamsMessagesToday(): Promise<WatcherMissedItem[]> {
  const db = getDb();
  const missedMap = new Map<string, WatcherMissedItem>();

  // 1. Scan database teams_messages from the past 24 hours (or today)
  try {
    const dbCandidates = db.prepare(`
      SELECT tm.id, tm.sender, tm.raw_message, tm.parsed_wo_number, tm.action_taken, tm.created_at
      FROM teams_messages tm
      WHERE (
        tm.created_at >= datetime('now', '-48 hours')
        OR date(tm.created_at) = date('now', '-5 hours')
      )
      AND tm.parsed_wo_number IS NOT NULL
      AND tm.parsed_wo_number != ''
      AND tm.sender NOT IN ('WinGrow Bot', 'WinOps Bot', 'WinBDO Bot')
      AND tm.parsed_wo_number NOT IN (SELECT wo_number FROM work_orders)
      ORDER BY tm.id DESC
    `).all() as any[];

    for (const row of dbCandidates) {
      const parsed = parseTeamsMessage(row.raw_message);
      const woNum = parsed.wo_number || row.parsed_wo_number;
      if (!woNum) continue;

      // Ensure this WO number doesn't exist in work_orders
      const exists = db.prepare('SELECT 1 FROM work_orders WHERE wo_number = ?').get(woNum);
      if (exists) continue;

      if (!missedMap.has(woNum)) {
        missedMap.set(woNum, {
          wo_number: woNum,
          sender: formatSenderWithEmail(row.sender),
          rawMessage: row.raw_message,
          unmatchedClient: parsed.clientName,
          unmatchedLlc: parsed.llcName,
          createdAt: row.created_at,
          source: 'database',
        });
      }
    }
  } catch (err: any) {
    console.error('[Teams Watcher] Error querying local teams_messages candidates:', err.message);
  }

  // 2. Scan live Microsoft Graph API messages from today if chat ID is configured
  try {
    const chatId = getActiveTeamsChatId();
    if (chatId) {
      const rawGraphMessages = await fetchTeamsChatMessages(chatId, 3);
      const scanWindow = Date.now() - 48 * 60 * 60 * 1000;

      for (const m of rawGraphMessages) {
        if (!m.createdDateTime) continue;
        const msgTime = new Date(m.createdDateTime).getTime();
        if (msgTime < scanWindow) continue; // Scan past 48 hours

        const content = m.body?.content || m.content || '';
        if (!content || m.messageType !== 'message') continue;

        const sender = m.from?.user?.displayName || m.from?.application?.displayName || 'Teams Member';
        const sLower = sender.toLowerCase();
        if (sLower.includes('wingrow') || sLower.includes('winops') || sLower.includes('winbdo') || sLower.includes('bot') || sLower.includes('automation') || sLower.includes('workflow')) {
          continue;
        }

        const senderEmail = m.from?.user?.userPrincipalName || m.from?.user?.email || m.from?.user?.mail || '';

        // Check if message has work order blocks
        const blocks = splitTeamsMessageIntoWOBlocks(content);
        for (const block of blocks) {
          const parsed = parseTeamsMessage(block);
          if (parsed.wo_number) {
            const woNum = parsed.wo_number;
            const exists = db.prepare('SELECT 1 FROM work_orders WHERE wo_number = ?').get(woNum);
            if (!exists) {
              const existingItem = missedMap.get(woNum);
              if (!existingItem) {
                missedMap.set(woNum, {
                  wo_number: woNum,
                  sender: senderEmail ? `${sender} (${senderEmail})` : sender,
                  senderEmail,
                  rawMessage: block,
                  unmatchedClient: parsed.clientName,
                  unmatchedLlc: parsed.llcName,
                  createdAt: m.createdDateTime,
                  source: 'graph_api',
                  graphMessageId: m.id ? String(m.id) : undefined,
                });
              } else {
                // If Graph API has an edited message or parsed client/llc that was missing in local DB, update it!
                const isFresherOrBetter = (!existingItem.unmatchedClient && parsed.clientName) ||
                                          (!existingItem.unmatchedLlc && parsed.llcName) ||
                                          (block !== existingItem.rawMessage);
                if (isFresherOrBetter) {
                  console.log(`[Teams Watcher] Found updated live Teams message for ${woNum} (client: "${parsed.clientName}", llc: "${parsed.llcName}"). Updating missedMap.`);
                  missedMap.set(woNum, {
                    ...existingItem,
                    rawMessage: block,
                    unmatchedClient: parsed.clientName || existingItem.unmatchedClient,
                    unmatchedLlc: parsed.llcName || existingItem.unmatchedLlc,
                    source: 'graph_api',
                    graphMessageId: m.id ? String(m.id) : undefined,
                  });
                  // Also update local teams_messages table so it reflects the edited content
                  try {
                    db.prepare('UPDATE teams_messages SET raw_message = ? WHERE parsed_wo_number = ?').run(block, woNum);
                  } catch {}
                }
              }
            }
          }
        }
      }
    }
  } catch (err: any) {
    console.warn('[Teams Watcher] Graph API scan notice (falling back to database messages):', err.message);
  }

  return Array.from(missedMap.values());
}

/**
 * Runs a single pass of the Teams Automatic Watcher.
 * Checks all missed messages from today:
 * If the missing Client (or LLC) has now been created in the system,
 * the watcher creates the Work Order, updates records, and notifies Teams.
 */
export async function runTeamsWatcherOnce(options?: { forceAll?: boolean; manual?: boolean }): Promise<WatcherResult> {
  if (global.__teamsWatcherRunning) {
    return (
      global.__teamsWatcherLastResult || {
        timestamp: new Date().toISOString(),
        durationMs: 0,
        success: true,
        messagesScanned: 0,
        missedFound: 0,
        recoveredCount: 0,
        stillPendingCount: 0,
        recoveredWorkOrders: [],
        pendingItems: [],
        error: 'Teams Watcher is currently running.',
      }
    );
  }

  global.__teamsWatcherRunning = true;
  const startTime = Date.now();
  const db = getDb();

  try {
    const existingClients = db.prepare(
      "SELECT id, name, COALESCE(active, 1) as active FROM clients WHERE department = 'PRESERVATION' OR department IS NULL"
    ).all() as { id: number; name: string; active: number }[];
    const existingLlcs = db.prepare(
      "SELECT id, name, COALESCE(active, 1) as active FROM llcs WHERE department = 'PRESERVATION' OR department IS NULL"
    ).all() as { id: number; name: string; active: number }[];

    const missedItems = await findMissedTeamsMessagesToday();
    let recoveredCount = 0;
    let stillPendingCount = 0;
    const recoveredWorkOrders: WatcherResult['recoveredWorkOrders'] = [];
    const pendingItems: WatcherResult['pendingItems'] = [];

    for (const item of missedItems) {
      // Re-verify if WO was already created in this pass or prior
      const already = db.prepare('SELECT id FROM work_orders WHERE wo_number = ?').get(item.wo_number) as { id: number } | undefined;
      if (already) {
        continue;
      }

      const parsed = parseTeamsMessage(item.rawMessage);

      // Check if client now matches any registered client
      let matchedClient = parsed.clientName
        ? findMatchingEntity(parsed.clientName, existingClients)
        : findEntityInText(parsed.cleanText, existingClients);

      // Check if LLC now matches any registered LLC
      let matchedLlc = parsed.llcName
        ? findMatchingEntity(parsed.llcName, existingLlcs)
        : findEntityInText(parsed.cleanText, existingLlcs);

      // Fallback: If LLC not resolved yet, infer from sender CRO's assigned Preservation LLC
      if (!matchedLlc) {
        const { findUserBySender } = await import('./azureTeams');
        const userMatch = findUserBySender(item.sender, item.senderEmail, parsed.cleanText);
        if (userMatch?.user?.id) {
          const assignedLlcs = db.prepare(`
            SELECT l.id, l.name, COALESCE(l.active, 1) as active
            FROM llc_cro_assignments lca
            JOIN llcs l ON lca.llc_id = l.id
            WHERE lca.cro_id = ? AND (l.department = 'PRESERVATION' OR l.department IS NULL)
          `).all(userMatch.user.id) as { id: number; name: string; active: number }[];

          if (assignedLlcs.length >= 1) {
            matchedLlc = assignedLlcs.find(l => l.active === 1) || assignedLlcs[0];
          }
        }
      }

      if (matchedClient && matchedLlc) {
        if (matchedClient.active === 0 || matchedLlc.active === 0) {
          stillPendingCount++;
          const blockedParts: string[] = [];
          if (matchedClient.active === 0) blockedParts.push(`Client "${matchedClient.name}" is deactivated`);
          if (matchedLlc.active === 0) blockedParts.push(`LLC "${matchedLlc.name}" is deactivated`);
          pendingItems.push({
            wo_number: item.wo_number,
            sender: formatSenderWithEmail(item.sender, item.senderEmail),
            missingReason: `${blockedParts.join(' & ')} (blocked from auto-import)`,
            missingClientName: null,
            missingLlcName: null,
            createdAt: item.createdAt,
            rawSnippet: item.rawMessage.slice(0, 150),
          });
          continue;
        }
        // SUCCESS: The previously missing Client / LLC is now present and active in the system!
        console.log(`[Teams Watcher] Missed WO ${item.wo_number} now has active Client "${matchedClient.name}" and LLC "${matchedLlc.name}". Creating Work Order...`);

        const ingestRes = await ingestTeamsMessage(
          item.sender,
          item.rawMessage,
          item.senderEmail,
          undefined,
          undefined,
          { isWatcherRetry: true, skipErrorNotification: true }
        );

        if (ingestRes.success || (ingestRes as any).wo_id) {
          recoveredCount++;
          if ((ingestRes as any).wo_id) {
            markSpamImportedByWoNumber(db, item.wo_number, Number((ingestRes as any).wo_id), null);
          }
          recoveredWorkOrders.push({
            wo_number: item.wo_number,
            wo_id: (ingestRes as any).wo_id,
            clientName: matchedClient.name,
            llcName: matchedLlc.name,
            sender: item.sender,
            source: item.source,
          });

          // Mark previous rejected record in teams_messages as recovered
          const parentMatch = item.wo_number.match(/^(.+?)[-_](?:[cC])?(\d+)$/);
          const baseWo = parentMatch ? parentMatch[1].trim() : item.wo_number;
          db.prepare("UPDATE teams_messages SET action_taken = 'recovered' WHERE (parsed_wo_number = ? OR parsed_wo_number = ?) AND action_taken = 'rejected'").run(item.wo_number, baseWo);

          if (item.graphMessageId) {
            db.prepare('INSERT OR IGNORE INTO processed_teams_messages (message_id) VALUES (?)').run(item.graphMessageId);
          }
        } else {
          stillPendingCount++;
          pendingItems.push({
            wo_number: item.wo_number,
            sender: formatSenderWithEmail(item.sender, item.senderEmail),
            missingReason: (ingestRes as any).error || (ingestRes as any).message || 'Ingestion returned error',
            missingClientName: (ingestRes as any).unmatchedClient || null,
            missingLlcName: (ingestRes as any).unmatchedLlc || null,
            createdAt: item.createdAt,
            rawSnippet: item.rawMessage.slice(0, 150),
          });
        }
      } else {
        // STILL MISSING: Either Client or LLC is not yet registered in WinGrow
        stillPendingCount++;
        let reason = '';
        if (!matchedClient && !matchedLlc) {
          reason = `Client "${parsed.clientName || 'unknown'}" and LLC "${parsed.llcName || 'unknown'}" need to be created in system`;
        } else if (!matchedClient) {
          reason = `Client "${parsed.clientName || 'unknown'}" needs to be created in system`;
        } else {
          reason = `LLC "${parsed.llcName || 'unknown'}" needs to be created in system`;
        }

        pendingItems.push({
          wo_number: item.wo_number,
          sender: item.sender,
          missingReason: reason,
          missingClientName: !matchedClient ? (parsed.clientName || 'Unspecified') : null,
          missingLlcName: !matchedLlc ? (parsed.llcName || 'Unspecified') : null,
          createdAt: item.createdAt,
          rawSnippet: item.rawMessage.slice(0, 150),
        });
      }
    }

    const durationMs = Date.now() - startTime;
    const result: WatcherResult = {
      timestamp: new Date().toISOString(),
      durationMs,
      success: true,
      messagesScanned: missedItems.length,
      missedFound: missedItems.length,
      recoveredCount,
      stillPendingCount,
      recoveredWorkOrders,
      pendingItems,
    };

    global.__teamsWatcherLastRunTime = result.timestamp;
    global.__teamsWatcherLastResult = result;

    setSetting('teams_watcher_last_run', result.timestamp);
    setSetting('teams_watcher_last_result', JSON.stringify(result));

    if (recoveredCount > 0) {
      console.log(`[Teams Watcher] 🎉 Watcher recovered and created ${recoveredCount} missed work order(s)!`);
    } else {
      console.log(`[Teams Watcher] Check completed in ${durationMs}ms: ${missedItems.length} candidate(s), ${stillPendingCount} still pending.`);
    }

    return result;
  } catch (err: any) {
    console.error('[Teams Watcher] Error during watcher check:', err.message);
    const durationMs = Date.now() - startTime;
    const result: WatcherResult = {
      timestamp: new Date().toISOString(),
      durationMs,
      success: false,
      messagesScanned: 0,
      missedFound: 0,
      recoveredCount: 0,
      stillPendingCount: 0,
      recoveredWorkOrders: [],
      pendingItems: [],
      error: err.message,
    };
    global.__teamsWatcherLastRunTime = result.timestamp;
    global.__teamsWatcherLastResult = result;
    return result;
  } finally {
    global.__teamsWatcherRunning = false;
  }
}

/**
 * Starts the persistent background watcher daemon.
 * Runs every 15-20 minutes (default 15 minutes = 900,000ms).
 */
export function startTeamsWatcherService(intervalMs?: number) {
  if (global.__teamsWatcherTimer) {
    return; // Already initialized
  }

  const enabled = getSetting('teams_watcher_enabled', 'true') !== 'false';
  if (!enabled) {
    console.log('[Teams Watcher] Watcher daemon is disabled in system settings.');
    return;
  }

  const configuredMinutes = Number(getSetting('teams_watcher_interval_minutes', '15')) || 15;
  const actualIntervalMs = intervalMs || configuredMinutes * 60 * 1000;

  console.log(`[Teams Watcher] Background daemon initialized (interval: ${configuredMinutes}m / ${actualIntervalMs / 1000}s).`);

  // First run 10 seconds after server boot to allow full DB initialization
  setTimeout(() => {
    runTeamsWatcherOnce().catch(err => console.error('[Teams Watcher] Initial run error:', err));
  }, 10000);

  // Set recurring interval
  global.__teamsWatcherTimer = setInterval(() => {
    runTeamsWatcherOnce().catch(err => console.error('[Teams Watcher] Recurring run error:', err));
  }, actualIntervalMs);
}

/**
 * Restarts the watcher daemon with a new interval in minutes (e.g. 15 or 20).
 */
export function restartTeamsWatcherService(intervalMinutes: number) {
  if (global.__teamsWatcherTimer) {
    clearInterval(global.__teamsWatcherTimer);
    global.__teamsWatcherTimer = undefined;
  }
  setSetting('teams_watcher_interval_minutes', String(intervalMinutes));
  setSetting('teams_watcher_enabled', 'true');
  startTeamsWatcherService(intervalMinutes * 60 * 1000);
}

/**
 * Stops the watcher daemon.
 */
export function stopTeamsWatcherService() {
  if (global.__teamsWatcherTimer) {
    clearInterval(global.__teamsWatcherTimer);
    global.__teamsWatcherTimer = undefined;
  }
  setSetting('teams_watcher_enabled', 'false');
  console.log('[Teams Watcher] Daemon stopped.');
}

/**
 * Asynchronously triggers an immediate watcher pass without blocking caller.
 * Ideal for invoking right when a Client or LLC is created in WinGrow.
 */
export function triggerTeamsWatcherCheck() {
  setImmediate(() => {
    runTeamsWatcherOnce().catch(err => console.error('[Teams Watcher] Triggered run error:', err));
  });
}

/**
 * Returns the current health and status of the Automatic Teams Watcher.
 */
export function getTeamsWatcherStatus() {
  const configuredMinutes = Number(getSetting('teams_watcher_interval_minutes', '15')) || 15;
  const enabled = getSetting('teams_watcher_enabled', 'true') !== 'false';

  let lastSavedResult: WatcherResult | null = null;
  try {
    const raw = getSetting('teams_watcher_last_result', '');
    if (raw) {
      lastSavedResult = JSON.parse(raw);
    }
  } catch {}

  return {
    active: Boolean(global.__teamsWatcherTimer) && enabled,
    enabled,
    intervalMinutes: configuredMinutes,
    lastRunTime: global.__teamsWatcherLastRunTime || getSetting('teams_watcher_last_run', '') || null,
    lastResult: global.__teamsWatcherLastResult || lastSavedResult,
  };
}
