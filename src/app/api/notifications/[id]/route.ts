import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import {
  canUserAccessNotification,
  dismissNotification,
  markNotificationRead,
} from '@/lib/notifications';

type RouteContext = { params: Promise<{ id: string }> };

export async function PATCH(request: NextRequest, context: RouteContext) {
  const user = await getAuthUser(request);
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { id } = await context.params;
  const notificationId = Number(id);
  if (!notificationId || isNaN(notificationId)) {
    return NextResponse.json({ error: 'Invalid notification ID' }, { status: 400 });
  }

  if (!canUserAccessNotification(user, notificationId)) {
    return NextResponse.json(
      { error: 'Notification not found or access denied' },
      { status: 404 }
    );
  }

  try {
    const body = await request.json().catch(() => ({}));
    if (body.dismissed === true) {
      dismissNotification(user.id, notificationId);
      return NextResponse.json({ success: true, dismissed: true });
    }

    if (typeof body.read === 'boolean') {
      markNotificationRead(user.id, notificationId, body.read);
      return NextResponse.json({ success: true, read: body.read });
    }

    return NextResponse.json(
      { error: 'Expected boolean "read" or "dismissed: true"' },
      { status: 400 }
    );
  } catch (err: any) {
    console.error('[PATCH /api/notifications/[id]] Error:', err);
    return NextResponse.json(
      { error: err.message || 'Failed to update notification' },
      { status: 500 }
    );
  }
}
