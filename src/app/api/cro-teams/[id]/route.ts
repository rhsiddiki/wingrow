import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser, isAdmin } from '@/lib/auth';
import { getCroTeamById, updateCroTeam, deleteCroTeam, getDb } from '@/lib/db';

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: NextRequest, context: RouteContext) {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { id } = await context.params;
  const team = getCroTeamById(Number(id));
  if (!team) return NextResponse.json({ error: 'Team not found' }, { status: 404 });

  return NextResponse.json({ team });
}

export async function PUT(request: NextRequest, context: RouteContext) {
  const user = await getAuthUser();
  if (!user || !isAdmin(user.role)) {
    return NextResponse.json({ error: 'Forbidden: Only HOD or Manager can update teams' }, { status: 403 });
  }

  const { id } = await context.params;
  const targetId = Number(id);
  const db = getDb();

  const existing = db.prepare('SELECT id, department FROM cro_teams WHERE id = ?').get(targetId) as { id: number; department: string } | undefined;
  if (!existing) {
    return NextResponse.json({ error: 'Team not found' }, { status: 404 });
  }

  if (user.role !== 'SUPER_ADMIN' && existing.department !== user.department) {
    return NextResponse.json({ error: 'Forbidden: You can only modify teams in your assigned department' }, { status: 403 });
  }

  try {
    const body = await request.json();
    const name = body.name?.trim();
    if (name !== undefined) {
      if (!name) return NextResponse.json({ error: 'Team name cannot be empty' }, { status: 400 });
      const duplicate = db.prepare('SELECT id FROM cro_teams WHERE LOWER(TRIM(name)) = LOWER(?) AND department = ? AND id != ?').get(name, existing.department, targetId);
      if (duplicate) {
        return NextResponse.json({ error: `A team named "${name}" already exists in this department` }, { status: 409 });
      }
    }

    const description = body.description !== undefined ? (body.description?.trim() || null) : undefined;
    const croIds = Array.isArray(body.cro_ids) ? body.cro_ids.map(Number) : (Array.isArray(body.croIds) ? body.croIds.map(Number) : undefined);
    const llcIds = Array.isArray(body.llc_ids) ? body.llc_ids.map(Number) : (Array.isArray(body.llcIds) ? body.llcIds.map(Number) : undefined);
    const clientIds = Array.isArray(body.client_ids) ? body.client_ids.map(Number) : (Array.isArray(body.clientIds) ? body.clientIds.map(Number) : undefined);

    updateCroTeam(targetId, {
      name,
      description,
      croIds,
      llcIds,
      clientIds,
    });

    return NextResponse.json({ success: true });
  } catch (error: any) {
    return NextResponse.json({ error: error.message || 'Failed to update team' }, { status: 500 });
  }
}

export async function DELETE(_request: NextRequest, context: RouteContext) {
  const user = await getAuthUser();
  if (!user || !isAdmin(user.role)) {
    return NextResponse.json({ error: 'Forbidden: Only HOD or Manager can delete teams' }, { status: 403 });
  }

  const { id } = await context.params;
  const targetId = Number(id);
  const db = getDb();

  const existing = db.prepare('SELECT id, name, department FROM cro_teams WHERE id = ?').get(targetId) as { id: number; name: string; department: string } | undefined;
  if (!existing) {
    return NextResponse.json({ error: 'Team not found' }, { status: 404 });
  }

  if (user.role !== 'SUPER_ADMIN' && existing.department !== user.department) {
    return NextResponse.json({ error: 'Forbidden: You can only delete teams in your assigned department' }, { status: 403 });
  }

  try {
    deleteCroTeam(targetId);
    return NextResponse.json({ success: true, message: `Team "${existing.name}" deleted successfully` });
  } catch (error: any) {
    return NextResponse.json({ error: error.message || 'Failed to delete team' }, { status: 500 });
  }
}

