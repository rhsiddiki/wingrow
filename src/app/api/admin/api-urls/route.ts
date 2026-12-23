import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser, isHod } from '@/lib/auth';
import { getSystemApiKey, regenerateSystemApiKey } from '@/lib/apiAuth';
import { WORK_ORDER_TYPES } from '@/lib/workOrderTypes';
import { getDb } from '@/lib/db';

// GET /api/admin/api-urls - STRICTLY HOD AND SUPER_ADMIN
export async function GET(request: NextRequest) {
  const user = await getAuthUser();
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  if (!isHod(user.role)) {
    return NextResponse.json({ error: 'Forbidden: Only HOD can view API URLs and integration keys' }, { status: 403 });
  }

  const apiKey = getSystemApiKey();
  const host = request.headers.get('host') || 'localhost:3000';
  const protocol = request.headers.get('x-forwarded-proto') || (host.startsWith('localhost') ? 'http' : 'https');
  const baseUrl = `${protocol}://${host}`;

  const db = getDb();
  const clients = db.prepare('SELECT id, name, department FROM clients ORDER BY name ASC').all() as { id: number; name: string; department: string }[];
  const llcs = db.prepare('SELECT id, name, department FROM llcs ORDER BY name ASC').all() as { id: number; name: string; department: string }[];

  return NextResponse.json({
    allowed: true,
    user: { id: user.id, name: user.name, role: user.role },
    apiKey,
    baseUrl,
    endpoints: {
      addWorkOrder: {
        method: 'POST',
        url: `${baseUrl}/api/work-orders`,
        altUrl: `${baseUrl}/api/work-orders/add`,
        headers: {
          'Content-Type': 'application/json',
          'X-API-Key': apiKey,
        },
        payloadExample: {
          wo_number: 'WO-2026-98765',
          address: '123 Main Street, Dallas, TX 75201',
          client_id: clients[0]?.id || 1,
          client_name: clients[0]?.name || 'MCS',
          llc_id: llcs[0]?.id || 10,
          llc_name: llcs[0]?.name || 'Expert',
          work_type: 'Initial Grass Cut',
          approval_amount: 250.0,
          invoice_amount: 250.0,
          received_date: '2026-11-05',
          priority: 'Medium',
          ppw: 'PPW-8823',
          rfo_date: '2026-10-25',
          due_date: '2026-10-28',
          department: 'PRESERVATION',
          resident_info: 'Residential only: Resident contact & access instructions',
          wo_item_details: 'Residential only: Line-item scope/details',
          comment: 'Gate code is #4321. Lockbox on front porch.',
        },
        curlExample: `curl -X POST "${baseUrl}/api/work-orders" \\
  -H "Content-Type: application/json" \\
  -H "X-API-Key: ${apiKey}" \\
  -d '{
    "wo_number": "WO-2026-98765",
    "address": "123 Main Street, Dallas, TX 75201",
    "client_id": 1,
    "work_type": "Initial Grass Cut",
    "approval_amount": 250.00,
    "received_date": "2026-11-05",
    "priority": "Medium",
    "comment": "Gate code is #4321. Lockbox on front porch."
  }'`,
      },
      getWorkOrderTypes: {
        method: 'GET',
        url: `${baseUrl}/api/work-orders/types`,
        headers: {
          'X-API-Key': apiKey,
        },
        curlExample: `curl -X GET "${baseUrl}/api/work-orders/types" \\
  -H "X-API-Key: ${apiKey}"`,
      },
      markWorkOrderRfo: {
        method: 'POST',
        url: `${baseUrl}/api/work-orders/mark-rfo`,
        altUrl: `${baseUrl}/api/preservation/mark-rfo`,
        description: 'Marks a Preservation Work Order as RFO (Ready for Office) based on WO Number.',
        headers: {
          'Content-Type': 'application/json',
          'X-API-Key': apiKey,
        },
        payloadExample: {
          wo_number: '2801118-1',
          notes: 'Verified photos on site and marked ready for office assignment',
          rfo_date: '2026-11-24',
        },
        curlExample: `curl -X POST "${baseUrl}/api/work-orders/mark-rfo" \\
  -H "Content-Type: application/json" \\
  -H "X-API-Key: ${apiKey}" \\
  -d '{
    "wo_number": "2801118-1",
    "notes": "Verified photos and ready for office assignment"
  }'`,
      },
    },
    workOrderTypes: WORK_ORDER_TYPES,
    count: WORK_ORDER_TYPES.length,
    availableClients: clients.map(c => ({ id: c.id, name: c.name, department: c.department || 'PRESERVATION' })),
    clientsCount: clients.length,
    availableLLCs: llcs.map(l => ({ id: l.id, name: l.name, llc_name: l.name, department: l.department || 'PRESERVATION' })),
    llcsCount: llcs.length,
  });
}

// POST /api/admin/api-urls - Regenerate API Key (strictly HOD)
export async function POST(request: NextRequest) {
  const user = await getAuthUser();
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  if (!isHod(user.role)) {
    return NextResponse.json({ error: 'Forbidden: Only HOD can regenerate API credentials' }, { status: 403 });
  }

  const newKey = regenerateSystemApiKey();
  return NextResponse.json({
    success: true,
    apiKey: newKey,
    message: 'API Key regenerated successfully',
  });
}
