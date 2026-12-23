import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { getDb } from '@/lib/db';

export async function GET(request: NextRequest) {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const db = getDb();
  const { searchParams } = new URL(request.url);
  const address = searchParams.get('address');

  if (!address || !address.trim()) {
    return NextResponse.json({ error: 'Address parameter is required' }, { status: 400 });
  }

  const cleanAddress = address.trim();

  if (cleanAddress.toLowerCase().includes('pending verification')) {
    return NextResponse.json({
      address: cleanAddress,
      totalCount: 0,
      activeCount: 0,
      completedCount: 0,
      totalRevenue: 0,
      workOrders: [],
      clients: [],
      llcs: [],
      workTypes: []
    });
  }

  let query = `
    SELECT 
      wo.id,
      wo.wo_number,
      wo.address,
      wo.priority,
      wo.status,
      wo.work_type,
      wo.invoice_amount,
      wo.in_field_submitted,
      wo.ppw,
      wo.ppw_date,
      wo.rfo_date,
      wo.due_date,
      wo.created_at,
      wo.updated_at,
      c.name as client_name,
      l.name as llc_name,
      bdo.name as bdo_name,
      cro.name as cro_name
    FROM work_orders wo
    LEFT JOIN clients c ON wo.client_id = c.id
    LEFT JOIN llcs l ON wo.llc_id = l.id
    LEFT JOIN users bdo ON wo.assigned_bdo_id = bdo.id
    LEFT JOIN users cro ON wo.assigned_cro_id = cro.id
    WHERE (LOWER(TRIM(wo.address)) = LOWER(TRIM(?))
       OR LOWER(wo.address) LIKE LOWER(?))
  `;
  const params: any[] = [cleanAddress, `%${cleanAddress}%`];

  if (user.role === 'CRO') {
    const isPreservation = user.department === 'PRESERVATION' || !user.department;
    if (isPreservation) {
      query += ` AND wo.llc_id IN (
        SELECT llc_id FROM llc_cro_assignments WHERE cro_id = ?
        UNION
        SELECT l.id FROM llcs l JOIN cro_team_members ctm ON l.team_id = ctm.team_id WHERE ctm.cro_id = ?
      )`;
      params.push(user.id, user.id);
    }
  }

  query += ` ORDER BY wo.created_at DESC`;

  const workOrders = db.prepare(query).all(...params) as any[];

  // Compute stats for this property address
  let totalInvoice = 0;
  let completedCount = 0;
  let activeCount = 0;
  let inFieldCount = 0;

  const clientsSet = new Set<string>();
  const llcsSet = new Set<string>();

  for (const wo of workOrders) {
    if (wo.invoice_amount) totalInvoice += Number(wo.invoice_amount);
    if (['Paid & Closed', 'Closed', 'Cancelled', 'Submitted', 'Re-Submitted', 'Re-submitted', 'Completion, Submitted Only'].includes(wo.status)) {
      completedCount++;
    } else {
      activeCount++;
    }
    if (wo.in_field_submitted === 1 || wo.status === 'In field Submitted' || wo.status === 'In field Submission') {
      inFieldCount++;
    }
    if (wo.client_name) clientsSet.add(wo.client_name);
    if (wo.llc_name) llcsSet.add(wo.llc_name);
  }

  return NextResponse.json({
    address: cleanAddress,
    stats: {
      totalCount: workOrders.length,
      activeCount,
      completedCount,
      inFieldCount,
      totalInvoice,
      clients: Array.from(clientsSet),
      llcs: Array.from(llcsSet),
    },
    workOrders,
  });
}
