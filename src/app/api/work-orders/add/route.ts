import { NextRequest, NextResponse } from 'next/server';
import { WORK_ORDER_TYPES } from '@/lib/workOrderTypes';
import { getDb } from '@/lib/db';
import { POST as handleCreateWorkOrder } from '../route';

// GET /api/work-orders/add
// Unrestricted endpoint to inspect API specifications, available clients, available LLCs, and available work types
export async function GET(request: NextRequest) {
  const db = getDb();
  const { searchParams } = new URL(request.url);
  const deptParam = searchParams.get('department');

  let query = "SELECT id, name, department FROM clients WHERE COALESCE(active, 1) = 1";
  const params: any[] = [];
  if (deptParam && deptParam !== 'ALL') {
    query += ' AND (department = ? OR department IS NULL)';
    params.push(deptParam);
  }
  query += ' ORDER BY name ASC';

  const clients = db.prepare(query).all(...params) as { id: number; name: string; department: string }[];

  let llcQuery = "SELECT id, name, department FROM llcs WHERE COALESCE(active, 1) = 1";
  const llcParams: any[] = [];
  if (deptParam && deptParam !== 'ALL') {
    llcQuery += ' AND (department = ? OR department IS NULL)';
    llcParams.push(deptParam);
  }
  llcQuery += ' ORDER BY name ASC';

  const llcs = db.prepare(llcQuery).all(...llcParams) as { id: number; name: string; department: string }[];

  return NextResponse.json({
    success: true,
    endpoint: '/api/work-orders/add',
    alternativeEndpoint: '/api/work-orders',
    method: 'POST',
    description: 'API to add Work Orders. Can be called by any user or third-party app.',
    requiredFields: ['wo_number', 'address'],
    optionalFields: [
      'client_id',
      'client_name',
      'llc_id',
      'llc_name',
      'work_type',
      'approval_amount',
      'invoice_amount',
      'received_date',
      'created_date',
      'priority',
      'due_date',
      'rfo_date',
      'ppw',
      'department',
      'resident_info',
      'wo_item_details',
      'comment',
      'general_comment'
    ],
    fieldDescriptions: {
      wo_number: 'Work order identifier (required, string, unique)',
      address: 'Full property address (required, string)',
      client_id: 'Client ID from availableClients (optional if client_name is provided, integer)',
      client_name: 'Client Name string (optional, auto-matches to client_id if client_id is omitted)',
      llc_id: 'Operating legal entity ID from availableLLCs (optional if llc_name is provided, integer)',
      llc_name: 'Operating legal entity name from availableLLCs (optional, auto-matches to llc_id if llc_id is omitted)',
      work_type: 'Predefined work type from availableWorkTypes (optional, defaults to "Bid Request")',
      approval_amount: 'Approval Amount when work order is received (optional, number; alias: invoice_amount)',
      invoice_amount: 'Alias for approval_amount',
      received_date: 'Received Date of work order in YYYY-MM-DD or ISO timestamp (optional, string; alias: created_date, defaults to current US time)',
      created_date: 'Alias for received_date',
      priority: 'Priority level: "Low", "Medium", "High", "Urgent" (optional, string, defaults to "Medium")',
      due_date: 'Work order completion deadline YYYY-MM-DD (optional, string)',
      rfo_date: 'Ready For Operations date YYYY-MM-DD (optional, string)',
      ppw: 'Property preservation work order portal number (optional, string)',
      department: 'Department: "PRESERVATION" or "RESIDENTIAL_DEVELOPMENT" (optional, string, defaults to PRESERVATION)',
      resident_info: 'Residential Development ONLY (department="RESIDENTIAL_DEVELOPMENT"): Resident contact/occupancy/access details (optional, string or JSON object/array)',
      wo_item_details: 'Residential Development ONLY (department="RESIDENTIAL_DEVELOPMENT"): Line-item scope/description details (optional, string or JSON object/array)',
      comment: 'General note/comment added to work order history upon creation (optional, string; alias: general_comment)'
    },
    samplePayload: {
      wo_number: 'WO-2026-98765',
      address: '123 Main Street, Dallas, TX 75201',
      client_id: clients[0]?.id || 1,
      client_name: clients[0]?.name || 'MCS',
      llc_id: llcs[0]?.id || 10,
      llc_name: llcs[0]?.name || 'Expert',
      work_type: 'Initial Grass Cut',
      approval_amount: 250.00,
      received_date: '2026-11-05',
      due_date: '2026-11-12',
      priority: 'Medium',
      department: 'PRESERVATION',
      comment: 'Gate code #4421. Lockbox on front porch.'
    },
    residentialSamplePayload: {
      wo_number: 'RD-2026-10045',
      address: '427 E 143rd St, Bronx, NY 10454',
      client_name: 'AMH',
      llc_name: 'Americare Property Solutions',
      work_type: 'Interior Renovation',
      approval_amount: 1250.00,
      due_date: '2026-12-30',
      priority: 'Medium',
      department: 'RESIDENTIAL_DEVELOPMENT',
      resident_info: 'Jane Doe — (555) 123-4567 — Occupied, call 30m prior. Gate code #1234.',
      wo_item_details: '1. Replace kitchen faucet\n2. Patch bedroom drywall (4x4)\n3. Paint trim white',
      comment: 'Vendor dispatch notes go here.'
    },
    availableClientsCount: clients.length,
    availableClients: clients.map(c => ({
      id: c.id,
      name: c.name,
      department: c.department || 'PRESERVATION'
    })),
    availableLLCsCount: llcs.length,
    availableLLCs: llcs.map(l => ({
      id: l.id,
      name: l.name,
      llc_name: l.name,
      department: l.department || 'PRESERVATION'
    })),
    availableLlcs: llcs.map(l => ({
      id: l.id,
      name: l.name,
      llc_name: l.name,
      department: l.department || 'PRESERVATION'
    })),
    availableWorkTypesCount: WORK_ORDER_TYPES.length,
    availableWorkTypes: WORK_ORDER_TYPES,
  });
}

// POST /api/work-orders/add - Open to any user and third-party app
export async function POST(request: NextRequest) {
  return handleCreateWorkOrder(request);
}
