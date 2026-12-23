'use client';

import { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import { useAuth } from '@/contexts/AuthContext';
import { useDepartment } from '@/contexts/DepartmentContext';
import { SortableTh } from '@/components/SortableTh';
import { useTableSort } from '@/lib/tableSort';

interface ImportedWorkOrder {
  id: number;
  wo_number: string;
  address: string;
  state: string | null;
  client_id: number;
  client_name: string | null;
  llc_id: number;
  llc_name: string | null;
  work_type: string;
  invoice_amount: number | null;
  llc_discount_rate?: number | null;
  discounted_approval_amount?: number | null;
  priority: string;
  status: string;
  ppw: string | null;
  ppw_date: string | null;
  due_date: string | null;
  rfo_date: string | null;
  in_field_submitted: number;
  bdo_name: string | null;
  cro_name: string | null;
  team_name: string | null;
  created_at: string;
  created_date: string;
  import_datetime_eastern: string;
  import_date_eastern: string;
  import_time_eastern: string;
  raw_created_at: string;
}

interface StatsData {
  totalCount: number;
  pendingRfoCount: number;
  needToAssignCount: number;
  inProgressCount: number;
  submittedClosedCount: number;
  issueCount: number;
  totalApprovalAmount: number;
  totalDiscountedApprovalAmount: number;
}

export default function ImportedTodayPage() {
  const { user } = useAuth();
  const { activeDepartment } = useDepartment();

  const [workOrders, setWorkOrders] = useState<ImportedWorkOrder[]>([]);
  const [stats, setStats] = useState<StatsData>({
    totalCount: 0,
    pendingRfoCount: 0,
    needToAssignCount: 0,
    inProgressCount: 0,
    submittedClosedCount: 0,
    issueCount: 0,
    totalApprovalAmount: 0,
    totalDiscountedApprovalAmount: 0,
  });
  const [serverTimeEastern, setServerTimeEastern] = useState<string>('');
  const [selectedDate, setSelectedDate] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [search, setSearch] = useState<string>('');
  const [selectedStatus, setSelectedStatus] = useState<string>('all');
  const [selectedLlc, setSelectedLlc] = useState<string>('all');
  const [selectedClient, setSelectedClient] = useState<string>('all');
  const [selectedPriority, setSelectedPriority] = useState<string>('all');

  const [availableClients, setAvailableClients] = useState<Array<{ id: number; name: string }>>([]);
  const [availableLlcs, setAvailableLlcs] = useState<Array<{ id: number; name: string }>>([]);

  const fetchImportedToday = async (dateOverride?: string) => {
    setLoading(true);
    setError(null);
    try {
      const url = new URL('/api/work-orders/imported-today', window.location.origin);
      if (dateOverride) {
        url.searchParams.set('date', dateOverride);
      } else if (selectedDate) {
        url.searchParams.set('date', selectedDate);
      }

      const res = await fetch(url.toString());
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error || `HTTP ${res.status}: Failed to load today's imports`);
      }

      const data = await res.json();
      setWorkOrders(data.workOrders || []);
      setStats(data.stats || {
        totalCount: 0,
        pendingRfoCount: 0,
        needToAssignCount: 0,
        inProgressCount: 0,
        submittedClosedCount: 0,
        issueCount: 0,
        totalApprovalAmount: 0,
        totalDiscountedApprovalAmount: 0,
      });
      setServerTimeEastern(data.serverTimeEastern || '');
      if (!selectedDate && data.date) {
        setSelectedDate(data.date);
      }
      if (data.filterOptions?.clients) setAvailableClients(data.filterOptions.clients);
      if (data.filterOptions?.llcs) setAvailableLlcs(data.filterOptions.llcs);
    } catch (err: any) {
      setError(err.message || 'Error fetching imported work orders');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (user?.role === 'BDO') {
      setLoading(false);
      return;
    }
    fetchImportedToday();
    // Auto-refresh every 60 seconds to catch newly ingested work orders
    const interval = setInterval(() => {
      fetchImportedToday();
    }, 60000);
    return () => clearInterval(interval);
  }, [user]);

  // Filtered work orders
  const filteredWorkOrders = useMemo(() => {
    return workOrders.filter((wo) => {
      if (selectedStatus !== 'all' && wo.status !== selectedStatus) return false;
      if (selectedPriority !== 'all' && wo.priority !== selectedPriority) return false;
      if (selectedLlc !== 'all' && String(wo.llc_id) !== selectedLlc) return false;
      if (selectedClient !== 'all' && String(wo.client_id) !== selectedClient) return false;
      if (search.trim()) {
        const q = search.toLowerCase().trim();
        const matchWo = wo.wo_number?.toLowerCase().includes(q);
        const matchAddr = wo.address?.toLowerCase().includes(q);
        const matchType = wo.work_type?.toLowerCase().includes(q);
        const matchClient = wo.client_name?.toLowerCase().includes(q);
        const matchLlc = wo.llc_name?.toLowerCase().includes(q);
        const matchPpw = wo.ppw?.toLowerCase().includes(q);
        if (!matchWo && !matchAddr && !matchType && !matchClient && !matchLlc && !matchPpw) {
          return false;
        }
      }
      return true;
    });
  }, [workOrders, selectedStatus, selectedPriority, selectedLlc, selectedClient, search]);

  const {
    sortedItems: sortedWorkOrders,
    sortKey,
    sortDirection,
    handleSort,
  } = useTableSort(filteredWorkOrders, {
    extractors: {
      created_at: (wo) => wo.created_at,
      wo_number: (wo) => wo.wo_number,
      address: (wo) => wo.address,
      client_llc: (wo) => `${wo.client_name || ''} ${wo.llc_name || ''}`.trim(),
      work_type: (wo) => wo.work_type || 'Preservation',
      invoice_amount: (wo) => wo.invoice_amount ?? 0,
      discounted_approval_amount: (wo) => wo.discounted_approval_amount ?? 0,
      status: (wo) => wo.status,
      priority: (wo) => wo.priority || 'Medium',
      assignments: (wo) => `${wo.bdo_name || ''} ${wo.cro_name || wo.team_name || ''}`.trim(),
    },
  });

  const exportToCsv = () => {
    if (filteredWorkOrders.length === 0) return;
    const headers = [
      'WO Number',
      'Import Date (EST)',
      'Import Time (EST)',
      'Status',
      'Priority',
      'Client',
      'LLC',
      'Work Type',
      'Approval Amount',
      'Discount Rate (%)',
      'Discounted Approval',
      'Address',
      'State',
      'Assigned CRO',
      'Assigned BDO',
      'PPW #'
    ];
    const rows = filteredWorkOrders.map((wo) => [
      `"${wo.wo_number || ''}"`,
      `"${wo.import_date_eastern || ''}"`,
      `"${wo.import_time_eastern || ''}"`,
      `"${wo.status || ''}"`,
      `"${wo.priority || ''}"`,
      `"${wo.client_name || ''}"`,
      `"${wo.llc_name || ''}"`,
      `"${wo.work_type || ''}"`,
      `"${wo.invoice_amount != null ? '$' + Number(wo.invoice_amount).toFixed(2) : '$0.00'}"`,
      `"${wo.llc_discount_rate != null ? Number(wo.llc_discount_rate) + '%' : '0%'}"`,
      `"${wo.discounted_approval_amount != null ? '$' + Number(wo.discounted_approval_amount).toFixed(2) : '$0.00'}"`,
      `"${(wo.address || '').replace(/"/g, '""')}"`,
      `"${wo.state || ''}"`,
      `"${wo.cro_name || wo.team_name || ''}"`,
      `"${wo.bdo_name || 'Unassigned'}"`,
      `"${wo.ppw || ''}"`
    ]);

    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map(e => e.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `Preservation_Imported_Today_${selectedDate || 'US-EST'}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const getStatusBadgeStyle = (status: string): React.CSSProperties => {
    switch (status) {
      case 'Pending RFO':
        return { background: 'rgba(234, 179, 8, 0.15)', color: '#facc15', border: '1px solid rgba(234, 179, 8, 0.3)' };
      case 'Need to Assign':
        return { background: 'rgba(59, 130, 246, 0.15)', color: '#60a5fa', border: '1px solid rgba(59, 130, 246, 0.3)' };
      case 'In Progress':
        return { background: 'rgba(99, 102, 241, 0.15)', color: '#a5b4fc', border: '1px solid rgba(99, 102, 241, 0.3)' };
      case 'Issue':
        return { background: 'rgba(239, 68, 68, 0.15)', color: '#f87171', border: '1px solid rgba(239, 68, 68, 0.3)' };
      case 'Submitted':
      case 'Re-submitted':
      case 'Re-Submitted':
      case 'Paid & Closed':
        return { background: 'rgba(34, 197, 94, 0.15)', color: '#4ade80', border: '1px solid rgba(34, 197, 94, 0.3)' };
      case 'Cancelled':
        return { background: 'rgba(148, 163, 184, 0.15)', color: '#94a3b8', border: '1px solid rgba(148, 163, 184, 0.3)' };
      default:
        return { background: 'rgba(148, 163, 184, 0.1)', color: '#cbd5e1', border: '1px solid rgba(148, 163, 184, 0.2)' };
    }
  };

  const getPriorityBadgeStyle = (priority: string): React.CSSProperties => {
    switch (priority) {
      case 'Urgent':
        return { background: 'rgba(239, 68, 68, 0.2)', color: '#f87171', border: '1px solid rgba(239, 68, 68, 0.4)', fontWeight: 700 };
      case 'High':
        return { background: 'rgba(249, 115, 22, 0.2)', color: '#fb923c', border: '1px solid rgba(249, 115, 22, 0.4)', fontWeight: 600 };
      case 'Medium':
        return { background: 'rgba(59, 130, 246, 0.15)', color: '#60a5fa', border: '1px solid rgba(59, 130, 246, 0.3)' };
      default:
        return { background: 'rgba(148, 163, 184, 0.15)', color: '#94a3b8', border: '1px solid rgba(148, 163, 184, 0.3)' };
    }
  };

  if (user?.role === 'BDO') {
    return (
      <div className="dashboard-content" style={{ padding: 'var(--space-lg)', maxWidth: '600px', margin: '60px auto', textAlign: 'center' }}>
        <div className="card" style={{ padding: 'var(--space-xl)', border: '1px solid var(--border-color)' }}>
          <div style={{ fontSize: '48px', marginBottom: '16px' }}>🚫</div>
          <h2 style={{ color: 'var(--text-primary)', marginBottom: '8px' }}>Access Restricted</h2>
          <p style={{ color: 'var(--text-muted)', marginBottom: '24px', fontSize: '14px' }}>
            BDO members do not have permission to view the Imported Today queue.
          </p>
          <Link href="/work-orders" className="btn btn-primary" style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
            <span>📁</span> Go to Work Orders
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="dashboard-content" style={{ padding: 'var(--space-lg)', maxWidth: '1600px', margin: '0 auto' }}>
      {/* Top Breadcrumb & Live Clock Bar */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', marginBottom: 'var(--space-md)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', color: 'var(--text-muted)' }}>
          <Link href="/work-orders" style={{ color: 'var(--text-secondary)', textDecoration: 'none' }}>
            Work Orders
          </Link>
          <span>/</span>
          <span style={{ color: 'var(--text-primary)', fontWeight: 600 }}>Imported Today</span>
          <span
            className="tag"
            style={{
              fontSize: '11px',
              padding: '2px 8px',
              background: 'rgba(99, 102, 241, 0.15)',
              color: 'var(--accent-primary-hover)',
              border: '1px solid rgba(99, 102, 241, 0.3)',
              fontWeight: 600
            }}
          >
            Preservation Only
          </span>
        </div>

        {/* Live US Eastern Time Badge */}
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '8px',
            padding: '6px 14px',
            borderRadius: '20px',
            background: 'rgba(30, 41, 59, 0.8)',
            border: '1px solid var(--border-color)',
            fontSize: '12px',
            color: 'var(--text-secondary)',
          }}
          title="All import times and daily cutoffs in this system are standardized to US Eastern Time"
        >
          <span style={{ color: '#22c55e', fontSize: '10px' }}>●</span>
          <span>System Clock:</span>
          <strong style={{ color: 'var(--text-primary)' }}>
            {serverTimeEastern || 'US Eastern Time (UTC - 05:00)'}
          </strong>
        </div>
      </div>

      {/* Header Card */}
      <div
        className="card"
        style={{
          padding: 'var(--space-lg)',
          marginBottom: 'var(--space-lg)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 'var(--space-md)',
          background: 'linear-gradient(135deg, rgba(22, 31, 51, 0.9) 0%, rgba(17, 24, 39, 0.9) 100%)',
          border: '1px solid rgba(99, 102, 241, 0.25)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
          <div
            style={{
              width: '48px',
              height: '48px',
              borderRadius: '12px',
              background: 'rgba(99, 102, 241, 0.2)',
              border: '1px solid rgba(99, 102, 241, 0.4)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '24px',
            }}
          >
            📥
          </div>
          <div>
            <h1 style={{ margin: 0, fontSize: '22px', fontWeight: 700, color: 'var(--text-primary)' }}>
              Work Orders Imported Today
            </h1>
            <p style={{ margin: '4px 0 0 0', fontSize: '13px', color: 'var(--text-muted)' }}>
              Preservation work orders ingested today with exact date and time timestamps in (UTC - 05:00) Eastern Time (US &amp; Canada).
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          {/* Date Picker (defaults to today in Eastern Time) */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Date:</span>
            <input
              type="date"
              className="form-input"
              value={selectedDate}
              onChange={(e) => {
                setSelectedDate(e.target.value);
                fetchImportedToday(e.target.value);
              }}
              style={{ padding: '6px 10px', fontSize: '12px', width: '145px' }}
            />
          </div>

          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => fetchImportedToday()}
            disabled={loading}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
          >
            <span>🔄</span> Refresh
          </button>

          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={exportToCsv}
            disabled={filteredWorkOrders.length === 0}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
          >
            <span>📊</span> Export CSV
          </button>

          <Link href="/work-orders" className="btn btn-primary btn-sm" style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
            <span>📁</span> All Work Orders
          </Link>
        </div>
      </div>

      {/* KPI Stats Grid */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
          gap: 'var(--space-md)',
          marginBottom: 'var(--space-lg)',
        }}
      >
        <div className="card" style={{ padding: 'var(--space-md)', borderLeft: '4px solid var(--accent-primary)' }}>
          <div style={{ fontSize: '12px', color: 'var(--text-muted)', fontWeight: 600 }}>TOTAL IMPORTED TODAY</div>
          <div style={{ fontSize: '28px', fontWeight: 800, color: 'var(--text-primary)', marginTop: '4px' }}>
            {stats.totalCount}
          </div>
          <div style={{ fontSize: '11px', color: 'var(--text-secondary)', marginTop: '4px' }}>
            Preservation orders ingested today
          </div>
        </div>

        <div className="card" style={{ padding: 'var(--space-md)', borderLeft: '4px solid #facc15' }}>
          <div style={{ fontSize: '12px', color: 'var(--text-muted)', fontWeight: 600 }}>PENDING RFO (CRO)</div>
          <div style={{ fontSize: '28px', fontWeight: 800, color: '#facc15', marginTop: '4px' }}>
            {stats.pendingRfoCount}
          </div>
          <div style={{ fontSize: '11px', color: 'var(--text-secondary)', marginTop: '4px' }}>
            Awaiting CRO RFO verification
          </div>
        </div>

        <div className="card" style={{ padding: 'var(--space-md)', borderLeft: '4px solid #60a5fa' }}>
          <div style={{ fontSize: '12px', color: 'var(--text-muted)', fontWeight: 600 }}>NEED TO ASSIGN (OFFICE)</div>
          <div style={{ fontSize: '28px', fontWeight: 800, color: '#60a5fa', marginTop: '4px' }}>
            {stats.needToAssignCount}
          </div>
          <div style={{ fontSize: '11px', color: 'var(--text-secondary)', marginTop: '4px' }}>
            Ready for BDO assignment
          </div>
        </div>

        <div className="card" style={{ padding: 'var(--space-md)', borderLeft: '4px solid #a5b4fc' }}>
          <div style={{ fontSize: '12px', color: 'var(--text-muted)', fontWeight: 600 }}>IN PROGRESS / FIELD</div>
          <div style={{ fontSize: '28px', fontWeight: 800, color: '#a5b4fc', marginTop: '4px' }}>
            {stats.inProgressCount}
          </div>
          <div style={{ fontSize: '11px', color: 'var(--text-secondary)', marginTop: '4px' }}>
            Active in-field or office work
          </div>
        </div>

        <div className="card" style={{ padding: 'var(--space-md)', borderLeft: '4px solid #4ade80' }}>
          <div style={{ fontSize: '12px', color: 'var(--text-muted)', fontWeight: 600 }}>TOTAL APPROVAL VALUE</div>
          <div style={{ fontSize: '24px', fontWeight: 800, color: '#4ade80', marginTop: '4px' }}>
            ${stats.totalApprovalAmount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
          <div style={{ fontSize: '11px', color: 'var(--text-secondary)', marginTop: '4px' }}>
            Discounted: <strong style={{ color: '#a78bfa' }}>${stats.totalDiscountedApprovalAmount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>
          </div>
        </div>
      </div>

      {/* Filters Card */}
      <div className="card" style={{ padding: 'var(--space-md)', marginBottom: 'var(--space-md)' }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 'var(--space-sm)', alignItems: 'center' }}>
          <div>
            <label style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'block', marginBottom: '4px' }}>SEARCH</label>
            <input
              type="text"
              className="form-input"
              placeholder="Search WO#, address, type..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{ width: '100%', fontSize: '12px', padding: '6px 10px' }}
            />
          </div>

          <div>
            <label style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'block', marginBottom: '4px' }}>STATUS</label>
            <select
              className="form-input"
              value={selectedStatus}
              onChange={(e) => setSelectedStatus(e.target.value)}
              style={{ width: '100%', fontSize: '12px', padding: '6px 10px' }}
            >
              <option value="all">All Statuses</option>
              <option value="Pending RFO">Pending RFO</option>
              <option value="Need to Assign">Need to Assign</option>
              <option value="Not in Action">Not in Action</option>
              <option value="In Progress">In Progress</option>
              <option value="In field Submission">In field Submission</option>
              <option value="In field Submitted">In field Submitted</option>
              <option value="Issue">Issue</option>
              <option value="Submitted">Submitted</option>
              <option value="Cancelled">Cancelled</option>
            </select>
          </div>

          <div>
            <label style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'block', marginBottom: '4px' }}>CLIENT</label>
            <select
              className="form-input"
              value={selectedClient}
              onChange={(e) => setSelectedClient(e.target.value)}
              style={{ width: '100%', fontSize: '12px', padding: '6px 10px' }}
            >
              <option value="all">All Clients</option>
              {availableClients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'block', marginBottom: '4px' }}>LLC</label>
            <select
              className="form-input"
              value={selectedLlc}
              onChange={(e) => setSelectedLlc(e.target.value)}
              style={{ width: '100%', fontSize: '12px', padding: '6px 10px' }}
            >
              <option value="all">All LLCs</option>
              {availableLlcs.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'block', marginBottom: '4px' }}>PRIORITY</label>
            <select
              className="form-input"
              value={selectedPriority}
              onChange={(e) => setSelectedPriority(e.target.value)}
              style={{ width: '100%', fontSize: '12px', padding: '6px 10px' }}
            >
              <option value="all">All Priorities</option>
              <option value="Urgent">Urgent</option>
              <option value="High">High</option>
              <option value="Medium">Medium</option>
              <option value="Low">Low</option>
            </select>
          </div>
        </div>
      </div>

      {/* Main Table Card */}
      <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
        <div
          style={{
            padding: 'var(--space-md) var(--space-lg)',
            borderBottom: '1px solid var(--border-color)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '8px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span style={{ fontWeight: 600, fontSize: '14px', color: 'var(--text-primary)' }}>
              Work Orders List
            </span>
            <span
              className="tag"
              style={{
                fontSize: '11px',
                padding: '2px 8px',
                background: 'rgba(99, 102, 241, 0.1)',
                color: 'var(--accent-primary-hover)',
              }}
            >
              {filteredWorkOrders.length} of {stats.totalCount} shown
            </span>
          </div>

          <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
            Timestamps displayed in <strong style={{ color: 'var(--text-secondary)' }}>Eastern Time (UTC - 05:00)</strong>
          </div>
        </div>

        {loading ? (
          <div style={{ padding: '40px', textAlign: 'center', color: 'var(--text-muted)' }}>
            <div className="loading-spinner" style={{ margin: '0 auto 12px auto' }}>
              <div className="spinner" />
            </div>
            Loading today&apos;s imported work orders...
          </div>
        ) : error ? (
          <div style={{ padding: '30px', textAlign: 'center', color: '#f87171' }}>
            <p style={{ fontWeight: 600 }}>⚠️ {error}</p>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => fetchImportedToday()}>
              Try Again
            </button>
          </div>
        ) : filteredWorkOrders.length === 0 ? (
          <div style={{ padding: '60px 20px', textAlign: 'center', color: 'var(--text-muted)' }}>
            <div style={{ fontSize: '36px', marginBottom: '10px' }}>📥</div>
            <h3 style={{ margin: '0 0 6px 0', color: 'var(--text-primary)' }}>No Work Orders Found</h3>
            <p style={{ fontSize: '13px', margin: 0 }}>
              {search || selectedStatus !== 'all' || selectedLlc !== 'all' || selectedClient !== 'all'
                ? 'No imported work orders match your active filter criteria.'
                : `No Preservation work orders were imported on ${selectedDate || 'today'}.`}
            </p>
          </div>
        ) : (
          <div className="table-responsive" style={{ overflowX: 'auto' }}>
            <table className="table" style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
              <thead>
                <tr style={{ background: 'rgba(30, 41, 59, 0.5)', textAlign: 'left', borderBottom: '1px solid var(--border-color)' }}>
                  <SortableTh label="IMPORT TIME (EST / UTC-5)" columnKey="created_at" sortKey={sortKey} sortDirection={sortDirection} onSort={handleSort} style={{ padding: '10px 14px', fontWeight: 600 }} />
                  <SortableTh label="WO NUMBER" columnKey="wo_number" sortKey={sortKey} sortDirection={sortDirection} onSort={handleSort} style={{ padding: '10px 14px', fontWeight: 600 }} />
                  <SortableTh label="PROPERTY ADDRESS" columnKey="address" sortKey={sortKey} sortDirection={sortDirection} onSort={handleSort} style={{ padding: '10px 14px', fontWeight: 600 }} />
                  <SortableTh label="CLIENT & LLC" columnKey="client_llc" sortKey={sortKey} sortDirection={sortDirection} onSort={handleSort} style={{ padding: '10px 14px', fontWeight: 600 }} />
                  <SortableTh label="WORK TYPE" columnKey="work_type" sortKey={sortKey} sortDirection={sortDirection} onSort={handleSort} style={{ padding: '10px 14px', fontWeight: 600 }} />
                  <SortableTh label="APPROVAL AMT" columnKey="invoice_amount" sortKey={sortKey} sortDirection={sortDirection} onSort={handleSort} style={{ padding: '10px 14px', fontWeight: 600 }} />
                  <SortableTh label="DISCOUNTED APPROVAL" columnKey="discounted_approval_amount" sortKey={sortKey} sortDirection={sortDirection} onSort={handleSort} style={{ padding: '10px 14px', fontWeight: 600 }} />
                  <SortableTh label="STATUS" columnKey="status" sortKey={sortKey} sortDirection={sortDirection} onSort={handleSort} style={{ padding: '10px 14px', fontWeight: 600 }} />
                  <SortableTh label="PRIORITY" columnKey="priority" sortKey={sortKey} sortDirection={sortDirection} onSort={handleSort} style={{ padding: '10px 14px', fontWeight: 600 }} />
                  <SortableTh label="ASSIGNMENTS" columnKey="assignments" sortKey={sortKey} sortDirection={sortDirection} onSort={handleSort} style={{ padding: '10px 14px', fontWeight: 600 }} />
                  <th style={{ padding: '10px 14px', fontWeight: 600, textAlign: 'right' }}>ACTION</th>
                </tr>
              </thead>
              <tbody>
                {sortedWorkOrders.map((wo) => {
                  return (
                    <tr
                      key={wo.id}
                      style={{
                        borderBottom: '1px solid var(--border-color)',
                        transition: 'background 0.15s ease',
                      }}
                      className="table-row-hover"
                    >
                      {/* Import Date & Time (US Eastern Time) */}
                      <td style={{ padding: '10px 14px', whiteSpace: 'nowrap' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <span style={{ fontSize: '14px', opacity: 0.8 }}>🕒</span>
                          <div>
                            <div style={{ fontWeight: 600, color: 'var(--text-primary)', fontSize: '12px' }}>
                              {wo.import_time_eastern || '—'}
                            </div>
                            <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                              {wo.import_date_eastern || '—'}
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* WO Number */}
                      <td style={{ padding: '10px 14px', whiteSpace: 'nowrap' }}>
                        <Link
                          href={`/work-orders/${wo.id}`}
                          style={{
                            fontWeight: 700,
                            color: 'var(--accent-primary-hover)',
                            textDecoration: 'none',
                            fontFamily: 'monospace',
                            fontSize: '13px',
                          }}
                        >
                          {wo.wo_number}
                        </Link>
                        {wo.ppw && (
                          <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
                            PPW: {wo.ppw}
                          </div>
                        )}
                      </td>

                      {/* Property Address & State */}
                      <td style={{ padding: '10px 14px', minWidth: '220px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <span style={{ color: 'var(--text-primary)', fontWeight: 500 }}>
                            {wo.address || '—'}
                          </span>
                          {wo.state && (
                            <span
                              className="tag"
                              style={{
                                fontSize: '10px',
                                padding: '1px 5px',
                                borderRadius: '4px',
                                background: 'rgba(99, 102, 241, 0.15)',
                                color: '#a5b4fc',
                                fontWeight: 700,
                              }}
                            >
                              {wo.state}
                            </span>
                          )}
                        </div>
                        {wo.address && (
                          <a
                            href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(wo.address)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            style={{ fontSize: '11px', color: 'var(--text-muted)', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '3px' }}
                          >
                            <span>📍 Map</span>
                          </a>
                        )}
                      </td>

                      {/* Client & LLC */}
                      <td style={{ padding: '10px 14px', whiteSpace: 'nowrap' }}>
                        <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                          {wo.client_name || '—'}
                        </div>
                        <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
                          {wo.llc_name || '—'}
                        </div>
                      </td>

                      {/* Work Type */}
                      <td style={{ padding: '10px 14px', whiteSpace: 'nowrap' }}>
                        <span
                          className="tag"
                          style={{
                            fontSize: '11px',
                            background: 'rgba(148, 163, 184, 0.1)',
                            color: 'var(--text-secondary)',
                            border: '1px solid var(--border-color)',
                          }}
                        >
                          {wo.work_type || 'Preservation'}
                        </span>
                      </td>

                      {/* Approval Amount */}
                      <td style={{ padding: '10px 14px', whiteSpace: 'nowrap', fontWeight: 600 }}>
                        {wo.invoice_amount != null ? (
                          <span style={{ color: '#4ade80' }}>
                            ${Number(wo.invoice_amount).toFixed(2)}
                          </span>
                        ) : (
                          <span style={{ color: 'var(--text-muted)' }}>$0.00</span>
                        )}
                      </td>

                      {/* Discounted Approval */}
                      <td style={{ padding: '10px 14px', whiteSpace: 'nowrap', fontWeight: 600 }}>
                        {wo.discounted_approval_amount != null ? (
                          <div>
                            <span style={{ color: '#a78bfa' }}>
                              ${Number(wo.discounted_approval_amount).toFixed(2)}
                            </span>
                            {wo.llc_discount_rate != null && Number(wo.llc_discount_rate) > 0 && (
                              <div style={{ fontSize: '10px', color: 'var(--text-muted)', fontWeight: 500 }}>
                                (-{Number(wo.llc_discount_rate)}%)
                              </div>
                            )}
                          </div>
                        ) : (
                          <span style={{ color: 'var(--text-muted)' }}>$0.00</span>
                        )}
                      </td>

                      {/* Status */}
                      <td style={{ padding: '10px 14px', whiteSpace: 'nowrap' }}>
                        <span className="tag" style={{ fontSize: '11px', padding: '3px 8px', borderRadius: '6px', ...getStatusBadgeStyle(wo.status) }}>
                          {wo.status}
                        </span>
                      </td>

                      {/* Priority */}
                      <td style={{ padding: '10px 14px', whiteSpace: 'nowrap' }}>
                        <span className="tag" style={{ fontSize: '10px', padding: '2px 6px', borderRadius: '4px', ...getPriorityBadgeStyle(wo.priority) }}>
                          {wo.priority || 'Medium'}
                        </span>
                      </td>

                      {/* Assignments */}
                      <td style={{ padding: '10px 14px', whiteSpace: 'nowrap' }}>
                        <div style={{ fontSize: '11px' }}>
                          <span style={{ color: 'var(--text-muted)' }}>CRO: </span>
                          <span style={{ color: 'var(--text-secondary)' }}>{wo.cro_name || wo.team_name || 'Unassigned'}</span>
                        </div>
                        <div style={{ fontSize: '11px' }}>
                          <span style={{ color: 'var(--text-muted)' }}>BDO: </span>
                          <span style={{ color: wo.bdo_name ? 'var(--text-primary)' : 'var(--text-muted)' }}>
                            {wo.bdo_name || 'Unassigned'}
                          </span>
                        </div>
                      </td>

                      {/* Action */}
                      <td style={{ padding: '10px 14px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <Link
                          href={`/work-orders/${wo.id}`}
                          className="btn btn-secondary btn-sm"
                          style={{ fontSize: '11px', padding: '3px 8px' }}
                        >
                          View ↗
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
