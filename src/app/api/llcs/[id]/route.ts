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

  const existing = db.prepare('SELECT * FROM llcs WHERE id = ?').get(targetId) as { id: number; name: string; department: string; active?: number } | undefined;
  if (!existing) {
    return NextResponse.json({ error: 'LLC not found' }, { status: 404 });
  }

  // Non-super-admins can only modify LLCs in their assigned department
  if (user.role !== 'SUPER_ADMIN' && existing.department !== user.department) {
    return NextResponse.json({ error: 'Forbidden: You can only modify LLCs in your assigned department' }, { status: 403 });
  }

  const name = body.name?.trim();
  const targetDept = (user.role === 'SUPER_ADMIN' && body.department)
    ? body.department.trim().toUpperCase()
    : existing.department;

  if (name !== undefined) {
    if (!name) {
      return NextResponse.json({ error: 'LLC name cannot be empty' }, { status: 400 });
    }
    const duplicate = db.prepare('SELECT id FROM llcs WHERE LOWER(TRIM(name)) = LOWER(?) AND department = ? AND id != ?').get(name, targetDept, targetId);
    if (duplicate) {
      return NextResponse.json({ error: `An LLC named "${name}" already exists in ${targetDept}` }, { status: 409 });
    }
    db.prepare('UPDATE llcs SET name = ?, department = ? WHERE id = ?').run(name, targetDept, targetId);
  } else if (targetDept !== existing.department) {
    db.prepare('UPDATE llcs SET department = ? WHERE id = ?').run(targetDept, targetId);
  }

  // Update Owner & Email contact details if provided
  if (body.owner_name !== undefined) {
    db.prepare('UPDATE llcs SET owner_name = ? WHERE id = ?').run(body.owner_name?.trim() || null, targetId);
  }
  if (body.owner_email !== undefined) {
    db.prepare('UPDATE llcs SET owner_email = ? WHERE id = ?').run(body.owner_email?.trim() || null, targetId);
  }
  if (body.llc_email !== undefined) {
    db.prepare('UPDATE llcs SET llc_email = ? WHERE id = ?').run(body.llc_email?.trim() || null, targetId);
  }

  // Update LLC discount rate (Preservation)
  if (body.discount_rate !== undefined) {
    const rate = body.discount_rate === null || body.discount_rate === '' ? null : Number(body.discount_rate);
    if (rate !== null && (rate < 0 || rate > 100)) {
      return NextResponse.json({ error: 'Discount rate must be between 0 and 100' }, { status: 400 });
    }
    db.prepare('UPDATE llcs SET discount_rate = ? WHERE id = ?').run(rate, targetId);
  }

  // Update PPW Automation settings
  if (body.ppw_automation_enabled !== undefined) {
    db.prepare('UPDATE llcs SET ppw_automation_enabled = ? WHERE id = ?').run(body.ppw_automation_enabled ? 1 : 0, targetId);
  }
  if (body.ppw_webhook_url !== undefined) {
    db.prepare('UPDATE llcs SET ppw_webhook_url = ? WHERE id = ?').run(body.ppw_webhook_url?.trim() || null, targetId);
  }
  if (body.ppw_api_key !== undefined) {
    db.prepare('UPDATE llcs SET ppw_api_key = ? WHERE id = ?').run(body.ppw_api_key?.trim() || null, targetId);
  }

  // Update Client-specific discount rates for this LLC (Preservation)
  let updatedClientDiscounts: any[] | undefined = undefined;
  if (Array.isArray(body.client_discounts)) {
    for (const cd of body.client_discounts) {
      const rate = Number(cd.discount_rate);
      if (isNaN(rate) || rate < 0 || rate > 100) {
        return NextResponse.json({ error: 'Client discount rate must be between 0 and 100' }, { status: 400 });
      }
    }
    const { setLlcClientDiscounts } = await import('@/lib/db');
    setLlcClientDiscounts(targetId, body.client_discounts);

    updatedClientDiscounts = db.prepare(`
      SELECT lcd.llc_id, lcd.client_id, COALESCE(c.name, 'Client #' || lcd.client_id) as client_name, lcd.discount_rate
      FROM llc_client_discounts lcd
      LEFT JOIN clients c ON lcd.client_id = c.id
      WHERE lcd.llc_id = ?
      ORDER BY c.name ASC
    `).all(targetId) as any[];
  }

  // Update assigned CRO team (Team ID)
  if (body.team_id !== undefined) {
    const teamId = body.team_id ? Number(body.team_id) : null;
    db.prepare('UPDATE llcs SET team_id = ? WHERE id = ?').run(teamId, targetId);
    if (teamId) {
      db.prepare('UPDATE work_orders SET assigned_team_id = ? WHERE llc_id = ? AND (department = ? OR (department IS NULL AND ? = \'PRESERVATION\'))').run(teamId, targetId, targetDept, targetDept);
    }
  }

  // Update assigned individual CRO team members if specified
  if (Array.isArray(body.cro_ids)) {
    db.transaction(() => {
      db.prepare('DELETE FROM llc_cro_assignments WHERE llc_id = ?').run(targetId);
      const insertStmt = db.prepare('INSERT OR IGNORE INTO llc_cro_assignments (llc_id, cro_id) VALUES (?, ?)');
      for (const croId of body.cro_ids) {
        insertStmt.run(targetId, Number(croId));
      }
    })();
  }

  // Update Active / Deactivated status (primarily Preservation)
  let nextActive = existing.active !== undefined ? Number(existing.active) : 1;
  if (body.active !== undefined) {
    nextActive = body.active ? 1 : 0;
    db.prepare('UPDATE llcs SET active = ? WHERE id = ?').run(nextActive, targetId);
    if (nextActive !== (existing.active !== undefined ? Number(existing.active) : 1)) {
      const entityName = name || existing.name;
      createNotification({
        department: targetDept,
        category: 'admin',
        severity: nextActive === 0 ? 'warning' : 'success',
        title: `LLC ${nextActive === 0 ? 'Deactivated' : 'Reactivated'} — ${entityName}`,
        message: nextActive === 0
          ? `${user.name} deactivated LLC "${entityName}". Existing work orders remain available, and new work orders are blocked.`
          : `${user.name} reactivated LLC "${entityName}". New work orders can now be added or imported.`,
        link: '/admin/llcs',
        entity_type: 'llc',
        entity_id: targetId,
        entity_ref: entityName,
        actor_id: user.id,
        actor_name: user.name,
      });
    }
  }

  return NextResponse.json({
    success: true,
    active: nextActive,
    llc: { id: targetId, name: name || existing.name, department: targetDept, active: nextActive },
    client_discounts: updatedClientDiscounts,
  });
}

export async function DELETE(_request: NextRequest, context: RouteContext) {
  const user = await getAuthUser();
  if (!user || !isAdmin(user.role)) {
    return NextResponse.json({ error: 'Forbidden: Only HOD or Manager can delete an LLC' }, { status: 403 });
  }

  const { id } = await context.params;
  const targetId = Number(id);
  const db = getDb();

  const existing = db.prepare('SELECT * FROM llcs WHERE id = ?').get(targetId) as { id: number; name: string; department: string; active?: number } | undefined;
  if (!existing) {
    return NextResponse.json({ error: 'LLC not found' }, { status: 404 });
  }

  // Non-super-admins can only delete LLCs in their assigned department
  if (user.role !== 'SUPER_ADMIN' && existing.department !== user.department) {
    return NextResponse.json({ error: 'Forbidden: You can only delete LLCs in your assigned department' }, { status: 403 });
  }

  try {
    db.transaction(() => {
      // Remove assignments
      db.prepare('DELETE FROM llc_cro_assignments WHERE llc_id = ?').run(targetId);
      // Unlink work orders
      db.prepare('UPDATE work_orders SET llc_id = NULL WHERE llc_id = ? AND (department = ? OR (department IS NULL AND ? = \'PRESERVATION\'))').run(targetId, existing.department, existing.department);
      // Delete LLC
      db.prepare('DELETE FROM llcs WHERE id = ?').run(targetId);
    })();

    return NextResponse.json({ success: true, message: `LLC "${existing.name}" deleted successfully from ${existing.department}` });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Failed to delete LLC' }, { status: 500 });
  }
}
