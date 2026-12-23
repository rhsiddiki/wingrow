import { insertWoCommentWithPpwSync } from '@/lib/ppwAutomationService';
import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { getDb, getWoPhoneSells, addWoPhoneSell, deleteWoPhoneSell, WorkOrder } from '@/lib/db';

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: NextRequest, context: RouteContext) {
  const user = await getAuthUser(_request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { id } = await context.params;
  const woId = Number(id);

  const phoneSells = getWoPhoneSells(woId);
  return NextResponse.json({ success: true, phoneSells });
}

export async function POST(request: NextRequest, context: RouteContext) {
  const user = await getAuthUser(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { id } = await context.params;
  const woId = Number(id);

  const db = getDb();
  const wo = db.prepare('SELECT id, status, department, rd_stage, issue_type FROM work_orders WHERE id = ?').get(woId) as WorkOrder | undefined;
  if (!wo) return NextResponse.json({ error: 'Work order not found' }, { status: 404 });

  if (wo.status === 'Paid & Closed' || wo.status === 'Closed') {
    return NextResponse.json({ error: 'Cannot record phone sells on a closed work order' }, { status: 400 });
  }

  // BDO in Preservation cannot record phone sells (they can only view records)
  if (user.role === 'BDO' && (!wo.department || wo.department === 'PRESERVATION')) {
    return NextResponse.json({ error: 'Forbidden: BDOs cannot record phone sells in Preservation' }, { status: 403 });
  }

  // On a CRO Issue, CRO can only comment or mark the issue as solved
  if (user.role === 'CRO' && (!wo.department || wo.department === 'PRESERVATION') && wo.status === 'Issue' && wo.issue_type === 'CRO') {
    return NextResponse.json({ error: 'On a CRO Issue, CRO can only post comments or mark the issue as solved.' }, { status: 403 });
  }

  try {
    const body = await request.json();
    const effectiveItemName = (body.item_name || body.item_description || '').toString().trim();
    const effectiveReceiptNumber = (body.receipt_number || body.receipt_reference || '').toString().trim();
    const effectiveReceiptNotes = (body.receipt_notes || body.notes || '').toString().trim();
    const effectiveReceiptUrl = (body.receipt_url || '').toString().trim();
    const effectiveReceiptFilename = (body.receipt_filename || '').toString().trim();
    const buyerSellerName = (body.buyer_seller_name || '').toString().trim();
    const buyerSellerContact = (body.buyer_seller_contact || '').toString().trim();

    if (!effectiveItemName) {
      return NextResponse.json({ error: 'Item description is required' }, { status: 400 });
    }
    const numAmount = Number(body.amount);
    if (isNaN(numAmount) || numAmount <= 0) {
      return NextResponse.json({ error: 'Valid positive amount is required' }, { status: 400 });
    }

    const currentStage = wo.rd_stage || wo.status;
    const phoneSellId = addWoPhoneSell({
      wo_id: woId,
      cro_id: user.id,
      cro_name: user.name,
      transaction_type: 'sell', // Enforced sell only
      item_name: effectiveItemName,
      description: body.description?.trim() || effectiveItemName,
      amount: numAmount,
      receipt_number: effectiveReceiptNumber || null,
      receipt_url: effectiveReceiptUrl || null,
      receipt_filename: effectiveReceiptFilename || null,
      receipt_notes: effectiveReceiptNotes || null,
      buyer_seller_name: buyerSellerName || null,
      buyer_seller_contact: buyerSellerContact || null,
      stage_at_sale: currentStage
    });

    const details = `CRO recorded Phone Sell: "${effectiveItemName}" for $${numAmount.toFixed(2)} during stage "${currentStage}".${effectiveReceiptNumber ? ` Receipt #: ${effectiveReceiptNumber}.` : ''}${effectiveReceiptUrl ? ` Receipt file uploaded.` : ''}${effectiveReceiptNotes ? ` Notes: "${effectiveReceiptNotes}".` : ''}`;

    db.prepare(`
      INSERT INTO wo_history (wo_id, user_id, action, old_status, new_status, details)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      woId,
      user.id,
      'Recorded Phone Sell',
      wo.status,
      wo.status,
      details
    );

    insertWoCommentWithPpwSync(db, {
      woId,
      userId: user.id,
      comment: `📱 [Phone Sell Recorded]: ${effectiveItemName} - $${numAmount.toFixed(2)}${effectiveReceiptNumber ? ` (Receipt #${effectiveReceiptNumber})` : ''}${effectiveReceiptUrl ? ' [Receipt Attached]' : ''}${buyerSellerName ? ` to ${buyerSellerName}` : ''}`,
      type: 'general',
    });

    // Add phone sell amount to Material Cost
    db.prepare(`
      UPDATE work_orders 
      SET material_cost = COALESCE(material_cost, 0) + ?,
          updated_at = datetime('now', '-5 hours') 
      WHERE id = ?
    `).run(numAmount, woId);

    const phoneSells = getWoPhoneSells(woId);
    return NextResponse.json({ success: true, phoneSellId, phoneSells });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Failed to record phone sell' }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest, context: RouteContext) {
  const user = await getAuthUser(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { id } = await context.params;
  const woId = Number(id);

  const url = new URL(request.url);
  const sellId = Number(url.searchParams.get('sell_id') || url.searchParams.get('sellId'));
  if (!sellId || isNaN(sellId)) {
    return NextResponse.json({ error: 'Valid sell_id parameter is required' }, { status: 400 });
  }

  const db = getDb();
  const wo = db.prepare('SELECT id, status, department, issue_type FROM work_orders WHERE id = ?').get(woId) as WorkOrder | undefined;
  if (!wo) return NextResponse.json({ error: 'Work order not found' }, { status: 404 });

  // BDO in Preservation cannot delete phone sells
  if (user.role === 'BDO' && (!wo.department || wo.department === 'PRESERVATION')) {
    return NextResponse.json({ error: 'Forbidden: BDOs cannot delete phone sells in Preservation' }, { status: 403 });
  }

  // On a CRO Issue, CRO can only comment or mark the issue as solved
  if (user.role === 'CRO' && (!wo.department || wo.department === 'PRESERVATION') && wo.status === 'Issue' && wo.issue_type === 'CRO') {
    return NextResponse.json({ error: 'On a CRO Issue, CRO can only post comments or mark the issue as solved.' }, { status: 403 });
  }

  const existingSell = db.prepare('SELECT amount FROM wo_phone_sells WHERE id = ?').get(sellId) as { amount: number } | undefined;

  deleteWoPhoneSell(sellId);

  if (existingSell) {
    db.prepare(`
      UPDATE work_orders 
      SET material_cost = MAX(0, COALESCE(material_cost, 0) - ?),
          updated_at = datetime('now', '-5 hours') 
      WHERE id = ?
    `).run(existingSell.amount, woId);
  }

  const phoneSells = getWoPhoneSells(woId);
  return NextResponse.json({ success: true, phoneSells });
}
