import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { getItTaskById, updateItTask, deleteItTask, getItTaskComments, ItTaskStatus, ItTaskPriority } from '@/lib/db';
import { createNotification } from '@/lib/notifications';

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const hasAccess = user.role === 'SUPER_ADMIN' || user.department === 'IT_SYSTEMS' || user.department === 'ALL';
  if (!hasAccess) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const { id } = await params;
  const taskId = Number(id);
  if (!taskId) return NextResponse.json({ error: 'Invalid task ID' }, { status: 400 });

  try {
    const task = getItTaskById(taskId);
    if (!task) return NextResponse.json({ error: 'Task not found' }, { status: 404 });

    const comments = getItTaskComments(taskId);

    return NextResponse.json({ task, comments });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const hasAccess = user.role === 'SUPER_ADMIN' || user.department === 'IT_SYSTEMS' || user.department === 'ALL';
  if (!hasAccess) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const { id } = await params;
  const taskId = Number(id);
  if (!taskId) return NextResponse.json({ error: 'Invalid task ID' }, { status: 400 });

  try {
    const existingTask = getItTaskById(taskId);
    const body = await req.json();
    const { title, description, status, priority, assigned_to_id, due_date, tags, position } = body;

    const updates: any = {};
    if (title !== undefined) updates.title = title.trim();
    if (description !== undefined) updates.description = description ? description.trim() : null;
    if (status !== undefined) {
      const validStatuses: ItTaskStatus[] = ['TODO', 'IN_PROGRESS', 'REVIEW', 'DONE'];
      if (validStatuses.includes(status)) updates.status = status;
    }
    if (priority !== undefined) {
      const validPriorities: ItTaskPriority[] = ['Low', 'Medium', 'High', 'Urgent'];
      if (validPriorities.includes(priority)) updates.priority = priority;
    }
    if (assigned_to_id !== undefined) updates.assigned_to_id = assigned_to_id ? Number(assigned_to_id) : null;
    if (due_date !== undefined) updates.due_date = due_date || null;
    if (tags !== undefined) updates.tags = tags ? tags.trim() : null;
    if (position !== undefined) updates.position = Number(position);

    const success = updateItTask(taskId, updates);
    if (!success) {
      return NextResponse.json({ error: 'Task not found or no changes made' }, { status: 404 });
    }

    const updatedTask = getItTaskById(taskId);
    const statusChanged = existingTask && updatedTask && updatedTask.status !== existingTask.status;
    createNotification({
      department: 'IT_SYSTEMS',
      category: 'it_task',
      severity: statusChanged && updatedTask?.status === 'DONE' ? 'success' : 'info',
      title: statusChanged
        ? `IT Task ${updatedTask?.status} — ${updatedTask?.title}`
        : `IT Task Updated — ${updatedTask?.title || existingTask?.title || `#${taskId}`}`,
      message: statusChanged
        ? `${user.name} moved "${updatedTask?.title}" from ${existingTask?.status} to ${updatedTask?.status}.`
        : `${user.name} updated IT task "${updatedTask?.title || existingTask?.title || `#${taskId}`}".`,
      link: '/dashboard',
      entity_type: 'it_task',
      entity_id: taskId,
      entity_ref: `#${taskId}`,
      actor_id: user.id,
      actor_name: user.name,
      target_user_id: updatedTask?.assigned_to_id || null,
    });

    return NextResponse.json({ success: true, task: updatedTask });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const hasAccess = user.role === 'SUPER_ADMIN' || user.department === 'IT_SYSTEMS' || user.department === 'ALL';
  if (!hasAccess) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const { id } = await params;
  const taskId = Number(id);
  if (!taskId) return NextResponse.json({ error: 'Invalid task ID' }, { status: 400 });

  try {
    const existingTask = getItTaskById(taskId);
    const success = deleteItTask(taskId);
    if (!success) return NextResponse.json({ error: 'Task not found' }, { status: 404 });

    createNotification({
      department: 'IT_SYSTEMS',
      category: 'it_task',
      severity: 'warning',
      title: `IT Task Deleted — ${existingTask?.title || `#${taskId}`}`,
      message: `${user.name} deleted IT task "${existingTask?.title || `#${taskId}`}".`,
      link: '/dashboard',
      entity_type: 'it_task',
      entity_id: taskId,
      entity_ref: `#${taskId}`,
      actor_id: user.id,
      actor_name: user.name,
    });

    return NextResponse.json({ success: true, message: 'Task deleted successfully' });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
