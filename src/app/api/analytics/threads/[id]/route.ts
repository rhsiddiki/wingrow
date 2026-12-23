import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser, isAdmin } from '@/lib/auth';
import { getDb } from '@/lib/db';

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!isAdmin(user.role)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const { id } = await params;
  const threadId = Number(id);
  if (!threadId) return NextResponse.json({ error: 'Invalid thread ID' }, { status: 400 });

  const db = getDb();
  try {
    const thread = db.prepare(`
      SELECT t.*, u.name as user_name
      FROM ai_analytics_threads t
      JOIN users u ON t.user_id = u.id
      WHERE t.id = ? AND (t.user_id = ? OR ? = 'SUPER_ADMIN')
    `).get(threadId, user.id, user.role);

    if (!thread) return NextResponse.json({ error: 'Thread not found' }, { status: 404 });

    const rawMessages = db.prepare(`
      SELECT *
      FROM ai_analytics_messages
      WHERE thread_id = ?
      ORDER BY id ASC
    `).all(threadId) as any[];

    const messages = rawMessages.map(m => {
      let widgets = [];
      let queryData = [];
      try {
        if (m.chart_config) widgets = JSON.parse(m.chart_config);
      } catch {}
      try {
        if (m.query_data) queryData = JSON.parse(m.query_data);
      } catch {}

      return {
        id: m.id,
        role: m.role,
        content: m.content,
        sql: m.sql_query,
        widgets,
        rawData: queryData,
        executionTimeMs: m.execution_time_ms,
        error: m.error,
        createdAt: m.created_at,
      };
    });

    return NextResponse.json({ thread, messages });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!isAdmin(user.role)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const { id } = await params;
  const threadId = Number(id);
  if (!threadId) return NextResponse.json({ error: 'Invalid thread ID' }, { status: 400 });

  const db = getDb();
  try {
    db.prepare('DELETE FROM ai_analytics_messages WHERE thread_id = ?').run(threadId);
    db.prepare('DELETE FROM ai_analytics_threads WHERE id = ?').run(threadId);
    return NextResponse.json({ success: true, deletedId: threadId });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
