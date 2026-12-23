'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import Link from 'next/link';
import { useAuth, isAdmin } from '@/contexts/AuthContext';
import { useDepartment } from '@/contexts/DepartmentContext';
import { PeriodType, getPeriodDateRange, formatUtcMinus5DateTime, getUtcMinus5DateStr, formatRelativeTimeAgo } from '@/lib/timezone';
import { SortableTh } from '@/components/SortableTh';
import { useMultiTableSort } from '@/lib/tableSort';

type QuoStatItem = {
  id?: number;
  phone_number_id: number;
  phone_number: string;
  phone_label?: string;
  llc_name?: string;
  total_calls: number;
  messages_sent: number;
  calls_missed: number;
  call_duration_seconds: number;
  last_synced_at?: string;
};

type GmailStatItem = {
  id?: number;
  account_id: number;
  email_address: string;
  email_label?: string;
  llc_name?: string;
  received_count: number;
  sent_count: number;
  replied_count: number;
  drafted_count: number;
  unread_count: number;
  last_synced_at?: string;
};

type TimelineItem = {
  date: string;
  total_calls: number;
  messages_sent: number;
  calls_missed: number;
  call_duration_seconds: number;
  received_count: number;
  sent_count: number;
  replied_count: number;
  unread_count: number;
};

type SyncStatusInfo = {
  active: boolean;
  isRunning: boolean;
  intervalMinutes: number;
  lastSyncAt: string | null;
  lastSyncAtFormatted: string;
  lastQuoSyncAt: string | null;
  lastQuoSyncAtFormatted: string;
  lastGmailSyncAt: string | null;
  lastGmailSyncAtFormatted: string;
  nextSyncAt: string | null;
  nextSyncAtFormatted: string;
  lastSyncSource: 'auto' | 'manual' | null;
  lastSyncStatus: 'success' | 'partial' | 'error' | null;
};

type CommunicationsData = {
  period: string;
  periodLabel: string;
  startDate: string;
  endDate: string;
  isRange: boolean;
  timeline: TimelineItem[];
  timezone: string;
  generatedAt: string;
  syncStatus?: SyncStatusInfo;
  llcs: { id: number; name: string }[];
  phoneNumbers: { id: number; llc_id: number; llc_name: string; phone_number: string; label: string }[];
  quo: {
    totalCalls: number;
    messagesSent: number;
    callsMissed: number;
    callDurationSeconds: number;
    callDurationFormatted: string;
    callHoursDecimal: string;
    statsByNumber: QuoStatItem[];
    isConfigured: boolean;
  };
  gmail: {
    receivedToday: number;
    sentToday: number;
    repliedToday: number;
    draftedToday: number;
    unreadToday: number;
    statsByAccount: GmailStatItem[];
    excludedKeywords: string;
    isConfigured: boolean;
  };
};

export default function CommunicationsPage() {
  const { user } = useAuth();
  const { activeDepartment, currentDepartment, setDepartment, departments } = useDepartment();
  const [data, setData] = useState<CommunicationsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Filter states
  const [selectedPeriod, setSelectedPeriod] = useState<PeriodType>('today');
  const [customStartDate, setCustomStartDate] = useState(getUtcMinus5DateStr());
  const [customEndDate, setCustomEndDate] = useState(getUtcMinus5DateStr());
  const [selectedLlc, setSelectedLlc] = useState<string>('all');
  const [activeTab, setActiveTab] = useState<'overview' | 'quo' | 'gmail' | 'timeline' | 'report'>('overview');
  const multiSort = useMultiTableSort();

  const showToast = (type: 'success' | 'error', message: string) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 3500);
  };

  // Reset LLC filter when department changes
  useEffect(() => {
    setSelectedLlc('all');
  }, [activeDepartment]);

  const fetchMetrics = useCallback(async (silent = false) => {
    if (user?.role === 'BDO') {
      setLoading(false);
      return;
    }
    if (!silent) {
      setLoading(true);
    }
    try {
      const params = new URLSearchParams();
      params.set('department', activeDepartment);
      params.set('period', selectedPeriod);
      if (selectedPeriod === 'custom') {
        params.set('startDate', customStartDate);
        params.set('endDate', customEndDate);
      }
      if (selectedLlc !== 'all') {
        params.set('llc_id', selectedLlc);
      }

      const res = await fetch(`/api/kpi/communications?${params.toString()}`);
      if (res.ok) {
        const json = await res.json();
        setData(json);
      } else if (!silent) {
        showToast('error', 'Failed to load communication metrics');
      }
    } catch (err: any) {
      console.error('Error fetching communications:', err);
      if (!silent) {
        showToast('error', err.message || 'Error loading communications');
      }
    } finally {
      if (!silent) {
        setLoading(false);
      }
    }
  }, [activeDepartment, selectedPeriod, customStartDate, customEndDate, selectedLlc, user?.role]);

  useEffect(() => {
    fetchMetrics(false);
  }, [fetchMetrics]);

  // Passive 60-second background refresh when tab is visible so 15-min auto-sync updates appear automatically
  useEffect(() => {
    const timer = setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        fetchMetrics(true);
      }
    }, 60000);
    return () => clearInterval(timer);
  }, [fetchMetrics]);

  const handleSyncNow = async () => {
    setSyncing(true);
    try {
      const yesterdayDate = new Date(Date.now() - 5 * 3600 * 1000 - 24 * 3600 * 1000).toISOString().slice(0, 10);
      const res = await fetch('/api/kpi/communications/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          llc_id: selectedLlc !== 'all' ? selectedLlc : undefined,
          department: activeDepartment,
          period: selectedPeriod,
          date: selectedPeriod === 'yesterday' ? yesterdayDate : undefined,
          startDate: selectedPeriod === 'custom' ? customStartDate : undefined,
          endDate: selectedPeriod === 'custom' ? customEndDate : undefined,
        }),
      });
      const result = await res.json();
      if (res.ok && result.success) {
        showToast('success', result.message || 'Synced communications successfully');
        await fetchMetrics(true);
      } else {
        showToast('error', result.error || result.message || 'Failed to sync');
      }
    } catch (err: any) {
      showToast('error', err.message || 'Sync error');
    } finally {
      setSyncing(false);
    }
  };

  const formatSecToHours = (sec: number) => {
    if (!sec || sec <= 0) return '0.0 hrs';
    return `${(sec / 3600).toFixed(1)} hrs`;
  };

  const formatSecToMinSec = (sec: number) => {
    if (!sec || sec <= 0) return '0m';
    const hrs = Math.floor(sec / 3600);
    const mins = Math.floor((sec % 3600) / 60);
    if (hrs > 0) return `${hrs}h ${mins}m`;
    return `${mins}m`;
  };

  // Export CSV
  const handleExportCsv = () => {
    if (!data) return;
    const rows = [];
    rows.push(['Company Communication KPIs Report']);
    rows.push(['Period', data.periodLabel]);
    rows.push(['Timezone', 'US (UTC - 5)']);
    rows.push(['Generated At', data.generatedAt]);
    rows.push([]);

    rows.push(['--- EXECUTIVE SUMMARY ---']);
    rows.push(['Total Calls', data.quo.totalCalls]);
    rows.push(['Missed Calls', data.quo.callsMissed]);
    rows.push(['Total Talk Time (Hours)', data.quo.callHoursDecimal]);
    rows.push(['Total SMS Sent', data.quo.messagesSent]);
    rows.push(['Emails Received', data.gmail.receivedToday]);
    rows.push(['Emails Sent', data.gmail.sentToday]);
    rows.push(['Emails Replied', data.gmail.repliedToday]);
    rows.push(['Emails Unread', data.gmail.unreadToday]);
    rows.push([]);

    rows.push(['--- QUO PHONE LINES BREAKDOWN ---']);
    rows.push(['LLC', 'Phone Number', 'Label', 'Total Calls', 'Missed', 'Talk Time (sec)', 'Talk Time (hrs)', 'Messages Sent']);
    for (const q of data.quo.statsByNumber) {
      rows.push([
        q.llc_name || '—',
        q.phone_number,
        q.phone_label || '—',
        q.total_calls,
        q.calls_missed,
        q.call_duration_seconds,
        formatSecToHours(q.call_duration_seconds),
        q.messages_sent
      ]);
    }
    rows.push([]);

    rows.push(['--- GMAIL INBOXES BREAKDOWN ---']);
    rows.push(['LLC', 'Email Address', 'Label', 'Received', 'Sent', 'Replied', 'Unread']);
    for (const g of data.gmail.statsByAccount) {
      rows.push([
        g.llc_name || '—',
        g.email_address,
        g.email_label || '—',
        g.received_count,
        g.sent_count,
        g.replied_count,
        g.unread_count
      ]);
    }
    rows.push([]);

    if (data.timeline && data.timeline.length > 0) {
      rows.push(['--- DAILY TIMELINE ---']);
      rows.push(['Date (US UTC-5)', 'Calls', 'Missed', 'Talk Time', 'SMS Sent', 'Emails Received', 'Emails Sent', 'Emails Replied', 'Unread']);
      for (const t of data.timeline) {
        rows.push([
          t.date,
          t.total_calls,
          t.calls_missed,
          formatSecToMinSec(t.call_duration_seconds),
          t.messages_sent,
          t.received_count,
          t.sent_count,
          t.replied_count,
          t.unread_count
        ]);
      }
    }

    const csvContent = 'data:text/csv;charset=utf-8,' + rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `communication_report_${data.startDate}_to_${data.endDate}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handlePrint = () => {
    window.print();
  };

  if (!user) return null;

  if (user.role === 'BDO') {
    return (
      <div className="dashboard-content" style={{ padding: 'var(--space-lg)', maxWidth: '600px', margin: '60px auto', textAlign: 'center' }}>
        <div className="card" style={{ padding: 'var(--space-xl)', border: '1px solid var(--border-color)' }}>
          <div style={{ fontSize: '48px', marginBottom: '16px' }}>🚫</div>
          <h2 style={{ color: 'var(--text-primary)', marginBottom: '8px' }}>Access Restricted</h2>
          <p style={{ color: 'var(--text-muted)', marginBottom: '24px', fontSize: '14px' }}>
            BDO members do not have permission to view Communications.
          </p>
          <Link href="/dashboard" className="btn btn-primary" style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
            <span>📊</span> Go to Dashboard
          </Link>
        </div>
      </div>
    );
  }

  const totalTouchpoints = (data?.quo.totalCalls || 0) + (data?.quo.messagesSent || 0) + (data?.gmail.sentToday || 0) + (data?.gmail.repliedToday || 0);
  const emailResponseRate = data && data.gmail.receivedToday > 0 
    ? Math.min(100, Math.round((data.gmail.repliedToday / data.gmail.receivedToday) * 100))
    : 0;

  return (
    <div className="page-container" style={{ paddingBottom: '40px' }}>
      {/* Toast */}
      {toast && (
        <div className="toast-container">
          <div className={`toast toast-${toast.type}`}>
            {toast.type === 'success' ? '✅' : '❌'} {toast.message}
          </div>
        </div>
      )}

      {/* Top Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '16px', marginBottom: '20px' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <h1 className="page-title" style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '10px' }}>
              <span>📡</span> {currentDepartment?.name || 'Department'} Communication KPIs & Reports
            </h1>
            <span 
              style={{
                fontSize: '12px',
                fontWeight: 700,
                padding: '3px 10px',
                borderRadius: '8px',
                background: activeDepartment === 'RESIDENTIAL_DEVELOPMENT' ? 'rgba(16, 185, 129, 0.15)' : activeDepartment === 'COMMERCIAL' ? 'rgba(139, 92, 246, 0.15)' : 'rgba(59, 130, 246, 0.15)',
                color: activeDepartment === 'RESIDENTIAL_DEVELOPMENT' ? '#10b981' : activeDepartment === 'COMMERCIAL' ? '#c4b5fd' : '#60a5fa',
                border: `1px solid ${activeDepartment === 'RESIDENTIAL_DEVELOPMENT' ? 'rgba(16, 185, 129, 0.35)' : activeDepartment === 'COMMERCIAL' ? 'rgba(139, 92, 246, 0.35)' : 'rgba(59, 130, 246, 0.35)'}`
              }}
            >
              {currentDepartment?.icon || '🏛️'} {currentDepartment?.name}
            </span>
            <span 
              className="tag"
              style={{
                fontSize: '11px',
                fontWeight: 600,
                background: 'rgba(59, 130, 246, 0.12)',
                color: '#60a5fa',
                border: '1px solid rgba(59, 130, 246, 0.3)',
                padding: '3px 8px',
                borderRadius: '6px'
              }}
            >
              🕒 US Time (UTC - 5)
            </span>
            <span
              className="tag"
              style={{
                fontSize: '11px',
                fontWeight: 600,
                background: data?.syncStatus?.isRunning ? 'rgba(59, 130, 246, 0.14)' : 'rgba(16, 185, 129, 0.12)',
                color: data?.syncStatus?.isRunning ? '#60a5fa' : '#34d399',
                border: data?.syncStatus?.isRunning ? '1px solid rgba(59, 130, 246, 0.3)' : '1px solid rgba(16, 185, 129, 0.25)',
                padding: '3px 8px',
                borderRadius: '6px'
              }}
              title={
                data?.syncStatus?.nextSyncAtFormatted && data.syncStatus.nextSyncAtFormatted !== '—'
                  ? `Automatic background sync runs every ${data.syncStatus.intervalMinutes} mins. Next auto-sync: ${data.syncStatus.nextSyncAtFormatted}`
                  : 'Automatic background sync runs every 15 mins'
              }
            >
              {data?.syncStatus?.isRunning ? '🔄 Auto-Syncing...' : `🟢 Auto-Sync: Every ${data?.syncStatus?.intervalMinutes || 15}m`}
            </span>
          </div>
          <p className="page-subtitle" style={{ margin: '4px 0 0 0' }}>
            Distinct Quo lines, SMS, and Gmail inboxes for <strong>{currentDepartment?.name}</strong>. LLC records, numbers, and access are isolated per department.
          </p>
        </div>

        {/* Action Buttons */}
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
          <button
            type="button"
            className="btn btn-primary"
            onClick={handleSyncNow}
            disabled={syncing}
            style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
          >
            <span>🔄</span> {syncing ? 'Syncing...' : 'Sync Live Data'}
          </button>

          <button
            type="button"
            className="btn btn-secondary"
            onClick={handleExportCsv}
            disabled={!data || loading}
            style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
            title="Export CSV spreadsheet for this period"
          >
            <span>📥</span> Export CSV
          </button>

          <button
            type="button"
            className="btn btn-secondary"
            onClick={handlePrint}
            disabled={!data || loading}
            style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
            title="Print or Save PDF Report"
          >
            <span>🖨️</span> Print / PDF
          </button>

          {isAdmin(user.role) && (
            <Link
              href="/admin/communications"
              className="btn btn-ghost"
              style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
              title="Configure Quo API Keys & Gmail App Passwords"
            >
              <span>⚙️</span> Comm Settings
            </Link>
          )}
        </div>
      </div>

      {/* Control Panel: Periods & Filters */}
      <div 
        className="card"
        style={{
          padding: '16px 20px',
          marginBottom: '20px',
          background: 'var(--bg-secondary)',
          border: '1px solid var(--border-secondary)',
          borderRadius: '10px'
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '14px' }}>
          {/* Period selector */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-secondary)', marginRight: '4px' }}>
              Period:
            </span>
            {(['today', 'yesterday', 'week', 'month', 'quarter', 'year', 'custom'] as PeriodType[]).map((p) => {
              const labels: Record<string, string> = {
                today: '📅 Today',
                yesterday: '📆 Yesterday',
                week: '📊 This Week',
                month: '📈 This Month',
                quarter: '🏢 This Quarter',
                year: '🗓️ This Year',
                custom: '⚙️ Custom Range',
              };
              const active = selectedPeriod === p;
              return (
                <button
                  key={p}
                  type="button"
                  className={`btn btn-sm ${active ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => setSelectedPeriod(p)}
                  style={{ fontSize: '12px', padding: '5px 12px', borderRadius: '6px' }}
                >
                  {labels[p]}
                </button>
              );
            })}
          </div>

          {/* LLC Filter */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <label style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-secondary)' }}>
              LLC Filter:
            </label>
            <select
              className="form-input"
              value={selectedLlc}
              onChange={e => setSelectedLlc(e.target.value)}
              style={{ width: 'auto', minWidth: '180px', fontSize: '13px', padding: '6px 12px' }}
            >
              <option value="all">All Available LLCs</option>
              {data?.llcs.map(l => (
                <option key={l.id} value={l.id}>{l.name}</option>
              ))}
            </select>
          </div>
        </div>

        {/* Custom date range inputs */}
        {selectedPeriod === 'custom' && (
          <div 
            style={{
              marginTop: '14px',
              paddingTop: '14px',
              borderTop: '1px solid var(--border-secondary)',
              display: 'flex',
              alignItems: 'center',
              gap: '12px',
              flexWrap: 'wrap'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>From (US UTC-5):</span>
              <input
                type="date"
                className="form-input"
                value={customStartDate}
                onChange={e => setCustomStartDate(e.target.value)}
                style={{ width: 'auto', fontSize: '12px', padding: '4px 8px' }}
              />
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>To (US UTC-5):</span>
              <input
                type="date"
                className="form-input"
                value={customEndDate}
                onChange={e => setCustomEndDate(e.target.value)}
                style={{ width: 'auto', fontSize: '12px', padding: '4px 8px' }}
              />
            </div>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={() => fetchMetrics(false)}
              style={{ fontSize: '12px' }}
            >
              Apply Range
            </button>
          </div>
        )}

        {/* Active scope information & Last Sync timestamp */}
        {data && (
          <div style={{ marginTop: '10px', fontSize: '12px', color: 'var(--text-muted)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
            <span>
              Showing: <strong style={{ color: 'var(--text-primary)' }}>{data.periodLabel}</strong> ({data.startDate} to {data.endDate})
            </span>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
              {data.syncStatus?.lastSyncAtFormatted && data.syncStatus.lastSyncAtFormatted !== '—' ? (
                <span
                  title={`Quo: ${data.syncStatus.lastQuoSyncAtFormatted} | Gmail: ${data.syncStatus.lastGmailSyncAtFormatted} | Next Auto-Sync: ${data.syncStatus.nextSyncAtFormatted}`}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}
                >
                  <span>
                    🔄 Last Updated: <strong style={{ color: 'var(--text-primary)' }}>{data.syncStatus.lastSyncAtFormatted}</strong>
                    {formatRelativeTimeAgo(data.syncStatus.lastSyncAt) && ` (${formatRelativeTimeAgo(data.syncStatus.lastSyncAt)})`}
                  </span>
                  {data.syncStatus.lastSyncSource && (
                    <span
                      className="tag"
                      style={{
                        fontSize: '10px',
                        padding: '1px 6px',
                        background: 'rgba(99, 102, 241, 0.14)',
                        color: '#a5b4fc',
                        border: '1px solid rgba(99, 102, 241, 0.3)',
                      }}
                    >
                      {data.syncStatus.lastSyncSource === 'auto' ? 'Auto' : 'Manual'}
                    </span>
                  )}
                  <span style={{ opacity: 0.85 }}>
                    · Quo: {data.syncStatus.lastQuoSyncAtFormatted} · Gmail: {data.syncStatus.lastGmailSyncAtFormatted}
                  </span>
                </span>
              ) : (
                <span>Generated: {data.generatedAt}</span>
              )}
            </div>
          </div>
        )}
      </div>

      {loading && !data ? (
        <div className="loading-spinner"><div className="spinner" /></div>
      ) : data ? (
        <>
          {/* Top KPI Cards Grid */}
          <div 
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
              gap: '16px',
              marginBottom: '24px'
            }}
          >
            {/* Card 1: Total Calls */}
            <div className="stat-card" style={{ borderLeft: '4px solid #3b82f6' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <div>
                  <div className="stat-label">Total Calls</div>
                  <div className="stat-value" style={{ color: '#60a5fa' }}>{data.quo.totalCalls}</div>
                </div>
                <span style={{ fontSize: '24px' }}>📞</span>
              </div>
              <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '8px' }}>
                Missed: <strong style={{ color: data.quo.callsMissed > 0 ? '#f87171' : 'var(--text-secondary)' }}>{data.quo.callsMissed}</strong>
              </div>
            </div>

            {/* Card 2: Talk Time */}
            <div className="stat-card" style={{ borderLeft: '4px solid #10b981' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <div>
                  <div className="stat-label">Total Talk Time</div>
                  <div className="stat-value" style={{ color: '#34d399' }}>{data.quo.callHoursDecimal}</div>
                </div>
                <span style={{ fontSize: '24px' }}>⏱️</span>
              </div>
              <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '8px' }}>
                Duration: <strong>{data.quo.callDurationFormatted}</strong>
              </div>
            </div>

            {/* Card 3: SMS Sent */}
            <div className="stat-card" style={{ borderLeft: '4px solid #8b5cf6' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <div>
                  <div className="stat-label">Text Messages (SMS)</div>
                  <div className="stat-value" style={{ color: '#a78bfa' }}>{data.quo.messagesSent}</div>
                </div>
                <span style={{ fontSize: '24px' }}>💬</span>
              </div>
              <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '8px' }}>
                Sent via Quo OpenPhone lines
              </div>
            </div>

            {/* Card 4: Emails Received */}
            <div className="stat-card" style={{ borderLeft: '4px solid #f59e0b' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <div>
                  <div className="stat-label">Emails Received</div>
                  <div className="stat-value" style={{ color: '#fbbf24' }}>{data.gmail.receivedToday}</div>
                </div>
                <span style={{ fontSize: '24px' }}>📥</span>
              </div>
              <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '8px' }}>
                Unread inboxes: <strong style={{ color: '#f59e0b' }}>{data.gmail.unreadToday}</strong>
              </div>
            </div>

            {/* Card 5: Emails Sent & Replied */}
            <div className="stat-card" style={{ borderLeft: '4px solid #06b6d4' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <div>
                  <div className="stat-label">Emails Sent & Replied</div>
                  <div className="stat-value" style={{ color: '#22d3ee' }}>
                    {data.gmail.sentToday + data.gmail.repliedToday}
                  </div>
                </div>
                <span style={{ fontSize: '24px' }}>📤</span>
              </div>
              <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '8px' }}>
                Sent: <strong>{data.gmail.sentToday}</strong> | Replied: <strong>{data.gmail.repliedToday}</strong>
              </div>
            </div>

            {/* Card 6: Total Touchpoints */}
            <div className="stat-card" style={{ borderLeft: '4px solid #ec4899' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <div>
                  <div className="stat-label">Total Touchpoints</div>
                  <div className="stat-value" style={{ color: '#f472b6' }}>{totalTouchpoints}</div>
                </div>
                <span style={{ fontSize: '24px' }}>🎯</span>
              </div>
              <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '8px' }}>
                Response Rate: <strong>{emailResponseRate}%</strong>
              </div>
            </div>
          </div>

          {/* Navigation Tabs */}
          <div style={{ borderBottom: '1px solid var(--border-secondary)', display: 'flex', gap: '8px', marginBottom: '20px', flexWrap: 'wrap' }}>
            <button
              type="button"
              className={`btn btn-sm ${activeTab === 'overview' ? 'btn-primary' : 'btn-ghost'}`}
              onClick={() => setActiveTab('overview')}
              style={{ fontSize: '13px', padding: '8px 16px', borderRadius: '8px 8px 0 0' }}
            >
              📊 All Channels Overview
            </button>
            <button
              type="button"
              className={`btn btn-sm ${activeTab === 'quo' ? 'btn-primary' : 'btn-ghost'}`}
              onClick={() => setActiveTab('quo')}
              style={{ fontSize: '13px', padding: '8px 16px', borderRadius: '8px 8px 0 0' }}
            >
              📞 Phone Lines (Quo - {data.quo.statsByNumber.length})
            </button>
            <button
              type="button"
              className={`btn btn-sm ${activeTab === 'gmail' ? 'btn-primary' : 'btn-ghost'}`}
              onClick={() => setActiveTab('gmail')}
              style={{ fontSize: '13px', padding: '8px 16px', borderRadius: '8px 8px 0 0' }}
            >
              ✉️ Email Inboxes (Gmail - {data.gmail.statsByAccount.length})
            </button>
            <button
              type="button"
              className={`btn btn-sm ${activeTab === 'timeline' ? 'btn-primary' : 'btn-ghost'}`}
              onClick={() => setActiveTab('timeline')}
              style={{ fontSize: '13px', padding: '8px 16px', borderRadius: '8px 8px 0 0' }}
            >
              📅 Daily Historical Timeline ({data.timeline.length} days)
            </button>
            <button
              type="button"
              className={`btn btn-sm ${activeTab === 'report' ? 'btn-primary' : 'btn-ghost'}`}
              onClick={() => setActiveTab('report')}
              style={{ fontSize: '13px', padding: '8px 16px', borderRadius: '8px 8px 0 0' }}
            >
              📄 Executive Report View
            </button>
          </div>

          {/* Tab 1: Overview (Both Quo & Gmail Tables) */}
          {(activeTab === 'overview' || activeTab === 'quo') && (
            <div className="card" style={{ marginBottom: '24px', padding: '20px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', flexWrap: 'wrap', gap: '8px' }}>
                <h2 style={{ fontSize: '16px', margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span>📞</span> Quo (OpenPhone) Call & SMS Performance
                </h2>
                <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                  Total: {data.quo.totalCalls} calls | {data.quo.callHoursDecimal} talk time | {data.quo.messagesSent} SMS
                </span>
              </div>

              {data.quo.statsByNumber.length === 0 ? (
                <div style={{ padding: '30px', textAlign: 'center', color: 'var(--text-muted)' }}>
                  No Quo phone activity recorded for this period. Click <strong>Sync Live Data</strong> to check live metrics.
                </div>
              ) : (
                <div className="table-responsive">
                  {(() => {
                    const qs = multiSort.getSortState('comm_quo');
                    const sortedQuo = multiSort.sortItems('comm_quo', data.quo.statsByNumber, {
                      llc_name: (q) => q.llc_name || '',
                      phone_number: (q) => q.phone_number,
                      phone_label: (q) => q.phone_label || 'Line',
                      total_calls: (q) => Number(q.total_calls) || 0,
                      calls_missed: (q) => Number(q.calls_missed) || 0,
                      call_duration_seconds: (q) => Number(q.call_duration_seconds) || 0,
                      messages_sent: (q) => Number(q.messages_sent) || 0,
                      status: (q) => (q.total_calls > 0 || q.messages_sent > 0 ? 'Active' : 'Idle'),
                    });
                    return (
                  <table className="table">
                    <thead>
                      <tr>
                        <SortableTh label="LLC Name" columnKey="llc_name" sortKey={qs.key} sortDirection={qs.direction} sortCriteria={qs.criteria} onSort={(k) => multiSort.handleSort('comm_quo', k)} />
                        <SortableTh label="Phone Line" columnKey="phone_number" sortKey={qs.key} sortDirection={qs.direction} sortCriteria={qs.criteria} onSort={(k) => multiSort.handleSort('comm_quo', k)} />
                        <SortableTh label="Role / Label" columnKey="phone_label" sortKey={qs.key} sortDirection={qs.direction} sortCriteria={qs.criteria} onSort={(k) => multiSort.handleSort('comm_quo', k)} />
                        <SortableTh label="Total Calls" columnKey="total_calls" align="right" sortKey={qs.key} sortDirection={qs.direction} sortCriteria={qs.criteria} onSort={(k) => multiSort.handleSort('comm_quo', k)} style={{ textAlign: 'right' }} />
                        <SortableTh label="Missed" columnKey="calls_missed" align="right" sortKey={qs.key} sortDirection={qs.direction} sortCriteria={qs.criteria} onSort={(k) => multiSort.handleSort('comm_quo', k)} style={{ textAlign: 'right' }} />
                        <SortableTh label="Talk Time" columnKey="call_duration_seconds" align="right" sortKey={qs.key} sortDirection={qs.direction} sortCriteria={qs.criteria} onSort={(k) => multiSort.handleSort('comm_quo', k)} style={{ textAlign: 'right' }} />
                        <SortableTh label="SMS Sent" columnKey="messages_sent" align="right" sortKey={qs.key} sortDirection={qs.direction} sortCriteria={qs.criteria} onSort={(k) => multiSort.handleSort('comm_quo', k)} style={{ textAlign: 'right' }} />
                        <SortableTh label="Status" columnKey="status" align="center" sortKey={qs.key} sortDirection={qs.direction} sortCriteria={qs.criteria} onSort={(k) => multiSort.handleSort('comm_quo', k)} style={{ textAlign: 'center' }} />
                      </tr>
                    </thead>
                    <tbody>
                      {sortedQuo.map((q) => (
                        <tr key={q.phone_number_id}>
                          <td style={{ fontWeight: 600 }}>{q.llc_name || '—'}</td>
                          <td>
                            <code style={{ fontSize: '12px', background: 'var(--bg-tertiary)', padding: '2px 6px', borderRadius: '4px' }}>
                              {q.phone_number}
                            </code>
                          </td>
                          <td>
                            <span className="tag" style={{ fontSize: '11px' }}>
                              {q.phone_label || 'Line'}
                            </span>
                          </td>
                          <td style={{ textAlign: 'right', fontWeight: 600, color: q.total_calls > 0 ? '#60a5fa' : 'var(--text-muted)' }}>
                            {q.total_calls}
                          </td>
                          <td style={{ textAlign: 'right', color: q.calls_missed > 0 ? '#f87171' : 'var(--text-muted)' }}>
                            {q.calls_missed}
                          </td>
                          <td style={{ textAlign: 'right', fontWeight: 500 }}>
                            {formatSecToMinSec(q.call_duration_seconds)} <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>({formatSecToHours(q.call_duration_seconds)})</span>
                          </td>
                          <td style={{ textAlign: 'right', color: q.messages_sent > 0 ? '#a78bfa' : 'var(--text-muted)' }}>
                            {q.messages_sent}
                          </td>
                          <td style={{ textAlign: 'center' }}>
                            <span className="status-badge" data-status={q.total_calls > 0 || q.messages_sent > 0 ? 'Active' : 'Idle'} style={{ fontSize: '11px' }}>
                              {q.total_calls > 0 || q.messages_sent > 0 ? 'Active' : 'Idle'}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                    );
                  })()}
                </div>
              )}
            </div>
          )}

          {/* Tab 2: Gmail Inboxes */}
          {(activeTab === 'overview' || activeTab === 'gmail') && (
            <div className="card" style={{ marginBottom: '24px', padding: '20px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', flexWrap: 'wrap', gap: '8px' }}>
                <h2 style={{ fontSize: '16px', margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span>✉️</span> Gmail Dispatch & Client Email Performance
                </h2>
                <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                  Total: {data.gmail.receivedToday} received | {data.gmail.sentToday} sent | {data.gmail.repliedToday} replied
                </span>
              </div>

              {data.gmail.statsByAccount.length === 0 ? (
                <div style={{ padding: '30px', textAlign: 'center', color: 'var(--text-muted)' }}>
                  No Gmail accounts configured or active for this selection.
                </div>
              ) : (
                <div className="table-responsive">
                  {(() => {
                    const gs = multiSort.getSortState('comm_gmail');
                    const sortedGmail = multiSort.sortItems('comm_gmail', data.gmail.statsByAccount, {
                      llc_name: (g) => g.llc_name || '',
                      email_address: (g) => g.email_address,
                      email_label: (g) => g.email_label || 'Dispatch',
                      received_count: (g) => Number(g.received_count) || 0,
                      sent_count: (g) => Number(g.sent_count) || 0,
                      replied_count: (g) => Number(g.replied_count) || 0,
                      unread_count: (g) => Number(g.unread_count) || 0,
                      reply_ratio: (g) => (g.received_count > 0 ? Math.min(100, Math.round((g.replied_count / g.received_count) * 100)) : 0),
                    });
                    return (
                  <table className="table">
                    <thead>
                      <tr>
                        <SortableTh label="LLC Name" columnKey="llc_name" sortKey={gs.key} sortDirection={gs.direction} sortCriteria={gs.criteria} onSort={(k) => multiSort.handleSort('comm_gmail', k)} />
                        <SortableTh label="Email Account" columnKey="email_address" sortKey={gs.key} sortDirection={gs.direction} sortCriteria={gs.criteria} onSort={(k) => multiSort.handleSort('comm_gmail', k)} />
                        <SortableTh label="Role / Label" columnKey="email_label" sortKey={gs.key} sortDirection={gs.direction} sortCriteria={gs.criteria} onSort={(k) => multiSort.handleSort('comm_gmail', k)} />
                        <SortableTh label="Received" columnKey="received_count" align="right" sortKey={gs.key} sortDirection={gs.direction} sortCriteria={gs.criteria} onSort={(k) => multiSort.handleSort('comm_gmail', k)} style={{ textAlign: 'right' }} />
                        <SortableTh label="Sent" columnKey="sent_count" align="right" sortKey={gs.key} sortDirection={gs.direction} sortCriteria={gs.criteria} onSort={(k) => multiSort.handleSort('comm_gmail', k)} style={{ textAlign: 'right' }} />
                        <SortableTh label="Replied" columnKey="replied_count" align="right" sortKey={gs.key} sortDirection={gs.direction} sortCriteria={gs.criteria} onSort={(k) => multiSort.handleSort('comm_gmail', k)} style={{ textAlign: 'right' }} />
                        <SortableTh label="Unread" columnKey="unread_count" align="right" sortKey={gs.key} sortDirection={gs.direction} sortCriteria={gs.criteria} onSort={(k) => multiSort.handleSort('comm_gmail', k)} style={{ textAlign: 'right' }} />
                        <SortableTh label="Reply Ratio" columnKey="reply_ratio" align="right" sortKey={gs.key} sortDirection={gs.direction} sortCriteria={gs.criteria} onSort={(k) => multiSort.handleSort('comm_gmail', k)} style={{ textAlign: 'right' }} />
                      </tr>
                    </thead>
                    <tbody>
                      {sortedGmail.map((g) => {
                        const ratio = g.received_count > 0 ? Math.min(100, Math.round((g.replied_count / g.received_count) * 100)) : 0;
                        return (
                          <tr key={g.account_id}>
                            <td style={{ fontWeight: 600 }}>{g.llc_name || '—'}</td>
                            <td>
                              <code style={{ fontSize: '12px', background: 'var(--bg-tertiary)', padding: '2px 6px', borderRadius: '4px' }}>
                                {g.email_address}
                              </code>
                            </td>
                            <td>
                              <span className="tag" style={{ fontSize: '11px' }}>
                                {g.email_label || 'Dispatch'}
                              </span>
                            </td>
                            <td style={{ textAlign: 'right', fontWeight: 600, color: g.received_count > 0 ? '#fbbf24' : 'var(--text-muted)' }}>
                              {g.received_count}
                            </td>
                            <td style={{ textAlign: 'right', fontWeight: 500, color: g.sent_count > 0 ? '#34d399' : 'var(--text-muted)' }}>
                              {g.sent_count}
                            </td>
                            <td style={{ textAlign: 'right', fontWeight: 500, color: g.replied_count > 0 ? '#60a5fa' : 'var(--text-muted)' }}>
                              {g.replied_count}
                            </td>
                            <td style={{ textAlign: 'right', color: g.unread_count > 0 ? '#f87171' : 'var(--text-muted)' }}>
                              {g.unread_count}
                            </td>
                            <td style={{ textAlign: 'right', fontWeight: 600, color: ratio >= 50 ? '#34d399' : ratio > 0 ? '#fbbf24' : 'var(--text-muted)' }}>
                              {ratio}%
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                    );
                  })()}
                </div>
              )}
            </div>
          )}

          {/* Tab 3: Daily Historical Timeline */}
          {activeTab === 'timeline' && (
            <div className="card" style={{ marginBottom: '24px', padding: '20px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', flexWrap: 'wrap', gap: '8px' }}>
                <h2 style={{ fontSize: '16px', margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span>📅</span> Daily Historical Timeline & Saved Data
                </h2>
                <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                  All historical daily metrics stored persistently in US Time (UTC - 5)
                </span>
              </div>

              {data.timeline.length === 0 ? (
                <div style={{ padding: '30px', textAlign: 'center', color: 'var(--text-muted)' }}>
                  No historical daily records found in this range. Daily metrics are automatically saved upon sync.
                </div>
              ) : (
                <div className="table-responsive">
                  {(() => {
                    const ts = multiSort.getSortState('comm_timeline');
                    const sortedTimeline = multiSort.sortItems('comm_timeline', data.timeline, {
                      date: (t) => t.date,
                      total_calls: (t) => Number(t.total_calls) || 0,
                      call_duration_seconds: (t) => Number(t.call_duration_seconds) || 0,
                      calls_missed: (t) => Number(t.calls_missed) || 0,
                      messages_sent: (t) => Number(t.messages_sent) || 0,
                      received_count: (t) => Number(t.received_count) || 0,
                      sent_count: (t) => Number(t.sent_count) || 0,
                      replied_count: (t) => Number(t.replied_count) || 0,
                      unread_count: (t) => Number(t.unread_count) || 0,
                      total_volume: (t) => t.total_calls + t.messages_sent + t.sent_count + t.replied_count,
                    });
                    return (
                  <table className="table">
                    <thead>
                      <tr>
                        <SortableTh label="Date (US UTC-5)" columnKey="date" sortKey={ts.key} sortDirection={ts.direction} sortCriteria={ts.criteria} onSort={(k) => multiSort.handleSort('comm_timeline', k)} />
                        <SortableTh label="Calls" columnKey="total_calls" align="right" sortKey={ts.key} sortDirection={ts.direction} sortCriteria={ts.criteria} onSort={(k) => multiSort.handleSort('comm_timeline', k)} style={{ textAlign: 'right' }} />
                        <SortableTh label="Talk Time" columnKey="call_duration_seconds" align="right" sortKey={ts.key} sortDirection={ts.direction} sortCriteria={ts.criteria} onSort={(k) => multiSort.handleSort('comm_timeline', k)} style={{ textAlign: 'right' }} />
                        <SortableTh label="Missed" columnKey="calls_missed" align="right" sortKey={ts.key} sortDirection={ts.direction} sortCriteria={ts.criteria} onSort={(k) => multiSort.handleSort('comm_timeline', k)} style={{ textAlign: 'right' }} />
                        <SortableTh label="SMS Sent" columnKey="messages_sent" align="right" sortKey={ts.key} sortDirection={ts.direction} sortCriteria={ts.criteria} onSort={(k) => multiSort.handleSort('comm_timeline', k)} style={{ textAlign: 'right' }} />
                        <SortableTh label="Emails In" columnKey="received_count" align="right" sortKey={ts.key} sortDirection={ts.direction} sortCriteria={ts.criteria} onSort={(k) => multiSort.handleSort('comm_timeline', k)} style={{ textAlign: 'right' }} />
                        <SortableTh label="Emails Sent" columnKey="sent_count" align="right" sortKey={ts.key} sortDirection={ts.direction} sortCriteria={ts.criteria} onSort={(k) => multiSort.handleSort('comm_timeline', k)} style={{ textAlign: 'right' }} />
                        <SortableTh label="Replied" columnKey="replied_count" align="right" sortKey={ts.key} sortDirection={ts.direction} sortCriteria={ts.criteria} onSort={(k) => multiSort.handleSort('comm_timeline', k)} style={{ textAlign: 'right' }} />
                        <SortableTh label="Unread" columnKey="unread_count" align="right" sortKey={ts.key} sortDirection={ts.direction} sortCriteria={ts.criteria} onSort={(k) => multiSort.handleSort('comm_timeline', k)} style={{ textAlign: 'right' }} />
                        <SortableTh label="Total Volume" columnKey="total_volume" align="right" sortKey={ts.key} sortDirection={ts.direction} sortCriteria={ts.criteria} onSort={(k) => multiSort.handleSort('comm_timeline', k)} style={{ textAlign: 'right' }} />
                      </tr>
                    </thead>
                    <tbody>
                      {sortedTimeline.map((t) => {
                        const dayVol = t.total_calls + t.messages_sent + t.sent_count + t.replied_count;
                        return (
                          <tr key={t.date}>
                            <td style={{ fontWeight: 600, fontFamily: 'monospace' }}>{t.date}</td>
                            <td style={{ textAlign: 'right', fontWeight: 600, color: '#60a5fa' }}>{t.total_calls}</td>
                            <td style={{ textAlign: 'right' }}>{formatSecToMinSec(t.call_duration_seconds)}</td>
                            <td style={{ textAlign: 'right', color: t.calls_missed > 0 ? '#f87171' : 'var(--text-muted)' }}>{t.calls_missed}</td>
                            <td style={{ textAlign: 'right', color: '#a78bfa' }}>{t.messages_sent}</td>
                            <td style={{ textAlign: 'right', color: '#fbbf24' }}>{t.received_count}</td>
                            <td style={{ textAlign: 'right', color: '#34d399' }}>{t.sent_count}</td>
                            <td style={{ textAlign: 'right', color: '#60a5fa' }}>{t.replied_count}</td>
                            <td style={{ textAlign: 'right', color: t.unread_count > 0 ? '#f87171' : 'var(--text-muted)' }}>{t.unread_count}</td>
                            <td style={{ textAlign: 'right', fontWeight: 700, color: 'var(--accent-primary-hover)' }}>{dayVol}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                    );
                  })()}
                </div>
              )}
            </div>
          )}

          {/* Tab 4: Executive Report View (Print-optimized) */}
          {activeTab === 'report' && (
            <div 
              className="card print-report-container" 
              style={{
                marginBottom: '24px',
                padding: '30px',
                background: '#ffffff',
                color: '#0f172a',
                borderRadius: '12px',
                boxShadow: '0 4px 20px rgba(0,0,0,0.08)'
              }}
            >
              {/* Report Header */}
              <div style={{ borderBottom: '2px solid #0f172a', paddingBottom: '16px', marginBottom: '24px', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <div>
                  <h1 style={{ fontSize: '24px', fontWeight: 800, margin: '0 0 4px 0', color: '#0f172a' }}>
                    WINGROW COMPANY COMMUNICATIONS REPORT
                  </h1>
                  <p style={{ margin: 0, fontSize: '13px', color: '#475569' }}>
                    Official Communication Performance & Channel KPIs Audit
                  </p>
                </div>
                <div style={{ textAlign: 'right', fontSize: '12px', color: '#334155' }}>
                  <div><strong>Period:</strong> {data.periodLabel}</div>
                  <div><strong>Date Range:</strong> {data.startDate} to {data.endDate}</div>
                  <div><strong>Timezone:</strong> US Time (UTC - 5)</div>
                  <div><strong>Generated:</strong> {data.generatedAt}</div>
                </div>
              </div>

              {/* Report Executive Summary Grid */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '16px', marginBottom: '28px' }}>
                <div style={{ padding: '12px', background: '#f8fafc', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                  <div style={{ fontSize: '12px', color: '#64748b', fontWeight: 600 }}>TOTAL PHONE CALLS</div>
                  <div style={{ fontSize: '24px', fontWeight: 800, color: '#1e40af', marginTop: '4px' }}>{data.quo.totalCalls}</div>
                  <div style={{ fontSize: '11px', color: '#64748b', marginTop: '4px' }}>Missed: {data.quo.callsMissed}</div>
                </div>

                <div style={{ padding: '12px', background: '#f8fafc', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                  <div style={{ fontSize: '12px', color: '#64748b', fontWeight: 600 }}>TOTAL TALK TIME</div>
                  <div style={{ fontSize: '24px', fontWeight: 800, color: '#065f46', marginTop: '4px' }}>{data.quo.callHoursDecimal}</div>
                  <div style={{ fontSize: '11px', color: '#64748b', marginTop: '4px' }}>{data.quo.callDurationFormatted}</div>
                </div>

                <div style={{ padding: '12px', background: '#f8fafc', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                  <div style={{ fontSize: '12px', color: '#64748b', fontWeight: 600 }}>EMAILS RECEIVED</div>
                  <div style={{ fontSize: '24px', fontWeight: 800, color: '#92400e', marginTop: '4px' }}>{data.gmail.receivedToday}</div>
                  <div style={{ fontSize: '11px', color: '#64748b', marginTop: '4px' }}>Unread: {data.gmail.unreadToday}</div>
                </div>

                <div style={{ padding: '12px', background: '#f8fafc', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                  <div style={{ fontSize: '12px', color: '#64748b', fontWeight: 600 }}>EMAILS REPLIED</div>
                  <div style={{ fontSize: '24px', fontWeight: 800, color: '#155e75', marginTop: '4px' }}>{data.gmail.repliedToday}</div>
                  <div style={{ fontSize: '11px', color: '#64748b', marginTop: '4px' }}>Response Rate: {emailResponseRate}%</div>
                </div>
              </div>

              {/* Phone Table in Report */}
              <div style={{ marginBottom: '28px' }}>
                <h3 style={{ fontSize: '15px', fontWeight: 700, margin: '0 0 10px 0', color: '#0f172a', borderBottom: '1px solid #cbd5e1', paddingBottom: '6px' }}>
                  1. Quo Phone Lines Audit Breakdown
                </h3>
                {(() => {
                  const qrSort = multiSort.getSortState('comm_report_quo');
                  const sortedQuoReport = multiSort.sortItems('comm_report_quo', data.quo.statsByNumber, {
                    llc_name: (q) => q.llc_name || '',
                    phone_number: (q) => q.phone_number,
                    phone_label: (q) => q.phone_label || '',
                    total_calls: (q) => Number(q.total_calls) || 0,
                    calls_missed: (q) => Number(q.calls_missed) || 0,
                    call_duration_seconds: (q) => Number(q.call_duration_seconds) || 0,
                    messages_sent: (q) => Number(q.messages_sent) || 0,
                  });
                  return (
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
                  <thead>
                    <tr style={{ background: '#f1f5f9', borderBottom: '1px solid #cbd5e1' }}>
                      <SortableTh label="LLC" columnKey="llc_name" sortKey={qrSort.key} sortDirection={qrSort.direction} sortCriteria={qrSort.criteria} onSort={(k) => multiSort.handleSort('comm_report_quo', k)} style={{ padding: '8px', textAlign: 'left' }} />
                      <SortableTh label="Phone Number" columnKey="phone_number" sortKey={qrSort.key} sortDirection={qrSort.direction} sortCriteria={qrSort.criteria} onSort={(k) => multiSort.handleSort('comm_report_quo', k)} style={{ padding: '8px', textAlign: 'left' }} />
                      <SortableTh label="Role" columnKey="phone_label" sortKey={qrSort.key} sortDirection={qrSort.direction} sortCriteria={qrSort.criteria} onSort={(k) => multiSort.handleSort('comm_report_quo', k)} style={{ padding: '8px', textAlign: 'left' }} />
                      <SortableTh label="Calls" columnKey="total_calls" align="right" sortKey={qrSort.key} sortDirection={qrSort.direction} sortCriteria={qrSort.criteria} onSort={(k) => multiSort.handleSort('comm_report_quo', k)} style={{ padding: '8px', textAlign: 'right' }} />
                      <SortableTh label="Missed" columnKey="calls_missed" align="right" sortKey={qrSort.key} sortDirection={qrSort.direction} sortCriteria={qrSort.criteria} onSort={(k) => multiSort.handleSort('comm_report_quo', k)} style={{ padding: '8px', textAlign: 'right' }} />
                      <SortableTh label="Talk Time" columnKey="call_duration_seconds" align="right" sortKey={qrSort.key} sortDirection={qrSort.direction} sortCriteria={qrSort.criteria} onSort={(k) => multiSort.handleSort('comm_report_quo', k)} style={{ padding: '8px', textAlign: 'right' }} />
                      <SortableTh label="SMS" columnKey="messages_sent" align="right" sortKey={qrSort.key} sortDirection={qrSort.direction} sortCriteria={qrSort.criteria} onSort={(k) => multiSort.handleSort('comm_report_quo', k)} style={{ padding: '8px', textAlign: 'right' }} />
                    </tr>
                  </thead>
                  <tbody>
                    {sortedQuoReport.map(q => (
                      <tr key={q.phone_number_id} style={{ borderBottom: '1px solid #e2e8f0' }}>
                        <td style={{ padding: '8px', fontWeight: 600 }}>{q.llc_name}</td>
                        <td style={{ padding: '8px' }}>{q.phone_number}</td>
                        <td style={{ padding: '8px' }}>{q.phone_label}</td>
                        <td style={{ padding: '8px', textAlign: 'right', fontWeight: 700 }}>{q.total_calls}</td>
                        <td style={{ padding: '8px', textAlign: 'right', color: q.calls_missed > 0 ? '#dc2626' : '#64748b' }}>{q.calls_missed}</td>
                        <td style={{ padding: '8px', textAlign: 'right' }}>{formatSecToMinSec(q.call_duration_seconds)}</td>
                        <td style={{ padding: '8px', textAlign: 'right' }}>{q.messages_sent}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                  );
                })()}
              </div>

              {/* Gmail Table in Report */}
              <div>
                <h3 style={{ fontSize: '15px', fontWeight: 700, margin: '0 0 10px 0', color: '#0f172a', borderBottom: '1px solid #cbd5e1', paddingBottom: '6px' }}>
                  2. Gmail Accounts Audit Breakdown
                </h3>
                {(() => {
                  const grSort = multiSort.getSortState('comm_report_gmail');
                  const sortedGmailReport = multiSort.sortItems('comm_report_gmail', data.gmail.statsByAccount, {
                    llc_name: (g) => g.llc_name || '',
                    email_address: (g) => g.email_address,
                    email_label: (g) => g.email_label || '',
                    received_count: (g) => Number(g.received_count) || 0,
                    sent_count: (g) => Number(g.sent_count) || 0,
                    replied_count: (g) => Number(g.replied_count) || 0,
                    unread_count: (g) => Number(g.unread_count) || 0,
                    reply_pct: (g) => (g.received_count > 0 ? Math.min(100, Math.round((g.replied_count / g.received_count) * 100)) : 0),
                  });
                  return (
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
                  <thead>
                    <tr style={{ background: '#f1f5f9', borderBottom: '1px solid #cbd5e1' }}>
                      <SortableTh label="LLC" columnKey="llc_name" sortKey={grSort.key} sortDirection={grSort.direction} sortCriteria={grSort.criteria} onSort={(k) => multiSort.handleSort('comm_report_gmail', k)} style={{ padding: '8px', textAlign: 'left' }} />
                      <SortableTh label="Email Address" columnKey="email_address" sortKey={grSort.key} sortDirection={grSort.direction} sortCriteria={grSort.criteria} onSort={(k) => multiSort.handleSort('comm_report_gmail', k)} style={{ padding: '8px', textAlign: 'left' }} />
                      <SortableTh label="Role" columnKey="email_label" sortKey={grSort.key} sortDirection={grSort.direction} sortCriteria={grSort.criteria} onSort={(k) => multiSort.handleSort('comm_report_gmail', k)} style={{ padding: '8px', textAlign: 'left' }} />
                      <SortableTh label="Received" columnKey="received_count" align="right" sortKey={grSort.key} sortDirection={grSort.direction} sortCriteria={grSort.criteria} onSort={(k) => multiSort.handleSort('comm_report_gmail', k)} style={{ padding: '8px', textAlign: 'right' }} />
                      <SortableTh label="Sent" columnKey="sent_count" align="right" sortKey={grSort.key} sortDirection={grSort.direction} sortCriteria={grSort.criteria} onSort={(k) => multiSort.handleSort('comm_report_gmail', k)} style={{ padding: '8px', textAlign: 'right' }} />
                      <SortableTh label="Replied" columnKey="replied_count" align="right" sortKey={grSort.key} sortDirection={grSort.direction} sortCriteria={grSort.criteria} onSort={(k) => multiSort.handleSort('comm_report_gmail', k)} style={{ padding: '8px', textAlign: 'right' }} />
                      <SortableTh label="Unread" columnKey="unread_count" align="right" sortKey={grSort.key} sortDirection={grSort.direction} sortCriteria={grSort.criteria} onSort={(k) => multiSort.handleSort('comm_report_gmail', k)} style={{ padding: '8px', textAlign: 'right' }} />
                      <SortableTh label="Reply %" columnKey="reply_pct" align="right" sortKey={grSort.key} sortDirection={grSort.direction} sortCriteria={grSort.criteria} onSort={(k) => multiSort.handleSort('comm_report_gmail', k)} style={{ padding: '8px', textAlign: 'right' }} />
                    </tr>
                  </thead>
                  <tbody>
                    {sortedGmailReport.map(g => {
                      const r = g.received_count > 0 ? Math.min(100, Math.round((g.replied_count / g.received_count) * 100)) : 0;
                      return (
                        <tr key={g.account_id} style={{ borderBottom: '1px solid #e2e8f0' }}>
                          <td style={{ padding: '8px', fontWeight: 600 }}>{g.llc_name}</td>
                          <td style={{ padding: '8px' }}>{g.email_address}</td>
                          <td style={{ padding: '8px' }}>{g.email_label}</td>
                          <td style={{ padding: '8px', textAlign: 'right', fontWeight: 700 }}>{g.received_count}</td>
                          <td style={{ padding: '8px', textAlign: 'right' }}>{g.sent_count}</td>
                          <td style={{ padding: '8px', textAlign: 'right' }}>{g.replied_count}</td>
                          <td style={{ padding: '8px', textAlign: 'right', color: g.unread_count > 0 ? '#dc2626' : '#64748b' }}>{g.unread_count}</td>
                          <td style={{ padding: '8px', textAlign: 'right', fontWeight: 700 }}>{r}%</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                  );
                })()}
              </div>

              {/* Signoff / Footer */}
              <div style={{ marginTop: '36px', paddingTop: '16px', borderTop: '1px dashed #cbd5e1', display: 'flex', justifyContent: 'space-between', fontSize: '11px', color: '#64748b' }}>
                <div>WinGrow Automated System Audit &bull; Strict US Time (UTC - 5)</div>
                <div>Confidential &bull; Page 1 of 1</div>
              </div>
            </div>
          )}
        </>
      ) : null}
    </div>
  );
}
