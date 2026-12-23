import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser, isAdmin } from '@/lib/auth';
import { getDb, User } from '@/lib/db';
import { hashSync } from 'bcryptjs';

type RouteContext = { params: Promise<{ id: string }> };

export async function PUT(request: NextRequest, context: RouteContext) {
  const user = await getAuthUser();
  if (!user || !isAdmin(user.role)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const { id } = await context.params;
  const targetId = Number(id);
  const body = await request.json();
  const db = getDb();

  const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(targetId) as User | undefined;
  if (!existing) return NextResponse.json({ error: 'User not found' }, { status: 404 });

  // Non-super-admins can only manage users within their own department
  if (user.role !== 'SUPER_ADMIN') {
    if (existing.department !== user.department) {
      return NextResponse.json({ error: 'Forbidden: You can only modify users within your own department' }, { status: 403 });
    }
    if (existing.role === 'SUPER_ADMIN') {
      return NextResponse.json({ error: 'Forbidden: Cannot modify Super Admin accounts' }, { status: 403 });
    }
    if (existing.role === 'HOD' && targetId !== user.id) {
      return NextResponse.json({ error: 'Forbidden: Cannot modify other HOD accounts' }, { status: 403 });
    }
  }

  // Update email if provided
  if (body.email && body.email.trim().toLowerCase() !== existing.email.toLowerCase()) {
    const emailCandidate = body.email.trim();
    const duplicate = db.prepare('SELECT id FROM users WHERE LOWER(email) = LOWER(?) AND id != ?').get(emailCandidate, targetId);
    if (duplicate) {
      return NextResponse.json({ error: 'Email is already in use by another user' }, { status: 409 });
    }
    db.prepare('UPDATE users SET email = ? WHERE id = ?').run(emailCandidate.toLowerCase(), targetId);
  }

  // Update name if provided
  if (body.name && body.name.trim()) {
    db.prepare('UPDATE users SET name = ? WHERE id = ?').run(body.name.trim(), targetId);
  }

  // Validate BDO restriction
  const targetRole = body.role || existing.role;
  const targetDept = body.department !== undefined
    ? (user.role === 'SUPER_ADMIN' ? (body.department || 'ALL') : user.department)
    : existing.department;

  if ((targetRole === 'BDO' || targetRole === 'BDO_MANAGER') && (targetDept === 'RESIDENTIAL_DEVELOPMENT' || targetDept === 'COMMERCIAL' || targetDept === 'IT_SYSTEMS')) {
    return NextResponse.json({ error: 'BDO and BDO Manager roles only exist in the Preservation department.' }, { status: 400 });
  }

  if (targetDept === 'IT_SYSTEMS' && !['OFFICER', 'HOD', 'SUPER_ADMIN'].includes(targetRole)) {
    return NextResponse.json({ error: 'IT & Systems department staff must be assigned the Officer role.' }, { status: 400 });
  }

  if (targetRole === 'OFFICER' && targetDept !== 'IT_SYSTEMS' && targetDept !== 'ALL') {
    return NextResponse.json({ error: 'The Officer role is dedicated strictly to the IT & Systems department.' }, { status: 400 });
  }

  // Update role if provided
  if (body.role) {
    if (!['SUPER_ADMIN', 'HOD', 'MANAGER', 'BDO_MANAGER', 'BDO', 'CRO', 'ACCOUNTS', 'OFFICER'].includes(body.role)) {
      return NextResponse.json({ error: 'Invalid role' }, { status: 400 });
    }
    if (user.role !== 'SUPER_ADMIN' && ['SUPER_ADMIN', 'HOD'].includes(body.role)) {
      return NextResponse.json({ error: 'Forbidden: Only Super Admin can assign HOD or Super Admin roles' }, { status: 403 });
    }
    db.prepare('UPDATE users SET role = ? WHERE id = ?').run(body.role, targetId);
  }

  // Update department if provided
  if (body.department !== undefined) {
    if (user.role === 'SUPER_ADMIN') {
      db.prepare('UPDATE users SET department = ? WHERE id = ?').run(body.department || 'ALL', targetId);
    } else {
      // Non-super-admins cannot transfer users out of their department
      db.prepare('UPDATE users SET department = ? WHERE id = ?').run(user.department, targetId);
    }
  }

  // Update active status if provided
  if (body.active !== undefined) {
    db.prepare('UPDATE users SET active = ? WHERE id = ?').run(body.active ? 1 : 0, targetId);
  }

  // Update password if provided
  if (body.password && typeof body.password === 'string' && body.password.trim().length > 0) {
    const hashedPassword = hashSync(body.password.trim(), 10);
    db.prepare('UPDATE users SET password = ? WHERE id = ?').run(hashedPassword, targetId);
  }

  // Update assigned LLCs (e.g. for CRO) if provided
  if (Array.isArray(body.llc_ids)) {
    db.transaction(() => {
      db.prepare('DELETE FROM llc_cro_assignments WHERE cro_id = ?').run(targetId);
      const insertStmt = db.prepare('INSERT OR IGNORE INTO llc_cro_assignments (llc_id, cro_id) VALUES (?, ?)');
      for (const llcId of body.llc_ids) {
        insertStmt.run(Number(llcId), targetId);
      }
    })();
  }

  return NextResponse.json({ success: true });
}

export async function DELETE(_request: NextRequest, context: RouteContext) {
  const user = await getAuthUser();
  if (!user || !isAdmin(user.role)) {
    return NextResponse.json({ error: 'Forbidden: Only HOD or Manager can delete users' }, { status: 403 });
  }

  const { id } = await context.params;
  const targetId = Number(id);

  if (targetId === user.id) {
    return NextResponse.json({ error: 'You cannot delete your own account' }, { status: 400 });
  }

  const db = getDb();
  const existing = db.prepare('SELECT id, name, role, department FROM users WHERE id = ?').get(targetId) as { id: number; name: string; role: string; department: string } | undefined;
  if (!existing) return NextResponse.json({ error: 'User not found' }, { status: 404 });

  // Non-super-admins can only delete non-privileged users within their own department
  if (user.role !== 'SUPER_ADMIN') {
    if (existing.department !== user.department) {
      return NextResponse.json({ error: 'Forbidden: You can only delete users within your own department' }, { status: 403 });
    }
    if (existing.role === 'SUPER_ADMIN' || existing.role === 'HOD') {
      return NextResponse.json({ error: 'Forbidden: Cannot delete HOD or Super Admin accounts' }, { status: 403 });
    }
  }

  try {
    db.transaction(() => {
      // Remove assignments
      db.prepare('DELETE FROM llc_cro_assignments WHERE cro_id = ?').run(targetId);
      // Unlink work orders
      db.prepare('UPDATE work_orders SET assigned_bdo_id = NULL WHERE assigned_bdo_id = ?').run(targetId);
      db.prepare('UPDATE work_orders SET assigned_cro_id = NULL WHERE assigned_cro_id = ?').run(targetId);
      db.prepare('UPDATE work_orders SET assigned_by_id = NULL WHERE assigned_by_id = ?').run(targetId);
      // Delete user comments & history
      db.prepare('DELETE FROM wo_comments WHERE user_id = ?').run(targetId);
      db.prepare('DELETE FROM wo_history WHERE user_id = ?').run(targetId);
      // Delete user
      db.prepare('DELETE FROM users WHERE id = ?').run(targetId);
    })();

    return NextResponse.json({ success: true, message: `User ${existing.name} was deleted.` });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Failed to delete user' }, { status: 500 });
  }
}
