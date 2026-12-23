import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { getDb, getWoContractors, setWoContractors, WorkOrder } from '@/lib/db';
import { ContractorValidationError, normalizeWoContractors } from '@/lib/woContractors';

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: NextRequest, context: RouteContext) {
  const user = await getAuthUser(_request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { id } = await context.params;
  const woId = Number(id);

  const contractors = getWoContractors(woId).map((c: any) => ({
    ...c,
    contractor_name: c.name,
    contractor_phone: c.phone,
  }));
  return NextResponse.json({ success: true, contractors });
}

export async function POST(request: NextRequest, context: RouteContext) {
  const user = await getAuthUser(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { id } = await context.params;
  const woId = Number(id);

  const db = getDb();
  const wo = db.prepare('SELECT id, status, department FROM work_orders WHERE id = ?').get(woId) as WorkOrder | undefined;
  if (!wo) return NextResponse.json({ error: 'Work order not found' }, { status: 404 });

  if (wo.status === 'Paid & Closed' || wo.status === 'Closed') {
    return NextResponse.json({ error: 'Cannot modify contractors on a closed work order' }, { status: 400 });
  }

  try {
    const body = await request.json();
    const mappedContractors = normalizeWoContractors(body?.contractors);

    setWoContractors(woId, mappedContractors);

    const names = mappedContractors.map((c: any) => c.name).filter(Boolean).join(', ');
    db.prepare(`
      INSERT INTO wo_history (wo_id, user_id, action, old_status, new_status, details)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      woId,
      user.id,
      'Updated Assigned Contractors',
      wo.status,
      wo.status,
      `Assigned contractors updated by ${user.name}: ${names || 'None'}`
    );

    // Return contractors mapped back to frontend field names
    const updated = getWoContractors(woId);
    const frontendContractors = updated.map((c: any) => ({
      ...c,
      contractor_name: c.name,
      contractor_phone: c.phone,
    }));
    return NextResponse.json({ success: true, contractors: frontendContractors });
  } catch (err: any) {
    if (err instanceof ContractorValidationError || err instanceof SyntaxError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    return NextResponse.json({ error: err.message || 'Failed to update contractors' }, { status: 500 });
  }
}
