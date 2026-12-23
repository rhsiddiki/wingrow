import { fetchTeamsChatMessages, ingestTeamsMessage, getActiveTeamsChatId } from './azureTeams';
import { getDb, getSetting } from './db';

declare global {
  var __teamsAutoSyncTimer: NodeJS.Timeout | undefined;
  var __teamsAutoSyncRunning: boolean | undefined;
  var __teamsLastSyncTime: string | undefined;
  var __teamsLastSyncResult: {
    success: boolean;
    fetched: number;
    processed: number;
    error?: string;
  } | undefined;
}

/**
 * Runs a single pass of Microsoft Teams message synchronization.
 */
export async function runTeamsSyncOnce(): Promise<{
  success: boolean;
  fetched: number;
  processed: number;
  error?: string;
}> {
  if (global.__teamsAutoSyncRunning) {
    return { success: true, fetched: 0, processed: 0 };
  }

  global.__teamsAutoSyncRunning = true;
  try {
    const db = getDb();
    const chatId = getActiveTeamsChatId();
    if (!chatId) {
      const res = { success: false, fetched: 0, processed: 0, error: 'No teams_chat_id configured' };
      global.__teamsLastSyncResult = res;
      return res;
    }

    const rawGraphMessages = await fetchTeamsChatMessages(chatId);
    let processedCount = 0;

    for (const m of rawGraphMessages) {
      const content = m.body?.content || m.content || '';
      if (!content || m.messageType !== 'message') continue;

      const messageId = m.id ? String(m.id) : null;
      const lastModified = m.lastModifiedDateTime || m.createdDateTime || null;

      if (messageId) {
        const existingRow = db.prepare('SELECT message_id, last_modified FROM processed_teams_messages WHERE message_id = ?').get(messageId) as { message_id: string; last_modified?: string | null } | undefined;
        if (existingRow) {
          // If message was modified in Teams after initial processing, re-process the edit!
          if (!lastModified || existingRow.last_modified === lastModified) {
            continue;
          }
          console.log(`[Teams Auto-Sync] Message ${messageId} was edited in Teams (${existingRow.last_modified} -> ${lastModified}). Re-processing...`);
        }
      }

      const sender = m.from?.user?.displayName || m.from?.application?.displayName || 'Teams Member';
      const senderEmail = m.from?.user?.userPrincipalName || m.from?.user?.email || m.from?.user?.mail || '';

      // Skip messages from the bot itself
      const sLower = sender.toLowerCase();
      if (sLower.includes('wingrow') || sLower.includes('winops') || sLower.includes('winbdo') || sLower.includes('bot') || sLower.includes('automation') || sLower.includes('workflow') || sLower.includes('power automate')) {
        if (messageId) {
          db.prepare(`
            INSERT INTO processed_teams_messages (message_id, created_at, last_modified)
            VALUES (?, datetime('now'), ?)
            ON CONFLICT(message_id) DO UPDATE SET last_modified = excluded.last_modified
          `).run(messageId, lastModified);
        }
        continue;
      }

      await ingestTeamsMessage(sender, content, senderEmail, undefined, chatId);

      if (messageId) {
        db.prepare(`
          INSERT INTO processed_teams_messages (message_id, created_at, last_modified)
          VALUES (?, datetime('now'), ?)
          ON CONFLICT(message_id) DO UPDATE SET last_modified = excluded.last_modified
        `).run(messageId, lastModified);
      }
      processedCount++;
    }

    const result = {
      success: true,
      fetched: rawGraphMessages.length,
      processed: processedCount,
    };

    global.__teamsLastSyncTime = new Date().toISOString();
    global.__teamsLastSyncResult = result;

    if (processedCount > 0) {
      console.log(`[Teams Auto-Sync] Automatically processed ${processedCount} new message(s) from Microsoft Teams.`);
    }

    return result;
  } catch (err: any) {
    console.error('[Teams Auto-Sync] Error during background sync:', err.message);
    const result = {
      success: false,
      fetched: 0,
      processed: 0,
      error: err.message,
    };
    global.__teamsLastSyncResult = result;
    return result;
  } finally {
    global.__teamsAutoSyncRunning = false;
  }
}

/**
 * Starts the persistent background sync daemon (runs every 60s).
 */
export function startTeamsAutoSyncService(intervalMs = 60000) {
  if (global.__teamsAutoSyncTimer) {
    return; // Already initialized in this process
  }

  console.log(`[Teams Auto-Sync] Background daemon initialized (interval: ${intervalMs / 1000}s).`);

  // First sync runs 3 seconds after server boot to allow initialization
  setTimeout(() => {
    runTeamsSyncOnce().catch(err => console.error('[Teams Auto-Sync] Initial run error:', err));
  }, 3000);

  // Set persistent recurring interval
  global.__teamsAutoSyncTimer = setInterval(() => {
    runTeamsSyncOnce().catch(err => console.error('[Teams Auto-Sync] Recurring run error:', err));
  }, intervalMs);
}

export function getTeamsAutoSyncStatus() {
  return {
    active: Boolean(global.__teamsAutoSyncTimer),
    intervalSeconds: 60,
    lastSyncTime: global.__teamsLastSyncTime || null,
    lastSyncResult: global.__teamsLastSyncResult || null,
  };
}
