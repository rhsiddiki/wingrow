'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/AuthContext';
import { useDepartment } from '@/contexts/DepartmentContext';
import {
  formatUsEasternRelativeTime,
  formatUtcMinus5DateTime,
  getUtcMinus5DateTimeStr,
} from '@/lib/timezone';
import {
  type DesktopAlertStatus,
  getDesktopAlertStatus,
  playNotificationChime,
  requestDesktopAlertPermission,
  showDesktopNotification,
  unlockNotificationAudio,
  updateFaviconBadge,
} from '@/lib/browserAlerts';

export interface NotificationItem {
  id: number;
  department: string;
  category: string;
  severity: 'info' | 'success' | 'warning' | 'urgent' | string;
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

interface ToastNotification {
  toastKey: string;
  item: NotificationItem;
}

interface NotificationContextType {
  notifications: NotificationItem[];
  unreadCount: number;
  urgentUnreadCount: number;
  todayCount: number;
  loading: boolean;
  isOpen: boolean;
  setIsOpen: (open: boolean) => void;
  toggleOpen: () => void;
  muted: boolean;
  toggleMuted: () => void;
  soundEnabled: boolean;
  toggleSound: () => void;
  desktopEnabled: boolean;
  toggleDesktopEnabled: () => void;
  desktopStatus: DesktopAlertStatus;
  requestDesktopPermission: () => Promise<DesktopAlertStatus>;
  sendTestAlert: () => void;
  refresh: () => Promise<void>;
  markRead: (id: number, read: boolean) => Promise<void>;
  markAllRead: (departmentOverride?: string) => Promise<void>;
  dismiss: (id: number) => Promise<void>;
}

const NotificationContext = createContext<NotificationContextType>({
  notifications: [],
  unreadCount: 0,
  urgentUnreadCount: 0,
  todayCount: 0,
  loading: false,
  isOpen: false,
  setIsOpen: () => {},
  toggleOpen: () => {},
  muted: false,
  toggleMuted: () => {},
  soundEnabled: true,
  toggleSound: () => {},
  desktopEnabled: true,
  toggleDesktopEnabled: () => {},
  desktopStatus: 'default',
  requestDesktopPermission: async () => 'default',
  sendTestAlert: () => {},
  refresh: async () => {},
  markRead: async () => {},
  markAllRead: async () => {},
  dismiss: async () => {},
});

const MUTED_STORAGE_KEY = 'winops_notif_toasts_muted';
const SOUND_STORAGE_KEY = 'winops_notif_sound_enabled';
const DESKTOP_STORAGE_KEY = 'winops_notif_desktop_enabled';
const LAST_ALERTED_KEY_PREFIX = 'winops_notif_last_alerted_id_';
const BASE_TITLE = 'WinGrow - Operations Platform';

function formatBadgeTitle(unread: number, hasUrgent: boolean): string {
  if (unread <= 0) return BASE_TITLE;
  return `(${unread}${hasUrgent ? '!' : ''}) ${BASE_TITLE}`;
}

export function getNotificationCategoryMeta(category: string): {
  icon: string;
  label: string;
} {
  switch (category) {
    case 'work_order':
      return { icon: '📋', label: 'Work Order' };
    case 'status':
      return { icon: '🔄', label: 'Status' };
    case 'job_note':
      return { icon: '💬', label: 'Job Note' };
    case 'assignment':
      return { icon: '👤', label: 'Assignment' };
    case 'payment':
      return { icon: '💳', label: 'Payment' };
    case 'issue':
      return { icon: '⚠️', label: 'Issue / Escalation' };
    case 'cancellation':
      return { icon: '🚫', label: 'Cancellation' };
    case 'revert':
      return { icon: '↩️', label: 'Stage Revert' };
    case 'financial':
      return { icon: '💲', label: 'Financial' };
    case 'planning':
      return { icon: '📌', label: 'Planning' };
    case 'it_task':
      return { icon: '💻', label: 'IT Task' };
    case 'permit':
      return { icon: '📑', label: 'Permit' };
    case 'contractor':
      return { icon: '👷', label: 'Contractor' };
    case 'admin':
      return { icon: '🏛️', label: 'System / Admin' };
    default:
      return { icon: '🔔', label: 'Alert' };
  }
}

export function NotificationProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const { activeDepartment } = useDepartment();
  const router = useRouter();

  const [mounted, setMounted] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [urgentUnreadCount, setUrgentUnreadCount] = useState(0);
  const [todayCount, setTodayCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [muted, setMuted] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [desktopEnabled, setDesktopEnabled] = useState(true);
  const [desktopStatus, setDesktopStatus] = useState<DesktopAlertStatus>('default');
  const [toasts, setToasts] = useState<ToastNotification[]>([]);

  const lastSeenMaxIdRef = useRef<number | null>(null);
  const mutedRef = useRef(false);
  const soundEnabledRef = useRef(true);
  const desktopEnabledRef = useRef(true);
  const inFlightRef = useRef(false);
  const unreadCountRef = useRef(0);
  const urgentUnreadCountRef = useRef(0);
  const flashTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const isFlashingRef = useRef(false);
  const toastTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  const stopTitleFlash = useCallback((restoreTitle = true) => {
    if (flashTimerRef.current) {
      clearInterval(flashTimerRef.current);
      flashTimerRef.current = null;
    }
    isFlashingRef.current = false;
    if (restoreTitle && typeof document !== 'undefined') {
      document.title = formatBadgeTitle(
        unreadCountRef.current,
        urgentUnreadCountRef.current > 0
      );
    }
  }, []);

  const startTitleFlash = useCallback(
    (nextUnread: number, hasUrgent: boolean) => {
      if (typeof document === 'undefined') return;
      stopTitleFlash(false);
      isFlashingRef.current = true;
      const alertTitle = hasUrgent
        ? `🚨 Urgent Alert! (${Math.max(nextUnread, 1)}) — WinGrow`
        : `🔔 New Alert! (${Math.max(nextUnread, 1)}) — WinGrow`;
      const normalTitle = formatBadgeTitle(Math.max(nextUnread, 1), hasUrgent);
      let showAlert = true;
      document.title = alertTitle;
      flashTimerRef.current = setInterval(() => {
        if (typeof document === 'undefined') return;
        showAlert = !showAlert;
        document.title = showAlert ? alertTitle : normalTitle;
      }, 1200);
    },
    [stopTitleFlash]
  );

  useEffect(() => {
    setMounted(true);
    try {
      const savedMuted = localStorage.getItem(MUTED_STORAGE_KEY) === '1';
      setMuted(savedMuted);
      mutedRef.current = savedMuted;

      const savedSound = localStorage.getItem(SOUND_STORAGE_KEY);
      const nextSound = savedSound === null ? true : savedSound === '1';
      setSoundEnabled(nextSound);
      soundEnabledRef.current = nextSound;

      const savedDesktop = localStorage.getItem(DESKTOP_STORAGE_KEY);
      const nextDesktop = savedDesktop === null ? true : savedDesktop === '1';
      setDesktopEnabled(nextDesktop);
      desktopEnabledRef.current = nextDesktop;
    } catch {
      // Ignore storage access errors
    }

    setDesktopStatus(getDesktopAlertStatus());

    const handleFirstInteraction = () => {
      unlockNotificationAudio();
      window.removeEventListener('pointerdown', handleFirstInteraction);
      window.removeEventListener('keydown', handleFirstInteraction);
    };
    window.addEventListener('pointerdown', handleFirstInteraction, { passive: true });
    window.addEventListener('keydown', handleFirstInteraction, { passive: true });

    const handleStorageSync = (e: StorageEvent) => {
      if (e.key === MUTED_STORAGE_KEY) {
        const next = e.newValue === '1';
        setMuted(next);
        mutedRef.current = next;
      } else if (e.key === SOUND_STORAGE_KEY) {
        const next = e.newValue === null ? true : e.newValue === '1';
        setSoundEnabled(next);
        soundEnabledRef.current = next;
      } else if (e.key === DESKTOP_STORAGE_KEY) {
        const next = e.newValue === null ? true : e.newValue === '1';
        setDesktopEnabled(next);
        desktopEnabledRef.current = next;
      }
    };
    window.addEventListener('storage', handleStorageSync);

    return () => {
      window.removeEventListener('pointerdown', handleFirstInteraction);
      window.removeEventListener('keydown', handleFirstInteraction);
      window.removeEventListener('storage', handleStorageSync);
      toastTimersRef.current.forEach((t) => clearTimeout(t));
      toastTimersRef.current.clear();
      stopTitleFlash(false);
    };
  }, [stopTitleFlash]);

  // Reset baseline when user or active department changes
  useEffect(() => {
    lastSeenMaxIdRef.current = null;
    if (!user) {
      setToasts([]);
      setNotifications([]);
      setUnreadCount(0);
      setUrgentUnreadCount(0);
      setTodayCount(0);
      setIsOpen(false);
      unreadCountRef.current = 0;
      urgentUnreadCountRef.current = 0;
      stopTitleFlash(false);
      if (typeof document !== 'undefined') {
        document.title = BASE_TITLE;
        updateFaviconBadge(0, false);
      }
    }
  }, [user?.id, activeDepartment, stopTitleFlash]);

  // Keep refs & tab badge/favicon synced with unread counts
  useEffect(() => {
    unreadCountRef.current = unreadCount;
    urgentUnreadCountRef.current = urgentUnreadCount;
    if (!user) return;
    if (!isFlashingRef.current && typeof document !== 'undefined') {
      document.title = formatBadgeTitle(unreadCount, urgentUnreadCount > 0);
    }
    updateFaviconBadge(unreadCount, urgentUnreadCount > 0);
  }, [user, unreadCount, urgentUnreadCount]);

  const dismissToast = useCallback((toastKey: string) => {
    const t = toastTimersRef.current.get(toastKey);
    if (t) {
      clearTimeout(t);
      toastTimersRef.current.delete(toastKey);
    }
    setToasts((prev) => prev.filter((x) => x.toastKey !== toastKey));
  }, []);

  const pushToasts = useCallback(
    (items: NotificationItem[], force = false) => {
      if ((!force && mutedRef.current) || items.length === 0) return;
      const slice = items.slice(0, 3);
      setToasts((prev) => {
        const existingIds = new Set(prev.map((p) => p.item.id));
        const additions: ToastNotification[] = [];
        for (const item of slice) {
          if (existingIds.has(item.id)) continue;
          const toastKey = `notif-toast-${item.id}-${Date.now()}`;
          additions.push({ toastKey, item });
          const timer = setTimeout(() => {
            dismissToast(toastKey);
          }, 6000);
          toastTimersRef.current.set(toastKey, timer);
        }
        return [...additions, ...prev].slice(0, 3);
      });
    },
    [dismissToast]
  );

  const markRead = useCallback(
    async (id: number, read: boolean) => {
      if (id <= 0) return;
      let delta = 0;
      let urgentDelta = 0;
      setNotifications((prev) =>
        prev.map((n) => {
          if (n.id !== id) return n;
          if (n.is_read !== read) {
            delta = read ? -1 : 1;
            if (n.severity === 'urgent') urgentDelta = delta;
          }
          return { ...n, is_read: read };
        })
      );
      if (delta !== 0) {
        setUnreadCount((c) => Math.max(0, c + delta));
        if (urgentDelta !== 0) {
          setUrgentUnreadCount((c) => Math.max(0, c + urgentDelta));
        }
      }

      try {
        await fetch(`/api/notifications/${id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ read }),
        });
      } catch {
        // Ignore transient failure; next poll reconciles state
      }
    },
    []
  );

  const dispatchBackgroundAlerts = useCallback(
    (newlyArrived: NotificationItem[], nextUnread: number, userId: number) => {
      if (newlyArrived.length === 0 || mutedRef.current) return;

      const maxNewId = Math.max(...newlyArrived.map((n) => n.id));
      let alreadyAlertedElsewhere = false;
      try {
        const storageKey = `${LAST_ALERTED_KEY_PREFIX}${userId}`;
        const prevAlerted = Number(localStorage.getItem(storageKey) || '0');
        if (maxNewId <= prevAlerted) {
          alreadyAlertedElsewhere = true;
        } else {
          localStorage.setItem(storageKey, String(maxNewId));
        }
      } catch {
        // Ignore storage errors
      }

      pushToasts(newlyArrived);

      if (alreadyAlertedElsewhere) return;

      const hasUrgent = newlyArrived.some(
        (n) => n.severity === 'urgent' || n.severity === 'warning'
      );

      let chimePlayed = false;
      if (soundEnabledRef.current) {
        chimePlayed = playNotificationChime(hasUrgent ? 'urgent' : 'info');
      }

      const isOutOfFocus =
        typeof document !== 'undefined' && (document.hidden || !document.hasFocus());

      if (
        isOutOfFocus &&
        desktopEnabledRef.current &&
        getDesktopAlertStatus() === 'granted'
      ) {
        if (newlyArrived.length === 1) {
          const item = newlyArrived[0];
          const meta = getNotificationCategoryMeta(item.category);
          showDesktopNotification({
            title: `${meta.icon} ${item.title}`,
            body: `${item.message}\n${item.actor_name || 'System'} · ${item.department}`,
            tag: `wingrow-notif-${item.id}`,
            urgent: item.severity === 'urgent',
            silent: chimePlayed,
            onClick: () => {
              if (!item.is_read) markRead(item.id, true);
              if (item.link) router.push(item.link);
            },
          });
        } else {
          const topTitles = newlyArrived
            .slice(0, 2)
            .map((n) => `• ${n.title}`)
            .join('\n');
          const extra =
            newlyArrived.length > 2 ? `\n+ ${newlyArrived.length - 2} more alerts` : '';
          showDesktopNotification({
            title: `🔔 ${newlyArrived.length} New WinGrow Alerts`,
            body: `${topTitles}${extra}`,
            tag: `wingrow-notif-batch-${maxNewId}`,
            urgent: hasUrgent,
            silent: chimePlayed,
            onClick: () => {
              router.push('/notifications');
            },
          });
        }
      }

      if (isOutOfFocus) {
        startTitleFlash(nextUnread, hasUrgent);
      }
    },
    [pushToasts, markRead, router, startTitleFlash]
  );

  const fetchFeed = useCallback(
    async (showLoader = false) => {
      if (!user) return;
      if (!showLoader && inFlightRef.current) return;
      inFlightRef.current = true;
      if (showLoader) setLoading(true);

      try {
        const deptQuery =
          user.role === 'SUPER_ADMIN' && activeDepartment ? activeDepartment : '';
        const params = new URLSearchParams({ limit: '30', offset: '0' });
        if (deptQuery) params.set('department', deptQuery);

        const res = await fetch(`/api/notifications?${params.toString()}`, {
          cache: 'no-store',
        });
        if (!res.ok) return;
        const data = await res.json();

        const list: NotificationItem[] = Array.isArray(data.notifications)
          ? data.notifications
          : [];
        const nextUnread = Number(data.unreadCount || 0);
        const nextUrgent = Number(data.urgentUnreadCount || 0);
        const nextToday = Number(data.todayCount || 0);

        setNotifications(list);
        setUnreadCount(nextUnread);
        setUrgentUnreadCount(nextUrgent);
        setTodayCount(nextToday);
        unreadCountRef.current = nextUnread;
        urgentUnreadCountRef.current = nextUrgent;

        const latestId = Number(data.latestId || 0);
        if (lastSeenMaxIdRef.current === null) {
          lastSeenMaxIdRef.current = latestId;
        } else if (latestId > lastSeenMaxIdRef.current) {
          const prevSeen = lastSeenMaxIdRef.current;
          const newlyArrived = list.filter((n) => n.id > prevSeen && !n.is_read);
          lastSeenMaxIdRef.current = latestId;
          if (newlyArrived.length > 0) {
            dispatchBackgroundAlerts(newlyArrived, nextUnread, user.id);
          }
        }
      } catch {
        // Silent background poll resilience
      } finally {
        inFlightRef.current = false;
        if (showLoader) setLoading(false);
      }
    },
    [user, activeDepartment, dispatchBackgroundAlerts]
  );

  const fetchFeedRef = useRef(fetchFeed);
  useEffect(() => {
    fetchFeedRef.current = fetchFeed;
  }, [fetchFeed]);

  // Initial fetch + department change fetch
  useEffect(() => {
    if (!user) return;
    fetchFeed(true);
  }, [user?.id, activeDepartment, fetchFeed]);

  // Continuous 15s background polling (even when minimized/hidden) via Blob Worker with fallback
  useEffect(() => {
    if (!user) return;

    let worker: Worker | null = null;
    let workerUrl: string | null = null;
    let fallbackInterval: ReturnType<typeof setInterval> | null = null;

    try {
      const workerCode = `setInterval(function(){ postMessage('tick'); }, 15000);`;
      const blob = new Blob([workerCode], { type: 'application/javascript' });
      workerUrl = URL.createObjectURL(blob);
      worker = new Worker(workerUrl);
      worker.onmessage = () => {
        fetchFeedRef.current(false);
      };
      worker.onerror = () => {
        if (!fallbackInterval) {
          fallbackInterval = setInterval(() => {
            fetchFeedRef.current(false);
          }, 15000);
        }
      };
    } catch {
      fallbackInterval = setInterval(() => {
        fetchFeedRef.current(false);
      }, 15000);
    }

    const handleVisibilityOrFocus = () => {
      setDesktopStatus(getDesktopAlertStatus());
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        stopTitleFlash(true);
        fetchFeedRef.current(false);
      }
    };

    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);

    return () => {
      if (worker) worker.terminate();
      if (workerUrl) URL.revokeObjectURL(workerUrl);
      if (fallbackInterval) clearInterval(fallbackInterval);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
    };
  }, [user?.id, stopTitleFlash]);

  const toggleOpen = useCallback(() => {
    setIsOpen((prev) => !prev);
  }, []);

  const toggleMuted = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      mutedRef.current = next;
      try {
        localStorage.setItem(MUTED_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const toggleSound = useCallback(() => {
    unlockNotificationAudio();
    setSoundEnabled((prev) => {
      const next = !prev;
      soundEnabledRef.current = next;
      try {
        localStorage.setItem(SOUND_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // ignore
      }
      if (next) {
        playNotificationChime('info');
      }
      return next;
    });
  }, []);

  const toggleDesktopEnabled = useCallback(() => {
    setDesktopEnabled((prev) => {
      const next = !prev;
      desktopEnabledRef.current = next;
      try {
        localStorage.setItem(DESKTOP_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const requestDesktopPermission = useCallback(async (): Promise<DesktopAlertStatus> => {
    unlockNotificationAudio();
    const status = await requestDesktopAlertPermission();
    setDesktopStatus(status);
    if (status === 'granted') {
      desktopEnabledRef.current = true;
      setDesktopEnabled(true);
      try {
        localStorage.setItem(DESKTOP_STORAGE_KEY, '1');
      } catch {
        // ignore
      }
      showDesktopNotification({
        title: '🔔 WinGrow Desktop Alerts Enabled',
        body: 'You will now be notified even when your browser is minimized or in the background.',
        tag: 'wingrow-desktop-enabled',
        silent: false,
      });
    }
    return status;
  }, []);

  const sendTestAlert = useCallback(() => {
    unlockNotificationAudio();
    const chimePlayed = soundEnabledRef.current ? playNotificationChime('info') : false;

    const synthetic: NotificationItem = {
      id: -Date.now(),
      department: activeDepartment || 'PRESERVATION',
      category: 'general',
      severity: 'info',
      title: 'Test Notification Alert',
      message: 'WinGrow background alerts are active and working.',
      link: '/notifications',
      entity_type: null,
      entity_id: null,
      entity_ref: null,
      actor_id: user?.id ?? null,
      actor_name: user?.name || 'System',
      target_roles: '',
      target_user_id: user?.id ?? null,
      source_history_id: null,
      created_at: getUtcMinus5DateTimeStr(),
      is_read: false,
      is_self: true,
    };

    pushToasts([synthetic], true);

    if (getDesktopAlertStatus() === 'granted') {
      showDesktopNotification({
        title: '🔔 WinGrow Test Notification',
        body: 'Background alerts are working! Clicking a desktop notification brings WinGrow into focus.',
        tag: 'wingrow-test-alert',
        silent: chimePlayed,
        onClick: () => {
          router.push('/notifications');
        },
      });
    }
  }, [activeDepartment, user?.id, user?.name, pushToasts, router]);

  const markAllRead = useCallback(
    async (departmentOverride?: string) => {
      const dept =
        departmentOverride ||
        (user?.role === 'SUPER_ADMIN' ? activeDepartment : undefined);

      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
      setUnreadCount(0);
      setUrgentUnreadCount(0);
      stopTitleFlash(true);

      try {
        const res = await fetch('/api/notifications', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'mark_all_read', department: dept }),
        });
        if (res.ok) {
          const data = await res.json();
          if (typeof data.unreadCount === 'number') {
            setUnreadCount(data.unreadCount);
            setUrgentUnreadCount(Number(data.urgentUnreadCount || 0));
          }
        }
      } catch {
        fetchFeed(false);
      }
    },
    [user?.role, activeDepartment, fetchFeed, stopTitleFlash]
  );

  const dismiss = useCallback(
    async (id: number) => {
      let wasUnread = false;
      let wasUrgent = false;
      setNotifications((prev) => {
        const found = prev.find((n) => n.id === id);
        if (found && !found.is_read) {
          wasUnread = true;
          wasUrgent = found.severity === 'urgent';
        }
        return prev.filter((n) => n.id !== id);
      });
      if (wasUnread) {
        setUnreadCount((c) => Math.max(0, c - 1));
        if (wasUrgent) setUrgentUnreadCount((c) => Math.max(0, c - 1));
      }

      try {
        await fetch(`/api/notifications/${id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ dismissed: true }),
        });
      } catch {
        fetchFeed(false);
      }
    },
    [fetchFeed]
  );

  return (
    <NotificationContext.Provider
      value={{
        notifications,
        unreadCount,
        urgentUnreadCount,
        todayCount,
        loading,
        isOpen,
        setIsOpen,
        toggleOpen,
        muted,
        toggleMuted,
        soundEnabled,
        toggleSound,
        desktopEnabled,
        toggleDesktopEnabled,
        desktopStatus,
        requestDesktopPermission,
        sendTestAlert,
        refresh: () => fetchFeed(true),
        markRead,
        markAllRead,
        dismiss,
      }}
    >
      {children}

      {mounted &&
        toasts.length > 0 &&
        createPortal(
          <div className="notif-toast-stack" role="region" aria-label="Live notifications">
            {toasts.map(({ toastKey, item }) => {
              const meta = getNotificationCategoryMeta(item.category);
              return (
                <div
                  key={toastKey}
                  className={`notif-toast-card notif-severity-${item.severity}`}
                  onClick={() => {
                    dismissToast(toastKey);
                    if (!item.is_read && item.id > 0) markRead(item.id, true);
                    if (item.link) router.push(item.link);
                  }}
                >
                  <div className="notif-toast-icon">{meta.icon}</div>
                  <div className="notif-toast-body">
                    <div className="notif-toast-title">{item.title}</div>
                    <div className="notif-toast-msg">{item.message}</div>
                    <div
                      className="notif-toast-meta"
                      title={formatUtcMinus5DateTime(item.created_at, { shortTz: true })}
                    >
                      <span>{item.actor_name || 'System'}</span>
                      <span>·</span>
                      <span>{formatUsEasternRelativeTime(item.created_at)}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="notif-toast-close"
                    aria-label="Dismiss toast"
                    onClick={(e) => {
                      e.stopPropagation();
                      dismissToast(toastKey);
                    }}
                  >
                    ✕
                  </button>
                </div>
              );
            })}
          </div>,
          document.body
        )}
    </NotificationContext.Provider>
  );
}

export function useNotifications() {
  return useContext(NotificationContext);
}
