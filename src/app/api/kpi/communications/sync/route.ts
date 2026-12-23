import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser, resolveRequestDepartment } from '@/lib/auth';
import { getUtcMinus5DateStr, formatUtcMinus5DateTime } from '@/lib/timezone';
import { getCommunicationSyncStatus, runCommunicationSyncOnce } from '@/lib/communicationSyncService';

export async function GET(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  if (user.role === 'BDO') {
    return NextResponse.json({ error: 'Forbidden: BDO members do not have access to Communications' }, { status: 403 });
  }

  return NextResponse.json({
    success: true,
    syncStatus: getCommunicationSyncStatus(),
  });
}

export async function POST(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  if (user.role === 'BDO') {
    return NextResponse.json({ error: 'Forbidden: BDO members do not have access to Communications' }, { status: 403 });
  }

  let targetLlcId: number | undefined;
  let department: string | undefined;
  let datesToSync: string[] = [];

  try {
    const body = await request.json().catch(() => null);
    if (body?.llc_id) targetLlcId = Number(body.llc_id);
    if (body?.department && body.department !== 'ALL') department = body.department;

    if (Array.isArray(body?.dates) && body.dates.length > 0) {
      datesToSync = body.dates;
    } else if (body?.date) {
      datesToSync = [body.date];
    } else if (body?.startDate && body?.endDate) {
      const s = new Date(body.startDate + 'T00:00:00Z');
      const e = new Date(body.endDate + 'T00:00:00Z');
      const diffDays = Math.round((e.getTime() - s.getTime()) / (24 * 3600 * 1000));
      const maxDays = Math.min(Math.max(diffDays, 0), 14);
      for (let i = 0; i <= maxDays; i++) {
        const d = new Date(s.getTime() + i * 24 * 3600 * 1000);
        datesToSync.push(d.toISOString().slice(0, 10));
      }
    } else if (body?.period === 'yesterday') {
      const yest = new Date(Date.now() - 5 * 3600 * 1000 - 24 * 3600 * 1000).toISOString().slice(0, 10);
      datesToSync = [yest];
    }
  } catch {}

  if (!department) {
    const { targetDepartment, isAll } = resolveRequestDepartment(user, request);
    if (!isAll && targetDepartment) department = targetDepartment;
  }

  // If no date was specified or period is today, default to syncing both today AND yesterday
  if (datesToSync.length === 0) {
    const today = getUtcMinus5DateStr();
    const yesterday = new Date(Date.now() - 5 * 3600 * 1000 - 24 * 3600 * 1000).toISOString().slice(0, 10);
    datesToSync = [today, yesterday];
  }

  try {
    const result = await runCommunicationSyncOnce({
      dates: datesToSync,
      llcId: targetLlcId,
      department,
      source: 'manual',
    });

    const syncStatus = getCommunicationSyncStatus();

    if (result.alreadyRunning) {
      return NextResponse.json({
        success: true,
        alreadyRunning: true,
        timestamp: formatUtcMinus5DateTime(new Date(), { shortTz: true }),
        syncStatus,
        message: 'A background sync is already in progress. Latest data will refresh automatically.',
      });
    }

    const dateSpan = result.dates.length === 1
      ? result.dates[0]
      : `${result.dates[0]} & ${result.dates[result.dates.length - 1]}`;

    return NextResponse.json({
      success: result.success,
      alreadyRunning: false,
      dates: result.dates,
      timestamp: result.completedAtFormatted,
      quo: result.quo,
      gmail: result.gmail,
      syncStatus,
      message: `Synced ${result.quo.syncedCount} Quo line(s) and ${result.gmail.syncedCount} Gmail inbox(es) (${dateSpan}).`,
    });
  } catch (err: any) {
    return NextResponse.json({
      success: false,
      error: err.message || 'Sync failed',
    }, { status: 500 });
  }
}
