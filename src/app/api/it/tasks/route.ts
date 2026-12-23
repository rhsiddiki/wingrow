import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { getItTasks, createItTask, getItOfficers, ItTaskStatus, ItTaskPriority } from '@/lib/db';
import { createNotification } from '@/lib/notifications';

export async function GET(req: NextRequest) {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  // Only IT & Systems members or Super Admin can access IT tasks
  const hasAccess = user.role === 'SUPER_ADMIN' || user.department === 'IT_SYSTEMS' || user.department === 'ALL';
  if (!hasAccess) {
    return NextResponse.json({ error: 'Forbidden: Access restricted to IT & Systems department' }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const status = searchParams.get('status') || undefined;
  const assignedToIdParam = searchParams.get('assigned_to_id');
  const assigned_to_id = assignedToIdParam ? Number(assignedToIdParam) : undefined;
  const search = searchParams.get('search') || undefined;

  try {
    const tasks = getItTasks({ status, assigned_to_id, search, department: 'IT_SYSTEMS' });
    const officers = getItOfficers();

    return NextResponse.json({ tasks, officers });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const hasAccess = user.role === 'SUPER_ADMIN' || user.department === 'IT_SYSTEMS' || user.department === 'ALL';
  if (!hasAccess) {
    return NextResponse.json({ error: 'Forbidden: Access restricted to IT & Systems department' }, { status: 403 });
  }

  try {
    const body = await req.json();
    const { title, description, status, priority, assigned_to_id, due_date, tags } = body;

    if (!title || !title.trim()) {
      return NextResponse.json({ error: 'Title is required' }, { status: 400 });
    }

    const validStatuses: ItTaskStatus[] = ['TODO', 'IN_PROGRESS', 'REVIEW', 'DONE'];
    const validPriorities: ItTaskPriority[] = ['Low', 'Medium', 'High', 'Urgent'];

    const taskStatus = validStatuses.includes(status) ? status : 'TODO';
    const taskPriority = validPriorities.includes(priority) ? priority : 'Medium';

    const taskId = createItTask({
      title: title.trim(),
      description: description?.trim() || null,
      status: taskStatus,
      priority: taskPriority,
      assigned_to_id: assigned_to_id ? Number(assigned_to_id) : null,
      created_by_id: user.id,
      due_date: due_date || null,
      tags: tags?.trim() || null,
    });

    createNotification({
      department: 'IT_SYSTEMS',
      category: 'it_task',
      severity: taskPriority === 'Urgent' ? 'urgent' : 'info',
      title: `New IT Task — ${title.trim()}`,
      message: `${user.name} created IT task "${title.trim()}" (${taskStatus}, ${taskPriority}).`,
      link: '/dashboard',
      entity_type: 'it_task',
      entity_id: taskId,
      entity_ref: `#${taskId}`,
      actor_id: user.id,
      actor_name: user.name,
      target_user_id: assigned_to_id ? Number(assigned_to_id) : null,
    });

    return NextResponse.json({ success: true, id: taskId }, { status: 201 });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
