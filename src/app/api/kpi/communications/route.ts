import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser, isAdmin, resolveRequestDepartment } from '@/lib/auth';
import { 
  getDb, 
  getCroLlcs, 
  getQuoDailyStats, 
  getGmailDailyStats, 
  getQuoRangeStats,
  getGmailRangeStats,
  getDailyCommunicationTimeline,
  getQuoPhoneNumbers, 
  getGmailAccounts 
} from '@/lib/db';
import { formatDuration, formatHoursDecimal, getQuoConfig } from '@/lib/quo';
import { getGmailConfig } from '@/lib/gmail';
import { getPeriodDateRange, getUtcMinus5DateStr, formatUtcMinus5DateTime, PeriodType } from '@/lib/timezone';
import { getCommunicationSyncStatus } from '@/lib/communicationSyncService';

export async function GET(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  // BDO members do not have access to Communications
  if (user.role === 'BDO') {
    return NextResponse.json({ error: 'Forbidden: BDO members do not have access to Communications' }, { status: 403 });
  }

  const db = getDb();
  const { searchParams } = new URL(request.url);
  const llcFilter = searchParams.get('llc_id');
  const numberFilter = searchParams.get('phone_number_id');
  const periodParam = (searchParams.get('period') as PeriodType) || 'today';
  const customStart = searchParams.get('startDate') || searchParams.get('start_date') || undefined;
  const customEnd = searchParams.get('endDate') || searchParams.get('end_date') || undefined;
  const singleDate = searchParams.get('date');

  // Multi-department resolution
  const { targetDepartment, isAll } = resolveRequestDepartment(user, request);
  const departmentParam = searchParams.get('department');
  const activeDept = (departmentParam && departmentParam !== 'ALL')
    ? departmentParam
    : (isAll ? undefined : targetDepartment || undefined);

  // Compute date range in US Time (UTC - 5)
  let dateRange: { startDate: string; endDate: string; label: string };
  if (singleDate) {
    dateRange = { startDate: singleDate, endDate: singleDate, label: `Date (${singleDate})` };
  } else {
    dateRange = getPeriodDateRange(periodParam, customStart, customEnd);
  }

  const { startDate, endDate, label: periodLabel } = dateRange;
  const isRange = startDate !== endDate;

  // Determine LLC scope (strictly isolated by department)
  let permittedLlcIds: number[] = [];
  let userLlcs: { id: number; name: string; department?: string }[] = [];

  if (isAdmin(user.role)) {
    if (activeDept) {
      userLlcs = db.prepare('SELECT id, name, department FROM llcs WHERE department = ? ORDER BY name').all(activeDept) as any[];
    } else {
      userLlcs = db.prepare('SELECT id, name, department FROM llcs ORDER BY department, name').all() as any[];
    }
    if (llcFilter && llcFilter !== 'all') {
      permittedLlcIds = [Number(llcFilter)];
    } else {
      permittedLlcIds = userLlcs.map(l => l.id);
    }
  } else if (user.role === 'CRO') {
    // CRO sees only their assigned LLCs within the active department
    userLlcs = getCroLlcs(user.id, activeDept);
    if (userLlcs.length === 0) {
      // Fallback: Check if assigned via work order directly
      let fallbackQuery = `
        SELECT DISTINCT l.id, l.name, l.department 
        FROM work_orders wo 
        JOIN llcs l ON wo.llc_id = l.id 
        WHERE wo.assigned_cro_id = ?
      `;
      const fallbackParams: any[] = [user.id];
      if (activeDept) {
        fallbackQuery += ' AND l.department = ?';
        fallbackParams.push(activeDept);
      }
      userLlcs = db.prepare(fallbackQuery).all(...fallbackParams) as any[];
    }

    if (llcFilter && llcFilter !== 'all') {
      const selectedId = Number(llcFilter);
      if (userLlcs.some(l => l.id === selectedId)) {
        permittedLlcIds = [selectedId];
      } else {
        permittedLlcIds = userLlcs.map(l => l.id);
      }
    } else {
      permittedLlcIds = userLlcs.map(l => l.id);
    }
  } else {
    // Other roles (BDO, ACCOUNTS, etc.)
    if (activeDept) {
      userLlcs = db.prepare('SELECT id, name, department FROM llcs WHERE department = ? ORDER BY name').all(activeDept) as any[];
    } else {
      userLlcs = db.prepare('SELECT id, name, department FROM llcs ORDER BY department, name').all() as any[];
    }
    if (llcFilter && llcFilter !== 'all') {
      permittedLlcIds = [Number(llcFilter)];
    } else {
      permittedLlcIds = userLlcs.map(l => l.id);
    }
  }

  const phoneFilterId = numberFilter && numberFilter !== 'all' ? Number(numberFilter) : undefined;

  // 1. Fetch Quo Phone Numbers available to this user
  let allPermittedNumbers: any[] = [];
  let quoStats: any[] = [];
  let gmailStats: any[] = [];
  let timeline: any[] = [];

  if (permittedLlcIds.length > 0) {
    const placeholders = permittedLlcIds.map(() => '?').join(',');
    allPermittedNumbers = db.prepare(`
      SELECT qp.*, l.name as llc_name
      FROM quo_phone_numbers qp
      JOIN llcs l ON qp.llc_id = l.id
      WHERE qp.llc_id IN (${placeholders})
        AND qp.active = 1
      ORDER BY l.name, qp.phone_number
    `).all(...permittedLlcIds) as any[];

    if (!isRange) {
      // Single day
      quoStats = getQuoDailyStats(startDate, permittedLlcIds, phoneFilterId);
      gmailStats = getGmailDailyStats(startDate, permittedLlcIds);
    } else {
      // Date range aggregation (week, month, quarter, year, custom)
      quoStats = getQuoRangeStats(startDate, endDate, permittedLlcIds, phoneFilterId);
      gmailStats = getGmailRangeStats(startDate, endDate, permittedLlcIds);
    }

    // Historical timeline day-by-day in range
    timeline = getDailyCommunicationTimeline(startDate, endDate, permittedLlcIds);
  }

  // 2. Compute Quo Aggregates
  let quoTotalCalls = 0;
  let quoMessagesSent = 0;
  let quoCallsMissed = 0;
  let quoCallDurationSeconds = 0;

  for (const s of quoStats) {
    quoTotalCalls += Number(s.total_calls || 0);
    quoMessagesSent += Number(s.messages_sent || 0);
    quoCallsMissed += Number(s.calls_missed || 0);
    quoCallDurationSeconds += Number(s.call_duration_seconds || 0);
  }

  // 3. Compute Gmail Aggregates
  let gmailReceived = 0;
  let gmailSent = 0;
  let gmailReplied = 0;
  let gmailDrafted = 0;
  let gmailUnread = 0;

  for (const g of gmailStats) {
    gmailReceived += Number(g.received_count || 0);
    gmailSent += Number(g.sent_count || 0);
    gmailReplied += Number(g.replied_count || 0);
    gmailDrafted += Number(g.drafted_count || 0);
    gmailUnread += Number(g.unread_count || 0);
  }

  // Configuration health checks
  const quoConfig = getQuoConfig();
  const gmailConfig = getGmailConfig();

  const hasQuoKey = permittedLlcIds.some(id => {
    const acc = db.prepare('SELECT api_key FROM quo_accounts WHERE llc_id = ?').get(id) as { api_key: string | null } | undefined;
    return Boolean(acc?.api_key);
  }) || Boolean(quoConfig.apiKey);

  const hasGmailAccount = permittedLlcIds.some(id => {
    const acc = db.prepare('SELECT id, app_password FROM gmail_accounts WHERE llc_id = ? AND active = 1').get(id) as { id: number; app_password: string | null } | undefined;
    return Boolean(acc?.app_password);
  }) || Boolean(gmailConfig.clientId);

  return NextResponse.json({
    date: startDate,
    department: activeDept || 'ALL',
    period: periodParam,
    periodLabel,
    startDate,
    endDate,
    isRange,
    timeline,
    timezone: 'US (UTC - 5)',
    generatedAt: formatUtcMinus5DateTime(new Date()),
    syncStatus: getCommunicationSyncStatus(),
    llcs: userLlcs,
    phoneNumbers: allPermittedNumbers,
    quo: {
      totalCalls: quoTotalCalls,
      messagesSent: quoMessagesSent,
      callsMissed: quoCallsMissed,
      callDurationSeconds: quoCallDurationSeconds,
      callDurationFormatted: formatDuration(quoCallDurationSeconds),
      callHoursDecimal: formatHoursDecimal(quoCallDurationSeconds),
      statsByNumber: quoStats,
      isConfigured: hasQuoKey,
    },
    gmail: {
      receivedToday: gmailReceived,
      sentToday: gmailSent,
      repliedToday: gmailReplied,
      draftedToday: gmailDrafted,
      unreadToday: gmailUnread,
      statsByAccount: gmailStats,
      excludedKeywords: gmailConfig.excludedKeywords,
      isConfigured: hasGmailAccount,
    },
  });
}
