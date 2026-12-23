import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { getItTasks, createItTask, getDepartmentStaff, ItTaskStatus, ItTaskPriority } from '@/lib/db';
import { createNotification } from '@/lib/notifications';

export async function GET(req: NextRequest) {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const requestedDept = searchParams.get('department');
  
  // Resolve department access
  let targetDepartment = user.department;
  if (user.role === 'SUPER_ADMIN' || user.department === 'ALL') {
    targetDepartment = requestedDept || user.department || 'PRESERVATION';
    if (targetDepartment === 'ALL' && requestedDept) {
      targetDepartment = requestedDept;
    }
  } else if (requestedDept && requestedDept !== user.department) {
    return NextResponse.json({ error: 'Forbidden: You can only access planning tasks in your assigned department' }, { status: 403 });
  }

  const status = searchParams.get('status') || undefined;
  const assignedToIdParam = searchParams.get('assigned_to_id');
  const assigned_to_id = assignedToIdParam ? Number(assignedToIdParam) : undefined;
  const search = searchParams.get('search') || undefined;

  const dept = targetDepartment || 'PRESERVATION';
  try {
    const tasks = getItTasks({ status, assigned_to_id, search, department: dept });
    const staff = getDepartmentStaff(dept);

    return NextResponse.json({ tasks, staff, department: dept });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  try {
    const body = await req.json();
    const { title, description, status, priority, assigned_to_id, due_date, tags, department } = body;

    // Resolve department
    let targetDepartment = user.department;
    if (user.role === 'SUPER_ADMIN' || user.department === 'ALL') {
      targetDepartment = department || user.department || 'PRESERVATION';
    } else if (department && department !== user.department) {
      return NextResponse.json({ error: 'Forbidden: You can only create planning tasks in your assigned department' }, { status: 403 });
    }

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
      department: targetDepartment,
    });

    createNotification({
      department: targetDepartment,
      category: 'planning',
      severity: taskPriority === 'Urgent' ? 'urgent' : 'info',
      title: `New Planning Task — ${title.trim()}`,
      message: `${user.name} created planning task "${title.trim()}" (${taskStatus}, ${taskPriority} priority).`,
      link: '/planning',
      entity_type: 'planning_task',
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
