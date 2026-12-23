'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/AuthContext';
import { useDepartment } from '@/contexts/DepartmentContext';
import {
  getNotificationCategoryMeta,
  type NotificationItem,
  useNotifications,
} from '@/contexts/NotificationContext';
import { Pagination } from '@/components/Pagination';
import {
  formatUsEasternRelativeTime,
  formatUtcMinus5DateTime,
} from '@/lib/timezone';

const CATEGORY_OPTIONS = [
  { value: 'all', label: 'All Categories' },
  { value: 'work_order', label: 'Work Orders' },
  { value: 'status', label: 'Status Changes' },
  { value: 'job_note', label: 'Job Notes & Comments' },
  { value: 'assignment', label: 'Assignments' },
  { value: 'payment', label: 'Payments' },
  { value: 'issue', label: 'Issues, RTV & Escalations' },
  { value: 'cancellation', label: 'Cancellations' },
  { value: 'revert', label: 'Stage Reverts' },
  { value: 'financial', label: 'Financial & Approval' },
  { value: 'planning', label: 'Planning Tasks' },
  { value: 'it_task', label: 'IT Tasks' },
  { value: 'permit', label: 'Plans & Permits' },
  { value: 'contractor', label: 'Contractors & Crews' },
  { value: 'admin', label: 'System & Admin' },
];

const SEVERITY_OPTIONS = [
  { value: 'all', label: 'All Severities' },
  { value: 'urgent', label: 'Urgent' },
  { value: 'warning', label: 'Warning' },
  { value: 'success', label: 'Success' },
  { value: 'info', label: 'Info' },
];

const DEPT_OPTIONS = [
  { value: 'ALL', label: 'All Departments' },
  { value: 'PRESERVATION', label: 'Preservation' },
  { value: 'RESIDENTIAL_DEVELOPMENT', label: 'Residential Development (RD)' },
  { value: 'COMMERCIAL', label: 'Commercial' },
  { value: 'IT_SYSTEMS', label: 'IT & Systems' },
];

export default function NotificationsPage() {
  const { user } = useAuth();
  const { activeDepartment, currentDepartment } = useDepartment();
  const {
    unreadCount,
    muted,
    toggleMuted,
    soundEnabled,
    toggleSound,
    desktopEnabled,
    toggleDesktopEnabled,
    desktopStatus,
    requestDesktopPermission,
    sendTestAlert,
    markRead,
    markAllRead,
    dismiss,
    refresh: refreshGlobal,
  } = useNotifications();
  const router = useRouter();

  const [bannerDismissed, setBannerDismissed] = useState(false);

  const [items, setItems] = useState<NotificationItem[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [summaryUnread, setSummaryUnread] = useState(0);
  const [summaryUrgent, setSummaryUrgent] = useState(0);
  const [summaryToday, setSummaryToday] = useState(0);
  const [loading, setLoading] = useState(true);

  const [readFilter, setReadFilter] = useState<'all' | 'unread'>('all');
  const [category, setCategory] = useState('all');
  const [severity, setSeverity] = useState('all');
  const [departmentFilter, setDepartmentFilter] = useState<string>('ALL');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  // Sync initial department filter from active department
  useEffect(() => {
    if (!user) return;
    if (user.role === 'SUPER_ADMIN') {
      setDepartmentFilter(activeDepartment || 'ALL');
    } else {
      setDepartmentFilter((user.department || 'PRESERVATION').toUpperCase());
    }
    setPage(1);
  }, [user?.id, user?.role, user?.department, activeDepartment]);

  // Debounce search input
  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPage(1);
    }, 250);
    return () => clearTimeout(t);
  }, [searchInput]);

  const loadNotifications = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const params = new URLSearchParams({
        limit: String(pageSize),
        offset: String((page - 1) * pageSize),
      });
      if (user.role === 'SUPER_ADMIN') {
        params.set('department', departmentFilter);
      }
      if (readFilter === 'unread') params.set('unread', '1');
      if (category !== 'all') params.set('category', category);
      if (severity !== 'all') params.set('severity', severity);
      if (debouncedSearch) params.set('search', debouncedSearch);

      const res = await fetch(`/api/notifications?${params.toString()}`, {
        cache: 'no-store',
      });
      if (!res.ok) return;
      const data = await res.json();
      setItems(Array.isArray(data.notifications) ? data.notifications : []);
      setTotalCount(Number(data.totalCount || 0));
      setSummaryUnread(Number(data.unreadCount || 0));
      setSummaryUrgent(Number(data.urgentUnreadCount || 0));
      setSummaryToday(Number(data.todayCount || 0));
    } catch (err) {
      console.error('Failed to load notifications:', err);
    } finally {
      setLoading(false);
    }
  }, [user, departmentFilter, readFilter, category, severity, debouncedSearch, page, pageSize]);

  useEffect(() => {
    loadNotifications();
  }, [loadNotifications]);

  const handleToggleRead = async (item: NotificationItem) => {
    const nextRead = !item.is_read;
    setItems((prev) =>
      prev.map((n) => (n.id === item.id ? { ...n, is_read: nextRead } : n))
    );
    setSummaryUnread((c) => Math.max(0, c + (nextRead ? -1 : 1)));
    if (item.severity === 'urgent') {
      setSummaryUrgent((c) => Math.max(0, c + (nextRead ? -1 : 1)));
    }
    await markRead(item.id, nextRead);
    if (readFilter === 'unread' && nextRead) {
      loadNotifications();
    }
  };

  const handleDismiss = async (item: NotificationItem) => {
    setItems((prev) => prev.filter((n) => n.id !== item.id));
    setTotalCount((c) => Math.max(0, c - 1));
    if (!item.is_read) {
      setSummaryUnread((c) => Math.max(0, c - 1));
      if (item.severity === 'urgent') {
        setSummaryUrgent((c) => Math.max(0, c - 1));
      }
    }
    await dismiss(item.id);
  };

  const handleMarkAllRead = async () => {
    const dept = user?.role === 'SUPER_ADMIN' ? departmentFilter : undefined;
    await markAllRead(dept);
    setItems((prev) => prev.map((n) => ({ ...n, is_read: true })));
    setSummaryUnread(0);
    setSummaryUrgent(0);
    if (readFilter === 'unread') {
      loadNotifications();
    }
  };

  const handleRefresh = async () => {
    await Promise.all([loadNotifications(), refreshGlobal()]);
  };

  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const isMgmt =
    user?.role === 'SUPER_ADMIN' ||
    user?.role === 'HOD' ||
    user?.role === 'MANAGER' ||
    user?.role === 'BDO_MANAGER';

  return (
    <div className="page-container">
      <div className="page-header">
        <div>
          <h1 className="page-title">🔔 Notification Center</h1>
          <p className="page-subtitle">
            {isMgmt
              ? `Real-time operational feed across ${
                  user?.role === 'SUPER_ADMIN' && departmentFilter === 'ALL'
                    ? 'all departments'
                    : currentDepartment.name
                } (US Time UTC - 5)`
              : `Your assigned updates and direct notifications in ${currentDepartment.name} (US Time UTC - 5)`}
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          {desktopStatus === 'default' && (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={requestDesktopPermission}
            >
              🔔 Enable Desktop Alerts
            </button>
          )}
          {desktopStatus === 'granted' && (
            <button
              type="button"
              className={`btn btn-sm ${desktopEnabled ? 'btn-secondary' : 'btn-ghost'}`}
              onClick={toggleDesktopEnabled}
              title={desktopEnabled ? 'Pause OS desktop notifications' : 'Enable OS desktop notifications'}
            >
              {desktopEnabled ? '🖥️ Desktop On' : '🔕 Desktop Off'}
            </button>
          )}
          {desktopStatus === 'denied' && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled
              title="Notifications are blocked in your browser site settings. Click the lock/tune icon next to the URL to allow notifications."
            >
              🚫 Desktop Blocked
            </button>
          )}
          {(desktopStatus === 'insecure' || desktopStatus === 'unsupported') && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled
              title="OS desktop popups require HTTPS or localhost. Sound chime, flashing tab title, and favicon badge still work."
            >
              {desktopStatus === 'insecure' ? '🔒 Desktop Needs HTTPS' : '🖥️ Desktop N/A'}
            </button>
          )}

          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={toggleSound}
            title={soundEnabled ? 'Mute notification chime' : 'Enable notification chime'}
          >
            {soundEnabled ? '🔊 Sound On' : '🔇 Sound Off'}
          </button>

          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={sendTestAlert}
            title="Send a test chime, toast, and desktop popup"
          >
            ▶ Test Alert
          </button>

          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={toggleMuted}
            title={muted ? 'Unmute all live alerts' : 'Mute all live alerts'}
          >
            {muted ? '🔇 All Muted' : '📣 Live Alerts On'}
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={handleRefresh}
          >
            ↻ Refresh
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={summaryUnread === 0 && unreadCount === 0}
            onClick={handleMarkAllRead}
          >
            ✓ Mark All Read
          </button>
        </div>
      </div>

      {desktopStatus === 'default' && !bannerDismissed && (
        <div className="notif-desktop-banner">
          <div className="notif-desktop-banner-body">
            <strong>🔔 Never miss an update when minimized</strong>
            <span>
              Enable desktop notifications to get alerted immediately even when your browser is
              minimized or behind another window.
            </span>
          </div>
          <div className="notif-desktop-banner-actions">
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={requestDesktopPermission}
            >
              Enable Desktop Alerts
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={sendTestAlert}
            >
              Test Chime
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              aria-label="Dismiss desktop prompt"
              onClick={() => setBannerDismissed(true)}
            >
              ✕
            </button>
          </div>
        </div>
      )}

      {desktopStatus === 'denied' && !bannerDismissed && (
        <div className="notif-desktop-banner denied">
          <div className="notif-desktop-banner-body">
            <strong>⚠️ Browser desktop notifications are blocked</strong>
            <span>
              To receive OS popups when minimized, click the lock/tune icon beside the address bar
              and set Notifications to &ldquo;Allow&rdquo;. Sound chime, flashing tab title, and
              favicon badge remain active.
            </span>
          </div>
          <div className="notif-desktop-banner-actions">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={sendTestAlert}
            >
              Test Sound &amp; Toast
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              aria-label="Dismiss warning"
              onClick={() => setBannerDismissed(true)}
            >
              ✕
            </button>
          </div>
        </div>
      )}

      {/* Summary KPI Grid */}
      <div className="stats-grid" style={{ marginBottom: '20px' }}>
        <div className="stat-card" style={{ borderLeft: '3px solid var(--accent-primary)' }}>
          <div className="stat-label">Unread Alerts</div>
          <div className="stat-value">{summaryUnread}</div>
          <div className="stat-sub">Awaiting review</div>
        </div>
        <div className="stat-card" style={{ borderLeft: '3px solid var(--error)' }}>
          <div className="stat-label">Urgent &amp; Escalations</div>
          <div className="stat-value" style={{ color: summaryUrgent > 0 ? 'var(--error)' : undefined }}>
            {summaryUrgent}
          </div>
          <div className="stat-sub">Unread urgent events</div>
        </div>
        <div className="stat-card" style={{ borderLeft: '3px solid var(--success)' }}>
          <div className="stat-label">Today&apos;s Activity</div>
          <div className="stat-value">{summaryToday}</div>
          <div className="stat-sub">Logged today (US EST)</div>
        </div>
        <div className="stat-card" style={{ borderLeft: '3px solid var(--info)' }}>
          <div className="stat-label">Matching Feed</div>
          <div className="stat-value">{totalCount}</div>
          <div className="stat-sub">Under current filters</div>
        </div>
      </div>

      {/* Filters Toolbar */}
      <div className="card" style={{ marginBottom: '18px' }}>
        <div className="notif-toolbar">
          <div className="notif-read-tabs">
            <button
              type="button"
              className={`notif-tab-btn ${readFilter === 'all' ? 'active' : ''}`}
              onClick={() => {
                setReadFilter('all');
                setPage(1);
              }}
            >
              All
            </button>
            <button
              type="button"
              className={`notif-tab-btn ${readFilter === 'unread' ? 'active' : ''}`}
              onClick={() => {
                setReadFilter('unread');
                setPage(1);
              }}
            >
              Unread Only ({summaryUnread})
            </button>
          </div>

          <input
            type="text"
            className="form-input notif-search-input"
            placeholder="Search WO #, title, details, user..."
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
          />

          <select
            className="form-input notif-select"
            value={category}
            onChange={(e) => {
              setCategory(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by category"
          >
            {CATEGORY_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          <select
            className="form-input notif-select"
            value={severity}
            onChange={(e) => {
              setSeverity(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by severity"
          >
            {SEVERITY_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          {user?.role === 'SUPER_ADMIN' ? (
            <select
              className="form-input notif-select"
              value={departmentFilter}
              onChange={(e) => {
                setDepartmentFilter(e.target.value);
                setPage(1);
              }}
              aria-label="Filter by department"
            >
              {DEPT_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          ) : (
            <span className="notif-scope-pill">
              {currentDepartment.icon} {currentDepartment.short_name}
            </span>
          )}
        </div>
      </div>

      {/* Notifications List */}
      <div className="card">
        {loading ? (
          <div style={{ padding: '48px 16px', textAlign: 'center', color: 'var(--text-muted)' }}>
            <div className="spinner" style={{ margin: '0 auto 12px' }} />
            Loading notification history...
          </div>
        ) : items.length === 0 ? (
          <div style={{ padding: '56px 20px', textAlign: 'center', color: 'var(--text-muted)' }}>
            <div style={{ fontSize: '36px', marginBottom: '8px' }}>🔔</div>
            <h3 style={{ color: 'var(--text-primary)', marginBottom: '6px' }}>
              No notifications found
            </h3>
            <p style={{ fontSize: '13px' }}>
              {readFilter === 'unread'
                ? 'You are all caught up! Switch to "All" to browse past operational events.'
                : 'Try clearing search or category filters to view more notifications.'}
            </p>
          </div>
        ) : (
          <div className="notif-page-list">
            {items.map((item) => {
              const meta = getNotificationCategoryMeta(item.category);
              return (
                <div
                  key={item.id}
                  className={`notif-page-row ${!item.is_read ? 'unread' : ''} notif-severity-${item.severity}`}
                  onClick={() => {
                    if (!item.is_read) handleToggleRead(item);
                    if (item.link) router.push(item.link);
                  }}
                >
                  <div className="notif-page-icon" title={meta.label}>
                    {meta.icon}
                  </div>

                  <div className="notif-page-content">
                    <div className="notif-page-top">
                      <span className="notif-page-title">{item.title}</span>
                      <span className={`notif-sev-pill sev-${item.severity}`}>
                        {item.severity}
                      </span>
                      <span className="notif-cat-pill">{meta.label}</span>
                      <span className="notif-dept-badge">{item.department}</span>
                      {item.entity_ref && item.link && (
                        <Link
                          href={item.link}
                          className="notif-entity-link"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (!item.is_read) markRead(item.id, true);
                          }}
                        >
                          {item.entity_ref} ↗
                        </Link>
                      )}
                    </div>

                    <div className="notif-page-msg">{item.message}</div>

                    <div className="notif-page-footer">
                      <span>
                        Actor: <strong>{item.is_self ? 'You' : item.actor_name || 'System'}</strong>
                      </span>
                      <span>·</span>
                      <span
                        title={formatUtcMinus5DateTime(item.created_at, { shortTz: true })}
                      >
                        {formatUsEasternRelativeTime(item.created_at)}
                      </span>
                      <span>·</span>
                      <span>
                        {formatUtcMinus5DateTime(item.created_at, {
                          includeSeconds: false,
                          shortTz: true,
                        })}
                      </span>
                    </div>
                  </div>

                  <div
                    className="notif-page-actions"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => handleToggleRead(item)}
                      title={item.is_read ? 'Mark as unread' : 'Mark as read'}
                    >
                      {item.is_read ? 'Mark Unread' : '✓ Mark Read'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => handleDismiss(item)}
                      title="Dismiss notification"
                      aria-label="Dismiss notification"
                    >
                      ✕
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <Pagination
          currentPage={page}
          totalPages={totalPages}
          totalItems={totalCount}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={(sz) => {
            setPageSize(sz);
            setPage(1);
          }}
          itemName="notifications"
        />
      </div>
    </div>
  );
}
