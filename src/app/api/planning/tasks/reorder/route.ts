import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { getItTaskById, reorderItTask, ItTaskStatus } from '@/lib/db';

export async function POST(req: NextRequest) {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  try {
    const body = await req.json();
    const { taskId, status, position } = body;

    if (!taskId || !status) {
      return NextResponse.json({ error: 'taskId and status are required' }, { status: 400 });
    }

    const validStatuses: ItTaskStatus[] = ['TODO', 'IN_PROGRESS', 'REVIEW', 'DONE'];
    if (!validStatuses.includes(status)) {
      return NextResponse.json({ error: 'Invalid status' }, { status: 400 });
    }

    const task = getItTaskById(Number(taskId));
    if (!task) return NextResponse.json({ error: 'Task not found' }, { status: 404 });

    const hasAccess = user.role === 'SUPER_ADMIN' || user.department === 'ALL' || user.department === task.department;
    if (!hasAccess) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

    const success = reorderItTask(Number(taskId), status, Number(position || 0));
    return NextResponse.json({ success });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
