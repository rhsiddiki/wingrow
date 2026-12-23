'use client';

import { useState, useEffect, useCallback } from 'react';
import { useAuth, isAdmin } from '@/contexts/AuthContext';
import { useDepartment } from '@/contexts/DepartmentContext';
import Link from 'next/link';
import AddressHistoryModal from '@/components/AddressHistoryModal';
import { BdoBadge } from '@/components/BdoBadge';
import * as XLSX from 'xlsx';
import Pagination, { usePagination } from '@/components/Pagination';
import LlcDocumentsModal from '@/components/LlcDocumentsModal';
import LlcTimeLineCharts, { TimeSeriesRow } from '@/components/LlcTimeLineCharts';
import { formatUtcMinus5Date, formatUtcMinus5DateTime, getUtcMinus5DateStr } from '@/lib/timezone';
import { SortableTh } from '@/components/SortableTh';
import { useTableSort, useMultiTableSort } from '@/lib/tableSort';

type ReportSummary = {
  total_work_orders: number;
  completed_count: number;
  active_count: number;
  pending_rfo_count: number;
  urgent_count: number;
  overdue_count: number;
  in_field_count: number;
  total_invoice_amount: number;
  total_expense_amount?: number;
  total_profit_amount?: number;
  avg_invoice_amount: number | null;
  bid_request_count: number;
  bid_approval_count: number;
};

type StatusRow = {
  status: string;
  count: number;
  total_amount: number;
};

type WorkTypeRow = {
  work_type: string;
  count: number;
  total_amount: number;
  avg_amount: number | null;
};

type BdoRow = {
  bdo_id: number;
  bdo_name: string;
  bdo_email: string;
  assigned_count: number;
  completed_count: number;
  in_progress_count: number;
  follow_up_count: number;
  rtv_count: number;
  in_field_count: number;
  total_invoice: number;
};

type LlcRow = {
  llc_id: number;
  llc_name: string;
  total_wos: number;
  completed_count: number;
  pending_rfo_count: number;
  in_field_count: number;
  total_invoice: number;
  total_expense?: number;
  total_profit?: number;
  document_count?: number;
};

type ClientRow = {
  client_id: number;
  client_name: string;
  total_wos: number;
  completed_count: number;
  total_invoice: number;
};

type PropertyRow = {
  address: string;
  wo_count: number;
  total_invoice: number;
  wo_numbers: string;
  clients_list: string;
  llcs_list: string;
  latest_activity: string;
  in_field_count: number;
};

type ReportWo = {
  id: number;
  wo_number: string;
  address: string;
  priority: string;
  status: string;
  work_type?: string;
  invoice_amount?: number | null;
  in_field_submitted?: number;
  rfo_date?: string;
  due_date?: string;
  created_at: string;
  updated_at: string;
  client_name?: string;
  llc_name?: string;
  bdo_name?: string;
  cro_name?: string;
};

type OptionItem = { id: number; name: string };

const REPORT_TABS = [
  { id: 'executive', label: '📊 Executive Summary', desc: 'High-level operational KPIs, completion rates, and status distribution' },
  { id: 'properties', label: '🏠 Property & Address History', desc: 'Repeated work orders, property histories, and address-based invoices' },
  { id: 'bdo', label: '👥 BDO Performance', desc: 'Workload, completion speed, RTV rate, and active orders per BDO' },
  { id: 'llc', label: '🏛️ LLC Pipeline', desc: 'Work order distribution, pipeline volume, and financials by LLC entity' },
  { id: 'financial', label: '💵 Financial & Approvals', desc: 'Work types (Bid Requests vs Approvals), approval totals, and averages' },
  { id: 'custom', label: '⚙️ Custom Report', desc: 'Build customized queries with custom filters and column views' },
];

export default function ReportsPage() {
  const { user } = useAuth();
  const { activeDepartment } = useDepartment();
  const isPreservation = !activeDepartment || activeDepartment === 'PRESERVATION' || activeDepartment === 'ALL';

  const [activeTab, setActiveTab] = useState('executive');
  const [loading, setLoading] = useState(true);

  // Filter States
  const [datePreset, setDatePreset] = useState('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [llcFilter, setLlcFilter] = useState('all');
  const [clientFilter, setClientFilter] = useState('all');
  const [workTypeFilter, setWorkTypeFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [bdoFilter, setBdoFilter] = useState('all');
  const [croFilter, setCroFilter] = useState('all');
  const [addressSearch, setAddressSearch] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('all');

  // Filter Options
  const [llcs, setLlcs] = useState<OptionItem[]>([]);
  const [clients, setClients] = useState<OptionItem[]>([]);
  const [bdos, setBdos] = useState<OptionItem[]>([]);
  const [cros, setCros] = useState<OptionItem[]>([]);

  // Report Data
  const [summary, setSummary] = useState<ReportSummary | null>(null);
  const [statusBreakdown, setStatusBreakdown] = useState<StatusRow[]>([]);
  const [workTypeBreakdown, setWorkTypeBreakdown] = useState<WorkTypeRow[]>([]);
  const [bdoStats, setBdoStats] = useState<BdoRow[]>([]);
  const [llcStats, setLlcStats] = useState<LlcRow[]>([]);
  const [clientStats, setClientStats] = useState<ClientRow[]>([]);
  const [propertyStats, setPropertyStats] = useState<PropertyRow[]>([]);
  const [workOrders, setWorkOrders] = useState<ReportWo[]>([]);
  const [generatedAt, setGeneratedAt] = useState<string>('');
  const [monthlyTimeline, setMonthlyTimeline] = useState<TimeSeriesRow[]>([]);
  const [dailyTimeline, setDailyTimeline] = useState<TimeSeriesRow[]>([]);

  const multiSort = useMultiTableSort();
  const woSort = useTableSort(workOrders, {
    extractors: {
      wo_number: (wo) => wo.wo_number,
      address: (wo) => wo.address,
      work_type: (wo) => wo.work_type || '',
      status: (wo) => wo.status,
      client_llc: (wo) => `${wo.client_name || ''} ${wo.llc_name || ''}`.trim(),
      bdo_name: (wo) => wo.bdo_name || '',
      invoice_amount: (wo) => wo.invoice_amount ?? 0,
      created_at: (wo) => wo.created_at,
    },
  });

  const woPagination = usePagination(woSort.sortedItems, 25);

  useEffect(() => {
    woPagination.resetPage();
  }, [fromDate, toDate, llcFilter, clientFilter, bdoFilter, croFilter, statusFilter, workTypeFilter, addressSearch, priorityFilter, woPagination.resetPage]);

  // Address Modal State
  const [modalAddress, setModalAddress] = useState<string | null>(null);

  // Compliance Documents Modal State
  const [selectedDocLlc, setSelectedDocLlc] = useState<{ id: number; name: string } | null>(null);

  // Load Select Options
  useEffect(() => {
    Promise.all([
      fetch(`/api/llcs${activeDepartment && activeDepartment !== 'ALL' ? `?department=${activeDepartment}` : ''}`).then(r => r.json()).catch(() => ({})),
      fetch('/api/clients').then(r => r.json()).catch(() => ({})),
      fetch('/api/users').then(r => r.json()).catch(() => ({})),
    ]).then(([llcsData, clientsData, usersData]) => {
      setLlcs(llcsData.llcs || []);
      setClients(clientsData.clients || []);
      const allUsers = usersData.users || [];
      setBdos(allUsers.filter((u: any) => u.role === 'BDO'));
      setCros(allUsers.filter((u: any) => u.role === 'CRO'));
    });
  }, [activeDepartment]);

  // Handle Date Preset Changes
  const handleDatePresetChange = (preset: string) => {
    setDatePreset(preset);
    const now = new Date();
    const toStr = now.toISOString().split('T')[0];

    if (preset === 'all') {
      setFromDate('');
      setToDate('');
    } else if (preset === 'today') {
      setFromDate(toStr);
      setToDate(toStr);
    } else if (preset === 'week') {
      const d = new Date();
      d.setDate(d.getDate() - 7);
      setFromDate(d.toISOString().split('T')[0]);
      setToDate(toStr);
    } else if (preset === 'month') {
      const d = new Date();
      d.setMonth(d.getMonth() - 1);
      setFromDate(d.toISOString().split('T')[0]);
      setToDate(toStr);
    } else if (preset === 'year') {
      const d = new Date();
      d.setFullYear(d.getFullYear() - 1);
      setFromDate(d.toISOString().split('T')[0]);
      setToDate(toStr);
    }
  };

  // Fetch Report Data
  const fetchReport = useCallback(async () => {
    setLoading(true);
    const params = new URLSearchParams();
    params.set('reportType', activeTab);
    if (activeDepartment && activeDepartment !== 'ALL') params.set('department', activeDepartment);
    if (fromDate) params.set('from', fromDate);
    if (toDate) params.set('to', toDate);
    if (llcFilter !== 'all') params.set('llc_id', llcFilter);
    if (clientFilter !== 'all') params.set('client_id', clientFilter);
    if (workTypeFilter !== 'all') params.set('work_type', workTypeFilter);
    if (statusFilter !== 'all') params.set('status', statusFilter);
    if (bdoFilter !== 'all') params.set('bdo_id', bdoFilter);
    if (croFilter !== 'all') params.set('cro_id', croFilter);
    if (priorityFilter !== 'all') params.set('priority', priorityFilter);
    if (addressSearch.trim()) params.set('address', addressSearch.trim());

    try {
      const res = await fetch(`/api/reports?${params.toString()}`);
      if (res.ok) {
        const data = await res.json();
        setSummary(data.summary);
        setStatusBreakdown(data.statusBreakdown || []);
        setWorkTypeBreakdown(data.workTypeBreakdown || []);
        setBdoStats(data.bdoStats || []);
        setLlcStats(data.llcStats || []);
        setClientStats(data.clientStats || []);
        setPropertyStats(data.propertyStats || []);
        setWorkOrders(data.workOrders || []);
        setGeneratedAt(data.generatedAt || new Date().toISOString());
        setMonthlyTimeline(data.monthlyTimeline || []);
        setDailyTimeline(data.dailyTimeline || []);
      }
    } catch (err) {
      console.error('Failed to load report data:', err);
    } finally {
      setLoading(false);
    }
  }, [activeTab, activeDepartment, fromDate, toDate, llcFilter, clientFilter, workTypeFilter, statusFilter, bdoFilter, croFilter, priorityFilter, addressSearch]);

  useEffect(() => {
    fetchReport();
  }, [fetchReport]);

  const handlePrint = () => {
    window.print();
  };

  const handleExportCsv = () => {
    const headers = ['WO Number', 'Address', 'Client', 'LLC', 'Work Type', 'Approval Amount', 'Status', 'Priority', 'In-Field Submitted', 'Assigned BDO', 'Assigned CRO', 'RFO Date', 'Due Date', 'Created At'];
    const rows = workOrders.map(wo => [
      wo.wo_number,
      `"${(wo.address || '').replace(/"/g, '""')}"`,
      `"${(wo.client_name || '').replace(/"/g, '""')}"`,
      `"${(wo.llc_name || '').replace(/"/g, '""')}"`,
      wo.work_type || 'Bid Request',
      wo.invoice_amount != null ? Number(wo.invoice_amount).toFixed(2) : '0.00',
      wo.status,
      wo.priority,
      wo.in_field_submitted === 1 ? 'Yes' : 'No',
      `"${(wo.bdo_name || 'Unassigned').replace(/"/g, '""')}"`,
      `"${(wo.cro_name || 'Unassigned').replace(/"/g, '""')}"`,
      wo.rfo_date || '',
      wo.due_date || '',
      wo.created_at || '',
    ]);

    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `WinGrow_Report_${activeTab}_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleExportXlsx = () => {
    if (workOrders.length === 0 && !summary) return;

    const wb = XLSX.utils.book_new();

    // 1. Work Orders Sheet
    if (workOrders.length > 0) {
      const woData = workOrders.map(wo => ({
        'WO Number': wo.wo_number,
        'Address': wo.address || '',
        'Client': wo.client_name || '',
        'LLC': wo.llc_name || '',
        'Work Type': wo.work_type || 'Bid Request',
        'Approval Amount': wo.invoice_amount != null ? Number(wo.invoice_amount) : 0,
        'Status': wo.status,
        'Priority': wo.priority,
        'In-Field Submitted': wo.in_field_submitted === 1 ? 'Yes' : 'No',
        'Assigned BDO': wo.bdo_name || 'Unassigned',
        'Assigned CRO': wo.cro_name || 'Unassigned',
        'RFO Date': wo.rfo_date || '',
        'Due Date': wo.due_date || '',
        'Created At': wo.created_at || '',
      }));
      const wsWo = XLSX.utils.json_to_sheet(woData);
      wsWo['!cols'] = [
        { wch: 14 }, { wch: 32 }, { wch: 20 }, { wch: 20 },
        { wch: 16 }, { wch: 15 }, { wch: 20 }, { wch: 10 },
        { wch: 18 }, { wch: 20 }, { wch: 20 }, { wch: 14 },
        { wch: 14 }, { wch: 20 }
      ];
      XLSX.utils.book_append_sheet(wb, wsWo, 'Work Orders');
    }

    // 2. Executive Summary Sheet
    if (summary) {
      const summaryData = [
      { Metric: 'Total Work Orders Imported', Value: summary.total_work_orders },
      { Metric: 'Completed / Closed', Value: summary.completed_count },
      { Metric: 'Active Pipeline', Value: summary.active_count },
      { Metric: 'In-Field Submissions', Value: summary.in_field_count },
      { Metric: 'Urgent Priority', Value: summary.urgent_count },
      { Metric: 'Overdue Work Orders', Value: summary.overdue_count },
      { Metric: 'Bid Requests', Value: summary.bid_request_count },
      { Metric: 'Bid Approvals', Value: summary.bid_approval_count },
      { Metric: 'Total Approval / Invoiced ($)', Value: summary.total_invoice_amount },
      { Metric: 'Total Expenses ($)', Value: summary.total_expense_amount || 0 },
      { Metric: 'Total Profit ($)', Value: summary.total_profit_amount || 0 },
      { Metric: 'Average Approval Amount ($)', Value: summary.avg_invoice_amount ?? 0 },
      ];
      const wsSummary = XLSX.utils.json_to_sheet(summaryData);
      wsSummary['!cols'] = [{ wch: 32 }, { wch: 18 }];
      XLSX.utils.book_append_sheet(wb, wsSummary, 'Summary');
    }

    // 3. Status Breakdown Sheet
    if (statusBreakdown.length > 0) {
      const statusData = statusBreakdown.map(s => ({
        'Status': s.status,
        'Count': s.count,
        'Total Invoiced ($)': s.total_amount,
      }));
      const wsStatus = XLSX.utils.json_to_sheet(statusData);
      wsStatus['!cols'] = [{ wch: 28 }, { wch: 12 }, { wch: 20 }];
      XLSX.utils.book_append_sheet(wb, wsStatus, 'Status Breakdown');
    }

    // 4. BDO Performance Sheet
    if (bdoStats.length > 0) {
      const bdoData = bdoStats.map(b => ({
        'BDO Name': b.bdo_name,
        'Email': b.bdo_email,
        'Assigned Orders': b.assigned_count,
        'Completed Orders': b.completed_count,
        'In Progress': b.in_progress_count,
        'Follow Up': b.follow_up_count,
        'RTV': b.rtv_count,
        'In Field': b.in_field_count,
        'Total Invoiced ($)': b.total_invoice,
      }));
      const wsBdo = XLSX.utils.json_to_sheet(bdoData);
      wsBdo['!cols'] = [{ wch: 22 }, { wch: 26 }, { wch: 16 }, { wch: 16 }, { wch: 14 }, { wch: 12 }, { wch: 10 }, { wch: 12 }, { wch: 20 }];
      XLSX.utils.book_append_sheet(wb, wsBdo, 'BDO Performance');
    }

    // 5. LLC Pipeline Sheet
    if (llcStats.length > 0) {
      const llcData = llcStats.map(l => ({
        'LLC Name': l.llc_name,
        'Total Orders': l.total_wos,
        'Completed Orders': l.completed_count,
        'Pending RFO': l.pending_rfo_count,
        'In Field': l.in_field_count,
        'Total Invoiced ($)': l.total_invoice,
        'Total Expense ($)': l.total_expense || 0,
        'Total Profit ($)': l.total_profit || 0,
        'Compliance Documents': l.document_count || 0,
      }));
      const wsLlc = XLSX.utils.json_to_sheet(llcData);
      wsLlc['!cols'] = [{ wch: 26 }, { wch: 14 }, { wch: 16 }, { wch: 14 }, { wch: 12 }, { wch: 18 }, { wch: 18 }, { wch: 18 }, { wch: 20 }];
      XLSX.utils.book_append_sheet(wb, wsLlc, 'LLC Pipeline');
    }

    // 6. Property History Sheet
    if (propertyStats.length > 0) {
      const propData = propertyStats.map(p => ({
        'Property Address': p.address,
        'Total Orders': p.wo_count,
        'Total Invoiced ($)': p.total_invoice,
        'Work Orders': p.wo_numbers,
        'Clients': p.clients_list,
        'LLCs': p.llcs_list,
        'Latest Activity': p.latest_activity,
        'In-Field Submissions': p.in_field_count,
      }));
      const wsProp = XLSX.utils.json_to_sheet(propData);
      wsProp['!cols'] = [{ wch: 32 }, { wch: 14 }, { wch: 20 }, { wch: 30 }, { wch: 24 }, { wch: 24 }, { wch: 16 }, { wch: 20 }];
      XLSX.utils.book_append_sheet(wb, wsProp, 'Property History');
    }

    // 7. Financial & Work Types Sheet
    if (workTypeBreakdown.length > 0) {
      const finData = workTypeBreakdown.map(w => ({
        'Work Type': w.work_type,
        'Order Count': w.count,
        'Total Invoiced ($)': w.total_amount,
        'Average Amount ($)': w.avg_amount ?? 0,
      }));
      const wsFin = XLSX.utils.json_to_sheet(finData);
      wsFin['!cols'] = [{ wch: 24 }, { wch: 14 }, { wch: 20 }, { wch: 20 }];
      XLSX.utils.book_append_sheet(wb, wsFin, 'Financial Breakdown');
    }

    const fileName = `WinGrow_Report_${activeTab}_${getUtcMinus5DateStr()}.xlsx`;
    XLSX.writeFile(wb, fileName);
  };

  const formatDate = (dateStr?: string | null) => {
    return formatUtcMinus5Date(dateStr);
  };

  const isBdo = user?.role === 'BDO';
  const canAccess = user && (isAdmin(user.role) || isBdo);

  if (!user || !canAccess) {
    return (
      <div className="empty-state">
        <div className="icon">🔒</div>
        <h3>Access Restricted</h3>
        <p>Operational reports are reserved for Head of Department (HOD), BDO Managers, and BDO members.</p>
        <Link href="/dashboard" className="btn btn-primary" style={{ marginTop: '16px' }}>
          Back to Dashboard
        </Link>
      </div>
    );
  }

  const tabsToDisplay = REPORT_TABS
    .filter(tab => isPreservation || tab.id !== 'bdo')
    .map(tab => {
      if (tab.id === 'bdo' && isBdo) {
        return { id: 'bdo', label: '👤 My Performance', desc: 'Your personal workload, completion stats, RTV rate, and active orders' };
      }
      return tab;
    });

  return (
    <>
      {/* Printable Report Header */}
      <div className="print-only" style={{ marginBottom: '20px', borderBottom: '2px solid #111827', paddingBottom: '12px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div>
            <h1 style={{ fontSize: '20pt', fontWeight: 800, margin: 0, color: '#111827' }}>WinGrow Operations Report</h1>
            <p style={{ fontSize: '10pt', margin: '4px 0 0', color: '#4b5563' }}>
              Report Type: {tabsToDisplay.find(t => t.id === activeTab)?.label}
            </p>
          </div>
          <div style={{ textAlign: 'right', fontSize: '9pt', color: '#4b5563' }}>
            <div>Generated by: <strong>{user.name} ({user.role})</strong></div>
            {isBdo && <div style={{ fontSize: '8pt', color: '#6b7280' }}>Scope: Work orders worked by {user.name} only</div>}
            <div>Date: {formatUtcMinus5DateTime(generatedAt || new Date(), { shortTz: true })}</div>
            {addressSearch && <div>Address Filter: {addressSearch}</div>}
          </div>
        </div>
      </div>

      {/* Screen Page Header */}
      <div className="page-header no-print">
        <div className="page-header-row">
          <div>
            <h1 className="page-title">Operations & Analytics Reports</h1>
            <p className="page-subtitle">
              Comprehensive performance audits, LLC pipeline statistics, address history, and analytics
            </p>
          </div>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <Link href="/reports/daily" className="btn btn-secondary" style={{ textDecoration: 'none' }}>
              📅 Daily Reporting
            </Link>
            <Link href="/reports/pp" className="btn btn-secondary" style={{ textDecoration: 'none' }}>
              📑 P&P Reporting
            </Link>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={handleExportXlsx}
              disabled={loading || (workOrders.length === 0 && !summary)}
              title="Download complete report as Microsoft Excel (.xlsx) spreadsheet"
            >
              📊 Export XLSX
            </button>
            <button type="button" className="btn btn-secondary" onClick={handleExportCsv} disabled={loading || workOrders.length === 0} title="Export current report rows to CSV">
              📥 Export CSV
            </button>
            <button type="button" className="btn btn-primary" onClick={handlePrint} title="Print or Save as PDF using browser print dialog">
              🖨️ Print / Save as PDF
            </button>
          </div>
        </div>
      </div>

      {/* Report Preset Tabs */}
      <div className="table-container no-print" style={{ marginBottom: 'var(--space-lg)' }}>
        <div style={{ padding: 'var(--space-md) var(--space-lg)', borderBottom: '1px solid var(--border-secondary)', display: 'flex', gap: '8px', overflowX: 'auto', flexWrap: 'nowrap' }}>
          {tabsToDisplay.map(tab => (
            <button
              key={tab.id}
              className={`filter-chip ${activeTab === tab.id ? 'active' : ''}`}
              onClick={() => setActiveTab(tab.id)}
              style={{ whiteSpace: 'nowrap', padding: '8px 16px', fontSize: '13px' }}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Filters Toolbar */}
        <div style={{ padding: 'var(--space-md) var(--space-lg)', background: 'var(--bg-tertiary)', display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {/* Quick presets & search */}
          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
            <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
              <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)' }}>Date:</span>
              {['all', 'today', 'week', 'month', 'year'].map(p => (
                <button
                  key={p}
                  type="button"
                  className={`btn btn-sm ${datePreset === p ? 'btn-primary' : 'btn-ghost'}`}
                  style={{ fontSize: '11px', padding: '3px 8px' }}
                  onClick={() => handleDatePresetChange(p)}
                >
                  {p === 'all' ? 'All Time' : p === 'today' ? 'Today' : p === 'week' ? 'Past 7 Days' : p === 'month' ? 'Past 30 Days' : 'This Year'}
                </button>
              ))}
            </div>

            {/* Address Search */}
            <div style={{ marginLeft: 'auto', minWidth: '240px', maxWidth: '360px', width: '100%' }}>
              <input
                type="text"
                className="form-input form-input-sm"
                placeholder="🔍 Filter by property address..."
                value={addressSearch}
                onChange={e => setAddressSearch(e.target.value)}
              />
            </div>
          </div>

          {/* Detailed Filters Row */}
          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
            {/* Custom Dates */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <input
                type="date"
                className="form-input form-input-sm"
                value={fromDate}
                onChange={e => { setFromDate(e.target.value); setDatePreset('custom'); }}
                title="From date"
                style={{ width: '135px' }}
              />
              <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>to</span>
              <input
                type="date"
                className="form-input form-input-sm"
                value={toDate}
                onChange={e => { setToDate(e.target.value); setDatePreset('custom'); }}
                title="To date"
                style={{ width: '135px' }}
              />
            </div>

            {/* LLC Selector */}
            <select
              className="form-select form-input-sm"
              value={llcFilter}
              onChange={e => setLlcFilter(e.target.value)}
              style={{ width: 'auto', minWidth: '150px' }}
            >
              <option value="all">All LLC Entities</option>
              {llcs.map(l => (
                <option key={l.id} value={l.id}>🏛️ {l.name}</option>
              ))}
            </select>

            {/* Client Selector */}
            <select
              className="form-select form-input-sm"
              value={clientFilter}
              onChange={e => setClientFilter(e.target.value)}
              style={{ width: 'auto', minWidth: '130px' }}
            >
              <option value="all">All Clients</option>
              {clients.map(c => (
                <option key={c.id} value={c.id}>🏢 {c.name}</option>
              ))}
            </select>

            {/* Work Type Selector */}
            <select
              className="form-select form-input-sm"
              value={workTypeFilter}
              onChange={e => setWorkTypeFilter(e.target.value)}
              style={{ width: 'auto', minWidth: '140px' }}
            >
              <option value="all">All Work Types</option>
              <option value="Bid Request">📋 Bid Request</option>
              <option value="Bid Approval">💵 Bid Approval</option>
              <option value="Direct Work Order">Direct Work Order</option>
              <option value="Work Order">Work Order</option>
              <option value="Inspection">Inspection</option>
              <option value="Maintenance">Maintenance</option>
            </select>

            {/* Status Selector */}
            <select
              className="form-select form-input-sm"
              value={statusFilter}
              onChange={e => setStatusFilter(e.target.value)}
              style={{ width: 'auto', minWidth: '150px' }}
            >
              <option value="all">All Statuses</option>
              <option value="Pending RFO">Pending RFO</option>
              <option value="In field Submission">In field Submission</option>
              <option value="Need to Assign">Need to Assign</option>
              <option value="In Progress">In Progress</option>
              <option value="In field Submitted">In field Submitted</option>
              <option value="Saved & Follow Up">Saved & Follow Up</option>
              <option value="Completion, Submitted, and Followup">Completion, Submitted & Followup</option>
              <option value="Follow Up">Follow Up</option>
              <option value="Submitted">Submitted</option>
              <option value="Re-Submitted">Re-Submitted</option>
              <option value="Completion, Submitted Only">Completion, Submitted Only</option>
              <option value="TETP">TETP</option>
              <option value="Waiting For Conjunction">Waiting For Conjunction</option>
              <option value="Submitted & No charge on V360">Submitted & No charge on V360</option>
              <option value="Vendor Submitted, Holding Contractor Invoice">Vendor Submitted (Holding Inv)</option>
              <option value="RTV">RTV</option>
              <option value="Paid & Closed">Paid & Closed</option>
              <option value="Cancelled">Cancelled</option>
              <option value="Not in Action">Not in Action</option>
            </select>

            {/* BDO Selector / Scope */}
            {isPreservation && (
              isBdo ? (
                <div
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '5px 12px',
                    background: 'rgba(99, 102, 241, 0.15)',
                    border: '1px solid rgba(99, 102, 241, 0.35)',
                    borderRadius: 'var(--radius-md)',
                    fontSize: '12px',
                    color: 'var(--accent-primary-hover)',
                    fontWeight: 600,
                  }}
                  title="Reports are scoped to work orders you worked on"
                >
                  <span>👤 Scope:</span>
                  <span>My Worked WOs ({user.name})</span>
                </div>
              ) : (
                <select
                  className="form-select form-input-sm"
                  value={bdoFilter}
                  onChange={e => setBdoFilter(e.target.value)}
                  style={{ width: 'auto', minWidth: '130px' }}
                >
                  <option value="all">All BDOs</option>
                  {bdos.map(b => (
                    <option key={b.id} value={b.id}>👤 {b.name}</option>
                  ))}
                </select>
              )
            )}

            {/* Priority Selector */}
            <select
              className="form-select form-input-sm"
              value={priorityFilter}
              onChange={e => setPriorityFilter(e.target.value)}
              style={{ width: 'auto', minWidth: '110px' }}
            >
              <option value="all">All Priorities</option>
              <option value="Urgent">Urgent</option>
              <option value="High">High</option>
              <option value="Medium">Medium</option>
              <option value="Low">Low</option>
            </select>

            {/* Reset Filters Button */}
            {(datePreset !== 'all' || llcFilter !== 'all' || clientFilter !== 'all' || workTypeFilter !== 'all' || statusFilter !== 'all' || bdoFilter !== 'all' || priorityFilter !== 'all' || addressSearch) && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  setDatePreset('all');
                  setFromDate('');
                  setToDate('');
                  setLlcFilter('all');
                  setClientFilter('all');
                  setWorkTypeFilter('all');
                  setStatusFilter('all');
                  setBdoFilter('all');
                  setCroFilter('all');
                  setPriorityFilter('all');
                  setAddressSearch('');
                }}
                style={{ fontSize: '12px', color: 'var(--error)' }}
              >
                ✕ Reset Filters
              </button>
            )}
          </div>
        </div>
      </div>

      {loading ? (
        <div className="loading-spinner"><div className="spinner" /></div>
      ) : (
        <>
          {/* Summary KPIs Cards (Printed & Screen) */}
          {summary && (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
                gap: '12px',
                marginBottom: 'var(--space-xl)',
              }}
            >
              <div className="card" style={{ padding: '16px', textAlign: 'center' }}>
                <div style={{ fontSize: '11px', color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase' }}>
                  Total Work Orders Imported
                </div>
                <div style={{ fontSize: '26px', fontWeight: 800, color: 'var(--text-primary)', marginTop: '4px' }}>
                  {summary.total_work_orders}
                </div>
                <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>
                  {summary.bid_request_count} Requests · {summary.bid_approval_count} Approvals
                </div>
              </div>

              <div className="card" style={{ padding: '16px', textAlign: 'center', borderColor: 'rgba(16, 185, 129, 0.3)' }}>
                <div style={{ fontSize: '11px', color: '#34d399', fontWeight: 600, textTransform: 'uppercase' }}>
                  Completed / Closed
                </div>
                <div style={{ fontSize: '26px', fontWeight: 800, color: '#10b981', marginTop: '4px' }}>
                  {summary.completed_count}
                </div>
                <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>
                  {summary.total_work_orders ? Math.round((summary.completed_count / summary.total_work_orders) * 100) : 0}% completion rate
                </div>
              </div>

              <div className="card" style={{ padding: '16px', textAlign: 'center', borderColor: 'rgba(59, 130, 246, 0.3)' }}>
                <div style={{ fontSize: '11px', color: '#60a5fa', fontWeight: 600, textTransform: 'uppercase' }}>
                  Active Pipeline
                </div>
                <div style={{ fontSize: '26px', fontWeight: 800, color: '#3b82f6', marginTop: '4px' }}>
                  {summary.active_count}
                </div>
                <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>
                  In progress & follow-up
                </div>
              </div>

              <div className="card" style={{ padding: '16px', textAlign: 'center', borderColor: 'rgba(234, 88, 12, 0.3)' }}>
                <div style={{ fontSize: '11px', color: '#fb923c', fontWeight: 600, textTransform: 'uppercase' }}>
                  In-Field Submissions
                </div>
                <div style={{ fontSize: '26px', fontWeight: 800, color: '#ea580c', marginTop: '4px' }}>
                  {summary.in_field_count}
                </div>
                <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>
                  📍 In-field workflow
                </div>
              </div>

              <div className="card" style={{ padding: '16px', textAlign: 'center', borderColor: 'rgba(168, 85, 247, 0.3)' }}>
                <div style={{ fontSize: '11px', color: '#c084fc', fontWeight: 600, textTransform: 'uppercase' }}>
                  Total Approval Amount
                </div>
                <div style={{ fontSize: '24px', fontWeight: 800, color: '#a855f7', marginTop: '4px' }}>
                  ${Number(summary.total_invoice_amount || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </div>
                <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>
                  Avg Approval: ${summary.avg_invoice_amount != null ? Number(summary.avg_invoice_amount).toFixed(2) : '0.00'}
                </div>
              </div>

              <div
                className="card"
                style={{
                  padding: '16px',
                  textAlign: 'center',
                  borderColor: 'rgba(16, 185, 129, 0.4)',
                  background: 'linear-gradient(180deg, rgba(16, 185, 129, 0.08) 0%, transparent 100%)',
                }}
              >
                <div style={{ fontSize: '11px', color: '#10b981', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                  💰 Total Profit
                </div>
                <div style={{ fontSize: '24px', fontWeight: 800, color: '#10b981', marginTop: '4px' }}>
                  ${Number(summary.total_profit_amount ?? (summary.total_invoice_amount - (summary.total_expense_amount || 0))).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </div>
                <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>
                  {summary.total_invoice_amount > 0 ? (
                    <span>
                      {Math.round(((summary.total_profit_amount ?? (summary.total_invoice_amount - (summary.total_expense_amount || 0))) / summary.total_invoice_amount) * 100)}% margin · Exp: ${Number(summary.total_expense_amount || 0).toLocaleString('en-US', { maximumFractionDigits: 0 })}
                    </span>
                  ) : (
                    <span>Expenses: ${Number(summary.total_expense_amount || 0).toLocaleString('en-US', { maximumFractionDigits: 0 })}</span>
                  )}
                </div>
              </div>

              <div className="card" style={{ padding: '16px', textAlign: 'center', borderColor: 'rgba(239, 68, 68, 0.3)' }}>
                <div style={{ fontSize: '11px', color: '#f87171', fontWeight: 600, textTransform: 'uppercase' }}>
                  Urgent & Overdue
                </div>
                <div style={{ fontSize: '26px', fontWeight: 800, color: '#ef4444', marginTop: '4px' }}>
                  {summary.urgent_count + summary.overdue_count}
                </div>
                <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>
                  {summary.urgent_count} urgent · {summary.overdue_count} overdue
                </div>
              </div>
            </div>
          )}

          {/* 🏛️ Comparative LLC Entity Line Charts (Visible ONLY when viewing "All LLC Entities") */}
          {llcFilter === 'all' && (monthlyTimeline.length > 0 || dailyTimeline.length > 0 || llcStats.length > 0) && (
            <LlcTimeLineCharts
              monthlyData={monthlyTimeline}
              dailyData={dailyTimeline}
              onFilterLlc={(id) => setLlcFilter(id)}
            />
          )}

          {/* TAB 1: EXECUTIVE SUMMARY */}
          {activeTab === 'executive' && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(400px, 1fr))', gap: '20px', marginBottom: 'var(--space-xl)' }}>
              {/* Status Distribution */}
              <div className="card">
                <div className="card-header">
                  <h3 className="card-title">Status Breakdown</h3>
                  <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>{statusBreakdown.length} statuses represented</span>
                </div>
                <div className="table-responsive">
                  {(() => {
                    const stSort = multiSort.getSortState('rep_status');
                    const sortedStatus = multiSort.sortItems('rep_status', statusBreakdown, {
                      status: (s) => s.status,
                      count: (s) => Number(s.count) || 0,
                      total_amount: (s) => Number(s.total_amount) || 0,
                    });
                    return (
                  <table className="table-compact">
                    <thead>
                      <tr>
                        <SortableTh label="Status" columnKey="status" sortKey={stSort.key} sortDirection={stSort.direction} sortCriteria={stSort.criteria} onSort={(k) => multiSort.handleSort('rep_status', k)} />
                        <SortableTh label="Work Orders" columnKey="count" align="right" sortKey={stSort.key} sortDirection={stSort.direction} sortCriteria={stSort.criteria} onSort={(k) => multiSort.handleSort('rep_status', k)} style={{ textAlign: 'right' }} />
                        <SortableTh label="Total Invoiced" columnKey="total_amount" align="right" sortKey={stSort.key} sortDirection={stSort.direction} sortCriteria={stSort.criteria} onSort={(k) => multiSort.handleSort('rep_status', k)} style={{ textAlign: 'right' }} />
                      </tr>
                    </thead>
                    <tbody>
                      {sortedStatus.map(s => (
                        <tr key={s.status} onClick={() => setStatusFilter(s.status)}>
                          <td>
                            <span className="status-badge" data-status={s.status}>
                              {s.status}
                            </span>
                          </td>
                          <td style={{ textAlign: 'right', fontWeight: 600 }}>{s.count}</td>
                          <td style={{ textAlign: 'right', color: s.total_amount > 0 ? 'var(--success)' : 'inherit' }}>
                            {s.total_amount > 0 ? `$${Number(s.total_amount).toLocaleString('en-US', { minimumFractionDigits: 2 })}` : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                    );
                  })()}
                </div>
              </div>

              {/* Work Type Breakdown */}
              <div className="card">
                <div className="card-header">
                  <h3 className="card-title">Work Types & Financial Volume</h3>
                  <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Bid Requests vs Approvals</span>
                </div>
                <div className="table-responsive">
                  {(() => {
                    const wtSort = multiSort.getSortState('rep_wt_main');
                    const sortedWt = multiSort.sortItems('rep_wt_main', workTypeBreakdown, {
                      work_type: (wt) => wt.work_type,
                      count: (wt) => Number(wt.count) || 0,
                      total_amount: (wt) => Number(wt.total_amount) || 0,
                      avg_amount: (wt) => Number(wt.avg_amount) || 0,
                    });
                    return (
                  <table className="table-compact">
                    <thead>
                      <tr>
                        <SortableTh label="Work Type" columnKey="work_type" sortKey={wtSort.key} sortDirection={wtSort.direction} sortCriteria={wtSort.criteria} onSort={(k) => multiSort.handleSort('rep_wt_main', k)} />
                        <SortableTh label="Count" columnKey="count" align="right" sortKey={wtSort.key} sortDirection={wtSort.direction} sortCriteria={wtSort.criteria} onSort={(k) => multiSort.handleSort('rep_wt_main', k)} style={{ textAlign: 'right' }} />
                        <SortableTh label="Total Invoiced" columnKey="total_amount" align="right" sortKey={wtSort.key} sortDirection={wtSort.direction} sortCriteria={wtSort.criteria} onSort={(k) => multiSort.handleSort('rep_wt_main', k)} style={{ textAlign: 'right' }} />
                        <SortableTh label="Average" columnKey="avg_amount" align="right" sortKey={wtSort.key} sortDirection={wtSort.direction} sortCriteria={wtSort.criteria} onSort={(k) => multiSort.handleSort('rep_wt_main', k)} style={{ textAlign: 'right' }} />
                      </tr>
                    </thead>
                    <tbody>
                      {sortedWt.map(wt => (
                        <tr key={wt.work_type} onClick={() => setWorkTypeFilter(wt.work_type)}>
                          <td>
                            <span className="work-type-badge">
                              {wt.work_type}
                            </span>
                          </td>
                          <td style={{ textAlign: 'right', fontWeight: 600 }}>{wt.count}</td>
                          <td style={{ textAlign: 'right', fontWeight: 600, color: wt.total_amount > 0 ? 'var(--success)' : 'inherit' }}>
                            {wt.total_amount > 0 ? `$${Number(wt.total_amount).toLocaleString('en-US', { minimumFractionDigits: 2 })}` : '—'}
                          </td>
                          <td style={{ textAlign: 'right', color: 'var(--text-muted)' }}>
                            {wt.avg_amount != null ? `$${Number(wt.avg_amount).toFixed(2)}` : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                    );
                  })()}
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: PROPERTY & ADDRESS HISTORY */}
          {activeTab === 'properties' && (
            <div className="card" style={{ marginBottom: 'var(--space-xl)' }}>
              <div className="card-header">
                <div>
                  <h3 className="card-title">Property & Address Work Order History</h3>
                  <p style={{ margin: '4px 0 0', fontSize: '13px', color: 'var(--text-muted)' }}>
                    Properties with multiple work orders, past histories, and aggregated financial totals. Click any address to open its complete history modal.
                  </p>
                </div>
                <span className="tag" style={{ background: 'rgba(59, 130, 246, 0.15)', color: 'var(--accent-primary-hover)' }}>
                  {propertyStats.length} Unique Properties
                </span>
              </div>
              <div className="table-responsive">
                {(() => {
                  const pSort = multiSort.getSortState('rep_props');
                  const sortedProps = multiSort.sortItems('rep_props', propertyStats, {
                    address: (p) => p.address,
                    wo_count: (p) => Number(p.wo_count) || 0,
                    clients_list: (p) => p.clients_list || '',
                    llcs_list: (p) => p.llcs_list || '',
                    total_invoice: (p) => Number(p.total_invoice) || 0,
                  });
                  return (
                <table className="table-compact">
                  <thead>
                    <tr>
                      <SortableTh label="Property Address" columnKey="address" sortKey={pSort.key} sortDirection={pSort.direction} sortCriteria={pSort.criteria} onSort={(k) => multiSort.handleSort('rep_props', k)} style={{ width: '30%' }} />
                      <SortableTh label="Total WOs" columnKey="wo_count" align="center" sortKey={pSort.key} sortDirection={pSort.direction} sortCriteria={pSort.criteria} onSort={(k) => multiSort.handleSort('rep_props', k)} style={{ width: '12%', textAlign: 'center' }} />
                      <SortableTh label="Associated Clients" columnKey="clients_list" sortKey={pSort.key} sortDirection={pSort.direction} sortCriteria={pSort.criteria} onSort={(k) => multiSort.handleSort('rep_props', k)} style={{ width: '15%' }} />
                      <SortableTh label="Associated LLCs" columnKey="llcs_list" sortKey={pSort.key} sortDirection={pSort.direction} sortCriteria={pSort.criteria} onSort={(k) => multiSort.handleSort('rep_props', k)} style={{ width: '15%' }} />
                      <SortableTh label="Total Invoiced" columnKey="total_invoice" align="right" sortKey={pSort.key} sortDirection={pSort.direction} sortCriteria={pSort.criteria} onSort={(k) => multiSort.handleSort('rep_props', k)} style={{ width: '14%', textAlign: 'right' }} />
                      <th style={{ width: '14%', textAlign: 'right' }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sortedProps.map(p => (
                      <tr key={p.address}>
                        <td>
                          <button
                            type="button"
                            className="btn btn-ghost"
                            onClick={() => setModalAddress(p.address)}
                            style={{
                              padding: '2px 6px',
                              textAlign: 'left',
                              fontSize: '13px',
                              fontWeight: 600,
                              color: 'var(--accent-primary-hover)',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '6px',
                              cursor: 'pointer',
                            }}
                            title="Click to view all work orders done at this address"
                          >
                            <span>🏠</span>
                            <span style={{ textDecoration: 'underline' }}>{p.address}</span>
                          </button>
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          <span
                            className="tag"
                            style={{
                              fontSize: '11px',
                              padding: '3px 10px',
                              fontWeight: 700,
                              background: p.wo_count > 1 ? 'rgba(168, 85, 247, 0.15)' : 'var(--bg-tertiary)',
                              color: p.wo_count > 1 ? '#c084fc' : 'var(--text-muted)',
                              border: p.wo_count > 1 ? '1px solid rgba(168, 85, 247, 0.35)' : '1px solid var(--border-secondary)',
                            }}
                          >
                            {p.wo_count} {p.wo_count === 1 ? 'WO' : 'WOs'}
                            {p.in_field_count > 0 && ` (📍 ${p.in_field_count})`}
                          </span>
                        </td>
                        <td>
                          <span style={{ fontSize: '12px' }}>{p.clients_list || '—'}</span>
                        </td>
                        <td>
                          <span style={{ fontSize: '12px' }}>{p.llcs_list || '—'}</span>
                        </td>
                        <td style={{ textAlign: 'right', fontWeight: 600, color: p.total_invoice > 0 ? 'var(--success)' : 'inherit' }}>
                          {p.total_invoice > 0 ? `$${Number(p.total_invoice).toLocaleString('en-US', { minimumFractionDigits: 2 })}` : '—'}
                        </td>
                        <td style={{ textAlign: 'right' }}>
                          <div style={{ display: 'inline-flex', gap: '6px' }}>
                            <button
                              type="button"
                              className="btn btn-sm btn-secondary"
                              onClick={() => setModalAddress(p.address)}
                              style={{ fontSize: '11px', padding: '3px 8px' }}
                            >
                              🏠 View All WOs
                            </button>
                            <Link
                              href={`/work-orders?address=${encodeURIComponent(p.address)}`}
                              className="btn btn-sm btn-ghost"
                              style={{ fontSize: '11px', padding: '3px 8px' }}
                            >
                              List ↗
                            </Link>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                  );
                })()}
              </div>
            </div>
          )}

          {/* TAB 3: BDO PERFORMANCE */}
          {activeTab === 'bdo' && (
            <div className="card" style={{ marginBottom: 'var(--space-xl)' }}>
              <div className="card-header">
                <div>
                  <h3 className="card-title">{isBdo ? 'My Performance & Workload' : 'BDO Member Performance & Workloads'}</h3>
                  <p style={{ margin: '4px 0 0', fontSize: '13px', color: 'var(--text-muted)' }}>
                    {isBdo
                      ? 'Your active orders, completion stats, follow-up volume, and completed invoice values'
                      : 'Active orders, completion stats, follow-up volume, and completed invoice values per BDO'}
                  </p>
                </div>
              </div>
              <div className="table-responsive">
                {(() => {
                  const bSort = multiSort.getSortState('rep_bdo');
                  const sortedBdos = multiSort.sortItems('rep_bdo', bdoStats, {
                    bdo_name: (b) => b.bdo_name,
                    assigned_count: (b) => Number(b.assigned_count) || 0,
                    completed_count: (b) => Number(b.completed_count) || 0,
                    in_progress_count: (b) => Number(b.in_progress_count) || 0,
                    follow_up_count: (b) => Number(b.follow_up_count) || 0,
                    rtv_count: (b) => Number(b.rtv_count) || 0,
                    in_field_count: (b) => Number(b.in_field_count) || 0,
                    total_invoice: (b) => Number(b.total_invoice) || 0,
                  });
                  return (
                <table className="table-compact">
                  <thead>
                    <tr>
                      <SortableTh label={isBdo ? 'BDO (You)' : 'BDO Member'} columnKey="bdo_name" sortKey={bSort.key} sortDirection={bSort.direction} sortCriteria={bSort.criteria} onSort={(k) => multiSort.handleSort('rep_bdo', k)} />
                      <SortableTh label="Total Assigned" columnKey="assigned_count" align="center" sortKey={bSort.key} sortDirection={bSort.direction} sortCriteria={bSort.criteria} onSort={(k) => multiSort.handleSort('rep_bdo', k)} style={{ textAlign: 'center' }} />
                      <SortableTh label="Completed" columnKey="completed_count" align="center" sortKey={bSort.key} sortDirection={bSort.direction} sortCriteria={bSort.criteria} onSort={(k) => multiSort.handleSort('rep_bdo', k)} style={{ textAlign: 'center' }} />
                      <SortableTh label="In Progress" columnKey="in_progress_count" align="center" sortKey={bSort.key} sortDirection={bSort.direction} sortCriteria={bSort.criteria} onSort={(k) => multiSort.handleSort('rep_bdo', k)} style={{ textAlign: 'center' }} />
                      <SortableTh label="Follow-Up" columnKey="follow_up_count" align="center" sortKey={bSort.key} sortDirection={bSort.direction} sortCriteria={bSort.criteria} onSort={(k) => multiSort.handleSort('rep_bdo', k)} style={{ textAlign: 'center' }} />
                      <SortableTh label="RTV Rate" columnKey="rtv_count" align="center" sortKey={bSort.key} sortDirection={bSort.direction} sortCriteria={bSort.criteria} onSort={(k) => multiSort.handleSort('rep_bdo', k)} style={{ textAlign: 'center' }} />
                      <SortableTh label="In-Field" columnKey="in_field_count" align="center" sortKey={bSort.key} sortDirection={bSort.direction} sortCriteria={bSort.criteria} onSort={(k) => multiSort.handleSort('rep_bdo', k)} style={{ textAlign: 'center' }} />
                      <SortableTh label="Total Approval" columnKey="total_invoice" align="right" sortKey={bSort.key} sortDirection={bSort.direction} sortCriteria={bSort.criteria} onSort={(k) => multiSort.handleSort('rep_bdo', k)} style={{ textAlign: 'right' }} />
                    </tr>
                  </thead>
                  <tbody>
                    {sortedBdos.map(b => (
                      <tr key={b.bdo_id} onClick={() => setBdoFilter(String(b.bdo_id))}>
                        <td>
                          <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{b.bdo_name}</div>
                          <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{b.bdo_email}</div>
                        </td>
                        <td style={{ textAlign: 'center', fontWeight: 600 }}>{b.assigned_count}</td>
                        <td style={{ textAlign: 'center', color: '#10b981', fontWeight: 600 }}>{b.completed_count}</td>
                        <td style={{ textAlign: 'center', color: '#3b82f6', fontWeight: 600 }}>{b.in_progress_count}</td>
                        <td style={{ textAlign: 'center', color: '#f59e0b', fontWeight: 600 }}>{b.follow_up_count}</td>
                        <td style={{ textAlign: 'center' }}>
                          {b.rtv_count > 0 ? (
                            <span className="tag" style={{ background: 'rgba(239, 68, 68, 0.15)', color: '#ef4444' }}>
                              {b.rtv_count} RTV
                            </span>
                          ) : (
                            <span style={{ color: 'var(--text-muted)' }}>0</span>
                          )}
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          {b.in_field_count > 0 ? (
                            <span className="badge-in-field-submitted" style={{ fontSize: '10px' }}>
                              📍 {b.in_field_count}
                            </span>
                          ) : '—'}
                        </td>
                        <td style={{ textAlign: 'right', fontWeight: 600, color: b.total_invoice > 0 ? 'var(--success)' : 'inherit' }}>
                          {b.total_invoice > 0 ? `$${Number(b.total_invoice).toLocaleString('en-US', { minimumFractionDigits: 2 })}` : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                  );
                })()}
              </div>
            </div>
          )}

          {/* TAB 4: LLC PIPELINE */}
          {activeTab === 'llc' && (
            <div className="card" style={{ marginBottom: 'var(--space-xl)' }}>
              <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                <div>
                  <h3 className="card-title">LLC Entity Pipeline, Financials & Compliance</h3>
                  <p style={{ margin: '4px 0 0', fontSize: '13px', color: 'var(--text-muted)' }}>
                    Distribution of imported orders, billing volume, net profit, and legal compliance records across entities
                  </p>
                </div>
                {llcs.length > 0 && (
                  <button
                    type="button"
                    className="btn btn-sm btn-secondary"
                    onClick={() => {
                      const first = llcs[0];
                      if (first) setSelectedDocLlc({ id: first.id, name: first.name });
                    }}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      color: '#10b981',
                      borderColor: 'rgba(16, 185, 129, 0.4)',
                      fontWeight: 600,
                    }}
                  >
                    📁 Upload Compliance Document
                  </button>
                )}
              </div>
              <div className="table-responsive">
                {(() => {
                  const lSort = multiSort.getSortState('rep_llc');
                  const sortedLlcs = multiSort.sortItems('rep_llc', llcStats, {
                    llc_name: (l) => l.llc_name,
                    total_wos: (l) => Number(l.total_wos) || 0,
                    completed_count: (l) => Number(l.completed_count) || 0,
                    pending_rfo_count: (l) => Number(l.pending_rfo_count) || 0,
                    in_field_count: (l) => Number(l.in_field_count) || 0,
                    total_invoice: (l) => Number(l.total_invoice) || 0,
                    net_profit: (l) => Number(l.total_profit ?? (l.total_invoice - (l.total_expense || 0))),
                    document_count: (l) => Number(l.document_count ?? 0),
                  });
                  return (
                <table className="table-compact">
                  <thead>
                    <tr>
                      <SortableTh label="LLC Entity" columnKey="llc_name" sortKey={lSort.key} sortDirection={lSort.direction} sortCriteria={lSort.criteria} onSort={(k) => multiSort.handleSort('rep_llc', k)} />
                      <SortableTh label="Total WOs" columnKey="total_wos" align="center" sortKey={lSort.key} sortDirection={lSort.direction} sortCriteria={lSort.criteria} onSort={(k) => multiSort.handleSort('rep_llc', k)} style={{ textAlign: 'center' }} />
                      <SortableTh label="Completed" columnKey="completed_count" align="center" sortKey={lSort.key} sortDirection={lSort.direction} sortCriteria={lSort.criteria} onSort={(k) => multiSort.handleSort('rep_llc', k)} style={{ textAlign: 'center' }} />
                      <SortableTh label="Pending RFO" columnKey="pending_rfo_count" align="center" sortKey={lSort.key} sortDirection={lSort.direction} sortCriteria={lSort.criteria} onSort={(k) => multiSort.handleSort('rep_llc', k)} style={{ textAlign: 'center' }} />
                      <SortableTh label="In-Field" columnKey="in_field_count" align="center" sortKey={lSort.key} sortDirection={lSort.direction} sortCriteria={lSort.criteria} onSort={(k) => multiSort.handleSort('rep_llc', k)} style={{ textAlign: 'center' }} />
                      <SortableTh label="Total Invoiced" columnKey="total_invoice" align="right" sortKey={lSort.key} sortDirection={lSort.direction} sortCriteria={lSort.criteria} onSort={(k) => multiSort.handleSort('rep_llc', k)} style={{ textAlign: 'right' }} />
                      <SortableTh label="Net Profit" columnKey="net_profit" align="right" sortKey={lSort.key} sortDirection={lSort.direction} sortCriteria={lSort.criteria} onSort={(k) => multiSort.handleSort('rep_llc', k)} style={{ textAlign: 'right' }} />
                      <SortableTh label="Compliance Docs" columnKey="document_count" align="center" sortKey={lSort.key} sortDirection={lSort.direction} sortCriteria={lSort.criteria} onSort={(k) => multiSort.handleSort('rep_llc', k)} style={{ textAlign: 'center' }} />
                    </tr>
                  </thead>
                  <tbody>
                    {sortedLlcs.map(l => {
                      const profitVal = Number(l.total_profit ?? (l.total_invoice - (l.total_expense || 0)));
                      const isNegative = profitVal < 0;

                      return (
                        <tr key={l.llc_id} onClick={() => setLlcFilter(String(l.llc_id))} style={{ cursor: 'pointer' }}>
                          <td>
                            <span className="tag" style={{ fontSize: '12px' }}>
                              🏛️ {l.llc_name}
                            </span>
                          </td>
                          <td style={{ textAlign: 'center', fontWeight: 600 }}>{l.total_wos}</td>
                          <td style={{ textAlign: 'center', color: '#10b981', fontWeight: 600 }}>{l.completed_count}</td>
                          <td style={{ textAlign: 'center', color: '#8b5cf6', fontWeight: 600 }}>{l.pending_rfo_count}</td>
                          <td style={{ textAlign: 'center' }}>{l.in_field_count > 0 ? `📍 ${l.in_field_count}` : '—'}</td>
                          <td style={{ textAlign: 'right', fontWeight: 600, color: l.total_invoice > 0 ? 'var(--text-primary)' : 'inherit' }}>
                            {l.total_invoice > 0 ? `$${Number(l.total_invoice).toLocaleString('en-US', { minimumFractionDigits: 2 })}` : '—'}
                          </td>
                          <td
                            style={{
                              textAlign: 'right',
                              fontWeight: 700,
                              color: isNegative ? 'var(--error)' : profitVal > 0 ? '#10b981' : 'inherit',
                            }}
                          >
                            ${profitVal.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                          </td>
                          <td style={{ textAlign: 'center' }}>
                            {l.llc_id > 0 ? (
                              <button
                                type="button"
                                className="btn btn-sm btn-secondary"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSelectedDocLlc({ id: l.llc_id, name: l.llc_name });
                                }}
                                title={`Manage compliance documents for ${l.llc_name}`}
                                style={{
                                  fontSize: '11px',
                                  padding: '3px 8px',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '4px',
                                  color: '#10b981',
                                  borderColor: 'rgba(16, 185, 129, 0.4)',
                                  fontWeight: 600,
                                }}
                              >
                                📁 Docs
                                {l.document_count !== undefined && l.document_count > 0 && (
                                  <span
                                    style={{
                                      background: 'rgba(16, 185, 129, 0.25)',
                                      color: '#10b981',
                                      padding: '1px 5px',
                                      borderRadius: '10px',
                                      fontSize: '10px',
                                      fontWeight: 700,
                                    }}
                                  >
                                    {l.document_count}
                                  </span>
                                )}
                              </button>
                            ) : (
                              <span style={{ color: 'var(--text-muted)', fontSize: '11px' }}>—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                  );
                })()}
              </div>
            </div>
          )}

          {/* TAB 5: FINANCIAL & WORK TYPES */}
          {activeTab === 'financial' && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(400px, 1fr))', gap: '20px', marginBottom: 'var(--space-xl)' }}>
              {/* Clients revenue */}
              <div className="card">
                <div className="card-header">
                  <h3 className="card-title">Client Billing Volume</h3>
                  <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>By Client Institution</span>
                </div>
                <div className="table-responsive">
                  {(() => {
                    const cSort = multiSort.getSortState('rep_clients');
                    const sortedClients = multiSort.sortItems('rep_clients', clientStats, {
                      client_name: (c) => c.client_name,
                      total_wos: (c) => Number(c.total_wos) || 0,
                      completed_count: (c) => Number(c.completed_count) || 0,
                      total_invoice: (c) => Number(c.total_invoice) || 0,
                    });
                    return (
                  <table className="table-compact">
                    <thead>
                      <tr>
                        <SortableTh label="Client" columnKey="client_name" sortKey={cSort.key} sortDirection={cSort.direction} sortCriteria={cSort.criteria} onSort={(k) => multiSort.handleSort('rep_clients', k)} />
                        <SortableTh label="Total Orders" columnKey="total_wos" align="right" sortKey={cSort.key} sortDirection={cSort.direction} sortCriteria={cSort.criteria} onSort={(k) => multiSort.handleSort('rep_clients', k)} style={{ textAlign: 'right' }} />
                        <SortableTh label="Completed" columnKey="completed_count" align="right" sortKey={cSort.key} sortDirection={cSort.direction} sortCriteria={cSort.criteria} onSort={(k) => multiSort.handleSort('rep_clients', k)} style={{ textAlign: 'right' }} />
                        <SortableTh label="Total Approval" columnKey="total_invoice" align="right" sortKey={cSort.key} sortDirection={cSort.direction} sortCriteria={cSort.criteria} onSort={(k) => multiSort.handleSort('rep_clients', k)} style={{ textAlign: 'right' }} />
                      </tr>
                    </thead>
                    <tbody>
                      {sortedClients.map(c => (
                        <tr key={c.client_id} onClick={() => setClientFilter(String(c.client_id))}>
                          <td style={{ fontWeight: 600 }}>🏢 {c.client_name}</td>
                          <td style={{ textAlign: 'right' }}>{c.total_wos}</td>
                          <td style={{ textAlign: 'right', color: '#10b981' }}>{c.completed_count}</td>
                          <td style={{ textAlign: 'right', fontWeight: 600, color: c.total_invoice > 0 ? 'var(--success)' : 'inherit' }}>
                            {c.total_invoice > 0 ? `$${Number(c.total_invoice).toLocaleString('en-US', { minimumFractionDigits: 2 })}` : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                    );
                  })()}
                </div>
              </div>

              {/* Work Types Table */}
              <div className="card">
                <div className="card-header">
                  <h3 className="card-title">Work Types Overview</h3>
                  <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Job classifications</span>
                </div>
                <div className="table-responsive">
                  {(() => {
                    const wtFinSort = multiSort.getSortState('rep_wt_fin');
                    const sortedWtFin = multiSort.sortItems('rep_wt_fin', workTypeBreakdown, {
                      work_type: (wt) => wt.work_type,
                      count: (wt) => Number(wt.count) || 0,
                      total_amount: (wt) => Number(wt.total_amount) || 0,
                      avg_amount: (wt) => Number(wt.avg_amount) || 0,
                    });
                    return (
                  <table className="table-compact">
                    <thead>
                      <tr>
                        <SortableTh label="Work Type" columnKey="work_type" sortKey={wtFinSort.key} sortDirection={wtFinSort.direction} sortCriteria={wtFinSort.criteria} onSort={(k) => multiSort.handleSort('rep_wt_fin', k)} />
                        <SortableTh label="Jobs" columnKey="count" align="right" sortKey={wtFinSort.key} sortDirection={wtFinSort.direction} sortCriteria={wtFinSort.criteria} onSort={(k) => multiSort.handleSort('rep_wt_fin', k)} style={{ textAlign: 'right' }} />
                        <SortableTh label="Total Invoiced" columnKey="total_amount" align="right" sortKey={wtFinSort.key} sortDirection={wtFinSort.direction} sortCriteria={wtFinSort.criteria} onSort={(k) => multiSort.handleSort('rep_wt_fin', k)} style={{ textAlign: 'right' }} />
                        <SortableTh label="Average" columnKey="avg_amount" align="right" sortKey={wtFinSort.key} sortDirection={wtFinSort.direction} sortCriteria={wtFinSort.criteria} onSort={(k) => multiSort.handleSort('rep_wt_fin', k)} style={{ textAlign: 'right' }} />
                      </tr>
                    </thead>
                    <tbody>
                      {sortedWtFin.map(wt => (
                        <tr key={wt.work_type} onClick={() => setWorkTypeFilter(wt.work_type)}>
                          <td><span className="work-type-badge">{wt.work_type}</span></td>
                          <td style={{ textAlign: 'right', fontWeight: 600 }}>{wt.count}</td>
                          <td style={{ textAlign: 'right', fontWeight: 600, color: wt.total_amount > 0 ? 'var(--success)' : 'inherit' }}>
                            {wt.total_amount > 0 ? `$${Number(wt.total_amount).toLocaleString('en-US', { minimumFractionDigits: 2 })}` : '—'}
                          </td>
                          <td style={{ textAlign: 'right', color: 'var(--text-muted)' }}>
                            {wt.avg_amount != null ? `$${Number(wt.avg_amount).toFixed(2)}` : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                    );
                  })()}
                </div>
              </div>
            </div>
          )}

          {/* DETAILED WORK ORDERS TABLE (Rendered on Custom tab or below summary) */}
          <div className="card" style={{ marginBottom: 'var(--space-xl)' }}>
            <div className="card-header">
              <div>
                <h3 className="card-title">
                  {activeTab === 'custom' ? (isBdo ? 'My Custom Filtered Work Orders' : 'Custom Filtered Work Orders') : (isBdo ? 'My Worked Work Orders' : 'Work Order Records')}
                </h3>
                <p style={{ margin: '4px 0 0', fontSize: '13px', color: 'var(--text-muted)' }}>
                  {workOrders.length} record{workOrders.length !== 1 ? 's' : ''} {isBdo ? 'worked by you ' : ''}matching current scope. Click any address to inspect all orders for that property.
                </p>
              </div>
            </div>

            {workOrders.length === 0 ? (
              <div className="empty-state">
                <div className="icon">📋</div>
                <h3>No work orders match current filters</h3>
                <p>Try adjusting date range or entity filters above.</p>
              </div>
            ) : (
              <>
                <div className="table-responsive">
                <table className="table-compact" style={{ minWidth: '1380px' }}>
                  <thead>
                    <tr>
                      <SortableTh label="WO Number" columnKey="wo_number" sortKey={woSort.sortKey} sortDirection={woSort.sortDirection} onSort={woSort.handleSort} style={{ width: '11%' }} />
                      <SortableTh label="Property Address" columnKey="address" sortKey={woSort.sortKey} sortDirection={woSort.sortDirection} onSort={woSort.handleSort} style={{ width: '19%' }} />
                      <SortableTh label="Work Type" columnKey="work_type" sortKey={woSort.sortKey} sortDirection={woSort.sortDirection} onSort={woSort.handleSort} style={{ width: '10%' }} />
                      <SortableTh label="Status" columnKey="status" sortKey={woSort.sortKey} sortDirection={woSort.sortDirection} onSort={woSort.handleSort} style={{ width: '13%' }} />
                      <SortableTh label="Client / LLC" columnKey="client_llc" sortKey={woSort.sortKey} sortDirection={woSort.sortDirection} onSort={woSort.handleSort} style={{ width: '10%' }} />
                      {isPreservation && <SortableTh label="Assigned BDO" columnKey="bdo_name" sortKey={woSort.sortKey} sortDirection={woSort.sortDirection} onSort={woSort.handleSort} style={{ width: '12%' }} />}
                      <SortableTh label="Approval Amount" columnKey="invoice_amount" align="right" sortKey={woSort.sortKey} sortDirection={woSort.sortDirection} onSort={woSort.handleSort} style={{ width: '14%', textAlign: 'right' }} />
                      <SortableTh label="Created Date" columnKey="created_at" sortKey={woSort.sortKey} sortDirection={woSort.sortDirection} onSort={woSort.handleSort} style={{ width: '11%' }} />
                    </tr>
                  </thead>
                  <tbody>
                    {woPagination.paginatedItems.map(wo => (
                      <tr key={wo.id}>
                        <td>
                          <Link href={`/work-orders/${wo.id}`} className="wo-number">
                            {wo.wo_number}
                          </Link>
                        </td>
                        <td>
                          {wo.address && wo.address.toLowerCase().includes('pending verification') ? (
                            <span
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                                fontSize: '11px',
                                padding: '2px 7px',
                                borderRadius: '6px',
                                background: 'rgba(234, 179, 8, 0.12)',
                                color: '#eab308',
                                border: '1px solid rgba(234, 179, 8, 0.3)',
                                fontWeight: 500,
                                whiteSpace: 'nowrap'
                              }}
                              title="Address not provided in MS Teams message"
                            >
                              ⚠️ Address Pending
                            </span>
                          ) : (
                            <button
                              type="button"
                              className="btn btn-ghost"
                              onClick={() => setModalAddress(wo.address)}
                              style={{
                                padding: '0',
                                textAlign: 'left',
                                fontSize: '12px',
                                color: 'var(--text-primary)',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                                cursor: 'pointer',
                                maxWidth: '100%',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                              title="Click to view all work orders done at this address"
                            >
                              <span style={{ opacity: 0.7 }}>🏠</span>
                              <span style={{ textDecoration: 'underline', textDecorationColor: 'rgba(59, 130, 246, 0.4)', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                {wo.address}
                              </span>
                            </button>
                          )}
                        </td>
                        <td>
                          <span className="work-type-badge" style={{ fontSize: '11px' }}>
                            {wo.work_type || 'Bid Request'}
                          </span>
                        </td>
                        <td>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexWrap: 'wrap' }}>
                            <span className="status-badge" data-status={wo.status} style={{ fontSize: '11px' }}>
                              {wo.status}
                            </span>
                            {wo.in_field_submitted === 1 && (
                              <span className="badge-in-field-submitted" style={{ fontSize: '9px', padding: '1px 4px' }} title="Was in-field submitted">
                                📍 In-Field
                              </span>
                            )}
                          </div>
                        </td>
                        <td>
                          <div style={{ fontSize: '12px', color: 'var(--text-primary)' }}>{wo.client_name || '—'}</div>
                          <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>{wo.llc_name || '—'}</div>
                        </td>
                        {isPreservation && (
                          <td>
                            <BdoBadge name={wo.bdo_name} />
                          </td>
                        )}
                        <td style={{ textAlign: 'right', fontWeight: 600, color: wo.invoice_amount != null ? 'var(--success)' : 'inherit' }}>
                          {wo.invoice_amount != null ? `$${Number(wo.invoice_amount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '—'}
                        </td>
                        <td style={{ fontSize: '11px', whiteSpace: 'nowrap' }}>
                          {formatDate(wo.created_at)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pagination
                currentPage={woPagination.currentPage}
                totalPages={woPagination.totalPages}
                totalItems={woPagination.totalItems}
                pageSize={woPagination.pageSize}
                onPageChange={woPagination.setCurrentPage}
                onPageSizeChange={woPagination.setPageSize}
                pageSizeOptions={[15, 25, 50, 100]}
                itemName="work orders"
              />
            </>
          )}
          </div>
        </>
      )}

      {/* Address History Modal */}
      <AddressHistoryModal
        address={modalAddress}
        isOpen={Boolean(modalAddress)}
        onClose={() => setModalAddress(null)}
      />

      {/* LLC Compliance Documents Modal */}
      {selectedDocLlc && (
        <LlcDocumentsModal
          llcId={selectedDocLlc.id}
          llcName={selectedDocLlc.name}
          onClose={() => setSelectedDocLlc(null)}
          onUpdated={fetchReport}
        />
      )}
    </>
  );
}
