import { NextRequest, NextResponse } from 'next/server';
import { sendTeamsChatMessage, testAzureConnection } from '@/lib/azureTeams';
import { getSetting, setSetting } from '@/lib/db';
import { getAuthUser, isAdmin } from '@/lib/auth';
import { formatUtcMinus5DateTime } from '@/lib/timezone';

export async function GET() {
  const user = await getAuthUser();
  if (!user || !isAdmin(user.role)) {
    return NextResponse.json({ error: 'Forbidden: HOD and Manager only' }, { status: 403 });
  }

  const connection = await testAzureConnection();
  const configuredChatId = getSetting('teams_chat_id', '') || process.env.TEAMS_GROUP_CHAT_ID || '';
  const configuredWebhookUrl = getSetting('teams_webhook_url', '') || process.env.TEAMS_WEBHOOK_URL || '';

  return NextResponse.json({
    configuredChatId,
    configuredWebhookUrl: configuredWebhookUrl ? (configuredWebhookUrl.substring(0, 35) + '...') : '',
    hasWebhook: !!configuredWebhookUrl,
    canSendViaGraph: connection.canSendViaGraph,
    outgoingReady: connection.outgoingReady,
  });
}

export async function POST(request: NextRequest) {
  const user = await getAuthUser();
  if (!user || !isAdmin(user.role)) {
    return NextResponse.json({ error: 'Forbidden: HOD and Manager only' }, { status: 403 });
  }

  try {
    const body = await request.json();
    const message = body.message || `🔔 Test ping from WinGrow Bot at ${formatUtcMinus5DateTime(new Date(), { shortTz: true })}! Teams integration is working properly.`;
    const targetChatId = body.chatId || getSetting('teams_chat_id', '') || process.env.TEAMS_GROUP_CHAT_ID || '';

    if (body.webhookUrl !== undefined) {
      setSetting('teams_webhook_url', body.webhookUrl.trim());
    }

    const result = await sendTeamsChatMessage(targetChatId, message);

    return NextResponse.json({
      success: result.success,
      method: result.method,
      error: result.error,
      targetChatId,
    });
  } catch (error: any) {
    console.error('Test send to Teams error:', error);
    return NextResponse.json({
      success: false,
      error: error.message || 'Failed to send test message',
    }, { status: 500 });
  }
}
