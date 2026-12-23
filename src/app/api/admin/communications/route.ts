import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser, isAdmin, resolveRequestDepartment } from '@/lib/auth';
import { 
  getDb, 
  getQuoAccounts,
  saveQuoAccount,
  getQuoPhoneNumbers, 
  saveQuoPhoneNumber, 
  deleteQuoPhoneNumber, 
  getGmailAccounts, 
  saveGmailAccount, 
  deleteGmailAccount 
} from '@/lib/db';
import { getQuoConfig, fetchRemoteQuoPhoneNumbers, importRemoteQuoPhoneNumbers } from '@/lib/quo';
import { getGmailConfig, fetchGmailStatsViaImap } from '@/lib/gmail';
import { getCommunicationSyncStatus } from '@/lib/communicationSyncService';

export async function GET(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user || !isAdmin(user.role)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const departmentParam = searchParams.get('department');
  const { targetDepartment, isAll } = resolveRequestDepartment(user, request);
  const activeDept = (departmentParam && departmentParam !== 'ALL')
    ? departmentParam
    : (isAll ? undefined : targetDepartment || undefined);

  const db = getDb();
  let llcsQuery = 'SELECT id, name, department FROM llcs';
  const params: any[] = [];
  if (activeDept) {
    llcsQuery += ' WHERE department = ?';
    params.push(activeDept);
  }
  llcsQuery += ' ORDER BY department, name';
  const llcs = db.prepare(llcsQuery).all(...params);

  const quoAccounts = getQuoAccounts(activeDept);
  const quoNumbers = getQuoPhoneNumbers(undefined, activeDept);
  const gmailAccounts = getGmailAccounts(undefined, activeDept);
  const quoConfig = getQuoConfig();
  const gmailConfig = getGmailConfig();

  return NextResponse.json({
    department: activeDept || 'ALL',
    llcs,
    quoAccounts,
    quoNumbers,
    gmailAccounts,
    syncStatus: getCommunicationSyncStatus(),
    settings: {
      quoApiKey: quoConfig.apiKey,
      quoWebhookSecret: quoConfig.webhookSecret,
      gmailClientId: gmailConfig.clientId,
      gmailClientSecret: gmailConfig.clientSecret,
      gmailExcludedKeywords: gmailConfig.excludedKeywords,
    },
  });
}

export async function POST(request: NextRequest) {
  const user = await getAuthUser();
  if (!user || !isAdmin(user.role)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const db = getDb();
  const body = await request.json();
  const { action } = body;

  try {
    if (action === 'save_settings') {
      const { quoApiKey, quoWebhookSecret, gmailClientId, gmailClientSecret, gmailExcludedKeywords } = body;
      
      const insSetting = db.prepare(`
        INSERT INTO system_settings (key, value, updated_at) 
        VALUES (?, ?, datetime('now'))
        ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')
      `);

      if (quoApiKey !== undefined) insSetting.run('quo_api_key', quoApiKey.trim());
      if (quoWebhookSecret !== undefined) insSetting.run('quo_webhook_secret', quoWebhookSecret.trim());
      if (gmailClientId !== undefined) insSetting.run('gmail_client_id', gmailClientId.trim());
      if (gmailClientSecret !== undefined) insSetting.run('gmail_client_secret', gmailClientSecret.trim());
      if (gmailExcludedKeywords !== undefined) insSetting.run('gmail_excluded_keywords', gmailExcludedKeywords.trim());

      return NextResponse.json({ success: true, message: 'Settings saved successfully' });
    }

    if (action === 'save_quo_account') {
      const { llc_id, api_key, webhook_secret, account_name, active } = body;
      if (!llc_id) {
        return NextResponse.json({ error: 'LLC is required' }, { status: 400 });
      }
      saveQuoAccount({ llc_id: Number(llc_id), api_key, webhook_secret, account_name, active });
      if (api_key && api_key.trim()) {
        try {
          await importRemoteQuoPhoneNumbers(Number(llc_id));
        } catch (err: any) {
          console.warn('Auto import numbers error:', err?.message || err);
        }
      }
      return NextResponse.json({ success: true, message: 'Quo account updated and phone numbers imported' });
    }

    if (action === 'test_quo_connection') {
      const { llc_id, api_key } = body;
      const res = await fetchRemoteQuoPhoneNumbers(api_key || Number(llc_id));
      return NextResponse.json(res);
    }

    if (action === 'import_quo_numbers') {
      const { llc_id } = body;
      if (!llc_id) {
        return NextResponse.json({ error: 'LLC is required' }, { status: 400 });
      }
      const res = await importRemoteQuoPhoneNumbers(Number(llc_id));
      return NextResponse.json(res);
    }

    if (action === 'test_gmail_connection') {
      const { email_address, app_password } = body;
      if (!email_address || !app_password) {
        return NextResponse.json({ success: false, error: 'Email and Google App Password are required' });
      }
      const today = new Date().toISOString().slice(0, 10);
      const stats = await fetchGmailStatsViaImap(email_address.trim(), app_password.trim(), today);
      return NextResponse.json({ success: true, stats });
    }

    if (action === 'save_phone_number') {
      const { id, llc_id, phone_number, label, openphone_id, active } = body;
      if (!llc_id || !phone_number) {
        return NextResponse.json({ error: 'LLC and phone number are required' }, { status: 400 });
      }
      const savedId = saveQuoPhoneNumber({ id, llc_id, phone_number, label, openphone_id, active });
      return NextResponse.json({ success: true, id: savedId });
    }

    if (action === 'save_gmail_account') {
      const { id, llc_id, email_address, label, app_password, active } = body;
      if (!llc_id || !email_address) {
        return NextResponse.json({ error: 'LLC and email address are required' }, { status: 400 });
      }
      const savedId = saveGmailAccount({ id, llc_id, email_address, label, app_password, active });
      return NextResponse.json({ success: true, id: savedId });
    }

    return NextResponse.json({ error: 'Invalid action' }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Operation failed' }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  const user = await getAuthUser();
  if (!user || !isAdmin(user.role)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const type = searchParams.get('type');
  const id = Number(searchParams.get('id'));

  if (!id) return NextResponse.json({ error: 'ID is required' }, { status: 400 });

  if (type === 'phone_number') {
    deleteQuoPhoneNumber(id);
    return NextResponse.json({ success: true });
  }

  if (type === 'gmail_account') {
    deleteGmailAccount(id);
    return NextResponse.json({ success: true });
  }

  return NextResponse.json({ error: 'Invalid delete type' }, { status: 400 });
}
