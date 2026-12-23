import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser, isAdmin, resolveRequestDepartment } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { createNotification } from '@/lib/notifications';

export async function GET(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { targetDepartment, isAll } = resolveRequestDepartment(user, request);
  const db = getDb();

  const isHodOrManager = user.role === 'SUPER_ADMIN' || user.role === 'HOD' || user.role === 'MANAGER' || user.role === 'BDO_MANAGER';
  const url = new URL(request.url);
  const filterLlcId = url.searchParams.get('llc_id') ? Number(url.searchParams.get('llc_id')) : null;

  let query = `
    SELECT p.*, l.name as llc_name
    FROM rd_permits p
    LEFT JOIN llcs l ON p.llc_id = l.id
  `;
  const params: any[] = [];
  const whereClauses: string[] = [];

  const dept = targetDepartment || 'RESIDENTIAL_DEVELOPMENT';
  if (!isAll) {
    whereClauses.push('p.department = ?');
    params.push(dept);
  }

  if (filterLlcId) {
    whereClauses.push('p.llc_id = ?');
    params.push(filterLlcId);
  }

  // If user is not HOD/Manager/SuperAdmin, they can only view permits assigned or created to the LLC they belong to
  if (!isHodOrManager) {
    whereClauses.push(`
      p.llc_id IN (
        SELECT llc_id FROM llc_cro_assignments WHERE cro_id = ?
        UNION
        SELECT l2.id FROM llcs l2
        JOIN cro_team_members ctm ON l2.team_id = ctm.team_id
        WHERE ctm.cro_id = ?
      )
    `);
    params.push(user.id, user.id);
  }

  if (whereClauses.length > 0) {
    query += ' WHERE ' + whereClauses.join(' AND ');
  }

  query += ' ORDER BY p.created_at DESC';
  const permits = db.prepare(query).all(...params);

  return NextResponse.json({ permits });
}

export async function POST(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const isHodOrManager = user.role === 'SUPER_ADMIN' || user.role === 'HOD' || user.role === 'MANAGER' || user.role === 'BDO_MANAGER';
  const isRdUser = user.department === 'RESIDENTIAL_DEVELOPMENT' || isHodOrManager;
  if (!isRdUser) {
    return NextResponse.json({ error: 'Forbidden: Only Residential Development users or Admins can log municipal permits' }, { status: 403 });
  }

  try {
    const body = await request.json();
    const permitNo = body.permit_no?.trim();
    const project = body.project?.trim();
    const type = body.type?.trim();
    const llcId = body.llc_id ? Number(body.llc_id) : null;
    const status = body.status?.trim() || 'Under Review';
    const authority = body.authority?.trim() || null;
    const submitted = body.submitted?.trim() || new Date().toISOString().split('T')[0];
    const target = body.target?.trim() || null;
    const notes = body.notes?.trim() || null;

    if (!permitNo || !project || !type) {
      return NextResponse.json({ error: 'Permit Number, Project/Lot, and Permit Type are required.' }, { status: 400 });
    }

    if (!llcId) {
      return NextResponse.json({ error: 'An LLC is required. Plans & Municipal Permits must be assigned to an LLC.' }, { status: 400 });
    }

    const db = getDb();

    // Verify LLC exists
    const targetLlc = db.prepare('SELECT id, name, department, team_id FROM llcs WHERE id = ?').get(llcId) as any;
    if (!targetLlc) {
      return NextResponse.json({ error: 'Selected LLC not found' }, { status: 404 });
    }

    // Permission: If not HOD/Manager/SuperAdmin, verify user is an LLC team member
    if (!isHodOrManager) {
      const isMember = Boolean(db.prepare(`
        SELECT 1 FROM llc_cro_assignments WHERE llc_id = ? AND cro_id = ?
        UNION
        SELECT 1 FROM cro_team_members WHERE team_id = ? AND cro_id = ?
      `).get(llcId, user.id, targetLlc.team_id || -1, user.id));

      if (!isMember) {
        return NextResponse.json({ error: 'Forbidden: You can only create plans & municipal permits for an LLC you belong to.' }, { status: 403 });
      }
    }

    const { targetDepartment } = resolveRequestDepartment(user, request);
    const department = targetLlc.department || targetDepartment || 'RESIDENTIAL_DEVELOPMENT';

    const result = db.prepare(`
      INSERT INTO rd_permits (
        permit_no, project, type, llc_id, status, authority, submitted, target, notes, department
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(permitNo, project, type, llcId, status, authority, submitted, target, notes, department);

    const permit = db.prepare(`
      SELECT p.*, l.name as llc_name
      FROM rd_permits p
      LEFT JOIN llcs l ON p.llc_id = l.id
      WHERE p.id = ?
    `).get(result.lastInsertRowid) as any;

    createNotification({
      department,
      category: 'permit',
      severity: 'info',
      title: `New Permit Logged — ${permitNo}`,
      message: `${user.name} logged ${type} permit "${permitNo}" for ${project} (${status})${targetLlc?.name ? ` [${targetLlc.name}]` : ''}.`,
      link: '/rd/permits',
      entity_type: 'rd_permit',
      entity_id: Number(result.lastInsertRowid),
      entity_ref: permitNo,
      actor_id: user.id,
      actor_name: user.name,
    });

    return NextResponse.json({ success: true, permit }, { status: 201 });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Failed to log permit' }, { status: 500 });
  }
}
