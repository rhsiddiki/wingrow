import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser, isAdmin } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { createNotification } from '@/lib/notifications';

type RouteContext = { params: Promise<{ id: string }> };

export async function PUT(request: NextRequest, context: RouteContext) {
  const user = await getAuthUser(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const isHodOrManager = user.role === 'SUPER_ADMIN' || user.role === 'HOD' || user.role === 'MANAGER' || user.role === 'BDO_MANAGER';
  const isRdUser = user.department === 'RESIDENTIAL_DEVELOPMENT' || isHodOrManager;
  if (!isRdUser) {
    return NextResponse.json({ error: 'Forbidden: Only Residential Development users or Admins can edit permits' }, { status: 403 });
  }

  const { id } = await context.params;
  const targetId = Number(id);
  const body = await request.json();
  const db = getDb();

  const existing = db.prepare('SELECT * FROM rd_permits WHERE id = ?').get(targetId) as any;
  if (!existing) {
    return NextResponse.json({ error: 'Permit not found' }, { status: 404 });
  }

  // Permission check: regular members can only edit permits belonging to their assigned LLC
  if (!isHodOrManager && existing.llc_id) {
    const isMember = Boolean(db.prepare(`
      SELECT 1 FROM llc_cro_assignments WHERE llc_id = ? AND cro_id = ?
      UNION
      SELECT 1 FROM cro_team_members ctm JOIN llcs l ON l.team_id = ctm.team_id WHERE l.id = ? AND ctm.cro_id = ?
    `).get(existing.llc_id, user.id, existing.llc_id, user.id));

    if (!isMember) {
      return NextResponse.json({ error: 'Forbidden: You can only edit plans and permits for your assigned LLC.' }, { status: 403 });
    }
  }

  const permitNo = body.permit_no !== undefined ? body.permit_no.trim() : existing.permit_no;
  const project = body.project !== undefined ? body.project.trim() : existing.project;
  const type = body.type !== undefined ? body.type.trim() : existing.type;
  const llcId = body.llc_id !== undefined ? (body.llc_id ? Number(body.llc_id) : null) : existing.llc_id;
  const status = body.status !== undefined ? body.status.trim() : existing.status;
  const authority = body.authority !== undefined ? body.authority.trim() : existing.authority;
  const submitted = body.submitted !== undefined ? body.submitted.trim() : existing.submitted;
  const target = body.target !== undefined ? body.target.trim() : existing.target;
  const notes = body.notes !== undefined ? body.notes.trim() : existing.notes;

  db.prepare(`
    UPDATE rd_permits
    SET permit_no = ?, project = ?, type = ?, llc_id = ?, status = ?, authority = ?, 
        submitted = ?, target = ?, notes = ?, updated_at = datetime('now')
    WHERE id = ?
  `).run(permitNo, project, type, llcId, status, authority, submitted, target, notes, targetId);

  const updated = db.prepare(`
    SELECT p.*, l.name as llc_name
    FROM rd_permits p
    LEFT JOIN llcs l ON p.llc_id = l.id
    WHERE p.id = ?
  `).get(targetId) as any;

  createNotification({
    department: existing.department || 'RESIDENTIAL_DEVELOPMENT',
    category: 'permit',
    severity: status !== existing.status && status.toLowerCase().includes('approved') ? 'success' : 'info',
    title: `Permit Updated — ${permitNo}`,
    message: `${user.name} updated permit "${permitNo}" (${project}): status ${status}${updated?.llc_name ? ` [${updated.llc_name}]` : ''}.`,
    link: '/rd/permits',
    entity_type: 'rd_permit',
    entity_id: targetId,
    entity_ref: permitNo,
    actor_id: user.id,
    actor_name: user.name,
  });

  return NextResponse.json({ success: true, permit: updated });
}

export async function DELETE(request: NextRequest, context: RouteContext) {
  const user = await getAuthUser(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const isHodOrManager = user.role === 'SUPER_ADMIN' || user.role === 'HOD' || user.role === 'MANAGER' || user.role === 'BDO_MANAGER';
  const isRdUser = user.department === 'RESIDENTIAL_DEVELOPMENT' || isHodOrManager;
  if (!isRdUser) {
    return NextResponse.json({ error: 'Forbidden: Only Residential Development users or Admins can delete permits' }, { status: 403 });
  }

  const { id } = await context.params;
  const targetId = Number(id);
  const db = getDb();

  const existing = db.prepare('SELECT * FROM rd_permits WHERE id = ?').get(targetId) as any;
  if (!existing) {
    return NextResponse.json({ error: 'Permit not found' }, { status: 404 });
  }

  // Permission check: regular members can only delete permits belonging to their assigned LLC
  if (!isHodOrManager && existing.llc_id) {
    const isMember = Boolean(db.prepare(`
      SELECT 1 FROM llc_cro_assignments WHERE llc_id = ? AND cro_id = ?
      UNION
      SELECT 1 FROM cro_team_members ctm JOIN llcs l ON l.team_id = ctm.team_id WHERE l.id = ? AND ctm.cro_id = ?
    `).get(existing.llc_id, user.id, existing.llc_id, user.id));

    if (!isMember) {
      return NextResponse.json({ error: 'Forbidden: You can only delete plans and permits for your assigned LLC.' }, { status: 403 });
    }
  }

  db.prepare('DELETE FROM rd_permits WHERE id = ?').run(targetId);

  createNotification({
    department: existing.department || 'RESIDENTIAL_DEVELOPMENT',
    category: 'permit',
    severity: 'warning',
    title: `Permit Removed — ${existing.permit_no}`,
    message: `${user.name} removed permit "${existing.permit_no}" (${existing.project}).`,
    link: '/rd/permits',
    entity_type: 'rd_permit',
    entity_id: targetId,
    entity_ref: existing.permit_no,
    actor_id: user.id,
    actor_name: user.name,
  });

  return NextResponse.json({ success: true, message: `Permit "${existing.permit_no}" deleted successfully.` });
}
