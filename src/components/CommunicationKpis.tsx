'use client';

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { isAdmin } from '@/contexts/AuthContext';
import { useDepartment } from '@/contexts/DepartmentContext';
import { formatRelativeTimeAgo } from '@/lib/timezone';

type QuoStatItem = {
  id: number;
  phone_number_id: number;
  phone_number: string;
  phone_label?: string;
  llc_name?: string;
  total_calls: number;
  messages_sent: number;
  calls_missed: number;
  call_duration_seconds: number;
};

type GmailStatItem = {
  id: number;
  account_id: number;
  email_address: string;
  email_label?: string;
  llc_name?: string;
  received_count: number;
  sent_count: number;
  replied_count: number;
  drafted_count: number;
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

type CommunicationKpisData = {
  date: string;
  department?: string;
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

interface CommunicationKpisProps {
  userRole: string;
}

export default function CommunicationKpis({ userRole }: CommunicationKpisProps) {
  const { activeDepartment } = useDepartment();
  const [data, setData] = useState<CommunicationKpisData | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [selectedLlc, setSelectedLlc] = useState<string>('all');
  const [selectedNumberId, setSelectedNumberId] = useState<string>('all');
  const [lastSyncTime, setLastSyncTime] = useState<string>('');

  // Reset filter when department changes
  useEffect(() => {
    setSelectedLlc('all');
    setSelectedNumberId('all');
  }, [activeDepartment]);

  const fetchMetrics = useCallback(async (silent = false) => {
    try {
      const params = new URLSearchParams();
      if (activeDepartment && activeDepartment !== 'ALL') {
        params.set('department', activeDepartment);
      }
      if (selectedLlc !== 'all') params.set('llc_id', selectedLlc);
      if (selectedNumberId !== 'all') params.set('phone_number_id', selectedNumberId);

      const res = await fetch(`/api/kpi/communications?${params.toString()}`);
      if (res.ok) {
        const json = await res.json();
        setData(json);
        if (json.syncStatus?.lastSyncAtFormatted && json.syncStatus.lastSyncAtFormatted !== '—') {
          setLastSyncTime(json.syncStatus.lastSyncAtFormatted);
        }
      }
    } catch (err) {
      if (!silent) {
        console.error('Error fetching communication KPIs:', err);
      }
    } finally {
      if (!silent) {
        setLoading(false);
      }
    }
  }, [activeDepartment, selectedLlc, selectedNumberId]);

  useEffect(() => {
    fetchMetrics(false);
  }, [fetchMetrics]);

  // Passive background refresh every 60s when tab is visible so 15-min auto-sync updates appear automatically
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
      const res = await fetch('/api/kpi/communications/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          llc_id: selectedLlc !== 'all' ? selectedLlc : undefined,
          department: activeDepartment && activeDepartment !== 'ALL' ? activeDepartment : undefined,
        }),
      });
      const json = await res.json();
      if (json.syncStatus?.lastSyncAtFormatted && json.syncStatus.lastSyncAtFormatted !== '—') {
        setLastSyncTime(json.syncStatus.lastSyncAtFormatted);
      } else if (json.timestamp) {
        setLastSyncTime(json.timestamp);
      }
      await fetchMetrics(true);
    } catch (e) {
      console.error('Sync failed:', e);
    } finally {
      setSyncing(false);
    }
  };

  const formatSecs = (seconds: number) => {
    if (!seconds || seconds <= 0) return '0m';
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    if (h > 0) return `${h}h ${m > 0 ? `${m}m` : ''}`.trim();
    return `${m}m`;
  };

  if (loading && !data) {
    return (
      <div className="card" style={{ marginBottom: 'var(--space-xl)', padding: '24px', textAlign: 'center' }}>
        <div className="loading-spinner"><div className="spinner" /></div>
        <div style={{ color: 'var(--text-muted)', fontSize: '12px', marginTop: '8px' }}>Loading Communication KPIs...</div>
      </div>
    );
  }

  if (!data) return null;

  // Filter phone numbers by selected LLC if HOD
  const availableNumbers = selectedLlc === 'all' 
    ? data.phoneNumbers 
    : data.phoneNumbers.filter(p => String(p.llc_id) === String(selectedLlc));

  // Determine active Quo metrics to display
  let displayQuo = {
    totalCalls: data.quo.totalCalls,
    messagesSent: data.quo.messagesSent,
    callsMissed: data.quo.callsMissed,
    callDurationSeconds: data.quo.callDurationSeconds,
    durationFormatted: data.quo.callDurationFormatted,
    hoursDecimal: data.quo.callHoursDecimal,
  };

  if (selectedNumberId !== 'all') {
    const singleStat = data.quo.statsByNumber.find(s => String(s.phone_number_id) === String(selectedNumberId));
    if (singleStat) {
      displayQuo = {
        totalCalls: singleStat.total_calls,
        messagesSent: singleStat.messages_sent,
        callsMissed: singleStat.calls_missed,
        callDurationSeconds: singleStat.call_duration_seconds,
        durationFormatted: formatSecs(singleStat.call_duration_seconds),
        hoursDecimal: `${(singleStat.call_duration_seconds / 3600).toFixed(1)} hrs`,
      };
    } else {
      displayQuo = {
        totalCalls: 0,
        messagesSent: 0,
        callsMissed: 0,
        callDurationSeconds: 0,
        durationFormatted: '0m',
        hoursDecimal: '0.0 hrs',
      };
    }
  }

  const isHodUser = isAdmin(userRole);

  return (
    <div
      className="card"
      style={{
        marginBottom: 'var(--space-xl)',
        background: 'linear-gradient(145deg, var(--bg-card) 0%, rgba(21, 28, 46, 0.95) 100%)',
        border: '1px solid var(--border-primary)',
        borderRadius: '16px',
        padding: '20px 24px',
        boxShadow: 'var(--shadow-md)',
      }}
    >
      {/* Top Header & Filters */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '14px',
          paddingBottom: '16px',
          borderBottom: '1px solid var(--border-secondary)',
          marginBottom: '20px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <div
            style={{
              width: '42px',
              height: '42px',
              borderRadius: '10px',
              background: 'linear-gradient(135deg, rgba(99, 102, 241, 0.2) 0%, rgba(59, 130, 246, 0.15) 100%)',
              border: '1px solid rgba(99, 102, 241, 0.35)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '22px',
            }}
          >
            📡
          </div>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 700, color: 'var(--text-primary)' }}>
                {userRole === 'CRO' ? 'My LLC Communication KPIs' : 'Company Communication KPIs (Today)'}
              </h3>
              <span
                className="tag"
                style={{
                  background: activeDepartment === 'RESIDENTIAL_DEVELOPMENT' ? 'rgba(139, 92, 246, 0.18)' : 'rgba(59, 130, 246, 0.18)',
                  color: activeDepartment === 'RESIDENTIAL_DEVELOPMENT' ? '#c4b5fd' : '#93c5fd',
                  fontSize: '11px',
                  fontWeight: 600,
                  border: activeDepartment === 'RESIDENTIAL_DEVELOPMENT' ? '1px solid rgba(139, 92, 246, 0.35)' : '1px solid rgba(59, 130, 246, 0.35)',
                }}
              >
                {activeDepartment === 'RESIDENTIAL_DEVELOPMENT' ? '🏡 Residential' : activeDepartment === 'COMMERCIAL' ? '🏗️ Commercial' : '📋 Preservation'}
              </span>
              <span
                className="tag"
                style={{
                  background: data.quo.isConfigured ? 'rgba(16, 185, 129, 0.15)' : 'rgba(245, 158, 11, 0.15)',
                  color: data.quo.isConfigured ? '#34d399' : '#fbbf24',
                  fontSize: '11px',
                  border: data.quo.isConfigured ? '1px solid rgba(16, 185, 129, 0.3)' : '1px solid rgba(245, 158, 11, 0.3)',
                }}
              >
                {data.quo.isConfigured ? '● Quo API Connected' : '⚡ Setup API Key'}
              </span>
              <span
                className="tag"
                style={{
                  background: data.syncStatus?.isRunning ? 'rgba(59, 130, 246, 0.15)' : 'rgba(16, 185, 129, 0.12)',
                  color: data.syncStatus?.isRunning ? '#60a5fa' : '#34d399',
                  fontSize: '11px',
                  border: data.syncStatus?.isRunning ? '1px solid rgba(59, 130, 246, 0.3)' : '1px solid rgba(16, 185, 129, 0.25)',
                }}
                title={
                  data.syncStatus?.nextSyncAtFormatted && data.syncStatus.nextSyncAtFormatted !== '—'
                    ? `Quo & Gmail sync automatically in background every ${data.syncStatus.intervalMinutes} mins. Next sync: ${data.syncStatus.nextSyncAtFormatted}`
                    : 'Quo & Gmail sync automatically in background every 15 mins'
                }
              >
                {data.syncStatus?.isRunning ? '🔄 Auto-Syncing...' : `🟢 Auto-Sync: Every ${data.syncStatus?.intervalMinutes || 15}m`}
              </span>
            </div>
            <p style={{ margin: '2px 0 0', fontSize: '12.5px', color: 'var(--text-muted)' }}>
              Live activity tracking for Quo (Calls & SMS) and Gmail client/vendor correspondence
            </p>
          </div>
        </div>

        {/* Controls */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          {/* LLC Filter (for HOD or CRO with multiple LLCs) */}
          {data.llcs.length > 1 && (
            <select
              className="form-select form-input-sm"
              value={selectedLlc}
              onChange={e => {
                setSelectedLlc(e.target.value);
                setSelectedNumberId('all');
              }}
              style={{ minWidth: '150px', fontSize: '12px' }}
              title="Filter communication by LLC Entity"
            >
              <option value="all">🏛️ {isHodUser ? 'All LLC Entities' : 'All My LLCs'}</option>
              {data.llcs.map(l => (
                <option key={l.id} value={l.id}>
                  🏛️ {l.name}
                </option>
              ))}
            </select>
          )}

          {/* Sync Button */}
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={handleSyncNow}
            disabled={syncing}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px', padding: '6px 12px' }}
            title="Fetch latest updates from Quo and Gmail"
          >
            <span style={{ display: 'inline-block', transform: syncing ? 'rotate(360deg)' : 'none', transition: 'transform 0.5s' }}>
              🔄
            </span>
            {syncing ? 'Syncing...' : 'Sync Now'}
          </button>

          {/* Link to Full Communications Page */}
          <Link
            href="/communications"
            className="btn btn-primary btn-sm"
            style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px', padding: '6px 12px' }}
            title="Open dedicated Communications KPI & Reports page"
          >
            <span>📡</span> Full Report & History →
          </Link>

          {/* Manage Settings Link for HOD */}
          {isHodUser && (
            <Link
              href="/admin/communications"
              className="btn btn-ghost btn-sm"
              style={{ fontSize: '12px', padding: '6px 10px', color: 'var(--accent-primary-hover)' }}
              title="Configure Quo API keys, Gmail credentials, and phone numbers"
            >
              ⚙️ Settings
            </Link>
          )}
        </div>
      </div>

      {/* Quo Phone Number Tabs / Distinction Selector */}
      {availableNumbers.length > 0 && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            flexWrap: 'wrap',
            marginBottom: '18px',
            padding: '10px 14px',
            background: 'var(--bg-secondary)',
            borderRadius: '10px',
            border: '1px solid var(--border-secondary)',
          }}
        >
          <span style={{ fontSize: '11.5px', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
            Quo Phone Lines ({availableNumbers.length}):
          </span>
          <button
            type="button"
            className={`tag ${selectedNumberId === 'all' ? 'active' : ''}`}
            onClick={() => setSelectedNumberId('all')}
            style={{
              cursor: 'pointer',
              fontSize: '11.5px',
              padding: '4px 10px',
              background: selectedNumberId === 'all' ? 'var(--accent-primary-light)' : 'var(--bg-tertiary)',
              color: selectedNumberId === 'all' ? 'var(--accent-primary-hover)' : 'var(--text-secondary)',
              border: selectedNumberId === 'all' ? '1px solid var(--accent-primary)' : '1px solid var(--border-secondary)',
              borderRadius: '6px',
            }}
          >
            All Numbers Combined
          </button>
          {availableNumbers.map(pn => (
            <button
              key={pn.id}
              type="button"
              className={`tag ${selectedNumberId === String(pn.id) ? 'active' : ''}`}
              onClick={() => setSelectedNumberId(String(pn.id))}
              style={{
                cursor: 'pointer',
                fontSize: '11.5px',
                padding: '4px 10px',
                background: selectedNumberId === String(pn.id) ? 'rgba(59, 130, 246, 0.2)' : 'var(--bg-tertiary)',
                color: selectedNumberId === String(pn.id) ? '#93c5fd' : 'var(--text-secondary)',
                border: selectedNumberId === String(pn.id) ? '1px solid rgba(59, 130, 246, 0.5)' : '1px solid var(--border-secondary)',
                borderRadius: '6px',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
              }}
              title={`${pn.phone_number} (${pn.label}) — Assigned to ${pn.llc_name}`}
            >
              <span>📞</span>
              <strong>{pn.phone_number}</strong>
              <span style={{ opacity: 0.7, fontSize: '10.5px' }}>({pn.label})</span>
              {isHodUser && selectedLlc === 'all' && (
                <span style={{ fontSize: '10px', color: 'var(--accent-primary)', marginLeft: '3px' }}>[{pn.llc_name}]</span>
              )}
            </button>
          ))}
        </div>
      )}

      {/* Grid of KPI Sections: Left is Quo, Right is Gmail */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))',
          gap: '20px',
        }}
      >
        {/* ========================================================= */}
        {/* QUO (OPENPHONE) SECTION */}
        {/* ========================================================= */}
        <div
          style={{
            background: 'var(--bg-secondary)',
            border: '1px solid rgba(99, 102, 241, 0.25)',
            borderRadius: '12px',
            padding: '16px 18px',
            display: 'flex',
            flexDirection: 'column',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{ fontSize: '18px' }}>📞</span>
              <div>
                <h4 style={{ margin: 0, fontSize: '14px', fontWeight: 700, color: 'var(--text-primary)' }}>
                  Quo Phone & SMS Activity
                </h4>
                <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                  {selectedNumberId === 'all' ? `All numbers for ${selectedLlc === 'all' ? 'All LLCs' : data.llcs.find(l => String(l.id) === selectedLlc)?.name || 'selected LLC'}` : 'Filtered by selected phone line'}
                </span>
              </div>
            </div>
            <span
              className="tag"
              style={{
                background: 'rgba(99, 102, 241, 0.15)',
                color: 'var(--accent-primary-hover)',
                fontSize: '11px',
                fontWeight: 600,
              }}
            >
              Today
            </span>
          </div>

          {availableNumbers.length === 0 && (
            <div style={{ padding: '8px 12px', background: 'var(--bg-tertiary)', borderRadius: '6px', border: '1px dashed var(--border-secondary)', marginBottom: '14px', fontSize: '11.5px', color: 'var(--text-muted)' }}>
              ℹ️ No phone numbers configured for this LLC yet.{isHodUser ? ' Add lines in Admin > Communications.' : ' Please request HOD to add this LLC\'s line.'}
            </div>
          )}

          {/* 4 Quo Stat Cards */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(2, 1fr)',
              gap: '12px',
              flex: 1,
            }}
          >
            {/* 1. Total Calls */}
            <div
              style={{
                background: 'var(--bg-card)',
                border: '1px solid var(--border-secondary)',
                borderRadius: '10px',
                padding: '12px 14px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  Total Calls
                </span>
                <span style={{ fontSize: '16px' }}>📞</span>
              </div>
              <div style={{ fontSize: '24px', fontWeight: 800, color: 'var(--text-primary)', marginTop: '4px' }}>
                {displayQuo.totalCalls}
              </div>
              <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>
                Incoming & outgoing
              </div>
            </div>

            {/* 2. Messages Sent */}
            <div
              style={{
                background: 'rgba(59, 130, 246, 0.05)',
                border: '1px solid rgba(59, 130, 246, 0.25)',
                borderRadius: '10px',
                padding: '12px 14px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span style={{ fontSize: '11px', fontWeight: 600, color: '#60a5fa', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  Messages Sent
                </span>
                <span style={{ fontSize: '16px' }}>💬</span>
              </div>
              <div style={{ fontSize: '24px', fontWeight: 800, color: '#3b82f6', marginTop: '4px' }}>
                {displayQuo.messagesSent}
              </div>
              <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>
                SMS sent to vendors/clients
              </div>
            </div>

            {/* 3. Calls Missed */}
            <div
              style={{
                background: displayQuo.callsMissed > 0 ? 'rgba(239, 68, 68, 0.08)' : 'var(--bg-card)',
                border: displayQuo.callsMissed > 0 ? '1px solid rgba(239, 68, 68, 0.35)' : '1px solid var(--border-secondary)',
                borderRadius: '10px',
                padding: '12px 14px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span style={{ fontSize: '11px', fontWeight: 600, color: displayQuo.callsMissed > 0 ? '#f87171' : 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  Calls Missed
                </span>
                <span style={{ fontSize: '16px' }}>📵</span>
              </div>
              <div style={{ fontSize: '24px', fontWeight: 800, color: displayQuo.callsMissed > 0 ? '#ef4444' : 'var(--text-primary)', marginTop: '4px' }}>
                {displayQuo.callsMissed}
              </div>
              <div style={{ fontSize: '11px', color: displayQuo.callsMissed > 0 ? '#f87171' : 'var(--text-muted)', marginTop: '2px' }}>
                {displayQuo.callsMissed > 0 ? 'Requires attention' : 'Zero missed calls'}
              </div>
            </div>

            {/* 4. Total Call Hours */}
            <div
              style={{
                background: 'rgba(16, 185, 129, 0.05)',
                border: '1px solid rgba(16, 185, 129, 0.25)',
                borderRadius: '10px',
                padding: '12px 14px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span style={{ fontSize: '11px', fontWeight: 600, color: '#34d399', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  Call Duration
                </span>
                <span style={{ fontSize: '16px' }}>⏱️</span>
              </div>
              <div style={{ fontSize: '22px', fontWeight: 800, color: '#10b981', marginTop: '4px' }}>
                {displayQuo.durationFormatted}
              </div>
              <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>
                {displayQuo.hoursDecimal} talk time
              </div>
            </div>
          </div>
        </div>

        {/* ========================================================= */}
        {/* GMAIL SECTION */}
        {/* ========================================================= */}
        <div
          style={{
            background: 'var(--bg-secondary)',
            border: '1px solid rgba(245, 158, 11, 0.25)',
            borderRadius: '12px',
            padding: '16px 18px',
            display: 'flex',
            flexDirection: 'column',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{ fontSize: '18px' }}>✉️</span>
              <div>
                <h4 style={{ margin: 0, fontSize: '14px', fontWeight: 700, color: 'var(--text-primary)' }}>
                  Gmail Client & Vendor Activity
                </h4>
                <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                  Excludes PPW & security/auth codes
                </span>
              </div>
            </div>
            <span
              className="tag"
              style={{
                background: 'rgba(245, 158, 11, 0.15)',
                color: 'var(--status-follow-up)',
                fontSize: '11px',
                fontWeight: 600,
              }}
            >
              Today
            </span>
          </div>

          {data.gmail.statsByAccount.length === 0 && (
            <div style={{ padding: '8px 12px', background: 'var(--bg-tertiary)', borderRadius: '6px', border: '1px dashed var(--border-secondary)', marginBottom: '14px', fontSize: '11.5px', color: 'var(--text-muted)' }}>
              ℹ️ No dispatch mailboxes configured for this LLC yet.{isHodUser ? ' Add mailboxes in Admin > Communications.' : ' Please request HOD to add this LLC\'s mailbox.'}
            </div>
          )}

          {/* 5 Gmail Stat Cards in Responsive Grid */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))',
              gap: '10px',
              flex: 1,
            }}
          >
            {/* 1. Received Today */}
            <div
              style={{
                background: 'var(--bg-card)',
                border: '1px solid var(--border-secondary)',
                borderRadius: '10px',
                padding: '10px 12px',
              }}
              title="Emails received today, excluding PPW, auth codes, and automated alerts"
            >
              <div style={{ fontSize: '10px', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                Received
              </div>
              <div style={{ fontSize: '20px', fontWeight: 800, color: 'var(--text-primary)', marginTop: '2px' }}>
                {data.gmail.receivedToday}
              </div>
              <div style={{ fontSize: '10px', color: '#10b981', marginTop: '2px', fontWeight: 500 }}>
                Filtered valid
              </div>
            </div>

            {/* 2. Sent Today */}
            <div
              style={{
                background: 'rgba(59, 130, 246, 0.05)',
                border: '1px solid rgba(59, 130, 246, 0.25)',
                borderRadius: '10px',
                padding: '10px 12px',
              }}
              title="Total emails sent today"
            >
              <div style={{ fontSize: '10px', fontWeight: 600, color: '#60a5fa', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                Sent
              </div>
              <div style={{ fontSize: '20px', fontWeight: 800, color: '#3b82f6', marginTop: '2px' }}>
                {data.gmail.sentToday}
              </div>
              <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginTop: '2px' }}>
                Outbound
              </div>
            </div>

            {/* 3. Replied Today */}
            <div
              style={{
                background: 'rgba(168, 85, 247, 0.05)',
                border: '1px solid rgba(168, 85, 247, 0.25)',
                borderRadius: '10px',
                padding: '10px 12px',
              }}
              title="Emails sent as replies to existing client/vendor threads"
            >
              <div style={{ fontSize: '10px', fontWeight: 600, color: '#c084fc', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                Replied
              </div>
              <div style={{ fontSize: '20px', fontWeight: 800, color: '#a855f7', marginTop: '2px' }}>
                {data.gmail.repliedToday}
              </div>
              <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginTop: '2px' }}>
                Thread replies
              </div>
            </div>

            {/* 4. Drafted Today */}
            <div
              style={{
                background: 'var(--bg-card)',
                border: '1px solid var(--border-secondary)',
                borderRadius: '10px',
                padding: '10px 12px',
              }}
              title="Draft emails saved today"
            >
              <div style={{ fontSize: '10px', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                Drafted
              </div>
              <div style={{ fontSize: '20px', fontWeight: 800, color: 'var(--text-primary)', marginTop: '2px' }}>
                {data.gmail.draftedToday}
              </div>
              <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginTop: '2px' }}>
                In progress
              </div>
            </div>

            {/* 5. Unread Today */}
            <div
              style={{
                background: data.gmail.unreadToday > 0 ? 'rgba(234, 179, 8, 0.08)' : 'var(--bg-card)',
                border: data.gmail.unreadToday > 0 ? '1px solid rgba(234, 179, 8, 0.35)' : '1px solid var(--border-secondary)',
                borderRadius: '10px',
                padding: '10px 12px',
              }}
              title="Unread emails in inbox"
            >
              <div style={{ fontSize: '10px', fontWeight: 600, color: data.gmail.unreadToday > 0 ? '#facc15' : 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                Unread
              </div>
              <div style={{ fontSize: '20px', fontWeight: 800, color: data.gmail.unreadToday > 0 ? '#eab308' : 'var(--text-primary)', marginTop: '2px' }}>
                {data.gmail.unreadToday}
              </div>
              <div style={{ fontSize: '10px', color: data.gmail.unreadToday > 0 ? '#facc15' : 'var(--text-muted)', marginTop: '2px' }}>
                Pending inbox
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Footer Info & Last Sync timestamp */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '8px',
          marginTop: '16px',
          paddingTop: '12px',
          borderTop: '1px solid var(--border-secondary)',
          fontSize: '11.5px',
          color: 'var(--text-muted)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <span>ℹ️</span>
          <span>
            Quo & Gmail stats update automatically every {data.syncStatus?.intervalMinutes || 15} minutes in the background & via webhooks. Email counter excludes: <code>{data.gmail.excludedKeywords}</code>.
          </span>
        </div>
        <div
          style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}
          title={
            data.syncStatus
              ? `Quo Last Sync: ${data.syncStatus.lastQuoSyncAtFormatted} | Gmail Last Sync: ${data.syncStatus.lastGmailSyncAtFormatted} | Next Auto-Sync: ${data.syncStatus.nextSyncAtFormatted}`
              : undefined
          }
        >
          <span>🕒</span>
          {data.syncStatus?.lastSyncAtFormatted && data.syncStatus.lastSyncAtFormatted !== '—' ? (
            <>
              <span>
                Last updated: <strong style={{ color: 'var(--text-primary)' }}>{data.syncStatus.lastSyncAtFormatted}</strong>
              </span>
              {formatRelativeTimeAgo(data.syncStatus.lastSyncAt) && (
                <span>({formatRelativeTimeAgo(data.syncStatus.lastSyncAt)})</span>
              )}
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
            </>
          ) : lastSyncTime ? (
            <span>Last updated: <strong style={{ color: 'var(--text-primary)' }}>{lastSyncTime}</strong></span>
          ) : (
            <span>Tracking active for {data.date} (auto-sync pending)</span>
          )}
        </div>
      </div>
    </div>
  );
}
