import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser, isAdmin, resolveRequestDepartment } from '@/lib/auth';
import { getCroTeams, createCroTeam, getDb } from '@/lib/db';
import { createNotification } from '@/lib/notifications';

export async function GET(request: NextRequest) {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { targetDepartment, isAll } = resolveRequestDepartment(user, request);

  try {
    const teams = getCroTeams(isAll ? null : targetDepartment);
    return NextResponse.json({ teams, department: targetDepartment || 'ALL' });
  } catch (error: any) {
    return NextResponse.json({ error: error.message || 'Failed to fetch teams' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const user = await getAuthUser();
  if (!user || !isAdmin(user.role)) {
    return NextResponse.json({ error: 'Forbidden: Only HOD or Manager can create teams' }, { status: 403 });
  }

  try {
    const body = await request.json();
    const name = body.name?.trim();
    if (!name) {
      return NextResponse.json({ error: 'Team name is required' }, { status: 400 });
    }

    const { targetDepartment } = resolveRequestDepartment(user, request);
    const department = (user.role === 'SUPER_ADMIN' && body.department)
      ? body.department.trim().toUpperCase()
      : (targetDepartment || user.department || 'PRESERVATION');

    const db = getDb();
    const existing = db.prepare('SELECT id FROM cro_teams WHERE LOWER(TRIM(name)) = LOWER(?) AND department = ?').get(name, department);
    if (existing) {
      return NextResponse.json({ error: `A team named "${name}" already exists in ${department}` }, { status: 409 });
    }

    const description = body.description?.trim() || null;
    const croIds = Array.isArray(body.cro_ids) ? body.cro_ids.map(Number) : (Array.isArray(body.croIds) ? body.croIds.map(Number) : []);
    const llcIds = Array.isArray(body.llc_ids) ? body.llc_ids.map(Number) : (Array.isArray(body.llcIds) ? body.llcIds.map(Number) : []);
    const clientIds = Array.isArray(body.client_ids) ? body.client_ids.map(Number) : (Array.isArray(body.clientIds) ? body.clientIds.map(Number) : []);

    const newTeamId = createCroTeam(name, description, croIds, llcIds, department, clientIds);

    createNotification({
      department,
      category: 'admin',
      severity: 'info',
      title: `New CRO Team Created — ${name}`,
      message: `${user.name} created CRO team "${name}" (${croIds.length} member${croIds.length === 1 ? '' : 's'}, ${llcIds.length} LLC${llcIds.length === 1 ? '' : 's'}).`,
      link: '/admin/teams',
      entity_type: 'cro_team',
      entity_id: Number(newTeamId),
      entity_ref: name,
      actor_id: user.id,
      actor_name: user.name,
    });

    return NextResponse.json({ success: true, id: newTeamId, department }, { status: 201 });
  } catch (error: any) {
    return NextResponse.json({ error: error.message || 'Failed to create team' }, { status: 500 });
  }
}

