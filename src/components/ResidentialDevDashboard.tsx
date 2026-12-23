'use client';

import { useState } from 'react';
import Link from 'next/link';
import { isAdmin, isHod } from '@/contexts/AuthContext';
import RdPipelineTracker, { RdStage } from '@/components/RdPipelineTracker';
import RdFinancialEditRequests from '@/components/RdFinancialEditRequests';
import { canReviewRdFinancialEdits } from '@/lib/rdFinancialEditTypes';
import { WorkOrder } from '@/lib/db';
import { SortableTh } from '@/components/SortableTh';
import { useMultiTableSort } from '@/lib/tableSort';
import {
  parseUsEasternToEpochMs,
  formatUtcMinus5DateTime,
  formatUtcMinus5Date,
  formatUsEasternParts,
} from '@/lib/timezone';

interface Props {
  user: any;
  stats: any;
  queues: any;
  onRefresh?: () => void;
}

export default function ResidentialDevDashboard({ user, stats, queues, onRefresh }: Props) {
  const [selectedWo, setSelectedWo] = useState<WorkOrder | null>(null);
  const [activeTab, setActiveTab] = useState<'board' | 'table' | 'approvals' | RdStage>('board');
  const [quickSubmittingId, setQuickSubmittingId] = useState<number | null>(null);

  const rdQueues = queues?.rdPipelineQueues || {
    imported: [],
    assigned: [],
    scheduled: [],
    inProgress: [],
    rfo: [],
    closed: [],
    pendingReverts: [],
  };

  const pendingReverts: any[] = rdQueues.pendingReverts || [];
  const pendingFinancialEditCount = rdQueues.pendingFinancialEditCount || 0;
  const totalPendingApprovals = pendingReverts.length + pendingFinancialEditCount;
  const [approvalSubmittingId, setApprovalSubmittingId] = useState<number | null>(null);
  const [approvalNotes, setApprovalNotes] = useState<Record<number, string>>({});
  const [showHistory, setShowHistory] = useState(false);
  const [historyList, setHistoryList] = useState<any[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [approvalMsg, setApprovalMsg] = useState('');
  const multiSort = useMultiTableSort();

  const isHodOrManager = Boolean(
    user && (
      user.role === 'SUPER_ADMIN' ||
      user.role === 'HOD' ||
      user.role === 'MANAGER' ||
      user.role === 'BDO_MANAGER'
    )
  );

  const fetchHistory = async () => {
    setHistoryLoading(true);
    try {
      const res = await fetch('/api/rd/stage-reverts?status=all').then(r => r.json());
      setHistoryList(res.requests || []);
    } catch {
      // ignore
    } finally {
      setHistoryLoading(false);
    }
  };

  const handleApproveRevert = async (requestId: number) => {
    setApprovalSubmittingId(requestId);
    setApprovalMsg('');
    try {
      const res = await fetch('/api/rd/stage-reverts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'approve',
          request_id: requestId,
          review_notes: approvalNotes[requestId] || '',
        }),
      });
      const data = await res.json();
      if (res.ok) {
        setApprovalMsg('✅ Stage rollback approved successfully.');
        setTimeout(() => setApprovalMsg(''), 4000);
        if (onRefresh) onRefresh();
        if (showHistory) fetchHistory();
      } else {
        setApprovalMsg(`⚠️ ${data.error || 'Failed to approve rollback'}`);
        setTimeout(() => setApprovalMsg(''), 5000);
      }
    } catch {
      setApprovalMsg('⚠️ Network error approving rollback. Please try again.');
      setTimeout(() => setApprovalMsg(''), 5000);
    } finally {
      setApprovalSubmittingId(null);
    }
  };

  const handleRejectRevert = async (requestId: number) => {
    setApprovalSubmittingId(requestId);
    setApprovalMsg('');
    try {
      const res = await fetch('/api/rd/stage-reverts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'reject',
          request_id: requestId,
          review_notes: approvalNotes[requestId] || '',
        }),
      });
      const data = await res.json();
      if (res.ok) {
        setApprovalMsg('❌ Stage rollback request rejected.');
        setTimeout(() => setApprovalMsg(''), 4000);
        if (onRefresh) onRefresh();
        if (showHistory) fetchHistory();
      } else {
        setApprovalMsg(`⚠️ ${data.error || 'Failed to reject rollback'}`);
        setTimeout(() => setApprovalMsg(''), 5000);
      }
    } catch {
      setApprovalMsg('⚠️ Network error rejecting rollback. Please try again.');
      setTimeout(() => setApprovalMsg(''), 5000);
    } finally {
      setApprovalSubmittingId(null);
    }
  };

  const rdStats = stats?.rdStats || {
    imported: rdQueues.imported?.length || 0,
    assigned: rdQueues.assigned?.length || 0,
    scheduled: rdQueues.scheduled?.length || 0,
    inProgress: rdQueues.inProgress?.length || 0,
    rfo: rdQueues.rfo?.length || 0,
    closed: rdQueues.closed?.length || 0,
    unresponsive: 0,
    pendingApprovals: pendingReverts.length,
  };

  const stages: {
    key: RdStage;
    label: string;
    icon: string;
    color: string;
    textColor: string;
    badgeBg: string;
    description: string;
    items: WorkOrder[];
  }[] = [
    {
      key: 'Imported',
      label: 'Imported',
      icon: '📥',
      color: '#94a3b8',
      textColor: 'var(--text-secondary)',
      badgeBg: 'rgba(148, 163, 184, 0.15)',
      description: 'No Task · Idle timing starts',
      items: rdQueues.imported || [],
    },
    {
      key: 'Assigned',
      label: 'Assigned',
      icon: '👤',
      color: '#3b82f6',
      textColor: 'var(--text-blue)',
      badgeBg: 'rgba(59, 130, 246, 0.15)',
      description: 'Vendor assignment & resident scheduling',
      items: rdQueues.assigned || [],
    },
    {
      key: 'Scheduled',
      label: 'Scheduled',
      icon: '📅',
      color: '#8b5cf6',
      textColor: 'var(--text-violet)',
      badgeBg: 'rgba(139, 92, 246, 0.15)',
      description: 'Waiting for scheduled appointment time',
      items: rdQueues.scheduled || [],
    },
    {
      key: 'In progress',
      label: 'In Progress',
      icon: '🔨',
      color: '#f59e0b',
      textColor: 'var(--text-amber)',
      badgeBg: 'rgba(245, 158, 11, 0.15)',
      description: 'Vendor at property · Photos · QC',
      items: rdQueues.inProgress || [],
    },
    {
      key: 'RFO',
      label: 'RFO (Ready for Office)',
      icon: '📋',
      color: '#06b6d4',
      textColor: 'var(--text-cyan)',
      badgeBg: 'rgba(6, 182, 212, 0.15)',
      description: 'Turnaround timer active · Invoice submission',
      items: rdQueues.rfo || [],
    },
    {
      key: 'Closed',
      label: 'Closed',
      icon: '🏁',
      color: '#10b981',
      textColor: 'var(--text-emerald)',
      badgeBg: 'rgba(16, 185, 129, 0.15)',
      description: 'Completed work order & invoice',
      items: rdQueues.closed || [],
    },
  ];

  // Helper to format duration
  const formatDuration = (fromIso?: string | null, toIso?: string | null) => {
    const start = parseUsEasternToEpochMs(fromIso);
    if (start == null) return '—';
    const end = toIso ? parseUsEasternToEpochMs(toIso) : Date.now();
    if (end == null) return '—';
    const diffMs = Math.max(0, end - start);
    const mins = Math.floor(diffMs / (1000 * 60));
    const hours = Math.floor(mins / 60);
    const days = Math.floor(hours / 24);

    if (days > 0) return `${days}d ${hours % 24}h`;
    if (hours > 0) return `${hours}h ${mins % 60}m`;
    return `${mins}m`;
  };

  const handleQuickStep = async (woId: number, step: string, payload: Record<string, any> = {}) => {
    setQuickSubmittingId(woId);
    try {
      const res = await fetch(`/api/work-orders/${woId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'rd_pipeline_step',
          step,
          ...payload,
        }),
      });
      if (res.ok) {
        if (onRefresh) onRefresh();
        if (selectedWo && selectedWo.id === woId) {
          // refresh selected modal work order
          const refreshed = await fetch(`/api/work-orders/${woId}`).then(r => r.json());
          if (refreshed.workOrder) setSelectedWo(refreshed.workOrder);
        }
      }
    } catch {
      // ignore
    } finally {
      setQuickSubmittingId(null);
    }
  };

  return (
    <div style={{ maxWidth: '1440px', margin: '0 auto', paddingBottom: '50px' }}>
      {/* Header Banner */}
      <div className="page-header" style={{ marginBottom: '20px' }}>
        <div className="page-header-row">
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <div style={{
                width: '42px',
                height: '42px',
                borderRadius: '10px',
                background: 'linear-gradient(135deg, rgba(16, 185, 129, 0.25) 0%, rgba(6, 182, 212, 0.15) 100%)',
                border: '1px solid rgba(16, 185, 129, 0.4)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '22px'
              }}>
                🏡
              </div>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <h2 style={{ margin: 0, fontSize: '24px', fontWeight: 800 }}>
                    Residential Development (RD) Pipeline
                  </h2>
                  <span style={{
                    fontSize: '11px',
                    fontWeight: 700,
                    padding: '2px 8px',
                    borderRadius: '12px',
                    background: 'rgba(16, 185, 129, 0.15)',
                    color: 'var(--text-emerald)',
                    border: '1px solid rgba(16, 185, 129, 0.3)'
                  }}>
                    6-STAGE WORKFLOW
                  </span>
                </div>
                <p style={{ margin: '3px 0 0 0', fontSize: '13px', color: 'var(--text-tertiary)' }}>
                  Interactive work order pipeline: Imported → Assigned → Scheduled → In progress → RFO → Closed
                </p>
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            {onRefresh && (
              <button
                type="button"
                onClick={onRefresh}
                className="btn btn-secondary btn-sm"
                title="Refresh pipeline queues"
              >
                🔄 Refresh
              </button>
            )}
            <Link href="/work-orders?department=RESIDENTIAL_DEVELOPMENT" className="btn btn-secondary btn-sm">
              📋 All RD Work Orders
            </Link>
            {(isAdmin(user?.role) || user?.department === 'RESIDENTIAL_DEVELOPMENT') && (
              <Link href="/work-orders/new?department=RESIDENTIAL_DEVELOPMENT" className="btn btn-primary btn-sm">
                + New RD Work Order
              </Link>
            )}
          </div>
        </div>
      </div>

      {/* Pending Rollback Approvals Alert Banner */}
      {totalPendingApprovals > 0 && (
        <div style={{
          background: 'linear-gradient(135deg, rgba(245, 158, 11, 0.16) 0%, rgba(239, 68, 68, 0.12) 100%)',
          border: '1px solid rgba(245, 158, 11, 0.5)',
          borderRadius: '10px',
          padding: '14px 18px',
          marginBottom: '20px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '12px',
          boxShadow: '0 4px 16px rgba(245, 158, 11, 0.15)'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <span style={{ fontSize: '26px' }}>⚠️</span>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <strong style={{ fontSize: '15px', color: 'var(--text-primary)' }}>
                  {totalPendingApprovals} Request{totalPendingApprovals > 1 ? 's' : ''} Awaiting Approval
                </strong>
                <span style={{
                  fontSize: '11px',
                  fontWeight: 800,
                  padding: '2px 8px',
                  borderRadius: '10px',
                  background: '#ef4444',
                  color: '#fff'
                }}>
                  ACTION REQUIRED
                </span>
              </div>
              <span style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                Stage rollback and closed work order financial correction requests require HOD or Manager review.
              </span>
            </div>
          </div>

          <button
            type="button"
            className="btn btn-sm"
            style={{
              background: 'linear-gradient(135deg, #f59e0b 0%, #d97706 100%)',
              color: '#000',
              fontWeight: 800,
              border: 'none',
              padding: '7px 16px',
              borderRadius: '6px',
              cursor: 'pointer'
            }}
            onClick={() => setActiveTab('approvals')}
          >
            Review Approvals Queue ({totalPendingApprovals}) ➔
          </button>
        </div>
      )}

      {/* KPI Metric Summary Cards */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
        gap: '12px',
        marginBottom: '22px'
      }}>
        <div className="card" style={{ padding: '14px 16px', borderLeft: '4px solid #94a3b8' }}>
          <div style={{ fontSize: '11px', textTransform: 'uppercase', color: 'var(--text-tertiary)', fontWeight: 700 }}>
            1. Imported (Idle)
          </div>
          <div style={{ fontSize: '24px', fontWeight: 800, color: 'var(--text-primary)', marginTop: '2px' }}>
            {rdStats.imported}
          </div>
          <div style={{ fontSize: '12px', color: 'var(--text-tertiary)', marginTop: '2px' }}>
            Awaiting vendor assignment
          </div>
        </div>

        <div className="card" style={{ padding: '14px 16px', borderLeft: '4px solid #3b82f6' }}>
          <div style={{ fontSize: '11px', textTransform: 'uppercase', color: 'var(--text-tertiary)', fontWeight: 700 }}>
            2. Assigned
          </div>
          <div style={{ fontSize: '24px', fontWeight: 800, color: 'var(--text-blue)', marginTop: '2px' }}>
            {rdStats.assigned}
          </div>
          <div style={{ fontSize: '12px', color: rdStats.unresponsive > 0 ? 'var(--error)' : 'var(--text-secondary)', marginTop: '2px' }}>
            {rdStats.unresponsive > 0 ? `⚠️ ${rdStats.unresponsive} Unresponsive` : 'Resident contact in progress'}
          </div>
        </div>

        <div className="card" style={{ padding: '14px 16px', borderLeft: '4px solid #8b5cf6' }}>
          <div style={{ fontSize: '11px', textTransform: 'uppercase', color: 'var(--text-tertiary)', fontWeight: 700 }}>
            3. Scheduled
          </div>
          <div style={{ fontSize: '24px', fontWeight: 800, color: 'var(--text-violet)', marginTop: '2px' }}>
            {rdStats.scheduled}
          </div>
          <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '2px' }}>
            Awaiting appointment date
          </div>
        </div>

        <div className="card" style={{ padding: '14px 16px', borderLeft: '4px solid #f59e0b' }}>
          <div style={{ fontSize: '11px', textTransform: 'uppercase', color: 'var(--text-tertiary)', fontWeight: 700 }}>
            4. In Progress
          </div>
          <div style={{ fontSize: '24px', fontWeight: 800, color: 'var(--text-amber)', marginTop: '2px' }}>
            {rdStats.inProgress}
          </div>
          <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '2px' }}>
            At property · Photos · QC
          </div>
        </div>

        <div className="card" style={{ padding: '14px 16px', borderLeft: '4px solid #06b6d4' }}>
          <div style={{ fontSize: '11px', textTransform: 'uppercase', color: 'var(--text-tertiary)', fontWeight: 700 }}>
            5. RFO (Submission)
          </div>
          <div style={{ fontSize: '24px', fontWeight: 800, color: 'var(--text-cyan)', marginTop: '2px' }}>
            {rdStats.rfo}
          </div>
          <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '2px' }}>
            Turnaround clock ticking
          </div>
        </div>

        <div className="card" style={{ padding: '14px 16px', borderLeft: '4px solid #10b981' }}>
          <div style={{ fontSize: '11px', textTransform: 'uppercase', color: 'var(--text-tertiary)', fontWeight: 700 }}>
            6. Closed
          </div>
          <div style={{ fontSize: '24px', fontWeight: 800, color: 'var(--text-emerald-bright)', marginTop: '2px' }}>
            {rdStats.closed}
          </div>
          <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '2px' }}>
            Invoiced & completed
          </div>
        </div>

        {/* 7. Rollback Approvals Card */}
        <div
          className="card"
          onClick={() => setActiveTab('approvals')}
          style={{
            padding: '14px 16px',
            borderLeft: totalPendingApprovals > 0 ? '4px solid #f59e0b' : '4px solid rgba(245, 158, 11, 0.4)',
            cursor: 'pointer',
            background: totalPendingApprovals > 0 ? 'rgba(245, 158, 11, 0.1)' : undefined,
            transition: 'all 0.2s ease'
          }}
          title="Click to view rollback and financial correction approvals queue"
        >
          <div style={{ fontSize: '11px', textTransform: 'uppercase', color: 'var(--text-amber-bright)', fontWeight: 700 }}>
            ⏳ Approvals
          </div>
          <div style={{ fontSize: '24px', fontWeight: 800, color: totalPendingApprovals > 0 ? 'var(--text-amber)' : 'var(--text-primary)', marginTop: '2px' }}>
            {totalPendingApprovals}
          </div>
          <div style={{ fontSize: '12px', color: totalPendingApprovals > 0 ? 'var(--text-amber-bright)' : 'var(--text-tertiary)', marginTop: '2px' }}>
            {totalPendingApprovals > 0 ? 'Review required by HOD/Manager' : 'No pending requests'}
          </div>
        </div>
      </div>

      {/* View Mode & Filter Tabs */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: '10px',
        marginBottom: '16px',
        padding: '8px 12px',
        background: 'var(--tint-bg)',
        borderRadius: '10px',
        border: '1px solid var(--tint-border)',
        boxShadow: 'var(--tint-card-shadow)'
      }}>
        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
          <button
            type="button"
            onClick={() => setActiveTab('board')}
            className={`btn btn-sm ${activeTab === 'board' ? 'btn-primary' : 'btn-secondary'}`}
            style={{ fontWeight: 600 }}
          >
            📊 6-Stage Pipeline Board
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('approvals')}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              padding: '5px 12px',
              borderRadius: '6px',
              border: activeTab === 'approvals' ? '1px solid #f59e0b' : '1px solid var(--tint-border)',
              background: activeTab === 'approvals' ? '#f59e0b' : 'var(--warning-bg)',
              color: activeTab === 'approvals' ? '#ffffff' : 'var(--warning)',
              fontSize: '12px',
              fontWeight: 700,
              cursor: 'pointer',
              transition: 'all 0.15s ease'
            }}
          >
            <span>⏳</span>
            <span>Approvals</span>
            {totalPendingApprovals > 0 && (
              <span style={{
                fontSize: '10px',
                fontWeight: 800,
                padding: '1px 6px',
                borderRadius: '10px',
                background: '#ef4444',
                color: '#fff'
              }}>
                {totalPendingApprovals}
              </span>
            )}
          </button>
          {stages.map(st => {
            const isActive = activeTab === st.key;
            return (
              <button
                key={st.key}
                type="button"
                onClick={() => setActiveTab(st.key)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '5px 10px',
                  borderRadius: '6px',
                  border: isActive ? `1px solid ${st.color}` : '1px solid var(--tint-border)',
                  background: isActive ? st.color : 'transparent',
                  color: isActive ? '#ffffff' : 'var(--text-secondary)',
                  fontSize: '12px',
                  fontWeight: isActive ? 700 : 500,
                  cursor: 'pointer',
                  transition: 'all 0.15s ease'
                }}
              >
                <span>{st.icon}</span>
                <span>{st.label}</span>
                <span style={{
                  fontSize: '10px',
                  fontWeight: 700,
                  padding: '1px 5px',
                  borderRadius: '8px',
                  background: isActive ? 'rgba(255, 255, 255, 0.25)' : 'var(--tint-badge-bg)',
                  color: isActive ? '#ffffff' : 'var(--tint-badge-color)',
                }}>
                  {st.items.length}
                </span>
              </button>
            );
          })}
        </div>

        <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
          Tip: Click any work order card to open the interactive workflow tracker
        </span>
      </div>

      {/* Board View (Kanban columns) */}
      {activeTab === 'board' ? (
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
          gap: '14px',
          alignItems: 'start'
        }}>
          {stages.map(stage => (
            <div
              key={stage.key}
              style={{
                background: 'var(--bg-card)',
                borderRadius: '10px',
                border: '1px solid var(--border-secondary)',
                display: 'flex',
                flexDirection: 'column',
                minHeight: '380px',
                overflow: 'hidden',
                boxShadow: 'var(--shadow-sm)'
              }}
            >
              {/* Column Header */}
              <div style={{
                padding: '12px 14px',
                borderBottom: '1px solid var(--border-secondary)',
                borderTop: `3px solid ${stage.color}`,
                background: 'var(--tint-bg-header)'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span style={{ fontSize: '16px' }}>{stage.icon}</span>
                    <span style={{ fontWeight: 700, fontSize: '14px', color: 'var(--text-primary)' }}>
                      {stage.label}
                    </span>
                  </div>
                  <span style={{
                    fontSize: '11px',
                    fontWeight: 700,
                    padding: '2px 8px',
                    borderRadius: '10px',
                    background: stage.badgeBg,
                    color: stage.textColor,
                    border: `1px solid ${stage.color}40`
                  }}>
                    {stage.items.length}
                  </span>
                </div>
                <div style={{ fontSize: '11px', color: 'var(--text-tertiary)', marginTop: '4px', lineHeight: 1.3 }}>
                  {stage.description}
                </div>
              </div>

              {/* Column Body / Cards */}
              <div style={{ padding: '10px', display: 'flex', flexDirection: 'column', gap: '10px', flex: 1 }}>
                {stage.items.length === 0 ? (
                  <div style={{
                    padding: '24px 10px',
                    textAlign: 'center',
                    color: 'var(--text-tertiary)',
                    fontSize: '12px',
                    border: '1px dashed var(--tint-border-dashed)',
                    borderRadius: '6px',
                    margin: 'auto 0'
                  }}>
                    No work orders in {stage.label}
                  </div>
                ) : (
                  stage.items.map((wo: WorkOrder) => (
                    <div
                      key={wo.id}
                      onClick={() => setSelectedWo(wo)}
                      style={{
                        background: 'var(--tint-card-bg)',
                        border: '1px solid var(--tint-border)',
                        borderRadius: '8px',
                        padding: '12px',
                        cursor: 'pointer',
                        transition: 'all 0.15s ease',
                        boxShadow: 'var(--tint-card-shadow)',
                        position: 'relative'
                      }}
                      onMouseEnter={e => {
                        e.currentTarget.style.borderColor = stage.color;
                        e.currentTarget.style.transform = 'translateY(-2px)';
                      }}
                      onMouseLeave={e => {
                        e.currentTarget.style.borderColor = 'var(--tint-border)';
                        e.currentTarget.style.transform = 'translateY(0)';
                      }}
                    >
                      {/* Card Header: WO Number & Priority */}
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                          <span style={{ fontWeight: 700, fontSize: '13px', color: 'var(--text-emerald)' }}>
                            {wo.wo_number}
                          </span>
                          {wo.parent_wo_id && (
                            <span style={{
                              fontSize: '9px',
                              fontWeight: 700,
                              padding: '1px 5px',
                              borderRadius: '4px',
                              background: 'rgba(99, 102, 241, 0.18)',
                              color: 'var(--text-indigo)',
                              border: '1px solid rgba(99, 102, 241, 0.35)'
                            }} title={`Child of ${wo.parent_wo_number || wo.parent_wo_id}`}>
                              ↳ Child
                            </span>
                          )}
                          {Boolean(wo.child_count && wo.child_count > 0) && (
                            <span style={{
                              fontSize: '9px',
                              fontWeight: 700,
                              padding: '1px 5px',
                              borderRadius: '4px',
                              background: 'rgba(56, 189, 248, 0.18)',
                              color: 'var(--text-sky)',
                              border: '1px solid rgba(56, 189, 248, 0.35)'
                            }} title={`${wo.child_count} child work orders`}>
                              📁 {wo.child_count} children
                            </span>
                          )}
                        </div>
                        <span style={{
                          fontSize: '10px',
                          fontWeight: 700,
                          padding: '1px 6px',
                          borderRadius: '4px',
                          background: wo.priority === 'Urgent' ? 'rgba(239, 68, 68, 0.2)' : 'var(--tint-badge-bg)',
                          color: wo.priority === 'Urgent' ? 'var(--text-red)' : 'var(--text-secondary)'
                        }}>
                          {wo.priority || 'Normal'}
                        </span>
                      </div>

                      {/* Property Address */}
                      <div style={{
                        fontSize: '12px',
                        color: 'var(--text-primary)',
                        fontWeight: 500,
                        lineHeight: 1.3,
                        marginBottom: '8px'
                      }}>
                        {wo.address}
                      </div>

                      {/* Stage-Specific Metadata & Timers */}
                      {stage.key === 'Imported' && (
                        <div style={{
                          padding: '6px 8px',
                          background: 'rgba(148, 163, 184, 0.08)',
                          borderRadius: '6px',
                          border: '1px solid rgba(148, 163, 184, 0.2)',
                          marginBottom: '8px'
                        }}>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '11px' }}>
                            <span style={{ color: 'var(--text-tertiary)' }}>⏱️ Idle Time:</span>
                            <span style={{ fontWeight: 700, color: 'var(--text-amber)' }}>
                              {formatDuration(wo.created_at || (wo as any).created_date)}
                            </span>
                          </div>
                        </div>
                      )}

                      {stage.key === 'Assigned' && (
                        <div style={{
                          padding: '6px 8px',
                          background: 'rgba(59, 130, 246, 0.08)',
                          borderRadius: '6px',
                          border: '1px solid rgba(59, 130, 246, 0.2)',
                          marginBottom: '8px',
                          fontSize: '11px'
                        }}>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '3px' }}>
                            <span style={{ color: 'var(--text-tertiary)' }}>Vendor:</span>
                            <span style={{ fontWeight: 600, color: 'var(--text-blue-soft)' }}>
                              {wo.vendor_name || '⚠️ Not assigned'}
                            </span>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                            <span style={{ color: 'var(--text-tertiary)' }}>Resident Info:</span>
                            <span style={{
                              fontWeight: 700,
                              color: wo.vendor_got_resident_info ? 'var(--text-emerald)' : 'var(--text-amber)'
                            }}>
                              {wo.vendor_got_resident_info ? '✓ Yes' : '✕ No'}
                            </span>
                          </div>
                          {wo.resident_status === 'Unresponsive' && (
                            <div style={{
                              marginTop: '4px',
                              paddingTop: '4px',
                              borderTop: '1px solid var(--tint-border)',
                              color: 'var(--text-red)',
                              fontWeight: 700,
                              fontSize: '10px'
                            }}>
                              ⚠️ Resident Unresponsive (Idle {formatDuration(wo.resident_unresponsive_since)})
                            </div>
                          )}
                        </div>
                      )}

                      {stage.key === 'Scheduled' && (
                        <div style={{
                          padding: '6px 8px',
                          background: 'rgba(139, 92, 246, 0.08)',
                          borderRadius: '6px',
                          border: '1px solid rgba(139, 92, 246, 0.2)',
                          marginBottom: '8px',
                          fontSize: '11px'
                        }}>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '3px' }}>
                            <span style={{ color: 'var(--text-tertiary)' }}>Date:</span>
                            <span style={{ fontWeight: 700, color: 'var(--text-violet-soft)' }}>
                              {wo.scheduled_date || 'Awaiting date'}
                            </span>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                            <span style={{ color: 'var(--text-tertiary)' }}>Window:</span>
                            <span style={{ color: 'var(--text-secondary)' }}>
                              {wo.scheduled_time || '10:00 AM - 12:00 PM'}
                            </span>
                          </div>
                        </div>
                      )}

                      {stage.key === 'In progress' && (
                        <div style={{
                          padding: '6px 8px',
                          background: 'rgba(245, 158, 11, 0.08)',
                          borderRadius: '6px',
                          border: '1px solid rgba(245, 158, 11, 0.2)',
                          marginBottom: '8px',
                          fontSize: '11px'
                        }}>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '3px' }}>
                            <span style={{ color: 'var(--text-tertiary)' }}>At Property:</span>
                            <span style={{ fontWeight: 700, color: wo.vendor_at_property ? 'var(--text-emerald)' : 'var(--text-amber)' }}>
                              {wo.vendor_at_property ? '✓ On Site' : 'En Route'}
                            </span>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                            <span style={{ color: 'var(--text-tertiary)' }}>Photos / QC:</span>
                            <span style={{ color: 'var(--text-secondary)' }}>
                              {wo.photos_count ? `${wo.photos_count} photos` : 'Pending'} · {wo.qc_done ? '✓ QC' : 'QC Pending'}
                            </span>
                          </div>
                        </div>
                      )}

                      {stage.key === 'RFO' && (
                        <div style={{
                          padding: '6px 8px',
                          background: 'rgba(6, 182, 212, 0.08)',
                          borderRadius: '6px',
                          border: '1px solid rgba(6, 182, 212, 0.25)',
                          marginBottom: '8px',
                          fontSize: '11px'
                        }}>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '3px' }}>
                            <span style={{ color: 'var(--text-tertiary)' }}>Work Finished:</span>
                            <span style={{ fontWeight: 600, color: 'var(--text-cyan-soft)' }}>
                              {wo.work_completed_at ? formatUsEasternParts(wo.work_completed_at).timeStr : '—'}
                            </span>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                            <span style={{ color: 'var(--text-tertiary)' }}>⏱️ Turnaround:</span>
                            <span style={{ fontWeight: 800, color: 'var(--text-cyan)' }}>
                              {formatDuration(wo.work_completed_at)} so far
                            </span>
                          </div>
                        </div>
                      )}

                      {stage.key === 'Closed' && (
                        <div style={{
                          padding: '6px 8px',
                          background: 'rgba(16, 185, 129, 0.08)',
                          borderRadius: '6px',
                          border: '1px solid rgba(16, 185, 129, 0.2)',
                          marginBottom: '8px',
                          fontSize: '11px'
                        }}>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '3px' }}>
                            <span style={{ color: 'var(--text-tertiary)' }}>Total Turnaround:</span>
                            <span style={{ fontWeight: 700, color: 'var(--text-emerald-bright)' }}>
                              {formatDuration(wo.work_completed_at, wo.submitted_at)}
                            </span>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                            <span style={{ color: 'var(--text-tertiary)' }}>Invoiced:</span>
                            <span style={{ fontWeight: 700, color: 'var(--text-emerald)' }}>
                              ${(wo.client_invoice_amount ?? wo.invoice_amount) != null ? Number(wo.client_invoice_amount ?? wo.invoice_amount).toFixed(2) : '0.00'}
                            </span>
                          </div>
                          {wo.invoice_amount != null && wo.client_invoice_amount != null && Number(wo.client_invoice_amount) !== Number(wo.invoice_amount) && (
                            <div style={{ textAlign: 'right', fontSize: '10px', color: 'var(--text-muted)', marginTop: '2px' }}>
                              (Appr: ${Number(wo.invoice_amount).toFixed(2)})
                            </div>
                          )}
                        </div>
                      )}

                      {/* Card Footer: Assigned Person & Quick Action */}
                      <div style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        paddingTop: '6px',
                        borderTop: '1px solid var(--tint-border)',
                        fontSize: '11px'
                      }}>
                        <span style={{ color: 'var(--text-tertiary)' }}>
                          👤 {wo.cro_name || 'Unassigned'}
                        </span>
                        
                        {/* Quick action buttons per stage */}
                        {stage.key === 'Scheduled' && !wo.vendor_at_property && (
                          <button
                            type="button"
                            disabled={quickSubmittingId === wo.id}
                            onClick={e => {
                              e.stopPropagation();
                              handleQuickStep(wo.id, 'vendor_at_property');
                            }}
                            className="btn btn-sm btn-primary"
                            style={{ padding: '2px 8px', fontSize: '10px' }}
                            title="Vendor has arrived at the property"
                          >
                            {quickSubmittingId === wo.id ? 'Updating...' : '📍 At Property'}
                          </button>
                        )}

                        {stage.key === 'Imported' && (
                          <span style={{ color: 'var(--text-secondary)', fontWeight: 600 }}>
                            Assign →
                          </span>
                        )}

                        {stage.key === 'In progress' && (
                          <span style={{ color: 'var(--text-amber)', fontWeight: 600 }}>
                            QC / Photos →
                          </span>
                        )}

                        {stage.key === 'RFO' && (
                          <span style={{ color: 'var(--text-cyan)', fontWeight: 600 }}>
                            Invoice →
                          </span>
                        )}

                        {stage.key === 'Closed' && (
                          <span style={{ color: 'var(--text-emerald)', fontWeight: 600 }}>
                            View ✓
                          </span>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          ))}
        </div>
      ) : activeTab === 'approvals' ? (
        /* Approvals Queue View */
        <div className="card" style={{ padding: '24px' }}>
          {(canReviewRdFinancialEdits(user) || (user.role === 'CRO' && user.department === 'RESIDENTIAL_DEVELOPMENT')) && (
            <RdFinancialEditRequests currentUser={user} onUpdate={onRefresh} />
          )}
          <div style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '12px',
            marginBottom: '20px',
            borderBottom: '1px solid var(--tint-border)',
            paddingBottom: '16px'
          }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <span style={{ fontSize: '24px' }}>⏳</span>
                <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 800, color: 'var(--text-primary)' }}>
                  Stage Rollback Approvals Queue
                </h3>
                <span style={{
                  fontSize: '11px',
                  fontWeight: 700,
                  padding: '2px 8px',
                  borderRadius: '12px',
                  background: 'rgba(245, 158, 11, 0.2)',
                  color: 'var(--text-amber-bright)',
                  border: '1px solid rgba(245, 158, 11, 0.4)'
                }}>
                  {pendingReverts.length} PENDING
                </span>
              </div>
              <p style={{ margin: '4px 0 0 0', fontSize: '13px', color: 'var(--text-tertiary)' }}>
                When an employee mistakenly moves a work order to a stage, their rollback request with explanation is submitted here for HOD and Manager approval.
              </p>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <button
                type="button"
                className={`btn btn-sm ${showHistory ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => {
                  const next = !showHistory;
                  setShowHistory(next);
                  if (next) fetchHistory();
                }}
              >
                {showHistory ? '👁️ Showing Review History' : '📜 View Resolved History'}
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('board')}
                className="btn btn-sm btn-secondary"
              >
                ← Back to Pipeline Board
              </button>
            </div>
          </div>

          {approvalMsg && (
            <div style={{
              padding: '12px 16px',
              borderRadius: '8px',
              background: 'rgba(16, 185, 129, 0.15)',
              border: '1px solid rgba(16, 185, 129, 0.4)',
              color: 'var(--text-emerald)',
              fontWeight: 700,
              fontSize: '13px',
              marginBottom: '18px'
            }}>
              {approvalMsg}
            </div>
          )}

          {/* Pending Requests Section */}
          <div style={{ marginBottom: '30px' }}>
            <h4 style={{ fontSize: '14px', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '14px', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              Pending Requests Awaiting Review ({pendingReverts.length})
            </h4>

            {pendingReverts.length === 0 ? (
              <div style={{
                textAlign: 'center',
                padding: '40px 20px',
                background: 'var(--tint-card-bg)',
                borderRadius: '10px',
                border: '1px dashed var(--tint-border-dashed)'
              }}>
                <span style={{ fontSize: '36px', display: 'block', marginBottom: '8px' }}>✅</span>
                <div style={{ fontSize: '16px', fontWeight: 700, color: 'var(--text-primary)' }}>No Pending Stage Rollbacks</div>
                <p style={{ fontSize: '13px', color: 'var(--text-tertiary)', margin: '4px 0 0 0' }}>
                  All Residential Development work orders are currently in their verified stages.
                </p>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                {pendingReverts.map((req: any) => (
                  <div
                    key={req.id}
                    style={{
                      background: 'var(--bg-card)',
                      borderRadius: '10px',
                      border: '1px solid var(--border-secondary)',
                      padding: '18px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '12px',
                      boxShadow: 'var(--shadow-sm)'
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '10px' }}>
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                          <span style={{ fontSize: '16px', fontWeight: 800, color: 'var(--text-primary)' }}>
                            WO #{req.wo_number}
                          </span>
                          <span style={{ fontSize: '12px', color: 'var(--text-tertiary)' }}>·</span>
                          <span style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>
                            {req.address}
                          </span>
                          {req.client_name && (
                            <span style={{
                              fontSize: '11px',
                              padding: '2px 6px',
                              borderRadius: '4px',
                              background: 'var(--tint-badge-bg)',
                              color: 'var(--tint-badge-color)'
                            }}>
                              {req.client_name}
                            </span>
                          )}
                        </div>

                        <div style={{ fontSize: '12px', color: 'var(--text-tertiary)', marginTop: '4px' }}>
                          Requested by <strong style={{ color: 'var(--text-primary)' }}>{req.requested_by_name}</strong> ({req.requested_by_role}) on {formatUtcMinus5DateTime(req.created_at, { includeSeconds: false, shortTz: true })}
                        </div>
                      </div>

                      {/* Stage Transition Badge */}
                      <div style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        padding: '6px 12px',
                        borderRadius: '8px',
                        background: 'var(--bg-secondary)',
                        border: '1px solid var(--border-secondary)'
                      }}>
                        <span style={{
                          fontSize: '12px',
                          fontWeight: 700,
                          color: 'var(--error)',
                          background: 'var(--error-bg)',
                          padding: '2px 8px',
                          borderRadius: '4px'
                        }}>
                          {req.current_stage}
                        </span>
                        <span style={{ color: 'var(--text-amber-bright)', fontWeight: 800 }}>➔</span>
                        <span style={{
                          fontSize: '12px',
                          fontWeight: 700,
                          color: 'var(--text-emerald-bright)',
                          background: 'rgba(16, 185, 129, 0.15)',
                          padding: '2px 8px',
                          borderRadius: '4px'
                        }}>
                          {req.target_stage}
                        </span>
                      </div>
                    </div>

                    {/* Employee Explanation Blockquote */}
                    <div style={{
                      background: 'rgba(245, 158, 11, 0.08)',
                      borderLeft: '3px solid #f59e0b',
                      borderRadius: '0 6px 6px 0',
                      padding: '10px 14px',
                      fontSize: '13px',
                      color: 'var(--text-primary)',
                      fontStyle: 'italic',
                      lineHeight: 1.4
                    }}>
                      <strong style={{ fontStyle: 'normal', color: 'var(--text-amber-bright)', marginRight: '6px' }}>
                        Employee Explanation:
                      </strong>
                      "{req.reason}"
                    </div>

                    {/* Reviewer Action Bar */}
                    <div style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      flexWrap: 'wrap',
                      gap: '12px',
                      marginTop: '4px',
                      paddingTop: '10px',
                      borderTop: '1px solid var(--tint-border)'
                    }}>
                      <div style={{ flex: 1, minWidth: '260px' }}>
                        <input
                          type="text"
                          className="form-input form-input-sm"
                          placeholder="Reviewer note / comments (optional)..."
                          value={approvalNotes[req.id] || ''}
                          onChange={e => setApprovalNotes({ ...approvalNotes, [req.id]: e.target.value })}
                        />
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <button
                          type="button"
                          className="btn btn-sm btn-ghost"
                          onClick={async () => {
                            const ref = await fetch(`/api/work-orders/${req.wo_id}`).then(r => r.json());
                            if (ref.workOrder) setSelectedWo(ref.workOrder);
                          }}
                        >
                          🔍 Open Tracker
                        </button>
                        {isHodOrManager ? (
                          <>
                            <button
                              type="button"
                              className="btn btn-sm btn-success"
                              style={{ fontWeight: 700 }}
                              disabled={approvalSubmittingId === req.id}
                              onClick={() => handleApproveRevert(req.id)}
                            >
                              {approvalSubmittingId === req.id ? 'Approving...' : '✅ Approve Rollback'}
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm btn-danger"
                              style={{ fontWeight: 700 }}
                              disabled={approvalSubmittingId === req.id}
                              onClick={() => handleRejectRevert(req.id)}
                            >
                              {approvalSubmittingId === req.id ? '...' : '❌ Reject'}
                            </button>
                          </>
                        ) : (
                          <span style={{ fontSize: '12px', color: 'var(--text-amber-bright)', fontStyle: 'italic' }}>
                            Awaiting HOD/Manager review
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* History Section (When toggled) */}
          {showHistory && (
            <div>
              <h4 style={{ fontSize: '14px', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '12px', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                Resolved Rollback History
              </h4>
              {historyLoading ? (
                <div style={{ padding: '20px', textAlign: 'center', color: 'var(--text-tertiary)' }}>Loading history...</div>
              ) : historyList.length === 0 ? (
                <div style={{ padding: '16px', color: 'var(--text-tertiary)', fontSize: '13px' }}>No previous requests found.</div>
              ) : (
                <div className="table-container">
                  {(() => {
                    const hs = multiSort.getSortState('rd_history');
                    const sortedHistory = multiSort.sortItems('rd_history', historyList, {
                      created_at: (h) => h.created_at,
                      wo_number: (h) => h.wo_number,
                      requested_by_name: (h) => h.requested_by_name,
                      transition: (h) => `${h.current_stage || ''} ${h.target_stage || ''}`.trim(),
                      reason: (h) => h.reason || '',
                      status: (h) => h.status,
                      reviewed_by_name: (h) => h.reviewed_by_name || '',
                    });
                    return (
                  <table className="data-table">
                    <thead>
                      <tr>
                        <SortableTh label="Date" columnKey="created_at" sortKey={hs.key} sortDirection={hs.direction} sortCriteria={hs.criteria} onSort={(k) => multiSort.handleSort('rd_history', k)} />
                        <SortableTh label="Work Order" columnKey="wo_number" sortKey={hs.key} sortDirection={hs.direction} sortCriteria={hs.criteria} onSort={(k) => multiSort.handleSort('rd_history', k)} />
                        <SortableTh label="Requested By" columnKey="requested_by_name" sortKey={hs.key} sortDirection={hs.direction} sortCriteria={hs.criteria} onSort={(k) => multiSort.handleSort('rd_history', k)} />
                        <SortableTh label="Transition" columnKey="transition" sortKey={hs.key} sortDirection={hs.direction} sortCriteria={hs.criteria} onSort={(k) => multiSort.handleSort('rd_history', k)} />
                        <SortableTh label="Explanation" columnKey="reason" sortKey={hs.key} sortDirection={hs.direction} sortCriteria={hs.criteria} onSort={(k) => multiSort.handleSort('rd_history', k)} />
                        <SortableTh label="Status" columnKey="status" sortKey={hs.key} sortDirection={hs.direction} sortCriteria={hs.criteria} onSort={(k) => multiSort.handleSort('rd_history', k)} />
                        <SortableTh label="Reviewed By" columnKey="reviewed_by_name" sortKey={hs.key} sortDirection={hs.direction} sortCriteria={hs.criteria} onSort={(k) => multiSort.handleSort('rd_history', k)} />
                      </tr>
                    </thead>
                    <tbody>
                      {sortedHistory.map(h => (
                        <tr key={h.id}>
                          <td style={{ fontSize: '12px', whiteSpace: 'nowrap' }}>{formatUtcMinus5Date(h.created_at)}</td>
                          <td>
                            <strong>{h.wo_number}</strong>
                            <div style={{ fontSize: '11px', color: 'var(--text-tertiary)' }}>{h.address}</div>
                          </td>
                          <td style={{ fontSize: '12px' }}>{h.requested_by_name}</td>
                          <td style={{ fontSize: '12px', fontWeight: 600 }}>{h.current_stage} ➔ {h.target_stage}</td>
                          <td style={{ fontSize: '12px', maxWidth: '240px' }} title={h.reason}>{h.reason}</td>
                          <td>
                            <span style={{
                              fontSize: '11px',
                              fontWeight: 700,
                              padding: '2px 8px',
                              borderRadius: '4px',
                              background: h.status === 'APPROVED' ? 'rgba(16, 185, 129, 0.2)' : h.status === 'REJECTED' ? 'rgba(239, 68, 68, 0.2)' : 'var(--tint-badge-bg)',
                              color: h.status === 'APPROVED' ? 'var(--text-emerald)' : h.status === 'REJECTED' ? 'var(--text-red)' : 'var(--text-tertiary)'
                            }}>
                              {h.status}
                            </span>
                          </td>
                          <td style={{ fontSize: '12px' }}>
                            {h.reviewed_by_name || '—'}
                            {h.review_notes && <div style={{ fontSize: '11px', color: 'var(--text-tertiary)', fontStyle: 'italic' }}>"{h.review_notes}"</div>}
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
        </div>
      ) : (
        /* Filtered Stage Table View */
        <div className="card" style={{ padding: '20px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
            <div>
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: 'var(--text-primary)' }}>
                {activeTab} Work Orders
              </h3>
              <span style={{ fontSize: '12px', color: 'var(--text-tertiary)' }}>
                Viewing all work orders currently in stage: {activeTab}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab('board')}
              className="btn btn-sm btn-secondary"
            >
              ← Back to Board
            </button>
          </div>

          {(() => {
            const currentStageObj = stages.find(s => s.key === activeTab);
            const items = currentStageObj ? currentStageObj.items : [];

            if (items.length === 0) {
              return (
                <div style={{ padding: '36px', textAlign: 'center', color: 'var(--text-tertiary)' }}>
                  No work orders currently in {activeTab}.
                </div>
              );
            }

            const stageTableId = `rd_stage_${activeTab}`;
            const ss = multiSort.getSortState(stageTableId);
            const sortedStageItems = multiSort.sortItems(stageTableId, items, {
              wo_number: (wo: WorkOrder) => wo.wo_number,
              address: (wo: WorkOrder) => wo.address,
              client_name: (wo: WorkOrder) => wo.client_name || (wo as any).llc_name || '',
              vendor_name: (wo: WorkOrder) => wo.vendor_name || '',
              resident_status: (wo: WorkOrder) =>
                wo.resident_status || (wo.vendor_got_resident_info ? 'Info provided' : 'Pending'),
              timing: (wo: WorkOrder) => {
                if (activeTab === 'Imported') return wo.created_at || (wo as any).created_date;
                if (activeTab === 'Scheduled') return wo.scheduled_date;
                if (activeTab === 'In progress') return wo.vendor_at_property ? 1 : 0;
                if (activeTab === 'RFO' || activeTab === 'Closed') return wo.work_completed_at;
                return wo.updated_at;
              },
              cro_name: (wo: WorkOrder) => wo.cro_name || '',
            });

            return (
              <div className="table-container" style={{ margin: 0 }}>
                <table>
                  <thead>
                    <tr>
                      <SortableTh label="Job Number" columnKey="wo_number" sortKey={ss.key} sortDirection={ss.direction} sortCriteria={ss.criteria} onSort={(k) => multiSort.handleSort(stageTableId, k)} />
                      <SortableTh label="Address" columnKey="address" sortKey={ss.key} sortDirection={ss.direction} sortCriteria={ss.criteria} onSort={(k) => multiSort.handleSort(stageTableId, k)} />
                      <SortableTh label="Client" columnKey="client_name" sortKey={ss.key} sortDirection={ss.direction} sortCriteria={ss.criteria} onSort={(k) => multiSort.handleSort(stageTableId, k)} />
                      <SortableTh label="Vendor / Contact" columnKey="vendor_name" sortKey={ss.key} sortDirection={ss.direction} sortCriteria={ss.criteria} onSort={(k) => multiSort.handleSort(stageTableId, k)} />
                      <SortableTh label="Resident Status" columnKey="resident_status" sortKey={ss.key} sortDirection={ss.direction} sortCriteria={ss.criteria} onSort={(k) => multiSort.handleSort(stageTableId, k)} />
                      <SortableTh label="Timing / Duration" columnKey="timing" sortKey={ss.key} sortDirection={ss.direction} sortCriteria={ss.criteria} onSort={(k) => multiSort.handleSort(stageTableId, k)} />
                      <SortableTh label="Assigned Person" columnKey="cro_name" sortKey={ss.key} sortDirection={ss.direction} sortCriteria={ss.criteria} onSort={(k) => multiSort.handleSort(stageTableId, k)} />
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sortedStageItems.map((wo: WorkOrder) => (
                      <tr key={wo.id}>
                        <td style={{ fontWeight: 600, color: 'var(--text-emerald)' }}>
                          <div>{wo.wo_number}</div>
                          {wo.parent_wo_id && (
                            <span style={{ fontSize: '10px', color: 'var(--text-indigo)', display: 'block' }}>
                              ↳ Child of {wo.parent_wo_number || wo.parent_wo_id}
                            </span>
                          )}
                          {Boolean(wo.child_count && wo.child_count > 0) && (
                            <span style={{ fontSize: '10px', color: 'var(--text-sky)', display: 'block' }}>
                              📁 {wo.child_count} children
                            </span>
                          )}
                        </td>
                        <td style={{ fontWeight: 500, color: 'var(--text-primary)' }}>{wo.address}</td>
                        <td>{wo.client_name || (wo as any).llc_name || '—'}</td>
                        <td>
                          {wo.vendor_name ? (
                            <div>
                              <span style={{ fontWeight: 600 }}>{wo.vendor_name}</span>
                              {wo.vendor_phone && <span style={{ display: 'block', fontSize: '11px', color: 'var(--text-tertiary)' }}>{wo.vendor_phone}</span>}
                            </div>
                          ) : (
                            <span style={{ color: 'var(--text-tertiary)' }}>Not assigned</span>
                          )}
                        </td>
                        <td>
                          {wo.resident_status === 'Unresponsive' ? (
                            <span style={{ color: 'var(--error)', fontWeight: 700, fontSize: '11px' }}>
                              ⚠️ Unresponsive
                            </span>
                          ) : wo.resident_status === 'Confirmed' ? (
                            <span style={{ color: 'var(--text-emerald)', fontWeight: 600, fontSize: '11px' }}>
                              ✓ Confirmed
                            </span>
                          ) : (
                            <span style={{ color: 'var(--text-tertiary)', fontSize: '11px' }}>
                              {wo.vendor_got_resident_info ? 'Info provided' : 'Pending'}
                            </span>
                          )}
                        </td>
                        <td>
                          {activeTab === 'Imported' && (
                            <span style={{ fontSize: '12px', color: 'var(--text-amber)', fontWeight: 600 }}>
                              Idle: {formatDuration(wo.created_at || (wo as any).created_date)}
                            </span>
                          )}
                          {activeTab === 'Scheduled' && (
                            <span style={{ fontSize: '12px', color: 'var(--text-violet)', fontWeight: 600 }}>
                              {wo.scheduled_date} ({wo.scheduled_time || '10AM-12PM'})
                            </span>
                          )}
                          {activeTab === 'In progress' && (
                            <span style={{ fontSize: '12px', color: 'var(--text-amber)', fontWeight: 600 }}>
                              {wo.vendor_at_property ? 'On site' : 'En route'}
                            </span>
                          )}
                          {activeTab === 'RFO' && (
                            <span style={{ fontSize: '12px', color: 'var(--text-cyan)', fontWeight: 700 }}>
                              Turnaround: {formatDuration(wo.work_completed_at)}
                            </span>
                          )}
                          {activeTab === 'Closed' && (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                              <span style={{ fontSize: '12px', color: 'var(--text-emerald)', fontWeight: 700 }}>
                                {formatDuration(wo.work_completed_at, wo.submitted_at)}
                              </span>
                              <span style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
                                Inv: ${(wo.client_invoice_amount ?? wo.invoice_amount) != null ? Number(wo.client_invoice_amount ?? wo.invoice_amount).toFixed(2) : '0.00'}
                                {wo.invoice_amount != null && wo.client_invoice_amount != null && Number(wo.client_invoice_amount) !== Number(wo.invoice_amount)
                                  ? ` (Appr: $${Number(wo.invoice_amount).toFixed(2)})`
                                  : ''}
                              </span>
                            </div>
                          )}
                          {activeTab === 'Assigned' && (
                            <span style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                              Updated {formatDuration(wo.updated_at)} ago
                            </span>
                          )}
                        </td>
                        <td>{wo.cro_name || '—'}</td>
                        <td>
                          <button
                            type="button"
                            onClick={() => setSelectedWo(wo)}
                            className="btn btn-sm btn-primary"
                          >
                            Open Tracker
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          })()}
        </div>
      )}

      {/* Interactive Modal containing RdPipelineTracker */}
      {selectedWo && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          background: 'rgba(0, 0, 0, 0.75)',
          backdropFilter: 'blur(4px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 9999,
          padding: '20px'
        }}>
          <div style={{
            background: 'var(--bg-primary)',
            border: '1px solid rgba(16, 185, 129, 0.4)',
            borderRadius: '14px',
            width: '100%',
            maxWidth: '1040px',
            maxHeight: '90vh',
            overflowY: 'auto',
            padding: '24px',
            boxShadow: '0 20px 50px rgba(0, 0, 0, 0.6)',
            position: 'relative'
          }}>
            {/* Modal Close & WO Link */}
            <div style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: '16px',
              borderBottom: '1px solid var(--tint-border)',
              paddingBottom: '12px'
            }}>
              <div>
                <span style={{ fontSize: '12px', color: 'var(--text-tertiary)', textTransform: 'uppercase', fontWeight: 700 }}>
                  Work Order Pipeline Execution
                </span>
                <h3 style={{ margin: 0, fontSize: '20px', fontWeight: 800, color: 'var(--text-primary)' }}>
                  {selectedWo.wo_number} — {selectedWo.address}
                </h3>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                {isHodOrManager && (
                  <Link
                    href={`/work-orders/${selectedWo.id}?edit=1`}
                    className="btn btn-sm btn-primary"
                    style={{ textDecoration: 'none' }}
                  >
                    ✏️ Edit All Info
                  </Link>
                )}
                <Link
                  href={`/work-orders/${selectedWo.id}`}
                  className="btn btn-sm btn-secondary"
                  target="_blank"
                >
                  Full WO Page ↗
                </Link>
                <button
                  type="button"
                  onClick={() => setSelectedWo(null)}
                  className="btn btn-sm btn-ghost"
                  style={{ fontSize: '16px', padding: '4px 10px' }}
                >
                  ✕
                </button>
              </div>
            </div>

            {/* Embedded Interactive Tracker */}
            <RdPipelineTracker
              workOrder={selectedWo}
              currentUser={user}
              onUpdate={async () => {
                if (onRefresh) onRefresh();
                try {
                  const ref = await fetch(`/api/work-orders/${selectedWo.id}`).then(r => r.json());
                  if (ref.workOrder) setSelectedWo(ref.workOrder);
                } catch {
                  // ignore
                }
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
