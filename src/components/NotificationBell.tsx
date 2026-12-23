'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/AuthContext';
import { useDepartment } from '@/contexts/DepartmentContext';
import {
  getNotificationCategoryMeta,
  type NotificationItem,
  useNotifications,
} from '@/contexts/NotificationContext';
import {
  formatUsEasternRelativeTime,
  formatUtcMinus5DateTime,
} from '@/lib/timezone';

type PopoverFilter =
  | 'all'
  | 'unread'
  | 'work_order'
  | 'status'
  | 'job_note'
  | 'assignment'
  | 'urgent';

const FILTER_TABS: { key: PopoverFilter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'unread', label: 'Unread' },
  { key: 'work_order', label: 'WOs' },
  { key: 'status', label: 'Status' },
  { key: 'job_note', label: 'Notes' },
  { key: 'assignment', label: 'Assign' },
  { key: 'urgent', label: 'Urgent' },
];

export function NotificationBell({
  variant = 'sidebar',
}: {
  variant?: 'sidebar' | 'mobile';
}) {
  const { unreadCount, urgentUnreadCount, isOpen, toggleOpen } = useNotifications();

  const badgeText = unreadCount > 99 ? '99+' : String(unreadCount);

  return (
    <button
      type="button"
      className={`notif-bell-btn notif-bell-${variant} ${isOpen ? 'active' : ''}`}
      onClick={toggleOpen}
      aria-label={`Notifications (${unreadCount} unread)`}
      aria-expanded={isOpen}
      title={
        unreadCount > 0
          ? `${unreadCount} unread notification${unreadCount === 1 ? '' : 's'}`
          : 'Notifications'
      }
    >
      <svg
        width={variant === 'mobile' ? 18 : 17}
        height={variant === 'mobile' ? 18 : 17}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
        <path d="M13.73 21a2 2 0 0 1-3.46 0" />
      </svg>

      {unreadCount > 0 && (
        <span
          className={`notif-bell-badge ${urgentUnreadCount > 0 ? 'urgent' : ''}`}
        >
          {badgeText}
        </span>
      )}
    </button>
  );
}

export function NotificationPopover() {
  const { user } = useAuth();
  const { activeDepartment, currentDepartment } = useDepartment();
  const router = useRouter();
  const {
    notifications,
    unreadCount,
    loading,
    isOpen,
    setIsOpen,
    muted,
    toggleMuted,
    soundEnabled,
    toggleSound,
    desktopEnabled,
    toggleDesktopEnabled,
    desktopStatus,
    requestDesktopPermission,
    sendTestAlert,
    refresh,
    markRead,
    markAllRead,
    dismiss,
  } = useNotifications();

  const [mounted, setMounted] = useState(false);
  const [filter, setFilter] = useState<PopoverFilter>('all');
  const [filteredItems, setFilteredItems] = useState<NotificationItem[] | null>(null);
  const [filterLoading, setFilterLoading] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  // Refresh latest feed whenever popover opens
  useEffect(() => {
    if (isOpen) {
      refresh();
    }
  }, [isOpen, refresh]);

  // Escape & outside-click handling
  useEffect(() => {
    if (!isOpen) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Element | null;
      if (!target) return;
      if (!target.closest('.notif-popover-panel') && !target.closest('.notif-bell-btn')) {
        setIsOpen(false);
      }
    };

    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onMouseDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onMouseDown);
    };
  }, [isOpen, setIsOpen]);

  // Fetch server-filtered results when switching beyond 'all'
  useEffect(() => {
    if (!isOpen || !user) return;
    if (filter === 'all') {
      setFilteredItems(null);
      return;
    }

    let cancelled = false;
    setFilterLoading(true);
    const params = new URLSearchParams({ limit: '25', offset: '0' });
    if (user.role === 'SUPER_ADMIN' && activeDepartment) {
      params.set('department', activeDepartment);
    }
    if (filter === 'unread') {
      params.set('unread', '1');
    } else if (filter === 'urgent') {
      params.set('severity', 'urgent');
    } else {
      params.set('category', filter);
    }

    fetch(`/api/notifications?${params.toString()}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!cancelled && data && Array.isArray(data.notifications)) {
          setFilteredItems(data.notifications);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setFilterLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, filter, user, activeDepartment, notifications]);

  const displayedItems = useMemo(() => {
    if (filter === 'all') return notifications;
    if (filteredItems) return filteredItems;
    return notifications.filter((n) => {
      if (filter === 'unread') return !n.is_read;
      if (filter === 'urgent') return n.severity === 'urgent';
      return n.category === filter;
    });
  }, [filter, notifications, filteredItems]);

  if (!mounted || !isOpen || !user) return null;

  return createPortal(
    <div
      className="notif-popover-panel"
      role="dialog"
      aria-label="Notifications panel"
    >
      <div className="notif-popover-header">
        <div className="notif-popover-title-row">
          <span style={{ fontSize: '15px', fontWeight: 700, color: 'var(--text-primary)' }}>
            Notifications
          </span>
          <span
            className="notif-dept-chip"
            style={{ borderColor: currentDepartment.color, color: currentDepartment.color }}
          >
            {user.role === 'SUPER_ADMIN' && activeDepartment === 'ALL'
              ? 'All Depts'
              : currentDepartment.short_name}
          </span>
          {unreadCount > 0 && (
            <span className="notif-unread-pill">{unreadCount} unread</span>
          )}
        </div>

        <div className="notif-popover-actions">
          <button
            type="button"
            className="notif-icon-action"
            onClick={toggleMuted}
            title={muted ? 'Unmute all live alerts' : 'Mute all live alerts'}
          >
            {muted ? '🔇' : '🔊'}
          </button>
          {unreadCount > 0 && (
            <button
              type="button"
              className="notif-text-action"
              onClick={() => markAllRead()}
            >
              Mark all read
            </button>
          )}
          <button
            type="button"
            className="notif-icon-action"
            onClick={() => setIsOpen(false)}
            aria-label="Close notifications"
          >
            ✕
          </button>
        </div>
      </div>

      <div className="notif-alert-bar">
        {desktopStatus === 'default' && (
          <>
            <span className="notif-alert-bar-text">Get alerts when minimized</span>
            <div className="notif-alert-bar-actions">
              <button
                type="button"
                className="notif-alert-cta"
                onClick={requestDesktopPermission}
              >
                Enable Desktop
              </button>
              <button
                type="button"
                className={`notif-alert-chip ${soundEnabled ? 'active' : 'muted'}`}
                onClick={toggleSound}
                title={soundEnabled ? 'Mute sound chime' : 'Enable sound chime'}
              >
                {soundEnabled ? '🔊 Sound' : '🔇 Sound'}
              </button>
              <button
                type="button"
                className="notif-alert-chip"
                onClick={sendTestAlert}
                title="Send a test notification & chime"
              >
                Test
              </button>
            </div>
          </>
        )}

        {desktopStatus === 'granted' && (
          <>
            <span className="notif-alert-bar-text">Background Alerts</span>
            <div className="notif-alert-bar-actions">
              <button
                type="button"
                className={`notif-alert-chip ${desktopEnabled ? 'active' : 'muted'}`}
                onClick={toggleDesktopEnabled}
                title={desktopEnabled ? 'Pause OS desktop popups' : 'Resume OS desktop popups'}
              >
                {desktopEnabled ? '🔔 Desktop On' : '🔕 Desktop Off'}
              </button>
              <button
                type="button"
                className={`notif-alert-chip ${soundEnabled ? 'active' : 'muted'}`}
                onClick={toggleSound}
                title={soundEnabled ? 'Mute sound chime' : 'Enable sound chime'}
              >
                {soundEnabled ? '🔊 Sound On' : '🔇 Sound Off'}
              </button>
              <button
                type="button"
                className="notif-alert-chip"
                onClick={sendTestAlert}
                title="Send a test notification & chime"
              >
                Test
              </button>
            </div>
          </>
        )}

        {desktopStatus === 'denied' && (
          <>
            <span
              className="notif-alert-chip warn"
              title="Notifications are blocked in your browser site settings. Click the lock/tune icon next to the URL to allow them. Sound & tab badges still work."
            >
              🚫 Desktop Blocked
            </span>
            <div className="notif-alert-bar-actions">
              <button
                type="button"
                className={`notif-alert-chip ${soundEnabled ? 'active' : 'muted'}`}
                onClick={toggleSound}
                title={soundEnabled ? 'Mute sound chime' : 'Enable sound chime'}
              >
                {soundEnabled ? '🔊 Sound On' : '🔇 Sound Off'}
              </button>
              <button
                type="button"
                className="notif-alert-chip"
                onClick={sendTestAlert}
                title="Send a test notification & chime"
              >
                Test
              </button>
            </div>
          </>
        )}

        {(desktopStatus === 'insecure' || desktopStatus === 'unsupported') && (
          <>
            <span
              className="notif-alert-chip muted"
              title="OS desktop popups require HTTPS or localhost. Sound chime, flashing tab title, and favicon badge still work."
            >
              {desktopStatus === 'insecure' ? '🔒 Desktop needs HTTPS' : '🖥️ Desktop N/A'}
            </span>
            <div className="notif-alert-bar-actions">
              <button
                type="button"
                className={`notif-alert-chip ${soundEnabled ? 'active' : 'muted'}`}
                onClick={toggleSound}
                title={soundEnabled ? 'Mute sound chime' : 'Enable sound chime'}
              >
                {soundEnabled ? '🔊 Sound On' : '🔇 Sound Off'}
              </button>
              <button
                type="button"
                className="notif-alert-chip"
                onClick={sendTestAlert}
                title="Send a test notification & chime"
              >
                Test
              </button>
            </div>
          </>
        )}
      </div>

      <div className="notif-filter-strip">
        {FILTER_TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            className={`notif-filter-chip ${filter === t.key ? 'active' : ''}`}
            onClick={() => setFilter(t.key)}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="notif-popover-list">
        {(loading || filterLoading) && displayedItems.length === 0 ? (
          <div className="notif-empty-state">
            <div className="spinner" style={{ margin: '0 auto 8px' }} />
            <span>Loading notifications...</span>
          </div>
        ) : displayedItems.length === 0 ? (
          <div className="notif-empty-state">
            <span style={{ fontSize: '24px', marginBottom: '6px', display: 'block' }}>🔔</span>
            <span>No notifications match this filter.</span>
          </div>
        ) : (
          displayedItems.map((item) => {
            const meta = getNotificationCategoryMeta(item.category);
            return (
              <div
                key={item.id}
                className={`notif-item ${!item.is_read ? 'unread' : ''} notif-severity-${item.severity}`}
                onClick={() => {
                  if (!item.is_read) markRead(item.id, true);
                  setIsOpen(false);
                  if (item.link) router.push(item.link);
                }}
              >
                <div className="notif-item-icon" title={meta.label}>
                  {meta.icon}
                </div>

                <div className="notif-item-body">
                  <div className="notif-item-title">{item.title}</div>
                  <div className="notif-item-msg">{item.message}</div>
                  <div className="notif-item-meta">
                    <span className="notif-actor-tag">
                      {item.is_self ? 'You' : item.actor_name || 'System'}
                    </span>
                    <span>·</span>
                    <span
                      title={formatUtcMinus5DateTime(item.created_at, { shortTz: true })}
                    >
                      {formatUsEasternRelativeTime(item.created_at)}
                    </span>
                    {user.role === 'SUPER_ADMIN' && (
                      <>
                        <span>·</span>
                        <span className="notif-mini-dept">{item.department}</span>
                      </>
                    )}
                  </div>
                </div>

                <div className="notif-item-controls" onClick={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    className={`notif-read-dot ${!item.is_read ? 'unread' : ''}`}
                    title={item.is_read ? 'Mark as unread' : 'Mark as read'}
                    aria-label={item.is_read ? 'Mark as unread' : 'Mark as read'}
                    onClick={() => markRead(item.id, !item.is_read)}
                  />
                  <button
                    type="button"
                    className="notif-dismiss-btn"
                    title="Dismiss notification"
                    aria-label="Dismiss notification"
                    onClick={() => dismiss(item.id)}
                  >
                    ✕
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      <div className="notif-popover-footer">
        <Link
          href="/notifications"
          className="notif-view-all-link"
          onClick={() => setIsOpen(false)}
        >
          View All Notifications →
        </Link>
      </div>
    </div>,
    document.body
  );
}
