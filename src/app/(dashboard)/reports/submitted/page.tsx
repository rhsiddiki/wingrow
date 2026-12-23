'use client';

import { useState, useEffect, useMemo, useCallback } from 'react';
import Link from 'next/link';
import { useAuth } from '@/contexts/AuthContext';
import { useDepartment } from '@/contexts/DepartmentContext';
import * as XLSX from 'xlsx';
import { getUtcMinus5DateStr, formatUtcMinus5DateTime } from '@/lib/timezone';
import { SortableTh } from '@/components/SortableTh';
import { useTableSort } from '@/lib/tableSort';
import { BdoBadge } from '@/components/BdoBadge';

interface SubmittedMetrics {
  total_submitted: number;
  submitted_standard: number;
  submitted_holding: number;
  total_approval_amount: number;
  unique_bdos: number;
  unique_llcs: number;
  status_counts: Record<string, number>;
}

interface SubmittedWorkOrder {
  id: number;
  wo_number: string;
  address: string;
  state?: string | null;
  status: string;
  priority: string;
  work_type: string;
  invoice_amount: number | null;
  in_field_submitted: number;
  created_date: string | null;
  created_at: string;
  rfo_date: string | null;
  due_date: string | null;
  submitted_at: string | null;
  effective_submitted_at: string | null;
  submitted_date: string;
  issue_type: string | null;
  client_name: string | null;
  llc_name: string | null;
  bdo_name: string | null;
  cro_name: string | null;
}

const STATUS_FILTER_OPTIONS = [
  { value: 'ALL', label: 'All Submitted Statuses' },
  { value: 'Submitted', label: 'Submitted' },
  { value: 'Re-Submitted', label: 'Re-Submitted' },
  { value: 'Completion, Submitted Only', label: 'Completion, Submitted Only' },
  { value: 'Completion, Submitted, and Followup', label: 'Completion, Submitted, and Followup' },
  { value: 'Submitted & No charge on V360', label: 'Submitted & No charge on V360' },
  { value: 'Vendor Submitted, Holding Contractor Invoice', label: 'Vendor Submitted, Holding Contractor Invoice' },
  { value: 'In field Submitted', label: 'In field Submitted' },
];

function formatDateOnly(val?: string | null): string {
  if (!val) return '';
  const trimmed = String(val).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) {
    return trimmed.slice(0, 10);
  }
  return '';
}

function shiftDays(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

export default function SubmittedReportsPage() {
  const { user } = useAuth();
  const { activeDepartment } = useDepartment();

  const todayStr = useMemo(() => getUtcMinus5DateStr(), []);
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');
  const [selectedStatus, setSelectedStatus] = useState<string>('ALL');
  const [selectedLlc, setSelectedLlc] = useState<string>('ALL');
  const [selectedClient, setSelectedClient] = useState<string>('ALL');
  const [selectedBdo, setSelectedBdo] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');

  const [availableLlcs, setAvailableLlcs] = useState<{ id: number; name: string }[]>([]);
  const [availableClients, setAvailableClients] = useState<{ id: number; name: string }[]>([]);
  const [availableBdos, setAvailableBdos] = useState<{ id: number; name: string }[]>([]);

  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [metrics, setMetrics] = useState<SubmittedMetrics | null>(null);
  const [workOrders, setWorkOrders] = useState<SubmittedWorkOrder[]>([]);

  const [page, setPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(50); // 0 = All rows

  const isAllowedRole = useMemo(() => {
    if (!user) return false;
    const roleUpper = (user.role || '').toUpperCase();
    return ['SUPER_ADMIN', 'HOD', 'MANAGER', 'BDO_MANAGER'].includes(roleUpper);
  }, [user]);

  const fetchSubmittedReport = useCallback(async () => {
    if (!isAllowedRole) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    try {
      const dept = activeDepartment || 'PRESERVATION';
      const params = new URLSearchParams({ department: dept });
      if (startDate) params.set('startDate', startDate);
      if (endDate) params.set('endDate', endDate);
      if (selectedStatus !== 'ALL') params.set('status', selectedStatus);
      if (selectedLlc !== 'ALL') params.set('llc', selectedLlc);
      if (selectedClient !== 'ALL') params.set('client', selectedClient);
      if (selectedBdo !== 'ALL') params.set('bdo', selectedBdo);

      const res = await fetch(`/api/reports/submitted?${params.toString()}`, {
        cache: 'no-store',
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to fetch submitted work orders');
      }
      const data = await res.json();
      setMetrics(data.metrics || null);
      setWorkOrders(data.work_orders || []);
      if (Array.isArray(data.available_llcs)) setAvailableLlcs(data.available_llcs);
      if (Array.isArray(data.available_clients)) setAvailableClients(data.available_clients);
      if (Array.isArray(data.available_bdos)) setAvailableBdos(data.available_bdos);
      setPage(1);
    } catch (err: any) {
      console.error(err);
      setErrorMsg(err.message || 'Error loading submitted work orders');
    } finally {
      setLoading(false);
    }
  }, [
    isAllowedRole,
    activeDepartment,
    startDate,
    endDate,
    selectedStatus,
    selectedLlc,
    selectedClient,
    selectedBdo,
  ]);

  useEffect(() => {
    fetchSubmittedReport();
  }, [fetchSubmittedReport]);

  const applyDatePreset = (preset: 'all' | 'today' | '7d' | '30d' | 'month') => {
    if (preset === 'all') {
      setStartDate('');
      setEndDate('');
    } else if (preset === 'today') {
      setStartDate(todayStr);
      setEndDate(todayStr);
    } else if (preset === '7d') {
      setStartDate(shiftDays(todayStr, -6));
      setEndDate(todayStr);
    } else if (preset === '30d') {
      setStartDate(shiftDays(todayStr, -29));
      setEndDate(todayStr);
    } else if (preset === 'month') {
      setStartDate(`${todayStr.slice(0, 7)}-01`);
      setEndDate(todayStr);
    }
  };

  const clearAllFilters = () => {
    setStartDate('');
    setEndDate('');
    setSelectedStatus('ALL');
    setSelectedLlc('ALL');
    setSelectedClient('ALL');
    setSelectedBdo('ALL');
    setSearchQuery('');
  };

  const filteredWorkOrders = useMemo(() => {
    if (!searchQuery.trim()) return workOrders;
    const q = searchQuery.toLowerCase();
    return workOrders.filter(
      (wo) =>
        (wo.wo_number && wo.wo_number.toLowerCase().includes(q)) ||
        (wo.address && wo.address.toLowerCase().includes(q)) ||
        (wo.state && wo.state.toLowerCase().includes(q)) ||
        (wo.client_name && wo.client_name.toLowerCase().includes(q)) ||
        (wo.llc_name && wo.llc_name.toLowerCase().includes(q)) ||
        (wo.bdo_name && wo.bdo_name.toLowerCase().includes(q)) ||
        (wo.work_type && wo.work_type.toLowerCase().includes(q)) ||
        (wo.status && wo.status.toLowerCase().includes(q))
    );
  }, [workOrders, searchQuery]);

  const woSort = useTableSort(filteredWorkOrders, {
    extractors: {
      wo_number: (wo) => wo.wo_number,
      llc_client: (wo) => `${wo.llc_name || ''} ${wo.client_name || ''}`.trim(),
      work_type: (wo) => wo.work_type || 'Bid Request',
      submitted_date: (wo) => wo.effective_submitted_at || wo.submitted_date || null,
      created_date: (wo) => formatDateOnly(wo.created_date || wo.created_at) || null,
      rfo_date: (wo) => formatDateOnly(wo.rfo_date) || null,
      due_date: (wo) => formatDateOnly(wo.due_date) || null,
      address: (wo) => wo.address || '',
      state: (wo) => wo.state || null,
      bdo_name: (wo) => wo.bdo_name || null,
      invoice_amount: (wo) => (wo.invoice_amount != null ? Number(wo.invoice_amount) : null),
      status: (wo) => wo.status,
    },
  });

  useEffect(() => {
    setPage(1);
  }, [woSort.sortKey, woSort.sortDirection, searchQuery]);

  const effectivePageSize = pageSize === 0 ? Math.max(woSort.sortedItems.length, 1) : pageSize;
  const totalPages = pageSize === 0 ? 1 : Math.ceil(woSort.sortedItems.length / effectivePageSize) || 1;

  useEffect(() => {
    if (page > totalPages) {
      setPage(totalPages);
    }
  }, [page, totalPages]);

  const paginatedWorkOrders = useMemo(() => {
    if (pageSize === 0) return woSort.sortedItems;
    const start = (page - 1) * pageSize;
    return woSort.sortedItems.slice(start, start + pageSize);
  }, [woSort.sortedItems, page, pageSize]);

  const dateRangeLabel = useMemo(() => {
    if (startDate && endDate) return `${startDate} to ${endDate}`;
    if (startDate) return `From ${startDate}`;
    if (endDate) return `Up to ${endDate}`;
    return 'All Time';
  }, [startDate, endDate]);

  const hasAnyFilter =
    Boolean(startDate) ||
    Boolean(endDate) ||
    selectedStatus !== 'ALL' ||
    selectedLlc !== 'ALL' ||
    selectedClient !== 'ALL' ||
    selectedBdo !== 'ALL' ||
    Boolean(searchQuery.trim());

  const handleExportXlsx = () => {
    const wb = XLSX.utils.book_new();
    const summaryRows = [
      { Metric: 'Report Scope', Value: 'Preservation Submitted Work Orders' },
      { Metric: 'Date Range (US UTC-5)', Value: dateRangeLabel },
      { Metric: 'Total Submitted WOs', Value: filteredWorkOrders.length },
      { Metric: 'Submitted & Re-Submitted', Value: metrics?.submitted_standard ?? 0 },
      { Metric: 'Holding / Other Submitted', Value: metrics?.submitted_holding ?? 0 },
      { Metric: 'Total Approval Amount ($)', Value: metrics?.total_approval_amount ?? 0 },
    ];
    const wsSum = XLSX.utils.json_to_sheet(summaryRows);
    wsSum['!cols'] = [{ wch: 34 }, { wch: 28 }];
    XLSX.utils.book_append_sheet(wb, wsSum, 'Summary');

    const woRows = woSort.sortedItems.map((wo) => ({
      'WO Number': wo.wo_number,
      'LLC & Client': [wo.llc_name, wo.client_name].filter(Boolean).join(' / ') || '—',
      'Work Type': wo.work_type || 'Bid Request',
      'Submitted Date': wo.submitted_date || '—',
      'Date Created': formatDateOnly(wo.created_date || wo.created_at) || '—',
      'RFO Date': formatDateOnly(wo.rfo_date) || '—',
      'Due Date': formatDateOnly(wo.due_date) || '—',
      'Address': wo.address || '—',
      'State': wo.state || '—',
      'Assigned BDO': wo.bdo_name || 'Unassigned',
      'Approval Amount ($)': wo.invoice_amount != null ? Number(wo.invoice_amount) : 0,
      'Status': wo.status,
    }));
    const wsWo = XLSX.utils.json_to_sheet(woRows);
    XLSX.utils.book_append_sheet(wb, wsWo, 'Submitted Work Orders');

    const rangeSlug = startDate || endDate ? `${startDate || 'start'}_to_${endDate || 'end'}` : 'All_Time';
    XLSX.writeFile(wb, `Submitted_Work_Orders_${rangeSlug}.xlsx`);
  };

  const handleExportCsv = () => {
    const headers = [
      'WO Number',
      'LLC & Client',
      'Work Type',
      'Submitted Date',
      'Date Created',
      'RFO Date',
      'Due Date',
      'Address',
      'State',
      'Assigned BDO',
      'Approval Amount',
      'Status',
    ];
    const rows = woSort.sortedItems.map((wo) => [
      wo.wo_number,
      `"${([wo.llc_name, wo.client_name].filter(Boolean).join(' / ') || '—').replace(/"/g, '""')}"`,
      `"${(wo.work_type || 'Bid Request').replace(/"/g, '""')}"`,
      wo.submitted_date || '',
      formatDateOnly(wo.created_date || wo.created_at),
      formatDateOnly(wo.rfo_date),
      formatDateOnly(wo.due_date),
      `"${(wo.address || '').replace(/"/g, '""')}"`,
      wo.state || '',
      `"${(wo.bdo_name || 'Unassigned').replace(/"/g, '""')}"`,
      wo.invoice_amount != null ? Number(wo.invoice_amount).toFixed(2) : '0.00',
      `"${(wo.status || '').replace(/"/g, '""')}"`,
    ]);
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const rangeSlug = startDate || endDate ? `${startDate || 'start'}_to_${endDate || 'end'}` : 'All_Time';
    a.href = url;
    a.download = `Submitted_Work_Orders_${rangeSlug}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!isAllowedRole) {
    return (
      <div className="page-container">
        <div className="card" style={{ padding: '32px', textAlign: 'center', maxWidth: '600px', margin: '40px auto' }}>
          <div style={{ fontSize: '48px', marginBottom: '16px' }}>🔒</div>
          <h2 style={{ marginBottom: '8px' }}>Restricted Access</h2>
          <p style={{ color: 'var(--text-muted)', marginBottom: '24px' }}>
            Submitted Work Orders Report is restricted to HOD, Manager, and BDO Manager.
          </p>
          <Link href="/reports" className="btn btn-primary">
            Return to Standard Reports
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="page-container">
      {/* Header */}
      <div className="page-header no-print">
        <div className="page-header-row" style={{ alignItems: 'flex-start' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
              <span className="tag" style={{ background: 'rgba(16, 185, 129, 0.15)', color: '#10b981' }}>
                Preservation Department
              </span>
              <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Submission Archive &amp; Audit</span>
            </div>
            <h1 className="page-title">Submitted Work Orders Report</h1>
            <p className="page-subtitle">
              All submitted work orders ({dateRangeLabel}, US Time UTC - 5) across all statuses, BDOs, clients, and LLCs
            </p>
          </div>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <Link href="/reports/daily" className="btn btn-secondary" style={{ textDecoration: 'none' }}>
              📅 Daily Reporting
            </Link>
            <Link href="/reports/pp" className="btn btn-secondary" style={{ textDecoration: 'none' }}>
              📑 P&amp;P Reporting
            </Link>
            <Link href="/reports" className="btn btn-secondary" style={{ textDecoration: 'none' }}>
              📊 Standard Reports
            </Link>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={handleExportXlsx}
              disabled={loading || woSort.sortedItems.length === 0}
              title="Download Microsoft Excel report"
            >
              📊 Export XLSX
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={handleExportCsv}
              disabled={loading || woSort.sortedItems.length === 0}
              title="Export CSV data"
            >
              📥 Export CSV
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => window.print()}
              title="Print report"
            >
              🖨️ Print / PDF
            </button>
          </div>
        </div>
      </div>

      {/* Date Range & Filters Bar */}
      <div className="card no-print" style={{ padding: '16px 20px', marginBottom: 'var(--space-lg)' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {/* Row 1: Date Range + Presets */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
              <span style={{ fontWeight: 600, fontSize: '13px', color: 'var(--text-secondary)' }}>📅 Submitted Date Range:</span>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: 'var(--text-muted)' }}>
                <span>From</span>
                <input
                  type="date"
                  className="form-input form-input-sm"
                  aria-label="Submitted From Date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  style={{ width: '148px', fontWeight: 600 }}
                />
              </label>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: 'var(--text-muted)' }}>
                <span>To</span>
                <input
                  type="date"
                  className="form-input form-input-sm"
                  aria-label="Submitted To Date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  style={{ width: '148px', fontWeight: 600 }}
                />
              </label>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
              <button
                type="button"
                className={`filter-chip ${!startDate && !endDate ? 'active' : ''}`}
                onClick={() => applyDatePreset('all')}
              >
                All Time
              </button>
              <button
                type="button"
                className={`filter-chip ${startDate === todayStr && endDate === todayStr ? 'active' : ''}`}
                onClick={() => applyDatePreset('today')}
              >
                Today
              </button>
              <button
                type="button"
                className={`filter-chip ${startDate === shiftDays(todayStr, -6) && endDate === todayStr ? 'active' : ''}`}
                onClick={() => applyDatePreset('7d')}
              >
                Last 7 Days
              </button>
              <button
                type="button"
                className={`filter-chip ${startDate === shiftDays(todayStr, -29) && endDate === todayStr ? 'active' : ''}`}
                onClick={() => applyDatePreset('30d')}
              >
                Last 30 Days
              </button>
              <button
                type="button"
                className={`filter-chip ${startDate === `${todayStr.slice(0, 7)}-01` && endDate === todayStr ? 'active' : ''}`}
                onClick={() => applyDatePreset('month')}
              >
                This Month
              </button>
              {hasAnyFilter && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={clearAllFilters}
                  style={{ fontSize: '11px', color: 'var(--accent-primary-hover)' }}
                >
                  ✕ Clear All
                </button>
              )}
            </div>
          </div>

          {/* Row 2: LLC, Client, BDO, Status Selects */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', paddingTop: '8px', borderTop: '1px solid var(--border-secondary)' }}>
            <select
              className="form-select form-select-sm"
              aria-label="Filter by LLC"
              value={selectedLlc}
              onChange={(e) => setSelectedLlc(e.target.value)}
              style={{ width: 'auto', minWidth: '160px', fontSize: '12px', fontWeight: 600 }}
            >
              <option value="ALL">🏛️ All LLCs ({availableLlcs.length})</option>
              <option value="UNASSIGNED">Unassigned LLC</option>
              {availableLlcs.map((l) => (
                <option key={l.id} value={String(l.id)}>
                  {l.name}
                </option>
              ))}
            </select>

            <select
              className="form-select form-select-sm"
              aria-label="Filter by Client"
              value={selectedClient}
              onChange={(e) => setSelectedClient(e.target.value)}
              style={{ width: 'auto', minWidth: '160px', fontSize: '12px', fontWeight: 600 }}
            >
              <option value="ALL">🏢 All Clients ({availableClients.length})</option>
              <option value="UNASSIGNED">Unassigned Client</option>
              {availableClients.map((c) => (
                <option key={c.id} value={String(c.id)}>
                  {c.name}
                </option>
              ))}
            </select>

            <select
              className="form-select form-select-sm"
              aria-label="Filter by BDO"
              value={selectedBdo}
              onChange={(e) => setSelectedBdo(e.target.value)}
              style={{ width: 'auto', minWidth: '170px', fontSize: '12px', fontWeight: 600 }}
            >
              <option value="ALL">👤 All BDOs ({availableBdos.length})</option>
              <option value="UNASSIGNED">Unassigned BDO</option>
              {availableBdos.map((b) => (
                <option key={b.id} value={String(b.id)}>
                  {b.name}
                </option>
              ))}
            </select>

            <select
              className="form-select form-select-sm"
              aria-label="Filter by Submitted Status"
              value={selectedStatus}
              onChange={(e) => setSelectedStatus(e.target.value)}
              style={{ width: 'auto', minWidth: '210px', fontSize: '12px', fontWeight: 600 }}
            >
              {STATUS_FILTER_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {errorMsg && (
        <div className="card" style={{ padding: '16px', background: 'rgba(239, 68, 68, 0.1)', borderColor: 'var(--error)', color: 'var(--error)', marginBottom: 'var(--space-lg)' }}>
          ⚠️ {errorMsg}
        </div>
      )}

      {/* KPI Grid */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(185px, 1fr))',
          gap: '12px',
          marginBottom: 'var(--space-xl)',
        }}
      >
        <div className="card" style={{ padding: '16px', textAlign: 'center', borderColor: 'rgba(16, 185, 129, 0.25)' }}>
          <div style={{ fontSize: '11px', color: '#34d399', fontWeight: 600, textTransform: 'uppercase' }}>
            Total Submitted WOs
          </div>
          <div style={{ fontSize: '28px', fontWeight: 800, color: '#10b981', marginTop: '4px' }}>
            {metrics ? metrics.total_submitted : '—'}
          </div>
          <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>
            {dateRangeLabel}
          </div>
        </div>

        <div className="card" style={{ padding: '16px', textAlign: 'center', borderColor: 'rgba(99, 102, 241, 0.25)' }}>
          <div style={{ fontSize: '11px', color: 'var(--accent-primary-hover)', fontWeight: 600, textTransform: 'uppercase' }}>
            Submitted &amp; Re-Submitted
          </div>
          <div style={{ fontSize: '28px', fontWeight: 800, color: 'var(--accent-primary)', marginTop: '4px' }}>
            {metrics ? metrics.submitted_standard : '—'}
          </div>
          <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>
            Standard completions
          </div>
        </div>

        <div className="card" style={{ padding: '16px', textAlign: 'center', borderColor: 'rgba(168, 85, 247, 0.25)' }}>
          <div style={{ fontSize: '11px', color: '#c084fc', fontWeight: 600, textTransform: 'uppercase' }}>
            Holding / Other Submitted
          </div>
          <div style={{ fontSize: '28px', fontWeight: 800, color: '#a855f7', marginTop: '4px' }}>
            {metrics ? metrics.submitted_holding : '—'}
          </div>
          <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>
            Completion Only · Holding Invoice · Field
          </div>
        </div>

        <div className="card" style={{ padding: '16px', textAlign: 'center', borderColor: 'rgba(59, 130, 246, 0.25)' }}>
          <div style={{ fontSize: '11px', color: '#60a5fa', fontWeight: 600, textTransform: 'uppercase' }}>
            Total Approval Amount
          </div>
          <div style={{ fontSize: '24px', fontWeight: 800, color: '#3b82f6', marginTop: '4px' }}>
            ${Number(metrics ? metrics.total_approval_amount : 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
          <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>
            Approved submitted volume
          </div>
        </div>

        <div className="card" style={{ padding: '16px', textAlign: 'center', borderColor: 'rgba(245, 158, 11, 0.25)' }}>
          <div style={{ fontSize: '11px', color: '#fbbf24', fontWeight: 600, textTransform: 'uppercase' }}>
            Active LLCs / BDOs
          </div>
          <div style={{ fontSize: '26px', fontWeight: 800, color: '#f59e0b', marginTop: '4px' }}>
            {metrics ? `${metrics.unique_llcs} / ${metrics.unique_bdos}` : '—'}
          </div>
          <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>
            LLCs · BDOs represented
          </div>
        </div>
      </div>

      {/* Table Container */}
      <div className="table-container">
        <div style={{ padding: 'var(--space-md) var(--space-lg)', borderBottom: '1px solid var(--border-secondary)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <span style={{ fontWeight: 700, fontSize: '14px', color: 'var(--text-primary)' }}>
              ✅ Submitted Work Orders ({filteredWorkOrders.length})
            </span>
            {(startDate || endDate) && (
              <span className="tag" style={{ background: 'rgba(16, 185, 129, 0.14)', color: '#10b981', fontSize: '11px' }}>
                📅 {dateRangeLabel}
              </span>
            )}
            {selectedStatus !== 'ALL' && (
              <span className="tag" style={{ background: 'rgba(99, 102, 241, 0.15)', color: 'var(--accent-primary-hover)', fontSize: '11px' }}>
                Status: {selectedStatus}
              </span>
            )}
          </div>

          <div style={{ minWidth: '240px', maxWidth: '360px', width: '100%' }}>
            <input
              type="text"
              className="form-input form-input-sm"
              placeholder="🔍 Search WO#, address, state, BDO, LLC..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
        </div>

        {loading ? (
          <div className="loading-spinner"><div className="spinner" /></div>
        ) : filteredWorkOrders.length === 0 ? (
          <div className="empty-state" style={{ padding: '48px 16px', textAlign: 'center' }}>
            <div style={{ fontSize: '32px', marginBottom: '8px' }}>📂</div>
            <h3>No submitted work orders match your filters</h3>
            <p style={{ color: 'var(--text-muted)' }}>Try widening the date range or clearing active status/entity filters.</p>
          </div>
        ) : (
          <>
            <div className="table-responsive">
              <table className="table-compact" style={{ minWidth: '1620px' }}>
                <thead>
                  <tr>
                    <SortableTh label="WO Number" columnKey="wo_number" sortKey={woSort.sortKey} sortDirection={woSort.sortDirection} onSort={woSort.handleSort} style={{ width: '8%' }} />
                    <SortableTh label="LLC & Client" columnKey="llc_client" sortKey={woSort.sortKey} sortDirection={woSort.sortDirection} onSort={woSort.handleSort} style={{ width: '10%' }} />
                    <SortableTh label="Work Type" columnKey="work_type" sortKey={woSort.sortKey} sortDirection={woSort.sortDirection} onSort={woSort.handleSort} style={{ width: '9%' }} />
                    <SortableTh label="Submitted Date" columnKey="submitted_date" sortKey={woSort.sortKey} sortDirection={woSort.sortDirection} onSort={woSort.handleSort} style={{ width: '8%' }} />
                    <SortableTh label="Date Created" columnKey="created_date" sortKey={woSort.sortKey} sortDirection={woSort.sortDirection} onSort={woSort.handleSort} style={{ width: '7%' }} />
                    <SortableTh label="RFO Date" columnKey="rfo_date" sortKey={woSort.sortKey} sortDirection={woSort.sortDirection} onSort={woSort.handleSort} style={{ width: '7%' }} />
                    <SortableTh label="Due Date" columnKey="due_date" sortKey={woSort.sortKey} sortDirection={woSort.sortDirection} onSort={woSort.handleSort} style={{ width: '7%' }} />
                    <SortableTh label="Address" columnKey="address" sortKey={woSort.sortKey} sortDirection={woSort.sortDirection} onSort={woSort.handleSort} style={{ width: '14%' }} />
                    <SortableTh label="State" columnKey="state" sortKey={woSort.sortKey} sortDirection={woSort.sortDirection} onSort={woSort.handleSort} style={{ width: '5%' }} />
                    <SortableTh label="Assigned BDO" columnKey="bdo_name" sortKey={woSort.sortKey} sortDirection={woSort.sortDirection} onSort={woSort.handleSort} style={{ width: '9%' }} />
                    <SortableTh label="Approval Amount" columnKey="invoice_amount" align="right" sortKey={woSort.sortKey} sortDirection={woSort.sortDirection} onSort={woSort.handleSort} style={{ width: '7%', textAlign: 'right' }} />
                    <SortableTh label="Status" columnKey="status" sortKey={woSort.sortKey} sortDirection={woSort.sortDirection} onSort={woSort.handleSort} style={{ width: '9%' }} />
                  </tr>
                </thead>
                <tbody>
                  {paginatedWorkOrders.map((wo) => (
                    <tr key={wo.id}>
                      <td>
                        <Link href={`/work-orders/${wo.id}`} className="wo-number">
                          {wo.wo_number}
                        </Link>
                      </td>
                      <td>
                        <div style={{ fontWeight: 600, fontSize: '12px', color: 'var(--text-primary)' }}>{wo.llc_name || '—'}</div>
                        <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{wo.client_name || '—'}</div>
                      </td>
                      <td>
                        <span className="work-type-badge" style={{ fontSize: '11px' }}>
                          {wo.work_type || 'Bid Request'}
                        </span>
                      </td>
                      <td
                        style={{ fontSize: '12px', fontWeight: 600, color: '#10b981', whiteSpace: 'nowrap' }}
                        title={wo.effective_submitted_at ? formatUtcMinus5DateTime(wo.effective_submitted_at, { shortTz: true }) : undefined}
                      >
                        {wo.submitted_date || '—'}
                      </td>
                      <td style={{ fontSize: '12px', color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
                        {formatDateOnly(wo.created_date || wo.created_at) || '—'}
                      </td>
                      <td style={{ fontSize: '12px', color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
                        {formatDateOnly(wo.rfo_date) || '—'}
                      </td>
                      <td style={{ fontSize: '12px', color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
                        {formatDateOnly(wo.due_date) || '—'}
                      </td>
                      <td style={{ whiteSpace: 'normal', minWidth: 0 }}>
                        <span style={{ fontSize: '12.5px', color: 'var(--text-primary)', lineHeight: 1.35 }}>
                          {wo.address || '—'}
                        </span>
                      </td>
                      <td>
                        {wo.state ? (
                          <span
                            className="tag"
                            style={{
                              fontSize: '11px',
                              fontWeight: 700,
                              background: 'var(--bg-tertiary)',
                              border: '1px solid var(--border-primary)',
                              color: 'var(--text-primary)',
                            }}
                          >
                            {wo.state}
                          </span>
                        ) : (
                          <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>—</span>
                        )}
                      </td>
                      <td>
                        <BdoBadge name={wo.bdo_name} />
                      </td>
                      <td style={{ textAlign: 'right', fontWeight: 600, color: wo.invoice_amount != null ? 'var(--success)' : 'inherit', whiteSpace: 'nowrap' }}>
                        {wo.invoice_amount != null
                          ? `$${Number(wo.invoice_amount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                          : '—'}
                      </td>
                      <td style={{ whiteSpace: 'normal', minWidth: 0 }}>
                        <span
                          className="status-badge"
                          data-status={wo.status}
                          title={wo.status}
                          style={{ fontSize: '11px', whiteSpace: 'normal', lineHeight: 1.3, maxWidth: '100%', alignItems: 'flex-start', textAlign: 'left', wordBreak: 'break-word' }}
                        >
                          {wo.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Pagination */}
            {filteredWorkOrders.length > 0 && (
              <div style={{ padding: '12px 20px', borderTop: '1px solid var(--border-secondary)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap' }}>
                  <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                    {pageSize === 0
                      ? `Showing 1–${filteredWorkOrders.length} of ${filteredWorkOrders.length} orders`
                      : `Showing ${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, filteredWorkOrders.length)} of ${filteredWorkOrders.length} orders`}
                  </div>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: 'var(--text-muted)' }}>
                    <span>Rows:</span>
                    <select
                      className="form-select form-select-sm"
                      aria-label="Rows per page"
                      value={pageSize}
                      onChange={(e) => {
                        setPageSize(Number(e.target.value));
                        setPage(1);
                      }}
                      style={{ width: 'auto', minWidth: '72px', fontSize: '12px', padding: '2px 8px', height: '28px', cursor: 'pointer' }}
                    >
                      {[25, 50, 100, 200, 500, 0].map((size) => (
                        <option key={size} value={size}>
                          {size === 0 ? 'All' : size}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                {pageSize !== 0 && totalPages > 1 && (
                  <div style={{ display: 'flex', gap: '6px' }}>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      disabled={page === 1}
                    >
                      Previous
                    </button>
                    <span style={{ fontSize: '12px', padding: '4px 8px', alignSelf: 'center' }}>
                      Page {page} of {totalPages}
                    </span>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                      disabled={page === totalPages}
                    >
                      Next
                    </button>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
