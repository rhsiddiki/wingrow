import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser, isAdmin } from '@/lib/auth';
import { getDb, getDepartments, Department } from '@/lib/db';

export async function GET() {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  try {
    const departments = getDepartments();
    return NextResponse.json({ departments });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const user = await getAuthUser();
  if (!user || !isAdmin(user.role)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  try {
    const body = await request.json();
    const { code, name, short_name, description, icon, color } = body;

    if (!code || !name) {
      return NextResponse.json({ error: 'Code and Name are required' }, { status: 400 });
    }

    const cleanCode = code.trim().toUpperCase().replace(/\s+/g, '_');
    const isSuper = user.role === 'SUPER_ADMIN';

    if (!isSuper && user.department !== cleanCode) {
      return NextResponse.json({ error: 'Forbidden: You can only edit your own department' }, { status: 403 });
    }

    const db = getDb();
    const existing = db.prepare('SELECT id FROM departments WHERE code = ?').get(cleanCode);

    if (!existing && !isSuper) {
      return NextResponse.json({ error: 'Forbidden: Only Super Admins can create new departments' }, { status: 403 });
    }

    if (existing) {
      db.prepare(`
        UPDATE departments 
        SET name = ?, short_name = ?, description = ?, icon = ?, color = ?
        WHERE code = ?
      `).run(
        name.trim(),
        (short_name || name).trim(),
        description || null,
        icon || '📁',
        color || '#3b82f6',
        cleanCode
      );
      return NextResponse.json({ success: true, message: 'Department updated' });
    }

    const res = db.prepare(`
      INSERT INTO departments (code, name, short_name, description, icon, color)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      cleanCode,
      name.trim(),
      (short_name || name).trim(),
      description || null,
      icon || '📁',
      color || '#3b82f6'
    );

    return NextResponse.json({ id: res.lastInsertRowid, code: cleanCode, success: true }, { status: 201 });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
