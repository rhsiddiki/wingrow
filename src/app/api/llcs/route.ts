import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser, isAdmin, resolveRequestDepartment } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { createNotification } from '@/lib/notifications';

// LLCs endpoint with document counts and team assignments
export async function GET(request: NextRequest) {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { targetDepartment, isAll } = resolveRequestDepartment(user, request);
  const db = getDb();

  const activeOnly = ['1', 'true'].includes((request.nextUrl.searchParams.get('active_only') || '').toLowerCase());

  let query = `
    SELECT l.*, COALESCE(l.active, 1) as active, t.name as team_name, COUNT(DISTINCT wo.id) as wo_count,
      (SELECT COUNT(*) FROM llc_documents ld WHERE ld.llc_id = l.id) as document_count
    FROM llcs l
    LEFT JOIN cro_teams t ON l.team_id = t.id
    LEFT JOIN work_orders wo ON wo.llc_id = l.id AND (wo.department = l.department OR (wo.department IS NULL AND l.department = 'PRESERVATION'))
  `;
  const params: any[] = [];

  const conditions: string[] = [];

  if (!isAll && targetDepartment) {
    conditions.push(`l.department = ?`);
    params.push(targetDepartment);
  }

  if (activeOnly) {
    conditions.push(`COALESCE(l.active, 1) = 1`);
  }

  if (user.role === 'CRO') {
    conditions.push(`(
      l.team_id IN (SELECT team_id FROM cro_team_members WHERE cro_id = ?)
      OR l.id IN (SELECT llc_id FROM llc_cro_assignments WHERE cro_id = ?)
    )`);
    params.push(user.id, user.id);
  }

  if (conditions.length > 0) {
    query += ` WHERE ${conditions.join(' AND ')}`;
  }

  query += ` GROUP BY l.id ORDER BY l.name`;

  const llcs = db.prepare(query).all(...params) as any[];

  let assignQuery = `
    SELECT a.llc_id, u.id as cro_id, u.name as cro_name, u.email as cro_email, u.department as cro_department
    FROM llc_cro_assignments a
    JOIN users u ON a.cro_id = u.id
    WHERE u.active = 1
  `;
  const assignParams: any[] = [];

  if (!isAll && targetDepartment) {
    assignQuery += ` AND (u.department = ? OR u.department = 'ALL')`;
    assignParams.push(targetDepartment);
  }

  assignQuery += `
    UNION
    SELECT l.id as llc_id, u.id as cro_id, u.name as cro_name, u.email as cro_email, u.department as cro_department
    FROM llcs l
    JOIN cro_team_members ctm ON l.team_id = ctm.team_id
    JOIN users u ON ctm.cro_id = u.id
    WHERE u.active = 1
  `;

  if (!isAll && targetDepartment) {
    assignQuery += ` AND (u.department = ? OR u.department = 'ALL')`;
    assignParams.push(targetDepartment);
  }

  assignQuery += ` ORDER BY cro_name`;
  const assignments = db.prepare(assignQuery).all(...assignParams) as any[];

  const llcMap = new Map<number, any[]>();
  for (const a of assignments) {
    if (!llcMap.has(a.llc_id)) llcMap.set(a.llc_id, []);
    llcMap.get(a.llc_id)!.push({ id: a.cro_id, name: a.cro_name, email: a.cro_email, department: a.cro_department });
  }

  // Fetch client-specific discounts per LLC
  const discounts = db.prepare(`
    SELECT lcd.llc_id, lcd.client_id, COALESCE(c.name, 'Client #' || lcd.client_id) as client_name, lcd.discount_rate
    FROM llc_client_discounts lcd
    LEFT JOIN clients c ON lcd.client_id = c.id
    ORDER BY c.name ASC
  `).all() as any[];

  const discountMap = new Map<number, any[]>();
  for (const d of discounts) {
    if (!discountMap.has(d.llc_id)) discountMap.set(d.llc_id, []);
    discountMap.get(d.llc_id)!.push({
      client_id: d.client_id,
      client_name: d.client_name,
      discount_rate: d.discount_rate
    });
  }

  for (const llc of llcs) {
    llc.cros = llcMap.get(llc.id) || [];
    llc.client_discounts = discountMap.get(llc.id) || [];
  }

  return NextResponse.json({ llcs, department: targetDepartment || 'ALL' });
}

export async function POST(request: NextRequest) {
  const user = await getAuthUser();
  if (!user || !isAdmin(user.role)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const body = await request.json();
  const name = body.name?.trim();
  if (!name) return NextResponse.json({ error: 'LLC Name is required' }, { status: 400 });

  const { targetDepartment } = resolveRequestDepartment(user, request);
  const department = (user.role === 'SUPER_ADMIN' && body.department)
    ? body.department.trim().toUpperCase()
    : (targetDepartment || 'PRESERVATION');

  const teamId = body.team_id ? Number(body.team_id) : null;
  const db = getDb();

  try {
    const existing = db.prepare('SELECT id FROM llcs WHERE LOWER(TRIM(name)) = LOWER(?) AND department = ?').get(name, department);
    if (existing) {
      return NextResponse.json({ error: `An LLC named "${name}" already exists in ${department}` }, { status: 409 });
    }

    const ownerName = body.owner_name?.trim() || null;
    const ownerEmail = body.owner_email?.trim() || null;
    const llcEmail = body.llc_email?.trim() || null;
    const discountRate = (body.discount_rate !== undefined && body.discount_rate !== null && body.discount_rate !== '')
      ? Number(body.discount_rate) : null;
    const ppwAutomationEnabled = body.ppw_automation_enabled ? 1 : 0;
    const ppwWebhookUrl = body.ppw_webhook_url?.trim() || null;
    const ppwApiKey = body.ppw_api_key?.trim() || null;

    const result = db.prepare('INSERT INTO llcs (name, department, team_id, owner_name, owner_email, llc_email, discount_rate, ppw_automation_enabled, ppw_webhook_url, ppw_api_key) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(name, department, teamId, ownerName, ownerEmail, llcEmail, discountRate, ppwAutomationEnabled, ppwWebhookUrl, ppwApiKey);
    const newLlcId = Number(result.lastInsertRowid);

    createNotification({
      department,
      category: 'admin',
      severity: 'info',
      title: `New LLC Created — ${name}`,
      message: `${user.name} created LLC entity "${name}" in ${department}.`,
      link: '/admin/llcs',
      entity_type: 'llc',
      entity_id: newLlcId,
      entity_ref: name,
      actor_id: user.id,
      actor_name: user.name,
    });

    if (Array.isArray(body.cro_ids) && body.cro_ids.length > 0) {
      const insertCro = db.prepare('INSERT OR IGNORE INTO llc_cro_assignments (llc_id, cro_id) VALUES (?, ?)');
      for (const croId of body.cro_ids) {
        insertCro.run(newLlcId, Number(croId));
      }
    }

    if (Array.isArray(body.client_discounts) && body.client_discounts.length > 0) {
      const { setLlcClientDiscounts } = await import('@/lib/db');
      setLlcClientDiscounts(newLlcId, body.client_discounts);
    }

    if (teamId) {
      db.prepare('UPDATE work_orders SET assigned_team_id = ? WHERE llc_id = ? AND (department = ? OR (department IS NULL AND ? = \'PRESERVATION\'))').run(teamId, newLlcId, department, department);
    }

    if (department === 'PRESERVATION') {
      import('@/lib/teamsWatcherService').then(m => m.triggerTeamsWatcherCheck()).catch(() => {});
    }

    return NextResponse.json({ id: newLlcId, name, department, team_id: teamId }, { status: 201 });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'LLC already exists' }, { status: 409 });
  }
}
