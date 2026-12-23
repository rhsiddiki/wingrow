import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { extractStateFromAddress } from '@/lib/stateParser';

const SUBMITTED_STATUSES = [
  'Submitted',
  'Re-Submitted',
  'Re-submitted',
  'Completion, Submitted Only',
  'Completion, Submitted, and Followup',
  'Submitted & No charge on V360',
  'Vendor Submitted, Holding Contractor Invoice',
  'In field Submitted',
];

const STANDARD_SUBMITTED = new Set(['Submitted', 'Re-Submitted', 'Re-submitted']);

export async function GET(request: NextRequest) {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const roleUpper = (user.role || '').toUpperCase();
  const allowedRoles = ['SUPER_ADMIN', 'HOD', 'MANAGER', 'BDO_MANAGER'];
  if (!allowedRoles.includes(roleUpper)) {
    return NextResponse.json(
      { error: 'Submitted Work Orders report is restricted to HOD, Manager, or BDO Manager' },
      { status: 403 }
    );
  }

  const db = getDb();
  const { searchParams } = new URL(request.url);

  const deptParam = (searchParams.get('department') || 'PRESERVATION').trim().toUpperCase();
  const startDate = (searchParams.get('startDate') || '').trim();
  const endDate = (searchParams.get('endDate') || '').trim();
  const statusParam = (searchParams.get('status') || 'ALL').trim();
  const llcParam = (searchParams.get('llc') || 'ALL').trim();
  const clientParam = (searchParams.get('client') || 'ALL').trim();
  const bdoParam = (searchParams.get('bdo') || 'ALL').trim();

  const deptCondition =
    deptParam === 'ALL'
      ? '1=1'
      : "(wo.department = ? OR (wo.department IS NULL AND ? = 'PRESERVATION'))";
  const deptParams = deptParam === 'ALL' ? [] : [deptParam, deptParam];

  const statusPlaceholders = SUBMITTED_STATUSES.map(() => '?').join(', ');
  const historyStatusPlaceholders = SUBMITTED_STATUSES.map(() => '?').join(', ');

  const cteSql = `
    WITH submitted_wos AS (
      SELECT
        wo.id,
        wo.wo_number,
        wo.address,
        wo.state,
        wo.status,
        wo.priority,
        wo.work_type,
        wo.invoice_amount,
        wo.in_field_submitted,
        wo.created_date,
        wo.created_at,
        wo.rfo_date,
        wo.due_date,
        wo.submitted_at,
        wo.updated_at,
        wo.issue_type,
        wo.client_id,
        wo.llc_id,
        wo.assigned_bdo_id,
        wo.assigned_cro_id,
        c.name as client_name,
        l.name as llc_name,
        u_bdo.name as bdo_name,
        u_cro.name as cro_name,
        COALESCE(
          wo.submitted_at,
          (
            SELECT h.created_at
            FROM wo_history h
            WHERE h.wo_id = wo.id
              AND h.new_status IN (${historyStatusPlaceholders})
            ORDER BY h.id DESC
            LIMIT 1
          ),
          wo.updated_at,
          wo.created_at
        ) as effective_submitted_at
      FROM work_orders wo
      LEFT JOIN clients c ON wo.client_id = c.id
      LEFT JOIN llcs l ON wo.llc_id = l.id
      LEFT JOIN users u_bdo ON wo.assigned_bdo_id = u_bdo.id
      LEFT JOIN users u_cro ON wo.assigned_cro_id = u_cro.id
      WHERE ${deptCondition}
        AND wo.status IN (${statusPlaceholders})
    )
  `;

  const baseParams: (string | number)[] = [
    ...SUBMITTED_STATUSES,
    ...deptParams,
    ...SUBMITTED_STATUSES,
  ];

  const filterClauses: string[] = ['1=1'];
  const filterParams: (string | number)[] = [];

  if (/^\d{4}-\d{2}-\d{2}$/.test(startDate)) {
    filterClauses.push('substr(effective_submitted_at, 1, 10) >= ?');
    filterParams.push(startDate);
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
    filterClauses.push('substr(effective_submitted_at, 1, 10) <= ?');
    filterParams.push(endDate);
  }

  if (statusParam && statusParam !== 'ALL') {
    if (statusParam === 'Re-Submitted' || statusParam === 'Re-submitted') {
      filterClauses.push("status IN ('Re-Submitted', 'Re-submitted')");
    } else {
      filterClauses.push('status = ?');
      filterParams.push(statusParam);
    }
  }

  if (llcParam && llcParam !== 'ALL') {
    if (llcParam === 'UNASSIGNED') {
      filterClauses.push('llc_id IS NULL');
    } else if (/^\d+$/.test(llcParam)) {
      filterClauses.push('llc_id = ?');
      filterParams.push(Number(llcParam));
    }
  }

  if (clientParam && clientParam !== 'ALL') {
    if (clientParam === 'UNASSIGNED') {
      filterClauses.push('client_id IS NULL');
    } else if (/^\d+$/.test(clientParam)) {
      filterClauses.push('client_id = ?');
      filterParams.push(Number(clientParam));
    }
  }

  if (bdoParam && bdoParam !== 'ALL') {
    if (bdoParam === 'UNASSIGNED') {
      filterClauses.push('assigned_bdo_id IS NULL');
    } else if (/^\d+$/.test(bdoParam)) {
      filterClauses.push('assigned_bdo_id = ?');
      filterParams.push(Number(bdoParam));
    }
  }

  const rows = db
    .prepare(
      `
      ${cteSql}
      SELECT *
      FROM submitted_wos
      WHERE ${filterClauses.join(' AND ')}
      ORDER BY effective_submitted_at DESC, id DESC
    `
    )
    .all(...baseParams, ...filterParams) as any[];

  const enrichedRows = rows.map((wo) => ({
    ...wo,
    state: (wo.state && String(wo.state).trim()) || extractStateFromAddress(wo.address) || null,
    submitted_date: wo.effective_submitted_at ? String(wo.effective_submitted_at).slice(0, 10) : '',
  }));

  const statusCounts: Record<string, number> = {};
  let submittedStandard = 0;
  let submittedHolding = 0;
  let totalApprovalAmount = 0;
  const uniqueBdos = new Set<number>();
  const uniqueLlcs = new Set<number>();

  for (const row of enrichedRows) {
    const normalizedStatus = row.status === 'Re-submitted' ? 'Re-Submitted' : row.status;
    statusCounts[normalizedStatus] = (statusCounts[normalizedStatus] || 0) + 1;
    if (STANDARD_SUBMITTED.has(row.status)) {
      submittedStandard += 1;
    } else {
      submittedHolding += 1;
    }
    if (row.invoice_amount != null) {
      totalApprovalAmount += Number(row.invoice_amount) || 0;
    }
    if (row.assigned_bdo_id) uniqueBdos.add(Number(row.assigned_bdo_id));
    if (row.llc_id) uniqueLlcs.add(Number(row.llc_id));
  }

  const availableLlcs = db
    .prepare(
      `SELECT id, name FROM llcs
       ${deptParam === 'ALL' ? '' : 'WHERE department = ?'}
       ORDER BY name ASC`
    )
    .all(...(deptParam === 'ALL' ? [] : [deptParam])) as { id: number; name: string }[];

  const availableClients = db
    .prepare(
      `SELECT id, name FROM clients
       ${deptParam === 'ALL' ? '' : "WHERE department = ? OR (department IS NULL AND ? = 'PRESERVATION')"}
       ORDER BY name ASC`
    )
    .all(...(deptParam === 'ALL' ? [] : [deptParam, deptParam])) as { id: number; name: string }[];

  const availableBdos = db
    .prepare(
      `
      SELECT DISTINCT u.id, u.name
      FROM work_orders wo
      JOIN users u ON wo.assigned_bdo_id = u.id
      WHERE ${deptCondition}
        AND wo.status IN (${statusPlaceholders})
      ORDER BY u.name ASC
    `
    )
    .all(...deptParams, ...SUBMITTED_STATUSES) as { id: number; name: string }[];

  return NextResponse.json({
    department: deptParam,
    startDate: startDate || null,
    endDate: endDate || null,
    metrics: {
      total_submitted: enrichedRows.length,
      submitted_standard: submittedStandard,
      submitted_holding: submittedHolding,
      total_approval_amount: totalApprovalAmount,
      unique_bdos: uniqueBdos.size,
      unique_llcs: uniqueLlcs.size,
      status_counts: statusCounts,
    },
    available_llcs: availableLlcs,
    available_clients: availableClients,
    available_bdos: availableBdos,
    work_orders: enrichedRows,
  });
}
