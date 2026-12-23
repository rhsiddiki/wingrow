import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser, isHod } from '@/lib/auth';
import { setSetting } from '@/lib/db';
import {
  getRdPpwAutomationConfig,
  getPpwAutomationLogs,
  getPpwQueueStatus,
  processPpwQueue,
  testPpwAutomationEndpoint,
} from '@/lib/ppwAutomationService';

const RD_DEPT = 'RESIDENTIAL_DEVELOPMENT';

function canManageRdPpwWebhook(user: { role?: string; department?: string | null }): boolean {
  if (!isHod(user.role || '')) return false;
  if (user.role === 'SUPER_ADMIN') return true;
  const dept = (user.department || 'PRESERVATION').toUpperCase();
  return dept === RD_DEPT || dept === 'ALL';
}

export async function GET(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!canManageRdPpwWebhook(user)) {
    return NextResponse.json(
      { error: 'Forbidden: Only the Residential Development HOD or Super Admin can access this webhook configuration.' },
      { status: 403 }
    );
  }

  const config = getRdPpwAutomationConfig();
  const queueStatus = getPpwQueueStatus(RD_DEPT);
  const logs = getPpwAutomationLogs(40, RD_DEPT);

  return NextResponse.json({
    enabled: config.enabled,
    webhookUrl: config.webhookUrl,
    apiKey: config.apiKey,
    queueStatus,
    logs,
  });
}

export async function POST(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!canManageRdPpwWebhook(user)) {
    return NextResponse.json(
      { error: 'Forbidden: Only the Residential Development HOD or Super Admin can manage this webhook configuration.' },
      { status: 403 }
    );
  }

  let body: any = {};
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body' }, { status: 400 });
  }

  const action = body?.action || 'save';

  if (action === 'generate_key') {
    const apiKey = `wingrow_rd_ppw_${crypto.randomBytes(24).toString('hex')}`;
    return NextResponse.json({ success: true, apiKey });
  }

  if (action === 'process_queue') {
    const queueResult = await processPpwQueue(RD_DEPT);
    const queueStatus = getPpwQueueStatus(RD_DEPT);
    const logs = getPpwAutomationLogs(40, RD_DEPT);
    return NextResponse.json({
      success: true,
      queueResult,
      queueStatus,
      logs,
    });
  }

  if (action === 'test') {
    const url = (typeof body.url === 'string' ? body.url.trim() : '') || getRdPpwAutomationConfig().webhookUrl;
    if (!url) {
      return NextResponse.json({ success: false, error: 'Endpoint URL is required for testing.' }, { status: 400 });
    }
    if (!/^https?:\/\/.+/i.test(url)) {
      return NextResponse.json({ success: false, error: 'Endpoint URL must start with http:// or https://' }, { status: 400 });
    }
    const apiKeyOverride = typeof body.apiKey === 'string' ? body.apiKey.trim() : undefined;
    const result = await testPpwAutomationEndpoint(
      url,
      'Residential LLC',
      'RD-TEST-9999',
      apiKeyOverride,
      RD_DEPT
    );
    return NextResponse.json(result);
  }

  // Save configuration (default / action === 'save')
  const webhookUrl = typeof body.webhookUrl === 'string' ? body.webhookUrl.trim() : '';
  const apiKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
  const enabled = Boolean(body.enabled);

  if (webhookUrl && !/^https?:\/\/.+/i.test(webhookUrl)) {
    return NextResponse.json(
      { error: 'Webhook URL must start with http:// or https://' },
      { status: 400 }
    );
  }

  setSetting('rd_ppw_automation_enabled', enabled ? '1' : '0');
  setSetting('rd_ppw_automation_webhook_url', webhookUrl);
  setSetting('rd_ppw_automation_api_key', apiKey);

  const updated = getRdPpwAutomationConfig();
  return NextResponse.json({
    success: true,
    enabled: updated.enabled,
    webhookUrl: updated.webhookUrl,
    apiKey: updated.apiKey,
    queueStatus: getPpwQueueStatus(RD_DEPT),
  });
}
