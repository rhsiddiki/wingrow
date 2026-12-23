import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser, isAdmin } from '@/lib/auth';
import {
  getTeamsWatcherStatus,
  runTeamsWatcherOnce,
  findMissedTeamsMessagesToday,
  restartTeamsWatcherService,
  stopTeamsWatcherService,
  startTeamsWatcherService,
} from '@/lib/teamsWatcherService';

export async function GET() {
  const user = await getAuthUser();
  if (!user || !isAdmin(user.role)) {
    return NextResponse.json({ error: 'Forbidden: HOD and Manager only' }, { status: 403 });
  }

  try {
    const status = getTeamsWatcherStatus();
    const missedCandidates = await findMissedTeamsMessagesToday();

    return NextResponse.json({
      status,
      missedCandidates,
      timestamp: new Date().toISOString(),
    });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const user = await getAuthUser();
  if (!user || !isAdmin(user.role)) {
    return NextResponse.json({ error: 'Forbidden: HOD and Manager only' }, { status: 403 });
  }

  try {
    const body = await request.json().catch(() => ({}));
    const action = body.action || 'run';

    if (action === 'run') {
      const result = await runTeamsWatcherOnce({ manual: true });
      return NextResponse.json({
        success: true,
        message: result.recoveredCount > 0
          ? `Watcher completed: Successfully recovered and created ${result.recoveredCount} work order(s)!`
          : `Watcher completed: Scanned ${result.messagesScanned} message(s). ${result.stillPendingCount} still pending missing client/LLC.`,
        result,
      });
    }

    if (action === 'configure') {
      const { intervalMinutes, enabled } = body;

      if (enabled === false) {
        stopTeamsWatcherService();
      } else if (intervalMinutes) {
        const mins = Math.max(5, Math.min(60, Number(intervalMinutes) || 15));
        restartTeamsWatcherService(mins);
      } else if (enabled === true) {
        startTeamsWatcherService();
      }

      const status = getTeamsWatcherStatus();
      return NextResponse.json({
        success: true,
        message: 'Watcher configuration updated successfully.',
        status,
      });
    }

    return NextResponse.json({ error: 'Invalid action' }, { status: 400 });
  } catch (error: any) {
    console.error('[API Teams Watcher] Error:', error);
    return NextResponse.json({ error: error.message || 'Operation failed' }, { status: 500 });
  }
}
