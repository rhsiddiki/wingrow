import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { getItTaskById, getItTaskComments, addItTaskComment } from '@/lib/db';
import { createNotification } from '@/lib/notifications';

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { id } = await params;
  const taskId = Number(id);
  if (!taskId) return NextResponse.json({ error: 'Invalid task ID' }, { status: 400 });

  try {
    const task = getItTaskById(taskId);
    if (!task) return NextResponse.json({ error: 'Task not found' }, { status: 404 });

    const hasAccess = user.role === 'SUPER_ADMIN' || user.department === 'ALL' || user.department === task.department;
    if (!hasAccess) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const comments = getItTaskComments(taskId);
    return NextResponse.json({ comments });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { id } = await params;
  const taskId = Number(id);
  if (!taskId) return NextResponse.json({ error: 'Invalid task ID' }, { status: 400 });

  try {
    const task = getItTaskById(taskId);
    if (!task) return NextResponse.json({ error: 'Task not found' }, { status: 404 });

    const hasAccess = user.role === 'SUPER_ADMIN' || user.department === 'ALL' || user.department === task.department;
    if (!hasAccess) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const body = await req.json();
    const { comment } = body;
    if (!comment || !comment.trim()) {
      return NextResponse.json({ error: 'Comment cannot be empty' }, { status: 400 });
    }

    const commentId = addItTaskComment(taskId, user.id, comment.trim());
    const comments = getItTaskComments(taskId);

    createNotification({
      department: task.department,
      category: 'planning',
      severity: 'info',
      title: `Planning Comment — ${task.title}`,
      message: `${user.name}: "${comment.trim().slice(0, 140)}${comment.trim().length > 140 ? '...' : ''}"`,
      link: '/planning',
      entity_type: 'planning_task',
      entity_id: taskId,
      entity_ref: `#${taskId}`,
      actor_id: user.id,
      actor_name: user.name,
      target_user_id: task.assigned_to_id || null,
    });

    return NextResponse.json({ success: true, commentId, comments }, { status: 201 });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
