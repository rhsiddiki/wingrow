import { NextResponse } from 'next/server';
import { listFinancialEdits } from '@/lib/rdFinancialEdits';
import { canReviewRdFinancialEdits } from '@/lib/rdFinancialEditTypes';
import { getAuthUser, isAdmin } from '@/lib/auth';
import { getDb, getCroLlcs } from '@/lib/db';
import { getUtcMinus5DateStr } from '@/lib/timezone';

export async function GET(req: Request) {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const url = new URL(req.url);
  const departmentParam = url.searchParams.get('department');
  const targetDepartment = (user.role !== 'SUPER_ADMIN')
    ? (user.department || 'PRESERVATION')
    : (departmentParam && departmentParam !== 'ALL' ? departmentParam : (departmentParam || 'PRESERVATION'));

  const db = getDb();

  const deptCondition = `(wo.department = ? OR (wo.department IS NULL AND ? = 'PRESERVATION'))`;
  const deptParams = [targetDepartment, targetDepartment];

  let baseCondition = `WHERE ${deptCondition}`;
  const params: (string | number)[] = [...deptParams];

  const croCondition = targetDepartment === 'PRESERVATION'
    ? `wo.llc_id IN (
        SELECT llc_id FROM llc_cro_assignments WHERE cro_id = ?
        UNION
        SELECT l.id FROM llcs l JOIN cro_team_members ctm ON l.team_id = ctm.team_id WHERE ctm.cro_id = ?
      )`
    : `(
        wo.assigned_team_id IN (SELECT team_id FROM cro_team_members WHERE cro_id = ?)
        OR wo.llc_id IN (SELECT id FROM llcs WHERE team_id IN (SELECT team_id FROM cro_team_members WHERE cro_id = ?))
        OR wo.assigned_cro_id = ?
        OR wo.id IN (SELECT wo_id FROM wo_cro_assignments WHERE cro_id = ?)
        OR wo.llc_id IN (SELECT llc_id FROM llc_cro_assignments WHERE cro_id = ?)
      )`;
  const croParams = targetDepartment === 'PRESERVATION'
    ? [user.id, user.id]
    : [user.id, user.id, user.id, user.id, user.id];

  const todayUs = getUtcMinus5DateStr();
  const submissionDateExpr = `COALESCE(
    substr(wo.submitted_at, 1, 10),
    (SELECT substr(h.created_at, 1, 10) FROM wo_history h WHERE h.wo_id = wo.id AND h.new_status IN ('Submitted', 'Re-submitted', 'Re-Submitted') ORDER BY h.id DESC LIMIT 1),
    substr(wo.updated_at, 1, 10)
  )`;

  if (user.role === 'BDO') {
    baseCondition = `WHERE ${deptCondition} AND wo.assigned_bdo_id = ? 
      AND NOT (
        wo.status IN ('Submitted', 'Re-submitted', 'Re-Submitted') 
        AND ${submissionDateExpr} != ?
      )`;
    params.push(user.id, todayUs);
  } else if (user.role === 'CRO') {
    baseCondition = `WHERE ${deptCondition} AND ${croCondition}`;
    params.push(...croParams);
  }

  const whereAnd = (condition: string) => {
    return baseCondition ? `${baseCondition} AND ${condition}` : `WHERE ${condition}`;
  };

  const total = db.prepare(`SELECT COUNT(*) as count FROM work_orders wo ${baseCondition}`).get(...params) as { count: number };
  const pendingRfo = db.prepare(`SELECT COUNT(*) as count FROM work_orders wo ${whereAnd("wo.status IN ('Pending RFO', 'In field Submission', 'In field Submitted')")}`).get(...params) as { count: number };
  const needToAssign = db.prepare(`SELECT COUNT(*) as count FROM work_orders wo ${whereAnd("(wo.status = 'Need to Assign' OR (wo.status = 'In field Submission' AND wo.assigned_bdo_id IS NULL))")}`).get(...params) as { count: number };
  const inProgress = db.prepare(`SELECT COUNT(*) as count FROM work_orders wo ${whereAnd("(wo.status = 'In Progress' OR (wo.status = 'In field Submission' AND wo.assigned_bdo_id IS NOT NULL))")}`).get(...params) as { count: number };
  const followUp = db.prepare(`SELECT COUNT(*) as count FROM work_orders wo ${whereAnd("wo.status IN ('Follow Up', 'Saved & Follow Up', 'Completion, Submitted, and Followup')")}`).get(...params) as { count: number };
  const issues = db.prepare(`SELECT COUNT(*) as count FROM work_orders wo ${whereAnd("wo.status = 'Issue'")}`).get(...params) as { count: number };
  const submitted = db.prepare(`SELECT COUNT(*) as count FROM work_orders wo ${whereAnd("wo.status IN ('Submitted', 'Completion, Submitted Only', 'TETP', 'Waiting For Conjunction', 'Submitted & No charge on V360', 'Vendor Submitted, Holding Contractor Invoice')")}`).get(...params) as { count: number };
  const resubmitted = db.prepare(`SELECT COUNT(*) as count FROM work_orders wo ${whereAnd("wo.status IN ('Re-submitted', 'Re-Submitted')")}`).get(...params) as { count: number };
  const rtv = db.prepare(`SELECT COUNT(*) as count FROM work_orders wo ${whereAnd("wo.status = 'RTV'")}`).get(...params) as { count: number };
  const paidAndClosed = db.prepare(`SELECT COUNT(*) as count FROM work_orders wo ${whereAnd("wo.status IN ('Paid & Closed', 'Closed')")}`).get(...params) as { count: number };
  const cancelled = db.prepare(`SELECT COUNT(*) as count FROM work_orders wo ${whereAnd("wo.status = 'Cancelled'")}`).get(...params) as { count: number };
  const notInAction = db.prepare(`SELECT COUNT(*) as count FROM work_orders wo ${whereAnd("wo.status = 'Not in Action'")}`).get(...params) as { count: number };

  const urgent = db.prepare(`SELECT COUNT(*) as count FROM work_orders wo ${whereAnd("wo.priority = 'Urgent' AND wo.status NOT IN ('Paid & Closed', 'Closed', 'Cancelled')")}`).get(...params) as { count: number };
  const overdue = db.prepare(`SELECT COUNT(*) as count FROM work_orders wo ${whereAnd("wo.due_date < date('now', '-5 hours') AND wo.status NOT IN ('Paid & Closed', 'Closed', 'Cancelled')")}`).get(...params) as { count: number };

  const approvalStats = db.prepare(`
    SELECT COUNT(*) as count, SUM(COALESCE(wo.invoice_amount, 0)) as total_amount 
    FROM work_orders wo 
    ${whereAnd("LOWER(TRIM(wo.work_type)) = 'bid approval'")}
  `).get(...params) as { count: number; total_amount: number | null };

  // Helper query for WOs with joins
  const selectWoBase = `
    SELECT wo.*, 
      c.name as client_name, 
      l.name as llc_name, 
      ct.name as team_name,
      bdo.name as bdo_name, 
      irb.name as issue_raised_by_name,
      COALESCE(
        (SELECT GROUP_CONCAT(u.name, ', ') FROM wo_cro_assignments wca JOIN users u ON wca.cro_id = u.id WHERE wca.wo_id = wo.id),
        cro.name
      ) as cro_name
    FROM work_orders wo
    LEFT JOIN clients c ON wo.client_id = c.id
    LEFT JOIN llcs l ON wo.llc_id = l.id
    LEFT JOIN cro_teams ct ON (wo.assigned_team_id = ct.id OR (wo.assigned_team_id IS NULL AND l.team_id = ct.id))
    LEFT JOIN users bdo ON wo.assigned_bdo_id = bdo.id
    LEFT JOIN users cro ON wo.assigned_cro_id = cro.id
    LEFT JOIN users irb ON wo.issue_raised_by = irb.id
  `;

  // Specific Queues depending on Role
  let pendingRfoQueue: any[] = [];
  let needToAssignQueue: any[] = [];
  let notInActionQueue: any[] = [];
  let inProgressQueue: any[] = [];
  let followUpQueue: any[] = [];
  let submittedQueue: any[] = [];
  let rtvQueue: any[] = [];
  let rfoMarkedQueue: any[] = [];
  let croIssuesQueue: any[] = [];
  let issuesQueue: any[] = [];
  let myLlcs: any[] = [];

  if (user.role === 'CRO') {
    myLlcs = db.prepare(`
      SELECT DISTINCT l.id, l.name, l.created_at, ct.name as team_name
      FROM llcs l
      LEFT JOIN cro_teams ct ON l.team_id = ct.id
      WHERE (l.team_id IN (SELECT team_id FROM cro_team_members WHERE cro_id = ?)
         OR l.id IN (SELECT llc_id FROM llc_cro_assignments WHERE cro_id = ?))
        AND (l.department = ? OR (l.department IS NULL AND ? = 'PRESERVATION'))
      ORDER BY l.name
    `).all(user.id, user.id, targetDepartment, targetDepartment);

    pendingRfoQueue = db.prepare(`
      ${selectWoBase}
      WHERE ${deptCondition} AND ${croCondition}
        AND wo.status IN ('Pending RFO', 'In field Submission', 'In field Submitted')
      ORDER BY wo.updated_at DESC LIMIT 100
    `).all(...deptParams, ...croParams);

    followUpQueue = db.prepare(`
      ${selectWoBase}
      WHERE ${deptCondition} AND ${croCondition}
        AND wo.status IN ('Follow Up', 'Saved & Follow Up', 'Completion, Submitted, and Followup')
      ORDER BY wo.updated_at DESC LIMIT 100
    `).all(...deptParams, ...croParams);

    submittedQueue = db.prepare(`
      ${selectWoBase}
      WHERE ${deptCondition} AND ${croCondition}
        AND wo.status IN ('Submitted', 'Re-submitted', 'Re-Submitted', 'Completion, Submitted Only', 'TETP', 'Waiting For Conjunction', 'Submitted & No charge on V360', 'Vendor Submitted, Holding Contractor Invoice')
      ORDER BY wo.updated_at DESC LIMIT 100
    `).all(...deptParams, ...croParams);

    rtvQueue = db.prepare(`
      ${selectWoBase}
      WHERE ${deptCondition} AND ${croCondition}
        AND wo.status = 'RTV'
      ORDER BY wo.updated_at DESC LIMIT 100
    `).all(...deptParams, ...croParams);

    // WOs marked RFO in office hands (read-only for CRO)
    rfoMarkedQueue = db.prepare(`
      ${selectWoBase}
      WHERE ${deptCondition} AND ${croCondition}
        AND wo.status IN ('Need to Assign', 'Not in Action', 'In Progress')
      ORDER BY wo.updated_at DESC LIMIT 100
    `).all(...deptParams, ...croParams);

    // CRO Issues: WOs flagged as CRO Issue for CRO dashboard
    croIssuesQueue = db.prepare(`
      ${selectWoBase}
      WHERE ${deptCondition} AND ${croCondition}
        AND wo.status = 'Issue' AND wo.issue_type = 'CRO'
      ORDER BY wo.updated_at DESC LIMIT 100
    `).all(...deptParams, ...croParams);
  } else if (user.role === 'ACCOUNTS') {
    submittedQueue = db.prepare(`
      ${selectWoBase}
      WHERE ${deptCondition} AND wo.status IN ('Submitted', 'Re-submitted', 'Re-Submitted', 'Completion, Submitted Only', 'TETP', 'Waiting For Conjunction', 'Submitted & No charge on V360', 'Vendor Submitted, Holding Contractor Invoice')
      ORDER BY wo.updated_at DESC LIMIT 100
    `).all(...deptParams);
  } else if (isAdmin(user.role)) {
    needToAssignQueue = db.prepare(`
      ${selectWoBase}
      WHERE ${deptCondition} AND (wo.status = 'Need to Assign' OR (wo.status = 'In field Submission' AND wo.assigned_bdo_id IS NULL))
      ORDER BY wo.updated_at DESC LIMIT 100
    `).all(...deptParams);

    rtvQueue = db.prepare(`
      ${selectWoBase}
      WHERE ${deptCondition} AND wo.status = 'RTV'
      ORDER BY wo.updated_at DESC LIMIT 100
    `).all(...deptParams);

    notInActionQueue = db.prepare(`
      ${selectWoBase}
      WHERE ${deptCondition} AND wo.status = 'Not in Action'
      ORDER BY wo.updated_at DESC LIMIT 100
    `).all(...deptParams);

    pendingRfoQueue = db.prepare(`
      ${selectWoBase}
      WHERE ${deptCondition} AND wo.status IN ('Pending RFO', 'In field Submission', 'In field Submitted')
      ORDER BY wo.updated_at DESC LIMIT 100
    `).all(...deptParams);

    followUpQueue = db.prepare(`
      ${selectWoBase}
      WHERE ${deptCondition} AND wo.status IN ('Follow Up', 'Saved & Follow Up', 'Completion, Submitted, and Followup')
      ORDER BY wo.updated_at DESC LIMIT 100
    `).all(...deptParams);
  } else if (user.role === 'BDO') {
    notInActionQueue = db.prepare(`
      ${selectWoBase}
      WHERE ${deptCondition} AND wo.assigned_bdo_id = ? AND wo.status = 'Not in Action'
      ORDER BY wo.updated_at DESC LIMIT 100
    `).all(...deptParams, user.id);

    inProgressQueue = db.prepare(`
      ${selectWoBase}
      WHERE ${deptCondition} AND wo.assigned_bdo_id = ? AND wo.status IN ('In Progress', 'In field Submission', 'In field Submitted')
      ORDER BY wo.updated_at DESC LIMIT 100
    `).all(...deptParams, user.id);

    rtvQueue = db.prepare(`
      ${selectWoBase}
      WHERE ${deptCondition} AND wo.assigned_bdo_id = ? AND wo.status = 'RTV'
      ORDER BY wo.updated_at DESC LIMIT 100
    `).all(...deptParams, user.id);

    followUpQueue = db.prepare(`
      ${selectWoBase}
      WHERE ${deptCondition} AND wo.assigned_bdo_id = ? AND wo.status IN ('Follow Up', 'Saved & Follow Up', 'Completion, Submitted, and Followup')
      ORDER BY wo.updated_at DESC LIMIT 100
    `).all(...deptParams, user.id);

    issuesQueue = db.prepare(`
      ${selectWoBase}
      WHERE ${deptCondition} AND wo.assigned_bdo_id = ? AND wo.status = 'Issue'
      ORDER BY CASE WHEN wo.issue_type = 'BDO' THEN 1 WHEN wo.issue_type = 'CRO' THEN 2 ELSE 3 END, wo.updated_at DESC LIMIT 100
    `).all(...deptParams, user.id);

    // Submitted queue for BDO: Standard Submitted/Re-Submitted are included ONLY on their US submission date,
    // while persistent submitted statuses stay in BDO dashboard as long as their status has not changed!
    submittedQueue = db.prepare(`
      ${selectWoBase}
      WHERE ${deptCondition} AND wo.assigned_bdo_id = ? 
        AND (
          (wo.status IN ('Submitted', 'Re-submitted', 'Re-Submitted') AND ${submissionDateExpr} = ?)
          OR wo.status IN ('Completion, Submitted Only', 'TETP', 'Waiting For Conjunction', 'Submitted & No charge on V360', 'Vendor Submitted, Holding Contractor Invoice')
        )
      ORDER BY wo.updated_at DESC LIMIT 100
    `).all(...deptParams, user.id, todayUs);
  }

  // Recent activity
  const recentActivity = db.prepare(`
    SELECT wh.*, u.name as user_name, wo.wo_number
    FROM wo_history wh 
    LEFT JOIN users u ON wh.user_id = u.id
    JOIN work_orders wo ON wh.wo_id = wo.id
    ${baseCondition}
    ORDER BY wh.created_at DESC LIMIT 10
  `).all(...params);

  // Work Order Cancellation Requests Queue (For HOD & Managers review, and CROs own requests)
  const isHodOrManager = user.role === 'SUPER_ADMIN' || user.role === 'HOD' || user.role === 'MANAGER' || user.role === 'BDO_MANAGER';
  let cancellationQueue: any[] = [];
  
  let cancellationQuery = `
    SELECT 
      wcr.id as request_id,
      wcr.wo_id,
      wcr.current_status as original_status,
      wcr.reason as cancellation_reason,
      wcr.status as request_status,
      wcr.created_at as request_created_at,
      u_req.name as requested_by_name,
      u_req.email as requested_by_email,
      u_req.role as requested_by_role,
      wo.wo_number,
      wo.address,
      wo.priority,
      wo.status as current_status,
      wo.cancellation_status,
      wo.due_date,
      wo.work_type,
      wo.invoice_amount,
      c.name as client_name,
      l.name as llc_name,
      bdo.name as bdo_name
    FROM wo_cancellation_requests wcr
    JOIN work_orders wo ON wcr.wo_id = wo.id
    JOIN users u_req ON wcr.requested_by_id = u_req.id
    LEFT JOIN clients c ON wo.client_id = c.id
    LEFT JOIN llcs l ON wo.llc_id = l.id
    LEFT JOIN users bdo ON wo.assigned_bdo_id = bdo.id
    WHERE wcr.status = 'PENDING'
  `;
  const cancellationParams: any[] = [];

  if (targetDepartment && targetDepartment !== 'ALL') {
    cancellationQuery += ` AND (wo.department = ? OR (wo.department IS NULL AND ? = 'PRESERVATION'))`;
    cancellationParams.push(targetDepartment, targetDepartment);
  }

  if (!isHodOrManager) {
    if (user.role === 'CRO') {
      cancellationQuery += ` AND (wcr.requested_by_id = ? OR ${croCondition})`;
      cancellationParams.push(user.id, ...croParams);
    } else {
      cancellationQuery += ` AND wcr.requested_by_id = ?`;
      cancellationParams.push(user.id);
    }
  }

  cancellationQuery += ` ORDER BY wcr.created_at DESC LIMIT 100`;
  cancellationQueue = db.prepare(cancellationQuery).all(...cancellationParams);
  const pendingCancellationsCount = cancellationQueue.length;

  let rdPipelineQueues = null;
  let rdStats = null;
  if (targetDepartment === 'RESIDENTIAL_DEVELOPMENT') {
    const rdImported = db.prepare(`${selectWoBase} ${whereAnd("(wo.rd_stage = 'Imported' OR wo.status = 'Imported')")} ORDER BY wo.created_at ASC`).all(...params);
    const rdAssigned = db.prepare(`${selectWoBase} ${whereAnd("(wo.rd_stage = 'Assigned' OR wo.status = 'Assigned')")} ORDER BY wo.updated_at DESC`).all(...params);
    const rdScheduled = db.prepare(`${selectWoBase} ${whereAnd("(wo.rd_stage = 'Scheduled' OR wo.status = 'Scheduled')")} ORDER BY wo.scheduled_date ASC, wo.updated_at DESC`).all(...params);
    const rdInProgress = db.prepare(`${selectWoBase} ${whereAnd("(wo.rd_stage = 'In progress' OR wo.rd_stage = 'In Progress' OR wo.status = 'In progress' OR wo.status = 'In Progress')")} ORDER BY wo.updated_at DESC`).all(...params);
    const rdRfo = db.prepare(`${selectWoBase} ${whereAnd("(wo.rd_stage = 'RFO' OR wo.status = 'RFO')")} ORDER BY wo.work_completed_at DESC, wo.updated_at DESC`).all(...params);
    const rdClosed = db.prepare(`${selectWoBase} ${whereAnd("(wo.rd_stage = 'Closed' OR wo.status = 'Closed')")} ORDER BY wo.updated_at DESC LIMIT 50`).all(...params);

    const rdUnresponsive = db.prepare(`SELECT COUNT(*) as count FROM work_orders wo ${whereAnd("wo.resident_status = 'Unresponsive'")}`).get(...params) as { count: number } | undefined;

    const isHodOrManager = user.role === 'SUPER_ADMIN' || user.role === 'HOD' || user.role === 'MANAGER' || user.role === 'BDO_MANAGER';
    let pendingRevertsQuery = `
      SELECT r.*, 
             u.name as requested_by_name, 
             u.email as requested_by_email, 
             u.role as requested_by_role,
             wo.wo_number, 
             wo.address, 
             c.name as client_name
      FROM rd_stage_revert_requests r
      JOIN users u ON r.requested_by_id = u.id
      JOIN work_orders wo ON r.wo_id = wo.id
      LEFT JOIN clients c ON wo.client_id = c.id
      WHERE r.status = 'PENDING'
    `;
    const pendingRevertsParams: any[] = [];
    if (!isHodOrManager) {
      pendingRevertsQuery += ` AND (
        wo.assigned_team_id IN (SELECT team_id FROM cro_team_members WHERE cro_id = ?)
        OR wo.llc_id IN (SELECT id FROM llcs WHERE team_id IN (SELECT team_id FROM cro_team_members WHERE cro_id = ?))
        OR wo.assigned_cro_id = ?
        OR wo.id IN (SELECT wo_id FROM wo_cro_assignments WHERE cro_id = ?)
        OR wo.llc_id IN (SELECT llc_id FROM llc_cro_assignments WHERE cro_id = ?)
      )`;
      pendingRevertsParams.push(user.id, user.id, user.id, user.id, user.id);
    }
    pendingRevertsQuery += ` ORDER BY r.created_at ASC`;
    const rdPendingReverts = db.prepare(pendingRevertsQuery).all(...pendingRevertsParams);

    rdPipelineQueues = {
      imported: rdImported,
      assigned: rdAssigned,
      scheduled: rdScheduled,
      inProgress: rdInProgress,
      rfo: rdRfo,
      closed: rdClosed,
      pendingReverts: rdPendingReverts,
      pendingFinancialEditCount: canReviewRdFinancialEdits(user) || (user.role === 'CRO' && user.department === 'RESIDENTIAL_DEVELOPMENT')
        ? listFinancialEdits(db, user).length : 0,
    };

    rdStats = {
      imported: rdImported.length,
      assigned: rdAssigned.length,
      scheduled: rdScheduled.length,
      inProgress: rdInProgress.length,
      rfo: rdRfo.length,
      closed: rdClosed.length,
      unresponsive: rdUnresponsive?.count || 0,
      pendingApprovals: rdPendingReverts.length,
    };
  }

  return NextResponse.json({
    role: user.role,
    userName: user.name,
    department: targetDepartment,
    stats: {
      total: total.count,
      pendingRfo: pendingRfo.count,
      needToAssign: needToAssign.count,
      notInAction: notInAction.count,
      inProgress: inProgress.count,
      followUp: followUp.count,
      issues: issues.count,
      submitted: submitted.count,
      resubmitted: resubmitted.count,
      rtv: rtv.count,
      paidAndClosed: paidAndClosed.count,
      cancelled: cancelled.count,
      pendingCancellations: pendingCancellationsCount,
      urgent: urgent.count,
      overdue: overdue.count,
      approvalCount: approvalStats?.count || 0,
      approvalAmount: approvalStats?.total_amount || 0,
      rdStats,
    },
    queues: {
      pendingRfoQueue,
      needToAssignQueue,
      notInActionQueue,
      inProgressQueue,
      followUpQueue,
      submittedQueue,
      rtvQueue,
      rfoMarkedQueue,
      croIssuesQueue,
      issuesQueue,
      cancellationQueue,
      myLlcs,
      rdPipelineQueues,
    },
    recentActivity,
  });
}
