import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { getItTaskById, updateItTask, deleteItTask, getItTaskComments, ItTaskStatus, ItTaskPriority } from '@/lib/db';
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

    // Validate department access
    const hasAccess = user.role === 'SUPER_ADMIN' || user.department === 'ALL' || user.department === task.department;
    if (!hasAccess) {
      return NextResponse.json({ error: 'Forbidden: You do not have access to tasks in this department' }, { status: 403 });
    }

    const comments = getItTaskComments(taskId);
    return NextResponse.json({ task, comments });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { id } = await params;
  const taskId = Number(id);
  if (!taskId) return NextResponse.json({ error: 'Invalid task ID' }, { status: 400 });

  try {
    const existingTask = getItTaskById(taskId);
    if (!existingTask) return NextResponse.json({ error: 'Task not found' }, { status: 404 });

    // Validate department access
    const hasAccess = user.role === 'SUPER_ADMIN' || user.department === 'ALL' || user.department === existingTask.department;
    if (!hasAccess) {
      return NextResponse.json({ error: 'Forbidden: You do not have permission to modify tasks in this department' }, { status: 403 });
    }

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
    const statusChanged = status !== undefined && updatedTask && updatedTask.status !== existingTask.status;
    const assigneeChanged = assigned_to_id !== undefined && updatedTask && updatedTask.assigned_to_id !== existingTask.assigned_to_id;
    createNotification({
      department: existingTask.department,
      category: 'planning',
      severity: statusChanged && updatedTask?.status === 'DONE' ? 'success' : 'info',
      title: statusChanged
        ? `Planning Task ${updatedTask?.status} — ${updatedTask?.title}`
        : assigneeChanged
        ? `Planning Task Reassigned — ${updatedTask?.title}`
        : `Planning Task Updated — ${updatedTask?.title || existingTask.title}`,
      message: statusChanged
        ? `${user.name} moved "${updatedTask?.title}" from ${existingTask.status} to ${updatedTask?.status}.`
        : `${user.name} updated planning task "${updatedTask?.title || existingTask.title}".`,
      link: '/planning',
      entity_type: 'planning_task',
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

  const { id } = await params;
  const taskId = Number(id);
  if (!taskId) return NextResponse.json({ error: 'Invalid task ID' }, { status: 400 });

  try {
    const task = getItTaskById(taskId);
    if (!task) return NextResponse.json({ error: 'Task not found' }, { status: 404 });

    // Enforce Department Delete Permissions:
    // "For the department other than It & Systems, the tasks can be Deleted only by HOD and Manager."
    if (task.department === 'IT_SYSTEMS') {
      const canDeleteIt = user.role === 'SUPER_ADMIN' || user.department === 'IT_SYSTEMS' || user.department === 'ALL';
      if (!canDeleteIt) {
        return NextResponse.json({ error: 'Forbidden: Access restricted to IT & Systems department' }, { status: 403 });
      }
    } else {
      // Non-IT departments (PRESERVATION, RESIDENTIAL_DEVELOPMENT, COMMERCIAL):
      // Tasks can be Deleted ONLY by HOD and Manager (and Super Admin).
      const allowedRoles = ['SUPER_ADMIN', 'HOD', 'MANAGER', 'BDO_MANAGER'];
      const isPrivileged = allowedRoles.includes(user.role);
      
      if (!isPrivileged) {
        return NextResponse.json({ 
          error: 'Forbidden: In this department, planning tasks can only be deleted by HOD or Manager' 
        }, { status: 403 });
      }

      // Must also belong to that department (unless Super Admin or ALL)
      if (user.role !== 'SUPER_ADMIN' && user.department !== 'ALL' && user.department !== task.department) {
        return NextResponse.json({ error: 'Forbidden: Cannot delete tasks outside your department' }, { status: 403 });
      }
    }

    const success = deleteItTask(taskId);
    if (!success) return NextResponse.json({ error: 'Task not found' }, { status: 404 });

    createNotification({
      department: task.department,
      category: 'planning',
      severity: 'warning',
      title: `Planning Task Deleted — ${task.title}`,
      message: `${user.name} deleted planning task "${task.title}".`,
      link: '/planning',
      entity_type: 'planning_task',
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
