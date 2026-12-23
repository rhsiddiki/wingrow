import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { extractStateFromAddress } from '@/lib/stateParser';
import { getUtcMinus5DateStr } from '@/lib/timezone';

export async function GET(request: NextRequest) {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const roleUpper = (user.role || '').toUpperCase();
  const allowedRoles = ['SUPER_ADMIN', 'HOD', 'MANAGER', 'BDO_MANAGER'];
  if (!allowedRoles.includes(roleUpper)) {
    return NextResponse.json({ error: 'Daily reporting is restricted to HOD, Manager, or BDO Manager' }, { status: 403 });
  }

  const db = getDb();
  const { searchParams } = new URL(request.url);

  const todayStr = getUtcMinus5DateStr();
  const targetDate = searchParams.get('date') || todayStr;
  const metricFilter = searchParams.get('metric') || 'all'; // all, imported, rfo, non_submitted, non_rfo, issue
  const deptParam = searchParams.get('department') || 'PRESERVATION';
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

  // 1. Total WO Imported on targetDate (Excluding pre-RFO / Pending RFO work orders per BDO Manager reporting requirements)
  const importedQuery = `
    SELECT COUNT(*) as count, COALESCE(SUM(wo.invoice_amount), 0) as total_approval
    FROM work_orders wo
    WHERE ${deptCondition}
      ${llcCondition}
      AND wo.status != 'Pending RFO'
      AND (wo.rfo_date IS NOT NULL OR wo.status NOT IN ('Pending RFO', 'Imported'))
      AND (date(wo.created_at) = ? OR date(wo.created_date) = ? OR date(wo.created_at, '-5 hours') = ?)
  `;
  const importedRes = db.prepare(importedQuery).get(...deptParams, ...llcParams, targetDate, targetDate, targetDate) as { count: number; total_approval: number };

  // 2. Total RFO on targetDate (wo_history.created_at is stored in USA Time UTC - 5)
  const rfoQuery = `
    SELECT COUNT(DISTINCT wo.id) as count
    FROM work_orders wo
    WHERE ${deptCondition}
      ${llcCondition}
      AND (
        substr(wo.rfo_date, 1, 10) = ?
        OR wo.id IN (
          SELECT wo_id FROM wo_history 
          WHERE (action LIKE '%Marked as RFO%' OR (new_status IN ('Need to Assign', 'In Progress') AND old_status = 'Pending RFO'))
            AND substr(created_at, 1, 10) = ?
        )
      )
  `;
  const rfoRes = db.prepare(rfoQuery).get(...deptParams, ...llcParams, targetDate, targetDate) as { count: number };

  // Point-in-Time status reconstruction (wo_history.created_at is stored in USA Time UTC - 5):
  // Evaluates the latest status recorded in wo_history on or before targetDate (US Eastern Time),
  // ignoring payment approvals or other non-work-order actions, falling back to current status.
  const effectiveStatusSubquery = `
    COALESCE(
      (
        SELECT h.new_status 
        FROM wo_history h 
        WHERE h.wo_id = wo.id 
          AND h.new_status IS NOT NULL 
          AND TRIM(h.new_status) != ''
          AND h.action NOT LIKE 'Payment Request Status%'
          AND h.new_status NOT IN ('APPROVED', 'PAID', 'QUEUED', 'PROCESSED', 'REJECTED')
          AND substr(h.created_at, 1, 10) <= ?
        ORDER BY h.id DESC 
        LIMIT 1
      ),
      wo.status
    )
  `;

  // Point-in-Time submission date (USA Time UTC - 5) for Submitted / Re-Submitted orders as of targetDate
  const submittedDateSubquery = `
    COALESCE(
      (
        SELECT substr(h.created_at, 1, 10)
        FROM wo_history h
        WHERE h.wo_id = wo.id
          AND h.new_status IN ('Submitted', 'Re-submitted', 'Re-Submitted')
          AND substr(h.created_at, 1, 10) <= ?
        ORDER BY h.id DESC
        LIMIT 1
      ),
      substr(wo.submitted_at, 1, 10),
      substr(wo.updated_at, 1, 10)
    )
  `;

  // Base CTEs:
  // 1) daily_work_orders: reconstructs status & submitted_date as of targetDate (US Eastern Time).
  // 2) scoped_daily_work_orders:
  //    - Excludes work orders before marked Ready for Office ('Pending RFO').
  //    - Standard 'Submitted', 'Re-submitted', 'Re-Submitted' orders appear ONLY on their exact US submission date (targetDate).
  //    - Persistent holding statuses ('Completion, Submitted Only', 'TETP', 'Waiting For Conjunction', 'Submitted & No charge on V360', 'Vendor Submitted, Holding Contractor Invoice') remain visible until changed.
  const dailyWorkOrdersCte = `
    WITH daily_work_orders AS (
      SELECT 
        wo.id,
        wo.wo_number,
        wo.address,
        wo.state,
        wo.priority,
        wo.work_type,
        wo.invoice_amount,
        wo.in_field_submitted,
        wo.is_issue,
        wo.rtv_at,
        wo.created_date,
        wo.created_at,
        wo.rfo_date,
        wo.due_date,
        wo.submitted_at,
        wo.issue_type,
        wo.cancellation_status,
        wo.cancellation_reason,
        wo.client_id,
        wo.llc_id,
        wo.assigned_bdo_id,
        wo.assigned_cro_id,
        wo.department,
        ${effectiveStatusSubquery} as status,
        ${submittedDateSubquery} as submitted_date
      FROM work_orders wo
      WHERE ${deptCondition}
        ${llcCondition}
        AND (
          (
            (substr(wo.created_date, 1, 10) <= ? OR date(wo.created_at, '-5 hours') <= ? OR substr(wo.created_at, 1, 10) <= ?)
            AND wo.status != 'Pending RFO'
            AND (wo.rfo_date IS NOT NULL OR wo.status NOT IN ('Pending RFO', 'Imported'))
          )
          OR (
            wo.status IN (
              'Completion, Submitted Only',
              'TETP',
              'Waiting For Conjunction',
              'Submitted & No charge on V360',
              'Vendor Submitted, Holding Contractor Invoice'
            )
          )
        )
    ),
    scoped_daily_work_orders AS (
      SELECT *
      FROM daily_work_orders dwo
      WHERE dwo.status != 'Pending RFO'
        AND NOT (
          dwo.status IN ('Submitted', 'Re-submitted', 'Re-Submitted')
          AND COALESCE(dwo.submitted_date, '') != ?
        )
    )
  `;

  const cteParams: (string | number)[] = [
    targetDate, // effectiveStatusSubquery
    targetDate, // submittedDateSubquery
    ...deptParams,
    ...llcParams,
    targetDate, targetDate, targetDate, // daily_work_orders WHERE
    targetDate // scoped_daily_work_orders WHERE
  ];

  // 3. Total Non-submitted as of targetDate based on reconstructed point-in-time status
  const nonSubmittedQuery = `
    ${dailyWorkOrdersCte}
    SELECT COUNT(*) as count
    FROM scoped_daily_work_orders dwo
    WHERE dwo.status IN ('Not in Action', 'In Progress', 'Saved & Follow Up', 'Need to Assign')
  `;
  const nonSubmittedRes = db.prepare(nonSubmittedQuery).get(...cteParams) as { count: number };

  // 4. Persistent / Holding Submissions (TETP, Conjunction, V360, Holding Invoice, Completion Only)
  // These stay visible in daily reporting as long as they are not changed!
  const persistentSubmittedQuery = `
    ${dailyWorkOrdersCte}
    SELECT COUNT(*) as count
    FROM scoped_daily_work_orders dwo
    WHERE dwo.status IN (
      'Completion, Submitted Only',
      'TETP',
      'Waiting For Conjunction',
      'Submitted & No charge on V360',
      'Vendor Submitted, Holding Contractor Invoice'
    )
  `;
  const persistentSubmittedRes = db.prepare(persistentSubmittedQuery).get(...cteParams) as { count: number };

  // 5. Total Issue as of targetDate based on reconstructed point-in-time status
  const issueQuery = `
    ${dailyWorkOrdersCte}
    SELECT COUNT(DISTINCT dwo.id) as count
    FROM scoped_daily_work_orders dwo
    WHERE dwo.status = 'Issue'
      OR dwo.id IN (
        SELECT wo_id FROM wo_history 
        WHERE (action LIKE '%issue%' OR new_status = 'Issue')
          AND substr(created_at, 1, 10) = ?
      )
  `;
  const issueRes = db.prepare(issueQuery).get(...cteParams, targetDate) as { count: number };

  // 6. Total Approval Amount across active/imported orders for that date
  const approvalQuery = `
    SELECT COALESCE(SUM(wo.invoice_amount), 0) as total_amount
    FROM work_orders wo
    WHERE ${deptCondition}
      ${llcCondition}
      AND wo.status != 'Pending RFO'
      AND (wo.rfo_date IS NOT NULL OR wo.status NOT IN ('Pending RFO', 'Imported'))
      AND (date(wo.created_at) = ? OR date(wo.created_date) = ? OR date(wo.created_at, '-5 hours') = ? OR date(wo.rfo_date) = ?)
  `;
  const approvalRes = db.prepare(approvalQuery).get(...deptParams, ...llcParams, targetDate, targetDate, targetDate, targetDate) as { total_amount: number };

  // 6b. Status counts across scoped orders on targetDate (Submitted/Re-Submitted only counted on their submission date)
  const statusCountsQuery = `
    ${dailyWorkOrdersCte}
    SELECT dwo.status, COUNT(*) as count
    FROM scoped_daily_work_orders dwo
    GROUP BY dwo.status
  `;
  const statusRows = db.prepare(statusCountsQuery).all(...cteParams) as { status: string; count: number }[];

  const ALL_BDO_STATUSES = [
    'Submitted',
    'Re-Submitted',
    'Completion, Submitted Only',
    'TETP',
    'Waiting For Conjunction',
    'Submitted & No charge on V360',
    'Vendor Submitted, Holding Contractor Invoice',
    'Saved & Follow Up',
    'Completion, Submitted, and Followup',
    'Follow Up',
    'In field Submission',
    'In field Submitted',
    'In Progress',
    'Not in Action',
    'RTV'
  ];

  const BDO_STATUS_GROUPS: Record<string, string[]> = {
    submission: [
      'Submitted',
      'Re-Submitted',
      'Re-submitted',
      'Completion, Submitted Only',
      'TETP',
      'Waiting For Conjunction',
      'Submitted & No charge on V360',
      'Vendor Submitted, Holding Contractor Invoice'
    ],
    follow_up: [
      'Saved & Follow Up',
      'Completion, Submitted, and Followup',
      'Follow Up'
    ],
    general_progress: [
      'In Progress',
      'Not in Action',
      'RTV'
    ],
    in_field: [
      'In field Submission',
      'In field Submitted'
    ]
  };

  const statusCounts: Record<string, number> = {};
  for (const row of statusRows) {
    if (row.status) {
      const normalizedStatus = row.status === 'Re-submitted' ? 'Re-Submitted' : row.status;
      statusCounts[normalizedStatus] = (statusCounts[normalizedStatus] || 0) + row.count;
    }
  }
  for (const st of ALL_BDO_STATUSES) {
    if (typeof statusCounts[st] !== 'number') {
      statusCounts[st] = 0;
    }
  }

  const statusGroupTotals: Record<string, number> = {};
  for (const [key, groupList] of Object.entries(BDO_STATUS_GROUPS)) {
    const uniqueStatuses = Array.from(new Set(groupList.map(s => (s === 'Re-submitted' ? 'Re-Submitted' : s))));
    statusGroupTotals[key] = uniqueStatuses.reduce((sum, s) => sum + (statusCounts[s] || 0), 0);
  }

  // 7. Work Orders list for the selected day / filter using scoped point-in-time status
  let woFilterCondition = '';
  const woFilterParams: (string | number)[] = [...cteParams];

  if (metricFilter === 'imported') {
    woFilterCondition = 'AND (date(dwo.created_at) = ? OR date(dwo.created_date) = ? OR date(dwo.created_at, "-5 hours") = ?)';
    woFilterParams.push(targetDate, targetDate, targetDate);
  } else if (metricFilter === 'rfo') {
    woFilterCondition = `AND (
      substr(dwo.rfo_date, 1, 10) = ? 
      OR dwo.id IN (
        SELECT wo_id FROM wo_history 
        WHERE (action LIKE '%Marked as RFO%' OR (new_status IN ('Need to Assign', 'In Progress') AND old_status = 'Pending RFO'))
          AND substr(created_at, 1, 10) = ?
      )
    )`;
    woFilterParams.push(targetDate, targetDate);
  } else if (metricFilter === 'non_submitted') {
    woFilterCondition = `AND dwo.status IN ('Not in Action', 'In Progress', 'Saved & Follow Up', 'Need to Assign')`;
  } else if (metricFilter === 'persistent_submitted' || metricFilter === 'holding_submitted' || metricFilter === 'non_rfo') {
    woFilterCondition = `AND dwo.status IN ('Completion, Submitted Only', 'TETP', 'Waiting For Conjunction', 'Submitted & No charge on V360', 'Vendor Submitted, Holding Contractor Invoice')`;
  } else if (metricFilter === 'issue') {
    woFilterCondition = `AND (
      dwo.status = 'Issue'
      OR dwo.id IN (
        SELECT wo_id FROM wo_history 
        WHERE (action LIKE '%issue%' OR new_status = 'Issue')
          AND substr(created_at, 1, 10) = ?
      )
    )`;
    woFilterParams.push(targetDate);
  } else if (metricFilter.startsWith('status:')) {
    const rawStatus = metricFilter.slice(7);
    if (rawStatus === 'Re-Submitted' || rawStatus === 'Re-submitted') {
      woFilterCondition = `AND dwo.status IN ('Re-submitted', 'Re-Submitted')`;
    } else {
      woFilterCondition = `AND dwo.status = ?`;
      woFilterParams.push(rawStatus);
    }
  } else if (metricFilter.startsWith('status_group:')) {
    const groupKey = metricFilter.slice(13);
    const groupStatuses = BDO_STATUS_GROUPS[groupKey] || [];
    if (groupStatuses.length > 0) {
      const placeholders = groupStatuses.map(() => '?').join(', ');
      woFilterCondition = `AND dwo.status IN (${placeholders})`;
      woFilterParams.push(...groupStatuses);
    }
  } else if (ALL_BDO_STATUSES.includes(metricFilter)) {
    if (metricFilter === 'Re-Submitted') {
      woFilterCondition = `AND dwo.status IN ('Re-submitted', 'Re-Submitted')`;
    } else {
      woFilterCondition = `AND dwo.status = ?`;
      woFilterParams.push(metricFilter);
    }
  } else {
    // 'all' for targetDate:
    // - WOs submitted/re-submitted on targetDate (already enforced by scoped_daily_work_orders)
    // - WOs active/imported/RFO/transitioned on targetDate
    // - Persistent holding submitted WOs until changed
    woFilterCondition = `AND (
      date(dwo.created_at) = ?
      OR date(dwo.created_date) = ?
      OR date(dwo.created_at, '-5 hours') = ?
      OR substr(dwo.rfo_date, 1, 10) = ?
      OR dwo.id IN (SELECT wo_id FROM wo_history WHERE substr(created_at, 1, 10) = ?)
      OR (dwo.status IN ('Submitted', 'Re-submitted', 'Re-Submitted') AND dwo.submitted_date = ?)
      OR dwo.status IN (
        'Completion, Submitted Only',
        'TETP',
        'Waiting For Conjunction',
        'Submitted & No charge on V360',
        'Vendor Submitted, Holding Contractor Invoice'
      )
    )`;
    woFilterParams.push(targetDate, targetDate, targetDate, targetDate, targetDate, targetDate);
  }

  const workOrdersQuery = `
    ${dailyWorkOrdersCte}
    SELECT 
      dwo.id,
      dwo.wo_number,
      dwo.address,
      dwo.state,
      dwo.status,
      dwo.priority,
      dwo.work_type,
      dwo.invoice_amount,
      dwo.in_field_submitted,
      dwo.is_issue,
      dwo.rtv_at,
      dwo.created_date,
      dwo.created_at,
      dwo.rfo_date,
      dwo.due_date,
      dwo.submitted_at,
      dwo.submitted_date,
      dwo.issue_type,
      dwo.cancellation_status,
      dwo.cancellation_reason,
      c.name as client_name,
      l.name as llc_name,
      u_bdo.name as bdo_name,
      u_cro.name as cro_name
    FROM scoped_daily_work_orders dwo
    LEFT JOIN clients c ON dwo.client_id = c.id
    LEFT JOIN llcs l ON dwo.llc_id = l.id
    LEFT JOIN users u_bdo ON dwo.assigned_bdo_id = u_bdo.id
    LEFT JOIN users u_cro ON dwo.assigned_cro_id = u_cro.id
    WHERE 1=1
      ${woFilterCondition}
    ORDER BY dwo.id DESC
  `;

  const workOrders = db.prepare(workOrdersQuery).all(...woFilterParams) as any[];
  const enrichedWorkOrders = workOrders.map((wo) => ({
    ...wo,
    state: (wo.state && String(wo.state).trim()) || extractStateFromAddress(wo.address) || null,
  }));

  // 8. Full Event Details for this Date (wo_history.created_at is stored in USA Time UTC - 5)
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
      AND substr(h.created_at, 1, 10) = ?
    ORDER BY h.id DESC
    LIMIT 250
  `;
  const events = db.prepare(eventsQuery).all(...deptParams, ...llcParams, targetDate) as any[];

  return NextResponse.json({
    date: targetDate,
    department: deptParam,
    llc: filterLlcId ? String(filterLlcId) : (llcParam === 'UNASSIGNED' ? 'UNASSIGNED' : 'ALL'),
    llc_name: filterLlcName || (llcParam === 'UNASSIGNED' ? 'Unassigned LLC' : 'All LLCs'),
    available_llcs: availableLlcs,
    metrics: {
      total_imported: importedRes.count || 0,
      total_rfo: rfoRes.count || 0,
      total_non_submitted: nonSubmittedRes.count || 0,
      total_persistent_submitted: persistentSubmittedRes.count || 0,
      total_non_rfo: persistentSubmittedRes.count || 0,
      total_issue: issueRes.count || 0,
      total_approval_amount: approvalRes.total_amount || importedRes.total_approval || 0,
    },
    status_counts: statusCounts,
    status_group_totals: statusGroupTotals,
    work_orders: enrichedWorkOrders,
    events,
  });
}
