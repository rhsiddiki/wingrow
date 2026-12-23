import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser, isAdmin } from '@/lib/auth';
import { getDb, updatePaymentRequest } from '@/lib/db';

type RouteContext = { params: Promise<{ id: string }> };

export async function PATCH(request: NextRequest, context: RouteContext) {
  const user = await getAuthUser(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { id } = await context.params;
  const requestId = Number(id);
  if (!requestId || isNaN(requestId)) {
    return NextResponse.json({ error: 'Invalid request ID' }, { status: 400 });
  }

  const db = getDb();
  const existing = db.prepare(`
    SELECT pr.*, wo.wo_number, wo.address as wo_address
    FROM payment_requests pr
    JOIN work_orders wo ON pr.wo_id = wo.id
    WHERE pr.id = ?
  `).get(requestId) as any;

  if (!existing) {
    return NextResponse.json({ error: 'Payment request not found' }, { status: 404 });
  }

  const isAccounts = user.role === 'ACCOUNTS';
  const isManager = isAdmin(user.role);

  if (user.role === 'BDO') {
    return NextResponse.json({ error: 'Forbidden: BDOs do not have access to Payment requests' }, { status: 403 });
  }

  // Accounts, Managers, and HODs can update payment statuses and accounting notes
  if (!isAccounts && !isManager && existing.requested_by_id !== user.id) {
    return NextResponse.json({ error: 'Forbidden: Only Account & Compliance or Management can update payment request status' }, { status: 403 });
  }

  try {
    const body = await request.json();
    const { status, accounting_notes } = body;

    if (status && !['QUEUED', 'PROCESSED', 'APPROVED', 'REJECTED', 'PAID'].includes(status)) {
      return NextResponse.json({ error: 'Invalid payment status' }, { status: 400 });
    }

    updatePaymentRequest(requestId, {
      status,
      accounting_notes
    });

    if (status && status !== existing.status) {
      const wasApproved = existing.status === 'APPROVED' || existing.status === 'PAID';
      const nowApproved = status === 'APPROVED' || status === 'PAID';

      if (!wasApproved && nowApproved) {
        db.prepare(`
          UPDATE work_orders 
          SET contractor_payment = COALESCE(contractor_payment, 0) + ?,
              updated_at = datetime('now', '-5 hours') 
          WHERE id = ?
        `).run(existing.amount, existing.wo_id);

        db.prepare(`
          INSERT INTO wo_history (wo_id, user_id, action, details)
          VALUES (?, ?, 'Contractor Payment Added via Approval', ?)
        `).run(
          existing.wo_id,
          user.id,
          `Contractor Payment increased by +$${existing.amount.toFixed(2)} upon Payment Request #${requestId} approval by ${user.name} (${user.role}).`
        );
      } else if (wasApproved && status === 'REJECTED') {
        db.prepare(`
          UPDATE work_orders 
          SET contractor_payment = MAX(0, COALESCE(contractor_payment, 0) - ?),
              updated_at = datetime('now', '-5 hours') 
          WHERE id = ?
        `).run(existing.amount, existing.wo_id);

        db.prepare(`
          INSERT INTO wo_history (wo_id, user_id, action, details)
          VALUES (?, ?, 'Contractor Payment Reverted', ?)
        `).run(
          existing.wo_id,
          user.id,
          `Contractor Payment reduced by -$${existing.amount.toFixed(2)} as Payment Request #${requestId} was rejected by ${user.name} (${user.role}).`
        );
      }

      db.prepare(`
        INSERT INTO wo_history (wo_id, user_id, action, old_status, new_status, details)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(
        existing.wo_id,
        user.id,
        `Payment Request Status: ${status}`,
        existing.status,
        status,
        `Payment request #${requestId} ($${existing.amount.toFixed(2)} to ${existing.payee_name}) status updated to ${status} by ${user.name} (${user.role}).${accounting_notes ? ` Note: "${accounting_notes}"` : ''}`
      );
    }

    const updated = db.prepare('SELECT * FROM payment_requests WHERE id = ?').get(requestId);
    return NextResponse.json({ success: true, request: updated });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Failed to update payment request' }, { status: 500 });
  }
}
