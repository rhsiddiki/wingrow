import { NextResponse } from 'next/server';
import { getDb, checkAndEscalateRtv } from '@/lib/db';

export async function GET() {
  const db = getDb();
  const escalated = checkAndEscalateRtv(db);
  return NextResponse.json({
    success: true,
    timestamp: new Date().toISOString(),
    escalatedCount: escalated,
    message: escalated > 0
      ? `Auto-escalated ${escalated} work order(s) from RTV to Issue status (High priority).`
      : 'No RTV work orders currently exceeded the 48-hour threshold.',
  });
}

export async function POST() {
  return GET();
}
