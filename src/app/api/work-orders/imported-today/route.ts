import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser, isAdmin, isHod } from '@/lib/auth';
import { getDb, WorkOrder } from '@/lib/db';
import { getUtcMinus5DateStr, getUtcMinus5DateTimeStr, formatUtcMinus5DateTime, formatUsEasternParts } from '@/lib/timezone';

export async function GET(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const db = getDb();
  const { searchParams } = new URL(request.url);

  // Department check - Preservation only
  const userDept = user.department || 'PRESERVATION';
  if (user.role !== 'SUPER_ADMIN' && user.role !== 'ACCOUNTS' && userDept !== 'PRESERVATION') {
    return NextResponse.json({ error: 'Forbidden: Imported Today is only available for Preservation' }, { status: 403 });
  }

  // BDO members cannot access Imported Today
  if (user.role === 'BDO') {
    return NextResponse.json({ error: 'Forbidden: BDO members do not have access to Imported Today' }, { status: 403 });
  }

  const requestedDate = searchParams.get('date')?.trim() || getUtcMinus5DateStr();
  const search = searchParams.get('search')?.trim();
  const status = searchParams.get('status')?.trim();
  const priority = searchParams.get('priority')?.trim();
  const clientId = searchParams.get('client_id');
  const llcId = searchParams.get('llc_id');

  // Base query strictly for Preservation work orders created today (US Eastern Time UTC - 5)
  let query = `
    SELECT wo.*, 
      c.name as client_name, 
      l.name as llc_name,
      COALESCE(lcd.discount_rate, CASE WHEN l.discount_rate > 0 THEN l.discount_rate ELSE 0 END, 0) as llc_discount_rate,
      ct.name as team_name,
      bdo.name as bdo_name, 
      COALESCE(
        (SELECT GROUP_CONCAT(u.name, ', ') FROM wo_cro_assignments wca JOIN users u ON wca.cro_id = u.id WHERE wca.wo_id = wo.id),
        cro.name
      ) as cro_name,
      ab.name as assigned_by_name,
      pwo.wo_number as parent_wo_number
    FROM work_orders wo
    LEFT JOIN work_orders pwo ON wo.parent_wo_id = pwo.id
    LEFT JOIN clients c ON wo.client_id = c.id
    LEFT JOIN llcs l ON wo.llc_id = l.id
    LEFT JOIN llc_client_discounts lcd ON lcd.llc_id = wo.llc_id AND lcd.client_id = wo.client_id
    LEFT JOIN cro_teams ct ON (wo.assigned_team_id = ct.id OR (wo.assigned_team_id IS NULL AND l.team_id = ct.id))
    LEFT JOIN users bdo ON wo.assigned_bdo_id = bdo.id
    LEFT JOIN users cro ON wo.assigned_cro_id = cro.id
    LEFT JOIN users ab ON wo.assigned_by_id = ab.id
    WHERE (wo.department = 'PRESERVATION' OR wo.department IS NULL)
      AND (
        date(wo.created_at) = ?
        OR date(wo.created_date) = ?
        OR substr(wo.created_at, 1, 10) = ?
        OR substr(wo.created_date, 1, 10) = ?
      )
  `;
  const params: (string | number)[] = [requestedDate, requestedDate, requestedDate, requestedDate];

  // Role-based restrictions
  const isManagement = user.role === 'SUPER_ADMIN' || user.role === 'HOD' || user.role === 'MANAGER' || user.role === 'BDO_MANAGER' || user.role === 'ACCOUNTS';
  if (!isManagement && user.role === 'CRO') {
    query += ` AND wo.llc_id IN (
      SELECT llc_id FROM llc_cro_assignments WHERE cro_id = ?
      UNION
      SELECT l.id FROM llcs l JOIN cro_team_members ctm ON l.team_id = ctm.team_id WHERE ctm.cro_id = ?
    )`;
    params.push(user.id, user.id);
  }

  // Filter params
  if (status && status !== 'all') {
    query += ` AND wo.status = ?`;
    params.push(status);
  }
  if (priority && priority !== 'all') {
    query += ` AND wo.priority = ?`;
    params.push(priority);
  }
  if (clientId && clientId !== 'all') {
    query += ` AND wo.client_id = ?`;
    params.push(Number(clientId));
  }
  if (llcId && llcId !== 'all') {
    query += ` AND wo.llc_id = ?`;
    params.push(Number(llcId));
  }
  if (search) {
    query += ` AND (
      wo.wo_number LIKE ?
      OR wo.address LIKE ?
      OR wo.work_type LIKE ?
      OR c.name LIKE ?
      OR l.name LIKE ?
      OR wo.ppw LIKE ?
    )`;
    const term = `%${search}%`;
    params.push(term, term, term, term, term, term);
  }

  query += ` ORDER BY wo.created_at DESC, wo.id DESC`;

  const workOrdersRaw = db.prepare(query).all(...params) as any[];

  // Compute statistics over all work orders imported today (scoped to user's permissions)
  let statsQuery = `
    SELECT 
      COUNT(*) as total_count,
      SUM(CASE WHEN wo.status IN ('Pending RFO', 'In field Submitted') THEN 1 ELSE 0 END) as pending_rfo_count,
      SUM(CASE WHEN wo.status = 'Need to Assign' OR (wo.status = 'In field Submission' AND wo.assigned_bdo_id IS NULL) THEN 1 ELSE 0 END) as need_to_assign_count,
      SUM(CASE WHEN wo.status IN ('In Progress', 'Not in Action') OR (wo.status = 'In field Submission' AND wo.assigned_bdo_id IS NOT NULL) THEN 1 ELSE 0 END) as in_progress_count,
      SUM(CASE WHEN wo.status IN ('Submitted', 'Re-submitted', 'Re-Submitted', 'Completion, Submitted Only', 'Paid & Closed', 'Closed') THEN 1 ELSE 0 END) as submitted_closed_count,
      SUM(CASE WHEN wo.status = 'Issue' THEN 1 ELSE 0 END) as issue_count,
      SUM(COALESCE(wo.invoice_amount, 0)) as total_approval_amount,
      SUM(COALESCE(wo.invoice_amount, 0) * (1.0 - COALESCE(lcd.discount_rate, CASE WHEN l.discount_rate > 0 THEN l.discount_rate ELSE 0 END, 0) / 100.0)) as total_discounted_approval_amount
    FROM work_orders wo
    LEFT JOIN llcs l ON wo.llc_id = l.id
    LEFT JOIN llc_client_discounts lcd ON lcd.llc_id = wo.llc_id AND lcd.client_id = wo.client_id
    WHERE (wo.department = 'PRESERVATION' OR wo.department IS NULL)
      AND (
        date(wo.created_at) = ?
        OR date(wo.created_date) = ?
        OR substr(wo.created_at, 1, 10) = ?
        OR substr(wo.created_date, 1, 10) = ?
      )
  `;
  const statsParams: any[] = [requestedDate, requestedDate, requestedDate, requestedDate];

  if (!isManagement && user.role === 'CRO') {
    statsQuery += ` AND wo.llc_id IN (
      SELECT llc_id FROM llc_cro_assignments WHERE cro_id = ?
      UNION
      SELECT l.id FROM llcs l JOIN cro_team_members ctm ON l.team_id = ctm.team_id WHERE ctm.cro_id = ?
    )`;
    statsParams.push(user.id, user.id);
  }

  const overallStats = db.prepare(statsQuery).get(...statsParams) as any;

  // Enrich work orders with Eastern Time formatted values and Preservation Discounted Approval
  const workOrders = workOrdersRaw.map((wo: any) => {
    const timeParts = formatUsEasternParts(wo.created_at);
    const effectiveDiscountRate = Number(wo.llc_discount_rate || 0);
    const discountedApprovalAmount =
      wo.invoice_amount !== null && wo.invoice_amount !== undefined && !isNaN(Number(wo.invoice_amount))
        ? Number(wo.invoice_amount) * (1 - effectiveDiscountRate / 100)
        : null;
    return {
      ...wo,
      llc_discount_rate: effectiveDiscountRate,
      discounted_approval_amount: discountedApprovalAmount,
      import_datetime_eastern: timeParts.fullStr + ' (EST / UTC-5)',
      import_date_eastern: timeParts.dateStr,
      import_time_eastern: timeParts.timeStr,
      raw_created_at: wo.created_at,
    };
  });

  // Get available clients and LLCs for filter dropdowns
  const clients = db.prepare('SELECT id, name FROM clients ORDER BY name ASC').all();
  let llcs: any[] = [];
  if (!isManagement && user.role === 'CRO') {
    llcs = db.prepare(`
      SELECT DISTINCT l.id, l.name 
      FROM llcs l 
      WHERE (l.department = 'PRESERVATION' OR l.department IS NULL)
        AND (
          l.id IN (SELECT llc_id FROM llc_cro_assignments WHERE cro_id = ?)
          OR l.team_id IN (SELECT team_id FROM cro_team_members WHERE cro_id = ?)
        )
      ORDER BY l.name ASC
    `).all(user.id, user.id);
  } else {
    llcs = db.prepare("SELECT id, name FROM llcs WHERE department = 'PRESERVATION' OR department IS NULL ORDER BY name ASC").all();
  }

  return NextResponse.json({
    date: requestedDate,
    timezone: 'US Eastern Time (UTC - 05:00)',
    serverTimeEastern: formatUtcMinus5DateTime(new Date(), { includeSeconds: true, shortTz: true }),
    workOrders,
    stats: {
      totalCount: overallStats?.total_count || 0,
      pendingRfoCount: overallStats?.pending_rfo_count || 0,
      needToAssignCount: overallStats?.need_to_assign_count || 0,
      inProgressCount: overallStats?.in_progress_count || 0,
      submittedClosedCount: overallStats?.submitted_closed_count || 0,
      issueCount: overallStats?.issue_count || 0,
      totalApprovalAmount: Number(overallStats?.total_approval_amount || 0),
      totalDiscountedApprovalAmount: Number(overallStats?.total_discounted_approval_amount || 0),
    },
    filterOptions: {
      clients,
      llcs,
    },
  });
}
