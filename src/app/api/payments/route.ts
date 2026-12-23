import { insertWoCommentWithPpwSync } from '@/lib/ppwAutomationService';
import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser, isAdmin, resolveRequestDepartment } from '@/lib/auth';
import { getDb, getPaymentRequests, createPaymentRequest, WorkOrder } from '@/lib/db';

export async function GET(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const url = new URL(request.url);
  const woId = url.searchParams.get('wo_id') ? Number(url.searchParams.get('wo_id')) : undefined;
  const status = url.searchParams.get('status') || undefined;
  const batchId = url.searchParams.get('batch_id') || undefined;
  const departmentParam = url.searchParams.get('department') || undefined;

  const { targetDepartment, isAll } = resolveRequestDepartment(user, request);
  const department = (departmentParam && departmentParam !== 'ALL')
    ? departmentParam
    : (isAll ? undefined : targetDepartment || undefined);

  // For Preservation: BDOs should not see payment requests
  if (user.role === 'BDO' && (!department || department === 'PRESERVATION')) {
    return NextResponse.json({ success: true, requests: [] });
  }

  const requests = getPaymentRequests({
    wo_id: woId,
    status,
    batch_id: batchId,
    department
  });

  return NextResponse.json({ success: true, requests });
}

export async function POST(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  try {
    const body = await request.json();
    const woId = Number(body.wo_id || body.work_order_id);
    const category = body.category;
    const amount = Number(body.amount);
    const payeeName = (body.payee_name || body.recipient_name)?.trim();
    const payeeType = body.payee_type || body.payee_role || body.recipient_type || 'Contractor';
    const paymentMethod = body.payment_method?.trim() || null;
    const paymentDetails = body.payment_details?.trim() || null;
    const notes = body.notes?.trim() || null;

    if (!woId || isNaN(woId)) {
      return NextResponse.json({ error: 'Valid Work Order ID is required' }, { status: 400 });
    }
    if (!category || !['Advance payment', 'Partial payment', 'Final Payment'].includes(category)) {
      return NextResponse.json({ error: 'Payment category must be Advance payment, Partial payment, or Final Payment' }, { status: 400 });
    }
    if (!amount || isNaN(amount) || amount <= 0) {
      return NextResponse.json({ error: 'A positive payment amount is required' }, { status: 400 });
    }
    if (!payeeName) {
      return NextResponse.json({ error: 'Payee name is required' }, { status: 400 });
    }

    const db = getDb();
    const wo = db.prepare('SELECT id, wo_number, address, status, department, is_issue, issue_type FROM work_orders WHERE id = ?').get(woId) as WorkOrder | undefined;
    if (!wo) {
      return NextResponse.json({ error: 'Work order not found' }, { status: 404 });
    }

    // Check if WO is closed
    if (wo.status === 'Paid & Closed' || wo.status === 'Closed') {
      return NextResponse.json({ error: 'Cannot create a payment request on a Closed work order' }, { status: 400 });
    }

    // For Preservation: BDOs cannot create payment requests
    if (user.role === 'BDO' && (!wo.department || wo.department === 'PRESERVATION')) {
      return NextResponse.json({ error: 'Forbidden: BDOs cannot create payment requests in Preservation' }, { status: 403 });
    }

    // On a CRO Issue, CRO can only comment or mark the issue as solved
    if (user.role === 'CRO' && (!wo.department || wo.department === 'PRESERVATION') && wo.status === 'Issue' && wo.issue_type === 'CRO') {
      return NextResponse.json({ error: 'On a CRO Issue, CRO can only post comments or mark the issue as solved.' }, { status: 403 });
    }

    // Stored with status 'QUEUED'. Emails to LLC investor and Account & Compliance are NOT sent here;
    // they are dispatched exclusively when the request is processed from the Payment Requests & Disbursal Queue.
    const newId = createPaymentRequest({
      wo_id: woId,
      requested_by_id: user.id,
      category,
      amount,
      payee_type: payeeType,
      payee_name: payeeName,
      payment_method: paymentMethod,
      payment_details: paymentDetails,
      notes
    });

    // Log history & comment
    db.prepare(`
      INSERT INTO wo_history (wo_id, user_id, action, old_status, new_status, details)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      woId,
      user.id,
      'Payment Request Queued',
      wo.status,
      wo.status,
      `New payment request ($${amount.toFixed(2)} - ${category}) for ${payeeName} created by ${user.name}. Added to Payment Requests & Disbursal Queue (Awaiting batch/single processing). No email sent yet.`
    );

    insertWoCommentWithPpwSync(db, {
      woId,
      userId: user.id,
      comment: `📝 [Payment Request Queued]: ${category} of $${amount.toFixed(2)} for ${payeeName} (${payeeType}). Method: ${paymentMethod || 'Standard'}. Placed in Payment Requests & Disbursal Queue. Emails will be dispatched once processed from the queue.`,
      type: 'general',
    });

    const created = db.prepare(`
      SELECT pr.*, wo.wo_number, wo.address as wo_address
      FROM payment_requests pr
      JOIN work_orders wo ON pr.wo_id = wo.id
      WHERE pr.id = ?
    `).get(newId);

    return NextResponse.json({ success: true, request: created }, { status: 201 });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Failed to create payment request' }, { status: 500 });
  }
}
