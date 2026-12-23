import { insertWoCommentWithPpwSync } from '@/lib/ppwAutomationService';
import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { getDb, getWoVisitSchedules, addWoVisitSchedule, WorkOrder } from '@/lib/db';

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: NextRequest, context: RouteContext) {
  const user = await getAuthUser(_request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { id } = await context.params;
  const woId = Number(id);

  const schedules = getWoVisitSchedules(woId);
  return NextResponse.json({ success: true, schedules });
}

export async function POST(request: NextRequest, context: RouteContext) {
  const user = await getAuthUser(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { id } = await context.params;
  const woId = Number(id);

  const db = getDb();
  const wo = db.prepare('SELECT id, status, scheduled_date, scheduled_time, reschedule_count FROM work_orders WHERE id = ?').get(woId) as WorkOrder | undefined;
  if (!wo) return NextResponse.json({ error: 'Work order not found' }, { status: 404 });

  if (wo.status === 'Paid & Closed' || wo.status === 'Closed') {
    return NextResponse.json({ error: 'Cannot reschedule visits on a closed work order' }, { status: 400 });
  }

  try {
    const body = await request.json();
    const { scheduled_date, scheduled_time, reschedule_reason, contractor_id, contractor_name } = body;

    if (!scheduled_date) {
      return NextResponse.json({ error: 'New scheduled date is required' }, { status: 400 });
    }

    const isReschedule = Boolean(wo.scheduled_date || reschedule_reason);
    if (isReschedule && (!reschedule_reason || !reschedule_reason.trim())) {
      return NextResponse.json({ error: 'A reason for rescheduling is required' }, { status: 400 });
    }

    const scheduleId = addWoVisitSchedule({
      wo_id: woId,
      contractor_id: contractor_id ? Number(contractor_id) : null,
      contractor_name: contractor_name?.trim() || null,
      scheduled_date,
      scheduled_time: scheduled_time?.trim() || null,
      reschedule_reason: reschedule_reason?.trim() || null,
      user_id: user.id,
      user_name: user.name
    });

    const actionTitle = isReschedule ? 'Rescheduled Contractor Visit' : 'Scheduled Contractor Visit';
    const oldScheduleText = wo.scheduled_date ? `Previous visit was on ${wo.scheduled_date} at ${wo.scheduled_time || 'N/A'}.` : '';
    const details = `${actionTitle}: New date is ${scheduled_date} at ${scheduled_time || 'N/A'}.${reschedule_reason ? ` Reason: "${reschedule_reason.trim()}".` : ''} ${oldScheduleText} Logged by ${user.name}.`;

    db.prepare(`
      INSERT INTO wo_history (wo_id, user_id, action, old_status, new_status, details)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      woId,
      user.id,
      actionTitle,
      wo.status,
      wo.status,
      details
    );

    insertWoCommentWithPpwSync(db, {
      woId,
      userId: user.id,
      comment: `📅 [${actionTitle}]: New appointment set for ${scheduled_date} at ${scheduled_time || 'TBD'}.${reschedule_reason ? ` Reason: "${reschedule_reason.trim()}"` : ''}`,
      type: 'followup',
    });

    const schedules = getWoVisitSchedules(woId);
    return NextResponse.json({ success: true, scheduleId, schedules });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Failed to record visit schedule' }, { status: 500 });
  }
}
