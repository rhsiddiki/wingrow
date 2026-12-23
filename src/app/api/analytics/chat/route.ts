import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser, isAdmin } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { runAnalyticsChat } from '@/lib/aiAnalyticsService';

export async function POST(req: NextRequest) {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!isAdmin(user.role)) return NextResponse.json({ error: 'Forbidden: Only HOD, Manager, and Super Admin can access AI Analytics' }, { status: 403 });

  try {
    const body = await req.json();
    const { prompt, threadId, department } = body;

    if (!prompt || typeof prompt !== 'string' || !prompt.trim()) {
      return NextResponse.json({ error: 'Prompt is required' }, { status: 400 });
    }

    const db = getDb();
    let currentThreadId = threadId ? Number(threadId) : null;
    const targetDepartment = department || user.department || 'PRESERVATION';

    // Verify or create thread
    if (currentThreadId) {
      const thread = db.prepare('SELECT id, user_id FROM ai_analytics_threads WHERE id = ?').get(currentThreadId) as { id: number; user_id: number } | undefined;
      if (!thread) {
        return NextResponse.json({ error: 'Thread not found' }, { status: 404 });
      }
    } else {
      // Create new thread
      const title = prompt.trim().slice(0, 60) + (prompt.length > 60 ? '...' : '');
      const threadResult = db.prepare(`
        INSERT INTO ai_analytics_threads (user_id, department, title)
        VALUES (?, ?, ?)
      `).run(user.id, targetDepartment, title);
      currentThreadId = Number(threadResult.lastInsertRowid);
    }

    // Retrieve previous messages for conversation context
    const previousMessages = db.prepare(`
      SELECT role, content, sql_query as sql
      FROM ai_analytics_messages
      WHERE thread_id = ?
      ORDER BY id ASC
      LIMIT 8
    `).all(currentThreadId) as { role: 'user' | 'assistant'; content: string; sql?: string }[];

    // Save user message
    db.prepare(`
      INSERT INTO ai_analytics_messages (thread_id, role, content)
      VALUES (?, 'user', ?)
    `).run(currentThreadId, prompt.trim());

    // Execute through Ollama & SQLite Engine
    const result = await runAnalyticsChat(prompt.trim(), previousMessages, targetDepartment);

    // Save assistant message
    const assistantMsgResult = db.prepare(`
      INSERT INTO ai_analytics_messages (
        thread_id, role, content, sql_query, chart_config, query_data, execution_time_ms, error
      )
      VALUES (?, 'assistant', ?, ?, ?, ?, ?, ?)
    `).run(
      currentThreadId,
      result.summary,
      result.sql || null,
      result.widgets ? JSON.stringify(result.widgets) : null,
      result.rawData ? JSON.stringify(result.rawData.slice(0, 100)) : null,
      result.executionTimeMs || 0,
      result.error || null
    );

    // Update thread updated_at timestamp
    db.prepare(`
      UPDATE ai_analytics_threads
      SET updated_at = datetime('now', '-5 hours')
      WHERE id = ?
    `).run(currentThreadId);

    return NextResponse.json({
      success: true,
      threadId: currentThreadId,
      messageId: Number(assistantMsgResult.lastInsertRowid),
      summary: result.summary,
      sql: result.sql,
      widgets: result.widgets,
      rawData: result.rawData,
      rowCount: result.rowCount,
      executionTimeMs: result.executionTimeMs,
      error: result.error,
    });
  } catch (err: any) {
    console.error('AI Analytics Chat Error:', err);
    return NextResponse.json({ error: err.message || 'Failed to process AI analytics query' }, { status: 500 });
  }
}
