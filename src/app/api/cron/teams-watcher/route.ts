import { NextResponse } from 'next/server';
import { runTeamsWatcherOnce, getTeamsWatcherStatus } from '@/lib/teamsWatcherService';

export async function GET() {
  try {
    const result = await runTeamsWatcherOnce();
    const status = getTeamsWatcherStatus();
    return NextResponse.json({
      success: true,
      timestamp: new Date().toISOString(),
      result,
      status,
    });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export async function POST() {
  return GET();
}
