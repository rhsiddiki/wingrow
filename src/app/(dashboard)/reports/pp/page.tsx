'use client';

import { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import { useAuth } from '@/contexts/AuthContext';
import { useDepartment } from '@/contexts/DepartmentContext';
import * as XLSX from 'xlsx';
import { SortableTh } from '@/components/SortableTh';
import { useTableSort } from '@/lib/tableSort';
import { BdoBadge } from '@/components/BdoBadge';

interface PPMetrics {
  wos_in_ppw: number;
  wos_in_queue_pp: number;
  wos_in_queue_seasonal: number;
  wos_imported: number;
  wos_imported_seasonal: number;
  wos_made_rfo: number;
  wos_made_rfo_seasonal: number;
  late_wos: number;
  remaining_queue_pct: number;
  follow_up_count: number;
  crews_onboarded: number;
  approval_amount: number;
}

interface WorkOrder {
  id: number;
  wo_number: string;
  address: string;
  status: string;
  priority: string;
  work_type: string;
  invoice_amount: number | null;
  ppw: string | null;
  ppw_date: string | null;
  in_field_submitted: number;
  created_date: string;
  created_at: string;
  rfo_date: string | null;
  due_date: string | null;
  issue_type: string | null;
  cancellation_status?: string | null;
  client_name: string | null;
  llc_name: string | null;
  bdo_name: string | null;
  cro_name: string | null;
}

interface EventItem {
  id: number;
  wo_id: number;
  action: string;
  old_status: string | null;
  new_status: string | null;
  details: string | null;
  created_at: string;
  user_name: string | null;
  user_role: string | null;
  wo_number: string;
  address: string;
  work_type: string;
  invoice_amount: number | null;
}

export default function PPReportingPage() {
  const { user } = useAuth();
  const { activeDepartment } = useDepartment();
  const isPreservation = !activeDepartment || activeDepartment === 'PRESERVATION';

  const todayStr = useMemo(() => new Date().toISOString().split('T')[0], []);
  const [selectedDate, setSelectedDate] = useState<string>(todayStr);
  const [activeMetric, setActiveMetric] = useState<string>('all');
  const [selectedLlc, setSelectedLlc] = useState<string>('ALL');
  const [availableLlcs, setAvailableLlcs] = useState<{ id: number; name: string }[]>([]);
  const [llcName, setLlcName] = useState<string>('All LLCs');
  const [activeView, setActiveView] = useState<'work_orders' | 'events'>('work_orders');
  const [searchQuery, setSearchQuery] = useState('');

  const [loading, setLoading] = useState(true);
  const [metrics, setMetrics] = useState<PPMetrics | null>(null);
  const [workOrders, setWorkOrders] = useState<WorkOrder[]>([]);
  const [events, setEvents] = useState<EventItem[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(50);

  const isAllowedRole = useMemo(() => {
    if (!user) return false;
    const roleUpper = (user.role || '').toUpperCase();
    return ['SUPER_ADMIN', 'HOD', 'MANAGER', 'BDO_MANAGER'].includes(roleUpper);
  }, [user]);

  const fetchPPReport = async (date: string, metric: string, llc: string) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const dept = activeDepartment || 'PRESERVATION';
      const res = await fetch(`/api/reports/pp?date=${date}&metric=${metric}&department=${dept}&llc=${encodeURIComponent(llc)}`);
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || 'Failed to fetch P&P report');
      }
      const data = await res.json();
      setMetrics(data.metrics);
      setWorkOrders(data.work_orders || []);
      setEvents(data.events || []);
      if (Array.isArray(data.available_llcs)) {
        setAvailableLlcs(data.available_llcs);
      }
      setLlcName(data.llc_name || (llc === 'ALL' ? 'All LLCs' : llc));
      setPage(1);
    } catch (err: any) {
      console.error(err);
      setErrorMsg(err.message || 'Error loading report');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isAllowedRole) {
      fetchPPReport(selectedDate, activeMetric, selectedLlc);
    } else {
      setLoading(false);
    }
  }, [selectedDate, activeMetric, selectedLlc, isAllowedRole, activeDepartment]);

  const handlePrevDay = () => {
    const d = new Date(selectedDate);
    d.setDate(d.getDate() - 1);
    setSelectedDate(d.toISOString().split('T')[0]);
  };

  const handleNextDay = () => {
    const d = new Date(selectedDate);
    d.setDate(d.getDate() + 1);
    setSelectedDate(d.toISOString().split('T')[0]);
  };

  const handleToday = () => {
    setSelectedDate(todayStr);
  };

  const filteredWorkOrders = useMemo(() => {
    if (!searchQuery.trim()) return workOrders;
    const q = searchQuery.toLowerCase();
    return workOrders.filter(wo =>
      (wo.wo_number && wo.wo_number.toLowerCase().includes(q)) ||
      (wo.address && wo.address.toLowerCase().includes(q)) ||
      (wo.ppw && wo.ppw.toLowerCase().includes(q)) ||
      (wo.client_name && wo.client_name.toLowerCase().includes(q)) ||
      (wo.llc_name && wo.llc_name.toLowerCase().includes(q)) ||
      (wo.bdo_name && wo.bdo_name.toLowerCase().includes(q)) ||
      (wo.cro_name && wo.cro_name.toLowerCase().includes(q)) ||
      (wo.work_type && wo.work_type.toLowerCase().includes(q)) ||
      (wo.status && wo.status.toLowerCase().includes(q))
    );
  }, [workOrders, searchQuery]);

  const filteredEvents = useMemo(() => {
    if (!searchQuery.trim()) return events;
    const q = searchQuery.toLowerCase();
    return events.filter(ev =>
      (ev.wo_number && ev.wo_number.toLowerCase().includes(q)) ||
      (ev.action && ev.action.toLowerCase().includes(q)) ||
      (ev.details && ev.details.toLowerCase().includes(q)) ||
      (ev.user_name && ev.user_name.toLowerCase().includes(q)) ||
      (ev.address && ev.address.toLowerCase().includes(q))
    );
  }, [events, searchQuery]);

  const woSort = useTableSort(filteredWorkOrders, {
    extractors: {
      wo_number: (wo) => wo.wo_number,
      ppw: (wo) => wo.ppw || '',
      address: (wo) => wo.address,
      work_type: (wo) => wo.work_type || 'Bid Request',
      status: (wo) => wo.status,
      client_llc: (wo) => `${wo.client_name || ''} ${wo.llc_name || ''}`.trim(),
      bdo_name: (wo) => wo.bdo_name || '',
      invoice_amount: (wo) => (wo.invoice_amount != null ? Number(wo.invoice_amount) : null),
      due_date: (wo) => wo.due_date,
    },
  });

  useEffect(() => {
    setPage(1);
  }, [woSort.sortKey, woSort.sortDirection]);

  const eventSort = useTableSort(filteredEvents, {
    extractors: {
      created_at: (ev) => ev.created_at,
      wo_number: (ev) => ev.wo_number,
      action: (ev) => ev.action,
      transition: (ev) => `${ev.old_status || ''} ${ev.new_status || ''}`.trim(),
      user_name: (ev) => ev.user_name || 'System',
      details: (ev) => ev.details || '',
    },
  });

  const totalPages = Math.ceil(woSort.sortedItems.length / pageSize) || 1;
  useEffect(() => {
    if (page > totalPages) {
      setPage(totalPages);
    }
  }, [page, totalPages]);
  const paginatedWorkOrders = useMemo(() => {
    const start = (page - 1) * pageSize;
    return woSort.sortedItems.slice(start, start + pageSize);
  }, [woSort.sortedItems, page, pageSize]);

  // Exports
  const handleExportXlsx = () => {
    const wb = XLSX.utils.book_new();

    if (metrics) {
      const summaryRows = [
        { Metric: 'Reporting Date', Value: selectedDate },
        { Metric: 'LLC Entity', Value: llcName },
        { Metric: 'a. Work Orders in PPW', Value: metrics.wos_in_ppw },
        { Metric: 'b. Work Orders in Queue (P&P)', Value: metrics.wos_in_queue_pp },
        { Metric: 'c. Work Orders in Queue (Seasonal)', Value: metrics.wos_in_queue_seasonal },
        { Metric: 'd. Work Orders Imported', Value: metrics.wos_imported },
        { Metric: 'e. Work Orders Imported (Seasonal)', Value: metrics.wos_imported_seasonal },
        { Metric: 'f. Work Orders Made R.F.O', Value: metrics.wos_made_rfo },
        { Metric: 'g. Work Orders Made R.F.O (Seasonal)', Value: metrics.wos_made_rfo_seasonal },
        { Metric: 'h. Late W/O(s)', Value: metrics.late_wos },
        { Metric: 'i. Remaining WOs in Queue (%) (TETA WOs-)', Value: `${metrics.remaining_queue_pct}%` },
        { Metric: 'j. Follow Up', Value: metrics.follow_up_count },
        { Metric: 'k. Crews Onboarded', Value: metrics.crews_onboarded },
        { Metric: 'l. Approval Amount ($)', Value: metrics.approval_amount },
      ];
      const wsSum = XLSX.utils.json_to_sheet(summaryRows);
      wsSum['!cols'] = [{ wch: 42 }, { wch: 22 }];
      XLSX.utils.book_append_sheet(wb, wsSum, 'P&P Summary');
    }

    const woRows = filteredWorkOrders.map(wo => ({
      'WO Number': wo.wo_number,
      'Property Address': wo.address,
      'PPW': wo.ppw || '—',
      'Client': wo.client_name || '—',
      'LLC Entity': wo.llc_name || '—',
      'Work Type': wo.work_type || 'Bid Request',
      'Approval Amount ($)': wo.invoice_amount != null ? Number(wo.invoice_amount) : 0,
      'Status': wo.status,
      'Priority': wo.priority,
      'Assigned BDO': wo.bdo_name || 'Unassigned',
      'Assigned CRO': wo.cro_name || 'Unassigned',
      'Created Date': wo.created_date || wo.created_at,
      'RFO Date': wo.rfo_date || '—',
      'Due Date': wo.due_date || '—',
    }));
    const wsWo = XLSX.utils.json_to_sheet(woRows);
    XLSX.utils.book_append_sheet(wb, wsWo, 'Work Orders');

    const evRows = filteredEvents.map(ev => ({
      'Timestamp': ev.created_at,
      'WO Number': ev.wo_number,
      'Property Address': ev.address,
      'Action': ev.action,
      'Old Status': ev.old_status || '—',
      'New Status': ev.new_status || '—',
      'User': ev.user_name ? `${ev.user_name} (${ev.user_role || 'Staff'})` : 'System',
      'Details': ev.details || '—',
    }));
    const wsEv = XLSX.utils.json_to_sheet(evRows);
    XLSX.utils.book_append_sheet(wb, wsEv, 'Daily Event Log');

    const safeLlc = selectedLlc === 'ALL' ? 'All_LLCs' : llcName.replace(/[^a-zA-Z0-9]/g, '_');
    XLSX.writeFile(wb, `PP_Reporting_${safeLlc}_${selectedDate}.xlsx`);
  };

  const handleExportCsv = () => {
    const safeLlc = selectedLlc === 'ALL' ? '' : `${llcName.replace(/[^a-zA-Z0-9]/g, '_')}_`;
    if (activeView === 'events') {
      const headers = ['Timestamp', 'WO Number', 'Action', 'Old Status', 'New Status', 'User', 'Details'];
      const rows = filteredEvents.map(ev => [
        ev.created_at,
        ev.wo_number,
        `"${(ev.action || '').replace(/"/g, '""')}"`,
        ev.old_status || '',
        ev.new_status || '',
        `"${(ev.user_name || 'System').replace(/"/g, '""')}"`,
        `"${(ev.details || '').replace(/"/g, '""')}"`,
      ]);
      const csv = [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `PP_Events_${safeLlc}${selectedDate}.csv`;
      a.click();
    } else {
      const headers = ['WO Number', 'Address', 'PPW', 'Client', 'LLC', 'Work Type', 'Approval Amount', 'Status', 'Priority', 'Assigned BDO', 'Assigned CRO', 'RFO Date', 'Due Date'];
      const rows = filteredWorkOrders.map(wo => [
        wo.wo_number,
        `"${(wo.address || '').replace(/"/g, '""')}"`,
        `"${(wo.ppw || '').replace(/"/g, '""')}"`,
        `"${(wo.client_name || '').replace(/"/g, '""')}"`,
        `"${(wo.llc_name || '').replace(/"/g, '""')}"`,
        wo.work_type || 'Bid Request',
        wo.invoice_amount != null ? Number(wo.invoice_amount).toFixed(2) : '0.00',
        wo.status,
        wo.priority,
        `"${(wo.bdo_name || 'Unassigned').replace(/"/g, '""')}"`,
        `"${(wo.cro_name || 'Unassigned').replace(/"/g, '""')}"`,
        wo.rfo_date || '',
        wo.due_date || '',
      ]);
      const csv = [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `PP_Work_Orders_${safeLlc}${selectedDate}.csv`;
      a.click();
    }
  };

  const formattedDateHeader = useMemo(() => {
    try {
      const [year, month, day] = selectedDate.split('-').map(Number);
      const d = new Date(year, month - 1, day);
      return d.toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
    } catch {
      return selectedDate;
    }
  }, [selectedDate]);

  if (!isAllowedRole) {
    return (
      <div className="page-container">
        <div className="card" style={{ padding: '32px', textAlign: 'center', maxWidth: '600px', margin: '40px auto' }}>
          <div style={{ fontSize: '48px', marginBottom: '16px' }}>🔒</div>
          <h2 style={{ marginBottom: '8px' }}>Restricted Access</h2>
          <p style={{ color: 'var(--text-muted)', marginBottom: '24px' }}>
            P&P Reporting is strictly restricted to HOD, Manager, and BDO Manager.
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
      {/* Page Header */}
      <div className="page-header no-print">
        <div className="page-header-row" style={{ alignItems: 'flex-start' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
              <span className="tag" style={{ background: 'rgba(99, 102, 241, 0.15)', color: 'var(--accent-primary-hover)' }}>
                Preservation & Property (P&P)
              </span>
              <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Daily Operational Matrix</span>
            </div>
            <h1 className="page-title">P&P Daily Reporting</h1>
            <p className="page-subtitle">
              Daily property preservation pipeline, queue health, seasonal order tracking, and field crew metrics for {formattedDateHeader}
              {selectedLlc !== 'ALL' && (
                <> • Scoped to LLC: <strong style={{ color: 'var(--accent-primary-hover)' }}>{llcName}</strong></>
              )}
            </p>
          </div>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <Link href="/reports/daily" className="btn btn-secondary" style={{ textDecoration: 'none' }}>
              📅 Daily Reporting
            </Link>
            <Link href="/reports" className="btn btn-secondary" style={{ textDecoration: 'none' }}>
              📊 Standard Reports
            </Link>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={handleExportXlsx}
              disabled={loading}
              title="Download Microsoft Excel report"
            >
              📊 Export XLSX
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={handleExportCsv}
              disabled={loading}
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

      {/* Date & LLC Filter Navigation Bar */}
      <div className="card no-print" style={{ padding: '14px 20px', marginBottom: 'var(--space-lg)' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '14px' }}>
          {/* Left: Date Navigation */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <span style={{ fontWeight: 600, fontSize: '13px', color: 'var(--text-secondary)' }}>📅 Date:</span>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={handlePrevDay}
              title="Previous Day"
              style={{ fontSize: '12px' }}
            >
              ◀ Previous
            </button>
            <input
              type="date"
              className="form-input form-input-sm"
              value={selectedDate}
              onChange={e => setSelectedDate(e.target.value)}
              style={{ width: '150px', fontWeight: 600 }}
            />
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={handleNextDay}
              disabled={selectedDate >= todayStr}
              title="Next Day"
              style={{ fontSize: '12px' }}
            >
              Next ▶
            </button>
            {selectedDate !== todayStr && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={handleToday}
                style={{ fontSize: '11px', padding: '4px 8px' }}
              >
                Go to Today
              </button>
            )}
          </div>

          {/* Middle: LLC Filter Dropdown */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <span style={{ fontWeight: 600, fontSize: '13px', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '4px' }}>
              🏢 Filter LLC:
            </span>
            <select
              className="form-select form-select-sm"
              value={selectedLlc}
              onChange={e => setSelectedLlc(e.target.value)}
              style={{
                minWidth: '170px',
                fontWeight: 600,
                fontSize: '12px',
                background: selectedLlc !== 'ALL' ? 'rgba(99, 102, 241, 0.1)' : 'var(--bg-input)',
                borderColor: selectedLlc !== 'ALL' ? 'var(--accent-primary)' : 'var(--border-secondary)',
                color: selectedLlc !== 'ALL' ? 'var(--accent-primary-hover)' : 'inherit',
              }}
            >
              <option value="ALL">🏢 All LLCs ({availableLlcs.length})</option>
              <option value="UNASSIGNED">Unassigned LLC</option>
              {availableLlcs.map(llc => (
                <option key={llc.id} value={String(llc.id)}>
                  {llc.name}
                </option>
              ))}
            </select>
            {selectedLlc !== 'ALL' && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setSelectedLlc('ALL')}
                title="Reset LLC filter"
                style={{ fontSize: '11px', padding: '3px 8px', color: 'var(--accent-primary-hover)' }}
              >
                ✕ Reset
              </button>
            )}
          </div>

          {/* Right: Date Header & Active Tags */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)' }}>
              {formattedDateHeader}
            </span>
            {selectedDate === todayStr && (
              <span className="tag" style={{ background: 'rgba(16, 185, 129, 0.15)', color: '#10b981', fontSize: '11px' }}>
                ● Current Day Live
              </span>
            )}
            {selectedLlc !== 'ALL' && (
              <span className="tag" style={{ background: 'rgba(99, 102, 241, 0.15)', color: 'var(--accent-primary-hover)', fontSize: '11px' }}>
                🏢 {llcName}
              </span>
            )}
          </div>
        </div>
      </div>

      {errorMsg && (
        <div className="card" style={{ padding: '16px', background: 'rgba(239, 68, 68, 0.1)', borderColor: 'var(--error)', color: 'var(--error)', marginBottom: 'var(--space-lg)' }}>
          ⚠️ {errorMsg}
        </div>
      )}

      {/* 12 P&P Metrics Grid */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
          gap: '12px',
          marginBottom: 'var(--space-xl)',
        }}
      >
        {/* a. Work Orders in PPW */}
        <div
          className="card"
          onClick={() => setActiveMetric(activeMetric === 'ppw' ? 'all' : 'ppw')}
          style={{
            padding: '14px',
            textAlign: 'center',
            cursor: 'pointer',
            borderColor: activeMetric === 'ppw' ? 'var(--accent-primary)' : 'rgba(99, 102, 241, 0.2)',
            background: activeMetric === 'ppw' ? 'rgba(99, 102, 241, 0.1)' : 'var(--bg-card)',
            transition: 'all 0.15s ease',
          }}
        >
          <div style={{ fontSize: '11px', color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase' }}>
            a. WOs in PPW
          </div>
          <div style={{ fontSize: '24px', fontWeight: 800, color: 'var(--accent-primary)', marginTop: '4px' }}>
            {metrics ? metrics.wos_in_ppw : '—'}
          </div>
          <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginTop: '2px' }}>Active PPW Assigned</div>
        </div>

        {/* b. Work Orders in Queue (P&P) */}
        <div
          className="card"
          onClick={() => setActiveMetric(activeMetric === 'queue_pp' ? 'all' : 'queue_pp')}
          style={{
            padding: '14px',
            textAlign: 'center',
            cursor: 'pointer',
            borderColor: activeMetric === 'queue_pp' ? '#3b82f6' : 'rgba(59, 130, 246, 0.2)',
            background: activeMetric === 'queue_pp' ? 'rgba(59, 130, 246, 0.1)' : 'var(--bg-card)',
            transition: 'all 0.15s ease',
          }}
        >
          <div style={{ fontSize: '11px', color: '#60a5fa', fontWeight: 600, textTransform: 'uppercase' }}>
            b. Queue (P&P)
          </div>
          <div style={{ fontSize: '24px', fontWeight: 800, color: '#3b82f6', marginTop: '4px' }}>
            {metrics ? metrics.wos_in_queue_pp : '—'}
          </div>
          <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginTop: '2px' }}>Standard Queue</div>
        </div>

        {/* c. Work Orders in Queue (Seasonal) */}
        <div
          className="card"
          onClick={() => setActiveMetric(activeMetric === 'queue_seasonal' ? 'all' : 'queue_seasonal')}
          style={{
            padding: '14px',
            textAlign: 'center',
            cursor: 'pointer',
            borderColor: activeMetric === 'queue_seasonal' ? '#14b8a6' : 'rgba(20, 184, 166, 0.2)',
            background: activeMetric === 'queue_seasonal' ? 'rgba(20, 184, 166, 0.1)' : 'var(--bg-card)',
            transition: 'all 0.15s ease',
          }}
        >
          <div style={{ fontSize: '11px', color: '#2dd4bf', fontWeight: 600, textTransform: 'uppercase' }}>
            c. Queue (Seasonal)
          </div>
          <div style={{ fontSize: '24px', fontWeight: 800, color: '#14b8a6', marginTop: '4px' }}>
            {metrics ? metrics.wos_in_queue_seasonal : '—'}
          </div>
          <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginTop: '2px' }}>Grass Cut & Snow Removal</div>
        </div>

        {/* d. Work Orders Imported */}
        <div
          className="card"
          onClick={() => setActiveMetric(activeMetric === 'imported' ? 'all' : 'imported')}
          style={{
            padding: '14px',
            textAlign: 'center',
            cursor: 'pointer',
            borderColor: activeMetric === 'imported' ? '#8b5cf6' : 'rgba(139, 92, 246, 0.2)',
            background: activeMetric === 'imported' ? 'rgba(139, 92, 246, 0.1)' : 'var(--bg-card)',
            transition: 'all 0.15s ease',
          }}
        >
          <div style={{ fontSize: '11px', color: '#a78bfa', fontWeight: 600, textTransform: 'uppercase' }}>
            d. WOs Imported
          </div>
          <div style={{ fontSize: '24px', fontWeight: 800, color: '#8b5cf6', marginTop: '4px' }}>
            {metrics ? metrics.wos_imported : '—'}
          </div>
          <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginTop: '2px' }}>Imported Today</div>
        </div>

        {/* e. Work Orders Imported (Seasonal) */}
        <div
          className="card"
          onClick={() => setActiveMetric(activeMetric === 'imported_seasonal' ? 'all' : 'imported_seasonal')}
          style={{
            padding: '14px',
            textAlign: 'center',
            cursor: 'pointer',
            borderColor: activeMetric === 'imported_seasonal' ? '#ec4899' : 'rgba(236, 72, 153, 0.2)',
            background: activeMetric === 'imported_seasonal' ? 'rgba(236, 72, 153, 0.1)' : 'var(--bg-card)',
            transition: 'all 0.15s ease',
          }}
        >
          <div style={{ fontSize: '11px', color: '#f472b6', fontWeight: 600, textTransform: 'uppercase' }}>
            e. Imported (Seasonal)
          </div>
          <div style={{ fontSize: '24px', fontWeight: 800, color: '#ec4899', marginTop: '4px' }}>
            {metrics ? metrics.wos_imported_seasonal : '—'}
          </div>
          <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginTop: '2px' }}>Grass Cut & Snow</div>
        </div>

        {/* f. Work Orders Made R.F.O */}
        <div
          className="card"
          onClick={() => setActiveMetric(activeMetric === 'rfo' ? 'all' : 'rfo')}
          style={{
            padding: '14px',
            textAlign: 'center',
            cursor: 'pointer',
            borderColor: activeMetric === 'rfo' ? '#10b981' : 'rgba(16, 185, 129, 0.2)',
            background: activeMetric === 'rfo' ? 'rgba(16, 185, 129, 0.1)' : 'var(--bg-card)',
            transition: 'all 0.15s ease',
          }}
        >
          <div style={{ fontSize: '11px', color: '#34d399', fontWeight: 600, textTransform: 'uppercase' }}>
            f. Made R.F.O
          </div>
          <div style={{ fontSize: '24px', fontWeight: 800, color: '#10b981', marginTop: '4px' }}>
            {metrics ? metrics.wos_made_rfo : '—'}
          </div>
          <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginTop: '2px' }}>Made RFO on Date</div>
        </div>

        {/* g. Work Orders Made R.F.O (Seasonal) */}
        <div
          className="card"
          onClick={() => setActiveMetric(activeMetric === 'rfo_seasonal' ? 'all' : 'rfo_seasonal')}
          style={{
            padding: '14px',
            textAlign: 'center',
            cursor: 'pointer',
            borderColor: activeMetric === 'rfo_seasonal' ? '#059669' : 'rgba(5, 150, 105, 0.2)',
            background: activeMetric === 'rfo_seasonal' ? 'rgba(5, 150, 105, 0.1)' : 'var(--bg-card)',
            transition: 'all 0.15s ease',
          }}
        >
          <div style={{ fontSize: '11px', color: '#10b981', fontWeight: 600, textTransform: 'uppercase' }}>
            g. R.F.O (Seasonal)
          </div>
          <div style={{ fontSize: '24px', fontWeight: 800, color: '#059669', marginTop: '4px' }}>
            {metrics ? metrics.wos_made_rfo_seasonal : '—'}
          </div>
          <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginTop: '2px' }}>Grass Cut & Snow</div>
        </div>

        {/* h. Late W/O(s) */}
        <div
          className="card"
          onClick={() => setActiveMetric(activeMetric === 'late' ? 'all' : 'late')}
          style={{
            padding: '14px',
            textAlign: 'center',
            cursor: 'pointer',
            borderColor: activeMetric === 'late' ? '#ef4444' : 'rgba(239, 68, 68, 0.2)',
            background: activeMetric === 'late' ? 'rgba(239, 68, 68, 0.1)' : 'var(--bg-card)',
            transition: 'all 0.15s ease',
          }}
        >
          <div style={{ fontSize: '11px', color: '#f87171', fontWeight: 600, textTransform: 'uppercase' }}>
            h. Late W/O(s)
          </div>
          <div style={{ fontSize: '24px', fontWeight: 800, color: '#ef4444', marginTop: '4px' }}>
            {metrics ? metrics.late_wos : '—'}
          </div>
          <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginTop: '2px' }}>Past Due Date</div>
        </div>

        {/* i. Remaining WOs in Queue (%) (TETA WOs-) */}
        <div
          className="card"
          style={{
            padding: '14px',
            textAlign: 'center',
            borderColor: 'rgba(245, 158, 11, 0.2)',
            background: 'var(--bg-card)',
          }}
        >
          <div style={{ fontSize: '11px', color: '#fbbf24', fontWeight: 600, textTransform: 'uppercase' }}>
            i. Remaining Queue %
          </div>
          <div style={{ fontSize: '24px', fontWeight: 800, color: '#f59e0b', marginTop: '4px' }}>
            {metrics ? `${metrics.remaining_queue_pct}%` : '—'}
          </div>
          <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginTop: '2px' }}>TETA WOs- Load</div>
        </div>

        {/* j. Follow Up */}
        <div
          className="card"
          onClick={() => setActiveMetric(activeMetric === 'followup' ? 'all' : 'followup')}
          style={{
            padding: '14px',
            textAlign: 'center',
            cursor: 'pointer',
            borderColor: activeMetric === 'followup' ? '#f97316' : 'rgba(249, 115, 22, 0.2)',
            background: activeMetric === 'followup' ? 'rgba(249, 115, 22, 0.1)' : 'var(--bg-card)',
            transition: 'all 0.15s ease',
          }}
        >
          <div style={{ fontSize: '11px', color: '#fb923c', fontWeight: 600, textTransform: 'uppercase' }}>
            j. Follow Up
          </div>
          <div style={{ fontSize: '24px', fontWeight: 800, color: '#f97316', marginTop: '4px' }}>
            {metrics ? metrics.follow_up_count : '—'}
          </div>
          <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginTop: '2px' }}>Saved & Follow Up</div>
        </div>

        {/* k. Crews Onboarded */}
        <div
          className="card"
          style={{
            padding: '14px',
            textAlign: 'center',
            borderColor: 'rgba(99, 102, 241, 0.2)',
            background: 'var(--bg-card)',
          }}
        >
          <div style={{ fontSize: '11px', color: 'var(--accent-primary-hover)', fontWeight: 600, textTransform: 'uppercase' }}>
            k. Crews Onboarded
          </div>
          <div style={{ fontSize: '24px', fontWeight: 800, color: 'var(--accent-primary)', marginTop: '4px' }}>
            {metrics ? metrics.crews_onboarded : '—'}
          </div>
          <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginTop: '2px' }}>Active Teams / Crews</div>
        </div>

        {/* l. Approval Amount */}
        <div
          className="card"
          style={{
            padding: '14px',
            textAlign: 'center',
            borderColor: 'rgba(16, 185, 129, 0.3)',
            background: 'var(--bg-card)',
          }}
        >
          <div style={{ fontSize: '11px', color: '#34d399', fontWeight: 600, textTransform: 'uppercase' }}>
            l. Approval Amount
          </div>
          <div style={{ fontSize: '22px', fontWeight: 800, color: '#10b981', marginTop: '4px' }}>
            ${Number(metrics ? metrics.approval_amount : 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
          <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginTop: '2px' }}>Daily Value Volume</div>
        </div>
      </div>

      {/* Main View Container */}
      <div className="table-container">
        {/* Controls Toolbar */}
        <div style={{ padding: 'var(--space-md) var(--space-lg)', borderBottom: '1px solid var(--border-secondary)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
            <button
              type="button"
              className={`filter-chip ${activeView === 'work_orders' ? 'active' : ''}`}
              onClick={() => setActiveView('work_orders')}
              style={{ fontSize: '13px' }}
            >
              📋 P&P Work Orders ({filteredWorkOrders.length})
            </button>
            <button
              type="button"
              className={`filter-chip ${activeView === 'events' ? 'active' : ''}`}
              onClick={() => setActiveView('events')}
              style={{ fontSize: '13px' }}
            >
              ⏱️ Daily Event Audit Log ({filteredEvents.length})
            </button>
            {activeMetric !== 'all' && (
              <span className="tag" style={{ background: 'rgba(99, 102, 241, 0.15)', color: 'var(--accent-primary-hover)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                Metric: <strong>{activeMetric.replace('_', ' ')}</strong>
                <button
                  type="button"
                  onClick={() => setActiveMetric('all')}
                  style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', padding: 0 }}
                  title="Clear metric filter"
                >
                  ✕
                </button>
              </span>
            )}
            {selectedLlc !== 'ALL' && (
              <span className="tag" style={{ background: 'rgba(16, 185, 129, 0.15)', color: '#10b981', display: 'flex', alignItems: 'center', gap: '6px' }}>
                LLC: <strong>{llcName}</strong>
                <button
                  type="button"
                  onClick={() => setSelectedLlc('ALL')}
                  style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', padding: 0 }}
                  title="Clear LLC filter"
                >
                  ✕
                </button>
              </span>
            )}
          </div>

          <div style={{ minWidth: '240px', maxWidth: '360px', width: '100%' }}>
            <input
              type="text"
              className="form-input form-input-sm"
              placeholder={activeView === 'events' ? "🔍 Search events, actions, or WO#..." : "🔍 Search work orders, PPW, address..."}
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
            />
          </div>
        </div>

        {/* Content View */}
        {loading ? (
          <div className="loading-spinner"><div className="spinner" /></div>
        ) : activeView === 'work_orders' ? (
          filteredWorkOrders.length === 0 ? (
            <div className="empty-state" style={{ padding: '48px 16px', textAlign: 'center' }}>
              <div style={{ fontSize: '32px', marginBottom: '8px' }}>📂</div>
              <h3>No work orders found for {selectedDate}{selectedLlc !== 'ALL' ? ` under ${llcName}` : ''}</h3>
              <p style={{ color: 'var(--text-muted)' }}>Try selecting a different date, changing the LLC filter, or clearing the metric filter.</p>
            </div>
          ) : (
            <>
              <div className="table-responsive">
                <table className="table-compact" style={{ minWidth: '1460px' }}>
                  <thead>
                    <tr>
                      <SortableTh label="WO Number" columnKey="wo_number" sortKey={woSort.sortKey} sortDirection={woSort.sortDirection} onSort={woSort.handleSort} style={{ width: '10%' }} />
                      <SortableTh label="PPW" columnKey="ppw" sortKey={woSort.sortKey} sortDirection={woSort.sortDirection} onSort={woSort.handleSort} style={{ width: '8%' }} />
                      <SortableTh label="Property Address" columnKey="address" sortKey={woSort.sortKey} sortDirection={woSort.sortDirection} onSort={woSort.handleSort} style={{ width: '18%' }} />
                      <SortableTh label="Work Type" columnKey="work_type" sortKey={woSort.sortKey} sortDirection={woSort.sortDirection} onSort={woSort.handleSort} style={{ width: '10%' }} />
                      <SortableTh label="Status" columnKey="status" sortKey={woSort.sortKey} sortDirection={woSort.sortDirection} onSort={woSort.handleSort} style={{ width: '12%' }} />
                      <SortableTh label="Client / LLC" columnKey="client_llc" sortKey={woSort.sortKey} sortDirection={woSort.sortDirection} onSort={woSort.handleSort} style={{ width: '10%' }} />
                      <SortableTh label="Assigned BDO" columnKey="bdo_name" sortKey={woSort.sortKey} sortDirection={woSort.sortDirection} onSort={woSort.handleSort} style={{ width: '10%' }} />
                      <SortableTh label="Approval Amount" columnKey="invoice_amount" align="right" sortKey={woSort.sortKey} sortDirection={woSort.sortDirection} onSort={woSort.handleSort} style={{ width: '13%', textAlign: 'right' }} />
                      <SortableTh label="Due Date" columnKey="due_date" sortKey={woSort.sortKey} sortDirection={woSort.sortDirection} onSort={woSort.handleSort} style={{ width: '9%' }} />
                    </tr>
                  </thead>
                  <tbody>
                    {paginatedWorkOrders.map(wo => (
                      <tr key={wo.id}>
                        <td>
                          <Link href={`/work-orders/${wo.id}`} className="wo-number">
                            {wo.wo_number}
                          </Link>
                          {wo.in_field_submitted === 1 && (
                            <span className="badge-in-field-submitted" style={{ display: 'inline-block', fontSize: '9px', marginLeft: '4px' }}>
                              📍 In-Field
                            </span>
                          )}
                        </td>
                        <td>
                          <span style={{ fontSize: '12px', fontWeight: 600, color: wo.ppw ? 'var(--text-primary)' : 'var(--text-muted)' }}>
                            {wo.ppw || '—'}
                          </span>
                        </td>
                        <td>
                          <span style={{ fontSize: '13px', color: 'var(--text-primary)' }}>{wo.address}</span>
                        </td>
                        <td>
                          <span className="work-type-badge" style={{ fontSize: '11px' }}>
                            {wo.work_type || 'Bid Request'}
                          </span>
                        </td>
                        <td>
                          <span className="status-badge" data-status={wo.status} style={{ fontSize: '11px' }}>
                            {wo.status}
                          </span>
                          {wo.issue_type && (
                            <span className="tag" style={{ background: 'rgba(239, 68, 68, 0.15)', color: '#ef4444', fontSize: '10px', marginLeft: '4px' }}>
                              {wo.issue_type}
                            </span>
                          )}
                        </td>
                        <td>
                          <div style={{ fontWeight: 600, fontSize: '12px' }}>{wo.client_name || '—'}</div>
                          <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{wo.llc_name || '—'}</div>
                        </td>
                        <td>
                          {isPreservation ? (
                            <BdoBadge name={wo.bdo_name} />
                          ) : (
                            <span style={{ fontSize: '12px', color: wo.bdo_name ? 'var(--text-primary)' : 'var(--text-muted)' }}>
                              {wo.bdo_name ? `👤 ${wo.bdo_name}` : 'Unassigned'}
                            </span>
                          )}
                        </td>
                        <td style={{ textAlign: 'right', fontWeight: 600, color: wo.invoice_amount != null ? 'var(--success)' : 'inherit' }}>
                          {wo.invoice_amount != null ? `$${Number(wo.invoice_amount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '—'}
                        </td>
                        <td>
                          <div style={{ fontSize: '11px', color: wo.due_date && wo.due_date < todayStr ? 'var(--error)' : 'var(--text-muted)' }}>
                            {wo.due_date || '—'}
                          </div>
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
                      Showing {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, filteredWorkOrders.length)} of {filteredWorkOrders.length} orders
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
                        style={{ width: 'auto', minWidth: '64px', fontSize: '12px', padding: '2px 8px', height: '28px', cursor: 'pointer' }}
                      >
                        {[10, 25, 50, 100, 200].map((size) => (
                          <option key={size} value={size}>
                            {size}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  {totalPages > 1 && (
                    <div style={{ display: 'flex', gap: '6px' }}>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => setPage(p => Math.max(1, p - 1))}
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
                        onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                        disabled={page === totalPages}
                      >
                        Next
                      </button>
                    </div>
                  )}
                </div>
              )}
            </>
          )
        ) : (
          /* Events Audit Log */
          filteredEvents.length === 0 ? (
            <div className="empty-state" style={{ padding: '48px 16px', textAlign: 'center' }}>
              <div style={{ fontSize: '32px', marginBottom: '8px' }}>⏱️</div>
              <h3>No events recorded on {selectedDate}</h3>
              <p style={{ color: 'var(--text-muted)' }}>Every state transition and audit note will appear here automatically.</p>
            </div>
          ) : (
            <div className="table-responsive">
              <table className="table-compact" style={{ minWidth: '1080px' }}>
                <thead>
                  <tr>
                    <SortableTh label="Timestamp" columnKey="created_at" sortKey={eventSort.sortKey} sortDirection={eventSort.sortDirection} onSort={eventSort.handleSort} style={{ width: '14%' }} />
                    <SortableTh label="WO Number" columnKey="wo_number" sortKey={eventSort.sortKey} sortDirection={eventSort.sortDirection} onSort={eventSort.handleSort} style={{ width: '13%' }} />
                    <SortableTh label="Action" columnKey="action" sortKey={eventSort.sortKey} sortDirection={eventSort.sortDirection} onSort={eventSort.handleSort} style={{ width: '16%' }} />
                    <SortableTh label="State Transition" columnKey="transition" sortKey={eventSort.sortKey} sortDirection={eventSort.sortDirection} onSort={eventSort.handleSort} style={{ width: '16%' }} />
                    <SortableTh label="User / Role" columnKey="user_name" sortKey={eventSort.sortKey} sortDirection={eventSort.sortDirection} onSort={eventSort.handleSort} style={{ width: '14%' }} />
                    <SortableTh label="Event Details" columnKey="details" sortKey={eventSort.sortKey} sortDirection={eventSort.sortDirection} onSort={eventSort.handleSort} style={{ width: '27%' }} />
                  </tr>
                </thead>
                <tbody>
                  {eventSort.sortedItems.map(ev => (
                    <tr key={ev.id}>
                      <td style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                        {ev.created_at}
                      </td>
                      <td>
                        <Link href={`/work-orders/${ev.wo_id}`} className="wo-number">
                          {ev.wo_number}
                        </Link>
                      </td>
                      <td style={{ fontWeight: 600, fontSize: '12px' }}>
                        {ev.action}
                      </td>
                      <td>
                        {ev.old_status && ev.new_status ? (
                          <div style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '11px' }}>
                            <span className="status-badge" data-status={ev.old_status}>{ev.old_status}</span>
                            <span>➔</span>
                            <span className="status-badge" data-status={ev.new_status}>{ev.new_status}</span>
                          </div>
                        ) : ev.new_status ? (
                          <span className="status-badge" data-status={ev.new_status} style={{ fontSize: '11px' }}>{ev.new_status}</span>
                        ) : '—'}
                      </td>
                      <td>
                        {ev.user_name ? (
                          <div>
                            <div style={{ fontWeight: 600, fontSize: '12px' }}>👤 {ev.user_name}</div>
                            <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>{ev.user_role}</div>
                          </div>
                        ) : (
                          <span style={{ color: 'var(--text-muted)', fontSize: '12px' }}>🤖 System</span>
                        )}
                      </td>
                      <td style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                        {ev.details || '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        )}
      </div>
    </div>
  );
}
