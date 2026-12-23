import { insertWoCommentWithPpwSync } from '@/lib/ppwAutomationService';
import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { 
  getDb, 
  getChildWorkOrders, 
  getNextChildWoNumber, 
  getProjectFinancials, 
  WorkOrder 
} from '@/lib/db';

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, context: RouteContext) {
  const user = await getAuthUser(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { id } = await context.params;
  const woId = Number(id);

  const db = getDb();
  const parentWo = db.prepare('SELECT id, wo_number, department, address, client_id, llc_id FROM work_orders WHERE id = ?').get(woId) as WorkOrder | undefined;
  if (!parentWo) return NextResponse.json({ error: 'Work order not found' }, { status: 404 });

  const children = getChildWorkOrders(woId);
  const nextChildWoNumber = getNextChildWoNumber(woId);
  const projectFinancials = getProjectFinancials(woId);

  return NextResponse.json({
    success: true,
    parent_wo_number: parentWo.wo_number,
    next_child_wo_number: nextChildWoNumber,
    children,
    project_financials: projectFinancials,
  });
}

export async function POST(request: NextRequest, context: RouteContext) {
  const user = await getAuthUser(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { id } = await context.params;
  const parentWoId = Number(id);

  const db = getDb();
  const parentWo = db.prepare(`
    SELECT * FROM work_orders WHERE id = ?
  `).get(parentWoId) as WorkOrder | undefined;

  if (!parentWo) {
    return NextResponse.json({ error: 'Parent work order not found' }, { status: 404 });
  }

  try {
    const body = await request.json();
    const suggestedWoNumber = getNextChildWoNumber(parentWoId);
    const childWoNumber = (body.wo_number || suggestedWoNumber).toString().trim();
    const childScope = (body.child_scope || body.scope_title || 'Supplemental Scope').toString().trim();
    const workType = (body.work_type || parentWo.work_type || 'Residential Construction').toString().trim();
    const priority = body.priority || parentWo.priority || 'Medium';
    const dueDate = body.due_date || parentWo.due_date || null;
    const approvalAmount = (body.invoice_amount !== undefined && body.invoice_amount !== null && body.invoice_amount !== '')
      ? Number(body.invoice_amount)
      : 0;
    const comment = (body.comment || body.notes || '').toString().trim();
    const contractorId = body.contractor_id ? Number(body.contractor_id) : null;

    if (!childWoNumber) {
      return NextResponse.json({ error: 'Child work order number is required' }, { status: 400 });
    }

    if (!childScope) {
      return NextResponse.json({ error: 'Child scope / phase description is required' }, { status: 400 });
    }

    // Check duplicate WO number
    const existing = db.prepare('SELECT id FROM work_orders WHERE wo_number = ?').get(childWoNumber);
    if (existing) {
      return NextResponse.json({ error: `Work order number "${childWoNumber}" already exists.` }, { status: 409 });
    }

    // Insert child work order inheriting properties from parent
    const childResidentInfo = body.resident_info !== undefined
      ? (body.resident_info ? String(body.resident_info).trim() : null)
      : (parentWo.resident_info || null);
    const childWoItemDetails = body.wo_item_details !== undefined
      ? (body.wo_item_details ? String(body.wo_item_details).trim() : null)
      : null;

    const result = db.prepare(`
      INSERT INTO work_orders (
        wo_number, address, state, client_id, llc_id, assigned_team_id,
        work_type, invoice_amount, client_invoice_amount, contractor_payment,
        due_date, priority, status, department, rd_stage,
        parent_wo_id, child_scope,
        resident_name, resident_phone, resident_status, resident_notes,
        resident_info, wo_item_details,
        assigned_by_id
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      childWoNumber,
      parentWo.address,
      parentWo.state || null,
      parentWo.client_id,
      parentWo.llc_id,
      parentWo.assigned_team_id,
      workType,
      approvalAmount,
      approvalAmount, // Initial client invoice mirrors approved budget
      0, // Initial contractor payment starts at 0
      dueDate,
      priority,
      'Imported',
      'RESIDENTIAL_DEVELOPMENT',
      'Imported',
      parentWo.id,
      childScope,
      parentWo.resident_name || null,
      parentWo.resident_phone || null,
      parentWo.resident_status || 'Pending',
      parentWo.resident_notes || null,
      childResidentInfo,
      childWoItemDetails,
      user.id
    );

    const childWoId = Number(result.lastInsertRowid);

    // If contractor specified, assign to child work order
    if (contractorId) {
      const contractor = db.prepare('SELECT id, name, trade, phone, email FROM rd_contractors WHERE id = ?').get(contractorId) as any;
      if (contractor) {
        db.prepare(`
          INSERT INTO wo_contractors (wo_id, contractor_id, name, trade, phone, email, notes)
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `).run(
          childWoId,
          contractor.id,
          contractor.name,
          contractor.trade || null,
          contractor.phone || null,
          contractor.email || null,
          `Assigned as contractor for child scope: "${childScope}"`
        );
      }
    }

    // Log history on Parent Work Order
    db.prepare(`
      INSERT INTO wo_history (wo_id, user_id, action, old_status, new_status, details)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      parentWo.id,
      user.id,
      'Created Child Work Order',
      parentWo.status,
      parentWo.status,
      `Child work order #${childWoNumber} created by ${user.name} for scope "${childScope}". Budget: $${approvalAmount.toFixed(2)}.`
    );

    // Log history on Child Work Order
    db.prepare(`
      INSERT INTO wo_history (wo_id, user_id, action, new_status, details)
      VALUES (?, ?, ?, ?, ?)
    `).run(
      childWoId,
      user.id,
      'Child Work Order Created',
      'Imported',
      `Created as Child Work Order under Parent #${parentWo.wo_number} (${parentWo.address}) by ${user.name}. Scope: "${childScope}". Budget: $${approvalAmount.toFixed(2)}.`
    );

    // Optional comment
    if (comment) {
      insertWoCommentWithPpwSync(db, {
        woId: childWoId,
        userId: user.id,
        comment: `Child Scope Notes: ${comment}`,
        type: 'general',
      });
    }

    const updatedChildren = getChildWorkOrders(parentWoId);
    const updatedFinancials = getProjectFinancials(parentWoId);

    return NextResponse.json({
      success: true,
      child_wo_id: childWoId,
      child_wo_number: childWoNumber,
      message: `Child work order ${childWoNumber} created successfully.`,
      children: updatedChildren,
      project_financials: updatedFinancials,
    }, { status: 201 });
  } catch (err: any) {
    console.error('Child work order creation error:', err);
    return NextResponse.json({ error: err.message || 'Failed to create child work order' }, { status: 500 });
  }
}
