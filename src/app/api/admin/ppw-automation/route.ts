import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser, isAdmin } from '@/lib/auth';
import { getDb, getSetting, setSetting } from '@/lib/db';
import {
  testPpwAutomationEndpoint,
  getPpwAutomationLogs,
  getPpwQueueStatus,
  processPpwQueue,
} from '@/lib/ppwAutomationService';

export async function GET(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user || !isAdmin(user.role)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const db = getDb();
  const globalWebhookUrl = getSetting('ppw_automation_webhook_url', '');
  const globalApiKey = getSetting('ppw_automation_api_key', '');

  const llcs = db.prepare(`
    SELECT id, name, department, ppw_automation_enabled, ppw_webhook_url, ppw_api_key
    FROM llcs
    ORDER BY department, name
  `).all();

  const logs = getPpwAutomationLogs(25);
  const queueStatus = getPpwQueueStatus();

  return NextResponse.json({
    globalWebhookUrl,
    globalApiKey,
    llcs,
    logs,
    queueStatus,
  });
}

export async function POST(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user || !isAdmin(user.role)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const body = await request.json();

  // Manual queue drain action
  if (body.action === 'process_queue') {
    const queueResult = await processPpwQueue();
    const queueStatus = getPpwQueueStatus();
    return NextResponse.json({
      success: true,
      queueResult,
      queueStatus,
    });
  }

  // Test action
  if (body.action === 'test') {
    const url = body.url?.trim() || getSetting('ppw_automation_webhook_url', '');
    if (!url) {
      return NextResponse.json({ error: 'Endpoint URL is required for testing' }, { status: 400 });
    }
    const result = await testPpwAutomationEndpoint(url, body.llcName, body.woNumber, body.apiKey);
    return NextResponse.json(result);
  }

  // Update global settings
  if (body.globalWebhookUrl !== undefined) {
    setSetting('ppw_automation_webhook_url', body.globalWebhookUrl.trim());
  }
  if (body.globalApiKey !== undefined) {
    setSetting('ppw_automation_api_key', body.globalApiKey.trim());
  }

  return NextResponse.json({
    success: true,
    globalWebhookUrl: getSetting('ppw_automation_webhook_url', ''),
    globalApiKey: getSetting('ppw_automation_api_key', ''),
  });
}
