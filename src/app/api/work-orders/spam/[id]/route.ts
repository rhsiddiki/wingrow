import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser, isAdmin } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { createNotification } from '@/lib/notifications';
import { insertWoCommentWithPpwSync } from '@/lib/ppwAutomationService';
import { markSpamImportedByWoNumber } from '@/lib/spamQueue';
import { extractStateFromAddress } from '@/lib/stateParser';
import { getUtcMinus5DateTimeStr } from '@/lib/timezone';

type RouteContext = { params: Promise<{ id: string }> };

const ALLOWED_ROLES = new Set(['SUPER_ADMIN', 'HOD', 'MANAGER', 'BDO_MANAGER', 'CRO']);

function checkAccess(user: Awaited<ReturnType<typeof getAuthUser>>) {
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!ALLOWED_ROLES.has(user.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }
  if (user.role !== 'SUPER_ADMIN' && user.department && user.department !== 'PRESERVATION') {
    return NextResponse.json({ error: 'Spam queue is strictly for Preservation' }, { status: 403 });
  }
  return null;
}

export async function GET(request: NextRequest, context: RouteContext) {
  const user = await getAuthUser(request);
  const denied = checkAccess(user);
  if (denied) return denied;

  const { id } = await context.params;
  const db = getDb();
  const item = db
    .prepare(
      `SELECT q.*, wo.wo_number as imported_wo_number, wo.status as imported_wo_status, u.name as reviewed_by_name
       FROM wo_spam_queue q
       LEFT JOIN work_orders wo ON q.imported_wo_id = wo.id
       LEFT JOIN users u ON q.reviewed_by_id = u.id
       WHERE q.id = ? AND q.department = 'PRESERVATION'`
    )
    .get(Number(id));

  if (!item) return NextResponse.json({ error: 'Spam entry not found' }, { status: 404 });
  return NextResponse.json({ item });
}

export async function PUT(request: NextRequest, context: RouteContext) {
  const user = await getAuthUser(request);
  const denied = checkAccess(user);
  if (denied || !user) return denied!;

  const { id } = await context.params;
  const spamId = Number(id);
  const db = getDb();

  const existing = db
    .prepare(`SELECT * FROM wo_spam_queue WHERE id = ? AND department = 'PRESERVATION'`)
    .get(spamId) as any;
  if (!existing) {
    return NextResponse.json({ error: 'Spam entry not found' }, { status: 404 });
  }

  const body = await request.json();
  const nowUs = getUtcMinus5DateTimeStr();

  const nextStatus =
    body.status && ['SPAM', 'DISMISSED'].includes(String(body.status).toUpperCase())
      ? String(body.status).toUpperCase()
      : existing.status;

  if (existing.status === 'IMPORTED' && body.status && nextStatus !== 'IMPORTED') {
    return NextResponse.json({ error: 'Already imported spam entry cannot be reverted via status edit' }, { status: 400 });
  }

  const nextInvoiceAmount =
    body.parsed_invoice_amount !== undefined
      ? body.parsed_invoice_amount === '' || body.parsed_invoice_amount === null
        ? null
        : Number(body.parsed_invoice_amount)
      : existing.parsed_invoice_amount;

  db.prepare(
    `UPDATE wo_spam_queue
     SET parsed_wo_number = ?,
         parsed_address = ?,
         parsed_client_name = ?,
         parsed_llc_name = ?,
         parsed_work_type = ?,
         parsed_invoice_amount = ?,
         parsed_ppw = ?,
         parsed_ppw_date = ?,
         parsed_due_date = ?,
         parsed_priority = ?,
         status = ?,
         reviewed_by_id = ?,
         reviewed_at = ?,
         updated_at = ?
     WHERE id = ?`
  ).run(
    body.parsed_wo_number !== undefined ? (String(body.parsed_wo_number || '').trim() || null) : existing.parsed_wo_number,
    body.parsed_address !== undefined ? (String(body.parsed_address || '').trim() || null) : existing.parsed_address,
    body.parsed_client_name !== undefined ? (String(body.parsed_client_name || '').trim() || null) : existing.parsed_client_name,
    body.parsed_llc_name !== undefined ? (String(body.parsed_llc_name || '').trim() || null) : existing.parsed_llc_name,
    body.parsed_work_type !== undefined ? (String(body.parsed_work_type || '').trim() || 'Bid Request') : existing.parsed_work_type,
    nextInvoiceAmount !== null && isNaN(nextInvoiceAmount) ? existing.parsed_invoice_amount : nextInvoiceAmount,
    body.parsed_ppw !== undefined ? (String(body.parsed_ppw || '').trim() || null) : existing.parsed_ppw,
    body.parsed_ppw_date !== undefined ? (String(body.parsed_ppw_date || '').trim() || null) : existing.parsed_ppw_date,
    body.parsed_due_date !== undefined ? (String(body.parsed_due_date || '').trim() || null) : existing.parsed_due_date,
    body.parsed_priority !== undefined ? (String(body.parsed_priority || '').trim() || 'Medium') : existing.parsed_priority,
    nextStatus,
    user.id,
    nowUs,
    nowUs,
    spamId
  );

  const updated = db.prepare('SELECT * FROM wo_spam_queue WHERE id = ?').get(spamId);
  return NextResponse.json({ success: true, item: updated });
}

export async function POST(request: NextRequest, context: RouteContext) {
  const user = await getAuthUser(request);
  const denied = checkAccess(user);
  if (denied || !user) return denied!;

  const { id } = await context.params;
  const spamId = Number(id);
  const db = getDb();

  const spamItem = db
    .prepare(`SELECT * FROM wo_spam_queue WHERE id = ? AND department = 'PRESERVATION'`)
    .get(spamId) as any;
  if (!spamItem) {
    return NextResponse.json({ error: 'Spam entry not found' }, { status: 404 });
  }
  if (spamItem.status === 'IMPORTED') {
    return NextResponse.json(
      { error: 'This spam entry was already imported into a work order', existing_wo_id: spamItem.imported_wo_id },
      { status: 400 }
    );
  }

  const body = await request.json();
  const wo_number = String(body.wo_number ?? spamItem.parsed_wo_number ?? '').replace(/^#+/, '').trim();
  const address = String(body.address ?? spamItem.parsed_address ?? '').trim();
  const clientId = body.client_id ? Number(body.client_id) : null;
  const llcId = body.llc_id ? Number(body.llc_id) : null;
  const work_type = String(body.work_type ?? spamItem.parsed_work_type ?? 'Bid Request').trim() || 'Bid Request';
  const priority = String(body.priority ?? spamItem.parsed_priority ?? 'Medium').trim() || 'Medium';
  const ppw = body.ppw !== undefined ? (String(body.ppw || '').trim() || null) : spamItem.parsed_ppw;
  const ppw_date = body.ppw_date !== undefined ? (String(body.ppw_date || '').trim() || null) : spamItem.parsed_ppw_date;
  const due_date = body.due_date !== undefined ? (String(body.due_date || '').trim() || null) : spamItem.parsed_due_date;
  const rawAmount = body.invoice_amount ?? body.approval_amount ?? spamItem.parsed_invoice_amount;
  const invoice_amount =
    rawAmount !== null && rawAmount !== undefined && rawAmount !== '' && !isNaN(Number(rawAmount))
      ? Number(rawAmount)
      : null;

  if (!wo_number) {
    return NextResponse.json({ error: 'WO Number is required to import' }, { status: 400 });
  }
  if (!address) {
    return NextResponse.json({ error: 'Property Address is required to import' }, { status: 400 });
  }
  if (!clientId) {
    return NextResponse.json({ error: 'Please select an active Preservation Client' }, { status: 400 });
  }
  if (!llcId) {
    return NextResponse.json({ error: 'Please select an active Preservation LLC' }, { status: 400 });
  }

  const duplicate = db
    .prepare('SELECT id FROM work_orders WHERE LOWER(TRIM(wo_number)) = LOWER(TRIM(?))')
    .get(wo_number) as { id: number } | undefined;
  if (duplicate) {
    return NextResponse.json(
      { error: `Work Order "${wo_number}" already exists in the system`, existing_wo_id: duplicate.id },
      { status: 409 }
    );
  }

  const clientRow = db
    .prepare("SELECT id, name, COALESCE(active, 1) as active FROM clients WHERE id = ? AND (department = 'PRESERVATION' OR department IS NULL)")
    .get(clientId) as { id: number; name: string; active: number } | undefined;
  if (!clientRow) {
    return NextResponse.json({ error: 'Selected Client does not exist in Preservation' }, { status: 400 });
  }
  if (clientRow.active === 0) {
    return NextResponse.json(
      { error: `Client "${clientRow.name}" is deactivated. Choose an active client or reactivate "${clientRow.name}" first.` },
      { status: 400 }
    );
  }

  const llcRow = db
    .prepare("SELECT id, name, team_id, COALESCE(active, 1) as active FROM llcs WHERE id = ? AND (department = 'PRESERVATION' OR department IS NULL)")
    .get(llcId) as { id: number; name: string; team_id: number | null; active: number } | undefined;
  if (!llcRow) {
    return NextResponse.json({ error: 'Selected LLC does not exist in Preservation' }, { status: 400 });
  }
  if (llcRow.active === 0) {
    return NextResponse.json(
      { error: `LLC "${llcRow.name}" is deactivated. Choose an active LLC or reactivate "${llcRow.name}" first.` },
      { status: 400 }
    );
  }

  const nowUs = getUtcMinus5DateTimeStr();
  const state = body.state ? String(body.state).trim().toUpperCase() : extractStateFromAddress(address);

  // Auto-resolve CRO assignments from LLC team / direct LLC CROs
  const croIds: number[] = [];
  if (llcRow.team_id) {
    const teamCros = db.prepare('SELECT cro_id FROM cro_team_members WHERE team_id = ?').all(llcRow.team_id) as { cro_id: number }[];
    for (const r of teamCros) {
      if (!croIds.includes(r.cro_id)) croIds.push(r.cro_id);
    }
  }
  const llcCros = db.prepare('SELECT cro_id FROM llc_cro_assignments WHERE llc_id = ?').all(llcRow.id) as { cro_id: number }[];
  for (const r of llcCros) {
    if (!croIds.includes(r.cro_id)) croIds.push(r.cro_id);
  }
  if (user.role === 'CRO' && !croIds.includes(user.id)) {
    croIds.push(user.id);
  }
  const primaryCroId = croIds[0] || null;

  let newWoId = 0;

  db.transaction(() => {
    const ins = db
      .prepare(
        `INSERT INTO work_orders (
          wo_number, address, state, client_id, llc_id, assigned_team_id,
          ppw, ppw_date, work_type, invoice_amount, in_field_submitted,
          created_date, rfo_date, due_date, initial_due_date, priority,
          assigned_bdo_id, assigned_cro_id, assigned_by_id, status, department,
          material_cost, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, NULL, ?, ?, ?, NULL, ?, ?, 'Pending RFO', 'PRESERVATION', 0, ?, ?)`
      )
      .run(
        wo_number,
        address,
        state,
        clientRow.id,
        llcRow.id,
        llcRow.team_id || null,
        ppw || null,
        ppw_date || null,
        work_type,
        invoice_amount,
        nowUs,
        due_date || null,
        due_date || null,
        priority,
        primaryCroId,
        primaryCroId ? user.id : null,
        nowUs,
        nowUs
      );

    newWoId = Number(ins.lastInsertRowid);

    if (croIds.length > 0) {
      const insWoCro = db.prepare('INSERT OR IGNORE INTO wo_cro_assignments (wo_id, cro_id) VALUES (?, ?)');
      for (const cId of croIds) {
        insWoCro.run(newWoId, cId);
      }
    }

    db.prepare(
      'INSERT INTO wo_history (wo_id, user_id, action, new_status, details) VALUES (?, ?, ?, ?, ?)'
    ).run(
      newWoId,
      user.id,
      'Imported from Spam Queue',
      'Pending RFO',
      `${user.name} manually edited and imported WO #${wo_number} from Spam / Failed Imports (Source: ${spamItem.source}, Client: ${clientRow.name}, LLC: ${llcRow.name}). Original failure: ${spamItem.failure_reason}`
    );

    const extraNote = String(body.comment || '').trim();
    const commentBody = [
      `[Imported from Spam / Failed Imports by ${user.name}]`,
      extraNote ? `Note: ${extraNote}` : '',
      `Original Raw Dispatch (${spamItem.source}${spamItem.sender ? ` — ${spamItem.sender}` : ''}):`,
      spamItem.raw_message,
    ]
      .filter(Boolean)
      .join('\n\n');

    insertWoCommentWithPpwSync(db, {
      woId: newWoId,
      userId: user.id,
      comment: commentBody,
      type: 'general',
    });

    if (spamItem.teams_message_id) {
      db.prepare("UPDATE teams_messages SET action_taken = 'recovered', parsed_wo_number = COALESCE(parsed_wo_number, ?) WHERE id = ?")
        .run(wo_number, spamItem.teams_message_id);
    }

    db.prepare(
      `UPDATE wo_spam_queue
       SET parsed_wo_number = ?,
           parsed_address = ?,
           parsed_client_name = ?,
           parsed_llc_name = ?,
           parsed_work_type = ?,
           parsed_invoice_amount = ?,
           parsed_ppw = ?,
           parsed_ppw_date = ?,
           parsed_due_date = ?,
           parsed_priority = ?,
           status = 'IMPORTED',
           imported_wo_id = ?,
           reviewed_by_id = ?,
           reviewed_at = ?,
           updated_at = ?
       WHERE id = ?`
    ).run(
      wo_number,
      address,
      clientRow.name,
      llcRow.name,
      work_type,
      invoice_amount,
      ppw || null,
      ppw_date || null,
      due_date || null,
      priority,
      newWoId,
      user.id,
      nowUs,
      nowUs,
      spamId
    );

    markSpamImportedByWoNumber(db, wo_number, newWoId, user.id);
  })();

  createNotification({
    department: 'PRESERVATION',
    category: 'work_order',
    severity: 'success',
    title: `WO #${wo_number} — Imported from Spam Queue`,
    message: `${user.name} fixed and imported WO #${wo_number} (${clientRow.name} / ${llcRow.name}) into Pending RFO.`,
    link: `/work-orders/${newWoId}`,
    entity_type: 'work_order',
    entity_id: newWoId,
    entity_ref: wo_number,
    actor_id: user.id,
    actor_name: user.name,
  });

  return NextResponse.json(
    {
      success: true,
      wo_id: newWoId,
      wo_number,
      message: `Work Order #${wo_number} imported successfully`,
    },
    { status: 201 }
  );
}

export async function DELETE(request: NextRequest, context: RouteContext) {
  const user = await getAuthUser(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!isAdmin(user.role)) {
    return NextResponse.json({ error: 'Forbidden: Only administrators can permanently delete spam entries' }, { status: 403 });
  }

  const { id } = await context.params;
  const db = getDb();
  const res = db
    .prepare(`DELETE FROM wo_spam_queue WHERE id = ? AND department = 'PRESERVATION'`)
    .run(Number(id));

  if (res.changes === 0) {
    return NextResponse.json({ error: 'Spam entry not found' }, { status: 404 });
  }

  return NextResponse.json({ success: true });
}
