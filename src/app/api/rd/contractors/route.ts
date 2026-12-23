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
    SELECT c.*, l.name as llc_name
    FROM rd_contractors c
    LEFT JOIN llcs l ON c.llc_id = l.id
  `;
  const params: any[] = [];
  const whereClauses: string[] = [];

  const dept = targetDepartment || 'RESIDENTIAL_DEVELOPMENT';
  if (!isAll) {
    whereClauses.push('c.department = ?');
    params.push(dept);
  }

  if (filterLlcId) {
    whereClauses.push('c.llc_id = ?');
    params.push(filterLlcId);
  }

  // If user is not HOD/Manager/SuperAdmin, they can only view contractors/crews for their assigned LLC(s)
  if (!isHodOrManager) {
    whereClauses.push(`
      c.llc_id IN (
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

  query += ' ORDER BY c.name ASC';
  const contractors = db.prepare(query).all(...params);

  return NextResponse.json({ contractors });
}

export async function POST(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const isHodOrManager = user.role === 'SUPER_ADMIN' || user.role === 'HOD' || user.role === 'MANAGER' || user.role === 'BDO_MANAGER';
  const isRdUser = user.department === 'RESIDENTIAL_DEVELOPMENT' || isHodOrManager;
  if (!isRdUser) {
    return NextResponse.json({ error: 'Forbidden: Only Residential Development users or Admins can onboard contractors and crews' }, { status: 403 });
  }

  try {
    const body = await request.json();
    const name = body.name?.trim();
    const trade = body.trade?.trim();
    const llcId = body.llc_id ? Number(body.llc_id) : null;
    const leadContact = body.lead_contact?.trim() || null;
    const phone = body.phone?.trim() || null;
    const email = body.email?.trim() || null;
    const activeSites = Number(body.active_sites) || 0;
    const rating = body.rating !== undefined ? Number(body.rating) : 5.0;
    const insuranceStatus = body.insurance_status?.trim() || 'Verified';
    const notes = body.notes?.trim() || null;

    if (!name || !trade) {
      return NextResponse.json({ error: 'Contractor / Crew Name and Primary Trade are required' }, { status: 400 });
    }

    if (!llcId) {
      return NextResponse.json({ error: 'An LLC is required. Contractors & Residential Crews must be based on an LLC.' }, { status: 400 });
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
        return NextResponse.json({ error: 'Forbidden: You can only add contractors and crews for an LLC you belong to.' }, { status: 403 });
      }
    }

    const { targetDepartment } = resolveRequestDepartment(user, request);
    const department = targetLlc.department || targetDepartment || 'RESIDENTIAL_DEVELOPMENT';
    const paymentMethod = body.payment_method?.trim() || 'Zelle';
    const paymentDetails = body.payment_details?.trim() || null;

    const result = db.prepare(`
      INSERT INTO rd_contractors (
        name, trade, llc_id, lead_contact, phone, email, active_sites, rating, insurance_status, notes, department, payment_method, payment_details
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(name, trade, llcId, leadContact, phone, email, activeSites, rating, insuranceStatus, notes, department, paymentMethod, paymentDetails);

    const newId = result.lastInsertRowid;
    const contractor = db.prepare(`
      SELECT c.*, l.name as llc_name
      FROM rd_contractors c
      LEFT JOIN llcs l ON c.llc_id = l.id
      WHERE c.id = ?
    `).get(newId) as any;

    createNotification({
      department,
      category: 'contractor',
      severity: 'info',
      title: `New Contractor Onboarded — ${name}`,
      message: `${user.name} onboarded ${name} (${trade})${targetLlc?.name ? ` [${targetLlc.name}]` : ''}.`,
      link: '/rd/contractors',
      entity_type: 'rd_contractor',
      entity_id: Number(newId),
      entity_ref: name,
      actor_id: user.id,
      actor_name: user.name,
    });

    return NextResponse.json({ success: true, contractor }, { status: 201 });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Failed to onboard contractor' }, { status: 500 });
  }
}
