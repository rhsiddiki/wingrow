import { insertWoCommentWithPpwSync } from '@/lib/ppwAutomationService';
import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser, isAdmin } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { createNotification } from '@/lib/notifications';

export async function GET(req: NextRequest) {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const statusParam = searchParams.get('status') || 'PENDING';
  const departmentParam = searchParams.get('department');

  const db = getDb();
  const isHodOrManager = isAdmin(user.role);

  let query = `
    SELECT 
      wcr.id as request_id,
      wcr.wo_id,
      wcr.current_status as original_status,
      wcr.reason as cancellation_reason,
      wcr.status as request_status,
      wcr.review_notes,
      wcr.reviewed_at,
      wcr.created_at as request_created_at,
      wcr.updated_at as request_updated_at,
      u_req.name as requested_by_name,
      u_req.email as requested_by_email,
      u_req.role as requested_by_role,
      u_rev.name as reviewed_by_name,
      wo.wo_number,
      wo.address,
      wo.priority,
      wo.status as current_status,
      wo.cancellation_status,
      wo.department,
      wo.due_date,
      wo.work_type,
      wo.invoice_amount,
      c.name as client_name,
      l.name as llc_name,
      bdo.name as bdo_name
    FROM wo_cancellation_requests wcr
    JOIN work_orders wo ON wcr.wo_id = wo.id
    JOIN users u_req ON wcr.requested_by_id = u_req.id
    LEFT JOIN users u_rev ON wcr.reviewed_by_id = u_rev.id
    LEFT JOIN clients c ON wo.client_id = c.id
    LEFT JOIN llcs l ON wo.llc_id = l.id
    LEFT JOIN users bdo ON wo.assigned_bdo_id = bdo.id
    WHERE 1=1
  `;
  const params: any[] = [];

  if (statusParam && statusParam.toUpperCase() !== 'ALL') {
    query += ` AND wcr.status = ?`;
    params.push(statusParam.toUpperCase());
  }

  // Department filter
  const targetDept = user.role === 'SUPER_ADMIN' || user.department === 'ALL'
    ? (departmentParam && departmentParam !== 'ALL' ? departmentParam : null)
    : user.department;

  if (targetDept) {
    query += ` AND (wo.department = ? OR (wo.department IS NULL AND ? = 'PRESERVATION'))`;
    params.push(targetDept, targetDept);
  }

  // Non-manager CRO filtering
  if (!isHodOrManager) {
    if (user.role === 'CRO') {
      if (targetDept === 'PRESERVATION') {
        query += ` AND (
          wcr.requested_by_id = ?
          OR wo.llc_id IN (
            SELECT llc_id FROM llc_cro_assignments WHERE cro_id = ?
            UNION
            SELECT l.id FROM llcs l JOIN cro_team_members ctm ON l.team_id = ctm.team_id WHERE ctm.cro_id = ?
          )
        )`;
        params.push(user.id, user.id, user.id);
      } else {
        query += ` AND (
          wcr.requested_by_id = ?
          OR wo.assigned_team_id IN (SELECT team_id FROM cro_team_members WHERE cro_id = ?)
          OR wo.llc_id IN (SELECT id FROM llcs WHERE team_id IN (SELECT team_id FROM cro_team_members WHERE cro_id = ?))
          OR wo.assigned_cro_id = ?
          OR wo.id IN (SELECT wo_id FROM wo_cro_assignments WHERE cro_id = ?)
          OR wo.llc_id IN (SELECT llc_id FROM llc_cro_assignments WHERE cro_id = ?)
        )`;
        params.push(user.id, user.id, user.id, user.id, user.id, user.id);
      }
    } else {
      query += ` AND wcr.requested_by_id = ?`;
      params.push(user.id);
    }
  }

  query += ` ORDER BY wcr.created_at DESC LIMIT 200`;

  try {
    const requests = db.prepare(query).all(...params);
    const pendingCount = (db.prepare(`
      SELECT COUNT(*) as count 
      FROM wo_cancellation_requests wcr 
      JOIN work_orders wo ON wcr.wo_id = wo.id
      WHERE wcr.status = 'PENDING' ${targetDept ? 'AND (wo.department = ? OR (wo.department IS NULL AND ? = "PRESERVATION"))' : ''}
    `).get(...(targetDept ? [targetDept, targetDept] : [])) as { count: number }).count;

    return NextResponse.json({ requests, total: requests.length, pendingCount });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  // Only HOD, Manager, BDO Manager, Super Admin can approve or reject
  if (!isAdmin(user.role)) {
    return NextResponse.json({ error: 'Forbidden: Only HOD, Manager, or BDO Manager can review cancellation requests' }, { status: 403 });
  }

  const db = getDb();
  try {
    const body = await req.json();
    const { action, requestId, reviewNotes } = body;

    if (!requestId) {
      return NextResponse.json({ error: 'requestId is required' }, { status: 400 });
    }

    const pendingReq = db.prepare(`
      SELECT wcr.*, wo.wo_number, wo.status as wo_current_status, wo.department
      FROM wo_cancellation_requests wcr
      JOIN work_orders wo ON wcr.wo_id = wo.id
      WHERE wcr.id = ?
    `).get(Number(requestId)) as any;

    if (!pendingReq) {
      return NextResponse.json({ error: 'Cancellation request not found' }, { status: 404 });
    }

    if (pendingReq.status !== 'PENDING') {
      return NextResponse.json({ error: `This request has already been ${pendingReq.status.toLowerCase()}` }, { status: 400 });
    }

    const notes = typeof reviewNotes === 'string' ? reviewNotes.trim() : '';

    if (action === 'approve') {
      // Approve cancellation: mark WO as Cancelled
      db.prepare(`
        UPDATE wo_cancellation_requests 
        SET status = 'APPROVED', reviewed_by_id = ?, reviewed_at = datetime('now'), review_notes = ?, updated_at = datetime('now')
        WHERE id = ?
      `).run(user.id, notes || null, pendingReq.id);

      db.prepare(`
        UPDATE work_orders 
        SET status = 'Cancelled', 
            cancellation_status = 'APPROVED',
            cancellation_reason = ?,
            cancellation_requested_by = ?,
            cancellation_requested_at = ?,
            updated_at = datetime('now') 
        WHERE id = ?
      `).run(pendingReq.reason, pendingReq.requested_by_id, pendingReq.created_at, pendingReq.wo_id);

      const approveDetails = `Cancellation request #${pendingReq.id} approved by ${user.name} (${user.role}). Original reason: "${pendingReq.reason}".${notes ? ` Approval note: "${notes}".` : ''}`;
      
      db.prepare('INSERT INTO wo_history (wo_id, user_id, action, old_status, new_status, details) VALUES (?, ?, ?, ?, ?, ?)')
        .run(pendingReq.wo_id, user.id, 'Cancellation Approved', pendingReq.wo_current_status, 'Cancelled', approveDetails);

      if (notes) {
        insertWoCommentWithPpwSync(db, {
          woId: pendingReq.wo_id,
          userId: user.id,
          comment: `[Cancellation Approval Note]: ${notes}`,
          type: 'general',
        });
      }

      if (pendingReq.requested_by_id && pendingReq.requested_by_id !== user.id) {
        createNotification({
          department: pendingReq.department || 'PRESERVATION',
          category: 'cancellation',
          severity: 'warning',
          title: `WO #${pendingReq.wo_number} — Cancellation Approved`,
          message: `${user.name} approved your cancellation request for WO #${pendingReq.wo_number}.${notes ? ` Note: "${notes}"` : ''}`,
          link: `/work-orders/${pendingReq.wo_id}`,
          entity_type: 'work_order',
          entity_id: pendingReq.wo_id,
          entity_ref: pendingReq.wo_number,
          actor_id: user.id,
          actor_name: user.name,
          target_roles: '',
          target_user_id: pendingReq.requested_by_id,
        });
      }

      return NextResponse.json({ success: true, message: `Work Order ${pendingReq.wo_number} cancellation approved successfully` });

    } else if (action === 'reject') {
      if (!notes) {
        return NextResponse.json({ error: 'Please provide a reason or note explaining why the cancellation request is rejected' }, { status: 400 });
      }

      // Reject cancellation: keep WO in current status, clear pending cancellation flag
      db.prepare(`
        UPDATE wo_cancellation_requests 
        SET status = 'REJECTED', reviewed_by_id = ?, reviewed_at = datetime('now'), review_notes = ?, updated_at = datetime('now')
        WHERE id = ?
      `).run(user.id, notes, pendingReq.id);

      db.prepare(`
        UPDATE work_orders 
        SET cancellation_status = NULL, 
            cancellation_reason = NULL, 
            cancellation_requested_by = NULL, 
            cancellation_requested_at = NULL, 
            updated_at = datetime('now') 
        WHERE id = ?
      `).run(pendingReq.wo_id);

      const rejectDetails = `Cancellation request #${pendingReq.id} rejected by ${user.name} (${user.role}). Reason: "${notes}". WO remains in '${pendingReq.wo_current_status}'.`;
      
      db.prepare('INSERT INTO wo_history (wo_id, user_id, action, old_status, new_status, details) VALUES (?, ?, ?, ?, ?, ?)')
        .run(pendingReq.wo_id, user.id, 'Cancellation Request Rejected', pendingReq.wo_current_status, pendingReq.wo_current_status, rejectDetails);

      insertWoCommentWithPpwSync(db, {
        woId: pendingReq.wo_id,
        userId: user.id,
        comment: `[Cancellation Rejected by Management]: ${notes}`,
        type: 'general',
      });

      if (pendingReq.requested_by_id && pendingReq.requested_by_id !== user.id) {
        createNotification({
          department: pendingReq.department || 'PRESERVATION',
          category: 'cancellation',
          severity: 'info',
          title: `WO #${pendingReq.wo_number} — Cancellation Rejected`,
          message: `${user.name} rejected your cancellation request for WO #${pendingReq.wo_number}: "${notes}"`,
          link: `/work-orders/${pendingReq.wo_id}`,
          entity_type: 'work_order',
          entity_id: pendingReq.wo_id,
          entity_ref: pendingReq.wo_number,
          actor_id: user.id,
          actor_name: user.name,
          target_roles: '',
          target_user_id: pendingReq.requested_by_id,
        });
      }

      return NextResponse.json({ success: true, message: `Work Order ${pendingReq.wo_number} cancellation request rejected. Order remains in ${pendingReq.wo_current_status}.` });

    } else {
      return NextResponse.json({ error: 'Invalid action. Must be "approve" or "reject"' }, { status: 400 });
    }

  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
