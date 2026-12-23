import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { ingestTeamsMessage } from '@/lib/azureTeams';

export async function GET() {
  const db = getDb();
  const messages = db.prepare('SELECT * FROM teams_messages ORDER BY created_at DESC LIMIT 30').all();
  return NextResponse.json({
    status: 'online',
    endpoint: '/api/teams/webhook',
    instructions: 'Send POST request with JSON { message: "..." } or structured WO fields',
    messages,
  });
}

export async function POST(request: NextRequest) {
  try {
    let payload: any = {};
    const contentType = request.headers.get('content-type') || '';

    if (contentType.includes('application/json')) {
      payload = await request.json();
    } else {
      const text = await request.text();
      try {
        payload = JSON.parse(text);
      } catch {
        payload = { message: text };
      }
    }

    const rawMessage = payload.message || payload.text || payload.body?.content || (typeof payload === 'string' ? payload : JSON.stringify(payload));
    const sender = payload.sender || payload.from?.name || 'Teams Dispatcher';
    const senderEmail = payload.sender_email || payload.senderEmail || payload.email || payload.from?.email || payload.from?.userPrincipalName || payload.userPrincipalName || '';

    const explicitFields = {
      wo_number: payload.wo_number || payload.woNumber,
      address: payload.address,
      clientName: payload.client || payload.client_name,
      llcName: payload.llc || payload.llc_name,
      ppw: payload.ppw || payload.ppw_number,
      ppw_date: payload.ppw_date || payload.ppw_created_date || payload.ppwDate,
      due_date: payload.due_date || payload.dueDate,
      priority: payload.priority,
      work_type: payload.work_type || payload.workType,
      invoice_amount: payload.invoice_amount !== undefined ? (payload.invoice_amount !== null && payload.invoice_amount !== '' ? Number(payload.invoice_amount) : null) : (payload.invoiceAmount !== undefined ? (payload.invoiceAmount !== null && payload.invoiceAmount !== '' ? Number(payload.invoiceAmount) : null) : undefined),
    };

    const chatId = payload.chatId || payload.chat_id;

    const result = await ingestTeamsMessage(sender, rawMessage, senderEmail, explicitFields, chatId);

    if (result.action === 'error') {
      return NextResponse.json(result, { status: 422 });
    }

    if (result.action === 'created') {
      return NextResponse.json(result, { status: 201 });
    }

    return NextResponse.json(result, { status: 200 });
  } catch (error: any) {
    console.error('Teams webhook error:', error);
    return NextResponse.json({ success: false, error: error.message || 'Failed to process Teams message' }, { status: 500 });
  }
}

