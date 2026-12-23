import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser, isAdmin } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { createNotification } from '@/lib/notifications';

type RouteContext = { params: Promise<{ id: string }> };

export async function PUT(request: NextRequest, context: RouteContext) {
  const user = await getAuthUser();
  if (!user || !isAdmin(user.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const { id } = await context.params;
  const targetId = Number(id);
  const body = await request.json();
  const db = getDb();

  const existing = db.prepare('SELECT * FROM clients WHERE id = ?').get(targetId) as { id: number; name: string; department: string; active?: number } | undefined;
  if (!existing) {
    return NextResponse.json({ error: 'Client not found' }, { status: 404 });
  }

  // Non-super-admins can only modify clients in their assigned department
  if (user.role !== 'SUPER_ADMIN' && existing.department !== user.department) {
    return NextResponse.json({ error: 'Forbidden: You can only modify clients in your assigned department' }, { status: 403 });
  }

  const targetDept = (user.role === 'SUPER_ADMIN' && body.department)
    ? body.department.trim().toUpperCase()
    : existing.department;

  const hasNameUpdate = body.name !== undefined;
  let finalName = existing.name;
  if (hasNameUpdate) {
    const name = String(body.name || '').trim();
    if (!name) {
      return NextResponse.json({ error: 'Client name is required' }, { status: 400 });
    }
    const duplicate = db.prepare('SELECT id FROM clients WHERE LOWER(TRIM(name)) = LOWER(?) AND department = ? AND id != ?').get(name, targetDept, targetId);
    if (duplicate) {
      return NextResponse.json({ error: `A client named "${name}" already exists in ${targetDept}` }, { status: 409 });
    }
    finalName = name;
    db.prepare('UPDATE clients SET name = ?, department = ? WHERE id = ?').run(finalName, targetDept, targetId);
  } else if (targetDept !== existing.department) {
    db.prepare('UPDATE clients SET department = ? WHERE id = ?').run(targetDept, targetId);
  }

  let nextActive = existing.active !== undefined ? Number(existing.active) : 1;
  if (body.active !== undefined) {
    nextActive = body.active ? 1 : 0;
    db.prepare('UPDATE clients SET active = ? WHERE id = ?').run(nextActive, targetId);
    if (nextActive !== (existing.active !== undefined ? Number(existing.active) : 1)) {
      createNotification({
        department: targetDept,
        category: 'admin',
        severity: nextActive === 0 ? 'warning' : 'success',
        title: `Client ${nextActive === 0 ? 'Deactivated' : 'Reactivated'} — ${finalName}`,
        message: nextActive === 0
          ? `${user.name} deactivated client "${finalName}". Existing work orders remain available, and new work orders are blocked.`
          : `${user.name} reactivated client "${finalName}". New work orders can now be added or imported.`,
        link: '/admin/clients',
        entity_type: 'client',
        entity_id: targetId,
        entity_ref: finalName,
        actor_id: user.id,
        actor_name: user.name,
      });
    }
  }

  return NextResponse.json({
    success: true,
    active: nextActive,
    client: { id: targetId, name: finalName, department: targetDept, active: nextActive },
  });
}

export async function DELETE(_request: NextRequest, context: RouteContext) {
  const user = await getAuthUser();
  if (!user || !isAdmin(user.role)) {
    return NextResponse.json({ error: 'Forbidden: Only HOD or Manager can delete clients' }, { status: 403 });
  }

  const { id } = await context.params;
  const targetId = Number(id);
  const db = getDb();

  const existing = db.prepare('SELECT * FROM clients WHERE id = ?').get(targetId) as { id: number; name: string; department: string } | undefined;
  if (!existing) {
    return NextResponse.json({ error: 'Client not found' }, { status: 404 });
  }

  // Non-super-admins can only delete clients in their assigned department
  if (user.role !== 'SUPER_ADMIN' && existing.department !== user.department) {
    return NextResponse.json({ error: 'Forbidden: You can only delete clients in your assigned department' }, { status: 403 });
  }

  // Check if work orders are associated in this department
  const woCount = db.prepare(`
    SELECT COUNT(*) as count FROM work_orders 
    WHERE client_id = ? AND (department = ? OR (department IS NULL AND ? = 'PRESERVATION'))
  `).get(targetId, existing.department, existing.department) as { count: number };

  if (woCount.count > 0) {
    return NextResponse.json({
      error: `Cannot delete client "${existing.name}" because it is linked to ${woCount.count} work order(s) in ${existing.department}. Please reassign those work orders before deleting.`
    }, { status: 400 });
  }

  db.prepare('DELETE FROM clients WHERE id = ?').run(targetId);
  return NextResponse.json({ success: true, message: `Client "${existing.name}" deleted successfully from ${existing.department}` });
}
