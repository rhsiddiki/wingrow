import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser, isAdmin, resolveRequestDepartment } from '@/lib/auth';
import { getDb, User } from '@/lib/db';
import { hashSync } from 'bcryptjs';
import { createNotification, initNewUserNotificationWatermark } from '@/lib/notifications';

export async function GET(request: NextRequest) {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { targetDepartment, isAll } = resolveRequestDepartment(user, request);
  const db = getDb();

  let query = 'SELECT id, name, email, role, department, active, created_at FROM users';
  const params: any[] = [];
  const whereClauses: string[] = [];

  if (user.role !== 'SUPER_ADMIN') {
    // Super admin should not be listed for any other user
    whereClauses.push("role != 'SUPER_ADMIN'");
    whereClauses.push("department = ?");
    params.push(targetDepartment || user.department || 'PRESERVATION');
  } else {
    // Current user is SUPER_ADMIN
    if (!isAll && targetDepartment) {
      if (targetDepartment === 'ALL') {
        whereClauses.push("department = 'ALL'");
      } else {
        // Super admin should not be listed for any of the department
        whereClauses.push("department = ? AND role != 'SUPER_ADMIN'");
        params.push(targetDepartment);
      }
    }
  }

  if (whereClauses.length > 0) {
    query += ` WHERE ${whereClauses.join(' AND ')}`;
  }

  query += ' ORDER BY role, name';
  const users = db.prepare(query).all(...params) as any[];

  for (const u of users) {
    if (u.role === 'CRO') {
      u.llcs = db.prepare(`
        SELECT l.id, l.name FROM llc_cro_assignments a
        JOIN llcs l ON a.llc_id = l.id
        WHERE a.cro_id = ?
      `).all(u.id);
    }
  }

  // Filter bdos and cros for active users strictly in this department context
  const activeUsers = users.filter(u => u.active === 1);
  const bdos = activeUsers.filter(u => u.role === 'BDO');
  const cros = activeUsers.filter(u => u.role === 'CRO');

  return NextResponse.json({ users, bdos, cros, department: targetDepartment || 'ALL' });
}

export async function POST(request: NextRequest) {
  const user = await getAuthUser();
  if (!user || !isAdmin(user.role)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  try {
    const body = await request.json();
    const name = body.name?.trim();
    const email = body.email?.trim().toLowerCase();
    const password = body.password?.trim();
    const role = body.role?.trim();
    const isSuper = user.role === 'SUPER_ADMIN';

    const { targetDepartment } = resolveRequestDepartment(user, request);
    const department = isSuper 
      ? (body.department?.trim() || targetDepartment || 'ALL') 
      : (user.department || 'PRESERVATION');

    if (!name || !email || !password || !role) {
      return NextResponse.json({ error: 'All fields are required' }, { status: 400 });
    }
    if (!['SUPER_ADMIN', 'HOD', 'MANAGER', 'BDO_MANAGER', 'BDO', 'CRO', 'ACCOUNTS', 'OFFICER'].includes(role)) {
      return NextResponse.json({ error: 'Invalid role' }, { status: 400 });
    }
    if (department === 'IT_SYSTEMS' && !['OFFICER', 'HOD', 'SUPER_ADMIN'].includes(role)) {
      return NextResponse.json({ error: 'IT & Systems department staff must be assigned the Officer role.' }, { status: 400 });
    }
    if (role === 'OFFICER' && department !== 'IT_SYSTEMS' && department !== 'ALL') {
      return NextResponse.json({ error: 'The Officer role is dedicated strictly to the IT & Systems department.' }, { status: 400 });
    }
    if ((role === 'BDO' || role === 'BDO_MANAGER') && (department === 'RESIDENTIAL_DEVELOPMENT' || department === 'COMMERCIAL' || department === 'IT_SYSTEMS')) {
      return NextResponse.json({ error: 'BDO and BDO Manager roles only exist in the Preservation department.' }, { status: 400 });
    }
    if (!isSuper && (role === 'SUPER_ADMIN' || role === 'HOD')) {
      return NextResponse.json({ error: 'Only Super Admins can create HOD or Super Admin accounts' }, { status: 403 });
    }

    const db = getDb();
    const existing = db.prepare('SELECT id FROM users WHERE LOWER(TRIM(email)) = ?').get(email) as User | undefined;
    if (existing) {
      return NextResponse.json({ error: 'Email already exists' }, { status: 409 });
    }

    const hashedPassword = hashSync(password, 10);
    const result = db.prepare('INSERT INTO users (name, email, password, role, department, active) VALUES (?, ?, ?, ?, ?, 1)').run(name, email, hashedPassword, role, department);
    const newUserId = Number(result.lastInsertRowid);
    initNewUserNotificationWatermark(newUserId);

    createNotification({
      department: department === 'ALL' ? 'IT_SYSTEMS' : department,
      category: 'admin',
      severity: 'info',
      title: `New User Account Created — ${name}`,
      message: `${user.name} created user "${name}" (${email}) with role ${role}.`,
      link: '/admin/users',
      entity_type: 'user',
      entity_id: newUserId,
      entity_ref: name,
      actor_id: user.id,
      actor_name: user.name,
    });

    return NextResponse.json({ id: newUserId, name, email, role, department }, { status: 201 });
  } catch {
    return NextResponse.json({ error: 'Server error' }, { status: 500 });
  }
}
