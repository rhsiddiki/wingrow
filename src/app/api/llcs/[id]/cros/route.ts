import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser, isAdmin } from '@/lib/auth';
import { getDb, getLlcCros, setLlcCros } from '@/lib/db';

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: NextRequest, context: RouteContext) {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { id } = await context.params;
  const cros = getLlcCros(Number(id));
  return NextResponse.json({ cros });
}

export async function POST(request: NextRequest, context: RouteContext) {
  const user = await getAuthUser();
  if (!user || !isAdmin(user.role)) return NextResponse.json({ error: 'Forbidden: HOD/Manager only' }, { status: 403 });

  const { id } = await context.params;
  const body = await request.json();
  const { cro_ids } = body;

  if (!Array.isArray(cro_ids)) {
    return NextResponse.json({ error: 'cro_ids array is required' }, { status: 400 });
  }

  setLlcCros(Number(id), cro_ids.map(Number));
  const updatedCros = getLlcCros(Number(id));

  return NextResponse.json({ success: true, cros: updatedCros });
}
