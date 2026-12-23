import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser, isAdmin } from '@/lib/auth';
import { getDb } from '@/lib/db';

export async function GET(request: NextRequest) {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!isAdmin(user.role) && user.role !== 'BDO') {
    return NextResponse.json({ error: 'Reports are restricted to HOD, BDO Manager, and BDO members' }, { status: 403 });
  }

  const db = getDb();
  const { searchParams } = new URL(request.url);

  const reportType = searchParams.get('reportType') || 'executive';
  const fromDate = searchParams.get('from');
  const toDate = searchParams.get('to');
  const llcId = searchParams.get('llc_id');
  const clientId = searchParams.get('client_id');
  const status = searchParams.get('status');
  const workType = searchParams.get('work_type');
  const bdoId = searchParams.get('bdo_id');
  const croId = searchParams.get('cro_id');
  const address = searchParams.get('address');
  const priority = searchParams.get('priority');

  // Build filter conditions
  const conditions: string[] = ['1=1'];
  const params: (string | number)[] = [];

  const deptParam = searchParams.get('department');
  const targetDept = (user.role !== 'SUPER_ADMIN')
    ? (user.department || 'PRESERVATION')
    : (deptParam && deptParam !== 'all' ? deptParam : null);

  if (targetDept) {
    conditions.push("(wo.department = ? OR (wo.department IS NULL AND ? = 'PRESERVATION'))");
    params.push(targetDept, targetDept);
  }

  // Scoping: If the logged-in user is a BDO, strictly limit reports to work orders they worked on
  if (user.role === 'BDO') {
    conditions.push('(wo.assigned_bdo_id = ? OR wo.id IN (SELECT DISTINCT wo_id FROM wo_history WHERE user_id = ?) OR wo.id IN (SELECT DISTINCT wo_id FROM wo_comments WHERE user_id = ?))');
    params.push(user.id, user.id, user.id);
  } else if (bdoId && bdoId !== 'all') {
    conditions.push('(wo.assigned_bdo_id = ? OR wo.id IN (SELECT DISTINCT wo_id FROM wo_history WHERE user_id = ?) OR wo.id IN (SELECT DISTINCT wo_id FROM wo_comments WHERE user_id = ?))');
    params.push(Number(bdoId), Number(bdoId), Number(bdoId));
  }

  if (fromDate) {
    conditions.push('date(wo.created_at) >= date(?)');
    params.push(fromDate);
  }
  if (toDate) {
    conditions.push('date(wo.created_at) <= date(?)');
    params.push(toDate);
  }
  if (llcId && llcId !== 'all') {
    conditions.push('wo.llc_id = ?');
    params.push(Number(llcId));
  }
  if (clientId && clientId !== 'all') {
    conditions.push('wo.client_id = ?');
    params.push(Number(clientId));
  }
  if (status && status !== 'all') {
    if (status.includes(',')) {
      const parts = status.split(',').map(s => s.trim()).filter(Boolean);
      conditions.push(`wo.status IN (${parts.map(() => '?').join(', ')})`);
      params.push(...parts);
    } else {
      conditions.push('wo.status = ?');
      params.push(status);
    }
  }
  if (workType && workType !== 'all') {
    conditions.push('wo.work_type = ?');
    params.push(workType);
  }
  if (croId && croId !== 'all') {
    conditions.push('wo.assigned_cro_id = ?');
    params.push(Number(croId));
  }
  if (address && address.trim()) {
    conditions.push('LOWER(wo.address) LIKE LOWER(?)');
    params.push(`%${address.trim()}%`);
  }
  if (priority && priority !== 'all') {
    conditions.push('wo.priority = ?');
    params.push(priority);
  }

  const whereClause = conditions.join(' AND ');

  // 1. Overall Summary Metrics
  const summaryQuery = `
    SELECT 
      COUNT(*) as total_work_orders,
      SUM(CASE WHEN wo.status IN ('Paid & Closed', 'Closed', 'Submitted', 'Re-Submitted', 'Re-submitted', 'Completion, Submitted Only') THEN 1 ELSE 0 END) as completed_count,
      SUM(CASE WHEN wo.status IN ('In Progress', 'In field Submission', 'Need to Assign', 'Not in Action', 'Follow Up', 'Saved & Follow Up', 'Completion, Submitted, and Followup') THEN 1 ELSE 0 END) as active_count,
      SUM(CASE WHEN wo.status IN ('Pending RFO', 'In field Submitted') THEN 1 ELSE 0 END) as pending_rfo_count,
      SUM(CASE WHEN wo.priority = 'Urgent' AND wo.status NOT IN ('Paid & Closed', 'Closed', 'Cancelled') THEN 1 ELSE 0 END) as urgent_count,
      SUM(CASE WHEN wo.due_date < date('now', '-5 hours') AND wo.status NOT IN ('Paid & Closed', 'Closed', 'Cancelled') THEN 1 ELSE 0 END) as overdue_count,
      SUM(CASE WHEN wo.status = 'Cancelled' THEN 1 ELSE 0 END) as cancelled_count,
      SUM(CASE WHEN wo.in_field_submitted = 1 OR wo.status IN ('In field Submission', 'In field Submitted') THEN 1 ELSE 0 END) as in_field_count,
      SUM(COALESCE(wo.client_invoice_amount, wo.invoice_amount, 0)) as total_invoice_amount,
      SUM(COALESCE(wo.contractor_payment, 0) + COALESCE(wo.material_cost, 0)) as total_expense_amount,
      SUM(COALESCE(wo.client_invoice_amount, wo.invoice_amount, 0) - (COALESCE(wo.contractor_payment, 0) + COALESCE(wo.material_cost, 0))) as total_profit_amount,
      AVG(CASE WHEN COALESCE(wo.client_invoice_amount, wo.invoice_amount) IS NOT NULL THEN COALESCE(wo.client_invoice_amount, wo.invoice_amount) ELSE NULL END) as avg_invoice_amount,
      SUM(CASE WHEN wo.work_type = 'Bid Request' THEN 1 ELSE 0 END) as bid_request_count,
      SUM(CASE WHEN wo.work_type = 'Bid Approval' THEN 1 ELSE 0 END) as bid_approval_count
    FROM work_orders wo
    LEFT JOIN clients c ON wo.client_id = c.id
    LEFT JOIN llcs l ON wo.llc_id = l.id
    WHERE ${whereClause}
  `;
  const summary = db.prepare(summaryQuery).get(...params) as Record<string, number>;

  // 2. Status Breakdown
  const statusBreakdown = db.prepare(`
    SELECT wo.status, COUNT(*) as count, SUM(COALESCE(wo.client_invoice_amount, wo.invoice_amount, 0)) as total_amount
    FROM work_orders wo
    LEFT JOIN clients c ON wo.client_id = c.id
    LEFT JOIN llcs l ON wo.llc_id = l.id
    WHERE ${whereClause}
    GROUP BY wo.status
    ORDER BY count DESC
  `).all(...params);

  // 3. Work Type Breakdown
  const workTypeBreakdown = db.prepare(`
    SELECT 
      COALESCE(wo.work_type, 'Bid Request') as work_type,
      COUNT(*) as count,
      SUM(COALESCE(wo.client_invoice_amount, wo.invoice_amount, 0)) as total_amount,
      AVG(CASE WHEN COALESCE(wo.client_invoice_amount, wo.invoice_amount) IS NOT NULL THEN COALESCE(wo.client_invoice_amount, wo.invoice_amount) ELSE NULL END) as avg_amount
    FROM work_orders wo
    LEFT JOIN clients c ON wo.client_id = c.id
    LEFT JOIN llcs l ON wo.llc_id = l.id
    WHERE ${whereClause}
    GROUP BY COALESCE(wo.work_type, 'Bid Request')
    ORDER BY count DESC
  `).all(...params);

  // 4. BDO Performance Breakdown
  const bdoStatsQuery = `
    SELECT 
      u.id as bdo_id,
      u.name as bdo_name,
      u.email as bdo_email,
      COUNT(DISTINCT wo.id) as assigned_count,
      SUM(CASE WHEN wo.status IN ('Paid & Closed', 'Closed', 'Submitted', 'Re-Submitted', 'Re-submitted', 'Completion, Submitted Only') THEN 1 ELSE 0 END) as completed_count,
      SUM(CASE WHEN wo.status IN ('In Progress', 'In field Submission') THEN 1 ELSE 0 END) as in_progress_count,
      SUM(CASE WHEN wo.status IN ('Follow Up', 'Saved & Follow Up', 'Completion, Submitted, and Followup') THEN 1 ELSE 0 END) as follow_up_count,
      SUM(CASE WHEN wo.status = 'RTV' THEN 1 ELSE 0 END) as rtv_count,
      SUM(CASE WHEN wo.in_field_submitted = 1 THEN 1 ELSE 0 END) as in_field_count,
      SUM(COALESCE(wo.client_invoice_amount, wo.invoice_amount, 0)) as total_invoice
    FROM users u
    JOIN work_orders wo ON (wo.assigned_bdo_id = u.id OR wo.id IN (SELECT DISTINCT wo_id FROM wo_history WHERE user_id = u.id) OR wo.id IN (SELECT DISTINCT wo_id FROM wo_comments WHERE user_id = u.id))
    LEFT JOIN clients c ON wo.client_id = c.id
    LEFT JOIN llcs l ON wo.llc_id = l.id
    WHERE u.role = 'BDO' ${user.role === 'BDO' ? 'AND u.id = ?' : ''} AND ${whereClause}
    GROUP BY u.id, u.name, u.email
    ORDER BY assigned_count DESC
  `;
  const bdoStatsParams = user.role === 'BDO' ? [user.id, ...params] : params;
  const bdoStats = db.prepare(bdoStatsQuery).all(...bdoStatsParams);

  // 5. LLC Entity Breakdown (Includes Expenses, Profits & Compliance Document Count)
  const llcStats = db.prepare(`
    SELECT 
      COALESCE(l.id, 0) as llc_id,
      COALESCE(l.name, 'Unassigned LLC') as llc_name,
      COUNT(wo.id) as total_wos,
      SUM(CASE WHEN wo.status IN ('Paid & Closed', 'Closed', 'Submitted', 'Re-Submitted', 'Re-submitted', 'Completion, Submitted Only') THEN 1 ELSE 0 END) as completed_count,
      SUM(CASE WHEN wo.status IN ('Pending RFO', 'In field Submitted') THEN 1 ELSE 0 END) as pending_rfo_count,
      SUM(CASE WHEN wo.in_field_submitted = 1 THEN 1 ELSE 0 END) as in_field_count,
      SUM(COALESCE(wo.client_invoice_amount, wo.invoice_amount, 0)) as total_invoice,
      SUM(COALESCE(wo.contractor_payment, 0) + COALESCE(wo.material_cost, 0)) as total_expense,
      SUM(COALESCE(wo.client_invoice_amount, wo.invoice_amount, 0) - (COALESCE(wo.contractor_payment, 0) + COALESCE(wo.material_cost, 0))) as total_profit,
      (SELECT COUNT(*) FROM llc_documents ld WHERE ld.llc_id = l.id) as document_count
    FROM work_orders wo
    LEFT JOIN llcs l ON wo.llc_id = l.id
    LEFT JOIN clients c ON wo.client_id = c.id
    WHERE ${whereClause}
    GROUP BY COALESCE(l.id, 0), COALESCE(l.name, 'Unassigned LLC')
    ORDER BY total_invoice DESC, total_wos DESC
  `).all(...params);

  // 6. Client Breakdown
  const clientStats = db.prepare(`
    SELECT 
      c.id as client_id,
      c.name as client_name,
      COUNT(wo.id) as total_wos,
      SUM(CASE WHEN wo.status IN ('Paid & Closed', 'Closed', 'Submitted', 'Re-Submitted', 'Re-submitted', 'Completion, Submitted Only') THEN 1 ELSE 0 END) as completed_count,
      SUM(COALESCE(wo.client_invoice_amount, wo.invoice_amount, 0)) as total_invoice
    FROM work_orders wo
    JOIN clients c ON wo.client_id = c.id
    LEFT JOIN llcs l ON wo.llc_id = l.id
    WHERE ${whereClause}
    GROUP BY c.id, c.name
    ORDER BY total_wos DESC
  `).all(...params);

  // 7. Property & Address History Breakdown
  const propertyStats = db.prepare(`
    SELECT 
      TRIM(wo.address) as address,
      COUNT(wo.id) as wo_count,
      SUM(COALESCE(wo.client_invoice_amount, wo.invoice_amount, 0)) as total_invoice,
      GROUP_CONCAT(DISTINCT wo.wo_number) as wo_numbers,
      GROUP_CONCAT(DISTINCT c.name) as clients_list,
      GROUP_CONCAT(DISTINCT COALESCE(l.name, 'None')) as llcs_list,
      MAX(wo.updated_at) as latest_activity,
      SUM(CASE WHEN wo.in_field_submitted = 1 THEN 1 ELSE 0 END) as in_field_count
    FROM work_orders wo
    LEFT JOIN clients c ON wo.client_id = c.id
    LEFT JOIN llcs l ON wo.llc_id = l.id
    WHERE ${whereClause} AND LOWER(wo.address) NOT LIKE '%pending verification%'
    GROUP BY LOWER(TRIM(wo.address))
    ORDER BY wo_count DESC, total_invoice DESC
    LIMIT 100
  `).all(...params);

  // 8. Detailed Work Orders List (for print / export / custom report)
  const workOrders = db.prepare(`
    SELECT 
      wo.id,
      wo.wo_number,
      wo.address,
      wo.priority,
      wo.status,
      wo.work_type,
      COALESCE(wo.client_invoice_amount, wo.invoice_amount) as invoice_amount,
      wo.contractor_payment,
      wo.material_cost,
      (COALESCE(wo.client_invoice_amount, wo.invoice_amount, 0) - (COALESCE(wo.contractor_payment, 0) + COALESCE(wo.material_cost, 0))) as profit_amount,
      wo.in_field_submitted,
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
    WHERE ${whereClause}
    ORDER BY wo.created_at DESC
    LIMIT 300
  `).all(...params);

  // 9. Time-Series per LLC for Interactive Line Charts
  const monthlyTimeline = db.prepare(`
    SELECT 
      strftime('%Y-%m', wo.created_at) as period,
      COALESCE(l.id, 0) as llc_id,
      COALESCE(l.name, 'Unassigned LLC') as llc_name,
      COUNT(wo.id) as order_count,
      SUM(COALESCE(wo.client_invoice_amount, wo.invoice_amount, 0)) as total_invoice,
      SUM(COALESCE(wo.contractor_payment, 0) + COALESCE(wo.material_cost, 0)) as total_expense,
      SUM(COALESCE(wo.client_invoice_amount, wo.invoice_amount, 0) - (COALESCE(wo.contractor_payment, 0) + COALESCE(wo.material_cost, 0))) as total_profit
    FROM work_orders wo
    LEFT JOIN llcs l ON wo.llc_id = l.id
    WHERE ${whereClause}
    GROUP BY strftime('%Y-%m', wo.created_at), COALESCE(l.id, 0), COALESCE(l.name, 'Unassigned LLC')
    ORDER BY period ASC, total_invoice DESC
  `).all(...params);

  const dailyTimeline = db.prepare(`
    SELECT 
      strftime('%Y-%m-%d', wo.created_at) as date_key,
      strftime('%Y-%m', wo.created_at) as month_key,
      COALESCE(l.id, 0) as llc_id,
      COALESCE(l.name, 'Unassigned LLC') as llc_name,
      COUNT(wo.id) as order_count,
      SUM(COALESCE(wo.client_invoice_amount, wo.invoice_amount, 0)) as total_invoice,
      SUM(COALESCE(wo.contractor_payment, 0) + COALESCE(wo.material_cost, 0)) as total_expense,
      SUM(COALESCE(wo.client_invoice_amount, wo.invoice_amount, 0) - (COALESCE(wo.contractor_payment, 0) + COALESCE(wo.material_cost, 0))) as total_profit
    FROM work_orders wo
    LEFT JOIN llcs l ON wo.llc_id = l.id
    WHERE ${whereClause}
    GROUP BY strftime('%Y-%m-%d', wo.created_at), COALESCE(l.id, 0), COALESCE(l.name, 'Unassigned LLC')
    ORDER BY date_key ASC, total_invoice DESC
  `).all(...params);

  return NextResponse.json({
    generatedAt: new Date().toISOString(),
    reportType,
    userRole: user.role,
    userName: user.name,
    filters: {
      from: fromDate || null,
      to: toDate || null,
      llc_id: llcId || null,
      client_id: clientId || null,
      status: status || null,
      work_type: workType || null,
      bdo_id: user.role === 'BDO' ? String(user.id) : (bdoId || null),
      cro_id: croId || null,
      address: address || null,
      priority: priority || null,
    },
    summary,
    statusBreakdown,
    workTypeBreakdown,
    bdoStats,
    llcStats,
    clientStats,
    propertyStats,
    workOrders,
    monthlyTimeline,
    dailyTimeline,
  });
}
