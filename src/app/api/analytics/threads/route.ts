import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser, isAdmin } from '@/lib/auth';
import { getDb } from '@/lib/db';

export async function GET(req: NextRequest) {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!isAdmin(user.role)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const db = getDb();
  const { searchParams } = new URL(req.url);
  const departmentParam = searchParams.get('department');

  let query = `
    SELECT 
      t.id,
      t.user_id,
      t.department,
      t.title,
      t.is_pinned,
      t.pinned_title,
      t.created_at,
      t.updated_at,
      COUNT(m.id) as message_count,
      u.name as user_name
    FROM ai_analytics_threads t
    JOIN users u ON t.user_id = u.id
    LEFT JOIN ai_analytics_messages m ON t.id = m.thread_id
    WHERE (t.user_id = ? OR ? = 'SUPER_ADMIN')
  `;
  const params: any[] = [user.id, user.role];

  if (departmentParam && departmentParam !== 'ALL') {
    query += ` AND t.department = ?`;
    params.push(departmentParam);
  }

  query += ` GROUP BY t.id ORDER BY t.is_pinned DESC, t.updated_at DESC LIMIT 50`;

  try {
    const threads = db.prepare(query).all(...params);
    return NextResponse.json({ threads });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!isAdmin(user.role)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const db = getDb();
  try {
    const body = await req.json();
    const { action, threadId, isPinned, pinnedTitle, title, department } = body;

    if (action === 'pin') {
      if (!threadId) return NextResponse.json({ error: 'threadId is required' }, { status: 400 });
      db.prepare(`
        UPDATE ai_analytics_threads
        SET is_pinned = ?, pinned_title = COALESCE(?, pinned_title, title), updated_at = datetime('now', '-5 hours')
        WHERE id = ?
      `).run(isPinned ? 1 : 0, pinnedTitle || null, Number(threadId));

      return NextResponse.json({ success: true, isPinned: Boolean(isPinned) });
    }

    if (action === 'rename') {
      if (!threadId || !title) return NextResponse.json({ error: 'threadId and title are required' }, { status: 400 });
      db.prepare(`
        UPDATE ai_analytics_threads
        SET title = ?, updated_at = datetime('now', '-5 hours')
        WHERE id = ?
      `).run(title.trim(), Number(threadId));

      return NextResponse.json({ success: true, title: title.trim() });
    }

    // Default: create new thread
    const newTitle = (title || 'New Analysis').trim();
    const newDept = department || user.department || 'PRESERVATION';
    const res = db.prepare(`
      INSERT INTO ai_analytics_threads (user_id, department, title)
      VALUES (?, ?, ?)
    `).run(user.id, newDept, newTitle);

    return NextResponse.json({ success: true, threadId: Number(res.lastInsertRowid) });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
