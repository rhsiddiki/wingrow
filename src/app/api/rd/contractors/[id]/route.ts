import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser, isAdmin, resolveRequestDepartment } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { createNotification } from '@/lib/notifications';

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, context: RouteContext) {
  const user = await getAuthUser(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const isHodOrManager = user.role === 'SUPER_ADMIN' || user.role === 'HOD' || user.role === 'MANAGER' || user.role === 'BDO_MANAGER';
  const isRdUser = user.department === 'RESIDENTIAL_DEVELOPMENT' || isHodOrManager;
  if (!isRdUser) {
    return NextResponse.json({ error: 'Forbidden: Only Residential Development users or Admins can view contractor details' }, { status: 403 });
  }

  const { id } = await context.params;
  const targetId = Number(id);
  const db = getDb();

  const contractor = db.prepare(`
    SELECT c.*, l.name as llc_name
    FROM rd_contractors c
    LEFT JOIN llcs l ON c.llc_id = l.id
    WHERE c.id = ?
  `).get(targetId) as any;

  if (!contractor) {
    return NextResponse.json({ error: 'Contractor not found' }, { status: 404 });
  }

  // Permission check: regular members can only view contractors belonging to their assigned LLC
  if (!isHodOrManager && contractor.llc_id) {
    const isMember = Boolean(db.prepare(`
      SELECT 1 FROM llc_cro_assignments WHERE llc_id = ? AND cro_id = ?
      UNION
      SELECT 1 FROM cro_team_members ctm JOIN llcs l ON l.team_id = ctm.team_id WHERE l.id = ? AND ctm.cro_id = ?
    `).get(contractor.llc_id, user.id, contractor.llc_id, user.id));

    if (!isMember) {
      return NextResponse.json({ error: 'Forbidden: You only have permission to view contractor/crew details for your assigned LLC.' }, { status: 403 });
    }
  }

  return NextResponse.json({ contractor });
}

export async function PUT(request: NextRequest, context: RouteContext) {
  const user = await getAuthUser(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const isHodOrManager = user.role === 'SUPER_ADMIN' || user.role === 'HOD' || user.role === 'MANAGER' || user.role === 'BDO_MANAGER';
  const isRdUser = user.department === 'RESIDENTIAL_DEVELOPMENT' || isHodOrManager;
  if (!isRdUser) {
    return NextResponse.json({ error: 'Forbidden: Only Residential Development users or Admins can edit contractors and crews' }, { status: 403 });
  }

  const { id } = await context.params;
  const targetId = Number(id);
  const body = await request.json();
  const db = getDb();

  const existing = db.prepare('SELECT * FROM rd_contractors WHERE id = ?').get(targetId) as any;
  if (!existing) {
    return NextResponse.json({ error: 'Contractor not found' }, { status: 404 });
  }

  // Permission check: regular members can only edit contractors belonging to their assigned LLC
  if (!isHodOrManager && existing.llc_id) {
    const isMember = Boolean(db.prepare(`
      SELECT 1 FROM llc_cro_assignments WHERE llc_id = ? AND cro_id = ?
      UNION
      SELECT 1 FROM cro_team_members ctm JOIN llcs l ON l.team_id = ctm.team_id WHERE l.id = ? AND ctm.cro_id = ?
    `).get(existing.llc_id, user.id, existing.llc_id, user.id));

    if (!isMember) {
      return NextResponse.json({ error: 'Forbidden: You can only edit contractors and crews for your assigned LLC.' }, { status: 403 });
    }
  }

  const name = body.name !== undefined ? body.name.trim() : existing.name;
  const trade = body.trade !== undefined ? body.trade.trim() : existing.trade;
  const llcId = body.llc_id !== undefined ? (body.llc_id ? Number(body.llc_id) : null) : existing.llc_id;
  const leadContact = body.lead_contact !== undefined ? (body.lead_contact ? body.lead_contact.trim() : null) : existing.lead_contact;
  const phone = body.phone !== undefined ? (body.phone ? body.phone.trim() : null) : existing.phone;
  const email = body.email !== undefined ? (body.email ? body.email.trim() : null) : existing.email;
  const activeSites = body.active_sites !== undefined ? Number(body.active_sites) : existing.active_sites;
  const rating = body.rating !== undefined ? Number(body.rating) : existing.rating;
  const insuranceStatus = body.insurance_status !== undefined ? body.insurance_status.trim() : existing.insurance_status;
  const notes = body.notes !== undefined ? (body.notes ? body.notes.trim() : null) : existing.notes;
  const paymentMethod = body.payment_method !== undefined ? (body.payment_method ? body.payment_method.trim() : 'Zelle') : (existing.payment_method || 'Zelle');
  const paymentDetails = body.payment_details !== undefined ? (body.payment_details ? body.payment_details.trim() : null) : existing.payment_details;

  if (!name || !trade) {
    return NextResponse.json({ error: 'Name and Primary Trade cannot be empty' }, { status: 400 });
  }

  db.prepare(`
    UPDATE rd_contractors
    SET name = ?, trade = ?, llc_id = ?, lead_contact = ?, phone = ?, email = ?, 
        active_sites = ?, rating = ?, insurance_status = ?, notes = ?,
        payment_method = ?, payment_details = ?, updated_at = datetime('now')
    WHERE id = ?
  `).run(name, trade, llcId, leadContact, phone, email, activeSites, rating, insuranceStatus, notes, paymentMethod, paymentDetails, targetId);

  const updated = db.prepare(`
    SELECT c.*, l.name as llc_name
    FROM rd_contractors c
    LEFT JOIN llcs l ON c.llc_id = l.id
    WHERE c.id = ?
  `).get(targetId) as any;

  createNotification({
    department: existing.department || 'RESIDENTIAL_DEVELOPMENT',
    category: 'contractor',
    severity: 'info',
    title: `Contractor Updated — ${name}`,
    message: `${user.name} updated contractor "${name}" (${trade})${updated?.llc_name ? ` [${updated.llc_name}]` : ''}.`,
    link: '/rd/contractors',
    entity_type: 'rd_contractor',
    entity_id: targetId,
    entity_ref: name,
    actor_id: user.id,
    actor_name: user.name,
  });

  return NextResponse.json({ success: true, contractor: updated });
}

export async function DELETE(request: NextRequest, context: RouteContext) {
  const user = await getAuthUser(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const isHodOrManager = user.role === 'SUPER_ADMIN' || user.role === 'HOD' || user.role === 'MANAGER' || user.role === 'BDO_MANAGER';
  const isRdUser = user.department === 'RESIDENTIAL_DEVELOPMENT' || isHodOrManager;
  if (!isRdUser) {
    return NextResponse.json({ error: 'Forbidden: Only Residential Development users or Admins can remove contractors and crews' }, { status: 403 });
  }

  const { id } = await context.params;
  const targetId = Number(id);
  const db = getDb();

  const existing = db.prepare('SELECT * FROM rd_contractors WHERE id = ?').get(targetId) as any;
  if (!existing) {
    return NextResponse.json({ error: 'Contractor not found' }, { status: 404 });
  }

  // Permission check: regular members can only delete contractors belonging to their assigned LLC
  if (!isHodOrManager && existing.llc_id) {
    const isMember = Boolean(db.prepare(`
      SELECT 1 FROM llc_cro_assignments WHERE llc_id = ? AND cro_id = ?
      UNION
      SELECT 1 FROM cro_team_members ctm JOIN llcs l ON l.team_id = ctm.team_id WHERE l.id = ? AND ctm.cro_id = ?
    `).get(existing.llc_id, user.id, existing.llc_id, user.id));

    if (!isMember) {
      return NextResponse.json({ error: 'Forbidden: You can only remove contractors and crews for your assigned LLC.' }, { status: 403 });
    }
  }

  db.prepare('DELETE FROM rd_contractors WHERE id = ?').run(targetId);

  createNotification({
    department: existing.department || 'RESIDENTIAL_DEVELOPMENT',
    category: 'contractor',
    severity: 'warning',
    title: `Contractor Removed — ${existing.name}`,
    message: `${user.name} removed contractor "${existing.name}" (${existing.trade}).`,
    link: '/rd/contractors',
    entity_type: 'rd_contractor',
    entity_id: targetId,
    entity_ref: existing.name,
    actor_id: user.id,
    actor_name: user.name,
  });

  return NextResponse.json({ success: true, message: `Contractor "${existing.name}" removed.` });
}
