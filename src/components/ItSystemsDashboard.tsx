'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useDepartment } from '@/contexts/DepartmentContext';
import { isAdmin, isHod } from '@/contexts/AuthContext';
import PlanningBoard from './PlanningBoard';

interface Props {
  user: any;
  stats?: any;
  queues?: any;
  onRefresh?: () => void;
}

export default function ItSystemsDashboard({ user, stats, onRefresh }: Props) {
  const { currentDepartment } = useDepartment();
  const [activeTab, setActiveTab] = useState<'kanban' | 'services' | 'tools'>('kanban');

  const services = [
    {
      name: 'PPW Job Note Automation',
      desc: 'Automatic external webhook dispatcher for work order comments',
      status: 'OPERATIONAL',
      icon: '⚡',
      badge: 'Active Webhook',
      href: '/admin/llcs',
    },
    {
      name: 'Teams Background Watcher',
      desc: 'Automatic 48-hour scan & re-matching daemon for unparsed Teams messages',
      status: 'OPERATIONAL',
      icon: '🤖',
      badge: 'Daemon 15m',
      href: '/teams-simulator',
    },
    {
      name: 'Quo VOIP Telecommunications',
      desc: 'Daily call & SMS metrics ingestion per LLC entity across phone lines',
      status: 'OPERATIONAL',
      icon: '📡',
      badge: 'Connected',
      href: '/admin/communications',
    },
    {
      name: 'Gmail IMAP Engine',
      desc: 'Native TLS socket IMAP email sync for investor & dispatch inboxes',
      status: 'OPERATIONAL',
      icon: '📨',
      badge: 'Connected',
      href: '/admin/communications',
    },
    {
      name: 'Database Engine',
      desc: 'SQLite WAL mode with in-code schema evolution & foreign keys enabled',
      status: 'HEALTHY',
      icon: '🗄️',
      badge: 'WAL Mode',
      href: '/admin/departments',
    },
    {
      name: 'Open API Endpoints',
      desc: 'Public and authenticated REST ingestion APIs with API key authorization',
      status: 'OPERATIONAL',
      icon: '🔌',
      badge: 'API v1',
      href: '/admin/api-urls',
    },
  ];

  const adminShortcuts = [
    {
      title: 'Users & Permissions',
      desc: 'Manage staff, roles, and departmental access controls',
      icon: '👥',
      href: '/admin/users',
      color: '#3b82f6',
    },
    {
      title: 'Departments Matrix',
      desc: 'Inspect organizational divisions and HOD allocations',
      icon: '🏛️',
      href: '/admin/departments',
      color: '#10b981',
    },
    {
      title: 'LLCs & Automation Rules',
      desc: 'Configure entities, discount rates, and PPW automation toggles',
      icon: '🏢',
      href: '/admin/llcs',
      color: '#06b6d4',
    },
    {
      title: 'Comm & VOIP Settings',
      desc: 'Set up Quo accounts, phone numbers, and Gmail credentials',
      icon: '⚙️',
      href: '/admin/communications',
      color: '#8b5cf6',
    },
    {
      title: 'API URLs & Documentation',
      desc: 'Endpoints, authentication keys, and integration specs',
      icon: '🔌',
      href: '/admin/api-urls',
      color: '#f59e0b',
    },
    {
      title: 'Teams Chat Simulator',
      desc: 'Test message parsing, regex patterns, and bot ingestion',
      icon: '💬',
      href: '/teams-simulator',
      color: '#ec4899',
    },
  ];

  return (
    <div style={{ maxWidth: '1280px', margin: '0 auto', paddingBottom: '40px' }}>
      {/* Header Banner */}
      <div className="page-header" style={{ marginBottom: '20px' }}>
        <div className="page-header-row" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <div style={{
                width: '42px',
                height: '42px',
                borderRadius: '10px',
                background: 'rgba(6, 182, 212, 0.15)',
                border: '1px solid rgba(6, 182, 212, 0.35)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '22px'
              }}>
                💻
              </div>
              <div>
                <h2 style={{ margin: 0, fontSize: '22px', fontWeight: 800 }}>
                  IT & Systems Operations Hub
                </h2>
                <p style={{ margin: 0, fontSize: '13px', color: 'var(--text-tertiary)' }}>
                  Infrastructure, internal automations, identity administration, and platform telemetry
                </p>
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <span style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '6px 12px',
              borderRadius: '8px',
              fontSize: '12px',
              fontWeight: 600,
              background: 'rgba(16, 185, 129, 0.12)',
              color: '#10b981',
              border: '1px solid rgba(16, 185, 129, 0.25)'
            }}>
              <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#10b981', display: 'inline-block' }}></span>
              All Systems Operational
            </span>

            {onRefresh && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={onRefresh}
                title="Refresh dashboard data"
              >
                🔄 Refresh
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Admin Information Card */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
        gap: '14px',
        marginBottom: '24px'
      }}>
        <div style={{
          background: 'var(--bg-card)',
          border: '1px solid var(--border-secondary)',
          borderRadius: '10px',
          padding: '16px',
          display: 'flex',
          alignItems: 'center',
          gap: '14px'
        }}>
          <div style={{
            width: '46px',
            height: '46px',
            borderRadius: '10px',
            background: 'rgba(6, 182, 212, 0.12)',
            border: '1px solid rgba(6, 182, 212, 0.3)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: '22px'
          }}>
            👑
          </div>
          <div>
            <div style={{ fontSize: '11px', textTransform: 'uppercase', color: 'var(--text-tertiary)', fontWeight: 700, letterSpacing: '0.5px' }}>
              Department Administrator
            </div>
            <div style={{ fontSize: '16px', fontWeight: 800, color: 'var(--text-primary)' }}>
              Anik Siddiki
            </div>
            <div style={{ fontSize: '12px', color: '#06b6d4' }}>
              anik@winbridgebd.com
            </div>
          </div>
        </div>

        <div style={{
          background: 'var(--bg-card)',
          border: '1px solid var(--border-secondary)',
          borderRadius: '10px',
          padding: '16px',
          display: 'flex',
          alignItems: 'center',
          gap: '14px'
        }}>
          <div style={{
            width: '46px',
            height: '46px',
            borderRadius: '10px',
            background: 'rgba(99, 102, 241, 0.12)',
            border: '1px solid rgba(99, 102, 241, 0.3)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: '22px'
          }}>
            ⏱️
          </div>
          <div>
            <div style={{ fontSize: '11px', textTransform: 'uppercase', color: 'var(--text-tertiary)', fontWeight: 700, letterSpacing: '0.5px' }}>
              Standard Timezone
            </div>
            <div style={{ fontSize: '16px', fontWeight: 800, color: 'var(--text-primary)' }}>
              US Time (UTC - 5)
            </div>
            <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
              All schedules, audit logs & reports
            </div>
          </div>
        </div>

        <div style={{
          background: 'var(--bg-card)',
          border: '1px solid var(--border-secondary)',
          borderRadius: '10px',
          padding: '16px',
          display: 'flex',
          alignItems: 'center',
          gap: '14px'
        }}>
          <div style={{
            width: '46px',
            height: '46px',
            borderRadius: '10px',
            background: 'rgba(16, 185, 129, 0.12)',
            border: '1px solid rgba(16, 185, 129, 0.3)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: '22px'
          }}>
            🛡️
          </div>
          <div>
            <div style={{ fontSize: '11px', textTransform: 'uppercase', color: 'var(--text-tertiary)', fontWeight: 700, letterSpacing: '0.5px' }}>
              Security & Access Control
            </div>
            <div style={{ fontSize: '16px', fontWeight: 800, color: 'var(--text-primary)' }}>
              Strict RBAC Active
            </div>
            <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
              Department-isolated roles
            </div>
          </div>
        </div>
      </div>

      {/* Tab Navigation */}
      <div style={{
        display: 'flex',
        gap: '8px',
        borderBottom: '1px solid var(--border-secondary)',
        marginBottom: '20px',
      }}>
        <button
          type="button"
          onClick={() => setActiveTab('kanban')}
          style={{
            padding: '10px 18px',
            borderRadius: '8px 8px 0 0',
            border: 'none',
            background: activeTab === 'kanban' ? 'var(--bg-card)' : 'transparent',
            color: activeTab === 'kanban' ? '#06b6d4' : 'var(--text-tertiary)',
            fontWeight: activeTab === 'kanban' ? 700 : 500,
            fontSize: '13px',
            cursor: 'pointer',
            borderBottom: activeTab === 'kanban' ? '2px solid #06b6d4' : '2px solid transparent',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            transition: 'all 0.15s ease'
          }}
        >
          <span>📋</span> IT Kanban Board
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('services')}
          style={{
            padding: '10px 18px',
            borderRadius: '8px 8px 0 0',
            border: 'none',
            background: activeTab === 'services' ? 'var(--bg-card)' : 'transparent',
            color: activeTab === 'services' ? '#06b6d4' : 'var(--text-tertiary)',
            fontWeight: activeTab === 'services' ? 700 : 500,
            fontSize: '13px',
            cursor: 'pointer',
            borderBottom: activeTab === 'services' ? '2px solid #06b6d4' : '2px solid transparent',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            transition: 'all 0.15s ease'
          }}
        >
          <span>⚡</span> Core Services & Daemons
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('tools')}
          style={{
            padding: '10px 18px',
            borderRadius: '8px 8px 0 0',
            border: 'none',
            background: activeTab === 'tools' ? 'var(--bg-card)' : 'transparent',
            color: activeTab === 'tools' ? '#06b6d4' : 'var(--text-tertiary)',
            fontWeight: activeTab === 'tools' ? 700 : 500,
            fontSize: '13px',
            cursor: 'pointer',
            borderBottom: activeTab === 'tools' ? '2px solid #06b6d4' : '2px solid transparent',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            transition: 'all 0.15s ease'
          }}
        >
          <span>🛠️</span> Administration Shortcuts
        </button>
      </div>

      {/* Tab 1: Interactive Kanban Task Board */}
      {activeTab === 'kanban' && (
        <PlanningBoard initialDepartment="IT_SYSTEMS" standalone={false} />
      )}

      {/* Tab 2: Active Services & Telemetry */}
      {activeTab === 'services' && (
        <div style={{ marginBottom: '28px' }}>
          <div style={{
            background: 'linear-gradient(135deg, rgba(6, 182, 212, 0.12) 0%, rgba(99, 102, 241, 0.08) 100%)',
            border: '1px solid rgba(6, 182, 212, 0.3)',
            borderRadius: '10px',
            padding: '16px 20px',
            marginBottom: '20px',
            display: 'flex',
            alignItems: 'flex-start',
            gap: '14px'
          }}>
            <span style={{ fontSize: '24px', lineHeight: 1 }}>🛠️</span>
            <div>
              <div style={{ fontSize: '14px', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '3px' }}>
                System Infrastructure & Automation Services
              </div>
              <div style={{ fontSize: '13px', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                Active daemons, outbound webhooks, VOIP ingestion, and SQLite WAL database health.
              </div>
            </div>
          </div>

          <h3 style={{ fontSize: '16px', fontWeight: 700, marginBottom: '14px', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span>⚡</span> Core Services & Background Automations
          </h3>
          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
            gap: '14px'
          }}>
            {services.map((svc) => (
              <div
                key={svc.name}
                style={{
                  background: 'var(--bg-card)',
                  border: '1px solid var(--border-secondary)',
                  borderRadius: '10px',
                  padding: '16px',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: '12px'
                }}
              >
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span style={{ fontSize: '18px' }}>{svc.icon}</span>
                      <strong style={{ fontSize: '14px', color: 'var(--text-primary)' }}>{svc.name}</strong>
                    </div>
                    <span style={{
                      fontSize: '11px',
                      padding: '2px 8px',
                      borderRadius: '10px',
                      fontWeight: 600,
                      background: 'rgba(16, 185, 129, 0.15)',
                      color: '#10b981',
                      border: '1px solid rgba(16, 185, 129, 0.3)'
                    }}>
                      {svc.status}
                    </span>
                  </div>
                  <p style={{ margin: 0, fontSize: '12px', color: 'var(--text-tertiary)', lineHeight: 1.4 }}>
                    {svc.desc}
                  </p>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: '8px', borderTop: '1px solid var(--border-secondary)' }}>
                  <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                    Tag: <span style={{ color: 'var(--text-secondary)' }}>{svc.badge}</span>
                  </span>
                  <Link
                    href={svc.href}
                    className="btn btn-sm btn-secondary"
                    style={{ fontSize: '11px', padding: '3px 8px' }}
                  >
                    Configure →
                  </Link>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Tab 3: Admin Quick Tools */}
      {activeTab === 'tools' && (
        <div>
          <h3 style={{ fontSize: '16px', fontWeight: 700, marginBottom: '14px', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span>🛠️</span> Administration & Tools
          </h3>
          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
            gap: '14px'
          }}>
            {adminShortcuts.map((tool) => (
              <Link
                key={tool.title}
                href={tool.href}
                style={{
                  textDecoration: 'none',
                  background: 'var(--bg-card)',
                  border: '1px solid var(--border-secondary)',
                  borderRadius: '10px',
                  padding: '16px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                  transition: 'all 0.15s ease'
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.borderColor = `${tool.color}80`;
                  e.currentTarget.style.transform = 'translateY(-2px)';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.borderColor = 'var(--border-secondary)';
                  e.currentTarget.style.transform = 'translateY(0)';
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <div style={{
                    width: '34px',
                    height: '34px',
                    borderRadius: '8px',
                    background: `${tool.color}20`,
                    border: `1px solid ${tool.color}40`,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: '16px'
                  }}>
                    {tool.icon}
                  </div>
                  <span style={{ fontSize: '14px', fontWeight: 700, color: 'var(--text-primary)' }}>
                    {tool.title}
                  </span>
                </div>
                <p style={{ margin: 0, fontSize: '12px', color: 'var(--text-tertiary)', lineHeight: 1.4 }}>
                  {tool.desc}
                </p>
              </Link>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
