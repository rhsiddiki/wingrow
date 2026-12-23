import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import {
  getNotificationsForUser,
  markAllNotificationsRead,
} from '@/lib/notifications';

export async function GET(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { searchParams } = new URL(request.url);
    const department = searchParams.get('department');
    const category = searchParams.get('category');
    const severity = searchParams.get('severity');
    const unreadOnly =
      searchParams.get('unread') === '1' || searchParams.get('unread') === 'true';
    const search = searchParams.get('search');
    const limitParam = searchParams.get('limit');
    const offsetParam = searchParams.get('offset');

    const result = getNotificationsForUser(user, {
      department,
      category,
      severity,
      unreadOnly,
      search,
      limit: limitParam ? Number(limitParam) : 30,
      offset: offsetParam ? Number(offsetParam) : 0,
    });

    return NextResponse.json(result);
  } catch (err: any) {
    console.error('[GET /api/notifications] Error:', err);
    return NextResponse.json(
      { error: err.message || 'Failed to fetch notifications' },
      { status: 500 }
    );
  }
}

export async function PATCH(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await request.json().catch(() => ({}));
    const action = body.action;
    const department = body.department || null;

    if (action !== 'mark_all_read') {
      return NextResponse.json(
        { error: 'Unsupported action. Expected "mark_all_read".' },
        { status: 400 }
      );
    }

    markAllNotificationsRead(user, department);
    const updated = getNotificationsForUser(user, { department, limit: 1, offset: 0 });

    return NextResponse.json({
      success: true,
      unreadCount: updated.unreadCount,
      urgentUnreadCount: updated.urgentUnreadCount,
    });
  } catch (err: any) {
    console.error('[PATCH /api/notifications] Error:', err);
    return NextResponse.json(
      { error: err.message || 'Failed to update notifications' },
      { status: 500 }
    );
  }
}
