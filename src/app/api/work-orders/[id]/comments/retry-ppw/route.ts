import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { retryCommentPpwPush } from '@/lib/ppwAutomationService';

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: NextRequest, context: RouteContext) {
  const user = await getAuthUser(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { id } = await context.params;
  const body = await request.json();
  const commentId = Number(body.commentId);

  if (!commentId || isNaN(commentId)) {
    return NextResponse.json({ error: 'Valid commentId is required' }, { status: 400 });
  }

  const db = getDb();
  const wo = db.prepare('SELECT id, department FROM work_orders WHERE id = ?').get(id) as
    | { id: number; department: string | null }
    | undefined;
  if (!wo) {
    return NextResponse.json({ error: 'Work order not found' }, { status: 404 });
  }

  if (user.role !== 'SUPER_ADMIN' && user.department !== 'ALL') {
    const userDept = user.department || 'PRESERVATION';
    const woDept = wo.department || 'PRESERVATION';
    if (woDept !== userDept) {
      return NextResponse.json({ error: 'Forbidden: Work order belongs to another department' }, { status: 403 });
    }
  }

  const commentRow = db.prepare('SELECT id, wo_id FROM wo_comments WHERE id = ?').get(commentId) as
    | { id: number; wo_id: number }
    | undefined;
  if (!commentRow || Number(commentRow.wo_id) !== Number(wo.id)) {
    return NextResponse.json({ error: 'Comment not found for this work order' }, { status: 404 });
  }

  try {
    const result = await retryCommentPpwPush(commentId);
    return NextResponse.json(result);
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message || 'Failed to retry PPW push' }, { status: 500 });
  }
}
