import { NextRequest, NextResponse } from 'next/server';
import { testAzureConnection, fetchTeamsChatMessages, fetchTeamsChannelMessages, ingestTeamsMessage, getAzureGraphToken, extractThreadId, getActiveTeamsChatId } from '@/lib/azureTeams';
import { getDb, getSetting, setSetting } from '@/lib/db';
import { getAuthUser, isAdmin } from '@/lib/auth';

export async function GET() {
  const user = await getAuthUser();
  if (!user || !isAdmin(user.role)) {
    return NextResponse.json({ error: 'Forbidden: HOD and Manager only' }, { status: 403 });
  }

  const connection = await testAzureConnection();
  const targetGroupName = getSetting('teams_group_name', 'WO# Import group');
  const savedChatId = getActiveTeamsChatId();
  const webhookUrl = getSetting('teams_webhook_url', '') || process.env.TEAMS_WEBHOOK_URL || '';

  let teams: any[] = [];
  if (connection.connected) {
    try {
      const token = await getAzureGraphToken();
      const res = await fetch('https://graph.microsoft.com/v1.0/teams', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const d = await res.json();
        teams = (d.value || []).map((t: any) => ({
          id: t.id,
          name: t.displayName,
          description: t.description,
        }));
      }
    } catch (e) {
      console.error('Failed to list teams:', e);
    }
  }

  const { getTeamsAutoSyncStatus } = await import('@/lib/teamsSyncService');
  const autoSync = getTeamsAutoSyncStatus();

  return NextResponse.json({
    connection,
    targetGroupName,
    savedChatId,
    webhookUrl,
    outgoingReady: connection.outgoingReady,
    canSendViaGraph: connection.canSendViaGraph,
    teams,
    autoSync,
  });
}

export async function POST(request: NextRequest) {
  const user = await getAuthUser();
  if (!user || !isAdmin(user.role)) {
    return NextResponse.json({ error: 'Forbidden: HOD and Manager only' }, { status: 403 });
  }

  try {
    const body = await request.json();
    const { chatId, teamId, channelId, webhookUrl, onlySaveSettings } = body;

    if (webhookUrl !== undefined) {
      setSetting('teams_webhook_url', webhookUrl.trim());
    }

    if (chatId && onlySaveSettings) {
      const cleanId = extractThreadId(chatId);
      setSetting('teams_chat_id', cleanId);
    }

    if (onlySaveSettings) {
      return NextResponse.json({
        success: true,
        message: 'Teams settings updated successfully.',
      });
    }

    if (!chatId && (!teamId || !channelId)) {
      return NextResponse.json({
        error: 'Either chatId or both teamId and channelId must be provided',
      }, { status: 400 });
    }

    let rawGraphMessages: any[] = [];

    if (chatId) {
      rawGraphMessages = await fetchTeamsChatMessages(chatId);
    } else {
      rawGraphMessages = await fetchTeamsChannelMessages(teamId, channelId);
    }

    const db = getDb();
    const processedResults: any[] = [];

    for (const m of rawGraphMessages) {
      const content = m.body?.content || m.content || '';
      if (!content || m.messageType !== 'message') continue;

      const messageId = m.id ? String(m.id) : null;
      if (messageId) {
        const already = db.prepare('SELECT 1 FROM processed_teams_messages WHERE message_id = ?').get(messageId);
        if (already) {
          continue; // Skip message that was already ingested
        }
      }

      const sender = m.from?.user?.displayName || m.from?.application?.displayName || 'Teams Member';
      const senderEmail = m.from?.user?.userPrincipalName || m.from?.user?.email || m.from?.user?.mail || '';

      // Skip messages from the bot itself
      const sLower = sender.toLowerCase();
      if (sLower.includes('wingrow') || sLower.includes('winops') || sLower.includes('winbdo') || sLower.includes('bot') || sLower.includes('automation') || sLower.includes('workflow') || sLower.includes('power automate')) {
        if (messageId) {
          db.prepare('INSERT OR IGNORE INTO processed_teams_messages (message_id) VALUES (?)').run(messageId);
        }
        continue;
      }

      const result = await ingestTeamsMessage(sender, content, senderEmail, undefined, chatId);

      if (messageId) {
        db.prepare('INSERT OR IGNORE INTO processed_teams_messages (message_id) VALUES (?)').run(messageId);
      }

      processedResults.push({
        id: m.id,
        createdDateTime: m.createdDateTime,
        sender,
        result,
      });
    }

    return NextResponse.json({
      success: true,
      fetchedCount: rawGraphMessages.length,
      processedCount: processedResults.length,
      results: processedResults,
    });
  } catch (error: any) {
    console.error('Azure sync error:', error);
    return NextResponse.json({
      success: false,
      error: error.message || 'Sync failed',
    }, { status: 500 });
  }
}
