'use client';

import { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import { useAuth, isAdmin } from '@/contexts/AuthContext';
import { useDepartment } from '@/contexts/DepartmentContext';
import * as XLSX from 'xlsx';
import { getUtcMinus5DateStr, formatUtcMinus5DateTime } from '@/lib/timezone';
import { SortableTh } from '@/components/SortableTh';
import { useTableSort } from '@/lib/tableSort';
import { BdoBadge } from '@/components/BdoBadge';

interface DailyMetrics {
  total_imported: number;
  total_rfo: number;
  total_non_submitted: number;
  total_persistent_submitted?: number;
  total_non_rfo: number;
  total_issue: number;
  total_approval_amount: number;
}

interface WorkOrder {
  id: number;
  wo_number: string;
  address: string;
  state?: string | null;
  status: string;
  priority: string;
  work_type: string;
  invoice_amount: number | null;
  in_field_submitted: number;
  is_issue?: number | null;
  rtv_at?: string | null;
  created_date: string;
  created_at: string;
  rfo_date: string | null;
  due_date: string | null;
  issue_type: string | null;
  cancellation_status?: string | null;
  cancellation_reason?: string | null;
  client_name: string | null;
  llc_name: string | null;
  bdo_name: string | null;
  cro_name: string | null;
}

type PreservationCategory = 'Ready For Office' | 'RTV' | 'Need to Assign' | 'Issue';

function formatDateOnly(val?: string | null): string {
  if (!val) return '';
  const trimmed = String(val).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) {
    return trimmed.slice(0, 10);
  }
  return '';
}

function getPreservationCategory(wo: WorkOrder): PreservationCategory {
  if (
    wo.status === 'Issue' ||
    (wo.is_issue === 1 && !['Submitted', 'Re-Submitted', 'Re-submitted', 'Cancelled'].includes(wo.status))
  ) {
    return 'Issue';
  }
  if (wo.status === 'RTV') {
    return 'RTV';
  }
  if (wo.status === 'Need to Assign' || (wo.status === 'In field Submission' && !wo.bdo_name)) {
    return 'Need to Assign';
  }
  return 'Ready For Office';
}

function getCategoryBadgeStyle(cat: PreservationCategory): React.CSSProperties {
  switch (cat) {
    case 'Issue':
      return { background: 'rgba(239, 68, 68, 0.15)', color: '#ef4444', border: '1px solid rgba(239, 68, 68, 0.35)' };
    case 'RTV':
      return { background: 'rgba(245, 158, 11, 0.15)', color: '#f59e0b', border: '1px solid rgba(245, 158, 11, 0.35)' };
    case 'Need to Assign':
      return { background: 'rgba(168, 85, 247, 0.15)', color: '#c084fc', border: '1px solid rgba(168, 85, 247, 0.35)' };
    default:
      return { background: 'rgba(16, 185, 129, 0.14)', color: '#10b981', border: '1px solid rgba(16, 185, 129, 0.3)' };
  }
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

interface StatusDef {
  id: string;
  name: string;
  shortDesc: string;
}

interface StatusCategoryDef {
  key: string;
  label: string;
  icon: string;
  color: string;
  lightBg: string;
  borderColor: string;
  badgeBg: string;
  statuses: StatusDef[];
}

const BDO_STATUS_CATEGORIES: StatusCategoryDef[] = [
  {
    key: 'submission',
    label: 'Submission & Approvals',
    icon: '📤',
    color: '#10b981',
    lightBg: 'rgba(16, 185, 129, 0.08)',
    borderColor: 'rgba(16, 185, 129, 0.25)',
    badgeBg: 'rgba(16, 185, 129, 0.18)',
    statuses: [
      { id: 'Submitted', name: 'Submitted', shortDesc: 'Client submission' },
      { id: 'Re-Submitted', name: 'Re-Submitted', shortDesc: 'Revised submission' },
      { id: 'Completion, Submitted Only', name: 'Completion, Submitted Only', shortDesc: 'Direct completion' },
      { id: 'TETP', name: 'TETP', shortDesc: 'Escalation / 3rd party' },
      { id: 'Waiting For Conjunction', name: 'Waiting For Conjunction', shortDesc: 'Conjunction hold' },
      { id: 'Submitted & No charge on V360', name: 'Submitted & No charge on V360', shortDesc: 'Submitted · V360 no charge' },
      { id: 'Vendor Submitted, Holding Contractor Invoice', name: 'Vendor Submitted, Holding Contractor Invoice', shortDesc: 'Holding contractor invoice' },
    ]
  },
  {
    key: 'follow_up',
    label: 'Follow Up',
    icon: '🔔',
    color: '#f59e0b',
    lightBg: 'rgba(245, 158, 11, 0.08)',
    borderColor: 'rgba(245, 158, 11, 0.25)',
    badgeBg: 'rgba(245, 158, 11, 0.18)',
    statuses: [
      { id: 'Saved & Follow Up', name: 'Saved & Follow Up', shortDesc: 'Mandatory CRO follow-up' },
      { id: 'Completion, Submitted, and Followup', name: 'Completion, Submitted, and Followup', shortDesc: 'Submitted with follow-up' },
      { id: 'Follow Up', name: 'Follow Up', shortDesc: 'Standard follow-up queue' },
    ]
  },
  {
    key: 'general_progress',
    label: 'General Progress',
    icon: '⚡',
    color: '#6366f1',
    lightBg: 'rgba(99, 102, 241, 0.08)',
    borderColor: 'rgba(99, 102, 241, 0.25)',
    badgeBg: 'rgba(99, 102, 241, 0.18)',
    statuses: [
      { id: 'In Progress', name: 'In Progress', shortDesc: 'Actively in BDO work' },
      { id: 'Not in Action', name: 'Not in Action', shortDesc: 'Assigned to BDO, awaiting start' },
      { id: 'RTV', name: 'RTV', shortDesc: 'Returned to vendor' },
    ]
  },
  {
    key: 'in_field',
    label: 'In-Field Workflow',
    icon: '📍',
    color: '#06b6d4',
    lightBg: 'rgba(6, 182, 212, 0.08)',
    borderColor: 'rgba(6, 182, 212, 0.25)',
    badgeBg: 'rgba(6, 182, 212, 0.18)',
    statuses: [
      { id: 'In field Submission', name: 'In field Submission', shortDesc: 'Dispatched for in-field prep' },
      { id: 'In field Submitted', name: 'In field Submitted', shortDesc: 'Field prep complete' },
    ]
  }
];

export default function DailyReportingPage() {
  const { user } = useAuth();
  const { activeDepartment } = useDepartment();
  const isPreservation = !activeDepartment || activeDepartment === 'PRESERVATION';

  const todayStr = useMemo(() => getUtcMinus5DateStr(), []);
  const [selectedDate, setSelectedDate] = useState<string>(todayStr);
  const [activeMetric, setActiveMetric] = useState<string>('all');
  const [selectedLlc, setSelectedLlc] = useState<string>('ALL');
  const [availableLlcs, setAvailableLlcs] = useState<{ id: number; name: string }[]>([]);
  const [llcName, setLlcName] = useState<string>('All LLCs');
  const [activeView, setActiveView] = useState<'work_orders' | 'events'>('work_orders');
  const [searchQuery, setSearchQuery] = useState('');
  
  const [loading, setLoading] = useState(true);
  const [metrics, setMetrics] = useState<DailyMetrics | null>(null);
  const [statusCounts, setStatusCounts] = useState<Record<string, number>>({});
  const [statusGroupTotals, setStatusGroupTotals] = useState<Record<string, number>>({});
  const [activeStatusCategory, setActiveStatusCategory] = useState<string>('all');
  const [isStatusSectionExpanded, setIsStatusSectionExpanded] = useState<boolean>(true);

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

  const fetchDailyReport = async (date: string, metric: string, llc: string) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const dept = activeDepartment || 'PRESERVATION';
      const res = await fetch(`/api/reports/daily?date=${date}&metric=${metric}&department=${dept}&llc=${encodeURIComponent(llc)}`);
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || 'Failed to fetch daily report');
      }
      const data = await res.json();
      setMetrics(data.metrics);
      setStatusCounts(data.status_counts || {});
      setStatusGroupTotals(data.status_group_totals || {});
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
      fetchDailyReport(selectedDate, activeMetric, selectedLlc);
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
      (wo.state && wo.state.toLowerCase().includes(q)) ||
      (wo.client_name && wo.client_name.toLowerCase().includes(q)) ||
      (wo.llc_name && wo.llc_name.toLowerCase().includes(q)) ||
      (wo.bdo_name && wo.bdo_name.toLowerCase().includes(q)) ||
      (wo.cro_name && wo.cro_name.toLowerCase().includes(q)) ||
      (wo.work_type && wo.work_type.toLowerCase().includes(q)) ||
      (wo.status && wo.status.toLowerCase().includes(q)) ||
      getPreservationCategory(wo).toLowerCase().includes(q)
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
      llc_client: (wo) => `${wo.llc_name || ''} ${wo.client_name || ''}`.trim(),
      work_type: (wo) => wo.work_type || 'Bid Request',
      category: (wo) => getPreservationCategory(wo),
      created_date: (wo) => formatDateOnly(wo.created_date || wo.created_at) || null,
      rfo_date: (wo) => formatDateOnly(wo.rfo_date) || null,
      due_date: (wo) => formatDateOnly(wo.due_date) || null,
      address: (wo) => wo.address || '',
      state: (wo) => wo.state || null,
      bdo_name: (wo) => wo.bdo_name || null,
      status: (wo) => wo.status,
      client_llc: (wo) => `${wo.client_name || ''} ${wo.llc_name || ''}`.trim(),
      invoice_amount: (wo) => (wo.invoice_amount != null ? Number(wo.invoice_amount) : null),
      created_rfo: (wo) => wo.rfo_date || wo.created_date || wo.created_at,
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

    // Summary sheet
    if (metrics) {
      const summaryRows: { Metric: string; Value: string | number }[] = [
        { Metric: 'Report Date', Value: selectedDate },
        { Metric: 'LLC Entity', Value: llcName },
        { Metric: 'Total Work Orders Imported', Value: metrics.total_imported },
        { Metric: 'Total RFO', Value: metrics.total_rfo },
        { Metric: 'Total Non Submitted', Value: metrics.total_non_submitted },
        { Metric: 'Holding Submissions (Persistent until changed)', Value: metrics.total_persistent_submitted ?? metrics.total_non_rfo },
        { Metric: 'Total Issue', Value: metrics.total_issue },
        { Metric: 'Total Approval Amount ($)', Value: metrics.total_approval_amount },
        { Metric: '----------------------------------------', Value: '--------------------' },
        { Metric: 'BDO Status Pipeline Breakdown', Value: '' },
      ];

      for (const cat of BDO_STATUS_CATEGORIES) {
        summaryRows.push({ Metric: `[Group] ${cat.label} Total`, Value: statusGroupTotals[cat.key] || 0 });
        for (const st of cat.statuses) {
          summaryRows.push({ Metric: `  • ${st.name}`, Value: statusCounts[st.id] || 0 });
        }
      }
      if (typeof statusCounts['Need to Assign'] === 'number') {
        summaryRows.push({ Metric: '[Queue] Need to Assign (Unassigned)', Value: statusCounts['Need to Assign'] });
      }

      const wsSum = XLSX.utils.json_to_sheet(summaryRows);
      wsSum['!cols'] = [{ wch: 45 }, { wch: 22 }];
      XLSX.utils.book_append_sheet(wb, wsSum, 'Daily Summary');
    }

    // Work Orders sheet
    const exportSourceWos = woSort.sortedItems;
    const woRows = isPreservation
      ? exportSourceWos.map(wo => ({
          'WO Number': wo.wo_number,
          'LLC & Client': [wo.llc_name, wo.client_name].filter(Boolean).join(' / ') || '—',
          'Work Type': wo.work_type || 'Bid Request',
          'Category': getPreservationCategory(wo),
          'Date Created': formatDateOnly(wo.created_date || wo.created_at) || '—',
          'RFO Date': formatDateOnly(wo.rfo_date) || '—',
          'Due Date': formatDateOnly(wo.due_date) || '—',
          'Address': wo.address || '—',
          'State': wo.state || '—',
          'Assigned BDO': wo.bdo_name || 'Unassigned',
          'Status (BDO progress)': wo.status,
        }))
      : exportSourceWos.map(wo => ({
          'WO Number': wo.wo_number,
          'Property Address': wo.address,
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

    // Events sheet
    const evRows = filteredEvents.map(ev => ({
      'Timestamp (US UTC-5)': formatUtcMinus5DateTime(ev.created_at, { shortTz: true }),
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
    XLSX.writeFile(wb, `Daily_Reporting_${safeLlc}_${selectedDate}.xlsx`);
  };

  const handleExportCsv = () => {
    const safeLlc = selectedLlc === 'ALL' ? '' : `${llcName.replace(/[^a-zA-Z0-9]/g, '_')}_`;
    if (activeView === 'events') {
      const headers = ['Timestamp', 'WO Number', 'Action', 'Old Status', 'New Status', 'User', 'Details'];
      const rows = filteredEvents.map(ev => [
        `"${formatUtcMinus5DateTime(ev.created_at, { shortTz: true })}"`,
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
      a.download = `Daily_Events_${safeLlc}${selectedDate}.csv`;
      a.click();
    } else {
      const exportSourceWos = woSort.sortedItems;
      const headers = isPreservation
        ? [
            'WO Number',
            'LLC & Client',
            'Work Type',
            'Category',
            'Date Created',
            'RFO Date',
            'Due Date',
            'Address',
            'State',
            'Assigned BDO',
            'Status (BDO progress)',
          ]
        : ['WO Number', 'Address', 'Client', 'LLC', 'Work Type', 'Approval Amount', 'Status', 'Priority', 'Assigned BDO', 'Assigned CRO', 'RFO Date', 'Due Date'];
      const rows = isPreservation
        ? exportSourceWos.map(wo => [
            wo.wo_number,
            `"${([wo.llc_name, wo.client_name].filter(Boolean).join(' / ') || '—').replace(/"/g, '""')}"`,
            `"${(wo.work_type || 'Bid Request').replace(/"/g, '""')}"`,
            getPreservationCategory(wo),
            formatDateOnly(wo.created_date || wo.created_at),
            formatDateOnly(wo.rfo_date),
            formatDateOnly(wo.due_date),
            `"${(wo.address || '').replace(/"/g, '""')}"`,
            wo.state || '',
            `"${(wo.bdo_name || 'Unassigned').replace(/"/g, '""')}"`,
            `"${(wo.status || '').replace(/"/g, '""')}"`,
          ])
        : exportSourceWos.map(wo => [
            wo.wo_number,
            `"${(wo.address || '').replace(/"/g, '""')}"`,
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
      a.download = `Daily_Work_Orders_${safeLlc}${selectedDate}.csv`;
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
            Daily Reporting is strictly restricted to HOD, Manager, and BDO Manager.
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
              <span className="tag" style={{ background: 'rgba(99, 102, 241, 0.15)', color: 'var(--accent-primary-hover)' }}>
                Preservation Department
              </span>
              <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Daily Situation & Event Audit</span>
            </div>
            <h1 className="page-title">Daily Operations Reporting</h1>
            <p className="page-subtitle">
              Point-in-time situation report of work orders, operational throughput, and full system event tracking for {formattedDateHeader}
              {selectedLlc !== 'ALL' && (
                <> • Scoped to LLC: <strong style={{ color: 'var(--accent-primary-hover)' }}>{llcName}</strong></>
              )}
            </p>
          </div>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <Link href="/reports/pp" className="btn btn-secondary" style={{ textDecoration: 'none' }}>
              📑 P&P Reporting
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

      {/* KPI Cards: The 5 Requested Core Metrics + Approval Total */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
          gap: '12px',
          marginBottom: 'var(--space-xl)',
        }}
      >
        {/* Metric 1: Total WO imported */}
        <div
          className="card"
          onClick={() => setActiveMetric(activeMetric === 'imported' ? 'all' : 'imported')}
          style={{
            padding: '16px',
            textAlign: 'center',
            cursor: 'pointer',
            borderColor: activeMetric === 'imported' ? 'var(--accent-primary)' : 'rgba(99, 102, 241, 0.2)',
            background: activeMetric === 'imported' ? 'rgba(99, 102, 241, 0.1)' : 'var(--bg-card)',
            transition: 'all 0.15s ease',
          }}
        >
          <div style={{ fontSize: '11px', color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase' }}>
            Total WO Imported
          </div>
          <div style={{ fontSize: '28px', fontWeight: 800, color: 'var(--accent-primary)', marginTop: '4px' }}>
            {metrics ? metrics.total_imported : '—'}
          </div>
          <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>
            Imported on {selectedDate}
          </div>
        </div>

        {/* Metric 2: Total RFO */}
        <div
          className="card"
          onClick={() => setActiveMetric(activeMetric === 'rfo' ? 'all' : 'rfo')}
          style={{
            padding: '16px',
            textAlign: 'center',
            cursor: 'pointer',
            borderColor: activeMetric === 'rfo' ? '#10b981' : 'rgba(16, 185, 129, 0.2)',
            background: activeMetric === 'rfo' ? 'rgba(16, 185, 129, 0.1)' : 'var(--bg-card)',
            transition: 'all 0.15s ease',
          }}
        >
          <div style={{ fontSize: '11px', color: '#34d399', fontWeight: 600, textTransform: 'uppercase' }}>
            Total RFO
          </div>
          <div style={{ fontSize: '28px', fontWeight: 800, color: '#10b981', marginTop: '4px' }}>
            {metrics ? metrics.total_rfo : '—'}
          </div>
          <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>
            Marked RFO on date
          </div>
        </div>

        {/* Metric 3: Total Non submitted */}
        <div
          className="card"
          onClick={() => setActiveMetric(activeMetric === 'non_submitted' ? 'all' : 'non_submitted')}
          style={{
            padding: '16px',
            textAlign: 'center',
            cursor: 'pointer',
            borderColor: activeMetric === 'non_submitted' ? '#f59e0b' : 'rgba(245, 158, 11, 0.2)',
            background: activeMetric === 'non_submitted' ? 'rgba(245, 158, 11, 0.1)' : 'var(--bg-card)',
            transition: 'all 0.15s ease',
          }}
        >
          <div style={{ fontSize: '11px', color: '#fbbf24', fontWeight: 600, textTransform: 'uppercase' }}>
            Total Non Submitted
          </div>
          <div style={{ fontSize: '28px', fontWeight: 800, color: '#f59e0b', marginTop: '4px' }}>
            {metrics ? metrics.total_non_submitted : '—'}
          </div>
          <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>
            Not in Action ➔ Pre-submission
          </div>
        </div>

        {/* Metric 4: Holding Submissions (TETP, Conjunction, V360, Holding Invoice, Completion Only) */}
        <div
          className="card"
          onClick={() => setActiveMetric(activeMetric === 'persistent_submitted' ? 'all' : 'persistent_submitted')}
          style={{
            padding: '16px',
            textAlign: 'center',
            cursor: 'pointer',
            borderColor: activeMetric === 'persistent_submitted' || activeMetric === 'non_rfo' ? '#c084fc' : 'rgba(168, 85, 247, 0.2)',
            background: activeMetric === 'persistent_submitted' || activeMetric === 'non_rfo' ? 'rgba(168, 85, 247, 0.1)' : 'var(--bg-card)',
            transition: 'all 0.15s ease',
          }}
          title="Work orders in holding submitted statuses: Completion Only, TETP, Waiting For Conjunction, Submitted & No charge on V360, and Holding Contractor Invoice. Persistent until status changes."
        >
          <div style={{ fontSize: '11px', color: '#c084fc', fontWeight: 600, textTransform: 'uppercase' }}>
            Holding Submissions
          </div>
          <div style={{ fontSize: '28px', fontWeight: 800, color: '#a855f7', marginTop: '4px' }}>
            {metrics ? (metrics.total_persistent_submitted ?? metrics.total_non_rfo) : '—'}
          </div>
          <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>
            TETP · Conjunction · Holding
          </div>
        </div>

        {/* Metric 5: Total Issue */}
        <div
          className="card"
          onClick={() => setActiveMetric(activeMetric === 'issue' ? 'all' : 'issue')}
          style={{
            padding: '16px',
            textAlign: 'center',
            cursor: 'pointer',
            borderColor: activeMetric === 'issue' ? '#ef4444' : 'rgba(239, 68, 68, 0.2)',
            background: activeMetric === 'issue' ? 'rgba(239, 68, 68, 0.1)' : 'var(--bg-card)',
            transition: 'all 0.15s ease',
          }}
        >
          <div style={{ fontSize: '11px', color: '#f87171', fontWeight: 600, textTransform: 'uppercase' }}>
            Total Issue
          </div>
          <div style={{ fontSize: '28px', fontWeight: 800, color: '#ef4444', marginTop: '4px' }}>
            {metrics ? metrics.total_issue : '—'}
          </div>
          <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>
            Active / Logged Issues
          </div>
        </div>

        {/* Approval Amount */}
        <div
          className="card"
          style={{
            padding: '16px',
            textAlign: 'center',
            borderColor: 'rgba(59, 130, 246, 0.2)',
            background: 'var(--bg-card)',
          }}
        >
          <div style={{ fontSize: '11px', color: '#60a5fa', fontWeight: 600, textTransform: 'uppercase' }}>
            Daily Approval Amount
          </div>
          <div style={{ fontSize: '24px', fontWeight: 800, color: '#3b82f6', marginTop: '4px' }}>
            ${Number(metrics ? metrics.total_approval_amount : 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
          <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>
            Approval value volume
          </div>
        </div>
      </div>

      {/* BDO Assigned Status Pipeline Breakdown (Preservation Workflow) */}
      <div className="card no-print" style={{ padding: '16px 20px', marginBottom: 'var(--space-xl)', background: 'var(--bg-card)' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px', marginBottom: isStatusSectionExpanded ? '16px' : '0' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div style={{
              width: '34px',
              height: '34px',
              borderRadius: '8px',
              background: 'rgba(99, 102, 241, 0.15)',
              color: 'var(--accent-primary-hover)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '16px',
            }}>
              🔄
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 700 }}>
                  BDO Assigned Status Pipeline
                </h3>
                <span className="tag" style={{ background: 'rgba(99, 102, 241, 0.15)', color: 'var(--accent-primary-hover)', fontSize: '11px', padding: '2px 8px' }}>
                  15 Statuses
                </span>
                {typeof statusCounts['Need to Assign'] === 'number' && (
                  <span
                    onClick={() => setActiveMetric(activeMetric === 'status:Need to Assign' ? 'all' : 'status:Need to Assign')}
                    style={{
                      cursor: 'pointer',
                      fontSize: '11px',
                      padding: '2px 8px',
                      borderRadius: '12px',
                      background: activeMetric === 'status:Need to Assign' ? 'var(--warning-bg)' : 'var(--tint-badge-bg)',
                      border: '1px solid var(--warning)',
                      color: 'var(--warning)',
                      fontWeight: 600,
                    }}
                    title="Click to view unassigned work orders waiting for BDO assignment"
                  >
                    Unassigned Queue: <strong>{statusCounts['Need to Assign']}</strong>
                  </span>
                )}
              </div>
              <p style={{ margin: 0, fontSize: '12px', color: 'var(--text-muted)' }}>
                Point-in-time breakdown across all BDO status transition options for {formattedDateHeader}
              </p>
            </div>
          </div>

          {/* Controls: Category Filter Tabs & Collapse/Expand */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            {/* Category Filter Pills */}
            <div style={{ display: 'flex', gap: '4px', background: 'var(--tint-bg)', padding: '4px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--tint-border)', boxShadow: 'var(--tint-card-shadow)', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => setActiveStatusCategory('all')}
                style={{
                  background: activeStatusCategory === 'all' ? 'var(--accent-primary)' : 'transparent',
                  color: activeStatusCategory === 'all' ? '#fff' : 'var(--text-secondary)',
                  border: 'none',
                  padding: '4px 10px',
                  borderRadius: '4px',
                  fontSize: '11px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                }}
              >
                All (15)
              </button>
              {BDO_STATUS_CATEGORIES.map(cat => {
                const catCount = statusGroupTotals[cat.key] || 0;
                const isCatActive = activeStatusCategory === cat.key;
                return (
                  <button
                    key={cat.key}
                    type="button"
                    onClick={() => setActiveStatusCategory(isCatActive ? 'all' : cat.key)}
                    style={{
                      background: isCatActive ? cat.color : 'transparent',
                      color: isCatActive ? '#ffffff' : 'var(--text-secondary)',
                      border: 'none',
                      padding: '4px 8px',
                      borderRadius: '4px',
                      fontSize: '11px',
                      fontWeight: 600,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '4px',
                      transition: 'all 0.15s ease',
                    }}
                  >
                    <span>{cat.icon}</span>
                    <span>{cat.label}</span>
                    <span style={{
                      background: isCatActive ? 'rgba(0,0,0,0.25)' : 'var(--tint-badge-bg)',
                      color: isCatActive ? '#ffffff' : 'var(--tint-badge-color)',
                      padding: '1px 5px',
                      borderRadius: '10px',
                      fontSize: '10px',
                      fontWeight: 700,
                    }}>
                      {catCount}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Collapse / Expand Toggle */}
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setIsStatusSectionExpanded(!isStatusSectionExpanded)}
              style={{ fontSize: '11px', padding: '4px 10px', color: 'var(--text-secondary)' }}
              title={isStatusSectionExpanded ? 'Collapse status breakdown' : 'Expand status breakdown'}
            >
              {isStatusSectionExpanded ? '▲ Collapse' : '▼ Expand'}
            </button>
          </div>
        </div>

        {/* Collapsible Content */}
        {isStatusSectionExpanded && (
          <div style={{
            display: 'grid',
            gridTemplateColumns: (activeStatusCategory === 'all'
              ? 'repeat(auto-fit, minmax(270px, 1fr))'
              : '1fr'),
            gap: '14px',
            marginTop: '8px',
          }}>
            {(activeStatusCategory === 'all'
              ? BDO_STATUS_CATEGORIES
              : BDO_STATUS_CATEGORIES.filter(c => c.key === activeStatusCategory)
            ).map(category => {
              const groupTotal = statusGroupTotals[category.key] || 0;
              const isGroupFiltered = activeMetric === `status_group:${category.key}`;

              return (
                <div
                  key={category.key}
                  style={{
                    background: 'var(--bg-card)',
                    border: `1px solid ${isGroupFiltered ? category.color : category.borderColor}`,
                    boxShadow: isGroupFiltered ? `0 0 0 1px ${category.color}` : 'var(--shadow-sm)',
                    borderRadius: 'var(--radius-md)',
                    padding: '12px 14px',
                    display: 'flex',
                    flexDirection: 'column',
                    transition: 'all 0.2s ease',
                  }}
                >
                  {/* Category Header */}
                  <div style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginBottom: '10px',
                    paddingBottom: '8px',
                    borderBottom: `1px solid ${category.borderColor}`,
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <span style={{ fontSize: '14px' }}>{category.icon}</span>
                      <span style={{ fontSize: '13px', fontWeight: 700, color: category.color }}>
                        {category.label}
                      </span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <button
                        type="button"
                        onClick={() => {
                          const groupFilter = `status_group:${category.key}`;
                          setActiveMetric(activeMetric === groupFilter ? 'all' : groupFilter);
                        }}
                        style={{
                          fontSize: '10px',
                          padding: '2px 6px',
                          borderRadius: '4px',
                          border: `1px solid ${category.borderColor}`,
                          color: isGroupFiltered ? '#fff' : category.color,
                          background: isGroupFiltered ? category.color : 'transparent',
                          cursor: 'pointer',
                          fontWeight: 600,
                          transition: 'all 0.15s ease',
                        }}
                        title={`Filter all ${category.label} orders (${groupTotal})`}
                      >
                        {isGroupFiltered ? '✓ Filtering Group' : 'Filter Group'}
                      </button>
                      <span style={{
                        background: category.badgeBg,
                        color: category.color,
                        fontSize: '11px',
                        fontWeight: 800,
                        padding: '2px 7px',
                        borderRadius: '12px',
                      }}>
                        {groupTotal}
                      </span>
                    </div>
                  </div>

                  {/* Status Mini Cards Grid */}
                  <div style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))',
                    gap: '8px',
                  }}>
                    {category.statuses.map(status => {
                      const count = statusCounts[status.id] || 0;
                      const isSelected = activeMetric === `status:${status.id}` || activeMetric === status.id;
                      const hasCount = count > 0;

                      return (
                        <div
                          key={status.id}
                          onClick={() => {
                            const nextMetric = isSelected ? 'all' : `status:${status.id}`;
                            setActiveMetric(nextMetric);
                          }}
                          style={{
                            background: isSelected
                              ? category.lightBg
                              : 'var(--tint-card-bg)',
                            border: `1px solid ${isSelected ? category.color : (hasCount ? category.borderColor : 'var(--border-secondary)')}`,
                            boxShadow: isSelected ? `0 0 0 1px ${category.color}, 0 4px 12px ${category.lightBg}` : 'none',
                            borderRadius: 'var(--radius-sm)',
                            padding: '9px 10px',
                            textAlign: 'center',
                            cursor: 'pointer',
                            transition: 'all 0.15s ease',
                            position: 'relative',
                          }}
                          title={`${status.name}: ${status.shortDesc} (${count} work orders)`}
                        >
                          {isSelected && (
                            <div style={{
                              position: 'absolute',
                              top: '3px',
                              right: '5px',
                              fontSize: '10px',
                              color: category.color,
                              fontWeight: 800,
                            }}>
                              ✓
                            </div>
                          )}
                          <div style={{
                            fontSize: '10px',
                            fontWeight: 700,
                            color: isSelected ? category.color : (hasCount ? 'var(--text-secondary)' : 'var(--text-muted)'),
                            textTransform: 'uppercase',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            letterSpacing: '0.2px',
                          }} title={status.name}>
                            {status.name}
                          </div>
                          <div style={{
                            fontSize: '19px',
                            fontWeight: 800,
                            color: hasCount ? category.color : 'var(--text-muted)',
                            marginTop: '2px',
                            lineHeight: 1.2,
                          }}>
                            {count}
                          </div>
                          <div style={{
                            fontSize: '9px',
                            color: 'var(--text-muted)',
                            marginTop: '2px',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}>
                            {status.shortDesc}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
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
              📋 Work Orders ({filteredWorkOrders.length})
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
                {activeMetric.startsWith('status:') ? (
                  <>Status: <strong>{activeMetric.slice(7)}</strong> ({filteredWorkOrders.length})</>
                ) : activeMetric.startsWith('status_group:') ? (
                  <>Category: <strong>{BDO_STATUS_CATEGORIES.find(c => c.key === activeMetric.slice(13))?.label || activeMetric.slice(13)}</strong> ({filteredWorkOrders.length})</>
                ) : (
                  <>Metric: <strong>{activeMetric.replace('_', ' ')}</strong></>
                )}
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
              placeholder={activeView === 'events' ? "🔍 Search events, actions, or WO#..." : "🔍 Search work orders, address, client..."}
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
              <h3>No work orders found for {selectedDate}{selectedLlc !== 'ALL' ? ` (${llcName})` : ''}</h3>
              <p style={{ color: 'var(--text-muted)' }}>Try selecting a different date, changing the LLC filter, or clearing the metric filter.</p>
            </div>
          ) : (
            <>
              <div className="table-responsive">
                {isPreservation ? (
                  <table className="table-compact" style={{ minWidth: '1620px' }}>
                    <thead>
                      <tr>
                        <SortableTh label="WO Number" columnKey="wo_number" sortKey={woSort.sortKey} sortDirection={woSort.sortDirection} onSort={woSort.handleSort} style={{ width: '9%' }} />
                        <SortableTh label="LLC & Client" columnKey="llc_client" sortKey={woSort.sortKey} sortDirection={woSort.sortDirection} onSort={woSort.handleSort} style={{ width: '11%' }} />
                        <SortableTh label="Work Type" columnKey="work_type" sortKey={woSort.sortKey} sortDirection={woSort.sortDirection} onSort={woSort.handleSort} style={{ width: '9%' }} />
                        <SortableTh label="Category" columnKey="category" sortKey={woSort.sortKey} sortDirection={woSort.sortDirection} onSort={woSort.handleSort} style={{ width: '10%' }} />
                        <SortableTh label="Date Created" columnKey="created_date" sortKey={woSort.sortKey} sortDirection={woSort.sortDirection} onSort={woSort.handleSort} style={{ width: '8%' }} />
                        <SortableTh label="RFO Date" columnKey="rfo_date" sortKey={woSort.sortKey} sortDirection={woSort.sortDirection} onSort={woSort.handleSort} style={{ width: '7%' }} />
                        <SortableTh label="Due Date" columnKey="due_date" sortKey={woSort.sortKey} sortDirection={woSort.sortDirection} onSort={woSort.handleSort} style={{ width: '7%' }} />
                        <SortableTh label="Address" columnKey="address" sortKey={woSort.sortKey} sortDirection={woSort.sortDirection} onSort={woSort.handleSort} style={{ width: '15%' }} />
                        <SortableTh label="State" columnKey="state" sortKey={woSort.sortKey} sortDirection={woSort.sortDirection} onSort={woSort.handleSort} style={{ width: '5%' }} />
                        <SortableTh label="Assigned BDO" columnKey="bdo_name" sortKey={woSort.sortKey} sortDirection={woSort.sortDirection} onSort={woSort.handleSort} style={{ width: '9%' }} />
                        <SortableTh label="Status (BDO progress)" columnKey="status" sortKey={woSort.sortKey} sortDirection={woSort.sortDirection} onSort={woSort.handleSort} style={{ width: '10%' }} />
                      </tr>
                    </thead>
                    <tbody>
                      {paginatedWorkOrders.map(wo => {
                        const category = getPreservationCategory(wo);
                        const dateCreated = formatDateOnly(wo.created_date || wo.created_at) || '—';
                        const rfoDate = formatDateOnly(wo.rfo_date) || '—';
                        const dueDate = formatDateOnly(wo.due_date) || '—';
                        return (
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
                              <div style={{ fontWeight: 600, fontSize: '12px', color: 'var(--text-primary)' }}>{wo.llc_name || '—'}</div>
                              <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{wo.client_name || '—'}</div>
                            </td>
                            <td>
                              <span className="work-type-badge" style={{ fontSize: '11px' }}>
                                {wo.work_type || 'Bid Request'}
                              </span>
                            </td>
                            <td>
                              <span
                                className="tag"
                                style={{
                                  fontSize: '11px',
                                  fontWeight: 700,
                                  whiteSpace: 'nowrap',
                                  ...getCategoryBadgeStyle(category),
                                }}
                              >
                                {category}
                              </span>
                            </td>
                            <td style={{ fontSize: '12px', color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
                              {dateCreated}
                            </td>
                            <td style={{ fontSize: '12px', color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
                              {rfoDate}
                            </td>
                            <td style={{ fontSize: '12px', color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
                              {dueDate}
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
                            <td style={{ whiteSpace: 'normal', minWidth: 0 }}>
                              <span
                                className="status-badge"
                                data-status={wo.status}
                                title={wo.status}
                                style={{ fontSize: '11px', whiteSpace: 'normal', lineHeight: 1.3, maxWidth: '100%', alignItems: 'flex-start', textAlign: 'left', wordBreak: 'break-word' }}
                              >
                                {wo.status}
                              </span>
                              {wo.issue_type && (
                                <span className="tag" style={{ background: 'rgba(239, 68, 68, 0.15)', color: '#ef4444', fontSize: '10px', marginLeft: '4px' }}>
                                  {wo.issue_type}
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                ) : (
                  <table className="table-compact" style={{ minWidth: '1380px' }}>
                    <thead>
                      <tr>
                        <SortableTh label="WO Number" columnKey="wo_number" sortKey={woSort.sortKey} sortDirection={woSort.sortDirection} onSort={woSort.handleSort} style={{ width: '11%' }} />
                        <SortableTh label="Property Address" columnKey="address" sortKey={woSort.sortKey} sortDirection={woSort.sortDirection} onSort={woSort.handleSort} style={{ width: '19%' }} />
                        <SortableTh label="Work Type" columnKey="work_type" sortKey={woSort.sortKey} sortDirection={woSort.sortDirection} onSort={woSort.handleSort} style={{ width: '10%' }} />
                        <SortableTh label="Status" columnKey="status" sortKey={woSort.sortKey} sortDirection={woSort.sortDirection} onSort={woSort.handleSort} style={{ width: '12%' }} />
                        <SortableTh label="Client / LLC" columnKey="client_llc" sortKey={woSort.sortKey} sortDirection={woSort.sortDirection} onSort={woSort.handleSort} style={{ width: '10%' }} />
                        <SortableTh label="Assigned BDO" columnKey="bdo_name" sortKey={woSort.sortKey} sortDirection={woSort.sortDirection} onSort={woSort.handleSort} style={{ width: '12%' }} />
                        <SortableTh label="Approval Amount" columnKey="invoice_amount" align="right" sortKey={woSort.sortKey} sortDirection={woSort.sortDirection} onSort={woSort.handleSort} style={{ width: '14%', textAlign: 'right' }} />
                        <SortableTh label="Created / RFO" columnKey="created_rfo" sortKey={woSort.sortKey} sortDirection={woSort.sortDirection} onSort={woSort.handleSort} style={{ width: '12%' }} />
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
                            <span style={{ fontSize: '13px', color: 'var(--text-primary)' }}>{wo.address}</span>
                          </td>
                          <td>
                            <span className="work-type-badge" style={{ fontSize: '11px' }}>
                              {wo.work_type || 'Bid Request'}
                            </span>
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
                            <span style={{ fontSize: '12px', color: wo.bdo_name ? 'var(--text-primary)' : 'var(--text-muted)' }}>
                              {wo.bdo_name ? `👤 ${wo.bdo_name}` : 'Unassigned'}
                            </span>
                          </td>
                          <td style={{ textAlign: 'right', fontWeight: 600, color: wo.invoice_amount != null ? 'var(--success)' : 'inherit' }}>
                            {wo.invoice_amount != null ? `$${Number(wo.invoice_amount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '—'}
                          </td>
                          <td>
                            <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                              {wo.rfo_date ? `RFO: ${wo.rfo_date.split('T')[0]}` : `Created: ${(wo.created_date || wo.created_at || '').split('T')[0]}`}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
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
          /* Events Audit Log View */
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
                        {formatUtcMinus5DateTime(ev.created_at, { shortTz: true })}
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
