import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser, isAdmin, resolveRequestDepartment } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { createNotification } from '@/lib/notifications';

export async function GET(request: NextRequest) {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { targetDepartment, isAll } = resolveRequestDepartment(user, request);
  const db = getDb();

  const activeOnly = ['1', 'true'].includes((request.nextUrl.searchParams.get('active_only') || '').toLowerCase());

  let query = `
    SELECT c.*, COALESCE(c.active, 1) as active, COUNT(wo.id) as wo_count
    FROM clients c
    LEFT JOIN work_orders wo ON wo.client_id = c.id AND (wo.department = c.department OR (wo.department IS NULL AND c.department = 'PRESERVATION'))
  `;
  const params: any[] = [];
  const conditions: string[] = [];

  if (!isAll && targetDepartment) {
    conditions.push(`c.department = ?`);
    params.push(targetDepartment);
  }
  if (activeOnly) {
    conditions.push(`COALESCE(c.active, 1) = 1`);
  }
  if (conditions.length > 0) {
    query += ` WHERE ${conditions.join(' AND ')}`;
  }

  query += ` GROUP BY c.id ORDER BY c.name`;

  const clients = db.prepare(query).all(...params);
  return NextResponse.json({ clients, department: targetDepartment || 'ALL' });
}

export async function POST(request: NextRequest) {
  const user = await getAuthUser();
  if (!user || !isAdmin(user.role)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const body = await request.json();
  const name = body.name?.trim();
  if (!name) return NextResponse.json({ error: 'Client name is required' }, { status: 400 });

  const { targetDepartment } = resolveRequestDepartment(user, request);
  const department = (user.role === 'SUPER_ADMIN' && body.department)
    ? body.department.trim().toUpperCase()
    : (targetDepartment || 'PRESERVATION');

  const db = getDb();
  try {
    const existing = db.prepare('SELECT id FROM clients WHERE LOWER(TRIM(name)) = LOWER(?) AND department = ?').get(name, department);
    if (existing) {
      return NextResponse.json({ error: `Client "${name}" already exists in ${department}` }, { status: 409 });
    }

    const result = db.prepare('INSERT INTO clients (name, department) VALUES (?, ?)').run(name, department);
    createNotification({
      department,
      category: 'admin',
      severity: 'info',
      title: `New Client Added — ${name}`,
      message: `${user.name} added client "${name}" in ${department}.`,
      link: '/admin/clients',
      entity_type: 'client',
      entity_id: Number(result.lastInsertRowid),
      entity_ref: name,
      actor_id: user.id,
      actor_name: user.name,
    });
    // Asynchronously trigger Teams Watcher so any pending work orders waiting for this client are created immediately
    if (department === 'PRESERVATION') {
      import('@/lib/teamsWatcherService').then(m => m.triggerTeamsWatcherCheck()).catch(() => {});
    }
    return NextResponse.json({ id: result.lastInsertRowid, name, department }, { status: 201 });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Client already exists' }, { status: 409 });
  }
}
