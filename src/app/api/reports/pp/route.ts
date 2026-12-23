import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { getDb } from '@/lib/db';

export async function GET(request: NextRequest) {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const roleUpper = (user.role || '').toUpperCase();
  const allowedRoles = ['SUPER_ADMIN', 'HOD', 'MANAGER', 'BDO_MANAGER'];
  if (!allowedRoles.includes(roleUpper)) {
    return NextResponse.json({ error: 'P&P reporting is restricted to HOD, Manager, or BDO Manager' }, { status: 403 });
  }

  const db = getDb();
  const { searchParams } = new URL(request.url);

  const todayStr = new Date().toISOString().split('T')[0];
  const targetDate = searchParams.get('date') || todayStr;
  const deptParam = searchParams.get('department') || 'PRESERVATION';
  const metricFilter = searchParams.get('metric') || 'all';
  const llcParam = searchParams.get('llc') || searchParams.get('llc_id') || 'ALL';

  const deptCondition = deptParam === 'ALL'
    ? '1=1'
    : "(wo.department = ? OR (wo.department IS NULL AND ? = 'PRESERVATION'))";
  const deptParams = deptParam === 'ALL' ? [] : [deptParam, deptParam];

  // Available LLCs for dropdown selection
  const availableLlcs = db.prepare(`
    SELECT id, name FROM llcs
    ${deptParam === 'ALL' ? '' : "WHERE department = ? OR department IS NULL"}
    ORDER BY name ASC
  `).all(deptParam === 'ALL' ? [] : [deptParam]) as { id: number; name: string }[];

  let filterLlcId: number | null = null;
  let filterLlcName: string | null = null;
  let llcCondition = '';
  const llcParams: (string | number)[] = [];

  if (llcParam && llcParam !== 'ALL') {
    if (llcParam === 'UNASSIGNED') {
      llcCondition = 'AND wo.llc_id IS NULL';
      filterLlcName = 'Unassigned';
    } else if (/^\d+$/.test(llcParam)) {
      filterLlcId = Number(llcParam);
      const row = db.prepare('SELECT name FROM llcs WHERE id = ?').get(filterLlcId) as any;
      filterLlcName = row?.name || `LLC #${filterLlcId}`;
      llcCondition = 'AND wo.llc_id = ?';
      llcParams.push(filterLlcId);
    } else {
      const row = db.prepare('SELECT id, name FROM llcs WHERE LOWER(name) = LOWER(?)').get(llcParam) as any;
      if (row && typeof row.id === 'number') {
        const foundId = row.id as number;
        filterLlcId = foundId;
        filterLlcName = row.name;
        llcCondition = 'AND wo.llc_id = ?';
        llcParams.push(foundId);
      } else {
        llcCondition = 'AND wo.llc_id IN (SELECT id FROM llcs WHERE LOWER(name) = LOWER(?))';
        llcParams.push(llcParam);
        filterLlcName = llcParam;
      }
    }
  }

  // Only Grass Cut and Snow removal are considered Seasonal
  const seasonalPattern = "(LOWER(wo.work_type) LIKE '%grass%' OR LOWER(wo.work_type) LIKE '%snow%')";

  // a. Work Orders in PPW
  const ppwQuery = `
    SELECT COUNT(*) as count
    FROM work_orders wo
    WHERE ${deptCondition}
      ${llcCondition}
      AND wo.ppw IS NOT NULL AND TRIM(wo.ppw) != ''
      AND date(wo.created_at) <= ?
      AND wo.status NOT IN ('Paid & Closed', 'Closed', 'Cancelled')
  `;
  const ppwCount = (db.prepare(ppwQuery).get(...deptParams, ...llcParams, targetDate) as any)?.count || 0;

  // b. Work Orders in Queue (P&P) - Non-seasonal active queue
  const queuePpQuery = `
    SELECT COUNT(*) as count
    FROM work_orders wo
    WHERE ${deptCondition}
      ${llcCondition}
      AND wo.status IN ('Pending RFO', 'Need to Assign', 'Not in Action', 'In Progress')
      AND NOT ${seasonalPattern}
      AND date(wo.created_at) <= ?
  `;
  const queuePpCount = (db.prepare(queuePpQuery).get(...deptParams, ...llcParams, targetDate) as any)?.count || 0;

  // c. Work Orders in Queue (Seasonal)
  const queueSeasonalQuery = `
    SELECT COUNT(*) as count
    FROM work_orders wo
    WHERE ${deptCondition}
      ${llcCondition}
      AND wo.status IN ('Pending RFO', 'Need to Assign', 'Not in Action', 'In Progress')
      AND ${seasonalPattern}
      AND date(wo.created_at) <= ?
  `;
  const queueSeasonalCount = (db.prepare(queueSeasonalQuery).get(...deptParams, ...llcParams, targetDate) as any)?.count || 0;

  // d. Work Orders Imported on targetDate
  const importedQuery = `
    SELECT COUNT(*) as count, COALESCE(SUM(wo.invoice_amount), 0) as total_approval
    FROM work_orders wo
    WHERE ${deptCondition}
      ${llcCondition}
      AND (date(wo.created_at) = ? OR date(wo.created_date) = ? OR date(wo.created_at, '-5 hours') = ?)
  `;
  const importedRes = db.prepare(importedQuery).get(...deptParams, ...llcParams, targetDate, targetDate, targetDate) as any;
  const importedCount = importedRes?.count || 0;

  // e. Work Orders Imported (Seasonal)
  const importedSeasonalQuery = `
    SELECT COUNT(*) as count
    FROM work_orders wo
    WHERE ${deptCondition}
      ${llcCondition}
      AND (date(wo.created_at) = ? OR date(wo.created_date) = ? OR date(wo.created_at, '-5 hours') = ?)
      AND ${seasonalPattern}
  `;
  const importedSeasonalCount = (db.prepare(importedSeasonalQuery).get(...deptParams, ...llcParams, targetDate, targetDate, targetDate) as any)?.count || 0;

  // f. Work Orders Made R.F.O
  const rfoQuery = `
    SELECT COUNT(DISTINCT wo.id) as count
    FROM work_orders wo
    WHERE ${deptCondition}
      ${llcCondition}
      AND (
        date(wo.rfo_date) = ?
        OR wo.id IN (
          SELECT wo_id FROM wo_history 
          WHERE (action LIKE '%Marked as RFO%' OR (new_status IN ('Need to Assign', 'In Progress') AND old_status = 'Pending RFO'))
            AND (date(created_at) = ? OR date(created_at, '-5 hours') = ?)
        )
      )
  `;
  const rfoCount = (db.prepare(rfoQuery).get(...deptParams, ...llcParams, targetDate, targetDate, targetDate) as any)?.count || 0;

  // g. Work Orders Made R.F.O (Seasonal)
  const rfoSeasonalQuery = `
    SELECT COUNT(DISTINCT wo.id) as count
    FROM work_orders wo
    WHERE ${deptCondition}
      ${llcCondition}
      AND ${seasonalPattern}
      AND (
        date(wo.rfo_date) = ?
        OR wo.id IN (
          SELECT wo_id FROM wo_history 
          WHERE (action LIKE '%Marked as RFO%' OR (new_status IN ('Need to Assign', 'In Progress') AND old_status = 'Pending RFO'))
            AND (date(created_at) = ? OR date(created_at, '-5 hours') = ?)
        )
      )
  `;
  const rfoSeasonalCount = (db.prepare(rfoSeasonalQuery).get(...deptParams, ...llcParams, targetDate, targetDate, targetDate) as any)?.count || 0;

  // h. Late W/O(s)
  const lateQuery = `
    SELECT COUNT(*) as count
    FROM work_orders wo
    WHERE ${deptCondition}
      ${llcCondition}
      AND wo.due_date IS NOT NULL AND wo.due_date < ?
      AND wo.status NOT IN ('Paid & Closed', 'Closed', 'Cancelled')
  `;
  const lateCount = (db.prepare(lateQuery).get(...deptParams, ...llcParams, targetDate) as any)?.count || 0;

  // Total Active WOs for Percentage calculation
  const totalActiveQuery = `
    SELECT COUNT(*) as count
    FROM work_orders wo
    WHERE ${deptCondition}
      ${llcCondition}
      AND date(wo.created_at) <= ?
      AND wo.status NOT IN ('Paid & Closed', 'Closed', 'Cancelled')
  `;
  const totalActiveCount = (db.prepare(totalActiveQuery).get(...deptParams, ...llcParams, targetDate) as any)?.count || 0;

  // i. Remaining WOs in the Queue (%) (TETA WOs-)
  const totalQueue = queuePpCount + queueSeasonalCount;
  const remainingQueuePct = totalActiveCount > 0 ? Number(((totalQueue / totalActiveCount) * 100).toFixed(1)) : 0;

  // j. Follow Up
  const followUpQuery = `
    SELECT COUNT(*) as count
    FROM work_orders wo
    WHERE ${deptCondition}
      ${llcCondition}
      AND wo.status IN ('Saved & Follow Up', 'Completion, Submitted, and Followup', 'Follow Up')
      AND date(wo.created_at) <= ?
  `;
  const followUpCount = (db.prepare(followUpQuery).get(...deptParams, ...llcParams, targetDate) as any)?.count || 0;

  // k. Crews Onboarded
  let crewsOnboarded = 0;
  if (filterLlcId) {
    const llcCroCount = (db.prepare('SELECT COUNT(*) as count FROM llc_cro_assignments WHERE llc_id = ?').get(filterLlcId) as any)?.count || 0;
    crewsOnboarded = llcCroCount || 1;
  } else {
    const crewsQuery = `
      SELECT 
        (SELECT COUNT(*) FROM cro_teams WHERE department = 'PRESERVATION') as teams_count,
        (SELECT COUNT(*) FROM cro_team_members WHERE team_id IN (SELECT id FROM cro_teams WHERE department = 'PRESERVATION')) as members_count,
        (SELECT COUNT(*) FROM users WHERE role = 'CRO' AND active = 1 AND (department = 'PRESERVATION' OR department = 'ALL')) as cro_count
    `;
    const crewsRes = db.prepare(crewsQuery).get() as any;
    crewsOnboarded = crewsRes?.teams_count || crewsRes?.cro_count || 0;
  }

  // l. Approval Amount
  const approvalSumQuery = `
    SELECT COALESCE(SUM(wo.invoice_amount), 0) as total_approval
    FROM work_orders wo
    WHERE ${deptCondition}
      ${llcCondition}
      AND (date(wo.created_at) = ? OR date(wo.created_date) = ? OR date(wo.created_at, '-5 hours') = ? OR date(wo.rfo_date) = ?)
  `;
  const approvalSum = (db.prepare(approvalSumQuery).get(...deptParams, ...llcParams, targetDate, targetDate, targetDate, targetDate) as any)?.total_approval || 0;

  // Work Orders List with metric filtering
  let woFilterCondition = '';
  const woParams: (string | number)[] = [...deptParams, ...llcParams];

  if (metricFilter === 'ppw') {
    woFilterCondition = `AND wo.ppw IS NOT NULL AND TRIM(wo.ppw) != '' AND (date(wo.created_date) <= ? OR date(wo.created_at, '-5 hours') <= ? OR date(wo.created_at) <= ?) AND wo.status NOT IN ('Paid & Closed', 'Closed', 'Cancelled')`;
    woParams.push(targetDate, targetDate, targetDate);
  } else if (metricFilter === 'queue_pp') {
    woFilterCondition = `AND wo.status IN ('Pending RFO', 'Need to Assign', 'Not in Action', 'In Progress') AND NOT ${seasonalPattern} AND (date(wo.created_date) <= ? OR date(wo.created_at, '-5 hours') <= ? OR date(wo.created_at) <= ?)`;
    woParams.push(targetDate, targetDate, targetDate);
  } else if (metricFilter === 'queue_seasonal') {
    woFilterCondition = `AND wo.status IN ('Pending RFO', 'Need to Assign', 'Not in Action', 'In Progress') AND ${seasonalPattern} AND (date(wo.created_date) <= ? OR date(wo.created_at, '-5 hours') <= ? OR date(wo.created_at) <= ?)`;
    woParams.push(targetDate, targetDate, targetDate);
  } else if (metricFilter === 'imported') {
    woFilterCondition = `AND (date(wo.created_at) = ? OR date(wo.created_date) = ? OR date(wo.created_at, '-5 hours') = ?)`;
    woParams.push(targetDate, targetDate, targetDate);
  } else if (metricFilter === 'imported_seasonal') {
    woFilterCondition = `AND (date(wo.created_at) = ? OR date(wo.created_date) = ? OR date(wo.created_at, '-5 hours') = ?) AND ${seasonalPattern}`;
    woParams.push(targetDate, targetDate, targetDate);
  } else if (metricFilter === 'rfo') {
    woFilterCondition = `AND (
      date(wo.rfo_date) = ?
      OR wo.id IN (
        SELECT wo_id FROM wo_history 
        WHERE (action LIKE '%Marked as RFO%' OR (new_status IN ('Need to Assign', 'In Progress') AND old_status = 'Pending RFO'))
          AND (date(created_at) = ? OR date(created_at, '-5 hours') = ?)
      )
    )`;
    woParams.push(targetDate, targetDate, targetDate);
  } else if (metricFilter === 'rfo_seasonal') {
    woFilterCondition = `AND ${seasonalPattern} AND (
      date(wo.rfo_date) = ?
      OR wo.id IN (
        SELECT wo_id FROM wo_history 
        WHERE (action LIKE '%Marked as RFO%' OR (new_status IN ('Need to Assign', 'In Progress') AND old_status = 'Pending RFO'))
          AND (date(created_at) = ? OR date(created_at, '-5 hours') = ?)
      )
    )`;
    woParams.push(targetDate, targetDate, targetDate);
  } else if (metricFilter === 'late') {
    woFilterCondition = `AND wo.due_date IS NOT NULL AND wo.due_date < ? AND wo.status NOT IN ('Paid & Closed', 'Closed', 'Cancelled')`;
    woParams.push(targetDate);
  } else if (metricFilter === 'followup') {
    woFilterCondition = `AND wo.status IN ('Saved & Follow Up', 'Completion, Submitted, and Followup', 'Follow Up') AND (date(wo.created_at) <= ? OR date(wo.created_at, '-5 hours') <= ?)`;
    woParams.push(targetDate, targetDate);
  } else {
    // all
    woFilterCondition = `AND (
      date(wo.created_at) = ?
      OR date(wo.created_date) = ?
      OR date(wo.created_at, '-5 hours') = ?
      OR date(wo.rfo_date) = ?
      OR wo.id IN (SELECT wo_id FROM wo_history WHERE date(created_at) = ? OR date(created_at, '-5 hours') = ?)
    )`;
    woParams.push(targetDate, targetDate, targetDate, targetDate, targetDate, targetDate);
  }

  const workOrdersQuery = `
    SELECT 
      wo.id,
      wo.wo_number,
      wo.address,
      wo.status,
      wo.priority,
      wo.work_type,
      wo.invoice_amount,
      wo.ppw,
      wo.ppw_date,
      wo.in_field_submitted,
      wo.created_date,
      wo.created_at,
      wo.rfo_date,
      wo.due_date,
      wo.initial_due_date,
      wo.ecd_date,
      wo.ecd_comment,
      wo.material_cost,
      wo.contractor_payment,
      wo.issue_type,
      wo.cancellation_status,
      wo.cancellation_reason,
      c.name as client_name,
      l.name as llc_name,
      u_bdo.name as bdo_name,
      u_cro.name as cro_name
    FROM work_orders wo
    LEFT JOIN clients c ON wo.client_id = c.id
    LEFT JOIN llcs l ON wo.llc_id = l.id
    LEFT JOIN users u_bdo ON wo.assigned_bdo_id = u_bdo.id
    LEFT JOIN users u_cro ON wo.assigned_cro_id = u_cro.id
    WHERE ${deptCondition}
      ${llcCondition}
      ${woFilterCondition}
    ORDER BY wo.id DESC
  `;
  const workOrders = db.prepare(workOrdersQuery).all(...woParams) as any[];

  // Event audit trail for that date (scoped to LLC if filtered)
  const eventsQuery = `
    SELECT 
      h.id,
      h.wo_id,
      h.action,
      h.old_status,
      h.new_status,
      h.details,
      h.created_at,
      u.name as user_name,
      u.role as user_role,
      wo.wo_number,
      wo.address,
      wo.work_type,
      wo.invoice_amount,
      l.name as llc_name
    FROM wo_history h
    JOIN work_orders wo ON h.wo_id = wo.id
    LEFT JOIN llcs l ON wo.llc_id = l.id
    LEFT JOIN users u ON h.user_id = u.id
    WHERE ${deptCondition}
      ${llcCondition}
      AND (date(h.created_at) = ? OR date(h.created_at, '-5 hours') = ?)
    ORDER BY h.id DESC
    LIMIT 250
  `;
  const events = db.prepare(eventsQuery).all(...deptParams, ...llcParams, targetDate, targetDate) as any[];

  return NextResponse.json({
    date: targetDate,
    department: deptParam,
    llc: filterLlcId ? String(filterLlcId) : (llcParam === 'UNASSIGNED' ? 'UNASSIGNED' : 'ALL'),
    llc_name: filterLlcName || (llcParam === 'UNASSIGNED' ? 'Unassigned LLC' : 'All LLCs'),
    available_llcs: availableLlcs,
    metrics: {
      wos_in_ppw: ppwCount,
      wos_in_queue_pp: queuePpCount,
      wos_in_queue_seasonal: queueSeasonalCount,
      wos_imported: importedCount,
      wos_imported_seasonal: importedSeasonalCount,
      wos_made_rfo: rfoCount,
      wos_made_rfo_seasonal: rfoSeasonalCount,
      late_wos: lateCount,
      remaining_queue_pct: remainingQueuePct,
      follow_up_count: followUpCount,
      crews_onboarded: crewsOnboarded,
      approval_amount: approvalSum || importedRes?.total_approval || 0,
    },
    work_orders: workOrders,
    events,
  });
}
