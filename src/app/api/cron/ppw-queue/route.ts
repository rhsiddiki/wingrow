import { NextResponse } from 'next/server';
import { processPpwQueue, getPpwQueueStatus } from '@/lib/ppwAutomationService';

export async function GET() {
  try {
    const queueResult = await processPpwQueue();
    const status = getPpwQueueStatus();
    return NextResponse.json({
      success: true,
      timestamp: new Date().toISOString(),
      queueResult,
      status,
    });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export async function POST() {
  return GET();
}
