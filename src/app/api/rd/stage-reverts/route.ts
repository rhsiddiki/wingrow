import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser, isAdmin } from '@/lib/auth';
import { getDb, getAllPendingStageReverts, getAllStageReverts } from '@/lib/db';
import { createNotification } from '@/lib/notifications';
import { insertWoCommentWithPpwSync } from '@/lib/ppwAutomationService';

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

export async function GET(request: NextRequest) {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  // Non-super-admins should belong to RD or have access
  if (user.role !== 'SUPER_ADMIN' && user.department !== 'RESIDENTIAL_DEVELOPMENT' && user.department !== 'ALL') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const statusParam = searchParams.get('status') || 'pending';
  const isHodOrManager = user.role === 'SUPER_ADMIN' || user.role === 'HOD' || user.role === 'MANAGER' || user.role === 'BDO_MANAGER';
  const croFilterId = isHodOrManager ? null : user.id;

  if (statusParam === 'pending') {
    const requests = getAllPendingStageReverts(croFilterId);
    return NextResponse.json({ requests, count: requests.length });
  }

  const requests = getAllStageReverts(statusParam.toUpperCase(), 50, croFilterId);
  return NextResponse.json({ requests, count: requests.length });
}

export async function POST(request: NextRequest) {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const db = getDb();
  const body = await request.json();
  const { action } = body;
  const isHodOrManager = isAdmin(user.role);

  switch (action) {
    case 'approve': {
      if (!isHodOrManager) {
        return NextResponse.json({ error: 'Only HOD or Manager can approve stage revert requests' }, { status: 403 });
      }

      const { request_id, review_notes } = body;
      if (!request_id) {
        return NextResponse.json({ error: 'Request ID is required' }, { status: 400 });
      }

      const req = db.prepare('SELECT * FROM rd_stage_revert_requests WHERE id = ?').get(request_id) as any;
      if (!req || req.status !== 'PENDING') {
        return NextResponse.json({ error: 'Request not found or not pending' }, { status: 404 });
      }

      const wo = db.prepare('SELECT * FROM work_orders WHERE id = ?').get(req.wo_id) as any;
      if (!wo) {
        return NextResponse.json({ error: 'Associated work order not found' }, { status: 404 });
      }

      db.prepare(`
        UPDATE rd_stage_revert_requests 
        SET status = 'APPROVED', reviewed_by_id = ?, reviewed_at = datetime('now', '-5 hours'), review_notes = ?, updated_at = datetime('now', '-5 hours')
        WHERE id = ?
      `).run(user.id, review_notes?.trim() || null, req.id);

      db.prepare(`
        UPDATE work_orders 
        SET rd_stage = ?, status = ?, updated_at = datetime('now', '-5 hours')
        WHERE id = ?
      `).run(req.target_stage, req.target_stage, wo.id);

      resetRdMilestones(db, wo.id, req.target_stage);

      const noteStr = review_notes?.trim() ? ` Approver Note: "${review_notes.trim()}".` : '';
      db.prepare('INSERT INTO wo_history (wo_id, user_id, action, old_status, new_status, details) VALUES (?, ?, ?, ?, ?, ?)')
        .run(wo.id, user.id, `Stage Revert Approved`, wo.rd_stage || wo.status, req.target_stage, `Revert to ${req.target_stage} approved by ${user.name} (${user.role}). Employee Reason: "${req.reason}".${noteStr}`);

      insertWoCommentWithPpwSync(db, {
        woId: wo.id,
        userId: user.id,
        comment: `✅ [Stage Rollback Approved]: Reverted to ${req.target_stage} by ${user.name} (${user.role}). Original employee explanation: "${req.reason}".${noteStr}`,
        type: 'general',
      });

      if (req.requested_by_id && req.requested_by_id !== user.id) {
        createNotification({
          department: wo.department || 'RESIDENTIAL_DEVELOPMENT',
          category: 'revert',
          severity: 'success',
          title: `WO #${wo.wo_number} — Stage Revert Approved`,
          message: `${user.name} approved your request to revert WO #${wo.wo_number} to ${req.target_stage}.${noteStr}`,
          link: `/work-orders/${wo.id}`,
          entity_type: 'work_order',
          entity_id: wo.id,
          entity_ref: wo.wo_number,
          actor_id: user.id,
          actor_name: user.name,
          target_roles: '',
          target_user_id: req.requested_by_id,
        });
      }

      return NextResponse.json({ success: true, message: `Stage revert to ${req.target_stage} approved.` });
    }

    case 'reject': {
      if (!isHodOrManager) {
        return NextResponse.json({ error: 'Only HOD or Manager can reject stage revert requests' }, { status: 403 });
      }

      const { request_id, review_notes } = body;
      if (!request_id) {
        return NextResponse.json({ error: 'Request ID is required' }, { status: 400 });
      }

      const req = db.prepare('SELECT * FROM rd_stage_revert_requests WHERE id = ?').get(request_id) as any;
      if (!req || req.status !== 'PENDING') {
        return NextResponse.json({ error: 'Request not found or not pending' }, { status: 404 });
      }

      const wo = db.prepare('SELECT * FROM work_orders WHERE id = ?').get(req.wo_id) as any;

      db.prepare(`
        UPDATE rd_stage_revert_requests 
        SET status = 'REJECTED', reviewed_by_id = ?, reviewed_at = datetime('now', '-5 hours'), review_notes = ?, updated_at = datetime('now', '-5 hours')
        WHERE id = ?
      `).run(user.id, review_notes?.trim() || null, req.id);

      const noteStr = review_notes?.trim() ? ` Rejection Reason: "${review_notes.trim()}".` : '';
      if (wo) {
        db.prepare('INSERT INTO wo_history (wo_id, user_id, action, old_status, new_status, details) VALUES (?, ?, ?, ?, ?, ?)')
          .run(wo.id, user.id, `Stage Revert Rejected`, wo.rd_stage || wo.status, wo.rd_stage || wo.status, `Rollback request to ${req.target_stage} rejected by ${user.name} (${user.role}). Employee Reason was: "${req.reason}".${noteStr}`);

        insertWoCommentWithPpwSync(db, {
          woId: wo.id,
          userId: user.id,
          comment: `❌ [Stage Rollback Rejected]: Revert request to ${req.target_stage} rejected by ${user.name} (${user.role}).${noteStr}`,
          type: 'general',
        });

        if (req.requested_by_id && req.requested_by_id !== user.id) {
          createNotification({
            department: wo.department || 'RESIDENTIAL_DEVELOPMENT',
            category: 'revert',
            severity: 'warning',
            title: `WO #${wo.wo_number} — Stage Revert Rejected`,
            message: `${user.name} rejected your request to revert WO #${wo.wo_number} to ${req.target_stage}.${noteStr}`,
            link: `/work-orders/${wo.id}`,
            entity_type: 'work_order',
            entity_id: wo.id,
            entity_ref: wo.wo_number,
            actor_id: user.id,
            actor_name: user.name,
            target_roles: '',
            target_user_id: req.requested_by_id,
          });
        }
      }

      return NextResponse.json({ success: true, message: 'Stage revert request rejected.' });
    }

    default:
      return NextResponse.json({ error: 'Invalid action' }, { status: 400 });
  }
}
