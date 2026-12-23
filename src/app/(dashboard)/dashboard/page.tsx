'use client';

import { useState, useEffect, useCallback } from 'react';
import { useAuth, isAdmin, isHod } from '@/contexts/AuthContext';
import { useDepartment } from '@/contexts/DepartmentContext';
import Link from 'next/link';
import { useTableSort } from '@/lib/tableSort';
import { SortableTh } from '@/components/SortableTh';
import { BdoBadge } from '@/components/BdoBadge';
import CommunicationKpis from '@/components/CommunicationKpis';
import Pagination, { usePagination, PaginatedTableSection } from '@/components/Pagination';
import ResidentialDevDashboard from '@/components/ResidentialDevDashboard';
import CommercialDashboard from '@/components/CommercialDashboard';
import ItSystemsDashboard from '@/components/ItSystemsDashboard';
import { formatUtcMinus5DateTime, formatUtcMinus5Date, parseUsEasternToEpochMs } from '@/lib/timezone';

type Stats = {
  total: number;
  pendingRfo: number;
  needToAssign: number;
  notInAction: number;
  inProgress: number;
  followUp: number;
  issues: number;
  submitted: number;
  resubmitted: number;
  rtv: number;
  paidAndClosed: number;
  cancelled?: number;
  pendingCancellations?: number;
  urgent: number;
  overdue: number;
  approvalCount?: number;
  approvalAmount?: number;
};

export type CancellationRequestItem = {
  request_id: number;
  wo_id: number;
  wo_number: string;
  address: string;
  client_name: string;
  llc_name: string;
  original_status: string;
  current_status: string;
  priority: string;
  work_type?: string;
  issue_type?: string | null;
  issue_reason?: string | null;
  invoice_amount?: number | null;
  requested_by_id: number;
  requested_by_name: string;
  requested_by_email: string;
  requested_by_role: string;
  cancellation_reason: string;
  request_status: string;
  request_created_at: string;
  due_date?: string | null;
  bdo_name?: string | null;
  review_notes?: string | null;
  reviewed_by_name?: string | null;
  reviewed_at?: string | null;
};

type Activity = {
  id: number;
  wo_id: number;
  action: string;
  user_name: string;
  wo_number: string;
  created_at: string;
  old_status: string | null;
  new_status: string | null;
};

type WorkOrderItem = {
  id: number;
  wo_number: string;
  address: string;
  client_name: string;
  llc_name: string;
  bdo_name: string;
  cro_name: string;
  priority: string;
  status: string;
  due_date: string;
  rfo_date: string;
  rtv_at: string;
  updated_at: string;
  work_type?: string;
  issue_type?: string | null;
  issue_reason?: string | null;
  invoice_amount?: number | null;
  in_field_submitted?: number;
};

type UserOption = { id: number; name: string; email: string; role: string };

type StatCardItem = {
  label: string;
  value: number | string;
  icon: string;
  color: string;
  bg: string;
  description?: string;
  query: {
    status?: string;
    priority?: string;
    filter?: string;
    work_type?: string;
  };
};

export default function DashboardPage() {
  const { user } = useAuth();
  const { activeDepartment, currentDepartment } = useDepartment();
  const [stats, setStats] = useState<Stats | null>(null);
  const [activity, setActivity] = useState<Activity[]>([]);
  const [queues, setQueues] = useState<{
    pendingRfoQueue: WorkOrderItem[];
    needToAssignQueue: WorkOrderItem[];
    notInActionQueue: WorkOrderItem[];
    inProgressQueue: WorkOrderItem[];
    followUpQueue: WorkOrderItem[];
    submittedQueue: WorkOrderItem[];
    rtvQueue: WorkOrderItem[];
    rfoMarkedQueue?: WorkOrderItem[];
    croIssuesQueue?: WorkOrderItem[];
    issuesQueue?: WorkOrderItem[];
    cancellationQueue?: CancellationRequestItem[];
    myLlcs: { id: number; name: string }[];
  }>({
    pendingRfoQueue: [],
    needToAssignQueue: [],
    notInActionQueue: [],
    inProgressQueue: [],
    followUpQueue: [],
    submittedQueue: [],
    rtvQueue: [],
    rfoMarkedQueue: [],
    croIssuesQueue: [],
    issuesQueue: [],
    cancellationQueue: [],
    myLlcs: [],
  });
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Quick BDO assignment modal
  const [assignWo, setAssignWo] = useState<WorkOrderItem | null>(null);
  const [bdos, setBdos] = useState<UserOption[]>([]);
  const [selectedBdoId, setSelectedBdoId] = useState('');
  const [assigning, setAssigning] = useState(false);

  // Cancellation review modal (HOD & Manager)
  const [selectedCancelReq, setSelectedCancelReq] = useState<CancellationRequestItem | null>(null);
  const [cancelActionType, setCancelActionType] = useState<'approve' | 'reject' | null>(null);
  const [cancelReviewNotes, setCancelReviewNotes] = useState('');
  const [submittingCancelAction, setSubmittingCancelAction] = useState(false);
  const [viewReasonReq, setViewReasonReq] = useState<CancellationRequestItem | null>(null);
  const [expandedReasons, setExpandedReasons] = useState<Record<number, boolean>>({});
  const toggleReasonExpand = (id: number) => {
    setExpandedReasons(prev => ({ ...prev, [id]: !prev[id] }));
  };

  // Priority change modal
  const [priorityModalWo, setPriorityModalWo] = useState<WorkOrderItem | null>(null);
  const [modalPriority, setModalPriority] = useState<string>('Medium');
  const [updatingPriority, setUpdatingPriority] = useState(false);

  // Active CRO Tab
  const [croActiveTab, setCroActiveTab] = useState<'pendingRfo' | 'rfoMarked' | 'croIssues' | 'followUp' | 'submitted' | 'rtv' | 'cancellations'>('pendingRfo');

  // Custom extractors for dashboard work order items
  const woExtractors = {
    client_name: (wo: WorkOrderItem) => `${wo.client_name || ''} ${wo.llc_name || ''}`,
    issue_type: (wo: WorkOrderItem) => wo.issue_type || 'CRO Issue',
    due_date: (wo: WorkOrderItem) => (wo.due_date ? new Date(wo.due_date).getTime() : null),
    rfo_date: (wo: WorkOrderItem) => (wo.rfo_date ? new Date(wo.rfo_date).getTime() : null),
    updated_at: (wo: WorkOrderItem) => (wo.updated_at ? new Date(wo.updated_at).getTime() : null),
    rtv_at: (wo: WorkOrderItem) => (wo.rtv_at || wo.updated_at ? new Date(wo.rtv_at || wo.updated_at).getTime() : null),
    invoice_amount: (wo: WorkOrderItem) => Number(wo.invoice_amount || 0),
  };

  const cancelExtractors = {
    client_name: (item: CancellationRequestItem) => `${item.client_name || ''} ${item.llc_name || ''}`,
    address: (item: CancellationRequestItem) => item.address || '',
    current_status: (item: CancellationRequestItem) => `${item.current_status || ''} ${item.work_type || ''}`.trim(),
    cancellation_reason: (item: CancellationRequestItem) => item.cancellation_reason || '',
    review_status: () => 'Pending Approval',
    request_created_at: (item: CancellationRequestItem) => (item.request_created_at ? new Date(item.request_created_at).getTime() : null),
  };

  // Card drill-down state
  const [selectedCard, setSelectedCard] = useState<StatCardItem | null>(null);
  const [cardWorkOrders, setCardWorkOrders] = useState<WorkOrderItem[]>([]);
  const [cardLoading, setCardLoading] = useState(false);
  const [showCardModal, setShowCardModal] = useState(false);
  const [cardSearch, setCardSearch] = useState('');

  const filteredCardWorkOrders = cardWorkOrders.filter(wo => {
    if (!cardSearch.trim()) return true;
    const q = cardSearch.toLowerCase();
    return (
      (wo.wo_number && wo.wo_number.toLowerCase().includes(q)) ||
      (wo.address && wo.address.toLowerCase().includes(q)) ||
      (wo.client_name && wo.client_name.toLowerCase().includes(q)) ||
      (wo.llc_name && wo.llc_name.toLowerCase().includes(q)) ||
      (wo.bdo_name && wo.bdo_name.toLowerCase().includes(q)) ||
      (wo.cro_name && wo.cro_name.toLowerCase().includes(q)) ||
      (wo.status && wo.status.toLowerCase().includes(q)) ||
      (wo.priority && wo.priority.toLowerCase().includes(q)) ||
      (wo.work_type && wo.work_type.toLowerCase().includes(q))
    );
  });

  const cardSort = useTableSort(filteredCardWorkOrders, { extractors: woExtractors });
  const cardPagination = usePagination(cardSort.sortedItems, 15);

  useEffect(() => {
    cardPagination.resetPage();
  }, [cardSearch, selectedCard]);

  // Table sorting states for each dashboard queue
  const submittedSort = useTableSort(queues.submittedQueue, { extractors: woExtractors });
  const pendingRfoSort = useTableSort(queues.pendingRfoQueue, { extractors: woExtractors });
  const followUpSort = useTableSort(queues.followUpQueue, { extractors: woExtractors });
  const submittedCroSort = useTableSort(queues.submittedQueue, { extractors: woExtractors });
  const rtvCroSort = useTableSort(queues.rtvQueue, { extractors: woExtractors });
  const rfoMarkedCroSort = useTableSort(queues.rfoMarkedQueue || [], { extractors: woExtractors });
  const croIssuesSort = useTableSort(queues.croIssuesQueue || [], { extractors: woExtractors });
  const needToAssignSort = useTableSort(queues.needToAssignQueue, { extractors: woExtractors });
  const rtvAdminSort = useTableSort(queues.rtvQueue, { extractors: woExtractors });
  const notInActionAdminSort = useTableSort(queues.notInActionQueue, { extractors: woExtractors });
  const cancellationSort = useTableSort(queues.cancellationQueue || [], { extractors: cancelExtractors });
  const notInActionBdoSort = useTableSort(queues.notInActionQueue, { extractors: woExtractors });
  const inProgressBdoSort = useTableSort(queues.inProgressQueue, { extractors: woExtractors });
  const rtvBdoSort = useTableSort(queues.rtvQueue, { extractors: woExtractors });
  const bdoIssuesSort = useTableSort(queues.issuesQueue || [], { extractors: woExtractors });


  const fetchDashboard = useCallback(async () => {
    try {
      const res = await fetch(`/api/dashboard?department=${activeDepartment}`);
      if (res.ok) {
        const data = await res.json();
        setStats(data.stats);
        setQueues(data.queues || {
          pendingRfoQueue: [],
          needToAssignQueue: [],
          notInActionQueue: [],
          inProgressQueue: [],
          followUpQueue: [],
          submittedQueue: [],
          rtvQueue: [],
          myLlcs: [],
        });
        setActivity(data.recentActivity || []);
      }
    } finally {
      setLoading(false);
    }
  }, [activeDepartment]);

  useEffect(() => {
    fetchDashboard();
  }, [fetchDashboard, activeDepartment]);

  useEffect(() => {
    if (user && isAdmin(user.role)) {
      fetch('/api/users')
        .then(r => r.json())
        .then(d => {
          const all = d.users || [];
          setBdos(all.filter((u: UserOption) => u.role === 'BDO'));
        });
    }
  }, [user]);

  const showToast = (type: 'success' | 'error', message: string) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 3500);
  };

  const handleQuickAction = async (woId: number, action: string, extraBody = {}, confirmMsg?: string) => {
    if (confirmMsg && !window.confirm(confirmMsg)) return;

    try {
      const res = await fetch(`/api/work-orders/${woId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, ...extraBody }),
      });

      if (!res.ok) {
        const d = await res.json();
        showToast('error', d.error || 'Action failed');
        return;
      }

      showToast('success', 'Action completed successfully');
      fetchDashboard();
    } catch {
      showToast('error', 'Network error');
    }
  };

  const handleAssignBdo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignWo || !selectedBdoId) return;
    setAssigning(true);

    try {
      const res = await fetch(`/api/work-orders/${assignWo.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'assign',
          assigned_bdo_id: Number(selectedBdoId),
        }),
      });

      if (!res.ok) {
        const d = await res.json();
        showToast('error', d.error || 'Assignment failed');
        setAssigning(false);
        return;
      }

      showToast('success', `WO ${assignWo.wo_number} assigned to BDO (Status: Not in Action)!`);
      setAssignWo(null);
      setSelectedBdoId('');
      fetchDashboard();
    } catch {
      showToast('error', 'Network error');
    } finally {
      setAssigning(false);
    }
  };

  const handleOpenCancelModal = (req: CancellationRequestItem, action: 'approve' | 'reject') => {
    setSelectedCancelReq(req);
    setCancelActionType(action);
    setCancelReviewNotes('');
  };

  const handleConfirmCancelAction = async () => {
    if (!selectedCancelReq || !cancelActionType) return;
    if (cancelActionType === 'reject' && !cancelReviewNotes.trim()) {
      showToast('error', 'Please provide a reason explaining why the cancellation request is rejected.');
      return;
    }

    setSubmittingCancelAction(true);
    try {
      const res = await fetch('/api/work-orders/cancellations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: cancelActionType,
          requestId: selectedCancelReq.request_id,
          reviewNotes: cancelReviewNotes.trim() || undefined,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        showToast('error', data.error || 'Failed to process cancellation request');
        return;
      }

      showToast('success', data.message || 'Cancellation request processed successfully');
      setSelectedCancelReq(null);
      setCancelActionType(null);
      setCancelReviewNotes('');
      fetchDashboard();
    } catch {
      showToast('error', 'Network error processing cancellation request');
    } finally {
      setSubmittingCancelAction(false);
    }
  };

  const formatTime = (dateStr: string) => {
    const ms = parseUsEasternToEpochMs(dateStr);
    if (ms === null) return '';
    const diff = Math.floor((Date.now() - ms) / 1000);
    if (diff < 60) return 'Just now';
    if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
    if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
    return `${Math.floor(diff / 86400)}d ago`;
  };

  const formatDate = (d: string | null) => {
    return formatUtcMinus5Date(d);
  };

  const handleUnassignBdo = async (woId: number, woNumber: string, bdoName?: string) => {
    const confirmMsg = bdoName
      ? `Are you sure you want to unassign ${bdoName} from ${woNumber}? The work order will return to "Need to Assign" and be available for assigning again.`
      : `Are you sure you want to unassign the BDO from ${woNumber}? The work order will return to "Need to Assign".`;
    if (!window.confirm(confirmMsg)) return;

    try {
      const res = await fetch(`/api/work-orders/${woId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'unassign_bdo' }),
      });
      if (!res.ok) {
        const d = await res.json();
        showToast('error', d.error || 'Failed to unassign');
        return;
      }
      showToast('success', `WO ${woNumber} unassigned! Returned to Need to Assign.`);
      if (assignWo) setAssignWo(null);
      fetchDashboard();
      if (showCardModal && selectedCard) {
        handleCardClick(selectedCard);
      }
    } catch {
      showToast('error', 'Network error');
    }
  };

  const handleMoveBackToCro = async (woId: number, woNumber: string) => {
    const reason = window.prompt(`Move ${woNumber} back to CRO dashboard (Pending RFO)?\n\nOptional note/reason for CRO:`);
    if (reason === null) return;

    try {
      const res = await fetch(`/api/work-orders/${woId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'move_to_cro', reason: reason.trim() || undefined }),
      });
      if (!res.ok) {
        const d = await res.json();
        showToast('error', d.error || 'Failed to move to CRO');
        return;
      }
      showToast('success', `WO ${woNumber} moved back to CRO dashboard!`);
      fetchDashboard();
      if (showCardModal && selectedCard) {
        handleCardClick(selectedCard);
      }
    } catch {
      showToast('error', 'Network error');
    }
  };

  const handleOpenPriorityModal = (wo: WorkOrderItem) => {
    setPriorityModalWo(wo);
    setModalPriority(wo.priority || 'Medium');
  };

  const handleSavePriority = async () => {
    if (!priorityModalWo) return;
    setUpdatingPriority(true);
    try {
      const res = await fetch(`/api/work-orders/${priorityModalWo.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'change_priority', priority: modalPriority }),
      });
      if (!res.ok) {
        const d = await res.json();
        showToast('error', d.error || 'Failed to update priority');
        return;
      }
      showToast('success', `WO ${priorityModalWo.wo_number} priority changed to ${modalPriority}!`);
      setPriorityModalWo(null);
      fetchDashboard();
      if (showCardModal && selectedCard) {
        handleCardClick(selectedCard);
      }
    } catch {
      showToast('error', 'Network error');
    } finally {
      setUpdatingPriority(false);
    }
  };

  const isOverdue = (dueDate: string | null, status: string) => {
    if (!dueDate) return false;
    if (['Paid & Closed', 'Closed', 'Cancelled'].includes(status)) return false;
    const d = new Date(dueDate);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return d < today;
  };

  const handleCardClick = async (card: StatCardItem) => {
    if (card.query.filter === 'cancellation_requests') {
      const el = document.getElementById('cancellation-queue');
      if (el) {
        el.scrollIntoView({ behavior: 'smooth' });
        return;
      }
    }
    setSelectedCard(card);
    setShowCardModal(true);
    setCardLoading(true);
    setCardSearch('');
    try {
      const params = new URLSearchParams();
      if (card.query.status) params.set('status', card.query.status);
      if (card.query.priority) params.set('priority', card.query.priority);
      if (card.query.filter) params.set('filter', card.query.filter);
      if (card.query.work_type) params.set('work_type', card.query.work_type);

      const res = await fetch(`/api/work-orders?${params.toString()}`);
      if (res.ok) {
        const data = await res.json();
        setCardWorkOrders(data.workOrders || []);
      } else {
        setCardWorkOrders([]);
      }
    } catch {
      setCardWorkOrders([]);
    } finally {
      setCardLoading(false);
    }
  };

  const closeCardModal = () => {
    setShowCardModal(false);
    setSelectedCard(null);
    setCardWorkOrders([]);
    setCardSearch('');
  };

  const buildWorkOrdersLink = (query: StatCardItem['query']) => {
    const params = new URLSearchParams();
    if (query.status) params.set('status', query.status);
    if (query.priority) params.set('priority', query.priority);
    if (query.filter) params.set('filter', query.filter);
    if (query.work_type) params.set('work_type', query.work_type);
    const qs = params.toString();
    return `/work-orders${qs ? `?${qs}` : ''}`;
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (priorityModalWo) setPriorityModalWo(null);
        else if (showCardModal) closeCardModal();
        else if (assignWo) setAssignWo(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showCardModal, priorityModalWo, assignWo]);

  if (loading || !user) {
    return <div className="loading-spinner"><div className="spinner" /></div>;
  }

  const roleLabel: Record<string, string> = {
    SUPER_ADMIN: 'Super Admin',
    HOD: 'Head of Department',
    MANAGER: 'Manager',
    BDO_MANAGER: 'BDO Manager',
    BDO: 'BDO Member',
    CRO: 'CRO Member',
    ACCOUNTS: 'Accounts & Compliance Team',
  };

  // Status groupings aligned with API dashboard calculations
  const STATUS_FOLLOW_UP = 'Follow Up|Saved & Follow Up|Completion, Submitted, and Followup';
  const STATUS_PENDING_RFO = 'Pending RFO|In field Submitted';
  const STATUS_NEED_TO_ASSIGN = 'Need to Assign|In field Submission';
  const STATUS_IN_PROGRESS = 'In Progress|In field Submission';
  const STATUS_SUBMITTED_AND_RESUBMITTED = 'Submitted|Re-submitted|Re-Submitted|Completion, Submitted Only|TETP|Waiting For Conjunction|Submitted & No charge on V360|Vendor Submitted, Holding Contractor Invoice';
  const STATUS_SUBMITTED_ONLY = 'Submitted|Completion, Submitted Only|TETP|Waiting For Conjunction|Submitted & No charge on V360|Vendor Submitted, Holding Contractor Invoice';
  const STATUS_RESUBMITTED_ONLY = 'Re-submitted|Re-Submitted';
  const STATUS_PAID_AND_CLOSED = 'Paid & Closed|Closed';

  // Role-specific Stat Cards
  let statCards: StatCardItem[] = [];

  if (user.role === 'ACCOUNTS') {
    statCards = [
      {
        label: 'Submitted (Review)',
        value: stats?.submitted || 0,
        icon: '📥',
        color: 'var(--status-submitted)',
        bg: 'rgba(139, 92, 246, 0.1)',
        description: 'Work orders submitted for final review & settlement',
        query: { status: STATUS_SUBMITTED_ONLY },
      },
      {
        label: 'Re-submitted (Review)',
        value: stats?.resubmitted || 0,
        icon: '🔄',
        color: 'var(--status-resubmitted)',
        bg: 'rgba(6, 182, 212, 0.1)',
        description: 'Work orders re-submitted after RTV or follow-up fixes',
        query: { status: STATUS_RESUBMITTED_ONLY },
      },
      {
        label: 'Paid & Closed',
        value: stats?.paidAndClosed || 0,
        icon: '💳',
        color: '#10b981',
        bg: 'rgba(16, 185, 129, 0.1)',
        description: 'Fully completed, paid, and closed work orders',
        query: { status: STATUS_PAID_AND_CLOSED },
      },
      {
        label: 'Urgent Pending',
        value: stats?.urgent || 0,
        icon: '🔥',
        color: 'var(--error)',
        bg: 'var(--error-bg)',
        description: 'Urgent priority work orders in workflow',
        query: { priority: 'Urgent' },
      },
    ];
  } else if (user.role === 'CRO') {
    statCards = [
      {
        label: 'Pending RFO (Imports)',
        value: stats?.pendingRfo || 0,
        icon: '📥',
        color: '#c084fc',
        bg: 'rgba(168, 85, 247, 0.12)',
        description: 'Newly imported work orders awaiting Ready For Order (RFO)',
        query: { status: STATUS_PENDING_RFO },
      },
      {
        label: 'Follow Ups to Fix',
        value: stats?.followUp || 0,
        icon: '🔔',
        color: 'var(--status-follow-up)',
        bg: 'rgba(245, 158, 11, 0.1)',
        description: 'Work orders requiring follow-up actions and clarification',
        query: { status: STATUS_FOLLOW_UP },
      },
      {
        label: 'Submitted / Re-submitted',
        value: (stats?.submitted || 0) + (stats?.resubmitted || 0),
        icon: '📤',
        color: 'var(--status-submitted)',
        bg: 'rgba(139, 92, 246, 0.1)',
        description: 'Work orders currently submitted or re-submitted',
        query: { status: STATUS_SUBMITTED_AND_RESUBMITTED },
      },
      {
        label: 'RTV Active',
        value: stats?.rtv || 0,
        icon: '↩️',
        color: 'var(--status-rtv)',
        bg: 'rgba(249, 115, 22, 0.1)',
        description: 'Return to Vendor (RTV) active orders',
        query: { status: 'RTV' },
      },
      {
        label: 'Total in LLCs',
        value: stats?.total || 0,
        icon: '📋',
        color: 'var(--accent-primary)',
        bg: 'var(--accent-primary-light)',
        description: 'All work orders within your assigned LLC entities',
        query: { status: 'all' },
      },
      {
        label: 'Approval Amount',
        value: `$${Number(stats?.approvalAmount || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
        icon: '💵',
        color: '#10b981',
        bg: 'rgba(16, 185, 129, 0.12)',
        description: 'Total approved dollar value of client bid approvals in your LLCs',
        query: { work_type: 'Bid Approval' },
      },
      {
        label: 'Approval WO Quantity',
        value: stats?.approvalCount || 0,
        icon: '📑',
        color: '#06b6d4',
        bg: 'rgba(6, 182, 212, 0.12)',
        description: 'Total number of client bid approval work orders in your LLCs',
        query: { work_type: 'Bid Approval' },
      },
    ];
  } else if (user.role === 'BDO') {
    statCards = [
      {
        label: 'Assigned (Waiting to Start)',
        value: stats?.notInAction || 0,
        icon: '📋',
        color: '#94a3b8',
        bg: 'rgba(148, 163, 184, 0.12)',
        description: 'Assigned orders waiting to be started (Not in Action)',
        query: { status: 'Not in Action' },
      },
      {
        label: 'In Progress',
        value: stats?.inProgress || 0,
        icon: '⚡',
        color: 'var(--status-in-progress)',
        bg: 'rgba(59, 130, 246, 0.1)',
        description: 'Work orders actively being worked on by you',
        query: { status: STATUS_IN_PROGRESS },
      },
      {
        label: 'RTV to Fix',
        value: stats?.rtv || 0,
        icon: '↩️',
        color: 'var(--status-rtv)',
        bg: 'rgba(249, 115, 22, 0.1)',
        description: 'Returned orders requiring your corrections or clarification',
        query: { status: 'RTV' },
      },
      {
        label: 'Follow Up',
        value: stats?.followUp || 0,
        icon: '🔔',
        color: 'var(--status-follow-up)',
        bg: 'rgba(245, 158, 11, 0.1)',
        description: 'Orders marked for follow-up',
        query: { status: STATUS_FOLLOW_UP },
      },
      {
        label: 'Issues (BDO & CRO)',
        value: stats?.issues || 0,
        icon: '⚠️',
        color: '#ef4444',
        bg: 'rgba(239, 68, 68, 0.12)',
        description: 'BDO Issues to solve & CRO Issues awaiting CRO resolution',
        query: { status: 'Issue' },
      },
      {
        label: 'Submitted',
        value: (stats?.submitted || 0) + (stats?.resubmitted || 0),
        icon: '📤',
        color: 'var(--status-submitted)',
        bg: 'rgba(139, 92, 246, 0.1)',
        description: 'Orders submitted or re-submitted by you',
        query: { status: STATUS_SUBMITTED_AND_RESUBMITTED },
      },
      {
        label: 'Paid & Closed',
        value: stats?.paidAndClosed || 0,
        icon: '🏁',
        color: '#10b981',
        bg: 'rgba(16, 185, 129, 0.1)',
        description: 'Work orders successfully completed and closed',
        query: { status: STATUS_PAID_AND_CLOSED },
      },
    ];
  } else {
    // HOD & BDO_MANAGER
    statCards = [
      {
        label: 'Need to Assign (RFO)',
        value: stats?.needToAssign || 0,
        icon: '👤',
        color: '#facc15',
        bg: 'rgba(234, 179, 8, 0.15)',
        description: 'Ready for Order (RFO) work orders ready to be assigned to BDOs',
        query: { status: STATUS_NEED_TO_ASSIGN, filter: 'need_to_assign' },
      },
      {
        label: 'Assigned (Not Started)',
        value: stats?.notInAction || 0,
        icon: '⏳',
        color: '#94a3b8',
        bg: 'rgba(148, 163, 184, 0.12)',
        description: 'Assigned work orders where work has not commenced (Not in Action)',
        query: { status: 'Not in Action' },
      },
      {
        label: 'In Progress',
        value: stats?.inProgress || 0,
        icon: '⚡',
        color: 'var(--status-in-progress)',
        bg: 'rgba(59, 130, 246, 0.1)',
        description: 'Work orders actively in progress across the team',
        query: { status: STATUS_IN_PROGRESS, filter: 'in_progress' },
      },
      {
        label: 'RTV (Needs Re-assign)',
        value: stats?.rtv || 0,
        icon: '↩️',
        color: 'var(--status-rtv)',
        bg: 'rgba(249, 115, 22, 0.1)',
        description: 'Returned work orders requiring re-assignment or review',
        query: { status: 'RTV' },
      },
      {
        label: 'Follow Up',
        value: stats?.followUp || 0,
        icon: '🔔',
        color: 'var(--status-follow-up)',
        bg: 'rgba(245, 158, 11, 0.1)',
        description: 'Work orders placed on hold or awaiting client follow-up',
        query: { status: STATUS_FOLLOW_UP },
      },
      {
        label: 'Submitted / Review',
        value: (stats?.submitted || 0) + (stats?.resubmitted || 0),
        icon: '📤',
        color: 'var(--status-submitted)',
        bg: 'rgba(139, 92, 246, 0.1)',
        description: 'Orders submitted or re-submitted awaiting review or settlement',
        query: { status: STATUS_SUBMITTED_AND_RESUBMITTED },
      },
      {
        label: 'Paid & Closed',
        value: stats?.paidAndClosed || 0,
        icon: '🏁',
        color: '#10b981',
        bg: 'rgba(16, 185, 129, 0.1)',
        description: 'Completed, settled, paid, and closed work orders',
        query: { status: STATUS_PAID_AND_CLOSED },
      },
      {
        label: 'Pending RFO (Imports)',
        value: stats?.pendingRfo || 0,
        icon: '📥',
        color: '#c084fc',
        bg: 'rgba(168, 85, 247, 0.1)',
        description: 'Imported work orders pending RFO preparation by CRO',
        query: { status: STATUS_PENDING_RFO },
      },
      {
        label: 'Total Work Orders Imported',
        value: stats?.total || 0,
        icon: '📋',
        color: 'var(--accent-primary)',
        bg: 'var(--accent-primary-light)',
        description: 'Total work orders imported across all lifecycle statuses',
        query: { status: 'all' },
      },
      {
        label: 'Cancellation Requests',
        value: stats?.pendingCancellations || 0,
        icon: '🚫',
        color: '#ef4444',
        bg: 'rgba(239, 68, 68, 0.15)',
        description: 'Work order cancellations requested by field CROs awaiting your approval',
        query: { filter: 'cancellation_requests' },
      },
    ];
  }

  const alertCards: StatCardItem[] = [
    ...(isAdmin(user.role) && (stats?.pendingCancellations || 0) > 0 ? [{
      label: 'Cancellation Requests',
      value: stats?.pendingCancellations || 0,
      icon: '🚫',
      color: '#ef4444',
      bg: 'rgba(239, 68, 68, 0.15)',
      description: 'Work order cancellations requested by field CROs awaiting your approval',
      query: { filter: 'cancellation_requests' },
    }] : []),
    {
      label: 'Urgent Priority',
      value: stats?.urgent || 0,
      icon: '🔥',
      color: 'var(--error)',
      bg: 'var(--error-bg)',
      description: 'Work orders marked with Urgent priority requiring immediate attention',
      query: { priority: 'Urgent' },
    },
    {
      label: 'Overdue WOs',
      value: stats?.overdue || 0,
      icon: '⏰',
      color: 'var(--warning)',
      bg: 'var(--warning-bg)',
      description: 'Active work orders that have passed their scheduled due date',
      query: { filter: 'overdue' },
    },
  ];

  if (activeDepartment === 'RESIDENTIAL_DEVELOPMENT') {
    return (
      <ResidentialDevDashboard
        user={user}
        stats={stats}
        queues={queues}
        onRefresh={fetchDashboard}
      />
    );
  }

  if (activeDepartment === 'COMMERCIAL') {
    return (
      <CommercialDashboard
        user={user}
        stats={stats}
        queues={queues}
        onRefresh={fetchDashboard}
      />
    );
  }

  if (activeDepartment === 'IT_SYSTEMS') {
    return (
      <ItSystemsDashboard
        user={user}
        stats={stats}
        queues={queues}
        onRefresh={fetchDashboard}
      />
    );
  }

  return (
    <>
      <div className="page-header">
        <div className="page-header-row">
          <div>
            <h2>{user.role === 'ACCOUNTS' ? 'Accounts & Compliance Dashboard' : user.role === 'CRO' ? 'CRO Operations Dashboard' : 'Dashboard'}</h2>
            <p>Welcome back, {user.name} · <span style={{ color: 'var(--accent-primary-hover)', fontWeight: 600 }}>{roleLabel[user.role]}</span></p>
          </div>
          <div style={{ display: 'flex', gap: '8px' }}>
            {isAdmin(user.role) && (
              <Link href="/work-orders/new" className="btn btn-primary">
                + New Work Order
              </Link>
            )}
            <Link href="/work-orders" className="btn btn-secondary">
              View All WOs
            </Link>
          </div>
        </div>
      </div>

      {/* Cancellation Requests High Priority Alert Banner for Admins/Managers */}
      {isAdmin(user.role) && (queues.cancellationQueue?.length || 0) > 0 && (
        <div
          className="card"
          style={{
            marginBottom: 'var(--space-lg)',
            padding: '16px 20px',
            background: 'linear-gradient(135deg, rgba(239, 68, 68, 0.12) 0%, rgba(185, 28, 28, 0.06) 100%)',
            border: '1px solid rgba(239, 68, 68, 0.35)',
            borderRadius: 'var(--radius-lg)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '12px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
            <div
              style={{
                width: '42px',
                height: '42px',
                borderRadius: '50%',
                background: 'rgba(239, 68, 68, 0.2)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '20px',
                flexShrink: 0,
              }}
            >
              🚫
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontWeight: 700, color: '#ef4444', fontSize: '15px' }}>
                  Action Required: {queues.cancellationQueue?.length} Pending Work Order Cancellation {queues.cancellationQueue?.length === 1 ? 'Request' : 'Requests'}
                </span>
                <span
                  className="tag"
                  style={{
                    background: '#ef4444',
                    color: '#ffffff',
                    fontSize: '11px',
                    fontWeight: 700,
                    padding: '2px 8px',
                    borderRadius: '10px',
                  }}
                >
                  Awaiting Review
                </span>
              </div>
              <p style={{ margin: '4px 0 0', fontSize: '13px', color: 'var(--text-muted)' }}>
                Field CROs have requested cancellation for these work orders. Please review their reasoning and approve or reject the request.
              </p>
            </div>
          </div>
          <button
            type="button"
            className="btn btn-sm"
            style={{
              background: '#ef4444',
              color: '#ffffff',
              border: 'none',
              fontWeight: 600,
              cursor: 'pointer',
              padding: '8px 16px',
            }}
            onClick={() => {
              const el = document.getElementById('cancellation-queue');
              if (el) el.scrollIntoView({ behavior: 'smooth' });
            }}
          >
            Review Cancellation Requests ({queues.cancellationQueue?.length}) ↓
          </button>
        </div>
      )}

      {/* Alerts */}
      {alertCards.some(c => Number(c.value) > 0) && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 'var(--space-md)', marginBottom: 'var(--space-lg)' }}>
          {alertCards.filter(c => Number(c.value) > 0).map(card => {
            const isCardActive = selectedCard?.label === card.label && showCardModal;
            return (
              <div
                key={card.label}
                className={`stat-card ${isCardActive ? 'active' : ''}`}
                style={{ '--stat-color': card.color, borderColor: card.color, borderWidth: '1px' } as React.CSSProperties}
                onClick={() => handleCardClick(card)}
                role="button"
                tabIndex={0}
                onKeyDown={e => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    handleCardClick(card);
                  }
                }}
                title={`Click to view work orders for ${card.label}`}
              >
                <div className="stat-icon" style={{ background: card.bg, color: card.color }}>{card.icon}</div>
                <div className="stat-content">
                  <div className="stat-value" style={{ color: card.color }}>{card.value}</div>
                  <div className="stat-label">{card.label}</div>
                  <div className="stat-card-hint">View orders →</div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* CRO Assigned LLCs Banner */}
      {user.role === 'CRO' && (
        <div className="card" style={{ marginBottom: 'var(--space-lg)', padding: '16px 20px', background: 'linear-gradient(135deg, rgba(245, 158, 11, 0.08) 0%, rgba(59, 130, 246, 0.05) 100%)', border: '1px solid rgba(245, 158, 11, 0.25)' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
                <span style={{ fontSize: '18px' }}>🏛️</span>
                <span style={{ fontWeight: 700, color: 'var(--text-primary)', fontSize: '15px' }}>My Managed LLC Entities</span>
              </div>
              <p style={{ margin: 0, fontSize: '13px', color: 'var(--text-muted)' }}>
                You are assigned to the CRO team for {queues.myLlcs.length} LLC(s). Imported work orders for these LLCs are routed directly to your queues.
              </p>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
              {queues.myLlcs.length > 0 ? (
                queues.myLlcs.map(llc => (
                  <span
                    key={llc.id}
                    className="tag"
                    style={{
                      background: 'rgba(245, 158, 11, 0.15)',
                      color: 'var(--status-follow-up)',
                      border: '1px solid rgba(245, 158, 11, 0.3)',
                      padding: '3px 10px',
                      borderRadius: '8px',
                      fontWeight: 600,
                      fontSize: '13px',
                    }}
                  >
                    🏛️ {llc.name}
                  </span>
                ))
              ) : (
                <span style={{ color: 'var(--text-muted)', fontSize: '13px', fontStyle: 'italic' }}>
                  No LLCs currently assigned. Contact HOD.
                </span>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Stats Grid */}
      <div className="stats-grid" style={{ marginBottom: 'var(--space-xl)' }}>
        {statCards.map(card => {
          const isCardActive = selectedCard?.label === card.label && showCardModal;
          return (
            <div
              key={card.label}
              className={`stat-card ${isCardActive ? 'active' : ''}`}
              style={{ '--stat-color': card.color } as React.CSSProperties}
              onClick={() => handleCardClick(card)}
              role="button"
              tabIndex={0}
              onKeyDown={e => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  handleCardClick(card);
                }
              }}
              title={`Click to view work orders for ${card.label}`}
            >
              <div className="stat-icon" style={{ background: card.bg, color: card.color }}>{card.icon}</div>
              <div className="stat-content">
                <div className="stat-value" style={{ color: card.color, fontSize: typeof card.value === 'string' && card.value.length > 7 ? '22px' : undefined }}>{card.value}</div>
                <div className="stat-label">{card.label}</div>
                <div className="stat-card-hint">View orders →</div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Quo & Gmail Communications KPI (CRO & HOD/Admins) */}
      {(user.role === 'CRO' || isAdmin(user.role)) && (
        <CommunicationKpis userRole={user.role} />
      )}

      {/* ========================================================================= */}
      {/* ROLE SPECIFIC WORKFLOW QUEUES */}
      {/* ========================================================================= */}

      {/* ACCOUNTS & COMPLIANCE QUEUE */}
      {user.role === 'ACCOUNTS' && (
        <div className="card" style={{ marginBottom: 'var(--space-xl)' }}>
          <div className="card-header">
            <div>
              <h3 className="card-title">💳 Clearance & Settlement Queue (Submitted WOs)</h3>
              <p style={{ margin: '4px 0 0', fontSize: '13px', color: 'var(--text-muted)' }}>
                Review submitted and re-submitted work orders. Marking Paid & Closed is the final end of the WO lifecycle.
              </p>
            </div>
            <span className="tag" style={{ background: 'rgba(16, 185, 129, 0.15)', color: '#10b981', fontWeight: 600 }}>
              {queues.submittedQueue.length} Ready for Settlement
            </span>
          </div>

          {queues.submittedQueue.length === 0 ? (
            <div className="empty-state">
              <div className="icon">✅</div>
              <h3>All caught up!</h3>
              <p>No submitted work orders currently waiting for settlement and closing.</p>
            </div>
          ) : (
            <PaginatedTableSection items={submittedSort.sortedItems} defaultPageSize={10} pageSizeOptions={[5, 10, 20, 50]}>
              {(paginatedItems) => (
                <div style={{ overflowX: 'auto' }}>
                  <table>
                    <thead>
                      <tr>
                        <SortableTh
                          label="WO Number"
                          columnKey="wo_number"
                          sortKey={submittedSort.sortKey}
                          sortDirection={submittedSort.sortDirection}
                          onSort={submittedSort.handleSort}
                        />
                        <SortableTh
                          label="Client / LLC"
                          columnKey="client_name"
                          sortKey={submittedSort.sortKey}
                          sortDirection={submittedSort.sortDirection}
                          onSort={submittedSort.handleSort}
                        />
                        <SortableTh
                          label="Address"
                          columnKey="address"
                          sortKey={submittedSort.sortKey}
                          sortDirection={submittedSort.sortDirection}
                          onSort={submittedSort.handleSort}
                        />
                        <SortableTh
                          label="Status"
                          columnKey="status"
                          sortKey={submittedSort.sortKey}
                          sortDirection={submittedSort.sortDirection}
                          onSort={submittedSort.handleSort}
                        />
                        <SortableTh
                          label="Priority"
                          columnKey="priority"
                          sortKey={submittedSort.sortKey}
                          sortDirection={submittedSort.sortDirection}
                          onSort={submittedSort.handleSort}
                        />
                        <SortableTh
                          label="BDO"
                          columnKey="bdo_name"
                          sortKey={submittedSort.sortKey}
                          sortDirection={submittedSort.sortDirection}
                          onSort={submittedSort.handleSort}
                        />
                        <SortableTh
                          label="CRO"
                          columnKey="cro_name"
                          sortKey={submittedSort.sortKey}
                          sortDirection={submittedSort.sortDirection}
                          onSort={submittedSort.handleSort}
                        />
                        <SortableTh
                          label="Submitted"
                          columnKey="updated_at"
                          sortKey={submittedSort.sortKey}
                          sortDirection={submittedSort.sortDirection}
                          onSort={submittedSort.handleSort}
                        />
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {paginatedItems.map(wo => (
                        <tr key={wo.id}>
                          <td>
                            <Link href={`/work-orders/${wo.id}`} className="wo-number">
                              {wo.wo_number}
                            </Link>
                          </td>
                          <td>
                            <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{wo.client_name}</div>
                            <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{wo.llc_name || '—'}</div>
                          </td>
                          <td><span className="text-truncate" title={wo.address}>{wo.address}</span></td>
                          <td><span className="status-badge" data-status={wo.status}>{wo.status}</span></td>
                          <td><span className="priority-badge" data-priority={wo.priority}>{wo.priority}</span></td>
                          <td><BdoBadge name={wo.bdo_name} fallback={<span>—</span>} /></td>
                          <td>{wo.cro_name || '—'}</td>
                          <td style={{ fontSize: '12px' }}>{formatDate(wo.updated_at)}</td>
                          <td>
                            <div style={{ display: 'flex', gap: '6px' }}>
                              <button
                                className="btn btn-sm btn-success"
                                onClick={() => handleQuickAction(wo.id, 'pay_and_close', {}, `Mark ${wo.wo_number} as Paid & Closed? This officially completes its lifecycle.`)}
                              >
                                💳 Mark Paid & Closed
                              </button>
                              <Link href={`/work-orders/${wo.id}`} className="btn btn-sm btn-ghost">
                                View
                              </Link>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </PaginatedTableSection>
          )}
        </div>
      )}

      {/* INDIVIDUAL CRO DASHBOARD QUEUES */}
      {user.role === 'CRO' && (
        <div className="card" style={{ marginBottom: 'var(--space-xl)' }}>
          <div className="card-header" style={{ borderBottom: '1px solid var(--border-secondary)', paddingBottom: '12px' }}>
            <div>
              <h3 className="card-title">CRO Action Queues</h3>
              <p style={{ margin: '4px 0 0', fontSize: '13px', color: 'var(--text-muted)' }}>
                Manage imported work orders, verify RFO readiness, resolve follow-up points, and inspect submitted WOs.
              </p>
            </div>
            {/* Tabs */}
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <button
                className={`filter-chip ${croActiveTab === 'pendingRfo' ? 'active' : ''}`}
                onClick={() => setCroActiveTab('pendingRfo')}
              >
                📥 Pending RFO ({queues.pendingRfoQueue.length})
              </button>
              <button
                className={`filter-chip ${croActiveTab === 'rfoMarked' ? 'active' : ''}`}
                onClick={() => setCroActiveTab('rfoMarked')}
              >
                📋 Marked RFO (In Office) ({queues.rfoMarkedQueue?.length || 0})
              </button>
              <button
                className={`filter-chip ${croActiveTab === 'croIssues' ? 'active' : ''}`}
                onClick={() => setCroActiveTab('croIssues')}
              >
                ⚠️ CRO Issues ({queues.croIssuesQueue?.length || 0})
              </button>
              <button
                className={`filter-chip ${croActiveTab === 'followUp' ? 'active' : ''}`}
                onClick={() => setCroActiveTab('followUp')}
              >
                🔔 Follow Up to Fix ({queues.followUpQueue.length})
              </button>
              <button
                className={`filter-chip ${croActiveTab === 'submitted' ? 'active' : ''}`}
                onClick={() => setCroActiveTab('submitted')}
              >
                📤 Submitted Review ({queues.submittedQueue.length})
              </button>
              <button
                className={`filter-chip ${croActiveTab === 'rtv' ? 'active' : ''}`}
                onClick={() => setCroActiveTab('rtv')}
              >
                ↩️ RTV Active ({queues.rtvQueue.length})
              </button>
              {(queues.cancellationQueue?.length || 0) > 0 && (
                <button
                  className={`filter-chip ${croActiveTab === 'cancellations' ? 'active' : ''}`}
                  onClick={() => setCroActiveTab('cancellations')}
                  style={{
                    borderColor: 'rgba(239, 68, 68, 0.4)',
                    color: croActiveTab === 'cancellations' ? 'var(--text-primary)' : '#ef4444',
                    background: croActiveTab === 'cancellations' ? 'rgba(239, 68, 68, 0.2)' : undefined,
                  }}
                >
                  🚫 Cancellation Requests ({queues.cancellationQueue?.length || 0})
                </button>
              )}
            </div>
          </div>

          {/* Pending RFO tab */}
          {croActiveTab === 'pendingRfo' && (
            <div>
              <div style={{ padding: '12px 20px', background: 'rgba(168, 85, 247, 0.06)', borderBottom: '1px solid var(--border-secondary)', fontSize: '13px' }}>
                💡 <strong>WO Imports Waiting for RFO:</strong> Review details from client/Teams. When ready, click <strong>Mark as RFO</strong> to make it available for HOD/Manager to assign to a BDO.
              </div>
              {queues.pendingRfoQueue.length === 0 ? (
                <div className="empty-state">
                  <div className="icon">📥</div>
                  <h3>No pending imports</h3>
                  <p>All imported work orders for your LLCs have been marked as RFO.</p>
                </div>
              ) : (
                <PaginatedTableSection items={pendingRfoSort.sortedItems} defaultPageSize={10} pageSizeOptions={[5, 10, 20, 50]}>
                  {(paginatedItems) => (
                    <div style={{ overflowX: 'auto' }}>
                      <table>
                        <thead>
                          <tr>
                            <SortableTh
                              label="WO Number"
                              columnKey="wo_number"
                              sortKey={pendingRfoSort.sortKey}
                              sortDirection={pendingRfoSort.sortDirection}
                              onSort={pendingRfoSort.handleSort}
                            />
                            <SortableTh
                              label="Client / LLC"
                              columnKey="client_name"
                              sortKey={pendingRfoSort.sortKey}
                              sortDirection={pendingRfoSort.sortDirection}
                              onSort={pendingRfoSort.handleSort}
                            />
                            <SortableTh
                              label="Address"
                              columnKey="address"
                              sortKey={pendingRfoSort.sortKey}
                              sortDirection={pendingRfoSort.sortDirection}
                              onSort={pendingRfoSort.handleSort}
                            />
                            <SortableTh
                              label="Imported Status"
                              columnKey="status"
                              sortKey={pendingRfoSort.sortKey}
                              sortDirection={pendingRfoSort.sortDirection}
                              onSort={pendingRfoSort.handleSort}
                            />
                            <SortableTh
                              label="Priority"
                              columnKey="priority"
                              sortKey={pendingRfoSort.sortKey}
                              sortDirection={pendingRfoSort.sortDirection}
                              onSort={pendingRfoSort.handleSort}
                            />
                            <SortableTh
                              label="Created Date"
                              columnKey="updated_at"
                              sortKey={pendingRfoSort.sortKey}
                              sortDirection={pendingRfoSort.sortDirection}
                              onSort={pendingRfoSort.handleSort}
                            />
                            <th>Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                          {paginatedItems.map(wo => (
                            <tr key={wo.id}>
                              <td>
                                <Link href={`/work-orders/${wo.id}`} className="wo-number">
                                  {wo.wo_number}
                                </Link>
                              </td>
                              <td>
                                <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{wo.client_name}</div>
                                <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{wo.llc_name || '—'}</div>
                              </td>
                              <td><span className="text-truncate" title={wo.address}>{wo.address}</span></td>
                              <td>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexWrap: 'wrap' }}>
                                  <span className="status-badge" data-status={wo.status}>{wo.status}</span>
                                  {wo.in_field_submitted === 1 && (
                                    <span className="badge-in-field-submitted" style={{ fontSize: '10px', padding: '1px 5px' }} title="Was in-field submitted">
                                      📍 In-Field
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td><span className="priority-badge" data-priority={wo.priority}>{wo.priority}</span></td>
                              <td style={{ fontSize: '12px' }}>{formatDate(wo.updated_at)}</td>
                              <td>
                                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                                  {wo.status === 'Pending RFO' && (
                                    <>
                                      <button
                                        className="btn btn-sm"
                                        style={{ background: 'rgba(234, 88, 12, 0.15)', color: '#ea580c', border: '1px solid rgba(234, 88, 12, 0.3)' }}
                                        onClick={() => handleQuickAction(wo.id, 'in_field_submission', {}, `Send ${wo.wo_number} for In-Field Submission? It will move to Manager/HOD for BDO assignment.`)}
                                      >
                                        📍 In-Field
                                      </button>
                                      <button
                                        className="btn btn-sm btn-primary"
                                        onClick={() => handleQuickAction(wo.id, 'mark_rfo', {}, `Mark ${wo.wo_number} as RFO (Ready for Office)? It will move to HOD/Manager as Need to Assign.`)}
                                      >
                                        ✅ Mark as RFO
                                      </button>
                                    </>
                                  )}
                                  {wo.status === 'In field Submission' && (
                                    <span
                                      className="tag"
                                      style={{ background: 'rgba(14, 165, 233, 0.15)', color: '#38bdf8', padding: '3px 8px', borderRadius: '4px', fontSize: '11px', fontWeight: 600 }}
                                      title="Dispatched to BDO for in-field work. Will return here once BDO marks In-field Submitted."
                                    >
                                      📍 In Field with BDO
                                    </span>
                                  )}
                                  {wo.status === 'In field Submitted' && (
                                    <button
                                      className="btn btn-sm btn-primary"
                                      onClick={() => handleQuickAction(wo.id, 'mark_rfo', {}, wo.bdo_name
                                        ? `Mark ${wo.wo_number} as RFO (Ready for Office)? It will be auto-assigned to in-field BDO ${wo.bdo_name} as Not in Action (skipping Need to Assign).`
                                        : `Mark ${wo.wo_number} as RFO (Ready for Office)? No BDO is assigned, so it will move to HOD/Manager as Need to Assign.`)}
                                      title="In-field work completed by BDO. Mark RFO to auto-assign back to the in-field BDO."
                                    >
                                      ✅ Mark as RFO
                                    </button>
                                  )}
                                  <Link href={`/work-orders/${wo.id}`} className="btn btn-sm btn-ghost">
                                    Inspect
                                  </Link>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </PaginatedTableSection>
              )}
            </div>
          )}

          {/* Marked RFO tab (In Office - Read Only) */}
          {croActiveTab === 'rfoMarked' && (
            <div>
              <div style={{ padding: '12px 20px', background: 'rgba(59, 130, 246, 0.06)', borderBottom: '1px solid var(--border-secondary)', fontSize: '13px' }}>
                📋 <strong>Marked RFO (In Office):</strong> These work orders have been marked RFO and are currently with the office / BDO (Need to Assign, Not in Action, or In Progress). You can monitor progress here, but changes cannot be made until an order returns to you (e.g. for Follow Up or RTV).
              </div>
              {(!queues.rfoMarkedQueue || queues.rfoMarkedQueue.length === 0) ? (
                <div className="empty-state">
                  <div className="icon">📋</div>
                  <h3>No work orders in office workflow</h3>
                  <p>When you mark orders as RFO, they will appear here while being handled by the office / BDO.</p>
                </div>
              ) : (
                <PaginatedTableSection items={rfoMarkedCroSort.sortedItems} defaultPageSize={10} pageSizeOptions={[5, 10, 20, 50]}>
                  {(paginatedItems) => (
                    <div style={{ overflowX: 'auto' }}>
                      <table>
                        <thead>
                          <tr>
                            <SortableTh
                              label="WO Number"
                              columnKey="wo_number"
                              sortKey={rfoMarkedCroSort.sortKey}
                              sortDirection={rfoMarkedCroSort.sortDirection}
                              onSort={rfoMarkedCroSort.handleSort}
                            />
                            <SortableTh
                              label="Client / LLC"
                              columnKey="client_name"
                              sortKey={rfoMarkedCroSort.sortKey}
                              sortDirection={rfoMarkedCroSort.sortDirection}
                              onSort={rfoMarkedCroSort.handleSort}
                            />
                            <SortableTh
                              label="Address"
                              columnKey="address"
                              sortKey={rfoMarkedCroSort.sortKey}
                              sortDirection={rfoMarkedCroSort.sortDirection}
                              onSort={rfoMarkedCroSort.handleSort}
                            />
                            <SortableTh
                              label="Office Status"
                              columnKey="status"
                              sortKey={rfoMarkedCroSort.sortKey}
                              sortDirection={rfoMarkedCroSort.sortDirection}
                              onSort={rfoMarkedCroSort.handleSort}
                            />
                            <SortableTh
                              label="Priority"
                              columnKey="priority"
                              sortKey={rfoMarkedCroSort.sortKey}
                              sortDirection={rfoMarkedCroSort.sortDirection}
                              onSort={rfoMarkedCroSort.handleSort}
                            />
                            <SortableTh
                              label="Assigned BDO"
                              columnKey="bdo_name"
                              sortKey={rfoMarkedCroSort.sortKey}
                              sortDirection={rfoMarkedCroSort.sortDirection}
                              onSort={rfoMarkedCroSort.handleSort}
                            />
                            <SortableTh
                              label="Due Date"
                              columnKey="due_date"
                              sortKey={rfoMarkedCroSort.sortKey}
                              sortDirection={rfoMarkedCroSort.sortDirection}
                              onSort={rfoMarkedCroSort.handleSort}
                            />
                            <th>Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                          {paginatedItems.map(wo => (
                            <tr key={wo.id}>
                              <td>
                                <Link href={`/work-orders/${wo.id}`} className="wo-number">
                                  {wo.wo_number}
                                </Link>
                              </td>
                              <td>
                                <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{wo.client_name}</div>
                                <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{wo.llc_name || '—'}</div>
                              </td>
                              <td><span className="text-truncate" title={wo.address}>{wo.address}</span></td>
                              <td>
                                <span className="status-badge" data-status={wo.status}>{wo.status}</span>
                              </td>
                              <td><span className="priority-badge" data-priority={wo.priority}>{wo.priority}</span></td>
                              <td>{wo.bdo_name || <span style={{ color: 'var(--text-muted)' }}>Unassigned</span>}</td>
                              <td style={{ fontSize: '12px' }}>{formatDate(wo.due_date)}</td>
                              <td>
                                <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                                  <span className="tag" style={{ background: 'rgba(100, 116, 139, 0.12)', color: 'var(--text-muted)', fontSize: '11px' }}>
                                    🔒 Read Only
                                  </span>
                                  <Link href={`/work-orders/${wo.id}`} className="btn btn-sm btn-ghost">
                                    Inspect
                                  </Link>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </PaginatedTableSection>
              )}
            </div>
          )}

          {/* CRO Issues tab */}
          {croActiveTab === 'croIssues' && (
            <div>
              <div style={{ padding: '12px 20px', background: 'rgba(239, 68, 68, 0.06)', borderBottom: '1px solid var(--border-secondary)', fontSize: '13px' }}>
                ⚠️ <strong>CRO Issues:</strong> These work orders encountered an issue flagged as CRO Issue. BDO cannot work on them; review comments, resolve the underlying points, and move the work order forward.
              </div>
              {(!queues.croIssuesQueue || queues.croIssuesQueue.length === 0) ? (
                <div className="empty-state">
                  <div className="icon">✅</div>
                  <h3>No CRO Issues Active</h3>
                  <p>There are no work orders currently flagged with CRO issues.</p>
                </div>
              ) : (
                <PaginatedTableSection items={croIssuesSort.sortedItems} defaultPageSize={10} pageSizeOptions={[5, 10, 20, 50]}>
                  {(paginatedItems) => (
                    <div style={{ overflowX: 'auto' }}>
                      <table>
                        <thead>
                          <tr>
                            <SortableTh
                              label="WO Number"
                              columnKey="wo_number"
                              sortKey={croIssuesSort.sortKey}
                              sortDirection={croIssuesSort.sortDirection}
                              onSort={croIssuesSort.handleSort}
                            />
                            <SortableTh
                              label="Client / LLC"
                              columnKey="client_name"
                              sortKey={croIssuesSort.sortKey}
                              sortDirection={croIssuesSort.sortDirection}
                              onSort={croIssuesSort.handleSort}
                            />
                            <SortableTh
                              label="Address"
                              columnKey="address"
                              sortKey={croIssuesSort.sortKey}
                              sortDirection={croIssuesSort.sortDirection}
                              onSort={croIssuesSort.handleSort}
                            />
                            <SortableTh
                              label="Issue Type"
                              columnKey="issue_type"
                              sortKey={croIssuesSort.sortKey}
                              sortDirection={croIssuesSort.sortDirection}
                              onSort={croIssuesSort.handleSort}
                            />
                            <SortableTh
                              label="Priority"
                              columnKey="priority"
                              sortKey={croIssuesSort.sortKey}
                              sortDirection={croIssuesSort.sortDirection}
                              onSort={croIssuesSort.handleSort}
                            />
                            <SortableTh
                              label="Updated"
                              columnKey="updated_at"
                              sortKey={croIssuesSort.sortKey}
                              sortDirection={croIssuesSort.sortDirection}
                              onSort={croIssuesSort.handleSort}
                            />
                            <th>Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                          {paginatedItems.map(wo => (
                            <tr key={wo.id}>
                              <td>
                                <Link href={`/work-orders/${wo.id}`} className="wo-number">
                                  {wo.wo_number}
                                </Link>
                              </td>
                              <td>
                                <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{wo.client_name}</div>
                                <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{wo.llc_name || '—'}</div>
                              </td>
                              <td><span className="text-truncate" title={wo.address}>{wo.address}</span></td>
                              <td>
                                <span className="tag" style={{ background: 'var(--error-bg)', color: 'var(--error)', fontWeight: 600 }}>
                                  🚨 CRO Issue
                                </span>
                                {wo.issue_reason && (
                                  <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px', maxWidth: '240px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={wo.issue_reason}>
                                    {wo.issue_reason}
                                  </div>
                                )}
                              </td>
                              <td><span className="priority-badge" data-priority={wo.priority}>{wo.priority}</span></td>
                              <td style={{ fontSize: '12px' }}>{formatDate(wo.updated_at)}</td>
                              <td>
                                <Link href={`/work-orders/${wo.id}`} className="btn btn-sm btn-primary">
                                  🛠️ Review & Solve
                                </Link>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </PaginatedTableSection>
              )}
            </div>
          )}

          {/* Follow Up tab */}
          {croActiveTab === 'followUp' && (
            <div>
              <div style={{ padding: '12px 20px', background: 'rgba(245, 158, 11, 0.06)', borderBottom: '1px solid var(--border-secondary)', fontSize: '13px' }}>
                🔔 <strong>Follow Up Points to Resolve:</strong> BDO marked these WOs for follow up. Once you fix the follow up items, click <strong>Remark as RFO</strong> to return it to HOD/Manager.
              </div>
              {queues.followUpQueue.length === 0 ? (
                <div className="empty-state">
                  <div className="icon">🔔</div>
                  <h3>No follow-up items</h3>
                  <p>There are no work orders currently requiring CRO follow-up action.</p>
                </div>
              ) : (
                <PaginatedTableSection items={followUpSort.sortedItems} defaultPageSize={10} pageSizeOptions={[5, 10, 20, 50]}>
                  {(paginatedItems) => (
                    <div style={{ overflowX: 'auto' }}>
                      <table>
                        <thead>
                          <tr>
                            <SortableTh
                              label="WO Number"
                              columnKey="wo_number"
                              sortKey={followUpSort.sortKey}
                              sortDirection={followUpSort.sortDirection}
                              onSort={followUpSort.handleSort}
                            />
                            <SortableTh
                              label="Client / LLC"
                              columnKey="client_name"
                              sortKey={followUpSort.sortKey}
                              sortDirection={followUpSort.sortDirection}
                              onSort={followUpSort.handleSort}
                            />
                            <SortableTh
                              label="Address"
                              columnKey="address"
                              sortKey={followUpSort.sortKey}
                              sortDirection={followUpSort.sortDirection}
                              onSort={followUpSort.handleSort}
                            />
                            <SortableTh
                              label="Assigned BDO"
                              columnKey="bdo_name"
                              sortKey={followUpSort.sortKey}
                              sortDirection={followUpSort.sortDirection}
                              onSort={followUpSort.handleSort}
                            />
                            <SortableTh
                              label="Priority"
                              columnKey="priority"
                              sortKey={followUpSort.sortKey}
                              sortDirection={followUpSort.sortDirection}
                              onSort={followUpSort.handleSort}
                            />
                            <SortableTh
                              label="Due Date"
                              columnKey="due_date"
                              sortKey={followUpSort.sortKey}
                              sortDirection={followUpSort.sortDirection}
                              onSort={followUpSort.handleSort}
                            />
                            <th>Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                          {paginatedItems.map(wo => (
                            <tr key={wo.id}>
                              <td>
                                <Link href={`/work-orders/${wo.id}`} className="wo-number">
                                  {wo.wo_number}
                                </Link>
                              </td>
                              <td>
                                <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{wo.client_name}</div>
                                <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{wo.llc_name || '—'}</div>
                              </td>
                              <td><span className="text-truncate" title={wo.address}>{wo.address}</span></td>
                              <td><BdoBadge name={wo.bdo_name} fallback={<span>—</span>} /></td>
                              <td><span className="priority-badge" data-priority={wo.priority}>{wo.priority}</span></td>
                              <td style={{ fontSize: '12px' }}>{formatDate(wo.due_date)}</td>
                              <td>
                                <div style={{ display: 'flex', gap: '6px' }}>
                                  <button
                                    className="btn btn-sm btn-success"
                                    onClick={() => handleQuickAction(wo.id, 'remark_rfo', {}, `Have follow up points for ${wo.wo_number} been fixed? Remark as RFO and send to HOD/Manager.`)}
                                  >
                                    ✅ Remark as RFO
                                  </button>
                                  <Link href={`/work-orders/${wo.id}`} className="btn btn-sm btn-ghost">
                                    View
                                  </Link>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </PaginatedTableSection>
              )}
            </div>
          )}

          {/* Submitted review tab */}
          {croActiveTab === 'submitted' && (
            <div>
              <div style={{ padding: '12px 20px', background: 'rgba(139, 92, 246, 0.06)', borderBottom: '1px solid var(--border-secondary)', fontSize: '13px' }}>
                📤 <strong>Submitted Work Orders:</strong> BDO has submitted these orders. If there are client rejection issues or revisions required, click <strong>Mark as RTV</strong> to send to HOD/Manager for BDO re-assignment.
              </div>
              {queues.submittedQueue.length === 0 ? (
                <div className="empty-state">
                  <div className="icon">📤</div>
                  <h3>No submitted WOs</h3>
                  <p>No work orders are currently awaiting CRO review.</p>
                </div>
              ) : (
                <PaginatedTableSection items={submittedCroSort.sortedItems} defaultPageSize={10} pageSizeOptions={[5, 10, 20, 50]}>
                  {(paginatedItems) => (
                    <div style={{ overflowX: 'auto' }}>
                      <table>
                        <thead>
                          <tr>
                            <SortableTh
                              label="WO Number"
                              columnKey="wo_number"
                              sortKey={submittedCroSort.sortKey}
                              sortDirection={submittedCroSort.sortDirection}
                              onSort={submittedCroSort.handleSort}
                            />
                            <SortableTh
                              label="Client / LLC"
                              columnKey="client_name"
                              sortKey={submittedCroSort.sortKey}
                              sortDirection={submittedCroSort.sortDirection}
                              onSort={submittedCroSort.handleSort}
                            />
                            <SortableTh
                              label="Address"
                              columnKey="address"
                              sortKey={submittedCroSort.sortKey}
                              sortDirection={submittedCroSort.sortDirection}
                              onSort={submittedCroSort.handleSort}
                            />
                            <SortableTh
                              label="Status"
                              columnKey="status"
                              sortKey={submittedCroSort.sortKey}
                              sortDirection={submittedCroSort.sortDirection}
                              onSort={submittedCroSort.handleSort}
                            />
                            <SortableTh
                              label="Assigned BDO"
                              columnKey="bdo_name"
                              sortKey={submittedCroSort.sortKey}
                              sortDirection={submittedCroSort.sortDirection}
                              onSort={submittedCroSort.handleSort}
                            />
                            <SortableTh
                              label="Submitted Date"
                              columnKey="updated_at"
                              sortKey={submittedCroSort.sortKey}
                              sortDirection={submittedCroSort.sortDirection}
                              onSort={submittedCroSort.handleSort}
                            />
                            <th>Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                          {paginatedItems.map(wo => (
                            <tr key={wo.id}>
                              <td>
                                <Link href={`/work-orders/${wo.id}`} className="wo-number">
                                  {wo.wo_number}
                                </Link>
                              </td>
                              <td>
                                <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{wo.client_name}</div>
                                <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{wo.llc_name || '—'}</div>
                              </td>
                              <td><span className="text-truncate" title={wo.address}>{wo.address}</span></td>
                              <td><span className="status-badge" data-status={wo.status}>{wo.status}</span></td>
                              <td><BdoBadge name={wo.bdo_name} fallback={<span>—</span>} /></td>
                              <td style={{ fontSize: '12px' }}>{formatDate(wo.updated_at)}</td>
                              <td>
                                <div style={{ display: 'flex', gap: '6px' }}>
                                  <button
                                    className="btn btn-sm btn-warning"
                                    onClick={() => handleQuickAction(wo.id, 'rtv', {}, `Mark ${wo.wo_number} as RTV? It will be sent to HOD/Manager for BDO re-assignment.`)}
                                  >
                                    ↩️ Mark as RTV
                                  </button>
                                  <Link href={`/work-orders/${wo.id}`} className="btn btn-sm btn-ghost">
                                    View
                                  </Link>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </PaginatedTableSection>
              )}
            </div>
          )}

          {/* RTV Active tab */}
          {croActiveTab === 'rtv' && (
            <div>
              {queues.rtvQueue.length === 0 ? (
                <div className="empty-state">
                  <div className="icon">↩️</div>
                  <h3>No active RTVs</h3>
                  <p>None of your LLC work orders are in RTV status.</p>
                </div>
              ) : (
                <PaginatedTableSection items={rtvCroSort.sortedItems} defaultPageSize={10} pageSizeOptions={[5, 10, 20, 50]}>
                  {(paginatedItems) => (
                    <div style={{ overflowX: 'auto' }}>
                      <table>
                        <thead>
                          <tr>
                            <SortableTh
                              label="WO Number"
                              columnKey="wo_number"
                              sortKey={rtvCroSort.sortKey}
                              sortDirection={rtvCroSort.sortDirection}
                              onSort={rtvCroSort.handleSort}
                            />
                            <SortableTh
                              label="Client / LLC"
                              columnKey="client_name"
                              sortKey={rtvCroSort.sortKey}
                              sortDirection={rtvCroSort.sortDirection}
                              onSort={rtvCroSort.handleSort}
                            />
                            <SortableTh
                              label="Address"
                              columnKey="address"
                              sortKey={rtvCroSort.sortKey}
                              sortDirection={rtvCroSort.sortDirection}
                              onSort={rtvCroSort.handleSort}
                            />
                            <SortableTh
                              label="Status"
                              columnKey="status"
                              sortKey={rtvCroSort.sortKey}
                              sortDirection={rtvCroSort.sortDirection}
                              onSort={rtvCroSort.handleSort}
                            />
                            <SortableTh
                              label="Assigned BDO"
                              columnKey="bdo_name"
                              sortKey={rtvCroSort.sortKey}
                              sortDirection={rtvCroSort.sortDirection}
                              onSort={rtvCroSort.handleSort}
                            />
                            <SortableTh
                              label="RTV Since"
                              columnKey="rtv_at"
                              sortKey={rtvCroSort.sortKey}
                              sortDirection={rtvCroSort.sortDirection}
                              onSort={rtvCroSort.handleSort}
                            />
                            <th>Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                          {paginatedItems.map(wo => (
                            <tr key={wo.id}>
                              <td>
                                <Link href={`/work-orders/${wo.id}`} className="wo-number">
                                  {wo.wo_number}
                                </Link>
                              </td>
                              <td>
                                <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{wo.client_name}</div>
                                <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{wo.llc_name || '—'}</div>
                              </td>
                              <td><span className="text-truncate" title={wo.address}>{wo.address}</span></td>
                              <td><span className="status-badge" data-status="RTV">RTV</span></td>
                              <td><BdoBadge name={wo.bdo_name} fallback={<span>—</span>} /></td>
                              <td style={{ fontSize: '12px' }}>{formatTime(wo.rtv_at || wo.updated_at)}</td>
                              <td>
                                <Link href={`/work-orders/${wo.id}`} className="btn btn-sm btn-secondary">
                                  View Details
                                </Link>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </PaginatedTableSection>
              )}
            </div>
          )}

          {/* CRO Cancellation Requests Tab */}
          {croActiveTab === 'cancellations' && (
            <div>
              <div style={{ padding: '12px 20px', background: 'rgba(239, 68, 68, 0.06)', borderBottom: '1px solid var(--border-secondary)', fontSize: '13px' }}>
                🚫 <strong>Pending Cancellation Requests:</strong> Work orders for which cancellation has been requested. These are currently under review by HOD/Manager.
              </div>
              {(!queues.cancellationQueue || queues.cancellationQueue.length === 0) ? (
                <div className="empty-state">
                  <div className="icon">🎉</div>
                  <h3>No pending cancellation requests</h3>
                  <p>You have no pending cancellation requests awaiting approval.</p>
                </div>
              ) : (
                <PaginatedTableSection items={cancellationSort.sortedItems} defaultPageSize={10} pageSizeOptions={[5, 10, 20, 50]}>
                  {(paginatedItems) => (
                    <div style={{ overflowX: 'auto' }}>
                      <table>
                        <thead>
                          <tr>
                            <SortableTh
                              label="WO Number"
                              columnKey="wo_number"
                              sortKey={cancellationSort.sortKey}
                              sortDirection={cancellationSort.sortDirection}
                              onSort={cancellationSort.handleSort}
                            />
                            <SortableTh
                              label="Client / LLC"
                              columnKey="client_name"
                              sortKey={cancellationSort.sortKey}
                              sortDirection={cancellationSort.sortDirection}
                              onSort={cancellationSort.handleSort}
                            />
                            <SortableTh
                              label="Address"
                              columnKey="address"
                              sortKey={cancellationSort.sortKey}
                              sortDirection={cancellationSort.sortDirection}
                              onSort={cancellationSort.handleSort}
                            />
                            <SortableTh
                              label="Current Status"
                              columnKey="current_status"
                              sortKey={cancellationSort.sortKey}
                              sortDirection={cancellationSort.sortDirection}
                              onSort={cancellationSort.handleSort}
                            />
                            <SortableTh
                              label="Cancellation Reason"
                              columnKey="cancellation_reason"
                              sortKey={cancellationSort.sortKey}
                              sortDirection={cancellationSort.sortDirection}
                              onSort={cancellationSort.handleSort}
                              style={{ minWidth: '220px', maxWidth: '320px' }}
                            />
                            <SortableTh
                              label="Requested At"
                              columnKey="request_created_at"
                              sortKey={cancellationSort.sortKey}
                              sortDirection={cancellationSort.sortDirection}
                              onSort={cancellationSort.handleSort}
                            />
                            <SortableTh
                              label="Review Status"
                              columnKey="review_status"
                              sortKey={cancellationSort.sortKey}
                              sortDirection={cancellationSort.sortDirection}
                              onSort={cancellationSort.handleSort}
                            />
                            <th style={{ textAlign: 'right' }}>Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                          {paginatedItems.map((req) => (
                            <tr key={req.request_id}>
                              <td style={{ fontWeight: 600 }}>
                                <Link href={`/work-orders/${req.wo_id}`} className="wo-number">
                                  {req.wo_number}
                                </Link>
                              </td>
                              <td>
                                <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{req.client_name || '—'}</div>
                                <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{req.llc_name ? `🏛️ ${req.llc_name}` : '—'}</div>
                              </td>
                              <td><span className="text-truncate" title={req.address}>{req.address}</span></td>
                              <td>
                                <span className="status-badge" data-status={req.current_status} style={{ fontSize: '11px' }}>
                                  {req.current_status}
                                </span>
                              </td>
                              <td style={{ whiteSpace: 'normal', minWidth: '220px', maxWidth: '320px', verticalAlign: 'top' }}>
                                <div
                                  style={{
                                    fontSize: '12px',
                                    background: 'rgba(239, 68, 68, 0.08)',
                                    border: '1px solid rgba(239, 68, 68, 0.2)',
                                    borderRadius: '6px',
                                    padding: '6px 10px',
                                    color: 'var(--text-primary)',
                                    lineHeight: '1.4',
                                    wordBreak: 'break-word',
                                    whiteSpace: 'normal',
                                    display: '-webkit-box',
                                    WebkitLineClamp: expandedReasons[req.request_id] ? 'unset' : 2,
                                    WebkitBoxOrient: 'vertical',
                                    overflow: expandedReasons[req.request_id] ? 'visible' : 'hidden',
                                    textOverflow: 'ellipsis',
                                    cursor: 'pointer',
                                  }}
                                  onClick={() => setViewReasonReq(req)}
                                  title="Click to view full reason in popup"
                                >
                                  &ldquo;{req.cancellation_reason}&rdquo;
                                </div>
                                {req.cancellation_reason && req.cancellation_reason.length > 70 && (
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '4px' }}>
                                    <button
                                      type="button"
                                      onClick={() => toggleReasonExpand(req.request_id)}
                                      style={{
                                        background: 'none',
                                        border: 'none',
                                        padding: 0,
                                        fontSize: '11px',
                                        color: 'var(--accent-primary)',
                                        cursor: 'pointer',
                                        fontWeight: 600,
                                      }}
                                    >
                                      {expandedReasons[req.request_id] ? 'Show less ▴' : 'Show full ▾'}
                                    </button>
                                    <span style={{ color: 'var(--border-primary)', fontSize: '10px' }}>•</span>
                                    <button
                                      type="button"
                                      onClick={() => setViewReasonReq(req)}
                                      style={{
                                        background: 'none',
                                        border: 'none',
                                        padding: 0,
                                        fontSize: '11px',
                                        color: 'var(--text-muted)',
                                        cursor: 'pointer',
                                        textDecoration: 'underline',
                                      }}
                                    >
                                      View popup
                                    </button>
                                  </div>
                                )}
                              </td>
                              <td style={{ fontSize: '12px', whiteSpace: 'nowrap' }}>
                                <div>{formatTime(req.request_created_at)}</div>
                                <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{formatUtcMinus5DateTime(req.request_created_at)}</div>
                              </td>
                              <td>
                                <span className="tag" style={{ background: 'rgba(239, 68, 68, 0.15)', color: '#ef4444', fontWeight: 600, fontSize: '11px' }}>
                                  ⏳ Pending Approval
                                </span>
                              </td>
                              <td style={{ textAlign: 'right' }}>
                                <Link href={`/work-orders/${req.wo_id}`} className="btn btn-sm btn-secondary">
                                  View Details
                                </Link>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </PaginatedTableSection>
              )}
            </div>
          )}
        </div>
      )}

      {/* HOD & BDO MANAGER QUEUES */}
      {isAdmin(user.role) && (
        <>
          {/* Work Order Cancellation Requests Queue */}
          <div id="cancellation-queue" className="card" style={{ marginBottom: 'var(--space-xl)', border: (queues.cancellationQueue?.length || 0) > 0 ? '1px solid rgba(239, 68, 68, 0.35)' : undefined }}>
            <div className="card-header">
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <h3 className="card-title" style={{ color: (queues.cancellationQueue?.length || 0) > 0 ? '#ef4444' : undefined }}>
                    🚫 Work Order Cancellation Requests
                  </h3>
                  {(queues.cancellationQueue?.length || 0) > 0 && (
                    <span className="tag" style={{ background: 'rgba(239, 68, 68, 0.15)', color: '#ef4444', fontWeight: 700, border: '1px solid rgba(239, 68, 68, 0.3)' }}>
                      {queues.cancellationQueue?.length} Pending Approval
                    </span>
                  )}
                </div>
                <p style={{ margin: '4px 0 0', fontSize: '13px', color: 'var(--text-muted)' }}>
                  Work orders requested for cancellation by CROs. Approving will transition the order to &apos;Cancelled&apos;. Rejecting will keep it in its original workflow status.
                </p>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span className="tag" style={{ background: (queues.cancellationQueue?.length || 0) > 0 ? 'rgba(239, 68, 68, 0.15)' : 'var(--bg-tertiary)', color: (queues.cancellationQueue?.length || 0) > 0 ? '#ef4444' : 'var(--text-muted)', fontWeight: 600 }}>
                  {queues.cancellationQueue?.length || 0} Requests
                </span>
              </div>
            </div>

            {(!queues.cancellationQueue || queues.cancellationQueue.length === 0) ? (
              <div className="empty-state">
                <div className="icon">✅</div>
                <h3>No pending cancellation requests</h3>
                <p>All work order cancellation requests have been reviewed and resolved.</p>
              </div>
            ) : (
              <PaginatedTableSection items={cancellationSort.sortedItems} defaultPageSize={10} pageSizeOptions={[5, 10, 20, 50]}>
                {(paginatedItems) => (
                  <div style={{ overflowX: 'auto' }}>
                    <table>
                      <thead>
                        <tr>
                          <SortableTh
                            label="WO Number"
                            columnKey="wo_number"
                            sortKey={cancellationSort.sortKey}
                            sortDirection={cancellationSort.sortDirection}
                            onSort={cancellationSort.handleSort}
                          />
                          <SortableTh
                            label="Client / LLC"
                            columnKey="client_name"
                            sortKey={cancellationSort.sortKey}
                            sortDirection={cancellationSort.sortDirection}
                            onSort={cancellationSort.handleSort}
                          />
                          <SortableTh
                            label="Property Address"
                            columnKey="address"
                            sortKey={cancellationSort.sortKey}
                            sortDirection={cancellationSort.sortDirection}
                            onSort={cancellationSort.handleSort}
                          />
                          <SortableTh
                            label="Status / Type"
                            columnKey="current_status"
                            sortKey={cancellationSort.sortKey}
                            sortDirection={cancellationSort.sortDirection}
                            onSort={cancellationSort.handleSort}
                          />
                          <SortableTh
                            label="Requested By"
                            columnKey="requested_by_name"
                            sortKey={cancellationSort.sortKey}
                            sortDirection={cancellationSort.sortDirection}
                            onSort={cancellationSort.handleSort}
                          />
                          <SortableTh
                            label="Reason for Cancellation"
                            columnKey="cancellation_reason"
                            sortKey={cancellationSort.sortKey}
                            sortDirection={cancellationSort.sortDirection}
                            onSort={cancellationSort.handleSort}
                            style={{ minWidth: '220px', maxWidth: '320px' }}
                          />
                          <SortableTh
                            label="Requested At"
                            columnKey="request_created_at"
                            sortKey={cancellationSort.sortKey}
                            sortDirection={cancellationSort.sortDirection}
                            onSort={cancellationSort.handleSort}
                          />
                          <th style={{ textAlign: 'right', minWidth: '180px' }}>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {paginatedItems.map((req) => (
                          <tr key={req.request_id} style={{ borderLeft: '3px solid #ef4444' }}>
                            <td style={{ fontWeight: 600 }}>
                              <Link href={`/work-orders/${req.wo_id}`} className="table-link" style={{ color: 'var(--accent-primary)', fontWeight: 700 }}>
                                {req.wo_number}
                              </Link>
                              {req.priority && req.priority !== 'Normal' && req.priority !== 'Medium' && (
                                <div style={{ marginTop: '2px' }}>
                                  <span className="priority-badge" data-priority={req.priority} style={{ fontSize: '10px' }}>
                                    {req.priority}
                                  </span>
                                </div>
                              )}
                            </td>
                            <td>
                              <div style={{ fontWeight: 500 }}>{req.client_name || '—'}</div>
                              {req.llc_name && (
                                <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>🏛️ {req.llc_name}</div>
                              )}
                            </td>
                            <td>
                              <div style={{ maxWidth: '200px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={req.address || ''}>
                                {req.address || '—'}
                              </div>
                            </td>
                            <td>
                              <span className="status-badge" data-status={req.current_status} style={{ fontSize: '11px' }}>
                                {req.current_status}
                              </span>
                              {req.work_type && (
                                <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>
                                  {req.work_type}
                                </div>
                              )}
                            </td>
                            <td>
                              <div style={{ fontWeight: 500 }}>👤 {req.requested_by_name}</div>
                              <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{roleLabel[req.requested_by_role] || req.requested_by_role}</div>
                            </td>
                            <td style={{ whiteSpace: 'normal', minWidth: '220px', maxWidth: '320px', verticalAlign: 'top' }}>
                              <div
                                style={{
                                  fontSize: '12px',
                                  background: 'rgba(239, 68, 68, 0.08)',
                                  border: '1px solid rgba(239, 68, 68, 0.2)',
                                  borderRadius: '6px',
                                  padding: '6px 10px',
                                  color: 'var(--text-primary)',
                                  lineHeight: '1.4',
                                  wordBreak: 'break-word',
                                  whiteSpace: 'normal',
                                  display: '-webkit-box',
                                  WebkitLineClamp: expandedReasons[req.request_id] ? 'unset' : 2,
                                  WebkitBoxOrient: 'vertical',
                                  overflow: expandedReasons[req.request_id] ? 'visible' : 'hidden',
                                  textOverflow: 'ellipsis',
                                  cursor: 'pointer',
                                }}
                                onClick={() => setViewReasonReq(req)}
                                title="Click to view full cancellation reason in popup"
                              >
                                &ldquo;{req.cancellation_reason}&rdquo;
                              </div>
                              {req.cancellation_reason && req.cancellation_reason.length > 70 && (
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '4px' }}>
                                  <button
                                    type="button"
                                    onClick={() => toggleReasonExpand(req.request_id)}
                                    style={{
                                      background: 'none',
                                      border: 'none',
                                      padding: 0,
                                      fontSize: '11px',
                                      color: 'var(--accent-primary)',
                                      cursor: 'pointer',
                                      fontWeight: 600,
                                    }}
                                  >
                                    {expandedReasons[req.request_id] ? 'Show less ▴' : 'Show full ▾'}
                                  </button>
                                  <span style={{ color: 'var(--text-muted)', fontSize: '10px' }}>•</span>
                                  <button
                                    type="button"
                                    onClick={() => setViewReasonReq(req)}
                                    style={{
                                      background: 'none',
                                      border: 'none',
                                      padding: 0,
                                      fontSize: '11px',
                                      color: 'var(--text-muted)',
                                      cursor: 'pointer',
                                      textDecoration: 'underline',
                                    }}
                                  >
                                    View popup
                                  </button>
                                </div>
                              )}
                            </td>
                            <td style={{ fontSize: '12px', color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
                              <div>{formatTime(req.request_created_at)}</div>
                              <div style={{ fontSize: '11px' }}>{formatUtcMinus5DateTime(req.request_created_at)}</div>
                            </td>
                            <td>
                              <div style={{ display: 'flex', gap: '6px', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                                <button
                                  type="button"
                                  className="btn btn-sm"
                                  style={{
                                    background: 'rgba(16, 185, 129, 0.15)',
                                    color: '#10b981',
                                    border: '1px solid rgba(16, 185, 129, 0.3)',
                                    fontWeight: 600,
                                    fontSize: '11px',
                                    padding: '4px 8px',
                                  }}
                                  onClick={() => handleOpenCancelModal(req, 'approve')}
                                  title="Approve cancellation and move WO to Cancelled"
                                >
                                  ✅ Approve
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-sm"
                                  style={{
                                    background: 'rgba(239, 68, 68, 0.12)',
                                    color: '#ef4444',
                                    border: '1px solid rgba(239, 68, 68, 0.3)',
                                    fontWeight: 600,
                                    fontSize: '11px',
                                    padding: '4px 8px',
                                  }}
                                  onClick={() => handleOpenCancelModal(req, 'reject')}
                                  title="Reject cancellation request and restore WO to active status"
                                >
                                  ↩️ Reject
                                </button>
                                <Link
                                  href={`/work-orders/${req.wo_id}`}
                                  className="btn btn-secondary btn-sm"
                                  style={{ fontSize: '11px', padding: '4px 8px' }}
                                  title="Open work order details"
                                >
                                  👁️ View
                                </Link>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </PaginatedTableSection>
            )}
          </div>
          {/* Need to Assign Queue */}
          <div className="card" style={{ marginBottom: 'var(--space-xl)' }}>
            <div className="card-header">
              <div>
                <h3 className="card-title">👤 Need to Assign Queue (Marked RFO by CRO)</h3>
                <p style={{ margin: '4px 0 0', fontSize: '13px', color: 'var(--text-muted)' }}>
                  Work orders marked as RFO by CRO waiting for BDO assignment. Assigning places the work order in &apos;Not in Action&apos; until the BDO starts working.
                </p>
              </div>
              <span className="tag" style={{ background: 'var(--warning-bg)', color: 'var(--warning)', fontWeight: 600 }}>
                {queues.needToAssignQueue.length} Ready to Assign
              </span>
            </div>

            {queues.needToAssignQueue.length === 0 ? (
              <div className="empty-state">
                <div className="icon">🎉</div>
                <h3>No unassigned RFO orders</h3>
                <p>All work orders marked as RFO have been assigned to BDO members.</p>
              </div>
            ) : (
              <PaginatedTableSection items={needToAssignSort.sortedItems} defaultPageSize={10} pageSizeOptions={[5, 10, 20, 50]}>
                {(paginatedItems) => (
                  <div style={{ overflowX: 'auto' }}>
                    <table>
                      <thead>
                        <tr>
                          <SortableTh
                            label="WO Number"
                            columnKey="wo_number"
                            sortKey={needToAssignSort.sortKey}
                            sortDirection={needToAssignSort.sortDirection}
                            onSort={needToAssignSort.handleSort}
                          />
                          <SortableTh
                            label="Client / LLC"
                            columnKey="client_name"
                            sortKey={needToAssignSort.sortKey}
                            sortDirection={needToAssignSort.sortDirection}
                            onSort={needToAssignSort.handleSort}
                          />
                          <SortableTh
                            label="Address"
                            columnKey="address"
                            sortKey={needToAssignSort.sortKey}
                            sortDirection={needToAssignSort.sortDirection}
                            onSort={needToAssignSort.handleSort}
                          />
                          <SortableTh
                            label="Priority"
                            columnKey="priority"
                            sortKey={needToAssignSort.sortKey}
                            sortDirection={needToAssignSort.sortDirection}
                            onSort={needToAssignSort.handleSort}
                          />
                          <SortableTh
                            label="Verified CRO"
                            columnKey="cro_name"
                            sortKey={needToAssignSort.sortKey}
                            sortDirection={needToAssignSort.sortDirection}
                            onSort={needToAssignSort.handleSort}
                          />
                          <SortableTh
                            label="RFO Date"
                            columnKey="rfo_date"
                            sortKey={needToAssignSort.sortKey}
                            sortDirection={needToAssignSort.sortDirection}
                            onSort={needToAssignSort.handleSort}
                          />
                          <SortableTh
                            label="Due Date"
                            columnKey="due_date"
                            sortKey={needToAssignSort.sortKey}
                            sortDirection={needToAssignSort.sortDirection}
                            onSort={needToAssignSort.handleSort}
                          />
                          <th>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {paginatedItems.map(wo => (
                          <tr key={wo.id}>
                            <td>
                              <Link href={`/work-orders/${wo.id}`} className="wo-number">
                                {wo.wo_number}
                              </Link>
                              {(wo.status === 'In field Submission' || wo.in_field_submitted === 1) && (
                                <div style={{ marginTop: '2px' }}>
                                  <span className="badge-in-field-submitted" style={{ fontSize: '10px', padding: '1px 5px' }} title={wo.status === 'In field Submission' ? 'Pending BDO assignment for In-Field Submission' : 'Was in-field submitted'}>
                                    📍 In-Field
                                  </span>
                                </div>
                              )}
                            </td>
                            <td>
                              <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{wo.client_name}</div>
                              <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{wo.llc_name || '—'}</div>
                            </td>
                            <td><span className="text-truncate" title={wo.address}>{wo.address}</span></td>
                            <td>
                              <span
                                className="priority-badge"
                                data-priority={wo.priority}
                                style={isAdmin(user.role) ? { cursor: 'pointer' } : undefined}
                                onClick={isAdmin(user.role) ? () => handleOpenPriorityModal(wo) : undefined}
                                title={isAdmin(user.role) ? 'Click to change priority' : undefined}
                              >
                                {wo.priority} {isAdmin(user.role) && '✏️'}
                              </span>
                            </td>
                            <td>{wo.cro_name || '—'}</td>
                            <td style={{ fontSize: '12px' }}>{formatDate(wo.rfo_date)}</td>
                            <td style={{ fontSize: '12px' }}>{formatDate(wo.due_date)}</td>
                            <td>
                              <div style={{ display: 'flex', gap: '6px' }}>
                                <button
                                  className="btn btn-sm btn-primary"
                                  onClick={() => {
                                    setAssignWo(wo);
                                    setSelectedBdoId('');
                                  }}
                                >
                                  👤 Assign BDO
                                </button>
                                <button
                                  className="btn btn-sm btn-secondary"
                                  style={{ color: '#f59e0b', borderColor: 'rgba(245, 158, 11, 0.4)' }}
                                  onClick={() => handleMoveBackToCro(wo.id, wo.wo_number)}
                                  title="Move this work order back to CRO dashboard"
                                >
                                  ↩️ Back to CRO
                                </button>
                                <Link href={`/work-orders/${wo.id}`} className="btn btn-sm btn-ghost">
                                  View
                                </Link>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </PaginatedTableSection>
            )}
          </div>

          {/* RTV Needs Re-assignment Queue */}
          <div className="card" style={{ marginBottom: 'var(--space-xl)' }}>
            <div className="card-header">
              <div>
                <h3 className="card-title">↩️ RTV Queue — Needs BDO Re-assignment</h3>
                <p style={{ margin: '4px 0 0', fontSize: '13px', color: 'var(--text-muted)' }}>
                  Work orders marked as RTV by CRO. Re-assign to the same BDO or choose a different one to fix the revision points.
                </p>
              </div>
              <span className="tag" style={{ background: 'rgba(249, 115, 22, 0.15)', color: 'var(--status-rtv)', fontWeight: 600 }}>
                {queues.rtvQueue.length} Active RTV
              </span>
            </div>

            {queues.rtvQueue.length === 0 ? (
              <div className="empty-state">
                <div className="icon">✨</div>
                <h3>No active RTVs</h3>
                <p>No work orders are currently marked as RTV requiring re-assignment.</p>
              </div>
            ) : (
              <PaginatedTableSection items={rtvAdminSort.sortedItems} defaultPageSize={10} pageSizeOptions={[5, 10, 20, 50]}>
                {(paginatedItems) => (
                  <div style={{ overflowX: 'auto' }}>
                    <table>
                      <thead>
                        <tr>
                          <SortableTh
                            label="WO Number"
                            columnKey="wo_number"
                            sortKey={rtvAdminSort.sortKey}
                            sortDirection={rtvAdminSort.sortDirection}
                            onSort={rtvAdminSort.handleSort}
                          />
                          <SortableTh
                            label="Client / LLC"
                            columnKey="client_name"
                            sortKey={rtvAdminSort.sortKey}
                            sortDirection={rtvAdminSort.sortDirection}
                            onSort={rtvAdminSort.handleSort}
                          />
                          <SortableTh
                            label="Address"
                            columnKey="address"
                            sortKey={rtvAdminSort.sortKey}
                            sortDirection={rtvAdminSort.sortDirection}
                            onSort={rtvAdminSort.handleSort}
                          />
                          <SortableTh
                            label="Priority"
                            columnKey="priority"
                            sortKey={rtvAdminSort.sortKey}
                            sortDirection={rtvAdminSort.sortDirection}
                            onSort={rtvAdminSort.handleSort}
                          />
                          <SortableTh
                            label="Previous BDO"
                            columnKey="bdo_name"
                            sortKey={rtvAdminSort.sortKey}
                            sortDirection={rtvAdminSort.sortDirection}
                            onSort={rtvAdminSort.handleSort}
                          />
                          <SortableTh
                            label="Verified CRO"
                            columnKey="cro_name"
                            sortKey={rtvAdminSort.sortKey}
                            sortDirection={rtvAdminSort.sortDirection}
                            onSort={rtvAdminSort.handleSort}
                          />
                          <SortableTh
                            label="RTV Duration"
                            columnKey="rtv_at"
                            sortKey={rtvAdminSort.sortKey}
                            sortDirection={rtvAdminSort.sortDirection}
                            onSort={rtvAdminSort.handleSort}
                          />
                          <th>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {paginatedItems.map(wo => (
                          <tr key={wo.id}>
                            <td>
                              <Link href={`/work-orders/${wo.id}`} className="wo-number">
                                {wo.wo_number}
                              </Link>
                            </td>
                            <td>
                              <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{wo.client_name}</div>
                              <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{wo.llc_name || '—'}</div>
                            </td>
                            <td><span className="text-truncate" title={wo.address}>{wo.address}</span></td>
                            <td><span className="priority-badge" data-priority={wo.priority}>{wo.priority}</span></td>
                            <td><BdoBadge name={wo.bdo_name} fallback={<span style={{ color: 'var(--text-muted)' }}>None</span>} /></td>
                            <td>{wo.cro_name || '—'}</td>
                            <td style={{ fontSize: '12px', color: 'var(--warning)', fontWeight: 600 }}>{formatTime(wo.rtv_at || wo.updated_at)}</td>
                            <td>
                              <div style={{ display: 'flex', gap: '6px' }}>
                                <button
                                  className="btn btn-sm btn-warning"
                                  onClick={() => {
                                    setAssignWo(wo);
                                    setSelectedBdoId('');
                                  }}
                                >
                                  👤 Re-assign BDO
                                </button>
                                <Link href={`/work-orders/${wo.id}`} className="btn btn-sm btn-ghost">
                                  View
                                </Link>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </PaginatedTableSection>
            )}
          </div>

          {/* Not in Action Queue for HOD/Manager */}
          {queues.notInActionQueue.length > 0 && (
            <div className="card" style={{ marginBottom: 'var(--space-xl)' }}>
              <div className="card-header">
                <div>
                  <h3 className="card-title">⏳ Assigned Queue — Awaiting BDO Start (Not in Action)</h3>
                  <p style={{ margin: '4px 0 0', fontSize: '13px', color: 'var(--text-muted)' }}>
                    Work orders assigned to a BDO. These will transition to In Progress once the assigned member starts working.
                  </p>
                </div>
                <span className="tag" style={{ background: 'var(--tint-badge-bg)', color: 'var(--tint-badge-color)', fontWeight: 600 }}>
                  {queues.notInActionQueue.length} Awaiting Start
                </span>
              </div>
              <PaginatedTableSection items={notInActionAdminSort.sortedItems} defaultPageSize={10} pageSizeOptions={[5, 10, 20, 50]}>
                {(paginatedItems) => (
                  <div style={{ overflowX: 'auto' }}>
                    <table>
                      <thead>
                        <tr>
                          <SortableTh
                            label="WO Number"
                            columnKey="wo_number"
                            sortKey={notInActionAdminSort.sortKey}
                            sortDirection={notInActionAdminSort.sortDirection}
                            onSort={notInActionAdminSort.handleSort}
                          />
                          <SortableTh
                            label="Client / LLC"
                            columnKey="client_name"
                            sortKey={notInActionAdminSort.sortKey}
                            sortDirection={notInActionAdminSort.sortDirection}
                            onSort={notInActionAdminSort.handleSort}
                          />
                          <SortableTh
                            label="Address"
                            columnKey="address"
                            sortKey={notInActionAdminSort.sortKey}
                            sortDirection={notInActionAdminSort.sortDirection}
                            onSort={notInActionAdminSort.handleSort}
                          />
                          <SortableTh
                            label="Priority"
                            columnKey="priority"
                            sortKey={notInActionAdminSort.sortKey}
                            sortDirection={notInActionAdminSort.sortDirection}
                            onSort={notInActionAdminSort.handleSort}
                          />
                          <SortableTh
                            label="Assigned BDO"
                            columnKey="bdo_name"
                            sortKey={notInActionAdminSort.sortKey}
                            sortDirection={notInActionAdminSort.sortDirection}
                            onSort={notInActionAdminSort.handleSort}
                          />
                          <SortableTh
                            label="Due Date"
                            columnKey="due_date"
                            sortKey={notInActionAdminSort.sortKey}
                            sortDirection={notInActionAdminSort.sortDirection}
                            onSort={notInActionAdminSort.handleSort}
                          />
                          <th>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {paginatedItems.map(wo => (
                          <tr key={wo.id}>
                            <td>
                              <Link href={`/work-orders/${wo.id}`} className="wo-number">
                                {wo.wo_number}
                              </Link>
                            </td>
                            <td>
                              <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{wo.client_name}</div>
                              <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{wo.llc_name || '—'}</div>
                            </td>
                            <td><span className="text-truncate" title={wo.address}>{wo.address}</span></td>
                            <td>
                              <span
                                className="priority-badge"
                                data-priority={wo.priority}
                                style={isAdmin(user.role) ? { cursor: 'pointer' } : undefined}
                                onClick={isAdmin(user.role) ? () => handleOpenPriorityModal(wo) : undefined}
                                title={isAdmin(user.role) ? 'Click to change priority' : undefined}
                              >
                                {wo.priority} {isAdmin(user.role) && '✏️'}
                              </span>
                            </td>
                            <td><BdoBadge name={wo.bdo_name} /></td>
                            <td style={{ fontSize: '12px' }}>{formatDate(wo.due_date)}</td>
                            <td>
                              <div style={{ display: 'flex', gap: '6px' }}>
                                <button
                                  className="btn btn-sm btn-secondary"
                                  onClick={() => {
                                    setAssignWo(wo);
                                    setSelectedBdoId('');
                                  }}
                                >
                                  👤 Re-assign
                                </button>
                                <button
                                  className="btn btn-sm btn-ghost"
                                  style={{ color: 'var(--error)' }}
                                  onClick={() => handleUnassignBdo(wo.id, wo.wo_number, wo.bdo_name)}
                                  title="Unassign BDO and return to Need to Assign"
                                >
                                  ✕ Unassign
                                </button>
                                <Link href={`/work-orders/${wo.id}`} className="btn btn-sm btn-ghost">
                                  View
                                </Link>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </PaginatedTableSection>
            </div>
          )}
        </>
      )}

      {/* BDO PERSONAL QUEUES */}
      {user.role === 'BDO' && (
        <>
          {/* Waiting to Start (Not in Action) Queue */}
          <div className="card" style={{ marginBottom: 'var(--space-xl)', border: '1px solid rgba(59, 130, 246, 0.3)' }}>
            <div className="card-header" style={{ background: 'rgba(59, 130, 246, 0.05)' }}>
              <div>
                <h3 className="card-title" style={{ color: 'var(--accent-primary-hover)' }}>
                  📋 Assigned to You — Waiting to Start
                </h3>
                <p style={{ margin: '4px 0 0', fontSize: '13px', color: 'var(--text-muted)' }}>
                  Assigned by HOD/Manager. Click <strong>▶️ Start Working</strong> when you begin, which moves the order to <strong>In Progress</strong>.
                </p>
              </div>
              <span className="tag" style={{ background: 'rgba(59, 130, 246, 0.15)', color: 'var(--accent-primary-hover)', fontWeight: 600 }}>
                {queues.notInActionQueue.length} Ready to Start
              </span>
            </div>

            {queues.notInActionQueue.length === 0 ? (
              <div className="empty-state">
                <div className="icon">☕</div>
                <h3>No new assignments waiting to start</h3>
                <p>When HOD or Manager assigns a work order to you, it will appear here awaiting your action.</p>
              </div>
            ) : (
              <PaginatedTableSection items={notInActionBdoSort.sortedItems} defaultPageSize={10} pageSizeOptions={[5, 10, 20, 50]}>
                {(paginatedItems) => (
                  <div style={{ overflowX: 'auto' }}>
                    <table>
                      <thead>
                        <tr>
                          <SortableTh
                            label="WO Number"
                            columnKey="wo_number"
                            sortKey={notInActionBdoSort.sortKey}
                            sortDirection={notInActionBdoSort.sortDirection}
                            onSort={notInActionBdoSort.handleSort}
                          />
                          <SortableTh
                            label="Client / LLC"
                            columnKey="client_name"
                            sortKey={notInActionBdoSort.sortKey}
                            sortDirection={notInActionBdoSort.sortDirection}
                            onSort={notInActionBdoSort.handleSort}
                          />
                          <SortableTh
                            label="Address"
                            columnKey="address"
                            sortKey={notInActionBdoSort.sortKey}
                            sortDirection={notInActionBdoSort.sortDirection}
                            onSort={notInActionBdoSort.handleSort}
                          />
                          <SortableTh
                            label="Priority"
                            columnKey="priority"
                            sortKey={notInActionBdoSort.sortKey}
                            sortDirection={notInActionBdoSort.sortDirection}
                            onSort={notInActionBdoSort.handleSort}
                          />
                          <SortableTh
                            label="Due Date"
                            columnKey="due_date"
                            sortKey={notInActionBdoSort.sortKey}
                            sortDirection={notInActionBdoSort.sortDirection}
                            onSort={notInActionBdoSort.handleSort}
                          />
                          <th>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {paginatedItems.map(wo => (
                          <tr key={wo.id}>
                            <td><Link href={`/work-orders/${wo.id}`} className="wo-number">{wo.wo_number}</Link></td>
                            <td>
                              <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{wo.client_name}</div>
                              <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{wo.llc_name || '—'}</div>
                            </td>
                            <td><span className="text-truncate" title={wo.address}>{wo.address}</span></td>
                            <td><span className="priority-badge" data-priority={wo.priority}>{wo.priority}</span></td>
                            <td style={{ fontSize: '12px' }}>{formatDate(wo.due_date)}</td>
                            <td>
                              <div style={{ display: 'flex', gap: '6px' }}>
                                <button
                                  className="btn btn-sm btn-primary"
                                  onClick={() => handleQuickAction(wo.id, 'start', {}, `Start working on ${wo.wo_number}? Status will become In Progress.`)}
                                >
                                  ▶️ Start Working
                                </button>
                                <Link href={`/work-orders/${wo.id}`} className="btn btn-sm btn-ghost">Details</Link>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </PaginatedTableSection>
            )}
          </div>

          {/* Active Work Orders (In Progress) Queue */}
          {queues.inProgressQueue.length > 0 && (
            <div className="card" style={{ marginBottom: 'var(--space-xl)', border: '1px solid rgba(16, 185, 129, 0.3)' }}>
              <div className="card-header" style={{ background: 'rgba(16, 185, 129, 0.05)' }}>
                <div>
                  <h3 className="card-title" style={{ color: '#10b981' }}>
                    ⚡ Active Work Orders (In Progress)
                  </h3>
                  <p style={{ margin: '4px 0 0', fontSize: '13px', color: 'var(--text-muted)' }}>
                    Orders you are currently working on. Submit when completed or mark for follow-up if needed.
                  </p>
                </div>
                <span className="tag" style={{ background: 'rgba(16, 185, 129, 0.15)', color: '#10b981', fontWeight: 600 }}>
                  {queues.inProgressQueue.length} In Progress
                </span>
              </div>
              <PaginatedTableSection items={inProgressBdoSort.sortedItems} defaultPageSize={10} pageSizeOptions={[5, 10, 20, 50]}>
                {(paginatedItems) => (
                  <div style={{ overflowX: 'auto' }}>
                    <table>
                      <thead>
                        <tr>
                          <SortableTh
                            label="WO Number"
                            columnKey="wo_number"
                            sortKey={inProgressBdoSort.sortKey}
                            sortDirection={inProgressBdoSort.sortDirection}
                            onSort={inProgressBdoSort.handleSort}
                          />
                          <SortableTh
                            label="Client / LLC"
                            columnKey="client_name"
                            sortKey={inProgressBdoSort.sortKey}
                            sortDirection={inProgressBdoSort.sortDirection}
                            onSort={inProgressBdoSort.handleSort}
                          />
                          <SortableTh
                            label="Address"
                            columnKey="address"
                            sortKey={inProgressBdoSort.sortKey}
                            sortDirection={inProgressBdoSort.sortDirection}
                            onSort={inProgressBdoSort.handleSort}
                          />
                          <SortableTh
                            label="Priority"
                            columnKey="priority"
                            sortKey={inProgressBdoSort.sortKey}
                            sortDirection={inProgressBdoSort.sortDirection}
                            onSort={inProgressBdoSort.handleSort}
                          />
                          <SortableTh
                            label="Due Date"
                            columnKey="due_date"
                            sortKey={inProgressBdoSort.sortKey}
                            sortDirection={inProgressBdoSort.sortDirection}
                            onSort={inProgressBdoSort.handleSort}
                          />
                          <th>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {paginatedItems.map(wo => (
                          <tr key={wo.id}>
                            <td>
                              <Link href={`/work-orders/${wo.id}`} className="wo-number">{wo.wo_number}</Link>
                              {(wo.status === 'In field Submission' || wo.in_field_submitted === 1) && (
                                <div style={{ marginTop: '2px' }}>
                                  <span className="badge-in-field-submitted" style={{ fontSize: '10px', padding: '1px 5px' }} title={wo.status === 'In field Submission' ? 'Assigned for In-Field Submission' : 'Was in-field submitted'}>
                                    📍 In-Field
                                  </span>
                                </div>
                              )}
                            </td>
                            <td>
                              <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{wo.client_name}</div>
                              <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{wo.llc_name || '—'}</div>
                            </td>
                            <td><span className="text-truncate" title={wo.address}>{wo.address}</span></td>
                            <td><span className="priority-badge" data-priority={wo.priority}>{wo.priority}</span></td>
                            <td style={{ fontSize: '12px' }}>{formatDate(wo.due_date)}</td>
                            <td>
                              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                                {wo.status === 'In field Submission' ? (
                                  <button
                                    className="btn btn-sm btn-primary"
                                    onClick={() => handleQuickAction(wo.id, 'in_field_submitted', {}, `Mark ${wo.wo_number} as In-field Submitted? It will be sent back to CRO.`)}
                                  >
                                    📍 In-field Submitted
                                  </button>
                                ) : wo.status === 'In field Submitted' ? (
                                  <span
                                    className="tag"
                                    style={{ background: 'rgba(20, 184, 166, 0.15)', color: '#2dd4bf', padding: '3px 8px', borderRadius: '4px', fontSize: '11px', fontWeight: 600 }}
                                    title="In-field submission completed. Awaiting CRO review to mark RFO."
                                  >
                                    📍 In-Field Submitted (Awaiting CRO RFO)
                                  </span>
                                ) : (
                                  <>
                                    <button
                                      className="btn btn-sm btn-success"
                                      onClick={() => handleQuickAction(wo.id, 'submit', {}, `Submit ${wo.wo_number} for review?`)}
                                    >
                                      📤 Submit WO
                                    </button>
                                  </>
                                )}
                                <Link href={`/work-orders/${wo.id}`} className="btn btn-sm btn-ghost">Details</Link>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </PaginatedTableSection>
            </div>
          )}

          {/* RTV Items */}
          {queues.rtvQueue.length > 0 && (
            <div className="card" style={{ marginBottom: 'var(--space-xl)', border: '1px solid rgba(249, 115, 22, 0.4)' }}>
              <div className="card-header" style={{ background: 'rgba(249, 115, 22, 0.08)' }}>
                <h3 className="card-title" style={{ color: 'var(--status-rtv)' }}>⚠️ RTV Items Assigned to You</h3>
                <span className="tag" style={{ background: 'rgba(249, 115, 22, 0.2)', color: 'var(--status-rtv)' }}>
                  {queues.rtvQueue.length} RTV
                </span>
              </div>
              <PaginatedTableSection items={rtvBdoSort.sortedItems} defaultPageSize={10} pageSizeOptions={[5, 10, 20, 50]}>
                {(paginatedItems) => (
                  <div style={{ overflowX: 'auto' }}>
                    <table>
                      <thead>
                        <tr>
                          <SortableTh
                            label="WO Number"
                            columnKey="wo_number"
                            sortKey={rtvBdoSort.sortKey}
                            sortDirection={rtvBdoSort.sortDirection}
                            onSort={rtvBdoSort.handleSort}
                          />
                          <SortableTh
                            label="Client / LLC"
                            columnKey="client_name"
                            sortKey={rtvBdoSort.sortKey}
                            sortDirection={rtvBdoSort.sortDirection}
                            onSort={rtvBdoSort.handleSort}
                          />
                          <SortableTh
                            label="Address"
                            columnKey="address"
                            sortKey={rtvBdoSort.sortKey}
                            sortDirection={rtvBdoSort.sortDirection}
                            onSort={rtvBdoSort.handleSort}
                          />
                          <SortableTh
                            label="RTV Duration"
                            columnKey="rtv_at"
                            sortKey={rtvBdoSort.sortKey}
                            sortDirection={rtvBdoSort.sortDirection}
                            onSort={rtvBdoSort.handleSort}
                          />
                          <th>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {paginatedItems.map(wo => (
                          <tr key={wo.id}>
                            <td><Link href={`/work-orders/${wo.id}`} className="wo-number">{wo.wo_number}</Link></td>
                            <td>{wo.client_name} ({wo.llc_name || '—'})</td>
                            <td>{wo.address}</td>
                            <td style={{ color: 'var(--warning)', fontWeight: 600 }}>{formatTime(wo.rtv_at || wo.updated_at)}</td>
                            <td>
                              <div style={{ display: 'flex', gap: '6px' }}>
                                <button
                                  className="btn btn-sm btn-primary"
                                  onClick={() => handleQuickAction(wo.id, 'resubmit', {}, `Re-submit ${wo.wo_number} after fixing RTV points?`)}
                                >
                                  📤 Re-submit WO
                                </button>
                                <Link href={`/work-orders/${wo.id}`} className="btn btn-sm btn-ghost">Details</Link>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </PaginatedTableSection>
            </div>
          )}

          {/* BDO & CRO Issues Queue for BDO Visibility */}
          {(queues.issuesQueue?.length || 0) > 0 && (
            <div className="card" style={{ marginBottom: 'var(--space-xl)', border: '1px solid rgba(239, 68, 68, 0.4)' }}>
              <div className="card-header" style={{ background: 'rgba(239, 68, 68, 0.08)' }}>
                <div>
                  <h3 className="card-title" style={{ color: '#f87171' }}>
                    ⚠️ Issues ({queues.issuesQueue?.length || 0})
                  </h3>
                  <p style={{ margin: '4px 0 0', fontSize: '13px', color: 'var(--text-muted)' }}>
                    <strong>BDO Issues</strong> can be marked solved by you to resume work. <strong>CRO Issues</strong> stay locked for work until CRO marks them solved — click <em>View / Follow Up</em> to check updates or message CRO.
                  </p>
                </div>
                <span className="tag" style={{ background: 'rgba(239, 68, 68, 0.2)', color: '#f87171', fontWeight: 700 }}>
                  {queues.issuesQueue?.length || 0} Active
                </span>
              </div>
              <PaginatedTableSection items={bdoIssuesSort.sortedItems} defaultPageSize={10} pageSizeOptions={[5, 10, 20, 50]}>
                {(paginatedItems) => (
                  <div style={{ overflowX: 'auto' }}>
                    <table>
                      <thead>
                        <tr>
                          <SortableTh
                            label="WO Number"
                            columnKey="wo_number"
                            sortKey={bdoIssuesSort.sortKey}
                            sortDirection={bdoIssuesSort.sortDirection}
                            onSort={bdoIssuesSort.handleSort}
                          />
                          <SortableTh
                            label="Client / LLC"
                            columnKey="client_name"
                            sortKey={bdoIssuesSort.sortKey}
                            sortDirection={bdoIssuesSort.sortDirection}
                            onSort={bdoIssuesSort.handleSort}
                          />
                          <SortableTh
                            label="Address"
                            columnKey="address"
                            sortKey={bdoIssuesSort.sortKey}
                            sortDirection={bdoIssuesSort.sortDirection}
                            onSort={bdoIssuesSort.handleSort}
                          />
                          <SortableTh
                            label="Issue Type & Reason"
                            columnKey="issue_type"
                            sortKey={bdoIssuesSort.sortKey}
                            sortDirection={bdoIssuesSort.sortDirection}
                            onSort={bdoIssuesSort.handleSort}
                          />
                          <SortableTh
                            label="Priority"
                            columnKey="priority"
                            sortKey={bdoIssuesSort.sortKey}
                            sortDirection={bdoIssuesSort.sortDirection}
                            onSort={bdoIssuesSort.handleSort}
                          />
                          <th>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {paginatedItems.map(wo => {
                          const isCroIssueRow = wo.issue_type === 'CRO';
                          const isBdoIssueRow = wo.issue_type === 'BDO' || wo.issue_type === 'Client';
                          return (
                            <tr key={wo.id}>
                              <td><Link href={`/work-orders/${wo.id}`} className="wo-number">{wo.wo_number}</Link></td>
                              <td>
                                <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{wo.client_name}</div>
                                <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{wo.llc_name || '—'}</div>
                              </td>
                              <td><span className="text-truncate" title={wo.address}>{wo.address}</span></td>
                              <td>
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', alignItems: 'flex-start' }}>
                                  {isCroIssueRow ? (
                                    <span className="tag" style={{ background: 'rgba(239, 68, 68, 0.16)', color: '#f87171', border: '1px solid rgba(239, 68, 68, 0.35)', fontWeight: 700, fontSize: '11px' }}>
                                      🚨 CRO Issue (Waiting on CRO)
                                    </span>
                                  ) : isBdoIssueRow ? (
                                    <span className="tag" style={{ background: 'rgba(245, 158, 11, 0.16)', color: '#fbbf24', border: '1px solid rgba(245, 158, 11, 0.35)', fontWeight: 700, fontSize: '11px' }}>
                                      ⚠️ {wo.issue_type} Issue
                                    </span>
                                  ) : (
                                    <span className="tag" style={{ background: 'rgba(148, 163, 184, 0.16)', color: 'var(--text-secondary)', border: '1px solid rgba(148, 163, 184, 0.3)', fontWeight: 700, fontSize: '11px' }}>
                                      ⚠️ Issue (Type Not Specified)
                                    </span>
                                  )}
                                  {wo.issue_reason && (
                                    <span style={{ fontSize: '11px', color: 'var(--text-muted)', maxWidth: '280px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={wo.issue_reason}>
                                      {wo.issue_reason}
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td><span className="priority-badge" data-priority={wo.priority}>{wo.priority}</span></td>
                              <td>
                                <Link
                                  href={`/work-orders/${wo.id}`}
                                  className={`btn btn-sm ${isCroIssueRow ? 'btn-secondary' : 'btn-primary'}`}
                                >
                                  {isCroIssueRow ? '💬 View / Follow Up' : '🛠️ Open & Solve'}
                                </Link>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </PaginatedTableSection>
            </div>
          )}
        </>
      )}

      {/* Recent Activity */}
      <div className="card">
        <div className="card-header">
          <h3 className="card-title">Recent Activity</h3>
          <Link href="/work-orders" className="btn btn-ghost btn-sm">
            View All WOs →
          </Link>
        </div>
        {activity.length === 0 ? (
          <div className="empty-state">
            <div className="icon">📭</div>
            <h3>No recent activity</h3>
            <p>Activity will appear here once work orders are updated</p>
          </div>
        ) : (
          <div className="timeline">
            {activity.map(item => (
              <div key={item.id} className="timeline-item">
                <div className="timeline-dot" style={{
                  background: item.new_status === 'Issue' || item.new_status === 'Cancelled' ? 'var(--error)' :
                    item.new_status === 'Paid & Closed' || item.new_status === 'Closed' ? 'var(--success)' :
                    item.new_status === 'Submitted' || item.new_status === 'Re-submitted' ? 'var(--accent-primary)' :
                    item.new_status === 'Need to Assign' ? '#facc15' :
                    item.new_status === 'Pending RFO' ? '#c084fc' :
                    'var(--border-primary)'
                }} />
                <div className="timeline-content">
                  <div className="timeline-action">
                    <Link href={`/work-orders/${item.wo_id}`} style={{ color: 'var(--accent-primary-hover)', textDecoration: 'none', fontWeight: 600 }}>
                      {item.wo_number}
                    </Link>
                    {' — '}{item.action}
                  </div>
                  <div className="timeline-meta">
                    {item.user_name || 'System'} · {formatTime(item.created_at)} · {formatUtcMinus5DateTime(item.created_at, { includeSeconds: false, shortTz: true })}
                    {item.new_status && (
                      <span className="status-badge" data-status={item.new_status} style={{ marginLeft: '8px', fontSize: '10px', padding: '1px 8px' }}>
                        {item.new_status}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Assign BDO Modal */}
      {assignWo && (
        <div className="modal-overlay" onClick={() => setAssignWo(null)}>
          <div className="modal" onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Assign BDO: {assignWo.wo_number}</h3>
              <button className="btn btn-ghost btn-icon" onClick={() => setAssignWo(null)}>✕</button>
            </div>
            <form onSubmit={handleAssignBdo}>
              <div className="modal-body">
                <p style={{ color: 'var(--text-muted)', fontSize: '13px', marginBottom: '16px' }}>
                  Assigning a BDO member to <strong>{assignWo.wo_number}</strong> ({assignWo.client_name} · {assignWo.llc_name || 'No LLC'}). Status will be set to <strong>Not in Action</strong> until the assigned member clicks &quot;Start Working&quot;.
                </p>
                {assignWo.bdo_name && (
                  <div style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: '10px 14px',
                    background: 'var(--bg-tertiary)',
                    borderRadius: 'var(--radius-md)',
                    marginBottom: '16px',
                    border: '1px solid var(--border-secondary)'
                  }}>
                    <div>
                      <div style={{ fontSize: '11px', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>Currently Assigned</div>
                      <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{assignWo.bdo_name}</div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-sm btn-secondary"
                      style={{ color: 'var(--error)', borderColor: 'rgba(239, 68, 68, 0.4)' }}
                      onClick={() => handleUnassignBdo(assignWo.id, assignWo.wo_number, assignWo.bdo_name)}
                      disabled={assigning}
                    >
                      ✕ Unassign BDO
                    </button>
                  </div>
                )}
                <div className="form-group">
                  <label className="form-label">Select BDO Member</label>
                  <select
                    className="form-select"
                    value={selectedBdoId}
                    onChange={e => setSelectedBdoId(e.target.value)}
                    required
                  >
                    <option value="">-- Choose BDO --</option>
                    {bdos.map(b => (
                      <option key={b.id} value={b.id}>
                        {b.name} ({b.email})
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={() => setAssignWo(null)}>Cancel</button>
                <button type="submit" className="btn btn-primary" disabled={assigning || !selectedBdoId}>
                  {assigning ? 'Assigning...' : 'Confirm Assignment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Card Drill-Down Modal */}
      {showCardModal && selectedCard && (
        <div className="modal-overlay" onClick={closeCardModal}>
          <div
            className="modal modal-lg"
            onClick={e => e.stopPropagation()}
            style={{ display: 'flex', flexDirection: 'column', maxHeight: '90vh' }}
          >
            <div className="modal-header" style={{ alignItems: 'flex-start' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                <div
                  className="stat-icon"
                  style={{
                    background: selectedCard.bg,
                    color: selectedCard.color,
                    width: '42px',
                    height: '42px',
                    fontSize: '22px',
                  }}
                >
                  {selectedCard.icon}
                </div>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 700 }}>{selectedCard.label}</h3>
                    <span
                      className="tag"
                      style={{
                        background: selectedCard.bg,
                        color: selectedCard.color,
                        fontWeight: 700,
                        fontSize: '12px',
                      }}
                    >
                      {cardLoading ? '...' : `${cardWorkOrders.length} ${cardWorkOrders.length === 1 ? 'order' : 'orders'}`}
                    </span>
                    {selectedCard.label === 'Approval Amount' && !cardLoading && (
                      <span
                        className="tag"
                        style={{
                          background: 'rgba(16, 185, 129, 0.15)',
                          color: '#10b981',
                          fontWeight: 700,
                          fontSize: '12px',
                        }}
                      >
                        Total: ${cardWorkOrders.reduce((sum, wo) => sum + (Number(wo.invoice_amount) || 0), 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </span>
                    )}
                  </div>
                  {selectedCard.description && (
                    <p style={{ margin: '4px 0 0', fontSize: '13px', color: 'var(--text-muted)' }}>
                      {selectedCard.description}
                    </p>
                  )}
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <Link
                  href={buildWorkOrdersLink(selectedCard.query)}
                  className="btn btn-secondary btn-sm"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', whiteSpace: 'nowrap' }}
                >
                  Open in Full Table ↗
                </Link>
                <button className="btn btn-ghost btn-icon" onClick={closeCardModal} title="Close (Esc)">✕</button>
              </div>
            </div>

            <div className="modal-body" style={{ flex: 1, overflowY: 'auto', padding: 'var(--space-md) var(--space-lg)' }}>
              {/* Toolbar */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', marginBottom: 'var(--space-md)', flexWrap: 'wrap' }}>
                <div className="search-bar" style={{ minWidth: '280px', flex: '1 1 300px' }}>
                  <span className="search-icon">🔍</span>
                  <input
                    type="text"
                    placeholder="Search by WO#, client, LLC, address, BDO, CRO, status..."
                    value={cardSearch}
                    onChange={e => setCardSearch(e.target.value)}
                    autoFocus
                  />
                </div>
                {cardSearch && (
                  <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                    Showing {filteredCardWorkOrders.length} of {cardWorkOrders.length}
                  </span>
                )}
              </div>

              {cardLoading ? (
                <div className="loading-spinner" style={{ minHeight: '200px' }}>
                  <div className="spinner" />
                </div>
              ) : cardWorkOrders.length === 0 ? (
                <div className="empty-state" style={{ padding: '40px 20px' }}>
                  <div className="icon">📂</div>
                  <h3>No work orders found</h3>
                  <p>There are currently no work orders under &quot;{selectedCard.label}&quot;.</p>
                </div>
              ) : filteredCardWorkOrders.length === 0 ? (
                <div className="empty-state" style={{ padding: '40px 20px' }}>
                  <div className="icon">🔍</div>
                  <h3>No matches found</h3>
                  <p>No work orders matched your search &quot;{cardSearch}&quot;.</p>
                  <button className="btn btn-secondary btn-sm" onClick={() => setCardSearch('')} style={{ marginTop: '12px' }}>
                    Clear Search
                  </button>
                </div>
              ) : (
                <div style={{ border: '1px solid var(--border-secondary)', borderRadius: 'var(--radius-md)', overflow: 'hidden' }}>
                  <div style={{ overflowX: 'auto' }}>
                    <table>
                      <thead>
                        <tr>
                          <SortableTh
                            label="WO Number"
                            columnKey="wo_number"
                            sortKey={cardSort.sortKey}
                            sortDirection={cardSort.sortDirection}
                            onSort={cardSort.handleSort}
                          />
                          <SortableTh
                            label="Client / LLC"
                            columnKey="client_name"
                            sortKey={cardSort.sortKey}
                            sortDirection={cardSort.sortDirection}
                            onSort={cardSort.handleSort}
                          />
                          <SortableTh
                            label="Address"
                            columnKey="address"
                            sortKey={cardSort.sortKey}
                            sortDirection={cardSort.sortDirection}
                            onSort={cardSort.handleSort}
                          />
                          <SortableTh
                            label="Status"
                            columnKey="status"
                            sortKey={cardSort.sortKey}
                            sortDirection={cardSort.sortDirection}
                            onSort={cardSort.handleSort}
                          />
                          <SortableTh
                            label="Priority"
                            columnKey="priority"
                            sortKey={cardSort.sortKey}
                            sortDirection={cardSort.sortDirection}
                            onSort={cardSort.handleSort}
                          />
                          <SortableTh
                            label="BDO"
                            columnKey="bdo_name"
                            sortKey={cardSort.sortKey}
                            sortDirection={cardSort.sortDirection}
                            onSort={cardSort.handleSort}
                          />
                          <SortableTh
                            label="CRO"
                            columnKey="cro_name"
                            sortKey={cardSort.sortKey}
                            sortDirection={cardSort.sortDirection}
                            onSort={cardSort.handleSort}
                          />
                          <SortableTh
                            label="Due Date"
                            columnKey="due_date"
                            sortKey={cardSort.sortKey}
                            sortDirection={cardSort.sortDirection}
                            onSort={cardSort.handleSort}
                          />
                          {(selectedCard.query.work_type || selectedCard.label.includes('Approval')) && (
                            <SortableTh
                              label="Approval Amount"
                              columnKey="invoice_amount"
                              sortKey={cardSort.sortKey}
                              sortDirection={cardSort.sortDirection}
                              onSort={cardSort.handleSort}
                            />
                          )}
                          <th style={{ width: '80px', textAlign: 'right' }}>Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {cardPagination.paginatedItems.map(wo => {
                          const overdue = isOverdue(wo.due_date, wo.status);
                          return (
                            <tr key={wo.id}>
                              <td>
                                <Link href={`/work-orders/${wo.id}`} className="wo-number">
                                  {wo.wo_number}
                                </Link>
                              </td>
                              <td>
                                <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{wo.client_name || '—'}</div>
                                <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{wo.llc_name || '—'}</div>
                              </td>
                              <td>
                                <span className="text-truncate" title={wo.address} style={{ maxWidth: '200px', display: 'inline-block' }}>
                                  {wo.address}
                                </span>
                              </td>
                              <td>
                                <span className="status-badge" data-status={wo.status}>
                                  {wo.status}
                                </span>
                              </td>
                              <td>
                                <span
                                  className="priority-badge"
                                  data-priority={wo.priority}
                                  style={isAdmin(user.role) ? { cursor: 'pointer' } : undefined}
                                  onClick={isAdmin(user.role) ? () => handleOpenPriorityModal(wo) : undefined}
                                  title={isAdmin(user.role) ? 'Click to change priority' : undefined}
                                >
                                  {wo.priority} {isAdmin(user.role) && '✏️'}
                                </span>
                              </td>
                              <td style={{ fontSize: '13px' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                  <BdoBadge name={wo.bdo_name} fallback={<span>—</span>} />
                                  {isAdmin(user.role) && wo.bdo_name && !['Paid & Closed', 'Closed', 'Cancelled'].includes(wo.status) && (
                                    <button
                                      className="btn btn-ghost btn-sm"
                                      style={{ padding: '1px 6px', fontSize: '10px', color: 'var(--error)' }}
                                      onClick={() => handleUnassignBdo(wo.id, wo.wo_number, wo.bdo_name)}
                                      title="Unassign BDO and return to Need to Assign"
                                    >
                                      ✕
                                    </button>
                                  )}
                                </div>
                              </td>
                              <td style={{ fontSize: '13px' }}>{wo.cro_name || '—'}</td>
                              <td style={{ fontSize: '12px' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                  <span>{formatDate(wo.due_date)}</span>
                                  {overdue && (
                                    <span
                                      className="tag"
                                      style={{
                                        background: 'var(--error-bg)',
                                        color: 'var(--error)',
                                        fontSize: '10px',
                                        padding: '1px 6px',
                                        fontWeight: 700,
                                      }}
                                    >
                                      OVERDUE
                                    </span>
                                  )}
                                </div>
                              </td>
                              {(selectedCard.query.work_type || selectedCard.label.includes('Approval')) && (
                                <td style={{ fontWeight: 600, color: '#10b981', fontSize: '13px' }}>
                                  {wo.invoice_amount != null
                                    ? `$${Number(wo.invoice_amount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                                    : '—'}
                                </td>
                              )}
                              <td style={{ textAlign: 'right' }}>
                                <Link href={`/work-orders/${wo.id}`} className="btn btn-sm btn-ghost">
                                  View →
                                </Link>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  <Pagination
                    currentPage={cardPagination.currentPage}
                    totalPages={cardPagination.totalPages}
                    totalItems={cardPagination.totalItems}
                    pageSize={cardPagination.pageSize}
                    onPageChange={cardPagination.setCurrentPage}
                    onPageSizeChange={cardPagination.setPageSize}
                    pageSizeOptions={[10, 15, 25, 50]}
                    itemName="work orders"
                    compact
                  />
                </div>
              )}
            </div>

            <div className="modal-footer" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ fontSize: '13px', color: 'var(--text-muted)' }}>
                {!cardLoading && cardWorkOrders.length > 0 && (
                  <span>
                    Total: <strong>{cardWorkOrders.length}</strong> work orders
                  </span>
                )}
              </div>
              <button type="button" className="btn btn-secondary" onClick={closeCardModal}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Dashboard Priority Modal */}
      {priorityModalWo && (
        <div className="modal-overlay" onClick={() => !updatingPriority && setPriorityModalWo(null)}>
          <div className="modal" style={{ maxWidth: '480px' }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontSize: '20px' }}>⚡</span>
                <h3 style={{ margin: 0 }}>Change Priority: {priorityModalWo.wo_number}</h3>
              </div>
              <button
                className="btn btn-ghost btn-icon"
                onClick={() => setPriorityModalWo(null)}
                disabled={updatingPriority}
              >
                ✕
              </button>
            </div>
            <div className="modal-body">
              <p style={{ color: 'var(--text-secondary)', fontSize: '13px', marginBottom: '16px' }}>
                Select a new priority level for <strong>{priorityModalWo.wo_number}</strong> ({priorityModalWo.client_name}). Current priority is{' '}
                <span className="priority-badge" data-priority={priorityModalWo.priority}>{priorityModalWo.priority}</span>.
              </p>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                {[
                  { value: 'Urgent', label: 'Urgent', icon: '🔥', desc: 'Immediate action needed', color: 'var(--error)' },
                  { value: 'High', label: 'High', icon: '⚡', desc: 'High priority task', color: 'var(--warning)' },
                  { value: 'Medium', label: 'Medium', icon: '🟡', desc: 'Standard turnaround', color: 'var(--accent-primary)' },
                  { value: 'Low', label: 'Low', icon: '🔵', desc: 'Flexible schedule', color: 'var(--text-muted)' },
                ].map(p => {
                  const isSelected = modalPriority === p.value;
                  return (
                    <div
                      key={p.value}
                      onClick={() => setModalPriority(p.value)}
                      style={{
                        padding: '14px',
                        borderRadius: 'var(--radius-md)',
                        border: `2px solid ${isSelected ? 'var(--accent-primary)' : 'var(--border-secondary)'}`,
                        background: isSelected ? 'var(--accent-primary-light)' : 'var(--bg-tertiary)',
                        cursor: 'pointer',
                        transition: 'all var(--transition-fast)',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
                        <span style={{ fontSize: '18px' }}>{p.icon}</span>
                        <span className="priority-badge" data-priority={p.value} style={{ fontSize: '11px' }}>
                          {p.label}
                        </span>
                      </div>
                      <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>{p.desc}</div>
                    </div>
                  );
                })}
              </div>
            </div>
            <div className="modal-footer">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setPriorityModalWo(null)}
                disabled={updatingPriority}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleSavePriority}
                disabled={updatingPriority || modalPriority === priorityModalWo.priority}
              >
                {updatingPriority ? 'Updating...' : `Set Priority to ${modalPriority}`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* View Full Cancellation Reason Modal */}
      {viewReasonReq && (
        <div className="modal-overlay" onClick={() => setViewReasonReq(null)}>
          <div
            className="modal"
            style={{ maxWidth: '560px' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontSize: '20px' }}>📋</span>
                <h3 style={{ margin: 0 }}>Cancellation Reason — WO #{viewReasonReq.wo_number}</h3>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-icon"
                onClick={() => setViewReasonReq(null)}
              >
                ✕
              </button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div
                style={{
                  background: 'var(--bg-tertiary)',
                  padding: '12px 14px',
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--border-secondary)',
                  display: 'grid',
                  gridTemplateColumns: '1fr 1fr',
                  gap: '8px 16px',
                  fontSize: '13px',
                }}
              >
                <div>
                  <span style={{ color: 'var(--text-muted)', fontSize: '12px' }}>Client / LLC:</span>
                  <div style={{ fontWeight: 600 }}>{viewReasonReq.client_name || '—'} {viewReasonReq.llc_name ? `(${viewReasonReq.llc_name})` : ''}</div>
                </div>
                <div>
                  <span style={{ color: 'var(--text-muted)', fontSize: '12px' }}>Current Status:</span>
                  <div>
                    <span className="status-badge" data-status={viewReasonReq.current_status} style={{ fontSize: '11px' }}>
                      {viewReasonReq.current_status}
                    </span>
                  </div>
                </div>
                <div>
                  <span style={{ color: 'var(--text-muted)', fontSize: '12px' }}>Requested By:</span>
                  <div style={{ fontWeight: 600 }}>👤 {viewReasonReq.requested_by_name}</div>
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{roleLabel[viewReasonReq.requested_by_role] || viewReasonReq.requested_by_role}</div>
                </div>
                <div>
                  <span style={{ color: 'var(--text-muted)', fontSize: '12px' }}>Requested At:</span>
                  <div style={{ fontWeight: 500 }}>{formatTime(viewReasonReq.request_created_at)}</div>
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{formatUtcMinus5DateTime(viewReasonReq.request_created_at)}</div>
                </div>
                <div style={{ gridColumn: '1 / -1' }}>
                  <span style={{ color: 'var(--text-muted)', fontSize: '12px' }}>Property Address:</span>
                  <div style={{ fontWeight: 500 }}>{viewReasonReq.address || '—'}</div>
                </div>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '8px' }}>
                  Full Reason for Cancellation:
                </label>
                <div
                  style={{
                    background: 'rgba(239, 68, 68, 0.08)',
                    border: '1px solid rgba(239, 68, 68, 0.25)',
                    borderRadius: 'var(--radius-md)',
                    padding: '14px 16px',
                    color: 'var(--text-primary)',
                    fontSize: '14px',
                    lineHeight: '1.6',
                    whiteSpace: 'pre-wrap',
                    wordBreak: 'break-word',
                  }}
                >
                  &ldquo;{viewReasonReq.cancellation_reason}&rdquo;
                </div>
              </div>
            </div>
            <div className="modal-footer" style={{ justifyContent: 'space-between' }}>
              <Link
                href={`/work-orders/${viewReasonReq.wo_id}`}
                className="btn btn-secondary btn-sm"
                onClick={() => setViewReasonReq(null)}
              >
                👁️ Open Full Work Order
              </Link>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setViewReasonReq(null)}
                >
                  Close
                </button>
                {isAdmin(user.role) && (
                  <>
                    <button
                      type="button"
                      className="btn btn-sm"
                      style={{
                        background: 'rgba(239, 68, 68, 0.15)',
                        color: '#ef4444',
                        border: '1px solid rgba(239, 68, 68, 0.3)',
                        fontWeight: 600,
                      }}
                      onClick={() => {
                        const target = viewReasonReq;
                        setViewReasonReq(null);
                        handleOpenCancelModal(target, 'reject');
                      }}
                    >
                      ↩️ Reject Request
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      style={{
                        background: '#10b981',
                        color: '#ffffff',
                        border: 'none',
                        fontWeight: 600,
                      }}
                      onClick={() => {
                        const target = viewReasonReq;
                        setViewReasonReq(null);
                        handleOpenCancelModal(target, 'approve');
                      }}
                    >
                      ✅ Approve Cancellation
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Cancellation Approval / Rejection Modal */}
      {selectedCancelReq && cancelActionType && (
        <div className="modal-overlay" onClick={() => !submittingCancelAction && setSelectedCancelReq(null)}>
          <div
            className="modal"
            style={{ maxWidth: '540px' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontSize: '20px' }}>{cancelActionType === 'approve' ? '✅' : '↩️'}</span>
                <h3 style={{ margin: 0 }}>
                  {cancelActionType === 'approve' ? 'Approve Work Order Cancellation' : 'Reject Cancellation Request'}
                </h3>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-icon"
                onClick={() => !submittingCancelAction && setSelectedCancelReq(null)}
                disabled={submittingCancelAction}
              >
                ✕
              </button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div
                style={{
                  background: 'var(--bg-tertiary)',
                  padding: '12px 14px',
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--border-secondary)',
                  fontSize: '13px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px' }}>
                  <span style={{ color: 'var(--text-muted)' }}>Work Order:</span>
                  <span style={{ fontWeight: 700, color: 'var(--accent-primary)' }}>{selectedCancelReq.wo_number}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px' }}>
                  <span style={{ color: 'var(--text-muted)' }}>Client / LLC:</span>
                  <span style={{ fontWeight: 600 }}>{selectedCancelReq.client_name || '—'} {selectedCancelReq.llc_name ? `(${selectedCancelReq.llc_name})` : ''}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px' }}>
                  <span style={{ color: 'var(--text-muted)' }}>Current Status:</span>
                  <span className="status-badge" data-status={selectedCancelReq.current_status} style={{ fontSize: '11px' }}>
                    {selectedCancelReq.current_status}
                  </span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px' }}>
                  <span style={{ color: 'var(--text-muted)' }}>Requested By:</span>
                  <span style={{ fontWeight: 600 }}>{selectedCancelReq.requested_by_name} ({roleLabel[selectedCancelReq.requested_by_role] || selectedCancelReq.requested_by_role})</span>
                </div>
                <div style={{ marginTop: '8px', paddingTop: '8px', borderTop: '1px dashed var(--border-secondary)' }}>
                  <span style={{ color: 'var(--text-muted)', display: 'block', marginBottom: '4px', fontSize: '12px' }}>
                    Reason for Cancellation:
                  </span>
                  <div
                    style={{
                      background: 'rgba(239, 68, 68, 0.08)',
                      border: '1px solid rgba(239, 68, 68, 0.2)',
                      padding: '8px 12px',
                      borderRadius: '6px',
                      color: 'var(--text-primary)',
                      lineHeight: '1.4',
                      fontSize: '13px',
                    }}
                  >
                    &ldquo;{selectedCancelReq.cancellation_reason}&rdquo;
                  </div>
                </div>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
                  {cancelActionType === 'approve'
                    ? 'Approval Notes (Optional):'
                    : 'Rejection Reason (Required):'}
                </label>
                <textarea
                  className="form-control"
                  rows={3}
                  value={cancelReviewNotes}
                  onChange={(e) => setCancelReviewNotes(e.target.value)}
                  placeholder={
                    cancelActionType === 'approve'
                      ? 'Add any additional notes for the record or audit trail...'
                      : 'Explain why this cancellation request is being rejected so the team can proceed...'
                  }
                  style={{ width: '100%', resize: 'vertical' }}
                  disabled={submittingCancelAction}
                  autoFocus
                />
              </div>

              <div
                style={{
                  fontSize: '12px',
                  color: cancelActionType === 'approve' ? 'var(--text-muted)' : '#ef4444',
                  background: cancelActionType === 'approve' ? 'rgba(59, 130, 246, 0.05)' : 'rgba(239, 68, 68, 0.08)',
                  padding: '8px 12px',
                  borderRadius: '6px',
                  border: `1px solid ${cancelActionType === 'approve' ? 'rgba(59, 130, 246, 0.15)' : 'rgba(239, 68, 68, 0.2)'}`,
                }}
              >
                {cancelActionType === 'approve' ? (
                  <span>
                    ℹ️ Approving will permanently mark this work order as <strong>Cancelled</strong> and update the cancellation request status to Approved.
                  </span>
                ) : (
                  <span>
                    ⚠️ Rejecting will keep this work order in its active status (<strong>{selectedCancelReq.current_status}</strong>) and clear the pending cancellation flag.
                  </span>
                )}
              </div>
            </div>
            <div className="modal-footer">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setSelectedCancelReq(null)}
                disabled={submittingCancelAction}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn"
                style={{
                  background: cancelActionType === 'approve' ? '#10b981' : '#ef4444',
                  color: '#ffffff',
                  border: 'none',
                  fontWeight: 600,
                }}
                onClick={handleConfirmCancelAction}
                disabled={submittingCancelAction || (cancelActionType === 'reject' && !cancelReviewNotes.trim())}
              >
                {submittingCancelAction
                  ? 'Processing...'
                  : cancelActionType === 'approve'
                  ? 'Confirm Approval'
                  : 'Reject Request'}
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div className="toast-container">
          <div className={`toast toast-${toast.type}`}>
            {toast.type === 'success' ? '✅' : '❌'} {toast.message}
          </div>
        </div>
      )}
    </>
  );
}
