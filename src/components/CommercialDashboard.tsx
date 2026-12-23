'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useDepartment } from '@/contexts/DepartmentContext';
import { isAdmin, isHod } from '@/contexts/AuthContext';
import { SortableTh } from '@/components/SortableTh';
import { useTableSort } from '@/lib/tableSort';

interface Props {
  user: any;
  stats: any;
  queues: any;
  onRefresh?: () => void;
}

export default function CommercialDashboard({ user, stats, queues }: Props) {
  const { currentDepartment } = useDepartment();
  const [activeStage, setActiveStage] = useState<string>('all');

  const stages = [
    { id: 'all', name: 'All Stages', icon: '🏢', count: stats?.total || 0, color: '#8b5cf6' },
    { id: 'tender', name: '1. RFP & Estimating', icon: '📝', count: 3, color: '#3b82f6' },
    { id: 'award', name: '2. Contract & Submittals', icon: '📜', count: 2, color: '#10b981' },
    { id: 'buildout', name: '3. Tenant Buildout', icon: '🏗️', count: 4, color: '#f59e0b' },
    { id: 'billing', name: '4. AIA Progress Billing', icon: '💵', count: 2, color: '#ec4899' },
    { id: 'closeout', name: '5. Closeout & CO', icon: '🏆', count: 1, color: '#8b5cf6' },
  ];

  const allProjects = [
    ...(queues?.pendingRfoQueue || []),
    ...(queues?.inProgressQueue || []),
    ...(queues?.needToAssignQueue || []),
    ...(queues?.followUpQueue || []),
    ...(queues?.notInActionQueue || []),
  ];

  const {
    sortedItems: sortedProjects,
    sortKey,
    sortDirection,
    handleSort,
  } = useTableSort(allProjects, {
    extractors: {
      wo_number: (wo: any) => wo.wo_number,
      address: (wo: any) => wo.address,
      client_name: (wo: any) => wo.client_name || wo.llc_name || '',
      status: (wo: any) => wo.status,
      priority: (wo: any) => wo.priority || 'Medium',
      due_date: (wo: any) => wo.due_date,
    },
  });

  return (
    <div style={{ maxWidth: '1280px', margin: '0 auto', paddingBottom: '40px' }}>
      {/* Header Banner */}
      <div className="page-header" style={{ marginBottom: '20px' }}>
        <div className="page-header-row">
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <div style={{
                width: '38px',
                height: '38px',
                borderRadius: '8px',
                background: 'rgba(139, 92, 246, 0.15)',
                border: '1px solid rgba(139, 92, 246, 0.3)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '20px'
              }}>
                🏢
              </div>
              <div>
                <h2 style={{ margin: 0, fontSize: '22px', fontWeight: 800 }}>
                  Commercial Division Operations Hub
                </h2>
                <p style={{ margin: 0, fontSize: '13px', color: 'var(--text-tertiary)' }}>
                  Commercial general contracting, tenant improvement builds, AIA progress billing, and trade subcontractor management
                </p>
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <Link href="/commercial/bids" className="btn btn-secondary btn-sm">
              📝 Bids & RFPs
            </Link>
            <Link href="/commercial/subcontractors" className="btn btn-secondary btn-sm">
              🤝 Trade Subcontractors
            </Link>
            {isAdmin(user?.role) && (
              <Link href="/work-orders/new?department=COMMERCIAL" className="btn btn-primary btn-sm">
                + New Commercial Project
              </Link>
            )}
          </div>
        </div>
      </div>

      {/* KPI Stat Cards */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
        gap: '14px',
        marginBottom: '24px'
      }}>
        <div className="card" style={{ padding: '16px', borderLeft: '4px solid #8b5cf6' }}>
          <div style={{ fontSize: '11px', textTransform: 'uppercase', color: 'var(--text-tertiary)', fontWeight: 700 }}>
            Active Commercial Jobs
          </div>
          <div style={{ fontSize: '26px', fontWeight: 800, color: 'var(--text-primary)', marginTop: '4px' }}>
            {stats?.total || 0}
          </div>
          <div style={{ fontSize: '12px', color: '#a78bfa', marginTop: '2px', fontWeight: 500 }}>
            ● Commercial Contracting
          </div>
        </div>

        <div className="card" style={{ padding: '16px', borderLeft: '4px solid #3b82f6' }}>
          <div style={{ fontSize: '11px', textTransform: 'uppercase', color: 'var(--text-tertiary)', fontWeight: 700 }}>
            Tender Bids & RFPs
          </div>
          <div style={{ fontSize: '26px', fontWeight: 800, color: '#60a5fa', marginTop: '4px' }}>
            7
          </div>
          <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '2px' }}>
            $1.4M Pipeline Value
          </div>
        </div>

        <div className="card" style={{ padding: '16px', borderLeft: '4px solid #10b981' }}>
          <div style={{ fontSize: '11px', textTransform: 'uppercase', color: 'var(--text-tertiary)', fontWeight: 700 }}>
            Trade Subcontractors
          </div>
          <div style={{ fontSize: '26px', fontWeight: 800, color: '#10b981', marginTop: '4px' }}>
            12
          </div>
          <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '2px' }}>
            100% Lien Waivers On File
          </div>
        </div>

        <div className="card" style={{ padding: '16px', borderLeft: '4px solid #f59e0b' }}>
          <div style={{ fontSize: '11px', textTransform: 'uppercase', color: 'var(--text-tertiary)', fontWeight: 700 }}>
            AIA Pay Applications
          </div>
          <div style={{ fontSize: '26px', fontWeight: 800, color: '#f59e0b', marginTop: '4px' }}>
            4
          </div>
          <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '2px' }}>
            G702/G703 Monthly Invoicing
          </div>
        </div>

        <div className="card" style={{ padding: '16px', borderLeft: '4px solid #ef4444' }}>
          <div style={{ fontSize: '11px', textTransform: 'uppercase', color: 'var(--text-tertiary)', fontWeight: 700 }}>
            Commercial Issues
          </div>
          <div style={{ fontSize: '26px', fontWeight: 800, color: '#f87171', marginTop: '4px' }}>
            {stats?.urgent || 0}
          </div>
          <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '2px' }}>
            {stats?.overdue || 0} Critical Deliverables
          </div>
        </div>
      </div>

      {/* 5-Stage Commercial Lifecycle Pipeline */}
      <div className="card" style={{ padding: '20px', marginBottom: '24px' }}>
        <div style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: '16px',
          flexWrap: 'wrap',
          gap: '8px'
        }}>
          <div>
            <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: 'var(--text-primary)' }}>
              🏛️ Commercial Project Lifecycle & Billing Pipeline
            </h3>
            <span style={{ fontSize: '12px', color: 'var(--text-tertiary)' }}>
              Standard operational stages for commercial property buildouts & contracting
            </span>
          </div>

          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
            {stages.map(s => {
              const isActive = activeStage === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setActiveStage(s.id)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '6px 12px',
                    borderRadius: '6px',
                    border: isActive ? `1px solid ${s.color}` : '1px solid var(--border-secondary)',
                    background: isActive ? s.color : 'var(--bg-secondary)',
                    color: isActive ? '#ffffff' : 'var(--text-secondary)',
                    cursor: 'pointer',
                    fontSize: '12px',
                    fontWeight: isActive ? 700 : 500,
                    transition: 'all 0.15s ease'
                  }}
                >
                  <span>{s.icon}</span>
                  <span>{s.name}</span>
                  <span style={{
                    fontSize: '10px',
                    padding: '1px 5px',
                    borderRadius: '8px',
                    background: isActive ? 'rgba(255, 255, 255, 0.25)' : 'var(--tint-badge-bg)',
                    color: isActive ? '#ffffff' : 'var(--tint-badge-color)',
                    fontWeight: 700
                  }}>
                    {s.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Stage Step Visual Progress Bar */}
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(5, 1fr)',
          gap: '8px',
          background: 'var(--tint-bg)',
          padding: '12px',
          borderRadius: '8px',
          border: '1px solid var(--tint-border)',
          boxShadow: 'var(--tint-card-shadow)'
        }}>
          <div style={{ padding: '8px', background: 'var(--info-bg)', borderRadius: '6px', border: '1px solid var(--border-secondary)', borderLeft: '3px solid #3b82f6' }}>
            <span style={{ fontSize: '11px', color: '#2563eb', fontWeight: 700, display: 'block' }}>STAGE 1</span>
            <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-primary)' }}>RFP & Estimating</span>
            <span style={{ fontSize: '11px', color: 'var(--text-tertiary)', display: 'block', marginTop: '2px' }}>Quantity Takeoffs</span>
          </div>

          <div style={{ padding: '8px', background: 'var(--success-bg)', borderRadius: '6px', border: '1px solid var(--border-secondary)', borderLeft: '3px solid #10b981' }}>
            <span style={{ fontSize: '11px', color: '#059669', fontWeight: 700, display: 'block' }}>STAGE 2</span>
            <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-primary)' }}>Contract & Submittals</span>
            <span style={{ fontSize: '11px', color: 'var(--text-tertiary)', display: 'block', marginTop: '2px' }}>AIA A101 / A201</span>
          </div>

          <div style={{ padding: '8px', background: 'var(--warning-bg)', borderRadius: '6px', border: '1px solid var(--border-secondary)', borderLeft: '3px solid #f59e0b' }}>
            <span style={{ fontSize: '11px', color: '#d97706', fontWeight: 700, display: 'block' }}>STAGE 3</span>
            <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-primary)' }}>Tenant Buildout</span>
            <span style={{ fontSize: '11px', color: 'var(--text-tertiary)', display: 'block', marginTop: '2px' }}>Superintendent Logs</span>
          </div>

          <div style={{ padding: '8px', background: 'rgba(236, 72, 153, 0.1)', borderRadius: '6px', border: '1px solid var(--border-secondary)', borderLeft: '3px solid #ec4899' }}>
            <span style={{ fontSize: '11px', color: '#db2777', fontWeight: 700, display: 'block' }}>STAGE 4</span>
            <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-primary)' }}>AIA Billing</span>
            <span style={{ fontSize: '11px', color: 'var(--text-tertiary)', display: 'block', marginTop: '2px' }}>G702 & Retainage</span>
          </div>

          <div style={{ padding: '8px', background: 'rgba(139, 92, 246, 0.1)', borderRadius: '6px', border: '1px solid var(--border-secondary)', borderLeft: '3px solid #8b5cf6' }}>
            <span style={{ fontSize: '11px', color: '#7c3aed', fontWeight: 700, display: 'block' }}>STAGE 5</span>
            <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-primary)' }}>Closeout & CO</span>
            <span style={{ fontSize: '11px', color: 'var(--text-tertiary)', display: 'block', marginTop: '2px' }}>Final Lien Release</span>
          </div>
        </div>
      </div>

      {/* Commercial Projects Table */}
      <div className="card" style={{ padding: '20px', marginBottom: '24px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
          <div>
            <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: 'var(--text-primary)' }}>
              Active Commercial Contracts & Work Orders
            </h3>
            <span style={{ fontSize: '12px', color: 'var(--text-tertiary)' }}>
              Filtered to Commercial division
            </span>
          </div>
          <Link href="/work-orders" className="btn btn-sm btn-ghost">
            View in Work Orders table →
          </Link>
        </div>

        {allProjects.length > 0 ? (
          <div className="table-container" style={{ margin: 0 }}>
            <table>
              <thead>
                <tr>
                  <SortableTh label="Contract #" columnKey="wo_number" sortKey={sortKey} sortDirection={sortDirection} onSort={handleSort} />
                  <SortableTh label="Commercial Property" columnKey="address" sortKey={sortKey} sortDirection={sortDirection} onSort={handleSort} />
                  <SortableTh label="Developer / Client" columnKey="client_name" sortKey={sortKey} sortDirection={sortDirection} onSort={handleSort} />
                  <SortableTh label="Status" columnKey="status" sortKey={sortKey} sortDirection={sortDirection} onSort={handleSort} />
                  <SortableTh label="Priority" columnKey="priority" sortKey={sortKey} sortDirection={sortDirection} onSort={handleSort} />
                  <SortableTh label="Deadline" columnKey="due_date" sortKey={sortKey} sortDirection={sortDirection} onSort={handleSort} />
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {sortedProjects.slice(0, 10).map((wo: any) => (
                  <tr key={wo.id}>
                    <td style={{ fontWeight: 600, color: '#a78bfa' }}>{wo.wo_number}</td>
                    <td style={{ fontWeight: 500, color: 'var(--text-primary)' }}>{wo.address}</td>
                    <td>{wo.client_name || wo.llc_name || '—'}</td>
                    <td>
                      <span className="status-badge" data-status={wo.status}>
                        {wo.status}
                      </span>
                    </td>
                    <td>
                      <span className={`tag priority-${(wo.priority || 'medium').toLowerCase()}`}>
                        {wo.priority || 'Medium'}
                      </span>
                    </td>
                    <td>{wo.due_date ? new Date(wo.due_date).toLocaleDateString() : '—'}</td>
                    <td>
                      <Link href={`/work-orders/${wo.id}`} className="btn btn-sm btn-ghost">
                        View Details
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div style={{
            padding: '36px 20px',
            textAlign: 'center',
            background: 'var(--tint-bg-header)',
            borderRadius: '8px',
            border: '1px dashed var(--tint-border-dashed)'
          }}>
            <div style={{ fontSize: '32px', marginBottom: '8px' }}>🏢</div>
            <div style={{ fontWeight: 700, color: 'var(--text-primary)', fontSize: '15px' }}>
              No Active Commercial Projects
            </div>
            <div style={{ fontSize: '13px', color: 'var(--text-tertiary)', maxWidth: '420px', margin: '6px auto 16px auto' }}>
              Create your first Commercial division job or assign work orders to Commercial.
            </div>
            {isAdmin(user?.role) && (
              <Link href="/work-orders/new?department=COMMERCIAL" className="btn btn-primary btn-sm">
                + Create Commercial Project
              </Link>
            )}
          </div>
        )}
      </div>

      {/* Feature Roadmap Callout */}
      <div style={{
        padding: '18px 22px',
        borderRadius: '10px',
        background: 'var(--tint-bg)',
        border: '1px solid var(--tint-border)',
        boxShadow: 'var(--tint-card-shadow)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: '12px'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <span style={{ fontSize: '26px' }}>🚀</span>
          <div>
            <div style={{ fontWeight: 700, color: 'var(--accent-primary)', fontSize: '14px' }}>
              Commercial Division Custom Feature Suite
            </div>
            <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
              Next step modules: AIA G702 / G703 Application for Payment Generator, CSI Division Submittal Register, and Subcontractor Retainage Escrow.
            </div>
          </div>
        </div>
        <Link href="/admin/departments" className="btn btn-sm btn-secondary">
          Configure Division Settings
        </Link>
      </div>
    </div>
  );
}
