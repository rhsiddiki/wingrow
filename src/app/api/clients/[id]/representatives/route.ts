import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { getDb, getClientRepresentatives, addClientRepresentative, deleteClientRepresentative } from '@/lib/db';

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: NextRequest, context: RouteContext) {
  const user = await getAuthUser(_request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { id } = await context.params;
  const clientId = Number(id);
  if (!clientId || isNaN(clientId)) {
    return NextResponse.json({ error: 'Invalid client ID' }, { status: 400 });
  }

  const representatives = getClientRepresentatives(clientId);
  return NextResponse.json({ success: true, representatives });
}

export async function POST(request: NextRequest, context: RouteContext) {
  const user = await getAuthUser(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { id } = await context.params;
  const clientId = Number(id);
  if (!clientId || isNaN(clientId)) {
    return NextResponse.json({ error: 'Invalid client ID' }, { status: 400 });
  }

  const db = getDb();
  const client = db.prepare('SELECT id, name FROM clients WHERE id = ?').get(clientId) as { id: number; name: string } | undefined;
  if (!client) {
    return NextResponse.json({ error: 'Client not found' }, { status: 404 });
  }

  try {
    const body = await request.json();
    const name = body.name?.trim();
    if (!name) {
      return NextResponse.json({ error: 'Representative name is required' }, { status: 400 });
    }

    const email = body.email?.trim() || null;
    const phone = body.phone?.trim() || null;
    const role_or_title = (body.role_or_title || body.role || body.title)?.trim() || null;
    const notes = body.notes?.trim() || null;

    const repId = addClientRepresentative({
      client_id: clientId,
      name,
      email,
      phone,
      role_or_title,
      notes,
      created_by: user.id,
    });

    const representatives = getClientRepresentatives(clientId);
    const createdRep = representatives.find(r => r.id === repId);

    return NextResponse.json({
      success: true,
      representative: createdRep,
      representatives
    }, { status: 201 });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Failed to add client representative' }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest, context: RouteContext) {
  const user = await getAuthUser(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { id } = await context.params;
  const clientId = Number(id);

  const url = new URL(request.url);
  const repId = Number(url.searchParams.get('rep_id') || url.searchParams.get('id'));

  if (!repId || isNaN(repId)) {
    return NextResponse.json({ error: 'Valid representative ID (rep_id) is required' }, { status: 400 });
  }

  deleteClientRepresentative(repId);
  const representatives = getClientRepresentatives(clientId);
  return NextResponse.json({ success: true, representatives });
}
