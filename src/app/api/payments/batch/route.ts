import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { processSinglePaymentRequest, processBatchPaymentRequests } from '@/lib/mailer';

export async function POST(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  if (user.role === 'BDO') {
    return NextResponse.json({ error: 'Forbidden: BDOs cannot process payment batches' }, { status: 403 });
  }

  try {
    const body = await request.json();
    const request_ids = body.request_ids || body.ids || (body.request_id ? [body.request_id] : []);
    const mode = body.mode || body.action || 'batch';

    if (!Array.isArray(request_ids) || request_ids.length === 0) {
      return NextResponse.json({ error: 'Please select at least one payment request to process' }, { status: 400 });
    }

    const numericIds = request_ids.map(Number).filter(n => !isNaN(n) && n > 0);
    if (numericIds.length === 0) {
      return NextResponse.json({ error: 'No valid payment request IDs provided' }, { status: 400 });
    }

    if (mode === 'single' || numericIds.length === 1) {
      const result = await processSinglePaymentRequest(numericIds[0], user.id);
      if (!result.success) {
        return NextResponse.json({ error: result.error || 'Failed to process single payment request' }, { status: 400 });
      }
      return NextResponse.json({
        ...result,
        mode: 'single',
        message: `Payment request processed successfully. Notification emails sent to Investor (${result.investorEmail}) and Account & Compliance.`
      });
    } else {
      const result = await processBatchPaymentRequests(numericIds, user.id);
      if (!result.success) {
        return NextResponse.json({ error: result.error || 'Failed to process batch payment requests' }, { status: 400 });
      }
      return NextResponse.json({
        ...result,
        mode: 'batch',
        message: `Batch ${result.batchId} processed successfully (${result.processedCount} requests totaling $${result.totalAmount.toFixed(2)}). Consolidated notification emails dispatched.`
      });
    }
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Error processing payment requests' }, { status: 500 });
  }
}
