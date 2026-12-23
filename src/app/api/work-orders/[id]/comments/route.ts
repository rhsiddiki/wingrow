import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { isPpwAutomationEnabledForWo, triggerPpwQueueProcessing } from '@/lib/ppwAutomationService';

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: NextRequest, context: RouteContext) {
  const user = await getAuthUser(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { id } = await context.params;
  const db = getDb();
  const body = await request.json();

  const wo = db.prepare('SELECT * FROM work_orders WHERE id = ?').get(id) as { id: number; llc_id: number | null; assigned_bdo_id: number | null; assigned_cro_id: number | null; status: string; issue_type: string | null; department?: string } | undefined;
  if (!wo) return NextResponse.json({ error: 'Work order not found' }, { status: 404 });

  if (user.role !== 'SUPER_ADMIN') {
    const userDept = user.department || 'PRESERVATION';
    const woDept = wo.department || 'PRESERVATION';
    if (woDept !== userDept) {
      return NextResponse.json({ error: 'Forbidden: Work order belongs to another department' }, { status: 403 });
    }
  }

  if (wo.status === 'Cancelled') {
    return NextResponse.json({ error: 'This work order is cancelled and cannot be edited or commented on.' }, { status: 400 });
  }

  const isRdWo = wo.department === 'RESIDENTIAL_DEVELOPMENT';

  // Access check: HOD and Manager can access and comment on everything
  const isHodOrManager = user.role === 'SUPER_ADMIN' || user.role === 'HOD' || user.role === 'MANAGER' || user.role === 'BDO_MANAGER';

  // Nothing can be edited or commented on once WO is in Closed state except HOD and Manager
  if ((wo.status === 'Paid & Closed' || wo.status === 'Closed') && !isHodOrManager) {
    return NextResponse.json({ error: 'Work order is Closed. Only HOD and Manager can comment or make changes.' }, { status: 400 });
  }

  if (!isHodOrManager) {
    if (user.role === 'BDO' && wo.assigned_bdo_id !== user.id) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    // CRO can comment on work orders assigned or created to their LLC, or directly assigned
    const isPreservation = !wo.department || wo.department === 'PRESERVATION';
    const isCroAssigned = user.role === 'CRO' && (
      isPreservation
        ? (wo.llc_id ? Boolean(db.prepare(`
            SELECT 1 FROM llc_cro_assignments WHERE llc_id = ? AND cro_id = ?
            UNION
            SELECT 1 FROM cro_team_members ctm JOIN llcs l ON l.team_id = ctm.team_id WHERE l.id = ? AND ctm.cro_id = ?
          `).get(wo.llc_id, user.id, wo.llc_id, user.id)) : false)
        : (
            wo.assigned_cro_id === user.id ||
            Boolean(db.prepare('SELECT 1 FROM wo_cro_assignments WHERE wo_id = ? AND cro_id = ?').get(wo.id, user.id)) ||
            (wo.llc_id ? Boolean(db.prepare('SELECT 1 FROM llc_cro_assignments WHERE llc_id = ? AND cro_id = ?').get(wo.llc_id, user.id)) : false) ||
            (wo.llc_id ? Boolean(db.prepare('SELECT 1 FROM cro_team_members ctm JOIN llcs l ON l.team_id = ctm.team_id WHERE l.id = ? AND ctm.cro_id = ?').get(wo.llc_id, user.id)) : false)
          )
    );

    if (user.role === 'CRO' && !isCroAssigned && !(wo.status === 'Issue' && wo.issue_type === 'CRO')) {
      return NextResponse.json({ error: 'CRO can only comment on work orders assigned to their LLC' }, { status: 403 });
    }
  }

  const { comment, type, ppw_job_note_status, ppw_job_note } = body;
  if (!comment) return NextResponse.json({ error: 'Comment is required' }, { status: 400 });

  const isPpwAuto = isPpwAutomationEnabledForWo(db, wo);
  const effectivePpwStatus = ppw_job_note_status || (isPpwAuto ? 'Updated' : null);

  // If CRO is commenting on Preservation, ensure PPW Job Note status was verified (unless PPW automation is enabled)
  if (!isRdWo && user.role === 'CRO' && !effectivePpwStatus) {
    return NextResponse.json({ error: 'Please confirm whether the PPW Job note is updated or not' }, { status: 400 });
  }

  const syncStatus = isPpwAuto ? 'queued' : 'skipped';
  const syncResponse = isPpwAuto
    ? (isRdWo ? 'Queued for Residential PPW webhook push' : 'Queued for automated PPW Job Note push')
    : null;

  const insertResult = db.prepare('INSERT INTO wo_comments (wo_id, user_id, comment, type, ppw_job_note_status, ppw_job_note, ppw_sync_status, ppw_sync_response) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, user.id, comment, type || 'general', effectivePpwStatus || null, ppw_job_note || null, syncStatus, syncResponse);
  const commentId = Number(insertResult.lastInsertRowid);

  const historyNote = effectivePpwStatus ? ` [PPW Job Note: ${effectivePpwStatus}]` : '';
  const historyDetails = (comment.substring(0, 70) + historyNote).substring(0, 100);
  db.prepare('INSERT INTO wo_history (wo_id, user_id, action, details) VALUES (?, ?, ?, ?)')
    .run(id, user.id, 'Added comment', historyDetails);

  if (effectivePpwStatus) {
    db.prepare(`
      UPDATE work_orders 
      SET ppw_job_note_status = ?, ppw_job_note_updated_at = datetime('now', '-5 hours'), updated_at = datetime('now', '-5 hours')
      WHERE id = ?
    `).run(effectivePpwStatus, id);
  }

  // Trigger non-blocking asynchronous queue processing immediately
  if (isPpwAuto) {
    triggerPpwQueueProcessing();
  }

  return NextResponse.json({
    success: true,
    commentId,
    ppwAutomation: {
      queued: isPpwAuto,
      status: syncStatus,
      message: isPpwAuto
        ? (isRdWo ? 'Comment saved and queued for Residential PPW webhook' : 'Comment saved and queued for PPW automation')
        : (isRdWo ? 'Residential PPW webhook is disabled or not configured' : 'PPW automation disabled for this LLC'),
    },
  }, { status: 201 });
}
