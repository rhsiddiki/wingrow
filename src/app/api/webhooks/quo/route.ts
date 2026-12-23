import { NextRequest, NextResponse } from 'next/server';
import { handleQuoWebhookEvent, getQuoConfig } from '@/lib/quo';

export async function GET() {
  const config = getQuoConfig();
  return NextResponse.json({
    status: 'online',
    service: 'Quo (OpenPhone) Webhook Receiver',
    configured: Boolean(config.apiKey),
    endpoint: '/api/webhooks/quo',
    supportedEvents: [
      'call.completed',
      'call.missed',
      'call.answered',
      'message.received',
      'message.delivered',
    ],
  });
}

export async function POST(request: NextRequest) {
  try {
    let payload: any = {};
    const text = await request.text();

    try {
      payload = JSON.parse(text);
    } catch {
      return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
    }

    const result = handleQuoWebhookEvent(payload);
    return NextResponse.json(result, { status: 200 });
  } catch (err: any) {
    console.error('Quo webhook handling error:', err);
    return NextResponse.json({ error: err.message || 'Webhook processing failed' }, { status: 500 });
  }
}
