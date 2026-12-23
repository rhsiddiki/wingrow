'use client';

import { useState, useEffect, useCallback } from 'react';
import { usePathname } from 'next/navigation';
import Link from 'next/link';
import { AuthProvider, useAuth, isAdmin, isHod } from '@/contexts/AuthContext';
import { DepartmentProvider, useDepartment } from '@/contexts/DepartmentContext';
import DepartmentSwitcher from '@/components/DepartmentSwitcher';
import ThemeToggle from '@/components/ThemeToggle';
import { NotificationProvider, useNotifications } from '@/contexts/NotificationContext';
import { NotificationBell, NotificationPopover } from '@/components/NotificationBell';

const SIDEBAR_COLLAPSED_KEY = 'wingrow_sidebar_collapsed';

interface SidebarProps {
  mobileOpen: boolean;
  onCloseMobile: () => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
}

function Sidebar({ mobileOpen, onCloseMobile, collapsed, onToggleCollapse }: SidebarProps) {
  const { user, logout } = useAuth();
  const { activeDepartment, currentDepartment } = useDepartment();
  const { unreadCount } = useNotifications();
  const pathname = usePathname();
  const [openMenus, setOpenMenus] = useState<Record<string, boolean>>({});
  const [spamCount, setSpamCount] = useState<number>(0);

  const canSeePreservationSpam = Boolean(
    user &&
    activeDepartment === 'PRESERVATION' &&
    ['SUPER_ADMIN', 'HOD', 'MANAGER', 'BDO_MANAGER', 'CRO'].includes(user.role)
  );

  useEffect(() => {
    if (!canSeePreservationSpam) {
      setSpamCount(0);
      return;
    }
    let active = true;
    const loadCount = async () => {
      try {
        const res = await fetch('/api/work-orders/spam?count_only=1');
        if (res.ok && active) {
          const data = await res.json();
          setSpamCount(data?.counts?.spam || 0);
        }
      } catch {
        // ignore
      }
    };
    loadCount();
    const timer = setInterval(loadCount, 45000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [canSeePreservationSpam, pathname]);

  useEffect(() => {
    setOpenMenus((prev) => {
      const next = { ...prev };
      let changed = false;
      if (pathname === '/work-orders' || pathname.startsWith('/work-orders/')) {
        if (!next['/work-orders']) {
          next['/work-orders'] = true;
          changed = true;
        }
      }
      if (pathname === '/reports' || pathname.startsWith('/reports/')) {
        if (!next['/reports']) {
          next['/reports'] = true;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [pathname]);

  const toggleSubMenu = useCallback((key: string) => {
    setOpenMenus((prev) => ({
      ...prev,
      [key]: !prev[key],
    }));
  }, []);

  if (!user) return null;

  interface NavItem {
    href: string;
    icon: string;
    label: string;
    badge?: number;
    subItems?: { href: string; icon: string; label: string; badge?: number }[];
  }

  let navItems: NavItem[] = [];

  if (activeDepartment === 'RESIDENTIAL_DEVELOPMENT') {
    navItems = [
      { href: '/dashboard', icon: '🏡', label: 'RD Overview' },
      { href: '/notifications', icon: '🔔', label: 'Notifications', badge: unreadCount },
      { href: '/work-orders', icon: '🏗️', label: 'Projects & Jobs' },
      { href: '/planning', icon: '📌', label: 'Planning' },
      { href: '/payments', icon: '💳', label: 'Payment Requests' },
      { href: '/rd/permits', icon: '📑', label: 'Plans & Permits' },
      { href: '/rd/contractors', icon: '👷', label: 'Contractors & Crews' },
      ...(isAdmin(user.role) ? [
        { href: '/analytics', icon: '🤖', label: 'AI Analytics' },
        { href: '/reports', icon: '📈', label: 'RD Reports' },
      ] : []),
      ...(isHod(user.role) ? [
        { href: '/rd/ppw-webhook', icon: '⚡', label: 'PPW Webhook' },
      ] : []),
    ];
  } else if (activeDepartment === 'COMMERCIAL') {
    navItems = [
      { href: '/dashboard', icon: '🏢', label: 'Commercial Overview' },
      { href: '/notifications', icon: '🔔', label: 'Notifications', badge: unreadCount },
      { href: '/work-orders', icon: '💼', label: 'Commercial Projects' },
      { href: '/planning', icon: '📌', label: 'Planning' },
      { href: '/payments', icon: '💳', label: 'Payment Requests' },
      { href: '/commercial/bids', icon: '📝', label: 'Bids & Proposals' },
      { href: '/commercial/subcontractors', icon: '🤝', label: 'Trade Subcontractors' },
      ...(isAdmin(user.role) ? [
        { href: '/analytics', icon: '🤖', label: 'AI Analytics' },
        { href: '/reports', icon: '📈', label: 'Commercial Reports' },
      ] : []),
    ];
  } else if (activeDepartment === 'IT_SYSTEMS') {
    navItems = [
      { href: '/dashboard', icon: '💻', label: 'IT Operations Hub' },
      { href: '/notifications', icon: '🔔', label: 'Notifications', badge: unreadCount },
      { href: '/planning', icon: '📌', label: 'Planning' },
      { href: '/admin/departments', icon: '🏛️', label: 'Departments' },
      { href: '/admin/users', icon: '👥', label: 'Users & Staff' },
      { href: '/admin/llcs', icon: '🏢', label: 'LLCs & Integrations' },
      { href: '/admin/communications', icon: '⚙️', label: 'Comm Settings' },
      ...(isHod(user.role) ? [
        { href: '/admin/api-urls', icon: '🔌', label: 'API URLs & Docs' },
      ] : []),
      ...(isAdmin(user.role) ? [
        { href: '/analytics', icon: '🤖', label: 'AI Analytics' },
        { href: '/teams-simulator', icon: '💬', label: 'Teams Chat' },
      ] : []),
    ];
  } else {
    // PRESERVATION
    navItems = [
      { href: '/dashboard', icon: '📊', label: 'Dashboard' },
      { href: '/notifications', icon: '🔔', label: 'Notifications', badge: unreadCount },
      {
        href: '/work-orders',
        icon: '📋',
        label: 'Work Orders',
        subItems: user.role !== 'BDO' ? [
          { href: '/work-orders', icon: '📁', label: 'All Work Orders' },
          { href: '/work-orders/imported-today', icon: '📥', label: 'Imported Today' },
          ...(canSeePreservationSpam ? [
            { href: '/work-orders/spam', icon: '🗑️', label: 'Spam / Failed Imports', badge: spamCount > 0 ? spamCount : undefined },
          ] : []),
        ] : undefined,
      },
      { href: '/planning', icon: '📌', label: 'Planning' },
      ...(user.role !== 'BDO' ? [
        { href: '/payments', icon: '💳', label: 'Payment Requests' },
      ] : []),
      ...((isAdmin(user.role) || user.role === 'CRO') ? [
        { href: '/preservation/contractors', icon: '👷', label: 'Contractors & Crews' },
      ] : []),
      ...(user.role !== 'BDO' ? [
        { href: '/communications', icon: '📡', label: 'Communications' },
      ] : []),
      ...((isAdmin(user.role) || user.role === 'BDO') ? [
        {
          href: '/reports',
          icon: '📈',
          label: 'Reports',
          subItems: isAdmin(user.role) ? [
            { href: '/reports', icon: '📊', label: 'Standard Reports' },
            { href: '/reports/daily', icon: '📅', label: 'Daily Reporting' },
            { href: '/reports/pp', icon: '📑', label: 'P&P Reporting' },
            { href: '/reports/submitted', icon: '✅', label: 'Submitted WOs' },
          ] : undefined,
        },
      ] : []),
      ...(isAdmin(user.role) ? [
        { href: '/analytics', icon: '🤖', label: 'AI Analytics' },
        { href: '/teams-simulator', icon: '💬', label: 'Teams Chat' },
      ] : []),
    ];
  }

  const adminItems = [
    { href: '/analytics', icon: '🤖', label: 'AI Analytics' },
    { href: '/admin/departments', icon: '🏛️', label: 'Departments' },
    { href: '/admin/users', icon: '👥', label: 'Users' },
    { href: '/admin/teams', icon: '🛡️', label: 'Teams' },
    { href: '/admin/clients', icon: '🏢', label: 'Clients' },
    { href: '/admin/llcs', icon: '🏛️', label: 'LLCs' },
    { href: '/admin/communications', icon: '⚙️', label: 'Comm Settings' },
    ...(isHod(user.role) ? [
      { href: '/admin/api-urls', icon: '🔌', label: 'API URLs & Docs' },
    ] : []),
  ];

  const roleLabel: Record<string, string> = {
    SUPER_ADMIN: 'Super Admin',
    HOD: 'Head of Department',
    MANAGER: 'Manager',
    BDO_MANAGER: 'BDO Manager',
    BDO: 'BDO Member',
    CRO: 'CRO Member',
    ACCOUNTS: 'Accounts & Compliance',
    OFFICER: 'IT Officer',
  };

  const initials = user.name.split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2);

  return (
    <aside className={`sidebar ${mobileOpen ? 'mobile-open' : ''} ${collapsed ? 'collapsed' : ''}`}>
      <div className="sidebar-header">
        <div className="sidebar-logo">W</div>
        {!collapsed && (
          <div className="sidebar-brand">
            <h1>WinGrow</h1>
            <span>Operations Platform</span>
          </div>
        )}
        <div
          style={{
            marginLeft: collapsed ? 0 : 'auto',
            display: 'flex',
            alignItems: 'center',
            gap: '4px',
          }}
        >
          <NotificationBell variant="sidebar" />
          <button
            type="button"
            className="btn btn-ghost btn-icon mobile-only"
            onClick={onCloseMobile}
            style={{ fontSize: '18px', padding: '4px' }}
            title="Close Menu"
          >
            ✕
          </button>
        </div>
      </div>

      {/* Department Selector */}
      <div style={{ padding: collapsed ? '10px 8px 4px 8px' : '10px 14px 4px 14px', display: 'flex', justifyContent: 'center' }}>
        {collapsed ? (
          <button
            type="button"
            className="sidebar-dept-mini"
            onClick={onToggleCollapse}
            title={`${currentDepartment.name} — Click to expand sidebar`}
            aria-label={`${currentDepartment.name} — Expand sidebar`}
            style={{
              background: `${currentDepartment.color}18`,
              border: `1px solid ${currentDepartment.color}40`,
              color: currentDepartment.color,
            }}
          >
            <span>{currentDepartment.icon}</span>
          </button>
        ) : (
          <DepartmentSwitcher />
        )}
      </div>

      <nav className="sidebar-nav">
        <div className="nav-section">
          <div className="nav-section-label" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span>{currentDepartment.short_name} Menu</span>
            <span style={{ fontSize: '10px', color: currentDepartment.color, fontWeight: 700 }}>● Active</span>
          </div>
          {navItems.map(item => {
            const hasSubItems = Boolean(item.subItems && item.subItems.length > 0);
            const isExpanded = Boolean(openMenus[item.href]);
            const hasActiveSub = item.subItems ? item.subItems.some(sub => pathname === sub.href) : false;
            const isItemActive = item.href === '/dashboard'
              ? pathname === '/dashboard'
              : item.subItems
                ? pathname === item.href || (pathname.startsWith(item.href + '/') && !hasActiveSub)
                : pathname.startsWith(item.href);
            return (
              <div key={item.href} style={{ marginBottom: '2px' }}>
                {hasSubItems ? (
                  <button
                    type="button"
                    onClick={() => toggleSubMenu(item.href)}
                    aria-expanded={isExpanded}
                    title={collapsed ? item.label : undefined}
                    className={`nav-item nav-item-parent ${isItemActive || hasActiveSub ? 'active' : ''}`}
                  >
                    <span className="nav-icon">{item.icon}</span>
                    <span className="nav-label">{item.label}</span>
                    <span className={`nav-chevron ${isExpanded ? 'open' : ''}`} aria-hidden="true">▸</span>
                  </button>
                ) : (
                  <Link
                    href={item.href}
                    onClick={onCloseMobile}
                    title={collapsed ? item.label : undefined}
                    className={`nav-item ${isItemActive ? 'active' : ''}`}
                  >
                    <span className="nav-icon">{item.icon}</span>
                    <span className="nav-label">{item.label}</span>
                    {item.badge !== undefined && item.badge > 0 && (
                      <span className="nav-badge">{item.badge > 99 ? '99+' : item.badge}</span>
                    )}
                  </Link>
                )}
                {item.subItems && isExpanded && (
                  <div
                    className="nav-subitems"
                    style={{ paddingLeft: '22px', display: 'flex', flexDirection: 'column', gap: '2px', marginTop: '2px' }}
                  >
                    {item.subItems.map(sub => {
                      const isSubActive = pathname === sub.href;
                      return (
                        <Link
                          key={sub.href}
                          href={sub.href}
                          onClick={onCloseMobile}
                          title={collapsed ? sub.label : undefined}
                          className={`nav-item ${isSubActive ? 'active' : ''}`}
                          style={{
                            fontSize: '12px',
                            padding: '6px 10px',
                            minHeight: '28px',
                            background: isSubActive ? 'rgba(99, 102, 241, 0.15)' : 'transparent',
                            color: isSubActive ? 'var(--accent-primary-hover)' : 'var(--text-secondary)'
                          }}
                        >
                          <span className="nav-icon" style={{ fontSize: '12px' }}>{sub.icon}</span>
                          <span className="nav-label">{sub.label}</span>
                          {sub.badge !== undefined && sub.badge > 0 && (
                            <span className="nav-badge" style={{ fontSize: '10px', padding: '1px 6px' }}>
                              {sub.badge > 99 ? '99+' : sub.badge}
                            </span>
                          )}
                        </Link>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {isAdmin(user.role) && (
          <div className="nav-section">
            <div className="nav-section-label">Administration</div>
            {adminItems.map(item => (
              <Link
                key={item.href}
                href={item.href}
                onClick={onCloseMobile}
                title={collapsed ? item.label : undefined}
                className={`nav-item ${pathname === item.href ? 'active' : ''}`}
              >
                <span className="nav-icon">{item.icon}</span>
                <span className="nav-label">{item.label}</span>
              </Link>
            ))}
          </div>
        )}
      </nav>

      <div className="sidebar-footer">
        {collapsed ? (
          <ThemeToggle variant="compact" />
        ) : (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px', padding: '0 4px' }}>
            <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Mode</span>
            <ThemeToggle variant="pill" showLabel={true} />
          </div>
        )}
        <button
          type="button"
          className="sidebar-toggle-footer-btn desktop-only"
          onClick={onToggleCollapse}
          title={collapsed ? 'Expand sidebar menu' : 'Minimize sidebar menu'}
          aria-label={collapsed ? 'Expand sidebar menu' : 'Minimize sidebar menu'}
        >
          {collapsed ? (
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="3" y="3" width="18" height="18" rx="3" />
              <line x1="9" y1="3" x2="9" y2="21" />
              <polyline points="13 9 16 12 13 15" />
            </svg>
          ) : (
            <>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="3" y="3" width="18" height="18" rx="3" />
                <line x1="9" y1="3" x2="9" y2="21" />
                <polyline points="16 9 13 12 16 15" />
              </svg>
              <span>Minimize Menu</span>
            </>
          )}
        </button>
        <div
          className="user-profile"
          onClick={logout}
          title={collapsed ? `${user.name} (${roleLabel[user.role]}) — Click to sign out` : 'Click to sign out'}
        >
          <div className="user-avatar">{initials}</div>
          <div className="user-info">
            <span className="name">{user.name}</span>
            <span className="role">{roleLabel[user.role]}</span>
          </div>
          <span className="user-logout-icon" style={{ marginLeft: 'auto', fontSize: '16px', opacity: 0.5 }}>⎋</span>
        </div>
      </div>
    </aside>
  );
}

function DashboardContent({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const { currentDepartment } = useDepartment();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const pathname = usePathname();

  useEffect(() => {
    try {
      setSidebarCollapsed(localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === '1');
    } catch {
      // ignore storage errors
    }
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute('data-sidebar-collapsed', sidebarCollapsed ? '1' : '0');
    return () => {
      document.documentElement.removeAttribute('data-sidebar-collapsed');
    };
  }, [sidebarCollapsed]);

  const toggleSidebarCollapsed = useCallback(() => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SIDEBAR_COLLAPSED_KEY, next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  const initials = user?.name ? user.name.split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2) : 'WB';

  return (
    <div className={`app-layout ${sidebarCollapsed ? 'sidebar-collapsed' : ''}`}>
      {/* Mobile Backdrop */}
      {mobileOpen && (
        <div
          className="sidebar-backdrop"
          onClick={() => setMobileOpen(false)}
          title="Click to close menu"
        />
      )}

      <Sidebar
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
        collapsed={sidebarCollapsed}
        onToggleCollapse={toggleSidebarCollapsed}
      />

      {user && (
        <button
          type="button"
          className="sidebar-edge-toggle desktop-only no-print"
          onClick={toggleSidebarCollapsed}
          title={sidebarCollapsed ? 'Expand sidebar menu' : 'Minimize sidebar menu'}
          aria-label={sidebarCollapsed ? 'Expand sidebar menu' : 'Minimize sidebar menu'}
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            {sidebarCollapsed ? (
              <polyline points="9 18 15 12 9 6" />
            ) : (
              <polyline points="15 18 9 12 15 6" />
            )}
          </svg>
        </button>
      )}

      <main className="main-content">
        {/* Mobile Topbar (visible <= 768px, display: none on desktop) */}
        <div className="mobile-topbar">
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            onClick={() => setMobileOpen(true)}
            aria-label="Open Navigation Menu"
            style={{ fontSize: '20px', padding: '6px' }}
          >
            ☰
          </button>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span style={{ fontSize: '16px' }}>{currentDepartment.icon}</span>
            <span style={{ fontWeight: 700, fontSize: '15px', color: 'var(--text-primary)' }}>{currentDepartment.short_name}</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <NotificationBell variant="mobile" />
            <ThemeToggle variant="compact" />
            {user ? (
              <div className="user-avatar" style={{ width: '28px', height: '28px', fontSize: '11px' }}>
                {initials}
              </div>
            ) : (
              <div style={{ width: '28px' }} />
            )}
          </div>
        </div>

        {children}
      </main>

      <NotificationPopover />
    </div>
  );
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <AuthProvider>
      <DepartmentProvider>
        <NotificationProvider>
          <DashboardContent>{children}</DashboardContent>
        </NotificationProvider>
      </DepartmentProvider>
    </AuthProvider>
  );
}
