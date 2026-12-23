import type { AuthUser } from './auth';
import { getDb } from './db';
import { getUtcMinus5DateStr, getUtcMinus5DateTimeStr } from './timezone';

export type NotificationCategory =
  | 'work_order'
  | 'status'
  | 'job_note'
  | 'assignment'
  | 'payment'
  | 'issue'
  | 'cancellation'
  | 'revert'
  | 'financial'
  | 'planning'
  | 'it_task'
  | 'permit'
  | 'contractor'
  | 'admin'
  | 'general';

export type NotificationSeverity = 'info' | 'success' | 'warning' | 'urgent';

export interface NotificationRecord {
  id: number;
  department: string;
  category: NotificationCategory | string;
  severity: NotificationSeverity | string;
  title: string;
  message: string;
  link: string | null;
  entity_type: string | null;
  entity_id: number | null;
  entity_ref: string | null;
  actor_id: number | null;
  actor_name: string | null;
  target_roles: string;
  target_user_id: number | null;
  source_history_id: number | null;
  created_at: string;
  is_read: boolean;
  is_self: boolean;
}

export interface CreateNotificationInput {
  department?: string | null;
  category: NotificationCategory;
  severity?: NotificationSeverity;
  title: string;
  message: string;
  link?: string | null;
  entity_type?: string | null;
  entity_id?: number | null;
  entity_ref?: string | null;
  actor_id?: number | null;
  actor_name?: string | null;
  target_roles?: string;
  target_user_id?: number | null;
  source_history_id?: number | null;
}

export interface NotificationQueryOptions {
  department?: string | null;
  category?: string | null;
  severity?: string | null;
  unreadOnly?: boolean;
  search?: string | null;
  limit?: number;
  offset?: number;
}

export interface NotificationFeedResult {
  notifications: NotificationRecord[];
  unreadCount: number;
  urgentUnreadCount: number;
  todayCount: number;
  totalCount: number;
  latestId: number;
  scopeRole: string;
  scopeDepartment: string;
}

const DEFAULT_MGMT_ROLES = 'SUPER_ADMIN,HOD,MANAGER,BDO_MANAGER';

/**
 * Inserts a system notification in US Eastern Time (UTC - 5).
 * Wrapped in try/catch so notification logging never interrupts primary business mutations.
 */
export function createNotification(input: CreateNotificationInput): number | null {
  try {
    const db = getDb();
    const department = (input.department || 'PRESERVATION').trim().toUpperCase() || 'PRESERVATION';
    const severity: NotificationSeverity = input.severity || 'info';
    const targetRoles =
      input.target_roles !== undefined ? input.target_roles : DEFAULT_MGMT_ROLES;
    const nowUs = getUtcMinus5DateTimeStr();

    let actorName = input.actor_name?.trim() || null;
    if (!actorName && input.actor_id) {
      const actorRow = db
        .prepare('SELECT name FROM users WHERE id = ?')
        .get(input.actor_id) as { name: string } | undefined;
      actorName = actorRow?.name || null;
    }
    if (!actorName) {
      actorName = 'System';
    }

    const res = db
      .prepare(
        `INSERT INTO notifications (
          department, category, severity, title, message, link,
          entity_type, entity_id, entity_ref, actor_id, actor_name,
          target_roles, target_user_id, source_history_id, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        department,
        input.category || 'general',
        severity,
        input.title,
        input.message,
        input.link || null,
        input.entity_type || null,
        input.entity_id ?? null,
        input.entity_ref || null,
        input.actor_id ?? null,
        actorName,
        targetRoles,
        input.target_user_id ?? null,
        input.source_history_id ?? null,
        nowUs
      );

    return Number(res.lastInsertRowid);
  } catch (err) {
    console.warn('[Notifications] Non-blocking insert error:', err);
    return null;
  }
}

function buildVisibilityClause(
  user: AuthUser,
  requestedDepartment?: string | null
): { clause: string; params: (string | number)[]; scopeDepartment: string } {
  const role = user.role;
  const reqDept = requestedDepartment ? requestedDepartment.trim().toUpperCase() : '';

  if (role === 'SUPER_ADMIN') {
    if (reqDept && reqDept !== 'ALL') {
      return {
        clause: `(n.department = ? OR n.department = 'ALL')`,
        params: [reqDept],
        scopeDepartment: reqDept,
      };
    }
    return {
      clause: '1=1',
      params: [],
      scopeDepartment: 'ALL',
    };
  }

  if (role === 'HOD' || role === 'MANAGER' || role === 'BDO_MANAGER') {
    const userDept =
      user.department && user.department !== 'ALL'
        ? user.department.toUpperCase()
        : 'PRESERVATION';
    return {
      clause: `(n.department = ? OR n.department = 'ALL') AND ((',' || COALESCE(n.target_roles, '') || ',') LIKE ? OR n.target_user_id = ?)`,
      params: [userDept, `%,${role},%`, user.id],
      scopeDepartment: userDept,
    };
  }

  if (role === 'ACCOUNTS') {
    return {
      clause: `((',' || COALESCE(n.target_roles, '') || ',') LIKE '%,ACCOUNTS,%' OR n.target_user_id = ?)`,
      params: [user.id],
      scopeDepartment: 'ALL',
    };
  }

  // Non-management roles (BDO, CRO, OFFICER) see only directly targeted notifications in their department
  const userDept =
    user.department && user.department !== 'ALL'
      ? user.department.toUpperCase()
      : 'PRESERVATION';

  if (user.department === 'ALL') {
    return {
      clause: `n.target_user_id = ?`,
      params: [user.id],
      scopeDepartment: 'ALL',
    };
  }

  return {
    clause: `n.target_user_id = ? AND (n.department = ? OR n.department = 'ALL')`,
    params: [user.id, userDept],
    scopeDepartment: userDept,
  };
}

const IS_READ_SQL = `
  CASE
    WHEN nr.read_at IS NOT NULL THEN 1
    WHEN nr.notification_id IS NOT NULL AND nr.read_at IS NULL THEN 0
    WHEN n.id <= COALESCE(us.last_read_all_id, 0) THEN 1
    WHEN n.actor_id = ? AND n.target_user_id IS NULL THEN 1
    ELSE 0
  END
`;

/**
 * Queries notifications visible to the given user with RBAC, department scoping,
 * read/unread watermark calculation, and filter options.
 */
export function getNotificationsForUser(
  user: AuthUser,
  options: NotificationQueryOptions = {}
): NotificationFeedResult {
  const db = getDb();
  const limit = Math.min(Math.max(Number(options.limit) || 30, 1), 100);
  const offset = Math.max(Number(options.offset) || 0, 0);
  const todayStr = getUtcMinus5DateStr();

  const { clause: visClause, params: visParams, scopeDepartment } = buildVisibilityClause(
    user,
    options.department
  );

  // Summary counts across all visible non-dismissed notifications in scope
  const summaryRow = db
    .prepare(
      `SELECT
        COALESCE(MAX(n.id), 0) as latest_id,
        SUM(CASE WHEN (${IS_READ_SQL}) = 0 THEN 1 ELSE 0 END) as unread_count,
        SUM(CASE WHEN (${IS_READ_SQL}) = 0 AND n.severity = 'urgent' THEN 1 ELSE 0 END) as urgent_unread_count,
        SUM(CASE WHEN n.created_at LIKE ? THEN 1 ELSE 0 END) as today_count
      FROM notifications n
      LEFT JOIN notification_reads nr ON nr.notification_id = n.id AND nr.user_id = ?
      LEFT JOIN notification_user_state us ON us.user_id = ?
      WHERE (${visClause})
        AND COALESCE(nr.dismissed, 0) = 0`
    )
    .get(
      user.id,
      user.id,
      `${todayStr}%`,
      user.id,
      user.id,
      ...visParams
    ) as
    | {
        latest_id: number;
        unread_count: number | null;
        urgent_unread_count: number | null;
        today_count: number | null;
      }
    | undefined;

  // Build filtered query conditions
  const extraClauses: string[] = [`COALESCE(nr.dismissed, 0) = 0`];
  const extraParams: (string | number)[] = [];

  if (options.category && options.category !== 'all') {
    extraClauses.push(`n.category = ?`);
    extraParams.push(options.category.trim().toLowerCase());
  }

  if (options.severity && options.severity !== 'all') {
    extraClauses.push(`n.severity = ?`);
    extraParams.push(options.severity.trim().toLowerCase());
  }

  if (options.search && options.search.trim()) {
    const q = `%${options.search.trim().toLowerCase()}%`;
    extraClauses.push(
      `(LOWER(n.title) LIKE ? OR LOWER(n.message) LIKE ? OR LOWER(COALESCE(n.entity_ref, '')) LIKE ? OR LOWER(COALESCE(n.actor_name, '')) LIKE ?)`
    );
    extraParams.push(q, q, q, q);
  }

  if (options.unreadOnly) {
    extraClauses.push(`(${IS_READ_SQL}) = 0`);
    extraParams.push(user.id);
  }

  const whereSql = `(${visClause}) AND ${extraClauses.join(' AND ')}`;

  const totalRow = db
    .prepare(
      `SELECT COUNT(*) as total_count
      FROM notifications n
      LEFT JOIN notification_reads nr ON nr.notification_id = n.id AND nr.user_id = ?
      LEFT JOIN notification_user_state us ON us.user_id = ?
      WHERE ${whereSql}`
    )
    .get(user.id, user.id, ...visParams, ...extraParams) as { total_count: number };

  const rows = db
    .prepare(
      `SELECT
        n.id,
        n.department,
        n.category,
        n.severity,
        n.title,
        n.message,
        n.link,
        n.entity_type,
        n.entity_id,
        n.entity_ref,
        n.actor_id,
        n.actor_name,
        n.target_roles,
        n.target_user_id,
        n.source_history_id,
        n.created_at,
        (${IS_READ_SQL}) as is_read_int
      FROM notifications n
      LEFT JOIN notification_reads nr ON nr.notification_id = n.id AND nr.user_id = ?
      LEFT JOIN notification_user_state us ON us.user_id = ?
      WHERE ${whereSql}
      ORDER BY n.created_at DESC, n.id DESC
      LIMIT ? OFFSET ?`
    )
    .all(user.id, user.id, user.id, ...visParams, ...extraParams, limit, offset) as any[];

  const notifications: NotificationRecord[] = rows.map((r) => ({
    id: r.id,
    department: r.department,
    category: r.category,
    severity: r.severity,
    title: r.title,
    message: r.message,
    link: r.link || null,
    entity_type: r.entity_type || null,
    entity_id: r.entity_id ?? null,
    entity_ref: r.entity_ref || null,
    actor_id: r.actor_id ?? null,
    actor_name: r.actor_name || 'System',
    target_roles: r.target_roles,
    target_user_id: r.target_user_id ?? null,
    source_history_id: r.source_history_id ?? null,
    created_at: r.created_at,
    is_read: Number(r.is_read_int) === 1,
    is_self: Boolean(r.actor_id && r.actor_id === user.id),
  }));

  return {
    notifications,
    unreadCount: Number(summaryRow?.unread_count || 0),
    urgentUnreadCount: Number(summaryRow?.urgent_unread_count || 0),
    todayCount: Number(summaryRow?.today_count || 0),
    totalCount: Number(totalRow?.total_count || 0),
    latestId: Number(summaryRow?.latest_id || 0),
    scopeRole: user.role,
    scopeDepartment,
  };
}

/**
 * Checks whether a specific notification ID is visible to the user (RBAC guard).
 */
export function canUserAccessNotification(user: AuthUser, notificationId: number): boolean {
  const db = getDb();
  const { clause, params } = buildVisibilityClause(user, 'ALL');
  const row = db
    .prepare(`SELECT n.id FROM notifications n WHERE n.id = ? AND (${clause})`)
    .get(notificationId, ...params) as { id: number } | undefined;
  return Boolean(row);
}

/**
 * Marks a single notification read or explicitly unread for a user.
 */
export function markNotificationRead(
  userId: number,
  notificationId: number,
  read: boolean
): void {
  const db = getDb();
  const nowUs = getUtcMinus5DateTimeStr();
  db.prepare(
    `INSERT INTO notification_reads (notification_id, user_id, read_at, dismissed)
     VALUES (?, ?, ?, 0)
     ON CONFLICT(notification_id, user_id) DO UPDATE SET
       read_at = excluded.read_at,
       dismissed = 0`
  ).run(notificationId, userId, read ? nowUs : null);
}

/**
 * Dismisses a single notification for the current user.
 */
export function dismissNotification(userId: number, notificationId: number): void {
  const db = getDb();
  const nowUs = getUtcMinus5DateTimeStr();
  db.prepare(
    `INSERT INTO notification_reads (notification_id, user_id, read_at, dismissed)
     VALUES (?, ?, ?, 1)
     ON CONFLICT(notification_id, user_id) DO UPDATE SET
       read_at = COALESCE(notification_reads.read_at, excluded.read_at),
       dismissed = 1`
  ).run(notificationId, userId, nowUs);
}

/**
 * Marks all visible notifications as read up to the current highest visible ID.
 */
export function markAllNotificationsRead(
  user: AuthUser,
  department?: string | null
): number {
  const db = getDb();
  const nowUs = getUtcMinus5DateTimeStr();
  const { clause: visClause, params: visParams } = buildVisibilityClause(user, department);

  const maxRow = db
    .prepare(`SELECT COALESCE(MAX(n.id), 0) as max_id FROM notifications n WHERE (${visClause})`)
    .get(...visParams) as { max_id: number } | undefined;
  const maxId = Number(maxRow?.max_id || 0);

  if (maxId > 0) {
    db.prepare(
      `INSERT INTO notification_user_state (user_id, last_read_all_id, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET
         last_read_all_id = MAX(notification_user_state.last_read_all_id, excluded.last_read_all_id),
         updated_at = excluded.updated_at`
    ).run(user.id, maxId, nowUs);

    // Clear any explicit "marked back to unread" overrides within this visible scope
    db.prepare(
      `UPDATE notification_reads
       SET read_at = ?
       WHERE user_id = ?
         AND read_at IS NULL
         AND dismissed = 0
         AND notification_id IN (SELECT n.id FROM notifications n WHERE (${visClause}))`
    ).run(nowUs, user.id, ...visParams);
  }

  return 0;
}

/**
 * Initializes the read-all watermark for a newly created user so they start clean.
 */
export function initNewUserNotificationWatermark(userId: number): void {
  try {
    const db = getDb();
    const nowUs = getUtcMinus5DateTimeStr();
    const row = db
      .prepare('SELECT COALESCE(MAX(id), 0) as max_id FROM notifications')
      .get() as { max_id: number } | undefined;
    const maxId = Number(row?.max_id || 0);
    db.prepare(
      `INSERT INTO notification_user_state (user_id, last_read_all_id, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(user_id) DO NOTHING`
    ).run(userId, maxId, nowUs);
  } catch (err) {
    console.warn('[Notifications] Watermark init note:', err);
  }
}
