import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser, isAdmin } from '@/lib/auth';
import { getDb, WorkOrder, WoComment, WoHistory } from '@/lib/db';
import { ContractorValidationError, normalizeWoContractors } from '@/lib/woContractors';
import { getUtcMinus5DateStr, getUtcMinus5DateTimeStr } from '@/lib/timezone';
import { createNotification } from '@/lib/notifications';
import { insertWoCommentWithPpwSync } from '@/lib/ppwAutomationService';

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: NextRequest, context: RouteContext) {
  const user = await getAuthUser(_request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { id } = await context.params;
  const db = getDb();

  const workOrder = db.prepare(`
    SELECT wo.*, 
      c.name as client_name, 
      l.name as llc_name, l.discount_rate as llc_discount_rate,
      l.ppw_automation_enabled as llc_ppw_automation_enabled, l.ppw_webhook_url as llc_ppw_webhook_url,
      ct.name as team_name,
      bdo.name as bdo_name, 
      COALESCE(
        (SELECT GROUP_CONCAT(u.name, ', ') FROM wo_cro_assignments wca JOIN users u ON wca.cro_id = u.id WHERE wca.wo_id = wo.id),
        cro.name
      ) as cro_name,
      ab.name as assigned_by_name,
      irb.name as issue_raised_by_name,
      ires.name as issue_resolved_by_name,
      pwo.wo_number as parent_wo_number,
      pwo.address as parent_wo_address,
      (SELECT COUNT(*) FROM work_orders cwo WHERE cwo.parent_wo_id = wo.id) as child_count
    FROM work_orders wo
    LEFT JOIN work_orders pwo ON wo.parent_wo_id = pwo.id
    LEFT JOIN clients c ON wo.client_id = c.id
    LEFT JOIN llcs l ON wo.llc_id = l.id
    LEFT JOIN cro_teams ct ON (wo.assigned_team_id = ct.id OR (wo.assigned_team_id IS NULL AND l.team_id = ct.id))
    LEFT JOIN users bdo ON wo.assigned_bdo_id = bdo.id
    LEFT JOIN users cro ON wo.assigned_cro_id = cro.id
    LEFT JOIN users ab ON wo.assigned_by_id = ab.id
    LEFT JOIN users irb ON wo.issue_raised_by = irb.id
    LEFT JOIN users ires ON wo.issue_resolved_by = ires.id
    WHERE wo.id = ?
  `).get(id) as WorkOrder | undefined;

  if (!workOrder) return NextResponse.json({ error: 'Work order not found' }, { status: 404 });

  // Strict Department Isolation: non-super-admins and non-accounts can only access their assigned department
  if (user.role !== 'SUPER_ADMIN' && user.role !== 'ACCOUNTS') {
    const userDept = user.department || 'PRESERVATION';
    const woDept = workOrder.department || 'PRESERVATION';
    if (woDept !== userDept) {
      return NextResponse.json({ error: 'Forbidden: Work order belongs to another department' }, { status: 403 });
    }
  }

  // Attach all assigned CRO user objects and related entities
  const { 
    getWoCros, getPendingStageRevert, getStageRevertHistory, getWoContractors, 
    getWoVisitSchedules, getWoPhoneSells, getPaymentRequests,
    getChildWorkOrders, getParentWorkOrder, getProjectFinancials,
    getClientRepresentatives
  } = await import('@/lib/db');
  workOrder.assigned_cros = getWoCros(Number(id));
  workOrder.assigned_contractors = getWoContractors(Number(id)).map((c: any) => ({
    ...c,
    contractor_name: c.name,
    contractor_phone: c.phone,
  }));
  workOrder.visit_schedules = getWoVisitSchedules(Number(id));
  workOrder.phone_sells = getWoPhoneSells(Number(id));
  if (user && user.role === 'BDO' && (!workOrder.department || workOrder.department === 'PRESERVATION')) {
    workOrder.payment_requests = [];
  } else {
    workOrder.payment_requests = getPaymentRequests({ wo_id: Number(id) });
  }
  workOrder.client_representatives = getClientRepresentatives(workOrder.client_id);
  workOrder.child_work_orders = getChildWorkOrders(Number(id));
  if (workOrder.parent_wo_id) {
    workOrder.parent_work_order = getParentWorkOrder(Number(id));
  }
  workOrder.project_financials = getProjectFinancials(Number(id)) || undefined;

  // Attach RD stage revert request if this is an RD work order
  if (workOrder.department === 'RESIDENTIAL_DEVELOPMENT') {
    workOrder.pending_stage_revert = getPendingStageRevert(workOrder.id);
    workOrder.stage_revert_history = getStageRevertHistory(workOrder.id);
  }

  // Attach pending cancellation request if any
  const pendingCancelReq = db.prepare(`
    SELECT wcr.*, u.name as requested_by_name, u.role as requested_by_role
    FROM wo_cancellation_requests wcr
    JOIN users u ON wcr.requested_by_id = u.id
    WHERE wcr.wo_id = ? AND wcr.status = 'PENDING'
    ORDER BY wcr.id DESC LIMIT 1
  `).get(workOrder.id) as any;
  workOrder.pending_cancellation = pendingCancelReq || null;

  // Compute discounted approval amount for Preservation WOs based on Client + LLC pair (Preservation Only)
  const isPreservationWo = !workOrder.department || workOrder.department === 'PRESERVATION';
  let effectiveDiscountRate: number | null = null;
  if (isPreservationWo && workOrder.llc_id && workOrder.client_id) {
    const cd = db.prepare('SELECT discount_rate FROM llc_client_discounts WHERE llc_id = ? AND client_id = ?').get(workOrder.llc_id, workOrder.client_id) as { discount_rate: number } | undefined;
    if (cd && cd.discount_rate !== null && cd.discount_rate !== undefined && !isNaN(Number(cd.discount_rate))) {
      effectiveDiscountRate = Number(cd.discount_rate);
    } else if (workOrder.llc_discount_rate && Number(workOrder.llc_discount_rate) > 0) {
      effectiveDiscountRate = Number(workOrder.llc_discount_rate);
    }
  } else if (isPreservationWo && workOrder.llc_discount_rate && Number(workOrder.llc_discount_rate) > 0) {
    effectiveDiscountRate = Number(workOrder.llc_discount_rate);
  }

  workOrder.llc_discount_rate = effectiveDiscountRate;
  if (effectiveDiscountRate != null && workOrder.invoice_amount != null) {
    workOrder.discounted_approval_amount = Number(workOrder.invoice_amount) * (1 - effectiveDiscountRate / 100);
  } else {
    workOrder.discounted_approval_amount = null;
  }

  // Role-based access check
  const isHodOrManager = user.role === 'SUPER_ADMIN' || user.role === 'HOD' || user.role === 'MANAGER' || user.role === 'BDO_MANAGER';
  if (!isHodOrManager) {
    if (user.role === 'BDO' && workOrder.assigned_bdo_id !== user.id) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    if (user.role === 'CRO') {
      const isPreservation = !workOrder.department || workOrder.department === 'PRESERVATION';
      if (isPreservation) {
        const isLlcMember = workOrder.llc_id ? Boolean(db.prepare(`
          SELECT 1 FROM llc_cro_assignments WHERE llc_id = ? AND cro_id = ?
          UNION
          SELECT 1 FROM cro_team_members ctm JOIN llcs l ON l.team_id = ctm.team_id WHERE l.id = ? AND ctm.cro_id = ?
        `).get(workOrder.llc_id, user.id, workOrder.llc_id, user.id)) : false;

        if (!isLlcMember) {
          return NextResponse.json({ error: 'Forbidden: You only have access to work orders of your LLC.' }, { status: 403 });
        }
      } else {
        const isDirectlyAssigned = workOrder.assigned_cro_id === user.id ||
          Boolean(db.prepare('SELECT 1 FROM wo_cro_assignments WHERE wo_id = ? AND cro_id = ?').get(workOrder.id, user.id));
        const isLlcMember = workOrder.llc_id ? Boolean(db.prepare('SELECT 1 FROM llc_cro_assignments WHERE llc_id = ? AND cro_id = ?').get(workOrder.llc_id, user.id)) : false;
        const isTeamMember = workOrder.assigned_team_id ? Boolean(db.prepare('SELECT 1 FROM cro_team_members WHERE team_id = ? AND cro_id = ?').get(workOrder.assigned_team_id, user.id)) : false;
        const isLlcTeamMember = workOrder.llc_id ? Boolean(db.prepare('SELECT 1 FROM cro_team_members ctm JOIN llcs l ON l.team_id = ctm.team_id WHERE l.id = ? AND ctm.cro_id = ?').get(workOrder.llc_id, user.id)) : false;
        if (!isDirectlyAssigned && !isLlcMember && !isTeamMember && !isLlcTeamMember) {
          return NextResponse.json({ error: 'Forbidden: You only have access to work orders assigned or created to your LLC.' }, { status: 403 });
        }
      }
    }
  }

  // Check RTV auto-escalation
  if (workOrder.status === 'RTV' && workOrder.rtv_at) {
    const now = new Date();
    const rtvDate = new Date(workOrder.rtv_at.includes('Z') ? workOrder.rtv_at : workOrder.rtv_at + 'Z');
    const diffHours = (now.getTime() - rtvDate.getTime()) / (1000 * 60 * 60);
    if (diffHours >= 48) {
      const newPriority = workOrder.priority === 'Urgent' ? 'Urgent' : 'High';
      db.prepare('UPDATE work_orders SET status = ?, issue_type = ?, priority = ?, updated_at = datetime(\'now\') WHERE id = ?')
        .run('Issue', 'Client', newPriority, workOrder.id);
      db.prepare('INSERT INTO wo_history (wo_id, action, old_status, new_status, details) VALUES (?, ?, ?, ?, ?)')
        .run(workOrder.id, 'Auto-escalated: RTV exceeded 48 hours', 'RTV', 'Issue', `System automatically escalated this WO to Issue status with ${newPriority} priority after being in RTV for >48 hours.`);
      workOrder.status = 'Issue';
      workOrder.issue_type = 'Client';
      workOrder.priority = newPriority;
    }
  }

  const comments = db.prepare(`
    SELECT wc.*, u.name as user_name, u.role as user_role 
    FROM wo_comments wc 
    JOIN users u ON wc.user_id = u.id 
    WHERE wc.wo_id = ? 
    ORDER BY wc.created_at DESC
  `).all(id) as WoComment[];

  const history = db.prepare(`
    SELECT wh.*, u.name as user_name 
    FROM wo_history wh 
    LEFT JOIN users u ON wh.user_id = u.id 
    WHERE wh.wo_id = ? 
    ORDER BY wh.created_at DESC
  `).all(id) as WoHistory[];

  const isPendingPlaceholder = !workOrder.address || workOrder.address.toLowerCase().includes('pending verification');

  const addressWorkOrders = (workOrder.address && !isPendingPlaceholder) ? db.prepare(`
    SELECT wo.id, wo.wo_number, wo.address, wo.status, wo.priority, wo.work_type, wo.invoice_amount,
           wo.in_field_submitted, wo.due_date, wo.rfo_date, wo.updated_at, wo.created_at,
           c.name as client_name, l.name as llc_name, bdo.name as bdo_name, cro.name as cro_name
    FROM work_orders wo
    LEFT JOIN clients c ON wo.client_id = c.id
    LEFT JOIN llcs l ON wo.llc_id = l.id
    LEFT JOIN users bdo ON wo.assigned_bdo_id = bdo.id
    LEFT JOIN users cro ON wo.assigned_cro_id = cro.id
    WHERE LOWER(TRIM(wo.address)) = LOWER(TRIM(?)) AND wo.id != ?
    ORDER BY wo.created_at DESC
  `).all(workOrder.address, id) as any[] : [];

  return NextResponse.json({ 
    workOrder, 
    comments, 
    history,
    addressWorkOrders,
    sameAddressCount: isPendingPlaceholder ? 1 : (addressWorkOrders.length + 1)
  });
}

function resetRdMilestones(db: any, woId: string | number, targetStage: string) {
  const t = targetStage.toLowerCase();
  if (t === 'imported') {
    db.prepare(`
      UPDATE work_orders 
      SET vendor_name = NULL, 
          vendor_phone = NULL, 
          vendor_got_resident_info = 0,
          resident_name = NULL,
          resident_phone = NULL,
          resident_status = 'Pending',
          scheduled_date = NULL,
          scheduled_time = NULL,
          vendor_at_property = 0,
          vendor_arrived_at = NULL,
          photos_uploaded = 0,
          photos_count = 0,
          photos_notes = NULL,
          qc_done = 0,
          qc_done_at = NULL,
          qc_notes = NULL,
          work_completed_at = NULL,
          submitted_at = NULL
      WHERE id = ?
    `).run(woId);
  } else if (t === 'assigned') {
    db.prepare(`
      UPDATE work_orders 
      SET scheduled_date = NULL,
          scheduled_time = NULL,
          resident_status = 'Pending',
          vendor_at_property = 0,
          vendor_arrived_at = NULL,
          photos_uploaded = 0,
          photos_count = 0,
          photos_notes = NULL,
          qc_done = 0,
          qc_done_at = NULL,
          qc_notes = NULL,
          work_completed_at = NULL,
          submitted_at = NULL
      WHERE id = ?
    `).run(woId);
  } else if (t === 'scheduled') {
    db.prepare(`
      UPDATE work_orders 
      SET vendor_at_property = 0,
          vendor_arrived_at = NULL,
          photos_uploaded = 0,
          photos_count = 0,
          photos_notes = NULL,
          qc_done = 0,
          qc_done_at = NULL,
          qc_notes = NULL,
          work_completed_at = NULL,
          submitted_at = NULL
      WHERE id = ?
    `).run(woId);
  } else if (t === 'in progress') {
    db.prepare(`
      UPDATE work_orders 
      SET qc_done = 0,
          qc_done_at = NULL,
          qc_notes = NULL,
          work_completed_at = NULL,
          submitted_at = NULL
      WHERE id = ?
    `).run(woId);
  } else if (t === 'rfo') {
    db.prepare(`
      UPDATE work_orders 
      SET submitted_at = NULL
      WHERE id = ?
    `).run(woId);
  }
}

export async function PUT(request: NextRequest, context: RouteContext) {
  try {
    const user = await getAuthUser(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { id } = await context.params;
  const db = getDb();
  const body = await request.json();

  const existing = db.prepare('SELECT * FROM work_orders WHERE id = ?').get(id) as WorkOrder | undefined;
  if (!existing) return NextResponse.json({ error: 'Work order not found' }, { status: 404 });

  // Strict Department Isolation: non-super-admins and non-accounts can only modify work orders in their assigned department
  if (user.role !== 'SUPER_ADMIN' && user.role !== 'ACCOUNTS') {
    const userDept = user.department || 'PRESERVATION';
    const woDept = existing.department || 'PRESERVATION';
    if (woDept !== userDept) {
      return NextResponse.json({ error: 'Forbidden: Work order belongs to another department' }, { status: 403 });
    }
  }

  // Check if cancelled (HOD and Manager can edit or revive)
  if (existing.status === 'Cancelled' && body.action !== 'revive' && !isAdmin(user.role)) {
    return NextResponse.json({ error: 'Work order is Cancelled. It can only be revived or edited by HOD or Manager.' }, { status: 400 });
  }

  const isHodOrManager = isAdmin(user.role);
  const isRdWo = existing.department === 'RESIDENTIAL_DEVELOPMENT';

  // Check if closed (Nothing can be edited once WO is in Closed state except HOD and Manager)
  if (existing.status === 'Paid & Closed' || existing.status === 'Closed') {
    if (!isHodOrManager) {
      return NextResponse.json({ error: 'Work order is Closed. Nothing can be edited once WO is in Closed state except HOD and Manager.' }, { status: 400 });
    }
  }
  const isAssignedBdo = user.role === 'BDO' && existing.assigned_bdo_id === user.id;
  const isPreservation = !existing.department || existing.department === 'PRESERVATION';
  const isEligibleCro = user.role === 'CRO' && (
    isPreservation
      ? (existing.llc_id ? Boolean(db.prepare(`
          SELECT 1 FROM llc_cro_assignments WHERE llc_id = ? AND cro_id = ?
          UNION
          SELECT 1 FROM cro_team_members ctm JOIN llcs l ON l.team_id = ctm.team_id WHERE l.id = ? AND ctm.cro_id = ?
        `).get(existing.llc_id, user.id, existing.llc_id, user.id)) : false)
      : (
          (existing.assigned_team_id && Boolean(db.prepare('SELECT 1 FROM cro_team_members WHERE team_id = ? AND cro_id = ?').get(existing.assigned_team_id, user.id))) ||
          (existing.llc_id && Boolean(db.prepare('SELECT 1 FROM cro_team_members ctm JOIN llcs l ON l.team_id = ctm.team_id WHERE l.id = ? AND ctm.cro_id = ?').get(existing.llc_id, user.id))) ||
          existing.assigned_cro_id === user.id ||
          Boolean(db.prepare('SELECT 1 FROM wo_cro_assignments WHERE wo_id = ? AND cro_id = ?').get(existing.id, user.id)) ||
          (existing.llc_id ? Boolean(db.prepare('SELECT 1 FROM llc_cro_assignments WHERE llc_id = ? AND cro_id = ?').get(existing.llc_id, user.id)) : false)
        )
  );

  if (user.role === 'CRO' && !isEligibleCro) {
    return NextResponse.json({ error: 'Forbidden: You only have permission to edit work orders of your LLC.' }, { status: 403 });
  }
  const isAccounts = user.role === 'ACCOUNTS';

  // isRdWo declared above; supplementary RD flags
  const isRdUser = user.department === 'RESIDENTIAL_DEVELOPMENT' || user.role === 'SUPER_ADMIN';
  const isRdMemberOrUser = isRdWo && (isHodOrManager || isEligibleCro);
  // True when HOD/Manager edits an already-Closed RD WO (post-closure override)
  const isRdClosedOverride = isRdWo && isHodOrManager &&
    (existing.status === 'Closed' || existing.status === 'Paid & Closed');

  const { action } = body;

  // Account & Compliance Edit Restriction:
  // Account & compliance team can view all the projects of the whole company but cannot edit them unless assigned to them or WO are in a stage where they need to work on
  const isAssignedAccounts = existing.assigned_bdo_id === user.id || existing.assigned_cro_id === user.id || existing.assigned_by_id === user.id;
  if (isAccounts && !isAssignedAccounts && !['update_client_pay_date', 'add_comment'].includes(action)) {
    return NextResponse.json({
      error: 'Account & Compliance team can view all projects of the company, but cannot edit operational stages unless assigned to this work order or updating payment/pay dates.'
    }, { status: 403 });
  }

  // CRO Issue Guard: If WO is a CRO Issue, BDO cannot work on it
  if (user.role === 'BDO' && existing.status === 'Issue' && existing.issue_type === 'CRO') {
    return NextResponse.json({
      error: 'This work order is marked as a CRO issue and has been transferred to the CRO team. BDO cannot work on it until CRO marks it as solved.'
    }, { status: 403 });
  }

  // Strict Preservation CRO Issue Lockdown: on a CRO Issue, CRO can only post comments (/comments) or mark the issue as solved
  if (isPreservation && user.role === 'CRO' && existing.status === 'Issue' && existing.issue_type === 'CRO' && !['solve_issue', 'resolve_issue'].includes(action)) {
    return NextResponse.json({
      error: 'On a CRO Issue, CRO can only post comments or mark the issue as solved.'
    }, { status: 403 });
  }

  // BDO Issue Guard: on a BDO/Client Issue, CRO can only view/comment, not modify operational fields or solve it
  if (isPreservation && user.role === 'CRO' && existing.status === 'Issue' && (existing.issue_type === 'BDO' || existing.issue_type === 'Client')) {
    return NextResponse.json({
      error: `This work order is marked as a ${existing.issue_type} issue and stays with the BDO team.`
    }, { status: 403 });
  }

  // Marked RFO Guard: If WO was marked RFO and is currently in office workflow, CRO cannot make changes until it returns
  if (!isRdWo && user.role === 'CRO' && ['Need to Assign', 'Not in Action', 'In Progress'].includes(existing.status) && action !== 'change_priority' && action !== 'add_comment' && action !== 'cancel' && action !== 'update_client_pay_date') {
    return NextResponse.json({
      error: 'This work order is marked RFO and currently with the office/BDO. You cannot make changes until it returns to you.'
    }, { status: 403 });
  }

  // Helper: insert a comment with PPW Job Note automation sync (Preservation per-LLC & Residential common webhook)
  const insertCommentWithPpwSync = (woId: string | number, userId: number, commentText: string, commentType: string = 'general') => {
    return insertWoCommentWithPpwSync(db, {
      woId,
      userId,
      comment: commentText,
      type: commentType,
    });
  };

  switch (action) {
    case 'flag_issue': {
      const { reason, issue_reason } = body;
      const finalReason = (reason || issue_reason || '').toString();
      if (!finalReason.trim() || finalReason.trim().length < 3) {
        return NextResponse.json({ error: 'Please provide proper reasoning for marking this project as an issue.' }, { status: 400 });
      }

      db.prepare(`
        UPDATE work_orders 
        SET is_issue = 1,
            issue_reason = ?,
            issue_raised_at = datetime('now', '-5 hours'),
            issue_raised_by = ?,
            updated_at = datetime('now', '-5 hours')
        WHERE id = ?
      `).run(finalReason.trim(), user.id, id);

      db.prepare(`
        INSERT INTO wo_history (wo_id, user_id, action, old_status, new_status, details)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(
        id,
        user.id,
        'Flagged Project Issue',
        existing.status,
        existing.status,
        `Project flagged as an issue by ${user.name}: "${finalReason.trim()}"`
      );

      insertCommentWithPpwSync(id, user.id, `⚠️ [Project Issue Flagged]: ${finalReason.trim()}`, 'issue');

      return NextResponse.json({ success: true, message: 'Project flagged as issue' });
    }

    case 'solve_issue':
    case 'resolve_issue': {
      const { comment } = body;
      const cleanComment = typeof comment === 'string' ? comment.trim() : '';
      if (!cleanComment || cleanComment.length < 3) {
        return NextResponse.json({ error: 'Please explain how the issue was solved (minimum 3 characters).' }, { status: 400 });
      }

      const nowUs = getUtcMinus5DateTimeStr();

      // Unified Preservation Status='Issue' Resolution (CRO Issue / BDO Issue / Legacy Issue)
      if (isPreservation && existing.status === 'Issue') {
        const currentIssueType = existing.issue_type;
        if (currentIssueType === 'CRO') {
          if (!isEligibleCro && !isHodOrManager) {
            return NextResponse.json({
              error: 'Only the CRO (or HOD/Manager) can mark a CRO Issue as solved.'
            }, { status: 403 });
          }
        } else if (currentIssueType === 'BDO' || currentIssueType === 'Client') {
          if (!isAssignedBdo && !isHodOrManager) {
            return NextResponse.json({
              error: `Only the assigned BDO (or HOD/Manager) can mark a ${currentIssueType} Issue as solved.`
            }, { status: 403 });
          }
        } else {
          if (!isAssignedBdo && !isEligibleCro && !isHodOrManager) {
            return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
          }
        }

        const nextStatus = existing.assigned_bdo_id ? 'In Progress' : 'Need to Assign';
        const issueLabel =
          currentIssueType === 'CRO'
            ? 'CRO Issue'
            : currentIssueType === 'BDO'
              ? 'BDO Issue'
              : currentIssueType === 'Client'
                ? 'Client Issue'
                : 'Issue';

        db.prepare(`
          UPDATE work_orders
          SET status = ?,
              issue_type = NULL,
              is_issue = 0,
              issue_resolved_at = ?,
              issue_resolved_by = ?,
              issue_resolved_comment = ?,
              updated_at = ?
          WHERE id = ?
        `).run(nextStatus, nowUs, user.id, cleanComment, nowUs, id);

        const resolveDetails = `${issueLabel} marked as solved by ${user.name} (${user.role}). Resolution: "${cleanComment}". Status changed to ${nextStatus} so work can resume.`;
        db.prepare(`
          INSERT INTO wo_history (wo_id, user_id, action, old_status, new_status, details)
          VALUES (?, ?, ?, ?, ?, ?)
        `).run(id, user.id, `${issueLabel} Solved`, existing.status, nextStatus, resolveDetails);

        insertCommentWithPpwSync(id, user.id, `✅ [${issueLabel} Solved]: ${cleanComment}`, 'general');

        if (currentIssueType === 'CRO' && existing.assigned_bdo_id && existing.assigned_bdo_id !== user.id) {
          createNotification({
            department: 'PRESERVATION',
            category: 'issue',
            severity: 'success',
            title: `WO #${existing.wo_number} — CRO Issue Solved`,
            message: `${user.name} marked the CRO issue as solved. Status is now ${nextStatus} so you can resume work. Note: "${cleanComment}"`,
            link: `/work-orders/${id}`,
            entity_type: 'work_order',
            entity_id: Number(id),
            entity_ref: existing.wo_number,
            actor_id: user.id,
            actor_name: user.name,
            target_roles: '',
            target_user_id: existing.assigned_bdo_id,
          });
        }

        return NextResponse.json({ success: true, message: `${issueLabel} marked as solved. Status is now ${nextStatus}.` });
      }

      // Non-Preservation / legacy flag-only issue resolution
      if (action === 'solve_issue') {
        return NextResponse.json({ error: 'This work order is not currently in Issue status.' }, { status: 400 });
      }

      db.prepare(`
        UPDATE work_orders 
        SET is_issue = 0,
            issue_resolved_at = ?,
            issue_resolved_by = ?,
            issue_resolved_comment = ?,
            updated_at = ?
        WHERE id = ?
      `).run(nowUs, user.id, cleanComment, nowUs, id);

      db.prepare(`
        INSERT INTO wo_history (wo_id, user_id, action, old_status, new_status, details)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(
        id,
        user.id,
        'Resolved Project Issue (Marked Active)',
        existing.status,
        existing.status,
        `Issue resolved and project returned to active by ${user.name}: "${cleanComment}"`
      );

      insertCommentWithPpwSync(id, user.id, `✅ [Project Issue Resolved - Active]: ${cleanComment}`, 'general');

      return NextResponse.json({ success: true, message: 'Project issue resolved and marked active' });
    }

    case 'update_client_pay_date': {
      const { client_pay_date, client_pay_date_type = 'EXPECTED', client_pay_date_notes } = body;
      if (!client_pay_date) {
        return NextResponse.json({ error: 'Client pay date is required' }, { status: 400 });
      }

      // CRO, ACCOUNTS, HOD, and MANAGER can set client pay date before closing
      const canUpdatePayDate = isAccounts || isEligibleCro || isHodOrManager || isAssignedBdo;
      if (!canUpdatePayDate) {
        return NextResponse.json({ error: 'Forbidden: Only CRO, Accounting & Compliance, or Managers can add client pay dates.' }, { status: 403 });
      }

      const payDateType = client_pay_date_type === 'CONFIRMED' ? 'CONFIRMED' : 'EXPECTED';

      db.prepare(`
        UPDATE work_orders 
        SET client_pay_date = ?,
            client_pay_date_type = ?,
            client_pay_date_notes = ?,
            client_pay_date_updated_by = ?,
            client_pay_date_updated_at = datetime('now', '-5 hours'),
            updated_at = datetime('now', '-5 hours')
        WHERE id = ?
      `).run(client_pay_date, payDateType, client_pay_date_notes?.trim() || null, user.id, id);

      const notesSnippet = client_pay_date_notes?.trim() ? ` Notes: "${client_pay_date_notes.trim()}"` : '';
      db.prepare(`
        INSERT INTO wo_history (wo_id, user_id, action, old_status, new_status, details)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(
        id,
        user.id,
        `Updated Client Pay Date (${payDateType})`,
        existing.status,
        existing.status,
        `Client pay date set to ${client_pay_date} (${payDateType}) by ${user.name} (${user.role}).${notesSnippet}`
      );

      insertCommentWithPpwSync(id, user.id, `💰 [Client Pay Date]: ${payDateType} pay date from client: ${client_pay_date}.${notesSnippet}`, 'general');

      return NextResponse.json({ success: true, message: 'Client pay date updated successfully' });
    }

    case 'set_onsite_job': {
      const { is_onsite = true, notes } = body;
      db.prepare(`
        UPDATE work_orders 
        SET is_onsite_job = ?,
            onsite_declared_at = ?,
            onsite_notes = ?,
            updated_at = datetime('now', '-5 hours')
        WHERE id = ?
      `).run(
        is_onsite ? 1 : 0,
        is_onsite ? new Date().toISOString() : null,
        notes?.trim() || null,
        id
      );

      const onsiteStatus = is_onsite ? 'marked as an Onsite Job' : 'marked as regular (not onsite)';
      db.prepare(`
        INSERT INTO wo_history (wo_id, user_id, action, old_status, new_status, details)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(
        id,
        user.id,
        'Onsite Job Designation',
        existing.status,
        existing.status,
        `Work order ${onsiteStatus} by ${user.name}.${notes ? ` Notes: "${notes.trim()}"` : ''}`
      );

      return NextResponse.json({ success: true, is_onsite_job: is_onsite ? 1 : 0 });
    }
    case 'mark_rfo': {
      // CRO reviews imported WO (or In-field submitted WO) and marks it as RFO (Ready for Office)
      if (!isEligibleCro && !isHodOrManager) {
        return NextResponse.json({ error: 'Only assigned CRO or HOD/Manager can mark as RFO' }, { status: 403 });
      }
      const newCroId = existing.assigned_cro_id || (user.role === 'CRO' ? user.id : null);
      const rfoDateStr = getUtcMinus5DateStr();
      const nowUs = getUtcMinus5DateTimeStr();

      // Preservation: if the WO went through In field Submission/Submitted and already has a BDO,
      // auto-assign it to that same BDO on RFO (skip Need to Assign) -> 'Not in Action'.
      const isPreservationWo = !existing.department || existing.department === 'PRESERVATION';
      const wasInField = existing.status === 'In field Submitted' || existing.status === 'In field Submission' || existing.in_field_submitted === 1;
      const autoAssignBdoId = isPreservationWo && wasInField && existing.assigned_bdo_id ? existing.assigned_bdo_id : null;
      const rfoTargetStatus = autoAssignBdoId ? 'Not in Action' : 'Need to Assign';

      db.prepare(`
        UPDATE work_orders 
        SET status = ?, 
            rfo_date = ?, 
            assigned_cro_id = coalesce(assigned_cro_id, ?),
            updated_at = ? 
        WHERE id = ?
      `).run(rfoTargetStatus, rfoDateStr, newCroId, nowUs, id);

      let rfoDetails: string;
      if (autoAssignBdoId) {
        const bdoRow = db.prepare('SELECT name FROM users WHERE id = ?').get(autoAssignBdoId) as { name: string } | undefined;
        rfoDetails = `Marked as RFO on ${rfoDateStr} by ${user.name} after in-field submission. Auto-assigned to in-field BDO ${bdoRow?.name || `#${autoAssignBdoId}`} (skipped Need to Assign). Status: Not in Action.`;
      } else if (wasInField) {
        rfoDetails = `Marked as RFO on ${rfoDateStr} by ${user.name} after in-field submission. No BDO was assigned, so transferred to HOD/Manager as Need to Assign.`;
      } else {
        rfoDetails = `Marked as RFO on ${rfoDateStr} by ${user.name}. Work order is verified and ready for HOD/Manager to assign to BDO.`;
      }

      db.prepare('INSERT INTO wo_history (wo_id, user_id, action, old_status, new_status, details) VALUES (?, ?, ?, ?, ?, ?)')
        .run(id, user.id, 'Marked as RFO (Ready for Office)', existing.status, rfoTargetStatus, rfoDetails);
      break;
    }

    case 'in_field_submission': {
      // CRO forwards WO before RFO to HOD/Manager for BDO assignment
      if (!isEligibleCro && !isHodOrManager) {
        return NextResponse.json({ error: 'Only assigned CRO or HOD/Manager can mark In field submission' }, { status: 403 });
      }
      const { comment } = body;
      const nowUs = getUtcMinus5DateTimeStr();
      db.prepare(`
        UPDATE work_orders 
        SET status = 'In field Submission', 
            updated_at = ? 
        WHERE id = ?
      `).run(nowUs, id);

      if (comment && comment.trim()) {
        insertCommentWithPpwSync(id, user.id, comment.trim(), 'general');
      }

      const noteText = comment && comment.trim() ? ` Note: "${comment.trim()}"` : '';
      db.prepare('INSERT INTO wo_history (wo_id, user_id, action, old_status, new_status, details) VALUES (?, ?, ?, ?, ?, ?)')
        .run(
          id,
          user.id,
          'Marked as In field Submission',
          existing.status,
          'In field Submission',
          `CRO forwarded WO to HOD/BDO Manager for BDO assignment for in-field submission.${noteText}`
        );
      break;
    }

    case 'in_field_submitted': {
      // Assigned BDO finishes in-field work and submits back to CRO
      if (!isAssignedBdo && !isHodOrManager) {
        return NextResponse.json({ error: 'Only assigned BDO or HOD/Manager can mark In field Submitted' }, { status: 403 });
      }
      const { comment } = body;
      const nowUs = getUtcMinus5DateTimeStr();
      db.prepare(`
        UPDATE work_orders 
        SET status = 'In field Submitted', 
            in_field_submitted = 1,
            updated_at = ? 
        WHERE id = ?
      `).run(nowUs, id);

      if (comment && comment.trim()) {
        insertCommentWithPpwSync(id, user.id, comment.trim(), 'general');
      }

      const noteText = comment && comment.trim() ? ` Note: "${comment.trim()}"` : '';
      db.prepare('INSERT INTO wo_history (wo_id, user_id, action, old_status, new_status, details) VALUES (?, ?, ?, ?, ?, ?)')
        .run(
          id,
          user.id,
          'In field Submitted',
          existing.status,
          'In field Submitted',
          `In-field submission completed by ${user.name}. Returned to CRO for review.${noteText}`
        );
      break;
    }

    case 'remark_rfo': {
      // CRO fixes follow-up points and remarks WO as RFO
      if (!isEligibleCro && !isHodOrManager) {
        return NextResponse.json({ error: 'Only CRO or HOD/Manager can remark as RFO' }, { status: 403 });
      }
      const rfoDateStr = getUtcMinus5DateStr();
      const nowUs = getUtcMinus5DateTimeStr();
      const isPreservationWo = !existing.department || existing.department === 'PRESERVATION';
      const autoAssignBdoId = isPreservationWo && existing.in_field_submitted === 1 && existing.assigned_bdo_id ? existing.assigned_bdo_id : null;
      const remarkTargetStatus = autoAssignBdoId ? 'Not in Action' : 'Need to Assign';
      db.prepare(`
        UPDATE work_orders 
        SET status = ?, 
            rfo_date = ?,
            updated_at = ? 
        WHERE id = ?
      `).run(remarkTargetStatus, rfoDateStr, nowUs, id);

      const remarkDetails = autoAssignBdoId
        ? `Follow-up points resolved by ${user.name}. Remarked as RFO on ${rfoDateStr}. Auto-assigned back to existing in-field BDO as Not in Action.`
        : `Follow-up points resolved by ${user.name}. Remarked as RFO on ${rfoDateStr}. Returned to HOD/Manager as Need to Assign.`;
      db.prepare('INSERT INTO wo_history (wo_id, user_id, action, old_status, new_status, details) VALUES (?, ?, ?, ?, ?, ?)')
        .run(id, user.id, 'Remarked as RFO after Follow Up', existing.status, remarkTargetStatus, remarkDetails);
      break;
    }

    case 'update_due_date': {
      // Permission: assigned BDO, CRO, HOD, Manager, Super Admin
      if (!isAssignedBdo && !isEligibleCro && !isHodOrManager && !isRdMemberOrUser) {
        return NextResponse.json({ error: 'Forbidden: You do not have permission to update Due Date' }, { status: 403 });
      }

      const ecdDate = (body.ecd_date || body.due_date)?.trim();
      const comment = body.comment?.trim();

      if (!ecdDate) {
        return NextResponse.json({ error: 'ECD Approved Date is required' }, { status: 400 });
      }

      if (!comment) {
        return NextResponse.json({ error: 'Comment is mandatory when updating Due Date to ECD Approved Date' }, { status: 400 });
      }

      const originalInitialDue = existing.initial_due_date || existing.due_date;
      const nowUs = getUtcMinus5DateTimeStr();

      db.prepare(`
        UPDATE work_orders 
        SET due_date = ?,
            ecd_date = ?,
            ecd_comment = ?,
            initial_due_date = COALESCE(initial_due_date, ?),
            updated_at = ?
        WHERE id = ?
      `).run(ecdDate, ecdDate, comment, originalInitialDue, nowUs, id);

      insertCommentWithPpwSync(id, user.id, `📅 [ECD Approved Date Set]: ${ecdDate} (Initial Client Due Date was: ${originalInitialDue || 'N/A'}). Client approval reason: "${comment}"`, 'general');

      db.prepare(`
        INSERT INTO wo_history (wo_id, user_id, action, details)
        VALUES (?, ?, 'Updated Due Date to ECD Approved Date', ?)
      `).run(
        id,
        user.id,
        `Due date updated to ECD Approved Date: ${ecdDate}. Client approval reason: "${comment}". Initial Client Due Date remains: ${originalInitialDue || 'N/A'}. (Updated by ${user.name} [${user.role}]).`
      );

      return NextResponse.json({
        success: true,
        due_date: ecdDate,
        ecd_date: ecdDate,
        ecd_comment: comment,
        initial_due_date: originalInitialDue
      });
    }

    case 'unassign':
    case 'unassign_bdo': {
      if (!isHodOrManager) return NextResponse.json({ error: 'Only HOD or BDO Manager can unassign a BDO' }, { status: 403 });

      const previousBdo = existing.assigned_bdo_id
        ? (db.prepare('SELECT name FROM users WHERE id = ?').get(existing.assigned_bdo_id) as { name: string } | undefined)
        : null;

      const resetStatus =
        existing.status === 'In field Submission' || existing.status === 'In field Submitted'
          ? existing.status
          : 'Need to Assign';
      db.prepare(`
        UPDATE work_orders 
        SET assigned_bdo_id = NULL, 
            status = ?, 
            updated_at = datetime('now', '-5 hours') 
        WHERE id = ?
      `).run(resetStatus, id);

      const bdoName = previousBdo ? previousBdo.name : 'BDO';
      db.prepare('INSERT INTO wo_history (wo_id, user_id, action, old_status, new_status, details) VALUES (?, ?, ?, ?, ?, ?)')
        .run(
          id,
          user.id,
          `Unassigned BDO: ${bdoName}`,
          existing.status,
          resetStatus,
          `BDO ${bdoName} was unassigned by ${user.name}. Work order status reset to '${resetStatus}' and is available for assignment again.`
        );
      break;
    }

    case 'change_priority': {
      const canChangePriority = (isHodOrManager || isEligibleCro || isRdMemberOrUser) && user.role !== 'BDO';
      if (!canChangePriority) {
        return NextResponse.json({ error: 'BDO cannot change WO priority. Only HOD, Manager, BDO Manager, and the team member of that WO can change it.' }, { status: 403 });
      }
      const { priority } = body;
      const validPriorities = ['Urgent', 'High', 'Medium', 'Low'];
      if (!priority || !validPriorities.includes(priority)) {
        return NextResponse.json({ error: `Priority must be one of: ${validPriorities.join(', ')}` }, { status: 400 });
      }

      db.prepare(`
        UPDATE work_orders 
        SET priority = ?, 
            updated_at = datetime('now', '-5 hours') 
        WHERE id = ?
      `).run(priority, id);

      db.prepare('INSERT INTO wo_history (wo_id, user_id, action, old_status, new_status, details) VALUES (?, ?, ?, ?, ?, ?)')
        .run(
          id,
          user.id,
          isRdClosedOverride ? `⚠️ Changed priority to ${priority} (Post-Closure)` : `Changed priority to ${priority}`,
          existing.status,
          existing.status,
          `${isRdClosedOverride ? '[POST-CLOSURE OVERRIDE] ' : ''}Priority updated from ${existing.priority} to ${priority} by ${user.name}.`
        );
      break;
    }

    case 'assign': {
      if (!isHodOrManager && !isRdMemberOrUser) return NextResponse.json({ error: 'Only HOD/Manager or Residential department members can assign' }, { status: 403 });
      const { assigned_bdo_id, assigned_cro_id, assigned_cro_ids } = body;

      if (assigned_bdo_id === null || assigned_bdo_id === '' || assigned_bdo_id === '__unassign__') {
        const previousBdo = existing.assigned_bdo_id
          ? (db.prepare('SELECT name FROM users WHERE id = ?').get(existing.assigned_bdo_id) as { name: string } | undefined)
          : null;
        const resetStatus =
        existing.status === 'In field Submission' || existing.status === 'In field Submitted'
          ? existing.status
          : 'Need to Assign';
        db.prepare('UPDATE work_orders SET assigned_bdo_id = NULL, status = ?, updated_at = datetime(\'now\') WHERE id = ?').run(resetStatus, id);
        const bdoName = previousBdo ? previousBdo.name : 'BDO';
        db.prepare('INSERT INTO wo_history (wo_id, user_id, action, old_status, new_status, details) VALUES (?, ?, ?, ?, ?, ?)')
          .run(id, user.id, `Unassigned BDO: ${bdoName}`, existing.status, resetStatus, `BDO ${bdoName} was unassigned by ${user.name}. Work order is now available for re-assignment.`);
        break;
      }

      const isInFieldStatus = existing.status === 'In field Submission' || existing.status === 'In field Submitted';

      if (assigned_bdo_id) {
        const isPreservation = !existing.department || existing.department === 'PRESERVATION';
        const isMarkedRfo = Boolean(existing.rfo_date && existing.status !== 'Pending RFO');
        // Exception: WOs in In field Submission or In field Submitted can be assigned to a BDO before RFO
        if (isPreservation && !isMarkedRfo && !isInFieldStatus) {
          return NextResponse.json({
            error: 'For Preservation department, a work order cannot be assigned to a BDO unless it is marked RFO or in In-field Submission.'
          }, { status: 400 });
        }
      }
      
      let newStatus = existing.status;
      if (assigned_bdo_id && !isInFieldStatus && !['Paid & Closed', 'Closed', 'Submitted', 'Re-submitted', 'Re-Submitted'].includes(existing.status)) {
        newStatus = 'Not in Action';
      }

      db.prepare('UPDATE work_orders SET assigned_bdo_id = ?, assigned_cro_id = ?, assigned_by_id = ?, status = ?, updated_at = datetime(\'now\') WHERE id = ?')
        .run(assigned_bdo_id || existing.assigned_bdo_id, assigned_cro_id || existing.assigned_cro_id, user.id, newStatus, id);

      if (assigned_bdo_id) {
        const bdo = db.prepare('SELECT name FROM users WHERE id = ?').get(assigned_bdo_id) as { name: string };
        const desc = isInFieldStatus
          ? `Work order assigned to BDO ${bdo?.name} by ${user.name} for In-Field workflow.`
          : `Work order assigned to BDO ${bdo?.name} by ${user.name}. Status is Not in Action (awaiting BDO to start).`;
        db.prepare('INSERT INTO wo_history (wo_id, user_id, action, old_status, new_status, details) VALUES (?, ?, ?, ?, ?, ?)')
          .run(id, user.id, `Assigned BDO: ${bdo?.name}`, existing.status, newStatus, desc);
      }

      if (assigned_cro_ids && Array.isArray(assigned_cro_ids)) {
        const { setWoCros } = await import('@/lib/db');
        const numIds = assigned_cro_ids.map(Number);
        setWoCros(Number(id), numIds);
        if (numIds.length > 0) {
          db.prepare('UPDATE work_orders SET assigned_cro_id = ? WHERE id = ?').run(numIds[0], id);
          const croUsers = db.prepare(`SELECT name FROM users WHERE id IN (${numIds.map(() => '?').join(',')})`).all(...numIds) as { name: string }[];
          db.prepare('INSERT INTO wo_history (wo_id, user_id, action, details) VALUES (?, ?, ?, ?)')
            .run(id, user.id, `Assigned CRO Team: ${croUsers.map(u => u.name).join(', ')}`, `Assigned by ${user.name}`);
        }
      } else if (assigned_cro_id) {
        const { setWoCros } = await import('@/lib/db');
        setWoCros(Number(id), [Number(assigned_cro_id)]);
        const cro = db.prepare('SELECT name FROM users WHERE id = ?').get(assigned_cro_id) as { name: string };
        db.prepare('INSERT INTO wo_history (wo_id, user_id, action, details) VALUES (?, ?, ?, ?)')
          .run(id, user.id, `Assigned CRO: ${cro?.name}`, `Assigned by ${user.name}`);
      }

      if (body.assigned_team_id !== undefined) {
        const teamId = body.assigned_team_id ? Number(body.assigned_team_id) : null;
        db.prepare('UPDATE work_orders SET assigned_team_id = ?, updated_at = datetime(\'now\', \'-5 hours\') WHERE id = ?').run(teamId, id);
        if (teamId) {
          const teamRow = db.prepare('SELECT name FROM cro_teams WHERE id = ?').get(teamId) as { name: string } | undefined;
          db.prepare('INSERT INTO wo_history (wo_id, user_id, action, details) VALUES (?, ?, ?, ?)')
            .run(id, user.id, `Assigned Team: ${teamRow?.name || 'CRO Team'}`, `Assigned to team ${teamRow?.name || 'CRO Team'} by ${user.name}`);
        }
      }
      break;
    }

    case 'move_to_cro':
    case 'revert_to_cro': {
      if (!isHodOrManager) {
        return NextResponse.json({
          error: 'Forbidden: Only BDO Manager, Manager, and HOD can move a work order back to the CRO dashboard.'
        }, { status: 403 });
      }
      const { reason, comment } = body;
      const noteText = (reason || comment || '').trim();

      db.prepare(`
        UPDATE work_orders 
        SET status = 'Pending RFO', 
            rfo_date = NULL, 
            assigned_bdo_id = NULL, 
            updated_at = datetime('now', '-5 hours') 
        WHERE id = ?
      `).run(id);

      const historyDetails = `Work order was moved back to CRO dashboard (Pending RFO) by ${user.name} (${user.role}). RFO status cleared and BDO unassigned.${noteText ? ` Reason: "${noteText}"` : ''}`;

      db.prepare('INSERT INTO wo_history (wo_id, user_id, action, old_status, new_status, details) VALUES (?, ?, ?, ?, ?, ?)')
        .run(id, user.id, 'Moved back to CRO Dashboard', existing.status, 'Pending RFO', historyDetails);

      if (noteText) {
        insertCommentWithPpwSync(id, user.id, `[Returned to CRO Dashboard by ${user.name}]: ${noteText}`, 'general');
      }

      return NextResponse.json({ success: true, message: 'Work order moved back to CRO dashboard.' });
    }

    case 'start': {
      if (!isAssignedBdo && !isHodOrManager) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      db.prepare('UPDATE work_orders SET status = ?, updated_at = datetime(\'now\') WHERE id = ?').run('In Progress', id);
      db.prepare('INSERT INTO wo_history (wo_id, user_id, action, old_status, new_status, details) VALUES (?, ?, ?, ?, ?, ?)')
        .run(id, user.id, 'Started work', existing.status, 'In Progress', `${user.name} started working on this work order.`);
      break;
    }

    case 'follow_up': {
      const isPreservation = !existing.department || existing.department === 'PRESERVATION';
      const isMarkedRfo = Boolean(existing.rfo_date && existing.status !== 'Pending RFO');
      if (isPreservation && isMarkedRfo && !isHodOrManager) {
        return NextResponse.json({
          error: 'For Preservation, if a work order is marked RFO, only BDO Manager, Manager, and HOD can move it back to the CRO dashboard.'
        }, { status: 403 });
      }
      if (!isAssignedBdo && !isHodOrManager) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      db.prepare('UPDATE work_orders SET status = ?, updated_at = datetime(\'now\') WHERE id = ?').run('Follow Up', id);
      db.prepare('INSERT INTO wo_history (wo_id, user_id, action, old_status, new_status, details) VALUES (?, ?, ?, ?, ?, ?)')
        .run(id, user.id, 'Marked for follow up', existing.status, 'Follow Up', `Marked for follow up by ${user.name}. Sent to CRO dashboard to fix follow-up points.`);
      break;
    }

    case 'change_status': {
      // General or specific status transition
      if (!isAssignedBdo && !isEligibleCro && !isHodOrManager && !isAccounts && !isRdMemberOrUser) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      }

      const { status: targetStatus, comment, issue_type: statusIssueType } = body;
      if (!targetStatus || typeof targetStatus !== 'string') {
        return NextResponse.json({ error: 'Target status is required' }, { status: 400 });
      }

      // Check Preservation Rule:
      // If a WO is marked RFO, only BDO Manager, Manager, and HOD can move back to CRO dashboard
      const isPreservation = !existing.department || existing.department === 'PRESERVATION';
      const isMarkedRfo = Boolean(existing.rfo_date && existing.status !== 'Pending RFO');
      const movesToCroDashboard = ['Pending RFO', 'Follow Up', 'Saved & Follow Up', 'Completion, Submitted, and Followup'].includes(targetStatus);

      if (isPreservation && isMarkedRfo && movesToCroDashboard && !isHodOrManager && !isAssignedBdo) {
        return NextResponse.json({
          error: 'For Preservation, if a work order is marked RFO, only BDO, BDO Manager, Manager, and HOD can move it back to the CRO dashboard.'
        }, { status: 403 });
      }

      // If WO is in In field Submission and user is BDO (non-Preservation):
      // "After assigning and BDO works on it, there will be only one status to chage to, which is 'In field Submitted'."
      if (!isPreservation && existing.status === 'In field Submission' && user.role === 'BDO' && targetStatus !== 'In field Submitted') {
        return NextResponse.json({ error: 'For in-field submission, the only allowed status to change to is "In field Submitted".' }, { status: 400 });
      }

      if (targetStatus === 'Cancelled') {
        return NextResponse.json({
          error: 'Directly changing status to Cancelled is not allowed. Please use the Cancel action with mandatory reasoning.'
        }, { status: 400 });
      }

      const nowUs = getUtcMinus5DateTimeStr();

      // Preservation: Changing status to Issue MUST classify CRO Issue vs BDO Issue with explanation
      if (isPreservation && targetStatus === 'Issue') {
        const cleanIssueType = typeof statusIssueType === 'string' ? statusIssueType.trim() : '';
        if (!['CRO', 'BDO', 'Client'].includes(cleanIssueType)) {
          return NextResponse.json({
            error: 'Please select whether this is a CRO Issue or a BDO Issue.'
          }, { status: 400 });
        }
        const cleanExplanation = typeof comment === 'string' ? comment.trim() : '';
        if (!cleanExplanation || cleanExplanation.length < 3) {
          return NextResponse.json({
            error: 'An explanation is required when changing status to Issue (minimum 3 characters).'
          }, { status: 400 });
        }

        const issuePriority = existing.priority === 'Urgent' ? 'Urgent' : 'High';
        db.prepare(`
          UPDATE work_orders
          SET status = 'Issue',
              issue_type = ?,
              is_issue = 1,
              issue_reason = ?,
              issue_raised_at = ?,
              issue_raised_by = ?,
              issue_resolved_at = NULL,
              issue_resolved_by = NULL,
              issue_resolved_comment = NULL,
              priority = ?,
              updated_at = ?
          WHERE id = ?
        `).run(cleanIssueType, cleanExplanation, nowUs, user.id, issuePriority, nowUs, id);

        const prefix = cleanIssueType === 'CRO' ? '🚨 [CRO Issue]' : cleanIssueType === 'BDO' ? '⚠️ [BDO Issue]' : '⚠️ [Client Issue]';
        insertCommentWithPpwSync(id, user.id, `${prefix}: ${cleanExplanation}`, 'issue');

        const issueHistoryDetails = `Marked as ${cleanIssueType} Issue from '${existing.status}' by ${user.name} (${user.role}). Explanation: "${cleanExplanation}". Priority set to ${issuePriority}.`;
        db.prepare('INSERT INTO wo_history (wo_id, user_id, action, old_status, new_status, details) VALUES (?, ?, ?, ?, ?, ?)')
          .run(id, user.id, `Marked as ${cleanIssueType} Issue`, existing.status, 'Issue', issueHistoryDetails);

        if (cleanIssueType === 'CRO') {
          createNotification({
            department: 'PRESERVATION',
            category: 'issue',
            severity: 'warning',
            title: `WO #${existing.wo_number} — CRO Issue Raised`,
            message: `${user.name} marked WO #${existing.wo_number} as a CRO Issue: "${cleanExplanation}"`,
            link: `/work-orders/${id}`,
            entity_type: 'work_order',
            entity_id: Number(id),
            entity_ref: existing.wo_number,
            actor_id: user.id,
            actor_name: user.name,
            target_roles: 'CRO,HOD,MANAGER,BDO_MANAGER',
          });
        }
        break;
      }

      // Mandatory note validation for Saved & Follow Up and Completion, Submitted, and Followup
      const isMandatoryFollowup = targetStatus === 'Saved & Follow Up' || targetStatus === 'Completion, Submitted, and Followup';
      if (isMandatoryFollowup) {
        if (!comment || !comment.trim()) {
          return NextResponse.json({
            error: `A mandatory note/comment is required when changing status to "${targetStatus}". Please provide details for CRO.`
          }, { status: 400 });
        }
      }

      const isInFieldSubmitted = targetStatus === 'In field Submitted' ? 1 : existing.in_field_submitted;
      const isStandardSubmitted = ['Submitted', 'Re-submitted', 'Re-Submitted'].includes(targetStatus);
      const shouldClearIssue = isPreservation && existing.status === 'Issue' && targetStatus !== 'Issue';

      const croUpdateId = user.role === 'CRO' ? user.id : existing.assigned_cro_id;
      if (isPreservation && targetStatus === 'Pending RFO') {
        db.prepare(`
          UPDATE work_orders 
          SET status = ?, 
              in_field_submitted = ?,
              assigned_cro_id = ?,
              rfo_date = NULL,
              assigned_bdo_id = NULL,
              submitted_at = NULL,
              issue_type = CASE WHEN ? THEN NULL ELSE issue_type END,
              is_issue = CASE WHEN ? THEN 0 ELSE is_issue END,
              updated_at = ? 
          WHERE id = ?
        `).run(targetStatus, isInFieldSubmitted, croUpdateId, shouldClearIssue ? 1 : 0, shouldClearIssue ? 1 : 0, nowUs, id);
      } else if (isStandardSubmitted) {
        db.prepare(`
          UPDATE work_orders 
          SET status = ?, 
              in_field_submitted = ?,
              assigned_cro_id = ?,
              submitted_at = ?,
              issue_type = CASE WHEN ? THEN NULL ELSE issue_type END,
              is_issue = CASE WHEN ? THEN 0 ELSE is_issue END,
              updated_at = ? 
          WHERE id = ?
        `).run(targetStatus, isInFieldSubmitted, croUpdateId, nowUs, shouldClearIssue ? 1 : 0, shouldClearIssue ? 1 : 0, nowUs, id);
      } else if (targetStatus === 'RTV') {
        db.prepare(`
          UPDATE work_orders 
          SET status = ?, 
              in_field_submitted = ?,
              assigned_cro_id = ?,
              rtv_at = ?,
              issue_type = CASE WHEN ? THEN NULL ELSE issue_type END,
              is_issue = CASE WHEN ? THEN 0 ELSE is_issue END,
              updated_at = ? 
          WHERE id = ?
        `).run(targetStatus, isInFieldSubmitted, croUpdateId, nowUs, shouldClearIssue ? 1 : 0, shouldClearIssue ? 1 : 0, nowUs, id);
      } else {
        db.prepare(`
          UPDATE work_orders 
          SET status = ?, 
              in_field_submitted = ?,
              assigned_cro_id = ?,
              issue_type = CASE WHEN ? THEN NULL ELSE issue_type END,
              is_issue = CASE WHEN ? THEN 0 ELSE is_issue END,
              updated_at = ? 
          WHERE id = ?
        `).run(targetStatus, isInFieldSubmitted, croUpdateId, shouldClearIssue ? 1 : 0, shouldClearIssue ? 1 : 0, nowUs, id);
      }

      // Record comment if provided or mandatory
      if (comment && comment.trim()) {
        const commentType = isMandatoryFollowup ? 'followup' : 'general';
        insertCommentWithPpwSync(id, user.id, comment.trim(), commentType);
      }

      let historyDetails = `Status changed from '${existing.status}' to '${targetStatus}' by ${user.name} (${user.role}).`;
      if (isPreservation && isMarkedRfo && targetStatus === 'Pending RFO') {
        historyDetails = `Work order was moved back to CRO dashboard (Pending RFO) by ${user.name} (${user.role}). RFO status cleared and BDO unassigned.` + (comment && comment.trim() ? ` Reason: "${comment.trim()}"` : '');
      } else if (targetStatus === 'Cancelled') {
        historyDetails = `Work order marked as Cancelled by ${user.name} (${user.role}). Life cycle permanently ended; cannot be edited or worked on again.` + (comment && comment.trim() ? ` Reason: "${comment.trim()}"` : '');
      } else if (isMandatoryFollowup) {
        historyDetails += ` Mandatory note for CRO: "${comment.trim()}"`;
      } else if (comment && comment.trim()) {
        historyDetails += ` Note: "${comment.trim()}"`;
      }

      db.prepare('INSERT INTO wo_history (wo_id, user_id, action, old_status, new_status, details) VALUES (?, ?, ?, ?, ?, ?)')
        .run(id, user.id, targetStatus === 'Cancelled' ? 'Cancelled Work Order' : `Status changed to ${targetStatus}`, existing.status, targetStatus, historyDetails);
      break;
    }

    case 'update_work_type_invoice': {
      const allowedRoles = ['CRO', 'BDO', 'BDO_MANAGER', 'HOD', 'MANAGER', 'SUPER_ADMIN'];
      if (!allowedRoles.includes(user.role) && !isRdMemberOrUser) {
        return NextResponse.json({ error: 'Forbidden: Only CRO, BDO, HOD, Manager, or BDO Manager can edit Work Type & Approval Amount.' }, { status: 403 });
      }
      const { work_type: newWorkTypeInput, invoice_amount: newInvoiceAmtInput, approval_amount: newApprovalAmtInput } = body;
      const targetWorkType = newWorkTypeInput !== undefined && newWorkTypeInput !== null ? String(newWorkTypeInput).trim() : existing.work_type;
      const rawAmt = newApprovalAmtInput !== undefined ? newApprovalAmtInput : newInvoiceAmtInput;
      const targetApprovalAmt = (rawAmt !== null && rawAmt !== undefined && rawAmt !== '')
        ? Number(rawAmt)
        : null;

      const changes: string[] = [];
      if (targetWorkType !== existing.work_type) {
        changes.push(`Work Type changed from '${existing.work_type || 'None'}' to '${targetWorkType}'`);
      }
      if (targetApprovalAmt !== existing.invoice_amount) {
        const oldFmt = existing.invoice_amount != null ? '$' + Number(existing.invoice_amount).toFixed(2) : 'None';
        const newFmt = targetApprovalAmt != null ? '$' + Number(targetApprovalAmt).toFixed(2) : 'None';
        changes.push(`Approval Amount changed from ${oldFmt} to ${newFmt}`);
      }

      if (isRdWo && (existing.client_invoice_amount == null || Number(existing.client_invoice_amount) === Number(existing.invoice_amount))) {
        db.prepare(`
          UPDATE work_orders 
          SET work_type = ?, 
              invoice_amount = ?, 
              client_invoice_amount = ?,
              updated_at = datetime('now', '-5 hours') 
          WHERE id = ?
        `).run(targetWorkType, targetApprovalAmt, targetApprovalAmt, id);
      } else {
        db.prepare(`
          UPDATE work_orders 
          SET work_type = ?, 
              invoice_amount = ?, 
              updated_at = datetime('now', '-5 hours') 
          WHERE id = ?
        `).run(targetWorkType, targetApprovalAmt, id);
      }

      const changeDetails = changes.length > 0
        ? `${isRdClosedOverride ? '[POST-CLOSURE OVERRIDE] ' : ''}${changes.join('. ')} (Updated by ${user.name} [${user.role}]).`
        : `${isRdClosedOverride ? '[POST-CLOSURE OVERRIDE] ' : ''}Work Type & Approval Amount verified by ${user.name}.`;

      db.prepare('INSERT INTO wo_history (wo_id, user_id, action, details) VALUES (?, ?, ?, ?)')
        .run(id, user.id, isRdClosedOverride ? '⚠️ Updated Work Type / Approval Amount (Post-Closure)' : 'Updated Work Type / Approval Amount', changeDetails);
      break;
    }

    case 'update_preservation_financials':
    case 'update_financials': {
      // Only Contractor Payment, Client Invoice Amount (After Discount), Material Cost, Bid Count, and Bid Amount is filled by BDO (and management)
      // For Residential Development: CRO can also edit Contractor Payment
      const isBdo = user.role === 'BDO' && (existing.assigned_bdo_id === user.id || !existing.assigned_bdo_id);
      const isManagement = ['BDO_MANAGER', 'HOD', 'MANAGER', 'SUPER_ADMIN'].includes(user.role);
      const isRdCro = isRdWo && (user.role === 'CRO' || isEligibleCro);
      if (!isBdo && !isManagement && !isRdCro) {
        return NextResponse.json({
          error: 'Forbidden: Only the assigned BDO, BDO Manager, HOD, Manager, and Residential CRO can fill financial details.'
        }, { status: 403 });
      }

      const {
        contractor_payment,
        client_invoice_amount,
        material_cost,
        bid_count,
        bid_amount,
        approval_amount,
        work_type,
        comment,
        contractor_payment_comment
      } = body;

      const targetContractorPayment = (contractor_payment !== null && contractor_payment !== undefined && contractor_payment !== '')
        ? Number(contractor_payment)
        : existing.contractor_payment;

      const manualComment = (comment || contractor_payment_comment)?.trim();

      // For Preservation: BDO can edit contractor payment manually (as can management).
      // Manual edit requires a mandatory comment.
      const isPreservation = !existing.department || existing.department === 'PRESERVATION';
      const canEditManualContractorPayment = isManagement || (isPreservation && isBdo);

      if (!isRdWo && targetContractorPayment !== existing.contractor_payment) {
        if (!canEditManualContractorPayment) {
          return NextResponse.json({
            error: 'Forbidden: You do not have permission to add or edit Contractor Payment manually.'
          }, { status: 403 });
        }
        if (!manualComment) {
          return NextResponse.json({
            error: 'Comment is mandatory when manually adding or editing Contractor Payment.'
          }, { status: 400 });
        }
      }

      const targetClientInvoice = (client_invoice_amount !== null && client_invoice_amount !== undefined && client_invoice_amount !== '')
        ? Number(client_invoice_amount)
        : null;

      const targetMaterialCost = (material_cost !== null && material_cost !== undefined && material_cost !== '')
        ? Number(material_cost)
        : (existing.material_cost != null ? existing.material_cost : 0);

      const targetBidCount = (bid_count !== null && bid_count !== undefined && bid_count !== '')
        ? parseInt(String(bid_count), 10)
        : null;

      const targetBidAmount = (bid_amount !== null && bid_amount !== undefined && bid_amount !== '')
        ? Number(bid_amount)
        : null;

      // If Approval Amount is not present, it can be edited by BDO before submission
      let targetApprovalAmount = existing.invoice_amount;
      if (existing.invoice_amount == null || isManagement) {
        if (approval_amount !== undefined && approval_amount !== null && approval_amount !== '') {
          targetApprovalAmount = Number(approval_amount);
        }
      }

      const targetWorkType = (work_type !== undefined && work_type !== null && String(work_type).trim())
        ? String(work_type).trim()
        : existing.work_type;

      const changes: string[] = [];
      if (targetContractorPayment !== existing.contractor_payment) {
        const oldVal = existing.contractor_payment != null ? '$' + Number(existing.contractor_payment).toFixed(2) : 'None';
        const newVal = targetContractorPayment != null ? '$' + Number(targetContractorPayment).toFixed(2) : 'None';
        changes.push(`Contractor Payment manually changed from ${oldVal} to ${newVal}${manualComment ? ` (Reason: "${manualComment}")` : ''}`);
      }
      if (!isRdWo && targetClientInvoice !== existing.client_invoice_amount) {
        const oldVal = existing.client_invoice_amount != null ? '$' + Number(existing.client_invoice_amount).toFixed(2) : 'None';
        const newVal = targetClientInvoice != null ? '$' + Number(targetClientInvoice).toFixed(2) : 'None';
        changes.push(`Client Invoice Amount (After Discount) changed from ${oldVal} to ${newVal}`);
      }
      if (!isRdWo && targetMaterialCost !== existing.material_cost) {
        const oldVal = existing.material_cost != null ? '$' + Number(existing.material_cost).toFixed(2) : '$0.00';
        const newVal = targetMaterialCost != null ? '$' + Number(targetMaterialCost).toFixed(2) : '$0.00';
        changes.push(`Material Cost changed from ${oldVal} to ${newVal}`);
      }
      if (!isRdWo && targetBidCount !== existing.bid_count) {
        const oldVal = existing.bid_count != null ? String(existing.bid_count) : 'None';
        const newVal = targetBidCount != null ? String(targetBidCount) : 'None';
        changes.push(`Bid Count changed from ${oldVal} to ${newVal}`);
      }
      if (!isRdWo && targetBidAmount !== existing.bid_amount) {
        const oldVal = existing.bid_amount != null ? '$' + Number(existing.bid_amount).toFixed(2) : 'None';
        const newVal = targetBidAmount != null ? '$' + Number(targetBidAmount).toFixed(2) : 'None';
        changes.push(`Bid Amount changed from ${oldVal} to ${newVal}`);
      }
      if (targetApprovalAmount !== existing.invoice_amount) {
        const oldVal = existing.invoice_amount != null ? '$' + Number(existing.invoice_amount).toFixed(2) : 'None';
        const newVal = targetApprovalAmount != null ? '$' + Number(targetApprovalAmount).toFixed(2) : 'None';
        changes.push(`Approval Amount set from ${oldVal} to ${newVal}`);
      }
      if (!isRdWo && targetWorkType !== existing.work_type) {
        changes.push(`Work Type changed from '${existing.work_type || 'None'}' to '${targetWorkType}'`);
      }

      const nowUs = getUtcMinus5DateTimeStr();

      if (isRdWo) {
        const hasExplicitClientInv = client_invoice_amount !== undefined && client_invoice_amount !== null && client_invoice_amount !== '';
        const shouldMirrorApproval =
          !hasExplicitClientInv &&
          (existing.client_invoice_amount == null || Number(existing.client_invoice_amount) === Number(existing.invoice_amount));
        const rdClientInv = hasExplicitClientInv
          ? targetClientInvoice
          : (shouldMirrorApproval ? targetApprovalAmount : existing.client_invoice_amount);
        db.prepare(`
          UPDATE work_orders 
          SET contractor_payment = ?,
              invoice_amount = COALESCE(?, invoice_amount),
              client_invoice_amount = ?,
              updated_at = ? 
          WHERE id = ?
        `).run(
          targetContractorPayment,
          targetApprovalAmount,
          rdClientInv,
          nowUs,
          id
        );
      } else {
        db.prepare(`
          UPDATE work_orders 
          SET contractor_payment = ?,
              contractor_payment_manual_comment = COALESCE(?, contractor_payment_manual_comment),
              client_invoice_amount = ?,
              material_cost = ?,
              bid_count = ?,
              bid_amount = ?,
              invoice_amount = ?,
              work_type = COALESCE(?, work_type),
              updated_at = ? 
          WHERE id = ?
        `).run(
          targetContractorPayment,
          manualComment || null,
          targetClientInvoice,
          targetMaterialCost != null ? targetMaterialCost : 0,
          targetBidCount,
          targetBidAmount,
          targetApprovalAmount,
          targetWorkType,
          nowUs,
          id
        );

        if (manualComment && targetContractorPayment !== existing.contractor_payment) {
          insertCommentWithPpwSync(id, user.id, `💰 [Manual Contractor Payment Edit]: $${targetContractorPayment != null ? targetContractorPayment.toFixed(2) : '0.00'} (was: $${existing.contractor_payment != null ? existing.contractor_payment.toFixed(2) : '0.00'}). Comment: "${manualComment}"`, 'general');
        }
      }

      const changeDetails = changes.length > 0
        ? `${isRdClosedOverride ? '[POST-CLOSURE OVERRIDE] ' : ''}${changes.join('. ')} (Updated by ${user.name} [${user.role}]).`
        : `${isRdClosedOverride ? '[POST-CLOSURE OVERRIDE] ' : ''}${isRdWo ? 'Residential contractor payment' : 'Preservation financials & bids'} verified by ${user.name}.`;

      const historyAction = isRdClosedOverride
        ? (isRdWo ? '⚠️ Updated Contractor Payment (Post-Closure)' : '⚠️ Updated Financials (Post-Closure Override)')
        : (isRdWo ? 'Updated Contractor Payment' : 'Updated Preservation Financials & Bids');

      db.prepare('INSERT INTO wo_history (wo_id, user_id, action, details) VALUES (?, ?, ?, ?)')
        .run(id, user.id, historyAction, changeDetails);
      break;
    }

    case 'mark_issue': {
      if (!isAssignedBdo && !isEligibleCro && !isHodOrManager && !isRdMemberOrUser) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      const { issue_type, comment } = body;
      const isPreservationWo = !existing.department || existing.department === 'PRESERVATION';
      const allowedIssueTypes = isPreservationWo ? ['CRO', 'BDO', 'Client'] : ['Client', 'CRO'];
      if (!issue_type || !allowedIssueTypes.includes(issue_type)) {
        return NextResponse.json({
          error: isPreservationWo ? 'Issue type must be CRO or BDO.' : 'Issue type must be Client or CRO'
        }, { status: 400 });
      }
      const cleanComment = typeof comment === 'string' ? comment.trim() : '';
      if (isPreservationWo && (!cleanComment || cleanComment.length < 3)) {
        return NextResponse.json({
          error: 'Please provide an explanation for marking this work order as an issue (minimum 3 characters).'
        }, { status: 400 });
      }

      const issuePriority = existing.priority === 'Urgent' ? 'Urgent' : 'High';
      const nowUs = getUtcMinus5DateTimeStr();
      db.prepare(`
        UPDATE work_orders
        SET status = 'Issue',
            issue_type = ?,
            is_issue = 1,
            issue_reason = ?,
            issue_raised_at = ?,
            issue_raised_by = ?,
            issue_resolved_at = NULL,
            issue_resolved_by = NULL,
            issue_resolved_comment = NULL,
            priority = ?,
            updated_at = ?
        WHERE id = ?
      `).run(issue_type, cleanComment || existing.issue_reason || null, nowUs, user.id, issuePriority, nowUs, id);

      let historyDetails = `Marked as ${issue_type} Issue by ${user.name} (${user.role}). Priority set to ${issuePriority}.`;
      if (cleanComment) {
        historyDetails += ` Explanation: "${cleanComment}"`;
        const prefix = issue_type === 'CRO' ? '🚨 [CRO Issue]' : issue_type === 'BDO' ? '⚠️ [BDO Issue]' : '⚠️ [Client Issue]';
        insertCommentWithPpwSync(id, user.id, `${prefix}: ${cleanComment}`, 'issue');
      }

      db.prepare('INSERT INTO wo_history (wo_id, user_id, action, old_status, new_status, details) VALUES (?, ?, ?, ?, ?, ?)')
        .run(id, user.id, `Marked as ${issue_type} Issue`, existing.status, 'Issue', historyDetails);

      if (isPreservationWo && issue_type === 'CRO') {
        createNotification({
          department: 'PRESERVATION',
          category: 'issue',
          severity: 'warning',
          title: `WO #${existing.wo_number} — CRO Issue Raised`,
          message: `${user.name} marked WO #${existing.wo_number} as a CRO Issue: "${cleanComment}"`,
          link: `/work-orders/${id}`,
          entity_type: 'work_order',
          entity_id: Number(id),
          entity_ref: existing.wo_number,
          actor_id: user.id,
          actor_name: user.name,
          target_roles: 'CRO,HOD,MANAGER,BDO_MANAGER',
        });
      }
      break;
    }

    case 'submit':
    case 'resubmit': {
      if (!isAssignedBdo && !isHodOrManager) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

      // For Preservation:
      // Client Invoice Amount (After Discount), Bid Count, and Bid Amount are mandatory before submission, even if 0.
      // Contractor Payment can be entered or edited manually by BDO/Management. Enter 0 if none.
      // If Approval Amount is not present it can be edited by BDO before submission.
      if (!existing.department || existing.department === 'PRESERVATION') {
        const contractorPaymentVal = (body.contractor_payment !== undefined && body.contractor_payment !== null && body.contractor_payment !== '')
          ? Number(body.contractor_payment)
          : (existing.contractor_payment != null ? existing.contractor_payment : 0);

        const clientInvoiceAmountVal = (body.client_invoice_amount !== undefined && body.client_invoice_amount !== null && body.client_invoice_amount !== '')
          ? Number(body.client_invoice_amount)
          : existing.client_invoice_amount;

        const bidCountVal = (body.bid_count !== undefined && body.bid_count !== null && body.bid_count !== '')
          ? parseInt(String(body.bid_count), 10)
          : existing.bid_count;

        const bidAmountVal = (body.bid_amount !== undefined && body.bid_amount !== null && body.bid_amount !== '')
          ? Number(body.bid_amount)
          : existing.bid_amount;

        if (clientInvoiceAmountVal == null || bidCountVal == null || bidAmountVal == null ||
            isNaN(clientInvoiceAmountVal) || isNaN(bidCountVal) || isNaN(bidAmountVal)) {
          return NextResponse.json({
            error: 'It is mandatory for BDO to fill Client Invoice Amount (After Discount), Bid Count, and Bid Amount before submission (enter 0 if none).'
          }, { status: 400 });
        }

        // If Approval Amount was not present on WO, BDO can enter it before submission
        let newApprovalAmount = existing.invoice_amount;
        if (existing.invoice_amount == null) {
          const rawApproval = (body.approval_amount !== undefined && body.approval_amount !== null && body.approval_amount !== '')
            ? Number(body.approval_amount)
            : null;
          if (rawApproval != null && !isNaN(rawApproval)) {
            newApprovalAmount = rawApproval;
          }
        }

        db.prepare(`
          UPDATE work_orders 
          SET contractor_payment = ?,
              client_invoice_amount = ?,
              bid_count = ?,
              bid_amount = ?,
              invoice_amount = ?,
              updated_at = datetime('now', '-5 hours')
          WHERE id = ?
        `).run(contractorPaymentVal, clientInvoiceAmountVal, bidCountVal, bidAmountVal, newApprovalAmount, id);
      }

      const newStatus = (action === 'resubmit' || existing.status === 'RTV') ? 'Re-Submitted' : 'Submitted';
      const nowUs = getUtcMinus5DateTimeStr();
      db.prepare('UPDATE work_orders SET status = ?, rtv_at = NULL, submitted_at = ?, updated_at = ? WHERE id = ?').run(newStatus, nowUs, nowUs, id);
      db.prepare('INSERT INTO wo_history (wo_id, user_id, action, old_status, new_status, details) VALUES (?, ?, ?, ?, ?, ?)')
        .run(id, user.id, newStatus === 'Re-Submitted' ? 'Re-submitted WO after RTV' : 'Submitted WO', existing.status, newStatus, `Submitted by ${user.name}. Sent to Accounts & Compliance Team and CRO dashboard.`);
      break;
    }

    case 'rtv': {
      // CRO or HOD/Manager marks submitted/re-submitted WO as RTV
      if (!isEligibleCro && !isHodOrManager) return NextResponse.json({ error: 'Only CRO or HOD/Manager can mark as RTV' }, { status: 403 });
      db.prepare('UPDATE work_orders SET status = ?, rtv_at = datetime(\'now\'), updated_at = datetime(\'now\') WHERE id = ?').run('RTV', id);
      db.prepare('INSERT INTO wo_history (wo_id, user_id, action, old_status, new_status, details) VALUES (?, ?, ?, ?, ?, ?)')
        .run(id, user.id, 'Returned to vendor (RTV)', existing.status, 'RTV', `Marked as RTV by ${user.name}. Returned to HOD/Manager dashboard for BDO re-assignment.`);
      break;
    }

    case 'pay_and_close':
    case 'close': {
      // Accounts & Compliance team or HOD/Manager marks submitted or re-submitted WO as Paid & Closed
      if (!isAccounts && !isHodOrManager) {
        return NextResponse.json({ error: 'Only Accounts & Compliance or HOD/Manager can mark Paid & Closed' }, { status: 403 });
      }
      db.prepare('UPDATE work_orders SET status = ?, updated_at = datetime(\'now\') WHERE id = ?').run('Paid & Closed', id);
      db.prepare('INSERT INTO wo_history (wo_id, user_id, action, old_status, new_status, details) VALUES (?, ?, ?, ?, ?, ?)')
        .run(id, user.id, 'Paid & Closed', existing.status, 'Paid & Closed', `Settlement verified and WO closed by ${user.name}. End of WO life cycle.`);
      break;
    }

    case 'resume': {
      if (!isAssignedBdo && !isHodOrManager) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      db.prepare('UPDATE work_orders SET status = ?, issue_type = NULL, rtv_at = NULL, updated_at = datetime(\'now\') WHERE id = ?').run('In Progress', id);
      db.prepare('INSERT INTO wo_history (wo_id, user_id, action, old_status, new_status, details) VALUES (?, ?, ?, ?, ?, ?)')
        .run(id, user.id, 'Resumed work', existing.status, 'In Progress', `Work resumed by ${user.name}.`);
      break;
    }

    case 'update_details': {
      // Only HOD, Manager, BDO Manager, and Super Admin can edit all work order information
      if (!isHodOrManager) {
        return NextResponse.json(
          { error: 'Forbidden: Only HOD and Manager have permission to edit all work order information.' },
          { status: 403 }
        );
      }
      const {
        wo_number,
        address,
        state,
        client_id,
        llc_id,
        work_type,
        priority,
        status,
        rd_stage,
        ppw,
        ppw_date,
        rfo_date,
        due_date,
        ecd_date,
        ecd_comment,
        invoice_amount,
        bid_count,
        bid_amount,
        contractor_payment,
        material_cost,
        client_invoice_amount,
        assigned_bdo_id,
        assigned_cro_id,
        assigned_team_id,
        vendor_name,
        vendor_phone,
        resident_info,
        wo_item_details,
        resident_name,
        resident_phone,
        resident_status,
        resident_notes,
        scheduled_date,
        scheduled_time,
        photos_count,
        photos_notes,
        qc_notes,
        invoice_notes,
        is_onsite_job,
        onsite_notes,
        client_pay_date,
        client_pay_date_type,
        client_pay_date_notes,
        child_scope,
      } = body;

      const changes: string[] = [];

      // 1. Work Order Number
      let newWoNumber = existing.wo_number;
      if (wo_number && String(wo_number).trim() && String(wo_number).trim() !== existing.wo_number) {
        newWoNumber = String(wo_number).trim();
        const duplicate = db.prepare('SELECT id FROM work_orders WHERE wo_number = ? AND department = ? AND id != ?')
          .get(newWoNumber, existing.department || 'PRESERVATION', id);
        if (duplicate) {
          return NextResponse.json({ error: `Work order #${newWoNumber} already exists in this department.` }, { status: 400 });
        }
        changes.push(`Work Order # changed from "${existing.wo_number}" to "${newWoNumber}"`);
      }

      // 2. Address & State
      const newAddress = (address !== undefined && address !== null && String(address).trim()) ? String(address).trim() : existing.address;
      if (newAddress !== existing.address) changes.push(`Address changed to "${newAddress}"`);
      const { extractStateFromAddress } = await import('@/lib/stateParser');
      const newState = state ? String(state).trim().toUpperCase() : extractStateFromAddress(newAddress);
      if (newState !== existing.state) changes.push(`State changed to "${newState || 'None'}"`);

      // 3. Client & LLC
      const newClientId = client_id !== undefined ? (client_id ? Number(client_id) : null) : existing.client_id;
      const newLlcId = llc_id !== undefined ? (llc_id ? Number(llc_id) : null) : existing.llc_id;
      if (newClientId !== existing.client_id) {
        const clientRow = newClientId ? db.prepare('SELECT name FROM clients WHERE id = ?').get(newClientId) as { name: string } | undefined : null;
        changes.push(`Client changed to "${clientRow?.name || 'None'}"`);
      }
      if (newLlcId !== existing.llc_id) {
        const llcRow = newLlcId ? db.prepare('SELECT name FROM llcs WHERE id = ?').get(newLlcId) as { name: string } | undefined : null;
        changes.push(`LLC changed to "${llcRow?.name || 'None'}"`);
      }

      // 4. Status & RD Stage (kept in sync for Residential Development)
      const RD_PIPELINE_STAGES = ['Imported', 'Assigned', 'Scheduled', 'In progress', 'RFO', 'Closed'];
      const newStatus = (status && String(status).trim()) ? String(status).trim() : existing.status;
      if (newStatus !== existing.status) {
        changes.push(`Status changed from "${existing.status}" to "${newStatus}"`);
      }
      let newRdStage: string | null | undefined = existing.rd_stage;
      if (isRdWo) {
        if (rd_stage !== undefined && rd_stage !== null && String(rd_stage).trim()) {
          newRdStage = String(rd_stage).trim();
        } else if (RD_PIPELINE_STAGES.includes(newStatus)) {
          newRdStage = newStatus;
        }
        if (newRdStage !== existing.rd_stage) {
          changes.push(`RD Stage changed from "${existing.rd_stage || 'None'}" to "${newRdStage || 'None'}"`);
        }
      }

      // 5. PPW, Dates, Priority, Work Type
      const newPpw = ppw !== undefined ? (ppw ? String(ppw).trim() : null) : existing.ppw;
      if (newPpw !== existing.ppw) changes.push(`PPW # changed to "${newPpw || 'None'}"`);
      const newPpwDate = ppw_date !== undefined ? (ppw_date ? String(ppw_date).trim() : null) : existing.ppw_date;
      if (newPpwDate !== existing.ppw_date) changes.push(`PPW Date changed to "${newPpwDate || 'None'}"`);
      const newRfoDate = rfo_date !== undefined ? (rfo_date ? String(rfo_date).trim() : null) : existing.rfo_date;
      if (newRfoDate !== existing.rfo_date) changes.push(`RFO Date changed to "${newRfoDate || 'None'}"`);
      const newDueDate = due_date !== undefined ? (due_date ? String(due_date).trim() : null) : existing.due_date;
      if (newDueDate !== existing.due_date) changes.push(`Due Date changed to "${newDueDate || 'None'}"`);
      const newEcdDate = ecd_date !== undefined ? (ecd_date ? String(ecd_date).trim() : null) : existing.ecd_date;
      if (newEcdDate !== existing.ecd_date) changes.push(`ECD Date changed to "${newEcdDate || 'None'}"`);
      const newEcdComment = ecd_comment !== undefined ? (ecd_comment ? String(ecd_comment).trim() : null) : existing.ecd_comment;
      if (newEcdComment !== existing.ecd_comment) changes.push('ECD Comment updated');
      const newPriority = (priority && String(priority).trim()) ? String(priority).trim() : existing.priority;
      if (newPriority !== existing.priority) changes.push(`Priority changed from ${existing.priority} to ${newPriority}`);
      const newWorkType = (work_type !== undefined && work_type !== null && String(work_type).trim()) ? String(work_type).trim() : existing.work_type;
      if (newWorkType !== existing.work_type) changes.push(`Work Type changed to "${newWorkType}"`);

      // 6. Financials
      const newInvoiceAmt = (invoice_amount !== null && invoice_amount !== undefined && invoice_amount !== '')
        ? Number(invoice_amount)
        : (invoice_amount === null ? null : existing.invoice_amount);
      if (newInvoiceAmt !== existing.invoice_amount) {
        changes.push(`Approval Amount changed to ${newInvoiceAmt != null ? '$' + Number(newInvoiceAmt).toFixed(2) : 'None'}`);
      }
      const newBidCount = (bid_count !== null && bid_count !== undefined && bid_count !== '')
        ? parseInt(String(bid_count), 10)
        : (bid_count === null ? null : existing.bid_count);
      if (newBidCount !== existing.bid_count) changes.push(`Bid Count changed to ${newBidCount != null ? newBidCount : 'None'}`);
      const newBidAmount = (bid_amount !== null && bid_amount !== undefined && bid_amount !== '')
        ? Number(bid_amount)
        : (bid_amount === null ? null : existing.bid_amount);
      if (newBidAmount !== existing.bid_amount) {
        changes.push(`Bid Amount changed to ${newBidAmount != null ? '$' + Number(newBidAmount).toFixed(2) : 'None'}`);
      }
      const newContractorPayment = (contractor_payment !== null && contractor_payment !== undefined && contractor_payment !== '')
        ? Number(contractor_payment)
        : (contractor_payment === null ? null : existing.contractor_payment);
      if (newContractorPayment !== existing.contractor_payment) {
        changes.push(`Contractor Payment changed to ${newContractorPayment != null ? '$' + Number(newContractorPayment).toFixed(2) : 'None'}`);
      }
      const newMaterialCost = (material_cost !== null && material_cost !== undefined && material_cost !== '')
        ? Number(material_cost)
        : (material_cost === null ? 0 : existing.material_cost);
      if (newMaterialCost !== existing.material_cost) {
        changes.push(`Material Cost changed to ${newMaterialCost != null ? '$' + Number(newMaterialCost).toFixed(2) : '$0.00'}`);
      }
      let newClientInvoiceAmt = (client_invoice_amount !== null && client_invoice_amount !== undefined && client_invoice_amount !== '')
        ? Number(client_invoice_amount)
        : (client_invoice_amount === null ? null : existing.client_invoice_amount);
      if (
        isRdWo &&
        newInvoiceAmt !== existing.invoice_amount &&
        (
          client_invoice_amount === undefined ||
          (
            newClientInvoiceAmt === existing.client_invoice_amount &&
            (existing.client_invoice_amount == null || Number(existing.client_invoice_amount) === Number(existing.invoice_amount))
          )
        )
      ) {
        newClientInvoiceAmt = newInvoiceAmt;
      }
      if (newClientInvoiceAmt !== existing.client_invoice_amount) {
        changes.push(`${isRdWo ? 'Invoiced Amount to Client' : 'Client Invoice Amount'} changed to ${newClientInvoiceAmt != null ? '$' + Number(newClientInvoiceAmt).toFixed(2) : 'None'}`);
      }

      // Expected Margin calculation
      let newMargin = existing.expected_margin;
      if (newInvoiceAmt != null && newContractorPayment != null) {
        newMargin = Number((newInvoiceAmt - newContractorPayment).toFixed(2));
      }

      // 7. Assigned BDO, CRO & Team
      const newAssignedBdoId = assigned_bdo_id !== undefined ? (assigned_bdo_id ? Number(assigned_bdo_id) : null) : existing.assigned_bdo_id;
      const newAssignedCroId = assigned_cro_id !== undefined ? (assigned_cro_id ? Number(assigned_cro_id) : null) : existing.assigned_cro_id;
      const newAssignedTeamId = assigned_team_id !== undefined ? (assigned_team_id ? Number(assigned_team_id) : null) : existing.assigned_team_id;
      if (newAssignedBdoId !== existing.assigned_bdo_id) {
        const bdoRow = newAssignedBdoId ? db.prepare('SELECT name FROM users WHERE id = ?').get(newAssignedBdoId) as { name: string } | undefined : null;
        changes.push(`Assigned BDO changed to "${bdoRow?.name || 'Unassigned'}"`);
      }
      if (newAssignedCroId !== existing.assigned_cro_id) {
        const croRow = newAssignedCroId ? db.prepare('SELECT name FROM users WHERE id = ?').get(newAssignedCroId) as { name: string } | undefined : null;
        changes.push(`Assigned CRO changed to "${croRow?.name || 'Unassigned'}"`);
        if (isRdWo) {
          const { setWoCros } = await import('@/lib/db');
          setWoCros(Number(id), newAssignedCroId ? [newAssignedCroId] : []);
        }
      }
      if (newAssignedTeamId !== existing.assigned_team_id) {
        const teamRow = newAssignedTeamId ? db.prepare('SELECT name FROM cro_teams WHERE id = ?').get(newAssignedTeamId) as { name: string } | undefined : null;
        changes.push(`Assigned Team changed to "${teamRow?.name || 'Unassigned'}"`);
      }

      // 8. Residential-only & extended RD fields (only updated when explicitly provided; resident_info & wo_item_details strictly RD-only)
      const optTrim = (incoming: unknown, fallback: any) =>
        incoming === undefined ? fallback : (incoming === null || String(incoming).trim() === '' ? null : String(incoming).trim());

      const newResidentInfo = isRdWo ? optTrim(resident_info, existing.resident_info) : existing.resident_info;
      if (isRdWo && newResidentInfo !== existing.resident_info) changes.push('Resident Info updated');

      const newWoItemDetails = isRdWo ? optTrim(wo_item_details, existing.wo_item_details) : existing.wo_item_details;
      if (isRdWo && newWoItemDetails !== existing.wo_item_details) changes.push('WO Item Details updated');

      const newVendorName = optTrim(vendor_name, existing.vendor_name);
      if (newVendorName !== existing.vendor_name) changes.push(`Contractor Name changed to "${newVendorName || 'None'}"`);
      const newVendorPhone = optTrim(vendor_phone, existing.vendor_phone);
      if (newVendorPhone !== existing.vendor_phone) changes.push(`Contractor Phone changed to "${newVendorPhone || 'None'}"`);

      const newResidentName = optTrim(resident_name, existing.resident_name);
      if (newResidentName !== existing.resident_name) changes.push(`Resident Name changed to "${newResidentName || 'None'}"`);
      const newResidentPhone = optTrim(resident_phone, existing.resident_phone);
      if (newResidentPhone !== existing.resident_phone) changes.push(`Resident Phone changed to "${newResidentPhone || 'None'}"`);
      const newResidentStatus = optTrim(resident_status, existing.resident_status);
      if (newResidentStatus !== existing.resident_status) changes.push(`Resident Status changed to "${newResidentStatus || 'None'}"`);
      const newResidentNotes = optTrim(resident_notes, existing.resident_notes);
      if (newResidentNotes !== existing.resident_notes) changes.push('Resident Notes updated');

      const newScheduledDate = optTrim(scheduled_date, existing.scheduled_date);
      if (newScheduledDate !== existing.scheduled_date) changes.push(`Scheduled Date changed to "${newScheduledDate || 'None'}"`);
      const newScheduledTime = optTrim(scheduled_time, existing.scheduled_time);
      if (newScheduledTime !== existing.scheduled_time) changes.push(`Scheduled Time changed to "${newScheduledTime || 'None'}"`);

      const newPhotosCount = photos_count === undefined
        ? existing.photos_count
        : (photos_count === null || photos_count === '' ? null : parseInt(String(photos_count), 10));
      if (newPhotosCount !== existing.photos_count) changes.push(`Photos Count changed to ${newPhotosCount ?? 'None'}`);
      const newPhotosNotes = optTrim(photos_notes, existing.photos_notes);
      if (newPhotosNotes !== existing.photos_notes) changes.push('Photos Notes updated');
      const newQcNotes = optTrim(qc_notes, existing.qc_notes);
      if (newQcNotes !== existing.qc_notes) changes.push('QC Notes updated');
      const newInvoiceNotes = optTrim(invoice_notes, existing.invoice_notes);
      if (newInvoiceNotes !== existing.invoice_notes) changes.push('Invoice Notes updated');

      const newIsOnsiteJob = is_onsite_job === undefined ? existing.is_onsite_job : (is_onsite_job ? 1 : 0);
      if (newIsOnsiteJob !== existing.is_onsite_job) changes.push(`Onsite Job set to ${newIsOnsiteJob ? 'Yes' : 'No'}`);
      const newOnsiteNotes = optTrim(onsite_notes, existing.onsite_notes);
      if (newOnsiteNotes !== existing.onsite_notes) changes.push('Onsite Notes updated');

      const newClientPayDate = optTrim(client_pay_date, existing.client_pay_date);
      const newClientPayDateType = optTrim(client_pay_date_type, existing.client_pay_date_type);
      const newClientPayDateNotes = optTrim(client_pay_date_notes, existing.client_pay_date_notes);
      const payDateChanged =
        newClientPayDate !== existing.client_pay_date ||
        newClientPayDateType !== existing.client_pay_date_type ||
        newClientPayDateNotes !== existing.client_pay_date_notes;
      if (payDateChanged) changes.push(`Client Pay Date updated to "${newClientPayDate || 'None'}"`);

      const newChildScope = optTrim(child_scope, existing.child_scope);
      if (newChildScope !== existing.child_scope) changes.push(`Child Scope changed to "${newChildScope || 'None'}"`);

      const newSubmittedAt = (newStatus !== existing.status && ['Submitted', 'Re-submitted', 'Re-Submitted'].includes(newStatus))
        ? getUtcMinus5DateTimeStr()
        : existing.submitted_at;

      const payDateUpdatedBy = payDateChanged ? user.id : existing.client_pay_date_updated_by;
      const payDateUpdatedAt = payDateChanged ? getUtcMinus5DateTimeStr() : existing.client_pay_date_updated_at;

      db.prepare(`
        UPDATE work_orders 
        SET wo_number = ?,
            address = ?,
            state = ?,
            client_id = ?,
            llc_id = ?,
            work_type = ?,
            priority = ?,
            status = ?,
            rd_stage = ?,
            ppw = ?,
            ppw_date = ?,
            rfo_date = ?,
            due_date = ?,
            ecd_date = ?,
            ecd_comment = ?,
            invoice_amount = ?,
            bid_count = ?,
            bid_amount = ?,
            contractor_payment = ?,
            material_cost = ?,
            client_invoice_amount = ?,
            expected_margin = ?,
            assigned_bdo_id = ?,
            assigned_cro_id = ?,
            assigned_team_id = ?,
            vendor_name = ?,
            vendor_phone = ?,
            resident_info = ?,
            wo_item_details = ?,
            resident_name = ?,
            resident_phone = ?,
            resident_status = ?,
            resident_notes = ?,
            scheduled_date = ?,
            scheduled_time = ?,
            photos_count = ?,
            photos_notes = ?,
            qc_notes = ?,
            invoice_notes = ?,
            is_onsite_job = ?,
            onsite_notes = ?,
            client_pay_date = ?,
            client_pay_date_type = ?,
            client_pay_date_notes = ?,
            client_pay_date_updated_by = ?,
            client_pay_date_updated_at = ?,
            child_scope = ?,
            submitted_at = ?,
            updated_at = datetime('now', '-5 hours')
        WHERE id = ?
      `).run(
        newWoNumber,
        newAddress,
        newState,
        newClientId,
        newLlcId,
        newWorkType,
        newPriority,
        newStatus,
        newRdStage,
        newPpw,
        newPpwDate,
        newRfoDate,
        newDueDate,
        newEcdDate,
        newEcdComment,
        newInvoiceAmt,
        newBidCount,
        newBidAmount,
        newContractorPayment,
        newMaterialCost,
        newClientInvoiceAmt,
        newMargin,
        newAssignedBdoId,
        newAssignedCroId,
        newAssignedTeamId,
        newVendorName,
        newVendorPhone,
        newResidentInfo,
        newWoItemDetails,
        newResidentName,
        newResidentPhone,
        newResidentStatus,
        newResidentNotes,
        newScheduledDate,
        newScheduledTime,
        newPhotosCount,
        newPhotosNotes,
        newQcNotes,
        newInvoiceNotes,
        newIsOnsiteJob,
        newOnsiteNotes,
        newClientPayDate,
        newClientPayDateType,
        newClientPayDateNotes,
        payDateUpdatedBy,
        payDateUpdatedAt,
        newChildScope,
        newSubmittedAt,
        id
      );

      const detailsStr = changes.length > 0 ? changes.join('. ') + ` (Updated by ${user.name}).` : `Details updated by ${user.name}.`;
      db.prepare('INSERT INTO wo_history (wo_id, user_id, action, details) VALUES (?, ?, ?, ?)').run(id, user.id, 'Updated WO details', detailsStr);
      break;
    }

    case 'update_address': {
      if (!isHodOrManager && !isAssignedBdo && user.role !== 'CRO' && !isRdMemberOrUser) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      }
      const { address } = body;
      if (!address || !address.trim()) {
        return NextResponse.json({ error: 'Valid address is required' }, { status: 400 });
      }
      const cleanAddress = address.trim();
      const { extractStateFromAddress } = await import('@/lib/stateParser');
      const newState = extractStateFromAddress(cleanAddress);
      db.prepare(`UPDATE work_orders SET address = ?, state = ?, updated_at = datetime('now', '-5 hours') WHERE id = ?`).run(cleanAddress, newState, id);
      db.prepare('INSERT INTO wo_history (wo_id, user_id, action, details) VALUES (?, ?, ?, ?)').run(
        id, user.id,
        isRdClosedOverride ? '⚠️ Updated Address (Post-Closure)' : 'Updated address',
        `${isRdClosedOverride ? '[POST-CLOSURE OVERRIDE] ' : ''}Address updated from "${existing.address}" to "${cleanAddress}" by ${user.name}.`
      );
      break;
    }

    case 'cancel': {
      // Preservation BDOs cannot cancel or request cancellation of a work order.
      // CRO (and non-Preservation BDO) can REQUEST cancellation (needs HOD/Manager/BDO_Manager approval).
      // HOD/Manager/BDO_Manager can directly cancel with reason.
      const roleUpper = (user.role || '').toUpperCase();
      if (isPreservation && roleUpper === 'BDO') {
        return NextResponse.json(
          { error: 'Forbidden: Preservation BDOs cannot cancel or request cancellation of a work order.' },
          { status: 403 }
        );
      }

      const { reason } = body;
      const cleanReason = typeof reason === 'string' ? reason.trim() : '';

      if (!cleanReason) {
        return NextResponse.json({ error: 'A proper reasoning is required to cancel or request cancellation of a work order.' }, { status: 400 });
      }

      const canDirectlyCancel = roleUpper === 'SUPER_ADMIN' || roleUpper === 'HOD' || roleUpper === 'MANAGER' || roleUpper === 'BDO_MANAGER';
      const canRequestCancel = roleUpper === 'CRO' || (roleUpper === 'BDO' && !isPreservation) || isRdMemberOrUser;

      if (!canDirectlyCancel && !canRequestCancel) {
        return NextResponse.json({ error: 'You do not have permission to cancel a work order.' }, { status: 403 });
      }

      if (canDirectlyCancel) {
        // Direct cancellation — mark WO as Cancelled immediately
        db.prepare(`
          UPDATE work_orders 
          SET status = 'Cancelled', 
              cancellation_status = 'APPROVED',
              cancellation_reason = ?,
              cancellation_requested_by = ?,
              cancellation_requested_at = datetime('now', '-5 hours'),
              updated_at = datetime('now', '-5 hours') 
          WHERE id = ?
        `).run(cleanReason, user.id, id);

        const cancelDetails = `Work order marked as Cancelled by ${user.name} (${user.role}). Reason: "${cleanReason}". Life cycle ended; can only be reinstated by HOD, Manager, or BDO Manager.`;

        insertCommentWithPpwSync(id, user.id, `[Cancellation Reason]: ${cleanReason}`, 'general');

        db.prepare('INSERT INTO wo_history (wo_id, user_id, action, old_status, new_status, details) VALUES (?, ?, ?, ?, ?, ?)')
          .run(id, user.id, 'Cancelled Work Order', existing.status, 'Cancelled', cancelDetails);

        // Log the request as approved by the requester themselves
        db.prepare(`
          INSERT INTO wo_cancellation_requests (wo_id, requested_by_id, current_status, reason, status, reviewed_by_id, reviewed_at)
          VALUES (?, ?, ?, ?, 'APPROVED', ?, datetime('now', '-5 hours'))
        `).run(id, user.id, existing.status, cleanReason, user.id);

      } else {
        // CRO/BDO — create a pending cancellation request
        // Check if there is already a pending request
        const existingPending = db.prepare(`SELECT id FROM wo_cancellation_requests WHERE wo_id = ? AND status = 'PENDING'`).get(id);
        if (existingPending) {
          return NextResponse.json({ error: 'A cancellation request is already pending approval for this work order.' }, { status: 400 });
        }

        db.prepare(`
          INSERT INTO wo_cancellation_requests (wo_id, requested_by_id, current_status, reason, status)
          VALUES (?, ?, ?, ?, 'PENDING')
        `).run(id, user.id, existing.status, cleanReason);

        db.prepare(`
          UPDATE work_orders 
          SET cancellation_status = 'PENDING_APPROVAL',
              cancellation_reason = ?,
              cancellation_requested_by = ?,
              cancellation_requested_at = datetime('now', '-5 hours'),
              updated_at = datetime('now', '-5 hours') 
          WHERE id = ?
        `).run(cleanReason, user.id, id);

        const reqDetails = `Cancellation requested by ${user.name} (${user.role}). Reason: "${cleanReason}". Awaiting approval from HOD, Manager, or BDO Manager.`;
        db.prepare('INSERT INTO wo_history (wo_id, user_id, action, old_status, new_status, details) VALUES (?, ?, ?, ?, ?, ?)')
          .run(id, user.id, 'Cancellation Requested', existing.status, existing.status, reqDetails);

        insertCommentWithPpwSync(id, user.id, `[Cancellation Request]: ${cleanReason}`, 'general');
      }
      break;
    }

    case 'approve_cancel': {
      // HOD/Manager/BDO_Manager can approve a pending cancellation request
      const roleUpper = (user.role || '').toUpperCase();
      const canApprove = roleUpper === 'SUPER_ADMIN' || roleUpper === 'HOD' || roleUpper === 'MANAGER' || roleUpper === 'BDO_MANAGER';
      if (!canApprove) {
        return NextResponse.json({ error: 'Only HOD, Manager, or BDO Manager can approve a cancellation request.' }, { status: 403 });
      }

      const pendingReq = db.prepare(`SELECT * FROM wo_cancellation_requests WHERE wo_id = ? AND status = 'PENDING' ORDER BY id DESC LIMIT 1`).get(id) as any;
      if (!pendingReq) {
        return NextResponse.json({ error: 'No pending cancellation request found for this work order.' }, { status: 404 });
      }

      const { review_notes } = body;
      const notes = typeof review_notes === 'string' ? review_notes.trim() : '';

      // Approve: mark WO as Cancelled
      db.prepare(`UPDATE wo_cancellation_requests SET status = 'APPROVED', reviewed_by_id = ?, reviewed_at = datetime('now', '-5 hours'), review_notes = ?, updated_at = datetime('now', '-5 hours') WHERE id = ?`)
        .run(user.id, notes || null, pendingReq.id);

      db.prepare(`
        UPDATE work_orders 
        SET status = 'Cancelled', 
            cancellation_status = 'APPROVED',
            cancellation_reason = ?,
            cancellation_requested_by = ?,
            cancellation_requested_at = ?,
            updated_at = datetime('now', '-5 hours') 
        WHERE id = ?
      `).run(pendingReq.reason, pendingReq.requested_by_id, pendingReq.created_at, id);

      const approveDetails = `Cancellation request approved by ${user.name} (${user.role}). Original reason: "${pendingReq.reason}".${notes ? ` Approval note: "${notes}".` : ''}`;
      db.prepare('INSERT INTO wo_history (wo_id, user_id, action, old_status, new_status, details) VALUES (?, ?, ?, ?, ?, ?)')
        .run(id, user.id, 'Cancellation Approved', existing.status, 'Cancelled', approveDetails);

      if (pendingReq.requested_by_id && pendingReq.requested_by_id !== user.id) {
        createNotification({
          department: existing.department || 'PRESERVATION',
          category: 'cancellation',
          severity: 'warning',
          title: `WO #${existing.wo_number} — Cancellation Approved`,
          message: `${user.name} approved your cancellation request for WO #${existing.wo_number}.${notes ? ` Note: "${notes}"` : ''}`,
          link: `/work-orders/${id}`,
          entity_type: 'work_order',
          entity_id: Number(id),
          entity_ref: existing.wo_number,
          actor_id: user.id,
          actor_name: user.name,
          target_roles: '',
          target_user_id: pendingReq.requested_by_id,
        });
      }
      break;
    }

    case 'reinstate': {
      // HOD/Manager/BDO_Manager can reinstate (approve the revive of) a cancelled WO or reject a pending cancel request
      const roleUpper = (user.role || '').toUpperCase();
      const canReinstate = roleUpper === 'SUPER_ADMIN' || roleUpper === 'HOD' || roleUpper === 'MANAGER' || roleUpper === 'BDO_MANAGER';
      if (!canReinstate) {
        return NextResponse.json({ error: 'Only HOD, Manager, or BDO Manager can reinstate a work order.' }, { status: 403 });
      }

      const { reason, target_status } = body;
      const reinstateReason = typeof reason === 'string' ? reason.trim() : '';
      if (!reinstateReason) {
        return NextResponse.json({ error: 'A proper reasoning note is required to reinstate this work order.' }, { status: 400 });
      }

      // If WO is Cancelled, revive it
      if (existing.status === 'Cancelled') {
        let revivedStatus = typeof target_status === 'string' && target_status.trim() ? target_status.trim() : '';
        if (!revivedStatus || revivedStatus === 'Cancelled') {
          const lastCancelHistory = db.prepare(`SELECT current_status FROM wo_cancellation_requests WHERE wo_id = ? AND status = 'APPROVED' ORDER BY id DESC LIMIT 1`).get(id) as any;
          revivedStatus = lastCancelHistory?.current_status || 'Need to Assign';
        }

        db.prepare(`UPDATE work_orders SET status = ?, cancellation_status = NULL, cancellation_reason = NULL, cancellation_requested_by = NULL, cancellation_requested_at = NULL, updated_at = datetime('now', '-5 hours') WHERE id = ?`)
          .run(revivedStatus, id);

        // Mark latest approved request as reinstated
        db.prepare(`UPDATE wo_cancellation_requests SET status = 'REINSTATED', reviewed_by_id = ?, reviewed_at = datetime('now', '-5 hours'), review_notes = ? WHERE wo_id = ? AND status = 'APPROVED' ORDER BY id DESC LIMIT 1`)
          .run(user.id, reinstateReason, id);

        insertCommentWithPpwSync(id, user.id, `[Reinstatement Note]: ${reinstateReason}`, 'general');

        const reinstateDetails = `Work order reinstated from Cancelled to '${revivedStatus}' by ${user.name} (${user.role}). Reason: "${reinstateReason}".`;
        db.prepare('INSERT INTO wo_history (wo_id, user_id, action, old_status, new_status, details) VALUES (?, ?, ?, ?, ?, ?)')
          .run(id, user.id, 'Work Order Reinstated', 'Cancelled', revivedStatus, reinstateDetails);

      } else {
        // Reject pending cancellation request
        const pendingReq = db.prepare(`SELECT * FROM wo_cancellation_requests WHERE wo_id = ? AND status = 'PENDING' ORDER BY id DESC LIMIT 1`).get(id) as any;
        if (!pendingReq) {
          return NextResponse.json({ error: 'No pending cancellation request or cancelled state to reinstate.' }, { status: 400 });
        }

        db.prepare(`UPDATE wo_cancellation_requests SET status = 'REJECTED', reviewed_by_id = ?, reviewed_at = datetime('now', '-5 hours'), review_notes = ?, updated_at = datetime('now', '-5 hours') WHERE id = ?`)
          .run(user.id, reinstateReason, pendingReq.id);

        db.prepare(`UPDATE work_orders SET cancellation_status = NULL, cancellation_reason = NULL, cancellation_requested_by = NULL, cancellation_requested_at = NULL, updated_at = datetime('now', '-5 hours') WHERE id = ?`)
          .run(id);

        const rejectDetails = `Cancellation request rejected by ${user.name} (${user.role}). Reason: "${reinstateReason}".`;
        db.prepare('INSERT INTO wo_history (wo_id, user_id, action, old_status, new_status, details) VALUES (?, ?, ?, ?, ?, ?)')
          .run(id, user.id, 'Cancellation Request Rejected', existing.status, existing.status, rejectDetails);

        if (pendingReq.requested_by_id && pendingReq.requested_by_id !== user.id) {
          createNotification({
            department: existing.department || 'PRESERVATION',
            category: 'cancellation',
            severity: 'info',
            title: `WO #${existing.wo_number} — Cancellation Rejected`,
            message: `${user.name} rejected your cancellation request for WO #${existing.wo_number}: "${reinstateReason}"`,
            link: `/work-orders/${id}`,
            entity_type: 'work_order',
            entity_id: Number(id),
            entity_ref: existing.wo_number,
            actor_id: user.id,
            actor_name: user.name,
            target_roles: '',
            target_user_id: pendingReq.requested_by_id,
          });
        }
      }
      break;
    }

    case 'revive': {
      // Legacy revive — redirects to reinstate logic
      const roleUpper = (user.role || '').toUpperCase();
      const canRevive = roleUpper === 'SUPER_ADMIN' || roleUpper === 'HOD' || roleUpper === 'MANAGER' || roleUpper === 'BDO_MANAGER';
      if (!canRevive) {
        return NextResponse.json({ error: 'Only HOD, Manager, or BDO Manager can reinstate a cancelled work order.' }, { status: 403 });
      }

      if (existing.status !== 'Cancelled') {
        return NextResponse.json({ error: 'Work order is not cancelled.' }, { status: 400 });
      }

      const { reason, note, target_status } = body;
      const revivalReason = typeof reason === 'string' && reason.trim() ? reason.trim() : (typeof note === 'string' ? note.trim() : '');
      if (!revivalReason) {
        return NextResponse.json({ error: 'Proper reasoning note is required to reinstate a cancelled work order.' }, { status: 400 });
      }

      let revivedStatus = typeof target_status === 'string' && target_status.trim() ? target_status.trim() : '';
      if (!revivedStatus || revivedStatus === 'Cancelled') {
        const lastCancelHistory = db.prepare(`SELECT current_status FROM wo_cancellation_requests WHERE wo_id = ? AND status IN ('APPROVED') ORDER BY id DESC LIMIT 1`).get(id) as any;
        if (lastCancelHistory?.current_status) {
          revivedStatus = lastCancelHistory.current_status;
        } else {
          const lastCancelledHistory = db.prepare(`SELECT old_status FROM wo_history WHERE wo_id = ? AND new_status = 'Cancelled' ORDER BY id DESC LIMIT 1`).get(id) as { old_status: string } | undefined;
          revivedStatus = (lastCancelledHistory?.old_status && lastCancelledHistory.old_status !== 'Cancelled') ? lastCancelledHistory.old_status : 'Need to Assign';
        }
      }

      db.prepare(`UPDATE work_orders SET status = ?, cancellation_reason = NULL, cancellation_requested_by = NULL, cancellation_requested_at = NULL, updated_at = datetime('now', '-5 hours') WHERE id = ?`)
        .run(revivedStatus, id);

      insertCommentWithPpwSync(id, user.id, `[Revival Reasoning Note]: ${revivalReason}`, 'general');

      const reviveDetails = `Work order revived from Cancelled to '${revivedStatus}' by ${user.name} (${user.role}). Reasoning: "${revivalReason}".`;
      db.prepare('INSERT INTO wo_history (wo_id, user_id, action, old_status, new_status, details) VALUES (?, ?, ?, ?, ?, ?)')
        .run(id, user.id, 'Revived Work Order', 'Cancelled', revivedStatus, reviveDetails);
      break;
    }

    case 'rd_pipeline_step': {
      const { step } = body;
      if (!step) return NextResponse.json({ error: 'Pipeline step is required' }, { status: 400 });
      let normalizedContractors;
      if (['assign_vendor', 'confirm_resident_schedule'].includes(step) && body.contractors !== undefined) {
        try {
          normalizedContractors = normalizeWoContractors(body.contractors);
        } catch (error) {
          if (error instanceof ContractorValidationError) {
            return NextResponse.json({ error: error.message }, { status: 400 });
          }
          throw error;
        }
      }

      // Guard: do not allow advancing or modifying pipeline steps while a rollback request is pending
      const pendingRevert = db.prepare("SELECT id, current_stage, target_stage FROM rd_stage_revert_requests WHERE wo_id = ? AND status = 'PENDING'").get(id) as { id: number; current_stage: string; target_stage: string } | undefined;
      if (pendingRevert) {
        return NextResponse.json({
          error: `A stage rollback request (to "${pendingRevert.target_stage}") is currently pending HOD/Manager approval. Please wait for approval or cancel the request before modifying stages.`
        }, { status: 400 });
      }

      switch (step) {
        case 'move_stage': {
          const { target_stage } = body;
          db.prepare(`
            UPDATE work_orders 
            SET rd_stage = ?, status = ?, updated_at = datetime('now', '-5 hours')
            WHERE id = ?
          `).run(target_stage, target_stage, id);
          db.prepare('INSERT INTO wo_history (wo_id, user_id, action, old_status, new_status, details) VALUES (?, ?, ?, ?, ?, ?)')
            .run(id, user.id, `Moved to ${target_stage}`, existing.rd_stage || existing.status, target_stage, `Stage updated to ${target_stage} by ${user.name}`);
          break;
        }

        case 'assign_vendor': {
          const { vendor_name, vendor_phone, vendor_got_resident_info } = body;
          const contractors = normalizedContractors;
          
          if (Array.isArray(contractors) && contractors.length > 0) {
            const { setWoContractors } = await import('@/lib/db');
            setWoContractors(Number(id), contractors);
          } else if (vendor_name && vendor_name.trim()) {
            const { setWoContractors } = await import('@/lib/db');
            setWoContractors(Number(id), [{ name: vendor_name.trim(), phone: vendor_phone?.trim() || null }]);
          } else {
            return NextResponse.json({ error: 'At least one contractor name is required' }, { status: 400 });
          }

          const primaryName = (Array.isArray(contractors) && contractors.length > 0)
            ? contractors.map((c: any) => c.name.trim()).join(', ')
            : (vendor_name?.trim() || 'Assigned');

          db.prepare(`
            UPDATE work_orders 
            SET vendor_name = ?, vendor_phone = coalesce(?, vendor_phone), vendor_got_resident_info = ?, rd_stage = 'Assigned', status = 'Assigned', updated_at = datetime('now', '-5 hours')
            WHERE id = ?
          `).run(primaryName, vendor_phone?.trim() || null, vendor_got_resident_info ? 1 : 0, id);
          
          db.prepare('INSERT INTO wo_history (wo_id, user_id, action, old_status, new_status, details) VALUES (?, ?, ?, ?, ?, ?)')
            .run(id, user.id, 'Assigned Trade Contractor(s)', existing.rd_stage || existing.status, 'Assigned', `Trade contractor(s) assigned: ${primaryName} by ${user.name}`);
          break;
        }

        case 'confirm_resident_schedule': {
          const { vendor_name, vendor_phone, vendor_got_resident_info, resident_name, resident_phone, resident_notes, scheduled_date, scheduled_time } = body;
          const contractors = normalizedContractors;
          
          if (Array.isArray(contractors) && contractors.length > 0) {
            const { setWoContractors } = await import('@/lib/db');
            setWoContractors(Number(id), contractors);
          }

          db.prepare(`
            UPDATE work_orders 
            SET vendor_name = coalesce(?, vendor_name),
                vendor_phone = coalesce(?, vendor_phone),
                vendor_got_resident_info = coalesce(?, vendor_got_resident_info),
                resident_name = coalesce(?, resident_name),
                resident_phone = coalesce(?, resident_phone),
                resident_notes = coalesce(?, resident_notes),
                resident_status = 'Confirmed',
                scheduled_date = ?,
                scheduled_time = ?,
                rd_stage = 'Scheduled',
                status = 'Scheduled',
                updated_at = datetime('now', '-5 hours')
            WHERE id = ?
          `).run(
            vendor_name || null,
            vendor_phone || null,
            vendor_got_resident_info !== undefined ? (vendor_got_resident_info ? 1 : 0) : null,
            resident_name?.trim() || null,
            resident_phone?.trim() || null,
            resident_notes?.trim() || null,
            scheduled_date || null,
            scheduled_time || null,
            id
          );

          if (scheduled_date) {
            const { addWoVisitSchedule } = await import('@/lib/db');
            addWoVisitSchedule({
              wo_id: Number(id),
              scheduled_date,
              scheduled_time: scheduled_time || null,
              user_id: user.id,
              user_name: user.name
            });
          }

          db.prepare('INSERT INTO wo_history (wo_id, user_id, action, old_status, new_status, details) VALUES (?, ?, ?, ?, ?, ?)')
            .run(id, user.id, 'Scheduled On-Site Appointment', existing.rd_stage || existing.status, 'Scheduled', `Resident confirmed appointment. Scheduled on ${scheduled_date} at ${scheduled_time} by ${user.name}.${resident_notes ? ` Notes: "${resident_notes.trim()}"` : ''}`);
          break;
        }

        case 'mark_resident_unresponsive': {
          const { contact_note, vendor_name, vendor_phone, vendor_got_resident_info, resident_name, resident_phone } = body;
          db.prepare(`
            UPDATE work_orders 
            SET vendor_name = coalesce(?, vendor_name),
                vendor_phone = coalesce(?, vendor_phone),
                vendor_got_resident_info = coalesce(?, vendor_got_resident_info),
                resident_name = coalesce(?, resident_name),
                resident_phone = coalesce(?, resident_phone),
                resident_status = 'Unresponsive',
                resident_unresponsive_since = coalesce(resident_unresponsive_since, datetime('now', '-5 hours')),
                updated_at = datetime('now', '-5 hours')
            WHERE id = ?
          `).run(
            vendor_name || null,
            vendor_phone || null,
            vendor_got_resident_info !== undefined ? (vendor_got_resident_info ? 1 : 0) : null,
            resident_name || null,
            resident_phone || null,
            id
          );
          if (contact_note && contact_note.trim()) {
            insertCommentWithPpwSync(id, user.id, `[Resident Unresponsive Log]: ${contact_note.trim()}`, 'followup');
          }
          db.prepare('INSERT INTO wo_history (wo_id, user_id, action, old_status, new_status, details) VALUES (?, ?, ?, ?, ?, ?)')
            .run(id, user.id, 'Resident Flagged Unresponsive', existing.status, existing.status, `Resident unresponsive. Sitting idle awaiting communication response.${contact_note ? ` Note: "${contact_note}"` : ''}`);
          break;
        }

        case 'vendor_at_property': {
          db.prepare(`
            UPDATE work_orders 
            SET vendor_at_property = 1,
                vendor_arrived_at = datetime('now', '-5 hours'),
                rd_stage = 'In progress',
                status = 'In progress',
                updated_at = datetime('now', '-5 hours')
            WHERE id = ?
          `).run(id);
          db.prepare('INSERT INTO wo_history (wo_id, user_id, action, old_status, new_status, details) VALUES (?, ?, ?, ?, ?, ?)')
            .run(id, user.id, 'Vendor Arrived on Site', existing.rd_stage || existing.status, 'In progress', `CRO verified vendor arrival at property. Work in progress.`);
          break;
        }

        case 'qc_done': {
          const { photos_count, photos_notes, qc_notes } = body;
          db.prepare(`
            UPDATE work_orders 
            SET photos_uploaded = 1,
                photos_count = coalesce(?, photos_count),
                photos_notes = coalesce(?, photos_notes),
                qc_done = 1,
                qc_done_at = datetime('now', '-5 hours'),
                qc_notes = ?,
                work_completed_at = datetime('now', '-5 hours'),
                rd_stage = 'RFO',
                status = 'RFO',
                rfo_date = date('now', '-5 hours'),
                updated_at = datetime('now', '-5 hours')
            WHERE id = ?
          `).run(photos_count || null, photos_notes || null, qc_notes || null, id);
          db.prepare('INSERT INTO wo_history (wo_id, user_id, action, old_status, new_status, details) VALUES (?, ?, ?, ?, ?, ?)')
            .run(id, user.id, 'QC Completed (Moved to RFO)', existing.rd_stage || existing.status, 'RFO', `Quality Control verified by ${user.name}. Work completed; work order moved to RFO. Turnaround clock started.`);
          break;
        }

        case 'submit_and_close': {
          const { invoice_amount, client_invoice_amount, invoice_notes } = body;
          const rawInvoiced = (client_invoice_amount !== null && client_invoice_amount !== undefined && client_invoice_amount !== '')
            ? client_invoice_amount
            : invoice_amount;
          const invoicedAmt = (rawInvoiced !== null && rawInvoiced !== undefined && rawInvoiced !== '')
            ? Number(rawInvoiced)
            : (existing.client_invoice_amount ?? existing.invoice_amount);
          const approvalAmt = existing.invoice_amount != null ? existing.invoice_amount : invoicedAmt;
          db.prepare(`
            UPDATE work_orders 
            SET invoice_amount = ?,
                client_invoice_amount = ?,
                invoice_notes = ?,
                submitted_at = datetime('now', '-5 hours'),
                rd_stage = 'Closed',
                status = 'Closed',
                updated_at = datetime('now', '-5 hours')
            WHERE id = ?
          `).run(approvalAmt, invoicedAmt, invoice_notes || null, id);
          db.prepare('INSERT INTO wo_history (wo_id, user_id, action, old_status, new_status, details) VALUES (?, ?, ?, ?, ?, ?)')
            .run(id, user.id, 'Work Submitted & Closed', existing.rd_stage || existing.status, 'Closed', `Invoiced Amount to Client ($${invoicedAmt != null ? invoicedAmt.toFixed(2) : '0.00'}${approvalAmt != null ? `, Approval Amount: $${Number(approvalAmt).toFixed(2)}` : ''}) submitted by ${user.name}. Work order completed and Closed.`);
          break;
        }

        default:
          return NextResponse.json({ error: `Unknown pipeline step: ${step}` }, { status: 400 });
      }
      break;
    }

    case 'update_rd_client_invoice': {
      if (!isRdWo) {
        return NextResponse.json({ error: 'This action is only available for Residential Development work orders.' }, { status: 400 });
      }
      if (!isHodOrManager) {
        return NextResponse.json({ error: 'Forbidden: Only HOD and Manager can directly change Invoiced Amount to Client.' }, { status: 403 });
      }
      const { parseFinancialAmount, FinancialEditError } = await import('@/lib/rdFinancialEdits');
      let parsedAmount: number;
      try {
        parsedAmount = parseFinancialAmount(body.client_invoice_amount);
      } catch (err) {
        if (err instanceof FinancialEditError) {
          return NextResponse.json({ error: err.message }, { status: err.status });
        }
        throw err;
      }
      const cleanReason = typeof body.reason === 'string' ? body.reason.trim() : '';
      const oldFmt = existing.client_invoice_amount != null ? `$${Number(existing.client_invoice_amount).toFixed(2)}` : 'Not set';
      const newFmt = `$${parsedAmount.toFixed(2)}`;
      db.prepare(`
        UPDATE work_orders
        SET client_invoice_amount = ?,
            updated_at = datetime('now', '-5 hours')
        WHERE id = ?
      `).run(parsedAmount, id);
      db.prepare('INSERT INTO wo_history (wo_id, user_id, action, old_status, new_status, details) VALUES (?, ?, ?, ?, ?, ?)')
        .run(
          id,
          user.id,
          'Updated Invoiced Amount to Client',
          existing.status,
          existing.status,
          `Invoiced Amount to Client changed from ${oldFmt} to ${newFmt} by ${user.name} (${user.role}).${cleanReason ? ` Reason: "${cleanReason}".` : ''}`
        );
      break;
    }

    case 'rd_request_stage_revert': {
      const { target_stage, reason, direct_approve } = body;
      if (!reason || !reason.trim() || reason.trim().length < 5) {
        return NextResponse.json({ error: 'Please provide a clear explanation (at least 5 characters) for moving back to the previous stage.' }, { status: 400 });
      }

      const stageList = ['Imported', 'Assigned', 'Scheduled', 'In progress', 'RFO', 'Closed'];
      const currentStage = existing.rd_stage || existing.status || 'Imported';
      const currentIdx = stageList.findIndex(s => s.toLowerCase() === currentStage.toLowerCase());
      const targetIdx = stageList.findIndex(s => s.toLowerCase() === (target_stage || '').toLowerCase());

      if (currentIdx <= 0) {
        return NextResponse.json({ error: 'Cannot revert from the initial Imported stage.' }, { status: 400 });
      }
      if (targetIdx === -1 || targetIdx >= currentIdx) {
        return NextResponse.json({ error: 'Target stage must be a stage prior to the current stage.' }, { status: 400 });
      }

      const canonicalTarget = stageList[targetIdx];

      // Check if a request is already pending
      const activePending = db.prepare("SELECT id FROM rd_stage_revert_requests WHERE wo_id = ? AND status = 'PENDING'").get(id) as { id: number } | undefined;
      if (activePending) {
        return NextResponse.json({ error: 'A stage rollback request is already pending HOD/Manager approval for this work order.' }, { status: 400 });
      }

      // If user is HOD/Manager and selected direct_approve, approve immediately
      if (isHodOrManager && direct_approve) {
        db.prepare(`
          INSERT INTO rd_stage_revert_requests (wo_id, requested_by_id, current_stage, target_stage, reason, status, reviewed_by_id, reviewed_at, review_notes)
          VALUES (?, ?, ?, ?, ?, 'APPROVED', ?, datetime('now', '-5 hours'), 'Direct manager revert')
        `).run(id, user.id, currentStage, canonicalTarget, reason.trim(), user.id);

        db.prepare(`
          UPDATE work_orders 
          SET rd_stage = ?, status = ?, updated_at = datetime('now', '-5 hours')
          WHERE id = ?
        `).run(canonicalTarget, canonicalTarget, id);

        resetRdMilestones(db, id, canonicalTarget);

        db.prepare('INSERT INTO wo_history (wo_id, user_id, action, old_status, new_status, details) VALUES (?, ?, ?, ?, ?, ?)')
          .run(id, user.id, `Stage Reverted: ${currentStage} ➔ ${canonicalTarget}`, currentStage, canonicalTarget, `Stage reverted to ${canonicalTarget} directly by ${user.name} (${user.role}). Reason: "${reason.trim()}"`);

        insertCommentWithPpwSync(id, user.id, `↩️ [Stage Rollback]: Stage reverted from ${currentStage} to ${canonicalTarget} by ${user.name}. Reason: "${reason.trim()}"`, 'general');

        return NextResponse.json({ success: true, message: `Stage reverted to ${canonicalTarget} successfully.` });
      }

      // Otherwise, submit for approval from HOD and Manager
      db.prepare(`
        INSERT INTO rd_stage_revert_requests (wo_id, requested_by_id, current_stage, target_stage, reason, status)
        VALUES (?, ?, ?, ?, ?, 'PENDING')
      `).run(id, user.id, currentStage, canonicalTarget, reason.trim());

      db.prepare('INSERT INTO wo_history (wo_id, user_id, action, old_status, new_status, details) VALUES (?, ?, ?, ?, ?, ?)')
        .run(id, user.id, `Stage Revert Requested`, currentStage, currentStage, `Employee ${user.name} requested to move stage back from ${currentStage} to ${canonicalTarget}. Reason: "${reason.trim()}". Submitted for approval from HOD and Manager.`);

      insertCommentWithPpwSync(id, user.id, `⏳ [Stage Rollback Requested]: Requested revert from "${currentStage}" to "${canonicalTarget}". Explanation: "${reason.trim()}". Awaiting approval from HOD & Manager.`, 'general');

      return NextResponse.json({ success: true, message: 'Stage revert request submitted for HOD and Manager approval.' });
    }

    case 'rd_approve_stage_revert': {
      if (!isHodOrManager) {
        return NextResponse.json({ error: 'Only HOD or Manager can approve stage revert requests.' }, { status: 403 });
      }

      const { request_id, review_notes } = body;
      const revertReq = (request_id
        ? db.prepare('SELECT * FROM rd_stage_revert_requests WHERE id = ?').get(request_id)
        : db.prepare("SELECT * FROM rd_stage_revert_requests WHERE wo_id = ? AND status = 'PENDING' ORDER BY id DESC LIMIT 1").get(id)) as any;

      if (!revertReq || revertReq.status !== 'PENDING') {
        return NextResponse.json({ error: 'No pending stage revert request found to approve.' }, { status: 404 });
      }

      db.prepare(`
        UPDATE rd_stage_revert_requests 
        SET status = 'APPROVED', reviewed_by_id = ?, reviewed_at = datetime('now', '-5 hours'), review_notes = ?, updated_at = datetime('now', '-5 hours')
        WHERE id = ?
      `).run(user.id, review_notes?.trim() || null, revertReq.id);

      db.prepare(`
        UPDATE work_orders 
        SET rd_stage = ?, status = ?, updated_at = datetime('now', '-5 hours')
        WHERE id = ?
      `).run(revertReq.target_stage, revertReq.target_stage, id);

      resetRdMilestones(db, id, revertReq.target_stage);

      const noteStr = review_notes?.trim() ? ` Approver Note: "${review_notes.trim()}".` : '';
      db.prepare('INSERT INTO wo_history (wo_id, user_id, action, old_status, new_status, details) VALUES (?, ?, ?, ?, ?, ?)')
        .run(id, user.id, `Stage Revert Approved`, existing.rd_stage || existing.status, revertReq.target_stage, `Revert from ${revertReq.current_stage} to ${revertReq.target_stage} approved by ${user.name} (${user.role}). Employee Reason: "${revertReq.reason}".${noteStr}`);

      insertCommentWithPpwSync(id, user.id, `✅ [Stage Rollback Approved]: Reverted to ${revertReq.target_stage} by ${user.name} (${user.role}). Original employee explanation: "${revertReq.reason}".${noteStr}`, 'general');

      if (revertReq.requested_by_id && revertReq.requested_by_id !== user.id) {
        createNotification({
          department: existing.department || 'RESIDENTIAL_DEVELOPMENT',
          category: 'revert',
          severity: 'success',
          title: `WO #${existing.wo_number} — Stage Revert Approved`,
          message: `${user.name} approved your request to revert WO #${existing.wo_number} to ${revertReq.target_stage}.${noteStr}`,
          link: `/work-orders/${id}`,
          entity_type: 'work_order',
          entity_id: Number(id),
          entity_ref: existing.wo_number,
          actor_id: user.id,
          actor_name: user.name,
          target_roles: '',
          target_user_id: revertReq.requested_by_id,
        });
      }

      return NextResponse.json({ success: true, message: `Stage revert to ${revertReq.target_stage} approved successfully.` });
    }

    case 'rd_reject_stage_revert': {
      if (!isHodOrManager) {
        return NextResponse.json({ error: 'Only HOD or Manager can reject stage revert requests.' }, { status: 403 });
      }

      const { request_id, review_notes } = body;
      const revertReq = (request_id
        ? db.prepare('SELECT * FROM rd_stage_revert_requests WHERE id = ?').get(request_id)
        : db.prepare("SELECT * FROM rd_stage_revert_requests WHERE wo_id = ? AND status = 'PENDING' ORDER BY id DESC LIMIT 1").get(id)) as any;

      if (!revertReq || revertReq.status !== 'PENDING') {
        return NextResponse.json({ error: 'No pending stage revert request found to reject.' }, { status: 404 });
      }

      db.prepare(`
        UPDATE rd_stage_revert_requests 
        SET status = 'REJECTED', reviewed_by_id = ?, reviewed_at = datetime('now', '-5 hours'), review_notes = ?, updated_at = datetime('now', '-5 hours')
        WHERE id = ?
      `).run(user.id, review_notes?.trim() || null, revertReq.id);

      const noteStr = review_notes?.trim() ? ` Rejection Reason: "${review_notes.trim()}".` : '';
      db.prepare('INSERT INTO wo_history (wo_id, user_id, action, old_status, new_status, details) VALUES (?, ?, ?, ?, ?, ?)')
        .run(id, user.id, `Stage Revert Rejected`, existing.rd_stage || existing.status, existing.rd_stage || existing.status, `Rollback request to ${revertReq.target_stage} rejected by ${user.name} (${user.role}). Employee Reason was: "${revertReq.reason}".${noteStr}`);

      insertCommentWithPpwSync(id, user.id, `❌ [Stage Rollback Rejected]: Revert request to ${revertReq.target_stage} rejected by ${user.name} (${user.role}).${noteStr}`, 'general');

      if (revertReq.requested_by_id && revertReq.requested_by_id !== user.id) {
        createNotification({
          department: existing.department || 'RESIDENTIAL_DEVELOPMENT',
          category: 'revert',
          severity: 'warning',
          title: `WO #${existing.wo_number} — Stage Revert Rejected`,
          message: `${user.name} rejected your request to revert WO #${existing.wo_number} to ${revertReq.target_stage}.${noteStr}`,
          link: `/work-orders/${id}`,
          entity_type: 'work_order',
          entity_id: Number(id),
          entity_ref: existing.wo_number,
          actor_id: user.id,
          actor_name: user.name,
          target_roles: '',
          target_user_id: revertReq.requested_by_id,
        });
      }

      return NextResponse.json({ success: true, message: 'Stage revert request rejected.' });
    }

    case 'rd_cancel_stage_revert': {
      const { request_id } = body;
      const revertReq = (request_id
        ? db.prepare('SELECT * FROM rd_stage_revert_requests WHERE id = ?').get(request_id)
        : db.prepare("SELECT * FROM rd_stage_revert_requests WHERE wo_id = ? AND status = 'PENDING' ORDER BY id DESC LIMIT 1").get(id)) as any;

      if (!revertReq || revertReq.status !== 'PENDING') {
        return NextResponse.json({ error: 'No pending stage revert request found to cancel.' }, { status: 404 });
      }

      if (revertReq.requested_by_id !== user.id && !isHodOrManager) {
        return NextResponse.json({ error: 'You do not have permission to cancel this request.' }, { status: 403 });
      }

      db.prepare(`
        UPDATE rd_stage_revert_requests 
        SET status = 'CANCELLED', updated_at = datetime('now', '-5 hours')
        WHERE id = ?
      `).run(revertReq.id);

      db.prepare('INSERT INTO wo_history (wo_id, user_id, action, old_status, new_status, details) VALUES (?, ?, ?, ?, ?, ?)')
        .run(id, user.id, `Stage Revert Cancelled`, existing.rd_stage || existing.status, existing.rd_stage || existing.status, `Rollback request to ${revertReq.target_stage} cancelled by ${user.name}.`);

      insertCommentWithPpwSync(id, user.id, `🚫 [Stage Rollback Cancelled]: Request to revert to ${revertReq.target_stage} was cancelled by ${user.name}.`, 'general');

      return NextResponse.json({ success: true, message: 'Stage revert request cancelled.' });
    }
      return NextResponse.json({ error: 'Invalid action' }, { status: 400 });
  }

    return NextResponse.json({ success: true });
  } catch (err: any) {
    console.error('Error in PUT /api/work-orders/[id]:', err);
    return NextResponse.json({ error: err.message || 'Server error processing request' }, { status: 500 });
  }
}

export async function POST(request: NextRequest, context: RouteContext) {
  return PUT(request, context);
}

