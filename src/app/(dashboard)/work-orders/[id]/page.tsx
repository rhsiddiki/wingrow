'use client';

import { useState, useEffect, useCallback } from 'react';
import { useAuth, isAdmin } from '@/contexts/AuthContext';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import AddressHistoryModal from '@/components/AddressHistoryModal';
import { BdoBadge } from '@/components/BdoBadge';
import RdPipelineTracker from '@/components/RdPipelineTracker';
import PaymentSessionRecovery from '@/components/PaymentSessionRecovery';
import { WORK_ORDER_TYPES } from '@/lib/workOrderTypes';
import { formatUtcMinus5Date, formatUtcMinus5DateTime } from '@/lib/timezone';
import { SortableTh } from '@/components/SortableTh';
import { useTableSort } from '@/lib/tableSort';

type WorkOrder = {
  id: number;
  wo_number: string;
  address: string;
  state?: string | null;
  client_id: number;
  client_name: string;
  llc_id: number;
  llc_name: string;
  llc_discount_rate?: number | null;
  discounted_approval_amount?: number | null;
  ppw: string;
  ppw_date: string | null;
  work_type: string;
  invoice_amount: number | null;
  contractor_payment?: number | null;
  client_invoice_amount?: number | null;
  material_cost?: number | null;
  contractor_payment_manual_comment?: string | null;
  bid_count?: number | null;
  bid_amount?: number | null;
  in_field_submitted: number;
  ppw_job_note_status?: string | null;
  ppw_job_note_updated_at?: string | null;
  created_date: string;
  rfo_date: string;
  due_date: string;
  initial_due_date?: string | null;
  ecd_date?: string | null;
  ecd_comment?: string | null;
  client_representatives?: Array<{
    id: number;
    client_id: number;
    name: string;
    title?: string | null;
    email?: string | null;
    phone?: string | null;
    notes?: string | null;
    created_at: string;
  }>;
  priority: string;
  status: string;
  assigned_bdo_id: number;
  assigned_cro_id: number;
  bdo_name: string;
  cro_name: string;
  assigned_by_name: string;
  assigned_cros?: { id: number; name: string; email: string; role: string }[];
  assigned_team_id?: number | null;
  team_name?: string | null;
  issue_type: string | null;
  rtv_at: string | null;
  updated_at: string;
  department?: string;
  // RD Pipeline fields
  rd_stage?: string | null;
  resident_info?: string | null;
  wo_item_details?: string | null;
  resident_notes?: string | null;
  vendor_name?: string | null;
  vendor_phone?: string | null;
  vendor_got_resident_info?: number | null;
  resident_name?: string | null;
  resident_phone?: string | null;
  resident_status?: string | null;
  resident_unresponsive_since?: string | null;
  scheduled_date?: string | null;
  scheduled_time?: string | null;
  vendor_at_property?: number | null;
  vendor_arrived_at?: string | null;
  photos_uploaded?: number | null;
  photos_count?: number | null;
  photos_notes?: string | null;
  qc_done?: number | null;
  qc_done_at?: string | null;
  qc_notes?: string | null;
  work_completed_at?: string | null;
  submitted_at?: string | null;
  invoice_notes?: string | null;
  [key: string]: any;
};

type Comment = {
  id: number;
  comment: string;
  type: string;
  user_name: string;
  user_role: string;
  ppw_job_note_status?: string | null;
  ppw_job_note?: string | null;
  ppw_sync_status?: string | null;
  ppw_sync_at?: string | null;
  ppw_sync_response?: string | null;
  created_at: string;
};

type History = {
  id: number;
  action: string;
  old_status: string | null;
  new_status: string | null;
  user_name: string;
  details: string | null;
  created_at: string;
};

type UserOption = { id: number; name: string; email: string; role: string };

export default function WorkOrderDetailPage() {
  const { user } = useAuth();
  const params = useParams();
  const router = useRouter();
  const id = params.id as string;

  const [wo, setWo] = useState<WorkOrder | null>(null);
  const [comments, setComments] = useState<Comment[]>([]);
  const [history, setHistory] = useState<History[]>([]);
  const [loading, setLoading] = useState(true);
  const [comment, setComment] = useState('');
  const [commentType, setCommentType] = useState('general');
  const [submitting, setSubmitting] = useState(false);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Assignment
  const [bdos, setBdos] = useState<UserOption[]>([]);
  const [cros, setCros] = useState<UserOption[]>([]);
  const [croTeams, setCroTeams] = useState<{ id: number; name: string }[]>([]);
  const [clientsList, setClientsList] = useState<Array<{ id: number; name: string }>>([]);
  const [llcsList, setLlcsList] = useState<Array<{ id: number; name: string }>>([]);
  const [selectedBdo, setSelectedBdo] = useState('');
  const [selectedCro, setSelectedCro] = useState('');
  const [selectedTeam, setSelectedTeam] = useState('');
  const [showAssignModal, setShowAssignModal] = useState(false);
  const [showIssueModal, setShowIssueModal] = useState(false);
  const [issueType, setIssueType] = useState<'BDO' | 'CRO' | 'Client'>('BDO');
  const [issueComment, setIssueComment] = useState('');
  const [showSolveIssueModal, setShowSolveIssueModal] = useState(false);
  const [solveIssueComment, setSolveIssueComment] = useState('');

  // Comprehensive Edit Work Order Details Modal (HOD & Manager)
  const [showEditDetailsModal, setShowEditDetailsModal] = useState(false);
  const [autoOpenedEdit, setAutoOpenedEdit] = useState(false);
  const [editDetailsForm, setEditDetailsForm] = useState({
    wo_number: '',
    address: '',
    state: '',
    client_id: '',
    llc_id: '',
    work_type: '',
    priority: 'Medium',
    status: '',
    rd_stage: '',
    ppw: '',
    ppw_date: '',
    rfo_date: '',
    due_date: '',
    ecd_date: '',
    ecd_comment: '',
    invoice_amount: '',
    bid_count: '',
    bid_amount: '',
    contractor_payment: '',
    material_cost: '',
    client_invoice_amount: '',
    assigned_bdo_id: '',
    assigned_cro_id: '',
    assigned_team_id: '',
    vendor_name: '',
    vendor_phone: '',
    resident_info: '',
    wo_item_details: '',
    resident_name: '',
    resident_phone: '',
    resident_status: 'Pending',
    resident_notes: '',
    scheduled_date: '',
    scheduled_time: '',
    photos_count: '',
    photos_notes: '',
    qc_notes: '',
    invoice_notes: '',
    is_onsite_job: false,
    onsite_notes: '',
    client_pay_date: '',
    client_pay_date_type: 'Expected',
    client_pay_date_notes: '',
    child_scope: '',
  });

  // Priority Modal State
  const [showPriorityModal, setShowPriorityModal] = useState(false);
  const [selectedPriority, setSelectedPriority] = useState<string>('Medium');

  // Change Status Modal State
  const [showStatusModal, setShowStatusModal] = useState(false);
  const [targetStatus, setTargetStatus] = useState<string>('');
  const [statusComment, setStatusComment] = useState('');
  const [statusIssueType, setStatusIssueType] = useState<'BDO' | 'CRO'>('BDO');

  const paymentSort = useTableSort<any>(wo?.payment_requests || [], {
    extractors: {
      category: (p) => p.category || '',
      amount: (p) => Number(p.amount) || 0,
      payee: (p) => `${p.payee_name || ''} ${p.payment_method || ''}`.trim(),
      status: (p) => p.status || '',
      created_at: (p) => p.created_at,
      notes: (p) => p.notes || '',
    },
  });

  // Move Back to CRO Dashboard Modal State (BDO Manager, Manager, HOD)
  const [showMoveToCroModal, setShowMoveToCroModal] = useState(false);
  const [moveToCroReason, setMoveToCroReason] = useState('');

  // In Field Submission Modal State (for CRO forwarding to HOD)
  const [showInFieldModal, setShowInFieldModal] = useState(false);
  const [inFieldComment, setInFieldComment] = useState('');

  // Work Type & Approval Amount Modal State (CRO, BDO, HOD, Manager, BDO Manager)
  const [showApprovalModal, setShowApprovalModal] = useState(false);
  const [editWorkType, setEditWorkType] = useState('Bid Request');
  const [editApprovalAmount, setEditApprovalAmount] = useState('');

  // Preservation BDO Financials & Bids Modal State (BDO, BDO Manager, HOD, Manager)
  const [showFinancialsModal, setShowFinancialsModal] = useState(false);
  const [editContractorPayment, setEditContractorPayment] = useState('');
  const [editClientInvoiceAmount, setEditClientInvoiceAmount] = useState('');
  const [editBidCount, setEditBidCount] = useState('');
  const [editBidAmount, setEditBidAmount] = useState('');
  const [editMaterialCost, setEditMaterialCost] = useState('');
  const [contractorPaymentComment, setContractorPaymentComment] = useState('');
  const [financialsError, setFinancialsError] = useState('');

  // ECD Approved Date Modal State (CRO, BDO, Management)
  const [showEcdModal, setShowEcdModal] = useState(false);
  const [ecdDate, setEcdDate] = useState('');
  const [ecdComment, setEcdComment] = useState('');
  const [ecdError, setEcdError] = useState('');

  // Client Representative Modal State (CRO, Management)
  const [showAddRepModal, setShowAddRepModal] = useState(false);
  const [repName, setRepName] = useState('');
  const [repTitle, setRepTitle] = useState('');
  const [repEmail, setRepEmail] = useState('');
  const [repPhone, setRepPhone] = useState('');
  const [repNotes, setRepNotes] = useState('');
  const [repError, setRepError] = useState('');

  // Submit Work Order Modal State (Mandatory BDO submission requirement)
  const [showSubmitModal, setShowSubmitModal] = useState(false);
  const [submitError, setSubmitError] = useState('');

  // PPW Job Note Verification Modal State
  const [showPpwModal, setShowPpwModal] = useState(false);
  const [ppwStatus, setPpwStatus] = useState<'Updated' | 'Not Updated' | 'Cancel/Re-assigned'>('Updated');
  const [ppwNote, setPpwNote] = useState('');
  const [adminSimulateCro, setAdminSimulateCro] = useState(false);

  // Address History Modal State
  const [showAddressModal, setShowAddressModal] = useState(false);
  const [sameAddressCount, setSameAddressCount] = useState(1);

  // Edit Address Modal State
  const [showAddressEditModal, setShowAddressEditModal] = useState(false);
  const [editAddressValue, setEditAddressValue] = useState('');

  // Cancel / Request Cancel Work Order Modal State
  const [showCancelModal, setShowCancelModal] = useState(false);
  const [cancelReason, setCancelReason] = useState('');

  // Approve Cancellation Modal State
  const [showApproveCancelModal, setShowApproveCancelModal] = useState(false);
  const [approveCancelNote, setApproveCancelNote] = useState('');

  // Reinstate Work Order Modal State (approve revive or reject pending cancel)
  const [showReinstateModal, setShowReinstateModal] = useState(false);
  const [reinstateReason, setReinstateReason] = useState('');
  const [reinstateTargetStatus, setReinstateTargetStatus] = useState('Need to Assign');

  // Revive Work Order Modal State (legacy, maps to reinstate)
  const [showReviveModal, setShowReviveModal] = useState(false);
  const [reviveReason, setReviveReason] = useState('');
  const [reviveTargetStatus, setReviveTargetStatus] = useState('Need to Assign');

  // Payment Request Modal State (for all departments)
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [paymentSessionExpired, setPaymentSessionExpired] = useState(false);
  const [paymentCategory, setPaymentCategory] = useState<'Advance payment' | 'Partial payment' | 'Final Payment'>('Advance payment');
  const [paymentAmount, setPaymentAmount] = useState('');
  const [paymentPayeeName, setPaymentPayeeName] = useState('');
  const [paymentPayeeRole, setPaymentPayeeRole] = useState('Contractor');
  const [paymentMethod, setPaymentMethod] = useState('Zelle');
  const [paymentDetails, setPaymentDetails] = useState('');
  const [paymentNotes, setPaymentNotes] = useState('');

  // Phone Sell Modal State (Sell only)
  const [showPhoneSellModal, setShowPhoneSellModal] = useState(false);
  const [phoneSellDesc, setPhoneSellDesc] = useState('');
  const [phoneSellAmount, setPhoneSellAmount] = useState('');
  const [phoneSellReceipt, setPhoneSellReceipt] = useState('');
  const [phoneSellNotes, setPhoneSellNotes] = useState('');
  const [phoneSellReceiptFile, setPhoneSellReceiptFile] = useState<File | null>(null);
  const [uploadingReceipt, setUploadingReceipt] = useState(false);

  // Child Work Order Modal State (Residential Development)
  const [showChildWoModal, setShowChildWoModal] = useState(false);
  const [childWoNumber, setChildWoNumber] = useState('');
  const [childScope, setChildScope] = useState('');
  const [childWorkType, setChildWorkType] = useState('Residential Construction');
  const [childBudget, setChildBudget] = useState('');
  const [childPriority, setChildPriority] = useState('Medium');
  const [childDueDate, setChildDueDate] = useState('');
  const [childContractorId, setChildContractorId] = useState('');
  const [childComment, setChildComment] = useState('');
  const [contractorsList, setContractorsList] = useState<any[]>([]);
  const [creatingChild, setCreatingChild] = useState(false);

  // General Issue Flag & Resolve Modal State (for all departments before closing)
  const [showGeneralIssueModal, setShowGeneralIssueModal] = useState(false);
  const [generalIssueReason, setGeneralIssueReason] = useState('');
  const [showResolveGeneralIssueModal, setShowResolveGeneralIssueModal] = useState(false);
  const [resolveGeneralIssueComment, setResolveGeneralIssueComment] = useState('');

  // Client Pay Date Modal State
  const [showPayDateModal, setShowPayDateModal] = useState(false);
  const [clientPayDate, setClientPayDate] = useState('');
  const [clientPayDateType, setClientPayDateType] = useState<'Expected' | 'Confirmed'>('Expected');
  const [clientPayDateNotes, setClientPayDateNotes] = useState('');

  const fetchWo = useCallback(async () => {
    const res = await fetch(`/api/work-orders/${id}`);
    if (!res.ok) { router.push('/work-orders'); return; }
    const data = await res.json();
    setWo(data.workOrder);
    setSameAddressCount(data.sameAddressCount || 1);
    if (data.workOrder?.priority) {
      setSelectedPriority(data.workOrder.priority);
    }
    if (data.workOrder?.work_type) {
      setEditWorkType(data.workOrder.work_type);
    }
    if (data.workOrder?.invoice_amount !== null && data.workOrder?.invoice_amount !== undefined) {
      setEditApprovalAmount(String(data.workOrder.invoice_amount));
    } else {
      setEditApprovalAmount('');
    }
    if (data.workOrder?.client_invoice_amount !== null && data.workOrder?.client_invoice_amount !== undefined) {
      setEditClientInvoiceAmount(String(data.workOrder.client_invoice_amount));
    } else {
      setEditClientInvoiceAmount('');
    }
    if (data.workOrder?.contractor_payment !== null && data.workOrder?.contractor_payment !== undefined) {
      setEditContractorPayment(String(data.workOrder.contractor_payment));
    } else {
      setEditContractorPayment('');
    }
    if (data.workOrder?.bid_count !== null && data.workOrder?.bid_count !== undefined) {
      setEditBidCount(String(data.workOrder.bid_count));
    } else {
      setEditBidCount('');
    }
    if (data.workOrder?.bid_amount !== null && data.workOrder?.bid_amount !== undefined) {
      setEditBidAmount(String(data.workOrder.bid_amount));
    } else {
      setEditBidAmount('');
    }
    if (data.workOrder?.client_pay_date) {
      setClientPayDate(data.workOrder.client_pay_date);
    }
    if (data.workOrder?.client_pay_date_type) {
      setClientPayDateType(data.workOrder.client_pay_date_type);
    }
    if (data.workOrder?.client_pay_date_notes) {
      setClientPayDateNotes(data.workOrder.client_pay_date_notes);
    }
    if (data.workOrder?.vendor_name) {
      setPaymentPayeeName(data.workOrder.vendor_name);
    }
    setComments(data.comments);
    setHistory(data.history);
    setLoading(false);
  }, [id, router]);

  useEffect(() => { fetchWo(); }, [fetchWo]);

  useEffect(() => {
    if (user && (isAdmin(user.role) || (wo?.department === 'RESIDENTIAL_DEVELOPMENT' && user.department === 'RESIDENTIAL_DEVELOPMENT'))) {
      const deptParam = wo?.department ? `?department=${wo.department}` : '';
      fetch(`/api/users${deptParam}`).then(r => r.json()).then(d => {
        const all = d.users || [];
        setBdos(all.filter((u: UserOption) => u.role === 'BDO'));
        setCros(all.filter((u: UserOption) => u.role === 'CRO'));
      });
      fetch(`/api/cro-teams${deptParam}`).then(r => r.json()).then(d => {
        setCroTeams(d.teams || []);
      });
      fetch(`/api/clients${deptParam}`).then(r => r.json()).then(d => {
        setClientsList(d.clients || []);
      }).catch(() => {});
      fetch(`/api/llcs${deptParam}`).then(r => r.json()).then(d => {
        setLlcsList(d.llcs || []);
      }).catch(() => {});
    }
  }, [user, wo?.department]);

  const openEditDetailsModal = useCallback(() => {
    if (!wo) return;
    setEditDetailsForm({
      wo_number: wo.wo_number || '',
      address: wo.address || '',
      state: wo.state || '',
      client_id: wo.client_id ? String(wo.client_id) : '',
      llc_id: wo.llc_id ? String(wo.llc_id) : '',
      work_type: wo.work_type || '',
      priority: wo.priority || 'Medium',
      status: wo.status || '',
      rd_stage: wo.rd_stage || '',
      ppw: wo.ppw || '',
      ppw_date: wo.ppw_date ? String(wo.ppw_date).split('T')[0] : '',
      rfo_date: wo.rfo_date ? String(wo.rfo_date).split('T')[0] : '',
      due_date: wo.due_date ? String(wo.due_date).split('T')[0] : '',
      ecd_date: wo.ecd_date ? String(wo.ecd_date).split('T')[0] : '',
      ecd_comment: wo.ecd_comment || '',
      invoice_amount: wo.invoice_amount != null ? String(wo.invoice_amount) : '',
      bid_count: wo.bid_count != null ? String(wo.bid_count) : '',
      bid_amount: wo.bid_amount != null ? String(wo.bid_amount) : '',
      contractor_payment: wo.contractor_payment != null ? String(wo.contractor_payment) : '',
      material_cost: wo.material_cost != null ? String(wo.material_cost) : '',
      client_invoice_amount: wo.client_invoice_amount != null ? String(wo.client_invoice_amount) : '',
      assigned_bdo_id: wo.assigned_bdo_id ? String(wo.assigned_bdo_id) : '',
      assigned_cro_id: wo.assigned_cro_id ? String(wo.assigned_cro_id) : '',
      assigned_team_id: wo.assigned_team_id ? String(wo.assigned_team_id) : '',
      vendor_name: wo.vendor_name || '',
      vendor_phone: wo.vendor_phone || '',
      resident_info: wo.resident_info || '',
      wo_item_details: wo.wo_item_details || '',
      resident_name: wo.resident_name || '',
      resident_phone: wo.resident_phone || '',
      resident_status: wo.resident_status || 'Pending',
      resident_notes: wo.resident_notes || '',
      scheduled_date: wo.scheduled_date ? String(wo.scheduled_date).split('T')[0] : '',
      scheduled_time: wo.scheduled_time || '',
      photos_count: wo.photos_count != null ? String(wo.photos_count) : '',
      photos_notes: wo.photos_notes || '',
      qc_notes: wo.qc_notes || '',
      invoice_notes: wo.invoice_notes || '',
      is_onsite_job: Boolean(wo.is_onsite_job),
      onsite_notes: wo.onsite_notes || '',
      client_pay_date: wo.client_pay_date ? String(wo.client_pay_date).split('T')[0] : '',
      client_pay_date_type: wo.client_pay_date_type || 'Expected',
      client_pay_date_notes: wo.client_pay_date_notes || '',
      child_scope: wo.child_scope || '',
    });
    setShowEditDetailsModal(true);
  }, [wo]);

  useEffect(() => {
    if (!wo || !user || autoOpenedEdit || typeof window === 'undefined') return;
    const roleUp = (user.role || '').toUpperCase();
    const isMgr = ['SUPER_ADMIN', 'HOD', 'MANAGER', 'BDO_MANAGER'].includes(roleUp);
    const params = new URLSearchParams(window.location.search);
    if (isMgr && params.get('edit') === '1') {
      setAutoOpenedEdit(true);
      openEditDetailsModal();
      params.delete('edit');
      const nextUrl = window.location.pathname + (params.toString() ? `?${params.toString()}` : '');
      window.history.replaceState({}, '', nextUrl);
    }
  }, [wo, user, autoOpenedEdit, openEditDetailsModal]);

  const handleSaveEditDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editDetailsForm.wo_number.trim()) {
      showToast('error', 'Work order number is required');
      return;
    }
    if (!editDetailsForm.address.trim()) {
      showToast('error', 'Property address is required');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(`/api/work-orders/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'update_details',
          wo_number: editDetailsForm.wo_number.trim(),
          address: editDetailsForm.address.trim(),
          state: editDetailsForm.state.trim().toUpperCase() || undefined,
          client_id: editDetailsForm.client_id ? Number(editDetailsForm.client_id) : null,
          llc_id: editDetailsForm.llc_id ? Number(editDetailsForm.llc_id) : null,
          work_type: editDetailsForm.work_type.trim(),
          priority: editDetailsForm.priority,
          status: editDetailsForm.status,
          ppw: editDetailsForm.ppw.trim() || null,
          ppw_date: editDetailsForm.ppw_date || null,
          rfo_date: editDetailsForm.rfo_date || null,
          due_date: editDetailsForm.due_date || null,
          invoice_amount: editDetailsForm.invoice_amount !== '' ? Number(editDetailsForm.invoice_amount) : null,
          bid_count: editDetailsForm.bid_count !== '' ? parseInt(editDetailsForm.bid_count, 10) : null,
          bid_amount: editDetailsForm.bid_amount !== '' ? Number(editDetailsForm.bid_amount) : null,
          contractor_payment: editDetailsForm.contractor_payment !== '' ? Number(editDetailsForm.contractor_payment) : null,
          client_invoice_amount: editDetailsForm.client_invoice_amount !== '' ? Number(editDetailsForm.client_invoice_amount) : null,
          assigned_bdo_id: editDetailsForm.assigned_bdo_id ? Number(editDetailsForm.assigned_bdo_id) : null,
          assigned_cro_id: editDetailsForm.assigned_cro_id ? Number(editDetailsForm.assigned_cro_id) : null,
          ...(wo?.department === 'RESIDENTIAL_DEVELOPMENT' ? {
            rd_stage: editDetailsForm.rd_stage || undefined,
            assigned_team_id: editDetailsForm.assigned_team_id ? Number(editDetailsForm.assigned_team_id) : null,
            vendor_name: editDetailsForm.vendor_name.trim() || null,
            vendor_phone: editDetailsForm.vendor_phone.trim() || null,
            resident_info: editDetailsForm.resident_info.trim() || null,
            wo_item_details: editDetailsForm.wo_item_details.trim() || null,
            resident_name: editDetailsForm.resident_name.trim() || null,
            resident_phone: editDetailsForm.resident_phone.trim() || null,
            resident_status: editDetailsForm.resident_status || null,
            resident_notes: editDetailsForm.resident_notes.trim() || null,
            scheduled_date: editDetailsForm.scheduled_date || null,
            scheduled_time: editDetailsForm.scheduled_time.trim() || null,
            photos_count: editDetailsForm.photos_count !== '' ? parseInt(editDetailsForm.photos_count, 10) : null,
            photos_notes: editDetailsForm.photos_notes.trim() || null,
            qc_notes: editDetailsForm.qc_notes.trim() || null,
            invoice_notes: editDetailsForm.invoice_notes.trim() || null,
            is_onsite_job: editDetailsForm.is_onsite_job,
            onsite_notes: editDetailsForm.onsite_notes.trim() || null,
            ecd_date: editDetailsForm.ecd_date || null,
            ecd_comment: editDetailsForm.ecd_comment.trim() || null,
            material_cost: editDetailsForm.material_cost !== '' ? Number(editDetailsForm.material_cost) : 0,
            client_pay_date: editDetailsForm.client_pay_date || null,
            client_pay_date_type: editDetailsForm.client_pay_date_type || 'Expected',
            client_pay_date_notes: editDetailsForm.client_pay_date_notes.trim() || null,
            child_scope: editDetailsForm.child_scope.trim() || null,
          } : {}),
        }),
      });

      let data: any = {};
      try {
        data = await res.json();
      } catch {
        // Handle non-JSON or empty response safely
      }
      if (!res.ok) {
        showToast('error', data.error || `Failed to update work order details (HTTP ${res.status})`);
        return;
      }

      showToast('success', 'Work order details updated successfully');
      setShowEditDetailsModal(false);
      fetchWo();
    } catch (err: any) {
      showToast('error', err.message || 'Network error updating details');
    } finally {
      setSubmitting(false);
    }
  };

  const showToast = (type: 'success' | 'error', message: string) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 3000);
  };

  const performAction = async (action: string, extraBody = {}) => {
    setSubmitting(true);
    try {
      const res = await fetch(`/api/work-orders/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, ...extraBody }),
      });
      if (!res.ok) {
        let d: any = {};
        try {
          d = await res.json();
        } catch {
          // Handle non-JSON or empty response safely
        }
        showToast('error', d.error || `Action failed (HTTP ${res.status})`);
        return;
      }
      showToast('success', 'Action completed successfully');
      fetchWo();
    } catch {
      showToast('error', 'Network error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCommentSubmitClick = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!comment.trim()) return;

    // Whenever CRO makes a comment on Preservation (or admin is simulating CRO flow)
    if (wo?.department === 'PRESERVATION' && (user?.role === 'CRO' || (isAdmin(user?.role || '') && adminSimulateCro))) {
      if (wo?.llc_ppw_automation_enabled) {
        // PPW automation is active for this LLC: auto-dispatch without blocking with manual popup
        executeAddComment('Updated', 'Auto-synced via PPW Job Note automation');
      } else {
        setPpwStatus('Updated');
        setPpwNote('');
        setShowPpwModal(true);
      }
    } else {
      executeAddComment();
    }
  };

  const executeAddComment = async (ppwStatusVal?: 'Updated' | 'Not Updated' | 'Cancel/Re-assigned', ppwNoteVal?: string) => {
    if (!comment.trim()) return;
    setSubmitting(true);
    try {
      const res = await fetch(`/api/work-orders/${id}/comments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          comment,
          type: commentType,
          ppw_job_note_status: ppwStatusVal || null,
          ppw_job_note: ppwNoteVal || null,
        }),
      });
      if (!res.ok) {
        const d = await res.json();
        showToast('error', d.error || 'Failed to add comment');
        return;
      }
      setComment('');
      setCommentType('general');
      setShowPpwModal(false);
      showToast('success', 'Comment added successfully');
      fetchWo();
    } catch {
      showToast('error', 'Network error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAssign = async () => {
    if (selectedBdo === '__unassign__') {
      await handleUnassignBdo();
      return;
    }
    const body: Record<string, any> = {};
    if (selectedBdo && (isMarkedRfo || !isPreservationWo || wo?.status === 'In field Submission')) body.assigned_bdo_id = Number(selectedBdo);
    if (selectedCro) body.assigned_cro_id = Number(selectedCro);
    if (selectedTeam !== undefined) body.assigned_team_id = selectedTeam ? Number(selectedTeam) : null;
    await performAction('assign', body);
    setShowAssignModal(false);
  };

  const handleUnassignBdo = async () => {
    if (!wo) return;
    const bdoName = wo.bdo_name || 'the assigned BDO';
    if (!window.confirm(`Are you sure you want to unassign ${bdoName} from ${wo.wo_number}? The work order will return to 'Need to Assign' status and be available for assigning again.`)) {
      return;
    }
    await performAction('unassign_bdo');
    setShowAssignModal(false);
  };

  const handleMoveToCro = async () => {
    if (!wo) return;
    await performAction('move_to_cro', { reason: moveToCroReason.trim() || undefined });
    setShowMoveToCroModal(false);
    setMoveToCroReason('');
  };

  const handleUpdatePriority = async (newPriority: string) => {
    if (!wo) return;
    if (wo.priority === newPriority) {
      setShowPriorityModal(false);
      return;
    }
    await performAction('change_priority', { priority: newPriority });
    setShowPriorityModal(false);
  };

  const openApprovalModal = () => {
    if (!wo) return;
    setEditWorkType(wo.work_type || 'Bid Request');
    setEditApprovalAmount(wo.invoice_amount != null ? String(wo.invoice_amount) : '');
    setShowApprovalModal(true);
  };

  const handleSaveApprovalAmount = async () => {
    if (!wo) return;
    const trimmedWorkType = editWorkType.trim() || 'Bid Request';
    const parsedApprovalAmt = editApprovalAmount !== '' ? Number(editApprovalAmount) : null;

    await performAction('update_work_type_invoice', {
      work_type: trimmedWorkType,
      approval_amount: parsedApprovalAmt,
      invoice_amount: parsedApprovalAmt,
    });
    setShowApprovalModal(false);
  };

  const isPreservation = !wo?.department || wo.department === 'PRESERVATION';
  const isBdo = user?.role === 'BDO';
  const isBdoInPreservation = Boolean(isBdo && isPreservation);
  const isManagement = Boolean(user && ['SUPER_ADMIN', 'HOD', 'MANAGER', 'BDO_MANAGER'].includes((user.role || '').toUpperCase()));
  const canManuallyEditContractorPayment = isManagement || isBdoInPreservation;

  const openFinancialsModal = () => {
    if (!wo) return;
    setEditContractorPayment(wo.contractor_payment != null ? String(wo.contractor_payment) : '');
    setEditClientInvoiceAmount(wo.client_invoice_amount != null ? String(wo.client_invoice_amount) : '');
    setEditBidCount(wo.bid_count != null ? String(wo.bid_count) : '');
    setEditBidAmount(wo.bid_amount != null ? String(wo.bid_amount) : '');
    setEditApprovalAmount(wo.invoice_amount != null ? String(wo.invoice_amount) : '');
    setEditMaterialCost(wo.material_cost != null ? String(wo.material_cost) : '');
    setContractorPaymentComment('');
    setFinancialsError('');
    setShowFinancialsModal(true);
  };

  const handleSaveFinancials = async () => {
    if (!wo) return;
    setFinancialsError('');
    const parsedContractorPayment = editContractorPayment !== '' ? Number(editContractorPayment) : null;
    const parsedClientInvoice = (!isRdWo && editClientInvoiceAmount !== '') ? Number(editClientInvoiceAmount) : null;
    const parsedBidCount = (!isRdWo && editBidCount !== '') ? parseInt(editBidCount, 10) : null;
    const parsedBidAmount = (!isRdWo && editBidAmount !== '') ? Number(editBidAmount) : null;
    const parsedApproval = editApprovalAmount !== '' ? Number(editApprovalAmount) : null;
    const parsedMaterialCost = editMaterialCost !== '' ? Number(editMaterialCost) : null;

    // Check if contractor payment changed manually
    const contractorPaymentChanged = parsedContractorPayment !== (wo.contractor_payment ?? null);
    if (contractorPaymentChanged && canManuallyEditContractorPayment && !contractorPaymentComment.trim()) {
      setFinancialsError('A mandatory explanatory comment is required when manually updating Contractor Payment.');
      return;
    }

    await performAction('update_preservation_financials', {
      contractor_payment: parsedContractorPayment,
      client_invoice_amount: parsedClientInvoice,
      bid_count: parsedBidCount,
      bid_amount: parsedBidAmount,
      approval_amount: parsedApproval,
      material_cost: parsedMaterialCost,
      comment: contractorPaymentComment.trim() || undefined,
    });
    setShowFinancialsModal(false);
  };

  const openSubmitModal = () => {
    if (!wo) return;
    setEditContractorPayment(wo.contractor_payment != null ? String(wo.contractor_payment) : '');
    setEditClientInvoiceAmount(wo.client_invoice_amount != null ? String(wo.client_invoice_amount) : '');
    setEditBidCount(wo.bid_count != null ? String(wo.bid_count) : '');
    setEditBidAmount(wo.bid_amount != null ? String(wo.bid_amount) : '');
    setEditApprovalAmount(wo.invoice_amount != null ? String(wo.invoice_amount) : '');
    setSubmitError('');
    setShowSubmitModal(true);
  };

  const handleConfirmSubmit = async () => {
    if (!wo) return;
    if (editClientInvoiceAmount.trim() === '' || editBidCount.trim() === '' || editBidAmount.trim() === '') {
      setSubmitError('Client Invoice Amount (After Discount), Bid Count, and Bid Amount are all mandatory before submission (enter 0 if none).');
      return;
    }
    const parsedContractorPayment = wo.contractor_payment != null ? Number(wo.contractor_payment) : (editContractorPayment.trim() !== '' ? Number(editContractorPayment) : 0);
    const parsedClientInvoice = Number(editClientInvoiceAmount);
    const parsedBidCount = parseInt(editBidCount, 10);
    const parsedBidAmount = Number(editBidAmount);
    const parsedApproval = editApprovalAmount !== '' ? Number(editApprovalAmount) : null;

    if (isNaN(parsedClientInvoice) || isNaN(parsedBidCount) || isNaN(parsedBidAmount)) {
      setSubmitError('Please enter valid numeric values for all required financial fields.');
      return;
    }

    setSubmitting(true);
    try {
      const submitAction = (wo.status === 'RTV' || wo.status === 'Need to Revise') ? 'resubmit' : 'submit';
      const res = await fetch(`/api/work-orders/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: submitAction,
          contractor_payment: parsedContractorPayment,
          client_invoice_amount: parsedClientInvoice,
          bid_count: parsedBidCount,
          bid_amount: parsedBidAmount,
          approval_amount: parsedApproval,
        }),
      });
      if (!res.ok) {
        const d = await res.json();
        setSubmitError(d.error || 'Failed to submit work order');
        return;
      }
      setShowSubmitModal(false);
      showToast('success', submitAction === 'resubmit' ? 'Work order resubmitted successfully' : 'Work order submitted successfully');
      fetchWo();
    } catch {
      setSubmitError('Network error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdateDueDate = async () => {
    if (!wo) return;
    setEcdError('');
    if (!ecdDate) {
      setEcdError('Please select a valid ECD Approved Date.');
      return;
    }
    if (!ecdComment.trim()) {
      setEcdError('Client permission / approval comment is mandatory.');
      return;
    }
    await performAction('update_due_date', {
      ecd_date: ecdDate,
      comment: ecdComment.trim(),
    });
    setShowEcdModal(false);
  };

  const handleAddRepresentative = async () => {
    if (!wo) return;
    setRepError('');
    if (!repName.trim()) {
      setRepError('Representative name is mandatory.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch(`/api/clients/${wo.client_id}/representatives`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: repName.trim(),
          title: repTitle.trim() || null,
          email: repEmail.trim() || null,
          phone: repPhone.trim() || null,
          notes: repNotes.trim() || null,
        }),
      });
      if (!res.ok) {
        const d = await res.json();
        setRepError(d.error || 'Failed to add representative');
        return;
      }
      showToast('success', 'Client representative added successfully');
      setShowAddRepModal(false);
      setRepName('');
      setRepTitle('');
      setRepEmail('');
      setRepPhone('');
      setRepNotes('');
      fetchWo();
    } catch {
      setRepError('Network error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteRepresentative = async (repId: number) => {
    if (!wo || !confirm('Are you sure you want to remove this client representative?')) return;
    setSubmitting(true);
    try {
      const res = await fetch(`/api/clients/${wo.client_id}/representatives?rep_id=${repId}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        const d = await res.json();
        showToast('error', d.error || 'Failed to delete representative');
        return;
      }
      showToast('success', 'Representative removed');
      fetchWo();
    } catch {
      showToast('error', 'Network error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveAddress = async () => {
    if (!wo) return;
    const trimmed = editAddressValue.trim();
    if (!trimmed) {
      showToast('error', 'Please enter a valid property address.');
      return;
    }
    await performAction('update_address', { address: trimmed });
    setShowAddressEditModal(false);
    fetchWo();
  };

  const handleChangeStatus = async () => {
    if (!wo || !targetStatus) return;
    if (targetStatus === 'Cancelled') {
      if (isPreservation && user?.role === 'BDO') {
        showToast('error', 'Preservation BDOs cannot cancel or request cancellation of a work order.');
        return;
      }
      setShowStatusModal(false);
      setShowCancelModal(true);
      return;
    }
    const isPresIssueTransition = isPreservation && targetStatus === 'Issue';
    if (isPresIssueTransition) {
      if (!statusComment.trim() || statusComment.trim().length < 3) {
        showToast('error', 'An explanation (minimum 3 characters) is required when changing status to Issue.');
        return;
      }
    }
    const isMandatory = targetStatus === 'Saved & Follow Up' || targetStatus === 'Completion, Submitted, and Followup';
    if (isMandatory && !statusComment.trim()) {
      showToast('error', `A mandatory note/comment is required for status "${targetStatus}".`);
      return;
    }
    await performAction('change_status', {
      status: targetStatus,
      comment: statusComment.trim() || undefined,
      issue_type: isPresIssueTransition ? statusIssueType : undefined,
    });
    setShowStatusModal(false);
    setStatusComment('');
    setTargetStatus('');
  };

  const handleInFieldSubmission = async () => {
    if (!wo) return;
    await performAction('in_field_submission', {
      comment: inFieldComment.trim() || undefined,
    });
    setShowInFieldModal(false);
    setInFieldComment('');
  };

  const handleCancelWorkOrder = async () => {
    if (!wo) return;
    if (!cancelReason.trim()) {
      showToast('error', 'A proper reasoning is required to cancel or request cancellation of a work order.');
      return;
    }
    await performAction('cancel', { reason: cancelReason.trim() });
    setShowCancelModal(false);
    setCancelReason('');
  };

  const handleApproveCancel = async () => {
    if (!wo) return;
    await performAction('approve_cancel', { review_notes: approveCancelNote.trim() || undefined });
    setShowApproveCancelModal(false);
    setApproveCancelNote('');
  };

  const handleReinstate = async () => {
    if (!wo) return;
    if (!reinstateReason.trim()) {
      showToast('error', 'A proper reasoning note is required to reinstate this work order.');
      return;
    }
    await performAction('reinstate', {
      reason: reinstateReason.trim(),
      target_status: reinstateTargetStatus || 'Need to Assign',
    });
    setShowReinstateModal(false);
    setReinstateReason('');
  };

  const handleReviveWorkOrder = async () => {
    if (!wo) return;
    if (!reviveReason.trim()) {
      showToast('error', 'Proper reasoning note is required to reinstate this work order.');
      return;
    }
    await performAction('revive', {
      reason: reviveReason.trim(),
      target_status: reviveTargetStatus || 'Need to Assign',
    });
    setShowReviveModal(false);
    setReviveReason('');
  };

  const handleFlagGeneralIssue = async () => {
    if (!generalIssueReason.trim() || generalIssueReason.trim().length < 5) {
      showToast('error', 'Please provide reasoning for marking this project as an issue (min 5 characters)');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch(`/api/work-orders/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'flag_issue', reason: generalIssueReason.trim(), issue_reason: generalIssueReason.trim() }),
      });
      const d = await res.json();
      if (!res.ok) {
        showToast('error', d.error || 'Failed to flag issue');
        return;
      }
      showToast('success', 'Project marked as Issue');
      setShowGeneralIssueModal(false);
      setGeneralIssueReason('');
      fetchWo();
    } catch {
      showToast('error', 'Network error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResolveGeneralIssue = async () => {
    if (!resolveGeneralIssueComment.trim()) {
      showToast('error', 'Please provide a comment explaining how the issue was fixed');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch(`/api/work-orders/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'resolve_issue', comment: resolveGeneralIssueComment.trim() }),
      });
      const d = await res.json();
      if (!res.ok) {
        showToast('error', d.error || 'Failed to resolve issue');
        return;
      }
      showToast('success', 'Issue resolved! Project is now Active');
      setShowResolveGeneralIssueModal(false);
      setResolveGeneralIssueComment('');
      fetchWo();
    } catch {
      showToast('error', 'Network error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveClientPayDate = async () => {
    if (!clientPayDate) {
      showToast('error', 'Please select expected or confirmed client pay date');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch(`/api/work-orders/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'update_client_pay_date',
          client_pay_date: clientPayDate,
          client_pay_date_type: clientPayDateType,
          client_pay_date_notes: clientPayDateNotes.trim(),
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        showToast('error', d.error || 'Failed to save client pay date');
        return;
      }
      showToast('success', 'Client pay date saved successfully');
      setShowPayDateModal(false);
      fetchWo();
    } catch {
      showToast('error', 'Network error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreatePaymentRequest = async () => {
    if (!paymentAmount || isNaN(Number(paymentAmount)) || Number(paymentAmount) <= 0) {
      showToast('error', 'Please specify a valid payment amount');
      return;
    }
    if (!paymentPayeeName.trim()) {
      showToast('error', 'Please specify payee / contractor name');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch('/api/payments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          wo_id: Number(id),
          category: paymentCategory,
          amount: Number(paymentAmount),
          payee_name: paymentPayeeName.trim(),
          payee_role: paymentPayeeRole,
          payment_method: paymentMethod,
          payment_details: paymentDetails.trim(),
          notes: paymentNotes.trim(),
        }),
      });
      if (res.status === 401) {
        setPaymentSessionExpired(true);
        return;
      }
      const d = await res.json();
      if (!res.ok) {
        showToast('error', d.error || 'Failed to queue payment request');
        return;
      }
      showToast('success', 'Payment request added to Payment Requests & Disbursal Queue. Emails will be sent upon queue processing.');
      setShowPaymentModal(false);
      setPaymentAmount('');
      setPaymentNotes('');
      fetchWo();
    } catch {
      showToast('error', 'Network error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdatePaymentStatus = async (paymentId: number, status: string, notes?: string) => {
    setSubmitting(true);
    try {
      const res = await fetch(`/api/payments/${paymentId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status, accounting_notes: notes || `Marked ${status} by ${user?.name}` }),
      });
      const d = await res.json();
      if (!res.ok) {
        showToast('error', d.error || 'Failed to update payment status');
        return;
      }
      showToast('success', `Payment marked as ${status}`);
      fetchWo();
    } catch {
      showToast('error', 'Network error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreatePhoneSell = async () => {
    if (!phoneSellDesc.trim() || !phoneSellAmount || isNaN(Number(phoneSellAmount))) {
      showToast('error', 'Please provide item description and valid amount');
      return;
    }
    setSubmitting(true);
    let finalReceiptUrl = '';
    try {
      if (phoneSellReceiptFile) {
        setUploadingReceipt(true);
        const fd = new FormData();
        fd.append('file', phoneSellReceiptFile);
        const upRes = await fetch('/api/upload', { method: 'POST', body: fd });
        const upData = await upRes.json();
        if (!upRes.ok) {
          showToast('error', upData.error || 'Failed to upload receipt file');
          setSubmitting(false);
          setUploadingReceipt(false);
          return;
        }
        finalReceiptUrl = upData.url;
        setUploadingReceipt(false);
      }

      const res = await fetch(`/api/work-orders/${id}/phone-sells`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          item_name: phoneSellDesc.trim(),
          amount: Number(phoneSellAmount),
          receipt_number: phoneSellReceipt.trim(),
          receipt_url: finalReceiptUrl,
          receipt_notes: phoneSellNotes.trim(),
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        showToast('error', d.error || 'Failed to record phone sell');
        return;
      }
      showToast('success', 'Phone sell recorded successfully');
      setShowPhoneSellModal(false);
      setPhoneSellDesc('');
      setPhoneSellAmount('');
      setPhoneSellReceipt('');
      setPhoneSellNotes('');
      setPhoneSellReceiptFile(null);
      fetchWo();
    } catch {
      showToast('error', 'Network error');
    } finally {
      setSubmitting(false);
      setUploadingReceipt(false);
    }
  };

  const handleOpenChildWoModal = async () => {
    try {
      const [res, contRes] = await Promise.all([
        fetch(`/api/work-orders/${id}/children`).then(r => r.json()),
        fetch('/api/rd/contractors').then(r => r.json()).catch(() => ({ contractors: [] })),
      ]);
      if (res.next_child_wo_number) {
        setChildWoNumber(res.next_child_wo_number);
      } else {
        setChildWoNumber(`${wo?.wo_number}-C1`);
      }
      if (contRes.contractors) {
        setContractorsList(contRes.contractors);
      }
    } catch {
      setChildWoNumber(`${wo?.wo_number}-C1`);
    }
    setChildScope('');
    setChildWorkType(wo?.work_type || 'Residential Construction');
    setChildBudget('');
    setChildPriority(wo?.priority || 'Medium');
    setChildDueDate(wo?.due_date || '');
    setChildContractorId('');
    setChildComment('');
    setShowChildWoModal(true);
  };

  const handleCreateChildWo = async () => {
    if (!childScope.trim()) {
      showToast('error', 'Please provide a child scope / phase title');
      return;
    }
    setCreatingChild(true);
    try {
      const res = await fetch(`/api/work-orders/${id}/children`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          wo_number: childWoNumber.trim(),
          child_scope: childScope.trim(),
          work_type: childWorkType.trim(),
          invoice_amount: childBudget ? Number(childBudget) : 0,
          priority: childPriority,
          due_date: childDueDate || null,
          contractor_id: childContractorId ? Number(childContractorId) : null,
          comment: childComment.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast('error', data.error || 'Failed to create child work order');
        return;
      }
      showToast('success', `Child Work Order ${data.child_wo_number} created successfully`);
      setShowChildWoModal(false);
      fetchWo();
    } catch {
      showToast('error', 'Network error');
    } finally {
      setCreatingChild(false);
    }
  };

  const handleDeletePhoneSell = async (sellId: number) => {
    if (!confirm('Are you sure you want to delete this record?')) return;
    try {
      await fetch(`/api/work-orders/${id}/phone-sells?sellId=${sellId}`, { method: 'DELETE' });
      showToast('success', 'Record deleted');
      fetchWo();
    } catch {
      showToast('error', 'Network error');
    }
  };

  const formatDate = (d: string | null) => {
    return formatUtcMinus5Date(d);
  };

  const formatDateTime = (d: string) => {
    return formatUtcMinus5DateTime(d, { includeSeconds: false, shortTz: true });
  };

  if (loading || !user || !wo) {
    return <div className="loading-spinner"><div className="spinner" /></div>;
  }

  const isHodOrManager = isAdmin(user.role);
  const roleUpper = (user?.role || '').toUpperCase();
  const isHodOrManagerStrict = roleUpper === 'SUPER_ADMIN' || roleUpper === 'HOD' || roleUpper === 'MANAGER' || roleUpper === 'BDO_MANAGER';
  const isCancelled = wo.status === 'Cancelled';
  const isClosed = wo.status === 'Paid & Closed' || wo.status === 'Closed';
  const hasPendingCancellation = !!wo.pending_cancellation;
  const previousStatusBeforeCancel = history.find(h => h.new_status === 'Cancelled')?.old_status || 'Need to Assign';
  const isAssignedBdo = user.role === 'BDO' && wo.assigned_bdo_id === user.id;
  const isCro = user.role === 'CRO';
  const isAccounts = user.role === 'ACCOUNTS';
  const isCroTeamMember = isCro && (
    Boolean(wo.assigned_team_id) ||
    wo.assigned_cro_id === user.id ||
    (wo.assigned_cros && wo.assigned_cros.some(c => c.id === user.id))
  );
  const isRdWo = wo.department === 'RESIDENTIAL_DEVELOPMENT';
  const isPreservationWo = !wo.department || wo.department === 'PRESERVATION';
  const isMarkedRfo = Boolean(wo.rfo_date && wo.status !== 'Pending RFO');
  const isRdUser = user.department === 'RESIDENTIAL_DEVELOPMENT' || user.role === 'SUPER_ADMIN';
  const isRdMemberOrUser = isRdWo && isRdUser;

  // HOD and Manager can edit RD WOs even when Closed (post-closure override)
  // Preservation WOs remain locked unless explicitly reopened.
  const isRdClosedOverride = isRdWo && isClosed && isHodOrManagerStrict;

  // Management Global Override: HOD, Manager, Super Admin, BDO Manager have full permission
  // to edit all details of any Work Order in any state across all departments.
  const canEditAllDetails = isHodOrManagerStrict;
  const isManagementOverride = isHodOrManagerStrict;

  const isCroIssue = isPreservationWo && wo.status === 'Issue' && wo.issue_type === 'CRO';
  const isBdoIssue = isPreservationWo && wo.status === 'Issue' && (wo.issue_type === 'BDO' || wo.issue_type === 'Client');
  const isUnclassifiedPreservationIssue = isPreservationWo && wo.status === 'Issue' && !wo.issue_type;
  const isCroLockedToIssueSolveOnly = isCroIssue && isCro && !isManagementOverride;
  const isBdoLockedByCroIssue = isCroIssue && user.role === 'BDO' && !isManagementOverride;
  const isCroLockedByBdoIssue = isBdoIssue && isCro && !isManagementOverride;
  const isIssueInteractionLocked = isCroLockedToIssueSolveOnly || isBdoLockedByCroIssue || isCroLockedByBdoIssue;

  const canChangePriority = isManagementOverride || (!isIssueInteractionLocked && user.role !== 'BDO' && (isHodOrManager || isCroTeamMember || isCro || isRdMemberOrUser) && !isCancelled && (!isClosed || isRdClosedOverride));
  const canSetPayDate = isManagementOverride || Boolean(!isIssueInteractionLocked && user && (user.role === 'CRO' || user.role === 'ACCOUNTS' || isHodOrManager) && !isCancelled && (!isClosed || isRdClosedOverride));
  // Approval Amount: can be added/edited by CRO, BDO, HOD, Manager, BDO Manager
  // For RD WOs: HOD/Manager can also edit even after closure
  const canEditApprovalAmount = isManagementOverride || Boolean(
    !isIssueInteractionLocked && user && ['CRO', 'BDO', 'BDO_MANAGER', 'HOD', 'MANAGER', 'SUPER_ADMIN'].includes(user.role) && !isCancelled && (!isClosed || isRdClosedOverride)
  );
  const canUpdateDueDate = isManagementOverride || Boolean(
    !isIssueInteractionLocked && user && ['ADMIN', 'SUPER_ADMIN', 'MANAGER', 'HOD', 'CRO', 'BDO'].includes(user.role) && !isCancelled && (!isClosed || isRdClosedOverride)
  );
  const canManageClientReps = isManagementOverride || Boolean(
    !isIssueInteractionLocked && user && ['ADMIN', 'SUPER_ADMIN', 'MANAGER', 'HOD', 'CRO', 'BDO'].includes(user.role)
  );

  // Contractor Payment, Client Invoice Amount, Bid Count, Bid Amount:
  // For RD WOs: CRO can also edit Contractor Payment.
  // For RD WOs: HOD/Manager can also edit even after closure.
  // Nothing can be edited once WO is in Closed state except HOD and Manager.
  const canEditBdoFinancials = isManagementOverride || Boolean(
    !isIssueInteractionLocked && user && (
      (user.role === 'BDO' && (wo.assigned_bdo_id === user.id || !wo.assigned_bdo_id)) ||
      ['BDO_MANAGER', 'HOD', 'MANAGER', 'SUPER_ADMIN'].includes(user.role) ||
      (isRdWo && (isCro || isCroTeamMember || isRdMemberOrUser))
    ) && !isCancelled && (!isClosed || isRdClosedOverride)
  );
  const canEditFinancials = canEditBdoFinancials;
  const isMarkedRfoInOffice = !isRdWo && isCro && ['Need to Assign', 'Not in Action', 'In Progress'].includes(wo.status);
  const canEditAddress = isManagementOverride || (!isCancelled && !isMarkedRfoInOffice && !isIssueInteractionLocked && (!isClosed || isRdClosedOverride));
  const canComment = isManagementOverride || ((isAssignedBdo || isCro || isAccounts || isHodOrManager || isRdMemberOrUser) && !isCancelled && (!isClosed || isRdClosedOverride));

  // Determine available actions based on current status & role
  const getActions = () => {
    if (isCancelled) {
      if (isHodOrManagerStrict) {
        return [
          { label: '✏️ Edit Details', action: 'open_edit_details_modal', className: 'btn-secondary' },
          { label: '🔄 Reinstate Work Order', action: 'open_reinstate_modal', className: 'btn-primary' },
        ];
      }
      return [];
    }

    // Pending cancellation request
    if (hasPendingCancellation) {
      if (isHodOrManagerStrict) {
        return [
          { label: '✏️ Edit Details', action: 'open_edit_details_modal', className: 'btn-secondary' },
          { label: '✅ Approve Cancellation', action: 'open_approve_cancel_modal', className: 'btn-danger' },
          { label: '↩️ Reject Cancellation', action: 'open_reinstate_modal', className: 'btn-warning' },
        ];
      }
      // Requester can see the pending but not do anything else
      return [];
    }

    // Strict Preservation Issue Perspective Locks
    if (isCroLockedToIssueSolveOnly) {
      return [
        { label: '✅ Mark Issue as Solved', action: 'open_solve_issue_modal', className: 'btn-success' },
      ];
    }
    if (isBdoLockedByCroIssue || isCroLockedByBdoIssue) {
      return [];
    }

    if (wo.department === 'RESIDENTIAL_DEVELOPMENT') {
      const rdActions: { label: string; action: string; className: string; confirm?: string }[] = [];
      if (isHodOrManagerStrict) {
        rdActions.push({ label: '✏️ Edit Details', action: 'open_edit_details_modal', className: 'btn-secondary' });
      }
      if (wo.status !== 'Closed' && wo.status !== 'Cancelled') {
        if (isHodOrManagerStrict) {
          rdActions.push({
            label: '🚫 Cancel Work Order',
            action: 'open_cancel_modal',
            className: 'btn-danger',
          });
        } else if (isRdMemberOrUser) {
          rdActions.push({
            label: '📋 Request Cancellation',
            action: 'open_cancel_modal',
            className: 'btn-warning',
          });
        }
      }
      return rdActions;
    }

    const actions: { label: string; action: string; className: string; confirm?: string }[] = [];

    switch (wo.status) {
      case 'Pending RFO':
        if (isCro || isHodOrManager) {
          actions.push({ label: '✅ Mark as RFO (Ready for Office)', action: 'mark_rfo', className: 'btn-primary' });
          actions.push({ label: '📍 In field submission', action: 'open_in_field_modal', className: 'btn-warning' });
        }
        if (isHodOrManager) {
          if (isPreservationWo) {
            actions.push({ label: '👥 Assign CRO Team', action: 'open_assign_modal', className: 'btn-secondary' });
          } else {
            actions.push({ label: '👤 Assign Coordinator', action: 'open_assign_modal', className: 'btn-secondary' });
          }
        }
        break;

      case 'In field Submission':
        if (isHodOrManager) {
          actions.push({ label: '👤 Assign BDO', action: 'open_assign_modal', className: 'btn-primary' });
        }
        if (isAssignedBdo || isHodOrManager) {
          actions.push({
            label: '✅ In field Submitted',
            action: 'in_field_submitted',
            className: 'btn-success',
            confirm: 'Mark this work order as In field Submitted and send back to CRO for RFO review?'
          });
          actions.push({ label: '🔄 Change Status...', action: 'open_status_modal', className: 'btn-secondary' });
        }
        break;

      case 'In field Submitted':
        if (isCro || isHodOrManager) {
          actions.push({ label: '✅ Mark as RFO (Ready for Office)', action: 'mark_rfo', className: 'btn-primary' });
        }
        if (isAssignedBdo || isHodOrManager) {
          actions.push({ label: '🔄 Change Status...', action: 'open_status_modal', className: 'btn-secondary' });
          if (isPreservationWo) {
            actions.push({ label: '⚠️ Mark Issue', action: 'mark_issue_modal', className: 'btn-danger' });
          }
        }
        break;

      case 'Need to Assign':
        if (isHodOrManager) {
          actions.push({ label: '👤 Assign to BDO', action: 'open_assign_modal', className: 'btn-primary' });
          if (isPreservationWo) {
            actions.push({ label: '↩️ Move back to CRO', action: 'open_move_to_cro_modal', className: 'btn-warning' });
          }
        }
        break;

      case 'Not in Action':
        if (isAssignedBdo || isHodOrManager) {
          actions.push({ label: '▶️ Start Working', action: 'start', className: 'btn-primary' });
        }
        if (isHodOrManager) {
          actions.push({ label: '👤 Re-assign BDO', action: 'open_assign_modal', className: 'btn-secondary' });
          if (isPreservationWo && isMarkedRfo) {
            actions.push({ label: '↩️ Move back to CRO', action: 'open_move_to_cro_modal', className: 'btn-warning' });
          }
        }
        if (isAssignedBdo || isHodOrManager) {
          actions.push({ label: '🔄 Change Status...', action: 'open_status_modal', className: 'btn-secondary' });
          if (isPreservationWo) {
            actions.push({ label: '⚠️ Mark Issue', action: 'mark_issue_modal', className: 'btn-danger' });
          }
        }
        break;

      case 'In Progress':
        if (isAssignedBdo || isHodOrManager) {
          actions.push({ label: '📤 Submit', action: 'submit', className: 'btn-success' });
          if (isHodOrManager) {
            actions.push({ label: '🔔 Follow Up', action: 'follow_up', className: 'btn-warning', confirm: 'Send this WO to the CRO dashboard to resolve follow-up points?' });
            if (isPreservationWo && isMarkedRfo) {
              actions.push({ label: '↩️ Move back to CRO', action: 'open_move_to_cro_modal', className: 'btn-warning' });
            }
          }
          actions.push({ label: '🔄 Change Status...', action: 'open_status_modal', className: 'btn-secondary' });
          actions.push({ label: '⚠️ Mark Issue', action: 'mark_issue_modal', className: 'btn-danger' });
        }
        break;

      case 'Follow Up':
      case 'Saved & Follow Up':
      case 'Completion, Submitted, and Followup':
        if (isCro || isHodOrManager) {
          actions.push({ label: '✅ Remark as RFO', action: 'remark_rfo', className: 'btn-success', confirm: 'Have the follow-up points been resolved? This will return the WO to HOD/Manager as Need to Assign.' });
        }
        if (isAssignedBdo || isHodOrManager) {
          actions.push({ label: '▶ Resume', action: 'resume', className: 'btn-secondary' });
          actions.push({ label: '📤 Submit', action: 'submit', className: 'btn-primary' });
          actions.push({ label: '🔄 Change Status...', action: 'open_status_modal', className: 'btn-secondary' });
          actions.push({ label: '⚠️ Mark Issue', action: 'mark_issue_modal', className: 'btn-danger' });
        }
        break;

      case 'Issue':
        if (isPreservationWo) {
          if (isBdoIssue) {
            if (isAssignedBdo || isHodOrManager) {
              actions.push({ label: '✅ Mark Issue as Solved', action: 'open_solve_issue_modal', className: 'btn-success' });
              actions.push({ label: '🔄 Change Status...', action: 'open_status_modal', className: 'btn-secondary' });
            }
          } else if (isCroIssue) {
            // CRO and BDO return early above; Management sees solve & status override
            if (isHodOrManager) {
              actions.push({ label: '✅ Mark Issue as Solved', action: 'open_solve_issue_modal', className: 'btn-success' });
              actions.push({ label: '🔄 Change Status...', action: 'open_status_modal', className: 'btn-secondary' });
            }
          } else if (isUnclassifiedPreservationIssue) {
            if (isAssignedBdo || isHodOrManager) {
              actions.push({ label: '✅ Mark Issue as Solved', action: 'open_solve_issue_modal', className: 'btn-success' });
              actions.push({ label: '⚠️ Classify Issue (CRO / BDO)', action: 'mark_issue_modal', className: 'btn-warning' });
              actions.push({ label: '🔄 Change Status...', action: 'open_status_modal', className: 'btn-secondary' });
            }
          }
          break;
        }
        if (isCroIssue && user.role === 'BDO') {
          // BDO cannot work on CRO issue!
          break;
        }
        if (isAssignedBdo || isCro || isHodOrManager) {
          actions.push({ label: '▶ Resume', action: 'resume', className: 'btn-primary' });
          actions.push({ label: '📤 Submit', action: 'submit', className: 'btn-success' });
          actions.push({ label: '🔄 Change Status...', action: 'open_status_modal', className: 'btn-secondary' });
        }
        break;

      case 'Submitted':
      case 'Re-submitted':
      case 'Re-Submitted':
      case 'Completion, Submitted Only':
      case 'TETP':
      case 'Waiting For Conjunction':
      case 'Submitted & No charge on V360':
      case 'No Charge in V360':
      case 'Vendor Submitted, Holding Contractor Invoice':
        if (isCro || isHodOrManager) {
          actions.push({ label: '↩️ Mark as RTV', action: 'rtv', className: 'btn-warning', confirm: 'Mark this WO as RTV? It will be sent to HOD/Manager for BDO re-assignment.' });
        }
        if (isAccounts || isHodOrManager) {
          actions.push({ label: '💳 Mark Paid & Closed', action: 'pay_and_close', className: 'btn-success', confirm: 'Mark this WO as Paid & Closed? This is the end of the WO life cycle.' });
        }
        if (isAssignedBdo || isHodOrManager) {
          actions.push({ label: '🔄 Change Status...', action: 'open_status_modal', className: 'btn-secondary' });
          if (isPreservationWo) {
            actions.push({ label: '⚠️ Mark Issue', action: 'mark_issue_modal', className: 'btn-danger' });
          }
        }
        break;

      case 'RTV':
        if (isHodOrManager) {
          actions.push({ label: '👤 Re-assign BDO', action: 'open_assign_modal', className: 'btn-warning' });
        }
        if (isAssignedBdo || isHodOrManager) {
          actions.push({ label: '📤 Re-submit WO', action: 'resubmit', className: 'btn-primary' });
          actions.push({ label: '🔄 Change Status...', action: 'open_status_modal', className: 'btn-secondary' });
          actions.push({ label: '⚠️ Mark Issue', action: 'mark_issue_modal', className: 'btn-danger' });
        }
        break;

      case 'Cancelled':
      case 'Paid & Closed':
      case 'Closed':
        // Life cycle ended
        break;

      default:
        if (isAssignedBdo || isHodOrManager || isCro) {
          actions.push({ label: '🔄 Change Status...', action: 'open_status_modal', className: 'btn-secondary' });
        }
        break;
    }

    if (isHodOrManager && wo.assigned_bdo_id && !['Paid & Closed', 'Closed', 'Cancelled'].includes(wo.status) && !hasPendingCancellation) {
      actions.push({
        label: '✕ Unassign BDO',
        action: 'unassign_bdo_action',
        className: 'btn-secondary',
      });
    }

    // Cancel Work Order: HOD/Manager/BDO_Manager directly cancel; CRO (and non-Preservation BDO) request cancellation.
    // Preservation BDOs cannot cancel or request cancellation of a work order.
    if (!['Paid & Closed', 'Closed', 'Cancelled'].includes(wo.status) && !hasPendingCancellation) {
      if (isHodOrManagerStrict) {
        actions.push({
          label: '🚫 Cancel Work Order',
          action: 'open_cancel_modal',
          className: 'btn-danger',
        });
      } else if (isCro || (!isPreservationWo && user.role === 'BDO' && wo.assigned_bdo_id === user.id)) {
        actions.push({
          label: '📋 Request Cancellation',
          action: 'open_cancel_modal',
          className: 'btn-warning',
        });
      }
    }

    if (isHodOrManagerStrict) {
      actions.unshift({
        label: '✏️ Edit Details',
        action: 'open_edit_details_modal',
        className: 'btn-secondary',
      });
    }

    return actions;
  };

  const actions = getActions();

  const roleLabel: Record<string, string> = {
    SUPER_ADMIN: 'Super Admin',
    HOD: 'HOD',
    MANAGER: 'Manager',
    BDO_MANAGER: 'BDO Manager',
    BDO: 'BDO',
    CRO: 'CRO',
    ACCOUNTS: 'Accounts & Compliance',
  };

  return (
    <>
      <Link href="/work-orders" className="back-link">← Back to Work Orders</Link>

      {/* Header */}
      <div className="page-header">
        <div className="page-header-row">
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-md)', flexWrap: 'wrap' }}>
              <h2>{wo.wo_number}</h2>
              {/* Prominent Current Status Pill */}
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  background: 'var(--bg-secondary)',
                  border: '1px solid var(--border-primary)',
                  padding: '3px 10px',
                  borderRadius: 'var(--radius-full)',
                }}
                title="Current Work Order Status"
              >
                <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>Status:</span>
                <span className="status-badge" data-status={wo.status} style={{ fontSize: '12px' }}>{wo.status}</span>
              </div>
              {/* Assigned BDO Badge */}
              {wo.bdo_name ? (
                <BdoBadge
                  name={wo.bdo_name}
                  prefix="👤 BDO: "
                  className="wo-header-bdo-badge"
                />
              ) : (
                <span className="wo-header-bdo-unassigned" title="No BDO assigned to this work order yet">
                  👤 BDO: <span style={{ fontStyle: 'italic', opacity: 0.85 }}>Unassigned</span>
                </span>
              )}
              {wo.in_field_submitted === 1 && !isRdWo && (
                <span className="badge-in-field-submitted" title="Work order was submitted from the field">
                  📍 In-Field Submitted
                </span>
              )}
              <span className="wo-client-badge" title={`Client: ${wo.client_name || 'Unassigned'}`}>
                🏢 Client: {wo.client_name || '—'}
              </span>
              <span className="wo-llc-badge" title={`LLC: ${wo.llc_name || 'Unassigned'}`}>
                🏛️ LLC: {wo.llc_name || '—'}
              </span>
              {!isRdWo && (wo.vendor_name || (Array.isArray(wo.assigned_contractors) && wo.assigned_contractors.length > 0)) && (() => {
                const contractorDisplay =
                  Array.isArray(wo.assigned_contractors) && wo.assigned_contractors.length > 0
                    ? wo.assigned_contractors.map((c: any) => c.contractor_name || c.name).filter(Boolean).join(', ')
                    : wo.vendor_name;
                return contractorDisplay ? (
                  <span className="wo-contractor-badge" title={`Assigned Contractor: ${contractorDisplay}${wo.vendor_phone ? ` (${wo.vendor_phone})` : ''}`}>
                    👷 Contractor: {contractorDisplay}
                  </span>
                ) : null;
              })()}
              <span className="work-type-badge" title="Work Type">
                📋 {wo.work_type || 'Bid Request'}
              </span>
              {wo.invoice_amount != null && (
                <span className="invoice-amount-badge" title="Approval Amount">
                  💵 ${Number(wo.invoice_amount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
              )}
              <span
                className="priority-badge"
                data-priority={wo.priority}
                style={canChangePriority ? { cursor: 'pointer' } : undefined}
                onClick={canChangePriority ? () => { setSelectedPriority(wo.priority); setShowPriorityModal(true); } : undefined}
                title={canChangePriority ? 'Click to change priority' : undefined}
              >
                {wo.priority} {canChangePriority && '✏️'}
              </span>
              {isPreservationWo && wo.status === 'Issue' ? (
                <span
                  className="tag"
                  style={{
                    background: isCroIssue
                      ? 'rgba(239, 68, 68, 0.16)'
                      : isBdoIssue
                        ? 'rgba(245, 158, 11, 0.16)'
                        : 'rgba(148, 163, 184, 0.18)',
                    color: isCroIssue ? '#ef4444' : isBdoIssue ? '#f59e0b' : 'var(--text-secondary)',
                    border: `1px solid ${isCroIssue ? 'rgba(239, 68, 68, 0.35)' : isBdoIssue ? 'rgba(245, 158, 11, 0.35)' : 'rgba(148, 163, 184, 0.35)'}`,
                    fontWeight: 700,
                  }}
                >
                  {isCroIssue
                    ? '🚨 CRO Issue'
                    : wo.issue_type === 'BDO'
                      ? '⚠️ BDO Issue'
                      : wo.issue_type === 'Client'
                        ? '⚠️ Client Issue'
                        : '⚠️ Issue — Type Not Specified'}
                </span>
              ) : wo.issue_type ? (
                <span className="tag" style={{ background: 'var(--error-bg)', color: 'var(--error)' }}>
                  {wo.issue_type} Issue
                </span>
              ) : null}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginTop: '4px' }}>
              {wo.address && wo.address.toLowerCase().includes('pending verification') ? (
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    fontSize: '11px',
                    padding: '3px 8px',
                    borderRadius: '6px',
                    background: 'rgba(234, 179, 8, 0.12)',
                    color: '#eab308',
                    border: '1px solid rgba(234, 179, 8, 0.3)',
                    fontWeight: 500,
                  }}
                  title="Address not provided in MS Teams message"
                >
                  ⚠️ Address Pending
                </span>
              ) : (
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => setShowAddressModal(true)}
                  style={{
                    padding: '2px 8px',
                    fontSize: '13px',
                    color: 'var(--text-secondary)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    cursor: 'pointer'
                  }}
                  title="Click to view all work orders done at this address"
                >
                  <span>🏠</span>
                  <span style={{ textDecoration: 'underline' }}>{wo.address}</span>
                </button>
              )}
              {wo.state && (
                <span
                  className="tag"
                  style={{
                    fontSize: '11px',
                    fontWeight: 700,
                    background: 'rgba(59, 130, 246, 0.15)',
                    color: '#60a5fa',
                    border: '1px solid rgba(59, 130, 246, 0.35)',
                    padding: '2px 8px',
                    borderRadius: '6px',
                    letterSpacing: '0.5px'
                  }}
                  title={`State: ${wo.state}`}
                >
                  📍 {wo.state}
                </span>
              )}
              {sameAddressCount > 1 && !wo.address?.toLowerCase().includes('pending verification') && (
                <button
                  type="button"
                  onClick={() => setShowAddressModal(true)}
                  className="tag"
                  style={{
                    cursor: 'pointer',
                    fontSize: '11px',
                    fontWeight: 600,
                    background: 'rgba(168, 85, 247, 0.15)',
                    color: '#c084fc',
                    border: '1px solid rgba(168, 85, 247, 0.35)',
                    padding: '2px 8px',
                    borderRadius: '10px'
                  }}
                  title="Multiple work orders at this address. Click to view all."
                >
                  ⚡ {sameAddressCount} WOs here
                </button>
              )}
            </div>
          </div>
          {/* Post-Closure Override Banner for RD HOD/Manager */}
          {isRdClosedOverride && (
            <div style={{
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
              padding: '8px 14px',
              borderRadius: '8px',
              background: 'rgba(245, 158, 11, 0.12)',
              border: '1px solid rgba(245, 158, 11, 0.45)',
              marginBottom: '6px',
              fontSize: '12px',
              color: '#f59e0b',
              fontWeight: 600,
            }}>
              <span>⚠️ POST-CLOSURE OVERRIDE</span>
              <span style={{ fontWeight: 400, color: 'rgba(245,158,11,0.85)' }}>
                You are editing a <strong>Closed</strong> Residential Development work order as {user.role}. All edits will be recorded in the Activity Timeline.
              </span>
            </div>
          )}
          {(!isCancelled || isRdClosedOverride) && (
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              {canEditAddress && (
                <>
                  <button
                    className="btn btn-secondary"
                    onClick={() => {
                      setEditAddressValue(wo.address && !wo.address.toLowerCase().includes('pending verification') ? wo.address : '');
                      setShowAddressEditModal(true);
                    }}
                    title="Edit Property Address"
                  >
                    📍 Edit Address
                  </button>
                  {canEditApprovalAmount && (
                    <button
                      className="btn btn-secondary"
                      onClick={openApprovalModal}
                      title="Edit Work Type & Approval Amount"
                    >
                      📝 Work Type & Approval Amount
                    </button>
                  )}
                </>
              )}
              {canChangePriority && (
                <button
                  className="btn btn-secondary"
                  onClick={() => {
                    setSelectedPriority(wo.priority);
                    setShowPriorityModal(true);
                  }}
                  title="Change Work Order Priority"
                >
                  ⚡ Priority ({wo.priority})
                </button>
              )}
              {(isAdmin(user.role) || isRdMemberOrUser) && (
                <>
                  {wo.department === 'PRESERVATION' ? (
                    <>
                      {isMarkedRfo ? (
                        <>
                          {wo.assigned_bdo_id ? (
                            <button
                              className="btn btn-secondary"
                              style={{ color: 'var(--error)', borderColor: 'rgba(239, 68, 68, 0.4)' }}
                              onClick={handleUnassignBdo}
                              disabled={submitting}
                              title="Unassign BDO and return to Need to Assign"
                            >
                              ✕ Unassign BDO
                            </button>
                          ) : null}
                          <button
                            className="btn btn-primary"
                            onClick={() => {
                              setSelectedBdo(String(wo.assigned_bdo_id || ''));
                              setSelectedCro(String(wo.assigned_cro_id || ''));
                              setSelectedTeam(String(wo.assigned_team_id || ''));
                              setShowAssignModal(true);
                            }}
                          >
                            👤 {wo.assigned_bdo_id ? 'Re-assign BDO' : 'Assign BDO'}
                          </button>
                          {isHodOrManagerStrict && !['Paid & Closed', 'Closed'].includes(wo.status) && (
                            <button
                              className="btn btn-secondary"
                              style={{ color: '#f59e0b', borderColor: 'rgba(245, 158, 11, 0.4)' }}
                              onClick={() => {
                                setMoveToCroReason('');
                                setShowMoveToCroModal(true);
                              }}
                              disabled={submitting}
                              title="Move this work order back to CRO dashboard"
                            >
                              ↩️ Back to CRO
                            </button>
                          )}
                        </>
                      ) : (
                        <button
                          className="btn btn-secondary"
                          onClick={() => {
                            setSelectedBdo('');
                            setSelectedCro(String(wo.assigned_cro_id || ''));
                            setSelectedTeam(String(wo.assigned_team_id || ''));
                            setShowAssignModal(true);
                          }}
                        >
                          👥 Assign CRO Team
                        </button>
                      )}
                    </>
                  ) : (
                    <button
                      className="btn btn-primary"
                      onClick={() => {
                        setSelectedBdo('');
                        setSelectedCro(String(wo.assigned_cro_id || ''));
                        setSelectedTeam(String(wo.assigned_team_id || ''));
                        setShowAssignModal(true);
                      }}
                    >
                      👤 Assign Coordinator
                    </button>
                  )}
                </>
              )}
            </div>
          )}
          {isCancelled && isHodOrManagerStrict && (
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <button
                className="btn btn-primary"
                onClick={() => {
                  setReviveReason('');
                  setReviveTargetStatus(previousStatusBeforeCancel !== 'Cancelled' ? previousStatusBeforeCancel : 'Need to Assign');
                  setShowReviveModal(true);
                }}
                disabled={submitting}
                style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
                title="Revive Cancelled Work Order"
              >
                🔄 Revive Work Order
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Account & Compliance Cross-Department Audit Mode Notice */}
      {isAccounts && (
        <div style={{
          padding: '12px 18px',
          background: 'rgba(59, 130, 246, 0.1)',
          border: '1px solid rgba(59, 130, 246, 0.35)',
          borderRadius: 'var(--radius-md)',
          marginBottom: '16px',
          display: 'flex',
          alignItems: 'center',
          gap: '12px'
        }}>
          <span style={{ fontSize: '22px' }}>🏢</span>
          <div style={{ fontSize: '13px', color: 'var(--text-secondary)', lineHeight: 1.4 }}>
            <strong style={{ color: '#60a5fa' }}>Account & Compliance Mode:</strong> You have company-wide visibility across all departments. Operational stage mutations are restricted unless assigned or processing payments.
          </div>
        </div>
      )}

      {/* 🚨 PRESERVATION ISSUE BANNER OR GENERAL PROJECT ISSUE BANNER */}
      {isPreservationWo && wo.status === 'Issue' ? (
        <div style={{
          padding: '16px 20px',
          background: isCroIssue
            ? 'rgba(239, 68, 68, 0.14)'
            : isBdoIssue
              ? 'rgba(245, 158, 11, 0.14)'
              : 'rgba(148, 163, 184, 0.14)',
          border: `1px solid ${isCroIssue ? 'rgba(239, 68, 68, 0.45)' : isBdoIssue ? 'rgba(245, 158, 11, 0.45)' : 'rgba(148, 163, 184, 0.4)'}`,
          borderRadius: 'var(--radius-md)',
          marginBottom: '20px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '14px'
        }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: '14px', flex: '1 1 320px' }}>
            <span style={{ fontSize: '28px', lineHeight: 1 }}>{isCroIssue ? '🚨' : '⚠️'}</span>
            <div>
              <div style={{ fontWeight: 800, fontSize: '15px', color: isCroIssue ? '#f87171' : isBdoIssue ? '#fbbf24' : 'var(--text-primary)', marginBottom: '4px' }}>
                {isCroIssue
                  ? 'CRO ISSUE — ASSIGNED TO CRO FOR RESOLUTION'
                  : isBdoIssue
                    ? `${(wo.issue_type || 'BDO').toUpperCase()} ISSUE — ASSIGNED TO BDO FOR RESOLUTION`
                    : 'ISSUE — CLASSIFICATION REQUIRED (CRO ISSUE OR BDO ISSUE)'}
              </div>
              <div style={{ fontSize: '13px', color: 'var(--text-primary)', lineHeight: 1.45, marginBottom: '4px' }}>
                <strong>Explanation:</strong>{' '}
                {wo.issue_reason ? (
                  wo.issue_reason
                ) : (
                  <span style={{ color: 'var(--text-muted)', fontStyle: 'italic' }}>
                    No issue explanation saved on the work order record yet. Check comments/activity below or classify this issue.
                  </span>
                )}
              </div>
              {(wo.issue_raised_by_name || wo.issue_raised_at) && (
                <div style={{ fontSize: '11.5px', color: 'var(--text-tertiary)', marginBottom: '4px' }}>
                  Marked by {wo.issue_raised_by_name || 'Staff'}{wo.issue_raised_at ? ` on ${formatDateTime(wo.issue_raised_at)}` : ''}
                </div>
              )}
              <div style={{ fontSize: '12.5px', color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                {isCroIssue ? (
                  user.role === 'BDO' ? (
                    '🔒 BDO cannot work on this WO while it is a CRO Issue. You can still view details and post comments below to follow up with the CRO for updates.'
                  ) : isCro ? (
                    '🛠️ Only posting comments and marking this issue as solved are enabled. Once solved, status returns to In Progress for the BDO.'
                  ) : (
                    'This CRO Issue is with the CRO team. Once solved, status returns to In Progress for the assigned BDO.'
                  )
                ) : isBdoIssue ? (
                  '🛠️ Marked as a BDO Issue. Once BDO marks the issue as solved with a resolution note, status returns to In Progress and work resumes.'
                ) : (
                  'This legacy WO is in Issue status without an Issue Type. Classify it as CRO Issue or BDO Issue, or mark it as solved to resume.'
                )}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
            {isUnclassifiedPreservationIssue && (isAssignedBdo || isHodOrManager) && (
              <>
                <button
                  type="button"
                  className="btn btn-sm btn-danger"
                  onClick={() => {
                    setIssueType('CRO');
                    setIssueComment(wo.issue_reason || '');
                    setShowIssueModal(true);
                  }}
                >
                  🚨 Mark as CRO Issue
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-warning"
                  onClick={() => {
                    setIssueType('BDO');
                    setIssueComment(wo.issue_reason || '');
                    setShowIssueModal(true);
                  }}
                >
                  ⚠️ Mark as BDO Issue
                </button>
              </>
            )}
            {((isCroIssue && (isCro || isHodOrManager)) ||
              ((isBdoIssue || isUnclassifiedPreservationIssue) && (isAssignedBdo || isHodOrManager))) && (
              <button
                type="button"
                className="btn btn-sm btn-success"
                onClick={() => {
                  setSolveIssueComment('');
                  setShowSolveIssueModal(true);
                }}
              >
                ✅ Mark Issue as Solved
              </button>
            )}
          </div>
        </div>
      ) : wo.is_issue === 1 ? (
        <div style={{
          padding: '16px 20px',
          background: 'rgba(239, 68, 68, 0.15)',
          border: '1px solid rgba(239, 68, 68, 0.5)',
          borderRadius: 'var(--radius-md)',
          marginBottom: '20px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '14px'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
            <span style={{ fontSize: '28px', lineHeight: 1 }}>🚨</span>
            <div>
              <div style={{ fontWeight: 800, fontSize: '15px', color: '#f87171', marginBottom: '2px' }}>
                PROJECT MARKED AS ISSUE
              </div>
              <div style={{ fontSize: '13px', color: 'var(--text-primary)', lineHeight: 1.4 }}>
                <strong>Reason:</strong> {wo.issue_reason || 'Issue reported on this work order'}
              </div>
              <div style={{ fontSize: '11px', color: 'var(--text-tertiary)', marginTop: '4px' }}>
                Raised by {wo.issue_raised_by_name || wo.issue_raised_by || 'Staff'} on {wo.issue_raised_at ? formatDateTime(wo.issue_raised_at) : 'Recently'}
              </div>
            </div>
          </div>
          <button
            type="button"
            className="btn btn-sm"
            style={{
              background: '#10b981',
              color: '#000',
              fontWeight: 700,
              padding: '6px 14px',
              border: 'none',
              borderRadius: '6px',
              cursor: 'pointer'
            }}
            onClick={() => setShowResolveGeneralIssueModal(true)}
          >
            ✅ Mark Active / Issue Fixed
          </button>
        </div>
      ) : null}

      {/* Master Project / Child Work Order Hierarchy Banner */}
      {wo.parent_wo_id && (
        <div style={{
          padding: '14px 18px',
          background: 'rgba(99, 102, 241, 0.12)',
          border: '1px solid rgba(99, 102, 241, 0.35)',
          borderRadius: 'var(--radius-md)',
          marginBottom: '20px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '12px'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <span style={{ fontSize: '26px' }}>↳</span>
            <div>
              <div style={{ fontWeight: 800, fontSize: '15px', color: 'var(--text-indigo-soft)', marginBottom: '2px' }}>
                Child Work Order of Master Project #{wo.parent_wo_number || wo.parent_wo_id}
              </div>
              <div style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>
                {wo.parent_wo_address || wo.address} {wo.child_scope ? `· Scope / Phase: "${wo.child_scope}"` : ''}
              </div>
            </div>
          </div>
          <Link
            href={`/work-orders/${wo.parent_wo_id}`}
            className="btn btn-secondary btn-sm"
            style={{ fontSize: '12px', textDecoration: 'none' }}
          >
            📁 View Master Work Order ➔
          </Link>
        </div>
      )}

      {/* Cancelled Work Order Banner */}
      {isCancelled && (
        <div style={{
          padding: '16px 20px',
          background: 'rgba(239, 68, 68, 0.12)',
          border: '1px solid rgba(239, 68, 68, 0.35)',
          borderRadius: 'var(--radius-md)',
          marginBottom: '20px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '14px'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
            <span style={{ fontSize: '28px', lineHeight: 1 }}>🚫</span>
            <div>
              <div style={{ fontWeight: 700, fontSize: '15px', color: 'var(--error)', marginBottom: '2px' }}>
                This Work Order is Cancelled
              </div>
              <div style={{ fontSize: '13px', color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                {isHodOrManagerStrict
                  ? 'This work order has been marked as Cancelled. As HOD/Manager, you can revive it with a proper reasoning note.'
                  : 'This work order has been marked as Cancelled. It cannot be edited, reassigned, or worked on again. Only HOD or Manager can revive it.'}
              </div>
            </div>
          </div>
          {isHodOrManagerStrict && (
            <button
              className="btn btn-primary"
              onClick={() => {
                setReviveReason('');
                setReviveTargetStatus(previousStatusBeforeCancel !== 'Cancelled' ? previousStatusBeforeCancel : 'Need to Assign');
                setShowReviveModal(true);
              }}
              disabled={submitting}
              style={{ display: 'flex', alignItems: 'center', gap: '6px', whiteSpace: 'nowrap' }}
            >
              🔄 Revive Work Order
            </button>
          )}
        </div>
      )}

      {/* Marked RFO Read-Only Banner for CRO */}
      {isMarkedRfoInOffice && (
        <div style={{
          padding: '16px 20px',
          background: 'rgba(59, 130, 246, 0.1)',
          border: '1px solid rgba(59, 130, 246, 0.3)',
          borderRadius: 'var(--radius-md)',
          marginBottom: '20px',
          display: 'flex',
          alignItems: 'center',
          gap: '14px'
        }}>
          <span style={{ fontSize: '28px', lineHeight: 1 }}>📋</span>
          <div>
            <div style={{ fontWeight: 700, fontSize: '15px', color: 'var(--accent-primary-hover)', marginBottom: '2px' }}>
              Marked RFO — In Office Workflow ({wo.status})
            </div>
            <div style={{ fontSize: '13px', color: 'var(--text-secondary)', lineHeight: 1.4 }}>
              This work order was marked RFO and is currently being processed by the office / BDO. You have read-only access and cannot make changes until it returns to you (e.g. for Follow Up or RTV).
            </div>
          </div>
        </div>
      )}

      {/* RD Custom Workflow Pipeline Tracker */}
      {wo.department === 'RESIDENTIAL_DEVELOPMENT' && (
        <RdPipelineTracker
          workOrder={wo as any}
          currentUser={user}
          onUpdate={fetchWo}
        />
      )}

      {/* Actions Bar */}
      {actions.length > 0 && (
        <div className="actions-bar">
          {actions.map(a => (
            <button
              key={a.action}
              className={`btn ${a.className}`}
              disabled={submitting}
              onClick={() => {
                if ((a.action === 'submit' || a.action === 'resubmit') && (!wo.department || wo.department === 'PRESERVATION')) {
                  openSubmitModal();
                  return;
                }
                if (a.action === 'mark_issue_modal') {
                  setIssueType(isPreservationWo ? 'BDO' : 'Client');
                  setIssueComment('');
                  setShowIssueModal(true);
                  return;
                }
                if (a.action === 'open_solve_issue_modal') {
                  setSolveIssueComment('');
                  setShowSolveIssueModal(true);
                  return;
                }
                if (a.action === 'open_assign_modal') {
                  setSelectedBdo(String(wo.assigned_bdo_id || ''));
                  setSelectedCro(String(wo.assigned_cro_id || ''));
                  setShowAssignModal(true);
                  return;
                }
                if (a.action === 'open_status_modal') {
                  setTargetStatus('');
                  setStatusComment('');
                  setShowStatusModal(true);
                  return;
                }
                if (a.action === 'open_in_field_modal') {
                  setInFieldComment('');
                  setShowInFieldModal(true);
                  return;
                }
                if (a.action === 'open_move_to_cro_modal') {
                  setMoveToCroReason('');
                  setShowMoveToCroModal(true);
                  return;
                }
                if (a.action === 'open_edit_details_modal') {
                  openEditDetailsModal();
                  return;
                }
                if (a.action === 'unassign_bdo_action') {
                  handleUnassignBdo();
                  return;
                }
                if (a.action === 'open_cancel_modal') {
                  setCancelReason('');
                  setShowCancelModal(true);
                  return;
                }
                if (a.action === 'open_approve_cancel_modal') {
                  setApproveCancelNote('');
                  setShowApproveCancelModal(true);
                  return;
                }
                if (a.action === 'open_reinstate_modal') {
                  setReinstateReason('');
                  setReinstateTargetStatus(previousStatusBeforeCancel !== 'Cancelled' ? previousStatusBeforeCancel : 'Need to Assign');
                  setShowReinstateModal(true);
                  return;
                }
                if (a.action === 'open_revive_modal') {
                  setReviveReason('');
                  setReviveTargetStatus(previousStatusBeforeCancel !== 'Cancelled' ? previousStatusBeforeCancel : 'Need to Assign');
                  setShowReviveModal(true);
                  return;
                }
                if (a.confirm && !window.confirm(a.confirm)) return;
                performAction(a.action);
              }}
            >
              {a.label}
            </button>
          ))}
        </div>
      )}

      {/* Universal Quick Action Strip (Payment Requests, Issue Flagging, Client Pay Date, Phone Sell) */}
      {!isCancelled && !isIssueInteractionLocked && (!isClosed || isRdClosedOverride) && (
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: 'var(--space-md)' }}>
          {!isBdoInPreservation && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              style={{ borderColor: 'rgba(59, 130, 246, 0.4)', color: '#60a5fa', display: 'flex', alignItems: 'center', gap: '5px' }}
              onClick={() => {
                setPaymentPayeeName(wo.vendor_name || '');
                setShowPaymentModal(true);
              }}
              title="Request advance, partial, or final payment from Account & Compliance"
            >
              💳 Request Payment
            </button>
          )}

          {/* Child Work Order Option (Residential Development) */}
          {wo.department === 'RESIDENTIAL_DEVELOPMENT' && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              style={{ borderColor: 'rgba(16, 185, 129, 0.4)', color: '#34d399', display: 'flex', alignItems: 'center', gap: '5px' }}
              onClick={handleOpenChildWoModal}
              title="Create a child work order / supplemental phase"
            >
              👶 + Create Child WO
            </button>
          )}

          {(!wo.department || wo.department === 'PRESERVATION' || isCro || wo.department === 'RESIDENTIAL_DEVELOPMENT') && !isBdoInPreservation && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              style={{ borderColor: 'rgba(56, 189, 248, 0.4)', color: '#38bdf8', display: 'flex', alignItems: 'center', gap: '5px' }}
              onClick={() => setShowPhoneSellModal(true)}
              title="Record phone sell items and receipts"
            >
              📱 Phone Sell
            </button>
          )}

          {canSetPayDate && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              style={{ borderColor: 'rgba(16, 185, 129, 0.4)', color: '#34d399', display: 'flex', alignItems: 'center', gap: '5px' }}
              onClick={() => setShowPayDateModal(true)}
              title="Set or update expected or confirmed client pay date"
            >
              💵 Client Pay Date: {clientPayDate ? `${clientPayDate} (${clientPayDateType})` : 'Set Date'}
            </button>
          )}

          {!isPreservationWo && wo.is_issue !== 1 && (
            <button
              type="button"
              className="btn btn-sm"
              style={{
                background: 'rgba(239, 68, 68, 0.15)',
                border: '1px solid rgba(239, 68, 68, 0.4)',
                color: 'var(--text-red-soft)',
                display: 'flex',
                alignItems: 'center',
                gap: '5px'
              }}
              onClick={() => setShowGeneralIssueModal(true)}
              title="Flag this project as having an issue with reason"
            >
              ⚠️ Flag Issue
            </button>
          )}
        </div>
      )}

      {/* RTV Warning */}
      {wo.status === 'RTV' && wo.rtv_at && (
        <div style={{
          background: 'var(--warning-bg)',
          border: '1px solid rgba(245, 158, 11, 0.3)',
          borderRadius: 'var(--radius-md)',
          padding: 'var(--space-md)',
          marginBottom: 'var(--space-xl)',
          color: 'var(--warning)',
          fontSize: '13px',
          fontWeight: 500,
        }}>
          ⚠️ This WO is in RTV status since {formatDateTime(wo.rtv_at)}. It will automatically escalate to an Issue after 48 hours.
        </div>
      )}

      {/* Pending Cancellation Request Banner */}
      {hasPendingCancellation && wo.pending_cancellation && (
        <div style={{
          background: 'rgba(239, 68, 68, 0.08)',
          border: '1px solid rgba(239, 68, 68, 0.3)',
          borderRadius: 'var(--radius-md)',
          padding: 'var(--space-md)',
          marginBottom: 'var(--space-xl)',
          fontSize: '13px',
        }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px' }}>
            <span style={{ fontSize: '18px' }}>🚫</span>
            <div style={{ flex: 1 }}>
              <div style={{ fontWeight: 700, color: 'var(--error)', marginBottom: '4px' }}>
                Cancellation Request Pending Approval
              </div>
              <div style={{ color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                <strong>{wo.pending_cancellation.requested_by_name}</strong> ({wo.pending_cancellation.requested_by_role}) has requested cancellation of this work order.
                {' '}<strong>Reason:</strong> "{wo.pending_cancellation.reason}"
              </div>
              <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px' }}>
                Submitted: {formatUtcMinus5DateTime(wo.pending_cancellation.created_at, { shortTz: true })} · Awaiting approval from HOD, Manager, or BDO Manager
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="detail-grid">
        {/* Main Content */}
        <div>
          {/* Preservation Financials & Bids Card */}
          {(!wo.department || wo.department === 'PRESERVATION') && (
            <div className="card" style={{ marginBottom: 'var(--space-xl)', overflow: 'hidden' }}>
              <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border-secondary)', flexWrap: 'wrap', gap: '8px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <span style={{ fontSize: '20px' }}>💰</span>
                  <div>
                    <h3 className="card-title" style={{ margin: 0, fontSize: '15px' }}>Preservation Financials & Bids</h3>
                    <p style={{ margin: '2px 0 0', fontSize: '12px', color: 'var(--text-muted)' }}>
                      Approval Amount by CRO/BDO/Managers · Contractor Payment, Client Invoice, & Bids filled by BDO
                    </p>
                  </div>
                </div>
                <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                  {canEditApprovalAmount && (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={openApprovalModal}
                      style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
                      title="Edit Approval Amount & Work Type"
                    >
                      📝 Approval Amount
                    </button>
                  )}
                  {canEditBdoFinancials && (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={openFinancialsModal}
                      style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
                      title={isRdWo ? "Edit Contractor Payment" : "Edit Contractor Payment, Client Invoice Amount, Bid Count, Bid Amount"}
                    >
                      ✏️ Edit {isRdWo ? 'Contractor Payment' : 'BDO Financials'}
                    </button>
                  )}
                  {!canEditApprovalAmount && !canEditBdoFinancials && (
                    <span style={{ fontSize: '11px', color: 'var(--text-muted)', fontStyle: 'italic' }}>
                      🔒 Read-Only
                    </span>
                  )}
                </div>
              </div>
              <div style={{ padding: '16px 20px', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '14px', background: 'var(--bg-secondary)' }}>
                {/* Approval Amount */}
                <div style={{ background: 'var(--bg-primary)', padding: '12px 14px', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-primary)' }}>
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600, letterSpacing: '0.04em', marginBottom: '4px' }}>
                    Approval Amount
                  </div>
                  <div style={{ fontSize: '18px', fontWeight: 700, color: wo.invoice_amount != null ? '#38bdf8' : 'var(--text-muted)' }}>
                    {wo.invoice_amount != null
                      ? `$${Number(wo.invoice_amount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                      : '—'}
                  </div>
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>Amount received with WO</div>
                </div>

                {/* Discounted Approval Amount (Preservation only, shown when LLC has discount) */}
                {isPreservationWo && wo.llc_discount_rate != null && wo.invoice_amount != null && (
                  <div style={{ background: 'var(--bg-primary)', padding: '12px 14px', borderRadius: 'var(--radius-md)', border: '1px solid rgba(167, 139, 250, 0.4)' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '4px' }}>
                      <span style={{ fontSize: '11px', color: 'var(--text-violet-soft)', textTransform: 'uppercase', fontWeight: 600, letterSpacing: '0.04em' }}>
                        Discounted Approval
                      </span>
                      <span style={{ fontSize: '10px', color: 'var(--text-violet)', background: 'rgba(167, 139, 250, 0.15)', padding: '1px 5px', borderRadius: '4px', fontWeight: 600 }}>
                        -{wo.llc_discount_rate}%{wo.client_name ? ` (${wo.client_name})` : ''}
                      </span>
                    </div>
                    <div style={{ fontSize: '18px', fontWeight: 700, color: '#a78bfa' }}>
                      ${Number(wo.discounted_approval_amount ?? (Number(wo.invoice_amount) * (1 - Number(wo.llc_discount_rate) / 100))).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </div>
                    <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>
                      After {wo.llc_discount_rate}% {wo.client_name || 'client'} discount on {wo.llc_name || 'LLC'}
                    </div>
                  </div>
                )}

                {/* Contractor Payment */}
                <div style={{ background: 'var(--bg-primary)', padding: '12px 14px', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-primary)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '4px' }}>
                    <span style={{ fontSize: '11px', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600, letterSpacing: '0.04em' }}>
                      Contractor Payment
                    </span>
                    {wo.contractor_payment == null && (
                      <span style={{ fontSize: '10px', color: '#f59e0b', background: 'rgba(245, 158, 11, 0.15)', padding: '1px 5px', borderRadius: '4px', fontWeight: 600 }}>
                        {isRdWo ? 'Optional' : 'Required'}
                      </span>
                    )}
                  </div>
                  <div style={{ fontSize: '18px', fontWeight: 700, color: wo.contractor_payment != null ? '#f59e0b' : 'var(--text-muted)' }}>
                    {wo.contractor_payment != null
                      ? `$${Number(wo.contractor_payment).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                      : '—'}
                  </div>
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>Approved crew payout</div>
                </div>

                {/* Material Cost (Preservation only) */}
                {!isRdWo && (
                  <div style={{ background: 'var(--bg-primary)', padding: '12px 14px', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-primary)' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '4px' }}>
                      <span style={{ fontSize: '11px', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600, letterSpacing: '0.04em' }}>
                        Material Cost
                      </span>
                      {Number(wo.material_cost) > 0 && (
                        <span style={{ fontSize: '10px', color: '#06b6d4', background: 'rgba(6, 182, 212, 0.15)', padding: '1px 5px', borderRadius: '4px', fontWeight: 600 }}>
                          Phone Sells
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: '18px', fontWeight: 700, color: wo.material_cost != null && Number(wo.material_cost) > 0 ? '#06b6d4' : 'var(--text-muted)' }}>
                      {wo.material_cost != null
                        ? `$${Number(wo.material_cost).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                        : '$0.00'}
                    </div>
                    <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>Includes Phone Sell amounts</div>
                  </div>
                )}

                {/* Total Expense (Preservation only) */}
                {!isRdWo && (
                  <div style={{ background: 'var(--bg-primary)', padding: '12px 14px', borderRadius: 'var(--radius-md)', border: '1px solid rgba(245, 158, 11, 0.35)' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '4px' }}>
                      <span style={{ fontSize: '11px', color: '#fbbf24', textTransform: 'uppercase', fontWeight: 700, letterSpacing: '0.04em' }}>
                        Total Expense
                      </span>
                    </div>
                    <div style={{ fontSize: '18px', fontWeight: 700, color: '#f59e0b' }}>
                      ${((Number(wo.contractor_payment) || 0) + (Number(wo.material_cost) || 0)).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </div>
                    <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>Contractor + Material Cost</div>
                  </div>
                )}

                {/* Client Invoice Amount (After Discount) (Preservation only) */}
                {!isRdWo && (
                  <div style={{ background: 'var(--bg-primary)', padding: '12px 14px', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-primary)' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '4px' }}>
                      <span style={{ fontSize: '11px', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600, letterSpacing: '0.04em' }}>
                        Client Invoice (After Disc.)
                      </span>
                      {wo.client_invoice_amount == null && (
                        <span style={{ fontSize: '10px', color: '#f59e0b', background: 'rgba(245, 158, 11, 0.15)', padding: '1px 5px', borderRadius: '4px', fontWeight: 600 }}>
                          Required
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: '18px', fontWeight: 700, color: wo.client_invoice_amount != null ? 'var(--success)' : 'var(--text-muted)' }}>
                      {wo.client_invoice_amount != null
                        ? `$${Number(wo.client_invoice_amount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                        : '—'}
                    </div>
                    <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>Final amount invoiced</div>
                  </div>
                )}

                {/* Bid Count (Preservation only) */}
                {!isRdWo && (
                  <div style={{ background: 'var(--bg-primary)', padding: '12px 14px', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-primary)' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '4px' }}>
                      <span style={{ fontSize: '11px', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600, letterSpacing: '0.04em' }}>
                        Bid Count
                      </span>
                      {wo.bid_count == null && (
                        <span style={{ fontSize: '10px', color: '#f59e0b', background: 'rgba(245, 158, 11, 0.15)', padding: '1px 5px', borderRadius: '4px', fontWeight: 600 }}>
                          Required
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: '18px', fontWeight: 700, color: wo.bid_count != null ? 'var(--text-primary)' : 'var(--text-muted)' }}>
                      {wo.bid_count != null ? wo.bid_count : '—'}
                    </div>
                    <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>Submitted bids on property</div>
                  </div>
                )}

                {/* Bid Amount (Preservation only) */}
                {!isRdWo && (
                  <div style={{ background: 'var(--bg-primary)', padding: '12px 14px', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-primary)' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '4px' }}>
                      <span style={{ fontSize: '11px', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600, letterSpacing: '0.04em' }}>
                        Bid Amount
                      </span>
                      {wo.bid_amount == null && (
                        <span style={{ fontSize: '10px', color: '#f59e0b', background: 'rgba(245, 158, 11, 0.15)', padding: '1px 5px', borderRadius: '4px', fontWeight: 600 }}>
                          Required
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: '18px', fontWeight: 700, color: wo.bid_amount != null ? '#a855f7' : 'var(--text-muted)' }}>
                      {wo.bid_amount != null
                        ? `$${Number(wo.bid_amount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                        : '—'}
                    </div>
                    <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>Total estimated bid value</div>
                  </div>
                )}
              </div>

              {/* Profit Margin Insight bar (Preservation only) */}
              {(!isRdWo && wo.client_invoice_amount != null) && (
                <div style={{
                  padding: '10px 20px',
                  background: 'rgba(16, 185, 129, 0.08)',
                  borderTop: '1px solid var(--border-secondary)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  fontSize: '12px',
                  color: 'var(--text-secondary)'
                }}>
                  {(() => {
                    const totalExp = (Number(wo.contractor_payment) || 0) + (Number(wo.material_cost) || 0);
                    const grossProfit = Number(wo.client_invoice_amount) - totalExp;
                    const marginPct = Number(wo.client_invoice_amount) > 0 ? ((grossProfit / Number(wo.client_invoice_amount)) * 100).toFixed(1) : '0';
                    return (
                      <>
                        <span>
                          📊 <strong>Gross Profit (Client Invoice After Discount − Total Expense):</strong> ${grossProfit.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </span>
                        <span>
                          {Number(wo.client_invoice_amount) > 0 ? `${marginPct}% margin` : ''}
                        </span>
                      </>
                    );
                  })()}
                </div>
              )}
            </div>
          )}

          {/* Payment Requests to Account & Compliance Card (All Departments - Hidden for BDO in Preservation) */}
          {!isBdoInPreservation && (
            <div className="card" style={{ marginBottom: 'var(--space-xl)', overflow: 'hidden' }}>
            <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border-secondary)', flexWrap: 'wrap', gap: '8px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <span style={{ fontSize: '20px' }}>💳</span>
                <div>
                  <h3 className="card-title" style={{ margin: 0, fontSize: '15px' }}>Payment Requests & Disbursals</h3>
                  <p style={{ margin: '2px 0 0', fontSize: '12px', color: 'var(--text-muted)' }}>
                    Advance, Partial & Final payments requested from Account & Compliance team
                  </p>
                </div>
              </div>
              <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                <Link
                  href="/payments"
                  className="btn btn-secondary btn-sm"
                  style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
                  title="Open centralized Payment Requests & Disbursal Queue"
                >
                  💳 Open Payment Queue ↗
                </Link>
                {!isClosed && !isIssueInteractionLocked && (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => {
                      setPaymentPayeeName(wo.vendor_name || '');
                      setShowPaymentModal(true);
                    }}
                    style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
                  >
                    + New Payment Request
                  </button>
                )}
              </div>
            </div>

            {(!wo.payment_requests || wo.payment_requests.length === 0) ? (
              <div style={{ padding: '20px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '13px' }}>
                No payment requests recorded yet. Click &quot;+ New Payment Request&quot; to queue advance, partial, or final payment.
              </div>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table className="table" style={{ margin: 0, width: '100%', fontSize: '12px' }}>
                  <thead>
                    <tr style={{ background: 'var(--bg-secondary)', borderBottom: '1px solid var(--border-secondary)' }}>
                      <SortableTh label="Category" columnKey="category" sortKey={paymentSort.sortKey} sortDirection={paymentSort.sortDirection} onSort={paymentSort.handleSort} style={{ padding: '8px 12px' }} />
                      <SortableTh label="Amount" columnKey="amount" sortKey={paymentSort.sortKey} sortDirection={paymentSort.sortDirection} onSort={paymentSort.handleSort} style={{ padding: '8px 12px' }} />
                      <SortableTh label="Payee & Method" columnKey="payee" sortKey={paymentSort.sortKey} sortDirection={paymentSort.sortDirection} onSort={paymentSort.handleSort} style={{ padding: '8px 12px' }} />
                      <SortableTh label="Status" columnKey="status" sortKey={paymentSort.sortKey} sortDirection={paymentSort.sortDirection} onSort={paymentSort.handleSort} style={{ padding: '8px 12px' }} />
                      <SortableTh label="Requested" columnKey="created_at" sortKey={paymentSort.sortKey} sortDirection={paymentSort.sortDirection} onSort={paymentSort.handleSort} style={{ padding: '8px 12px' }} />
                      <SortableTh label="Notes" columnKey="notes" sortKey={paymentSort.sortKey} sortDirection={paymentSort.sortDirection} onSort={paymentSort.handleSort} style={{ padding: '8px 12px' }} />
                      {(isAccounts || isHodOrManager) && <th style={{ padding: '8px 12px', textAlign: 'right' }}>Actions</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {paymentSort.sortedItems.map((p: any) => (
                      <tr key={p.id} style={{ borderBottom: '1px solid var(--border-primary)' }}>
                        <td style={{ padding: '8px 12px' }}>
                          <span style={{
                            fontSize: '11px',
                            fontWeight: 700,
                            padding: '2px 8px',
                            borderRadius: '10px',
                            background: p.category === 'Advance payment'
                              ? 'rgba(59, 130, 246, 0.15)'
                              : p.category === 'Partial payment'
                              ? 'rgba(245, 158, 11, 0.15)'
                              : 'rgba(16, 185, 129, 0.15)',
                            color: p.category === 'Advance payment'
                              ? '#60a5fa'
                              : p.category === 'Partial payment'
                              ? '#fbbf24'
                              : '#34d399',
                            border: `1px solid ${p.category === 'Advance payment' ? 'rgba(59, 130, 246, 0.3)' : p.category === 'Partial payment' ? 'rgba(245, 158, 11, 0.3)' : 'rgba(16, 185, 129, 0.3)'}`
                          }}>
                            {p.category}
                          </span>
                        </td>
                        <td style={{ padding: '8px 12px', fontWeight: 700, color: 'var(--text-primary)' }}>
                          ${Number(p.amount).toFixed(2)}
                        </td>
                        <td style={{ padding: '8px 12px' }}>
                          <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{p.payee_name}</div>
                          <div style={{ fontSize: '11px', color: 'var(--text-tertiary)' }}>
                            {p.payment_method} {p.payment_details ? `· ${p.payment_details}` : ''}
                          </div>
                        </td>
                        <td style={{ padding: '8px 12px' }}>
                          <span style={{
                            fontSize: '10px',
                            fontWeight: 700,
                            padding: '2px 6px',
                            borderRadius: '4px',
                            background: p.status === 'PAID'
                              ? 'rgba(16, 185, 129, 0.2)'
                              : p.status === 'APPROVED'
                              ? 'rgba(59, 130, 246, 0.2)'
                              : p.status === 'REJECTED'
                              ? 'rgba(239, 68, 68, 0.2)'
                              : 'rgba(245, 158, 11, 0.2)',
                            color: p.status === 'PAID'
                              ? '#10b981'
                              : p.status === 'APPROVED'
                              ? '#60a5fa'
                              : p.status === 'REJECTED'
                              ? '#f87171'
                              : '#fbbf24',
                          }}>
                            {p.status}
                          </span>
                        </td>
                        <td style={{ padding: '8px 12px', color: 'var(--text-secondary)' }}>
                          <div>{p.requested_by_name || 'Staff'}</div>
                          <div style={{ fontSize: '10px', color: 'var(--text-tertiary)' }}>{formatDate(p.created_at)}</div>
                        </td>
                        <td style={{ padding: '8px 12px', color: 'var(--text-secondary)', maxWidth: '200px' }}>
                          {p.notes || '—'}
                          {p.accounting_notes && (
                            <div style={{ fontSize: '10px', color: '#60a5fa', marginTop: '2px' }}>
                              Accts: {p.accounting_notes}
                            </div>
                          )}
                        </td>
                        {(isAccounts || isHodOrManager) && (
                          <td style={{ padding: '8px 12px', textAlign: 'right' }}>
                            <div style={{ display: 'inline-flex', gap: '4px' }}>
                              {p.status === 'QUEUED' || p.status === 'PROCESSED' ? (
                                <>
                                  <button
                                    type="button"
                                    className="btn btn-ghost btn-sm"
                                    style={{ fontSize: '10px', color: '#60a5fa', padding: '2px 6px' }}
                                    onClick={() => handleUpdatePaymentStatus(p.id, 'APPROVED')}
                                    disabled={submitting}
                                  >
                                    Approve
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-ghost btn-sm"
                                    style={{ fontSize: '10px', color: '#10b981', padding: '2px 6px' }}
                                    onClick={() => handleUpdatePaymentStatus(p.id, 'PAID')}
                                    disabled={submitting}
                                  >
                                    Mark Paid
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-ghost btn-sm"
                                    style={{ fontSize: '10px', color: '#f87171', padding: '2px 6px' }}
                                    onClick={() => handleUpdatePaymentStatus(p.id, 'REJECTED')}
                                    disabled={submitting}
                                  >
                                    Reject
                                  </button>
                                </>
                              ) : p.status === 'APPROVED' ? (
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-sm"
                                  style={{ fontSize: '10px', color: '#10b981', padding: '2px 6px' }}
                                  onClick={() => handleUpdatePaymentStatus(p.id, 'PAID')}
                                  disabled={submitting}
                                >
                                  Mark Paid
                                </button>
                              ) : null}
                            </div>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
          )}

          {/* Residential Project Hierarchy & Child Work Orders Card */}
          {wo.department === 'RESIDENTIAL_DEVELOPMENT' && (!wo.parent_wo_id || (wo.child_work_orders && wo.child_work_orders.length > 0)) && (
            <div className="card" style={{ marginBottom: 'var(--space-xl)', overflow: 'hidden' }}>
              <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border-secondary)', flexWrap: 'wrap', gap: '8px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <span style={{ fontSize: '20px' }}>👶</span>
                  <div>
                    <h3 className="card-title" style={{ margin: 0, fontSize: '15px' }}>
                      Child Work Orders & Supplemental Scopes ({wo.child_work_orders?.length || 0})
                    </h3>
                    <p style={{ margin: '2px 0 0', fontSize: '12px', color: 'var(--text-muted)' }}>
                      Sub-tasks, trades, and phased execution linked under Master Project #{wo.wo_number}
                    </p>
                  </div>
                </div>
                {!isClosed && (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={handleOpenChildWoModal}
                    style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
                  >
                    + Create Child WO
                  </button>
                )}
              </div>

              {/* Financial Rollup */}
              {wo.project_financials && (
                <div style={{
                  padding: '14px 16px',
                  background: 'var(--bg-secondary)',
                  borderBottom: '1px solid var(--border-primary)',
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))',
                  gap: '12px'
                }}>
                  <div>
                    <span style={{ fontSize: '10px', textTransform: 'uppercase', color: 'var(--text-muted)', fontWeight: 700 }}>Project Budget</span>
                    <div style={{ fontSize: '16px', fontWeight: 800, color: '#38bdf8', marginTop: '2px' }}>
                      ${Number(wo.project_financials.total_approved_amount || 0).toFixed(2)}
                    </div>
                  </div>
                  <div>
                    <span style={{ fontSize: '10px', textTransform: 'uppercase', color: 'var(--text-muted)', fontWeight: 700 }}>Total Invoiced</span>
                    <div style={{ fontSize: '16px', fontWeight: 800, color: '#10b981', marginTop: '2px' }}>
                      ${Number(wo.project_financials.total_client_invoice || 0).toFixed(2)}
                    </div>
                  </div>
                  <div>
                    <span style={{ fontSize: '10px', textTransform: 'uppercase', color: 'var(--text-muted)', fontWeight: 700 }}>Contractor Pay</span>
                    <div style={{ fontSize: '16px', fontWeight: 800, color: '#f59e0b', marginTop: '2px' }}>
                      ${Number(wo.project_financials.total_contractor_payment || 0).toFixed(2)}
                    </div>
                  </div>
                  <div>
                    <span style={{ fontSize: '10px', textTransform: 'uppercase', color: 'var(--text-muted)', fontWeight: 700 }}>Phone Sells</span>
                    <div style={{ fontSize: '16px', fontWeight: 800, color: '#a78bfa', marginTop: '2px' }}>
                      ${Number(wo.project_financials.total_phone_sells || 0).toFixed(2)}
                    </div>
                  </div>
                  <div>
                    <span style={{ fontSize: '10px', textTransform: 'uppercase', color: 'var(--text-muted)', fontWeight: 700 }}>Net Margin</span>
                    <div style={{
                      fontSize: '16px',
                      fontWeight: 800,
                      color: wo.project_financials.net_project_margin >= 0 ? '#10b981' : '#f87171',
                      marginTop: '2px'
                    }}>
                      ${Number(wo.project_financials.net_project_margin || 0).toFixed(2)}
                      <span style={{ fontSize: '11px', marginLeft: '4px', opacity: 0.8 }}>
                        ({wo.project_financials.margin_percentage?.toFixed(1) || 0}%)
                      </span>
                    </div>
                  </div>
                  <div>
                    <span style={{ fontSize: '10px', textTransform: 'uppercase', color: 'var(--text-muted)', fontWeight: 700 }}>Completed</span>
                    <div style={{ fontSize: '16px', fontWeight: 800, color: 'var(--text-primary)', marginTop: '2px' }}>
                      {wo.project_financials.completed_children || 0} / {wo.child_work_orders?.length || 0}
                    </div>
                  </div>
                </div>
              )}

              {/* Child Work Orders List */}
              {(!wo.child_work_orders || wo.child_work_orders.length === 0) ? (
                <div style={{ padding: '20px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '13px' }}>
                  No child work orders created yet for this project. Click "+ Create Child WO" above to branch off sub-scopes or trades.
                </div>
              ) : (
                <div style={{ padding: '12px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {wo.child_work_orders.map((child: any) => (
                    <div
                      key={child.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '10px 14px',
                        background: 'var(--bg-secondary)',
                        borderRadius: '6px',
                        border: '1px solid var(--border-primary)',
                        fontSize: '12px',
                        flexWrap: 'wrap',
                        gap: '10px'
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                        <span style={{ fontWeight: 800, color: '#38bdf8', fontSize: '13px' }}>
                          {child.wo_number}
                        </span>
                        <span style={{
                          padding: '2px 8px',
                          borderRadius: '4px',
                          fontSize: '11px',
                          fontWeight: 700,
                          background: child.rd_stage === 'Closed' ? 'rgba(16, 185, 129, 0.2)' : 'rgba(56, 189, 248, 0.15)',
                          color: child.rd_stage === 'Closed' ? '#10b981' : '#38bdf8'
                        }}>
                          {child.rd_stage || child.status}
                        </span>
                        <strong style={{ color: 'var(--text-primary)' }}>
                          {child.child_scope || child.work_type || 'Supplemental Scope'}
                        </strong>
                        <span style={{ color: 'var(--text-muted)' }}>
                          Contractor: {child.contractor_names || child.vendor_name || 'Not Assigned'}
                        </span>
                        {child.invoice_amount ? (
                          <span style={{ color: '#10b981', fontWeight: 600 }}>
                            Budget: ${Number(child.invoice_amount).toFixed(2)}
                          </span>
                        ) : null}
                      </div>

                      <Link
                        href={`/work-orders/${child.id}`}
                        className="btn btn-secondary btn-sm"
                        style={{ fontSize: '11px', textDecoration: 'none' }}
                      >
                        Open Child WO ➔
                      </Link>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Phone Sell Records Card */}
          {((wo.phone_sells && wo.phone_sells.length > 0) || !wo.department || wo.department === 'PRESERVATION' || isCro || wo.department === 'RESIDENTIAL_DEVELOPMENT') && (
            <div className="card" style={{ marginBottom: 'var(--space-xl)', overflow: 'hidden' }}>
              <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border-secondary)', flexWrap: 'wrap', gap: '8px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <span style={{ fontSize: '20px' }}>📱</span>
                  <div>
                    <h3 className="card-title" style={{ margin: 0, fontSize: '15px' }}>Phone Sell Records</h3>
                    <p style={{ margin: '2px 0 0', fontSize: '12px', color: 'var(--text-muted)' }}>
                      Materials and items sold over the phone with receipt references and uploaded files
                    </p>
                  </div>
                </div>
                {!isClosed && !isBdoInPreservation && !isIssueInteractionLocked && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setShowPhoneSellModal(true)}
                    style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
                  >
                    + Record Phone Sell
                  </button>
                )}
              </div>

              {(!wo.phone_sells || wo.phone_sells.length === 0) ? (
                <div style={{ padding: '16px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '12px' }}>
                  No phone sell items recorded for this work order.
                </div>
              ) : (
                <div style={{ padding: '12px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {wo.phone_sells.map((s: any) => (
                    <div
                      key={s.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '8px 12px',
                        background: 'var(--bg-secondary)',
                        borderRadius: '6px',
                        border: '1px solid var(--border-primary)',
                        fontSize: '12px'
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <span style={{
                          fontWeight: 700,
                          color: '#10b981',
                          marginRight: '4px',
                          fontSize: '11px',
                          padding: '2px 6px',
                          borderRadius: '4px',
                          background: 'rgba(16, 185, 129, 0.15)'
                        }}>
                          SELL
                        </span>
                        <strong style={{ color: 'var(--text-primary)' }}>{s.item_description || s.item_name}</strong>
                        <span style={{ color: '#10b981', marginLeft: '6px', fontWeight: 600 }}>
                          ${Number(s.amount).toFixed(2)}
                        </span>
                        {(s.receipt_reference || s.receipt_number) && (
                          <span style={{ color: '#60a5fa', marginLeft: '6px', fontSize: '11px' }}>
                            (Receipt: {s.receipt_reference || s.receipt_number})
                          </span>
                        )}
                        {s.receipt_url && (
                          <a
                            href={s.receipt_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            style={{
                              marginLeft: '6px',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                              padding: '2px 8px',
                              borderRadius: '4px',
                              background: 'rgba(99, 102, 241, 0.15)',
                              color: 'var(--text-indigo)',
                              textDecoration: 'none',
                              fontSize: '11px',
                              border: '1px solid rgba(99, 102, 241, 0.35)'
                            }}
                          >
                            📄 View Receipt
                          </a>
                        )}
                        {s.notes && (
                          <div style={{ fontSize: '11px', color: 'var(--text-tertiary)', marginTop: '2px', width: '100%' }}>
                            {s.notes} · By {s.cro_name || s.created_by_name || 'CRO'} on {formatDate(s.created_at)}
                          </div>
                        )}
                      </div>
                      {!isClosed && !isBdoInPreservation && !isIssueInteractionLocked && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          style={{ color: '#f87171', padding: '2px 6px' }}
                          onClick={() => handleDeletePhoneSell(s.id)}
                        >
                          ✕
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Details Card */}
          <div className="card" style={{ marginBottom: 'var(--space-xl)' }}>
            <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 className="card-title">Work Order Details</h3>
              {canEditAllDetails && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={openEditDetailsModal}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '12px', padding: '4px 10px' }}
                  title="Edit All Work Order Details"
                >
                  ✏️ Edit Details
                </button>
              )}
            </div>
            <div className="info-grid">
              {/* Primary Current Status Row */}
              <div
                className="info-item"
                style={{
                  gridColumn: 'span 2',
                  background: 'rgba(59, 130, 246, 0.05)',
                  padding: '12px 16px',
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--border-secondary)',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '10px'
                }}
              >
                <div>
                  <span className="label" style={{ fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '4px', display: 'block', fontSize: '12px' }}>
                    Current Status
                  </span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <span className="status-badge" data-status={wo.status} style={{ fontSize: '13.5px', padding: '4px 14px', fontWeight: 700 }}>
                      {wo.status}
                    </span>
                    {wo.in_field_submitted === 1 && !isRdWo && (
                      <span className="badge-in-field-submitted" style={{ fontSize: '11px' }}>
                        📍 In-Field Submitted
                      </span>
                    )}
                    {isPreservationWo && wo.status === 'Issue' ? (
                      <span className="tag" style={{ background: 'var(--error-bg)', color: isCroIssue ? '#ef4444' : isBdoIssue ? '#f59e0b' : 'var(--text-secondary)', fontSize: '11px', fontWeight: 700 }}>
                        {isCroIssue
                          ? '🚨 CRO Issue'
                          : wo.issue_type === 'BDO'
                            ? '⚠️ BDO Issue'
                            : wo.issue_type === 'Client'
                              ? '⚠️ Client Issue'
                              : '⚠️ Type Not Specified'}
                      </span>
                    ) : wo.issue_type ? (
                      <span className="tag" style={{ background: 'var(--error-bg)', color: 'var(--error)', fontSize: '11px' }}>
                        ⚠️ {wo.issue_type} Issue
                      </span>
                    ) : null}
                  </div>
                </div>
                {(actions.some(a => a.action === 'open_status_modal') || canEditAllDetails) && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      setTargetStatus('');
                      setStatusComment('');
                      setShowStatusModal(true);
                    }}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '12px', padding: '5px 12px' }}
                    title="Change Work Order Status"
                  >
                    🔄 Change Status
                  </button>
                )}
              </div>

              <div className="info-item">
                <span className="label">WO Number</span>
                <span className="value" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span>{wo.wo_number}</span>
                  {canEditAllDetails && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={openEditDetailsModal}
                      style={{ padding: '2px 8px', fontSize: '11px' }}
                      title="Edit WO Number"
                    >
                      ✏️ Edit
                    </button>
                  )}
                </span>
              </div>
              <div className="info-item" style={{ gridColumn: 'span 2' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span className="label">Client & Representative Info</span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    {canManageClientReps && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => {
                          setRepName('');
                          setRepTitle('');
                          setRepEmail('');
                          setRepPhone('');
                          setRepNotes('');
                          setRepError('');
                          setShowAddRepModal(true);
                        }}
                        style={{ padding: '1px 8px', fontSize: '11px', color: 'var(--accent-primary)' }}
                        title="Add Client Representative"
                      >
                        + Add Representative
                      </button>
                    )}
                    {canEditAllDetails && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={openEditDetailsModal}
                        style={{ padding: '1px 8px', fontSize: '11px' }}
                        title="Change Client"
                      >
                        ✏️ Change Client
                      </button>
                    )}
                  </div>
                </div>
                <div style={{ marginTop: '3px' }}>
                  <span className="value" style={{ fontWeight: 600 }}>{wo.client_name}</span>
                  {wo.client_representatives && wo.client_representatives.length > 0 ? (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '6px' }}>
                      {wo.client_representatives.map((rep: any) => (
                        <div key={rep.id} style={{
                          background: 'rgba(59, 130, 246, 0.08)',
                          border: '1px solid rgba(59, 130, 246, 0.25)',
                          borderRadius: '6px',
                          padding: '3px 8px',
                          fontSize: '11.5px',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '6px'
                        }}>
                          <span>👤 <strong>{rep.name}</strong></span>
                          {rep.title && <span style={{ color: 'var(--text-muted)' }}>({rep.title})</span>}
                          {rep.phone && <a href={`tel:${rep.phone}`} style={{ color: 'var(--accent-primary)', textDecoration: 'none' }} title={`Phone: ${rep.phone}`}>📞 {rep.phone}</a>}
                          {rep.email && <a href={`mailto:${rep.email}`} style={{ color: 'var(--accent-primary)', textDecoration: 'none' }} title={`Email: ${rep.email}`}>✉️ {rep.email}</a>}
                          {canManageClientReps && (
                            <button
                              type="button"
                              onClick={() => handleDeleteRepresentative(rep.id)}
                              style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--error)', fontSize: '11px', padding: 0, marginLeft: '2px' }}
                              title="Delete representative"
                            >
                              ✕
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>
                      No representatives added. CRO can add contact representatives for this client.
                    </div>
                  )}
                </div>
              </div>
              <div className="info-item">
                <span className="label">LLC</span>
                <span className="value" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span>{wo.llc_name || '—'}</span>
                  {canEditAllDetails && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={openEditDetailsModal}
                      style={{ padding: '2px 8px', fontSize: '11px' }}
                      title="Edit LLC"
                    >
                      ✏️ Edit
                    </button>
                  )}
                </span>
              </div>
              <div className="info-item">
                <span className="label">PPW</span>
                <span className="value" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span>{wo.ppw || '—'}</span>
                  {canEditAllDetails && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={openEditDetailsModal}
                      style={{ padding: '2px 8px', fontSize: '11px' }}
                      title="Edit PPW #"
                    >
                      ✏️ Edit
                    </button>
                  )}
                </span>
              </div>
              <div className="info-item">
                <span className="label">PPW Created Date</span>
                <span className="value" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span>{formatDate(wo.ppw_date)}</span>
                  {canEditAllDetails && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={openEditDetailsModal}
                      style={{ padding: '2px 8px', fontSize: '11px' }}
                      title="Edit PPW Created Date"
                    >
                      ✏️ Edit
                    </button>
                  )}
                </span>
              </div>
              <div className="info-item">
                <span className="label">PPW Job Note</span>
                <span className="value">
                  {wo.ppw_job_note_status === 'Updated' ? (
                    <span className="tag" style={{ background: 'rgba(34, 197, 94, 0.15)', color: '#22c55e', border: '1px solid rgba(34, 197, 94, 0.3)', padding: '2px 8px', borderRadius: '12px' }}>
                      ✅ Updated
                    </span>
                  ) : wo.ppw_job_note_status === 'Not Updated' ? (
                    <span className="tag" style={{ background: 'rgba(245, 158, 11, 0.15)', color: '#f59e0b', border: '1px solid rgba(245, 158, 11, 0.3)', padding: '2px 8px', borderRadius: '12px' }}>
                      ⚠️ Not Updated
                    </span>
                  ) : wo.ppw_job_note_status === 'Cancel/Re-assigned' ? (
                    <span className="tag" style={{ background: 'rgba(239, 68, 68, 0.15)', color: '#ef4444', border: '1px solid rgba(239, 68, 68, 0.3)', padding: '2px 8px', borderRadius: '12px' }}>
                      🚫 Cancel / Re-assigned
                    </span>
                  ) : (
                    '—'
                  )}
                </span>
              </div>
              <div className="info-item">
                <span className="label">Work Type</span>
                <span className="value" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span className="work-type-badge">{wo.work_type || 'Bid Request'}</span>
                  {canEditApprovalAmount && (
                    <button
                      className="btn btn-ghost btn-sm"
                      onClick={openApprovalModal}
                      style={{ padding: '2px 8px', fontSize: '11px' }}
                      title="Edit Work Type & Approval Amount"
                    >
                      ✏️ Edit
                    </button>
                  )}
                </span>
              </div>
              <div className="info-item">
                <span className="label">Approval Amount</span>
                <span className="value" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span style={{ fontWeight: 600, color: wo.invoice_amount != null ? '#38bdf8' : 'inherit' }}>
                    {wo.invoice_amount != null
                      ? `$${Number(wo.invoice_amount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                      : '—'}
                  </span>
                  {canEditApprovalAmount && (
                    <button
                      className="btn btn-ghost btn-sm"
                      onClick={openApprovalModal}
                      style={{ padding: '2px 8px', fontSize: '11px' }}
                      title="Edit Approval Amount"
                    >
                      ✏️ Edit
                    </button>
                  )}
                </span>
              </div>
              {isPreservationWo && wo.llc_discount_rate != null && wo.invoice_amount != null && (
                <div className="info-item">
                  <span className="label">Discounted Approval Amt.</span>
                  <span className="value">
                    <span style={{ fontWeight: 600, color: '#a78bfa' }}>
                      ${Number(wo.discounted_approval_amount ?? (Number(wo.invoice_amount) * (1 - Number(wo.llc_discount_rate) / 100))).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                    <span style={{ fontSize: '11px', color: '#a78bfa', marginLeft: '6px' }}>(-{wo.llc_discount_rate}%{wo.client_name ? ` for ${wo.client_name}` : ''})</span>
                  </span>
                </div>
              )}
              <div className="info-item">
                <span className="label">Contractor Payment</span>
                <span className="value" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span style={{ fontWeight: 600, color: wo.contractor_payment != null ? '#f59e0b' : 'inherit' }}>
                    {wo.contractor_payment != null
                      ? `$${Number(wo.contractor_payment).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                      : '—'}
                  </span>
                  {canEditBdoFinancials && (
                    <button
                      className="btn btn-ghost btn-sm"
                      onClick={openFinancialsModal}
                      style={{ padding: '2px 8px', fontSize: '11px' }}
                      title="Edit Contractor Payment"
                    >
                      ✏️ Edit
                    </button>
                  )}
                </span>
              </div>
              <div className="info-item">
                <span className="label">Client Pay Date</span>
                <span className="value" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span style={{ fontWeight: 600, color: wo.client_pay_date ? '#10b981' : 'inherit' }}>
                    {wo.client_pay_date ? `${formatDate(wo.client_pay_date)} (${wo.client_pay_date_type || 'Expected'})` : '—'}
                  </span>
                  {canSetPayDate && (
                    <button
                      className="btn btn-ghost btn-sm"
                      onClick={() => setShowPayDateModal(true)}
                      style={{ padding: '2px 8px', fontSize: '11px', color: '#10b981' }}
                      title="Update expected or confirmed client pay date"
                    >
                      ✏️ Edit
                    </button>
                  )}
                </span>
              </div>
              {isRdWo && (
                <div className="info-item">
                  <span className="label">Invoiced Amount to Client</span>
                  <span className="value" style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <span style={{ fontWeight: 600, color: (wo.client_invoice_amount ?? wo.invoice_amount) != null ? 'var(--text-emerald)' : 'inherit' }}>
                      {(wo.client_invoice_amount ?? wo.invoice_amount) != null
                        ? `$${Number(wo.client_invoice_amount ?? wo.invoice_amount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                        : '—'}
                    </span>
                    {wo.invoice_amount != null && (wo.client_invoice_amount == null || Number(wo.client_invoice_amount) === Number(wo.invoice_amount)) && (
                      <span style={{ fontSize: '10px', color: 'var(--text-secondary)', background: 'var(--tint-badge-bg)', padding: '1px 6px', borderRadius: '4px', fontWeight: 600 }}>
                        Same as Approval
                      </span>
                    )}
                    {wo.invoice_amount != null && wo.client_invoice_amount != null && Number(wo.client_invoice_amount) !== Number(wo.invoice_amount) && (
                      <span style={{ fontSize: '10px', color: 'var(--text-amber)', background: 'var(--warning-bg)', padding: '1px 6px', borderRadius: '4px', fontWeight: 600 }}>
                        Adjusted
                      </span>
                    )}
                    {canEditAllDetails && (
                      <button
                        className="btn btn-ghost btn-sm"
                        onClick={openEditDetailsModal}
                        style={{ padding: '2px 8px', fontSize: '11px' }}
                        title="Edit Invoiced Amount to Client"
                      >
                        ✏️ Edit
                      </button>
                    )}
                  </span>
                </div>
              )}
              {!isRdWo && (
                <div className="info-item">
                  <span className="label">Client Invoice Amount (After Discount)</span>
                  <span className="value" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span style={{ fontWeight: 600, color: wo.client_invoice_amount != null ? 'var(--success)' : 'inherit' }}>
                      {wo.client_invoice_amount != null
                        ? `$${Number(wo.client_invoice_amount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                        : '—'}
                    </span>
                    {canEditBdoFinancials && (
                      <button
                        className="btn btn-ghost btn-sm"
                        onClick={openFinancialsModal}
                        style={{ padding: '2px 8px', fontSize: '11px' }}
                        title="Edit Client Invoice Amount (After Discount)"
                      >
                        ✏️ Edit
                      </button>
                    )}
                  </span>
                </div>
              )}
              {!isRdWo && (
                <div className="info-item">
                  <span className="label">Bid Count</span>
                  <span className="value" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span style={{ fontWeight: 600, color: wo.bid_count != null ? 'var(--text-primary)' : 'inherit' }}>
                      {wo.bid_count != null ? `${wo.bid_count} ${wo.bid_count === 1 ? 'Bid' : 'Bids'}` : '—'}
                    </span>
                    {canEditBdoFinancials && (
                      <button
                        className="btn btn-ghost btn-sm"
                        onClick={openFinancialsModal}
                        style={{ padding: '2px 8px', fontSize: '11px' }}
                        title="Edit Bid Count"
                      >
                        ✏️ Edit
                      </button>
                    )}
                  </span>
                </div>
              )}
              {!isRdWo && (
                <div className="info-item">
                  <span className="label">Bid Amount</span>
                  <span className="value" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span style={{ fontWeight: 600, color: wo.bid_amount != null ? '#a855f7' : 'inherit' }}>
                      {wo.bid_amount != null
                        ? `$${Number(wo.bid_amount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                        : '—'}
                    </span>
                    {canEditBdoFinancials && (
                      <button
                        className="btn btn-ghost btn-sm"
                        onClick={openFinancialsModal}
                        style={{ padding: '2px 8px', fontSize: '11px' }}
                        title="Edit Bid Amount"
                      >
                        ✏️ Edit
                      </button>
                    )}
                  </span>
                </div>
              )}
              {!isRdWo && (
                <div className="info-item">
                  <span className="label">In-Field Status</span>
                  <span className="value">
                    {wo.in_field_submitted === 1 ? (
                      <span className="badge-in-field-submitted">📍 In-Field Submitted</span>
                    ) : (
                      '—'
                    )}
                  </span>
                </div>
              )}
              <div className="info-item" style={{ gridColumn: 'span 2' }}>
                <span className="label">Property Address</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginTop: '2px' }}>
                  {wo.address && wo.address.toLowerCase().includes('pending verification') ? (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '5px',
                          fontSize: '12px',
                          padding: '4px 10px',
                          borderRadius: '6px',
                          background: 'rgba(234, 179, 8, 0.12)',
                          color: '#eab308',
                          border: '1px solid rgba(234, 179, 8, 0.3)',
                          fontWeight: 500,
                        }}
                      >
                        ⚠️ Address pending verification from MS Teams
                      </span>
                      {canEditAddress && (
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          style={{ fontSize: '11px', padding: '3px 8px' }}
                          onClick={() => {
                            setEditAddressValue('');
                            setShowAddressEditModal(true);
                          }}
                        >
                          📍 Enter Address
                        </button>
                      )}
                    </div>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => setShowAddressModal(true)}
                        className="btn btn-ghost"
                        style={{
                          padding: '3px 6px',
                          color: 'var(--accent-primary-hover)',
                          textDecoration: 'underline',
                          textDecorationColor: 'rgba(59, 130, 246, 0.4)',
                          borderRadius: '6px',
                          cursor: 'pointer',
                          textAlign: 'left',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '6px'
                        }}
                        title="Click to view all work orders done at this address"
                      >
                        <span>🏠</span>
                        <span>{wo.address}</span>
                        <span style={{ fontSize: '11px', opacity: 0.7 }}>🔍</span>
                      </button>

                      {sameAddressCount > 1 && (
                        <button
                          type="button"
                          onClick={() => setShowAddressModal(true)}
                          className="tag"
                          style={{
                            cursor: 'pointer',
                            fontSize: '11px',
                            fontWeight: 600,
                            padding: '3px 8px',
                            borderRadius: '8px',
                            background: 'rgba(168, 85, 247, 0.15)',
                            color: '#c084fc',
                            border: '1px solid rgba(168, 85, 247, 0.35)',
                          }}
                          title="Click to view all work orders done at this address"
                        >
                          ⚡ {sameAddressCount} WOs at this address
                        </button>
                      )}

                      <Link
                        href={`/work-orders?address=${encodeURIComponent(wo.address)}`}
                        className="btn btn-sm btn-ghost"
                        style={{ fontSize: '11px', padding: '3px 8px' }}
                        title="Filter main Work Orders table by this address"
                      >
                        Filter List ↗
                      </Link>

                      {canEditAddress && (
                        <button
                          type="button"
                          className="btn btn-sm btn-secondary"
                          style={{ fontSize: '11px', padding: '3px 8px' }}
                          onClick={() => {
                            setEditAddressValue(wo.address || '');
                            setShowAddressEditModal(true);
                          }}
                          title="Edit Address"
                        >
                          ✏️ Edit
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>
              <div className="info-item">
                <span className="label">Priority</span>
                <span className="value" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span className="priority-badge" data-priority={wo.priority}>{wo.priority}</span>
                  {canChangePriority && (
                    <button
                      className="btn btn-ghost btn-sm"
                      onClick={() => {
                        setSelectedPriority(wo.priority);
                        setShowPriorityModal(true);
                      }}
                      style={{ padding: '2px 8px', fontSize: '11px' }}
                      title="Change Priority"
                    >
                      ✏️ Edit
                    </button>
                  )}
                </span>
              </div>
              <div className="info-item">
                <span className="label">Received Date</span>
                <span className="value">{formatDate(wo.created_date || wo.created_at)}</span>
              </div>
              <div className="info-item">
                <span className="label">RFO Date</span>
                <span className="value" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  {wo.rfo_date ? (
                    <>
                      <span className="tag" style={{ background: 'rgba(34, 197, 94, 0.15)', color: '#22c55e', border: '1px solid rgba(34, 197, 94, 0.3)', padding: '1px 6px', borderRadius: '4px', fontSize: '11px' }}>RFO</span>
                      <span>{formatDate(wo.rfo_date)}</span>
                    </>
                  ) : (
                    <span style={{ color: 'var(--text-muted)', fontSize: '12px', fontStyle: 'italic' }}>
                      Pending CRO RFO
                    </span>
                  )}
                  {canEditAllDetails && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={openEditDetailsModal}
                      style={{ padding: '2px 8px', fontSize: '11px', marginLeft: 'auto' }}
                      title="Edit RFO Date"
                    >
                      ✏️ Edit
                    </button>
                  )}
                </span>
              </div>
              <div className="info-item">
                <span className="label">{wo.ecd_date ? 'ECD Approved Date' : 'Initial Client Due Date'}</span>
                <span className="value" style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  {wo.ecd_date ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <span style={{ fontSize: '10px', fontWeight: 700, background: 'rgba(56, 189, 248, 0.15)', color: '#38bdf8', border: '1px solid rgba(56, 189, 248, 0.3)', padding: '1px 5px', borderRadius: '4px' }}>ECD Approved</span>
                        <span style={{ fontWeight: 600, color: new Date(wo.ecd_date) < new Date() && wo.status !== 'Closed' ? 'var(--error)' : 'inherit' }}>
                          {formatDate(wo.ecd_date)}
                        </span>
                      </div>
                      <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                        Initial Due: {formatDate(wo.initial_due_date || wo.due_date)}
                      </div>
                      {wo.ecd_comment && (
                        <div style={{ fontSize: '10.5px', color: 'var(--text-secondary)', fontStyle: 'italic', maxWidth: '240px' }} title={`Permission: ${wo.ecd_comment}`}>
                          💬 &quot;{wo.ecd_comment}&quot;
                        </div>
                      )}
                    </div>
                  ) : (
                    <span style={{ color: wo.due_date && new Date(wo.due_date) < new Date() && wo.status !== 'Closed' ? 'var(--error)' : 'inherit' }}>
                      {formatDate(wo.initial_due_date || wo.due_date)}
                    </span>
                  )}
                  {canUpdateDueDate && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => {
                        setEcdDate(wo.ecd_date || wo.due_date || '');
                        setEcdComment('');
                        setEcdError('');
                        setShowEcdModal(true);
                      }}
                      style={{ padding: '2px 8px', fontSize: '11px' }}
                      title="Update Due Date (Set ECD Approved Date with mandatory client approval comment)"
                    >
                      ✏️ Edit Due Date
                    </button>
                  )}
                </span>
              </div>
              {wo.department === 'PRESERVATION' && (
                <div className="info-item">
                  <span className="label">Assigned BDO</span>
                  <span className="value" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <BdoBadge name={wo.bdo_name} />
                    {isAdmin(user.role) && wo.assigned_bdo_id && (
                      <button
                        className="btn btn-ghost btn-sm"
                        onClick={handleUnassignBdo}
                        style={{ padding: '2px 8px', fontSize: '11px', color: 'var(--error)' }}
                        title="Unassign BDO and return to Need to Assign"
                      >
                        ✕ Unassign
                      </button>
                    )}
                  </span>
                </div>
              )}
              <div className="info-item">
                <span className="label">Assigned CRO{wo.assigned_cros && wo.assigned_cros.length > 1 ? 's' : ''}</span>
                <span className="value">
                  {wo.assigned_cros && wo.assigned_cros.length > 0 ? (
                    <span style={{ display: 'inline-flex', flexWrap: 'wrap', gap: '6px' }}>
                      {wo.assigned_cros.map(c => (
                        <span key={c.id} style={{
                          background: 'rgba(99, 102, 241, 0.15)',
                          border: '1px solid rgba(99, 102, 241, 0.3)',
                          borderRadius: '4px',
                          padding: '2px 8px',
                          fontSize: '12px',
                          color: 'var(--accent-primary-hover)'
                        }}>
                          👤 {c.name}
                        </span>
                      ))}
                    </span>
                  ) : (
                    wo.cro_name || 'Unassigned'
                  )}
                </span>
              </div>
              <div className="info-item">
                <span className="label">Assigned Team</span>
                <span className="value">
                  {wo.team_name ? (
                    <span style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      background: 'rgba(16, 185, 129, 0.12)',
                      border: '1px solid rgba(16, 185, 129, 0.3)',
                      borderRadius: '4px',
                      padding: '2px 8px',
                      fontSize: '12px',
                      color: 'var(--success)',
                      fontWeight: 600,
                    }}>
                      🛡️ {wo.team_name}
                    </span>
                  ) : (
                    <span style={{ color: 'var(--text-muted)' }}>No Team Assigned</span>
                  )}
                </span>
              </div>
              <div className="info-item">
                <span className="label">Assigned By</span>
                <span className="value">{wo.assigned_by_name || '—'}</span>
              </div>
              <div className="info-item">
                <span className="label">Created</span>
                <span className="value">{formatDate(wo.created_date)}</span>
              </div>
            </div>
          </div>

            {/* Comments Section */}
          <div className="detail-section">
            <h3>Comments ({comments.length})</h3>

            {/* Disabled Comments Banner when Cancelled */}
            {isCancelled && (
              <div style={{
                marginBottom: 'var(--space-lg)',
                padding: '12px 16px',
                background: 'var(--bg-tertiary)',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--border-secondary)',
                color: 'var(--text-muted)',
                fontSize: '13px',
                display: 'flex',
                alignItems: 'center',
                gap: '8px'
              }}>
                <span>🔒</span>
                <span>Comments and actions are disabled because this work order is cancelled.</span>
              </div>
            )}

            {/* Add Comment */}
            {canComment && (
              <div style={{ marginBottom: 'var(--space-lg)', padding: 'var(--space-md)', background: 'var(--bg-tertiary)', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-secondary)' }}>
                {user.role === 'CRO' && (
                  <div style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    fontSize: '12px',
                    color: 'var(--accent-primary)',
                    marginBottom: 'var(--space-sm)',
                    padding: '6px 10px',
                    background: 'var(--accent-primary-light)',
                    borderRadius: 'var(--radius-sm)',
                  }}>
                    <span>ℹ️</span>
                    <span>As a CRO, posting a comment will prompt for PPW Job Note verification.</span>
                  </div>
                )}
                <div style={{ display: 'flex', gap: 'var(--space-sm)', marginBottom: 'var(--space-sm)' }}>
                  <select
                    className="form-select form-input-sm"
                    value={commentType}
                    onChange={e => setCommentType(e.target.value)}
                    style={{ width: 'auto', minWidth: '120px' }}
                  >
                    <option value="general">General</option>
                    <option value="issue">Issue</option>
                    <option value="rtv">RTV</option>
                    <option value="followup">Follow Up</option>
                  </select>
                </div>

                {wo?.llc_name && (
                  <div style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '8px 12px',
                    marginBottom: '10px',
                    borderRadius: 'var(--radius-sm)',
                    background: wo.llc_ppw_automation_enabled ? 'rgba(16, 185, 129, 0.08)' : 'var(--bg-tertiary)',
                    border: `1px solid ${wo.llc_ppw_automation_enabled ? 'rgba(16, 185, 129, 0.25)' : 'var(--border-primary)'}`,
                    fontSize: '12px',
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span>{wo.llc_ppw_automation_enabled ? '⚡' : 'ℹ️'}</span>
                      <span style={{ color: wo.llc_ppw_automation_enabled ? '#10b981' : 'var(--text-muted)' }}>
                        {wo.llc_ppw_automation_enabled ? (
                          <><strong>PPW Job Note Automation: Active.</strong> Comments will automatically push to PPW as Job Notes for <strong>{wo.llc_name}</strong>.</>
                        ) : (
                          <><strong>PPW Job Note Automation:</strong> Inactive for <strong>{wo.llc_name}</strong> (available in LLC Admin settings).</>
                        )}
                      </span>
                    </div>
                    <span style={{
                      fontSize: '10px',
                      fontWeight: 600,
                      padding: '2px 6px',
                      borderRadius: '4px',
                      background: wo.llc_ppw_automation_enabled ? 'rgba(16, 185, 129, 0.2)' : 'var(--bg-primary)',
                      color: wo.llc_ppw_automation_enabled ? '#10b981' : 'var(--text-muted)',
                    }}>
                      {wo.llc_ppw_automation_enabled ? 'AUTO-SYNC ON' : 'STANDALONE'}
                    </span>
                  </div>
                )}

                <textarea
                  className="form-textarea"
                  placeholder={wo?.llc_ppw_automation_enabled ? "Write a comment (will automatically push to PPW Job Notes)..." : (user.role === 'CRO' ? "Write a comment as CRO (PPW Job Note verification will pop up)..." : "Write a comment...")}
                  value={comment}
                  onChange={e => setComment(e.target.value)}
                  rows={3}
                />
                <div style={{ marginTop: 'var(--space-sm)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  {isAdmin(user.role) ? (
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: 'var(--text-secondary)', cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={adminSimulateCro}
                        onChange={e => setAdminSimulateCro(e.target.checked)}
                      />
                      <span>Simulate CRO PPW popup</span>
                    </label>
                  ) : <div />}
                  <button className="btn btn-primary btn-sm" onClick={handleCommentSubmitClick} disabled={submitting || !comment.trim()}>
                    {submitting ? 'Posting...' : 'Post Comment'}
                  </button>
                </div>
              </div>
            )}

            {comments.length === 0 ? (
              <div className="empty-state" style={{ padding: 'var(--space-lg)' }}>
                <p>No comments yet</p>
              </div>
            ) : (
              <div className="comment-list">
                {comments.map(c => (
                  <div key={c.id} className="comment-item">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-xs)', flexWrap: 'wrap', marginBottom: '6px' }}>
                      {c.type !== 'general' && (
                        <span className="comment-type" data-type={c.type}>{c.type}</span>
                      )}
                      {c.ppw_job_note_status && (
                        <span
                          className="tag"
                          style={{
                            background: c.ppw_job_note_status === 'Updated' ? 'rgba(34, 197, 94, 0.15)' : c.ppw_job_note_status === 'Cancel/Re-assigned' ? 'rgba(239, 68, 68, 0.15)' : 'rgba(245, 158, 11, 0.15)',
                            color: c.ppw_job_note_status === 'Updated' ? '#22c55e' : c.ppw_job_note_status === 'Cancel/Re-assigned' ? '#ef4444' : '#f59e0b',
                            border: `1px solid ${c.ppw_job_note_status === 'Updated' ? 'rgba(34, 197, 94, 0.3)' : c.ppw_job_note_status === 'Cancel/Re-assigned' ? 'rgba(239, 68, 68, 0.3)' : 'rgba(245, 158, 11, 0.3)'}`,
                            fontSize: '11px',
                            padding: '2px 8px',
                            borderRadius: '12px',
                            fontWeight: 600,
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                          }}
                        >
                          {c.ppw_job_note_status === 'Updated' ? '✓ PPW Job Note: Updated' : c.ppw_job_note_status === 'Cancel/Re-assigned' ? '🚫 PPW: Cancel / Re-assigned' : '⚠️ PPW Job Note: Not Updated'}
                        </span>
                      )}
                      {(c.ppw_sync_status === 'queued' || c.ppw_sync_status === 'pending') && (
                        <span
                          className="ppw-sync-badge ppw-sync-queued"
                          title="Comment saved. Queued for automated PPW Job Note push (processed every 30s)."
                        >
                          ⏳ PPW Queued
                        </span>
                      )}
                      {c.ppw_sync_status === 'syncing' && (
                        <span
                          className="ppw-sync-badge ppw-sync-syncing"
                          title="Currently pushing Job Note to PPW..."
                        >
                          🔄 PPW Syncing...
                        </span>
                      )}
                      {c.ppw_sync_status === 'synced' && (
                        <span
                          className="ppw-sync-badge ppw-sync-synced"
                          title={`Successfully pushed to PPW Automation at ${c.ppw_sync_at || 'posting'}`}
                        >
                          ⚡ PPW Synced
                        </span>
                      )}
                      {(c.ppw_sync_status === 'failed' || c.ppw_sync_status === 'error') && (
                        <span
                          className="ppw-sync-badge ppw-sync-failed"
                          title={`PPW automation push failed: ${c.ppw_sync_response || 'Error'}`}
                        >
                          ⚠️ PPW Push Failed
                          <button
                            type="button"
                            style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', textDecoration: 'underline', padding: '0 2px', fontSize: '11px', fontWeight: 700 }}
                            onClick={async (e) => {
                              e.stopPropagation();
                              try {
                                const res = await fetch(`/api/work-orders/${id}/comments/retry-ppw`, {
                                  method: 'POST',
                                  headers: { 'Content-Type': 'application/json' },
                                  body: JSON.stringify({ commentId: c.id }),
                                });
                                const d = await res.json();
                                if (d.success) {
                                  showToast('success', 'Comment queued for PPW sync!');
                                  fetchWo();
                                } else {
                                  showToast('error', d.error || 'Retry failed');
                                }
                              } catch {
                                showToast('error', 'Network error retrying PPW push');
                              }
                            }}
                          >
                            [Retry]
                          </button>
                        </span>
                      )}
                    </div>
                    <div className="comment-header">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-sm)' }}>
                        <span className="comment-author">{c.user_name}</span>
                        <span className="comment-role">{roleLabel[c.user_role] || c.user_role}</span>
                      </div>
                      <span className="comment-time">{formatDateTime(c.created_at)}</span>
                    </div>
                    <p className="comment-text">{c.comment}</p>
                    {c.ppw_job_note && (
                      <div style={{
                        marginTop: 'var(--space-xs)',
                        padding: '6px 10px',
                        background: 'var(--bg-tertiary)',
                        borderRadius: 'var(--radius-sm)',
                        borderLeft: `3px solid ${c.ppw_job_note_status === 'Updated' ? '#22c55e' : c.ppw_job_note_status === 'Cancel/Re-assigned' ? '#ef4444' : '#f59e0b'}`,
                        fontSize: '12px',
                        color: 'var(--text-secondary)',
                      }}>
                        <strong style={{ color: 'var(--text-primary)' }}>PPW Job Note:</strong> {c.ppw_job_note}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Sidebar - History */}
        <div>
          <div className="card" style={{ position: 'sticky', top: 'var(--space-xl)' }}>
            <div className="card-header">
              <h3 className="card-title">Activity Timeline</h3>
              <span style={{ fontSize: '11px', color: 'var(--text-muted)', fontStyle: 'italic' }}>
                Complete WO journey · US Time (UTC - 5)
              </span>
            </div>
            {history.length === 0 ? (
              <div className="empty-state" style={{ padding: 'var(--space-md)' }}>
                <p>No activity recorded</p>
              </div>
            ) : (
              <div className="timeline">
                {/* Show chronological order (oldest first = full journey) */}
                {[...history].reverse().map((h, idx) => {
                  // Detect post-closure edits: any entry after the first "Closed" entry
                  const closedIdx = [...history].reverse().findIndex(
                    x => x.new_status === 'Closed' || x.new_status === 'Paid & Closed'
                  );
                  const isPostClosure = isRdWo && closedIdx !== -1 && idx > closedIdx;
                  return (
                    <div key={h.id} className="timeline-item" style={isPostClosure ? {
                      borderLeft: '2px solid rgba(245,158,11,0.6)',
                      marginLeft: '2px',
                    } : undefined}>
                      <div className="timeline-dot" style={{
                        background:
                          isPostClosure ? '#f59e0b' :
                          h.new_status === 'Issue' ? 'var(--error)' :
                          h.new_status === 'Closed' ? 'var(--success)' :
                          h.new_status === 'Submitted' || h.new_status === 'Re-submitted' ? 'var(--accent-primary)' :
                          h.new_status === 'RTV' ? 'var(--warning)' :
                          'var(--border-primary)'
                      }} />
                      <div className="timeline-content">
                        <div className="timeline-action" style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                          {h.action}
                          {isPostClosure && (
                            <span style={{
                              fontSize: '10px',
                              fontWeight: 700,
                              padding: '1px 6px',
                              borderRadius: '4px',
                              background: 'rgba(245,158,11,0.2)',
                              border: '1px solid rgba(245,158,11,0.5)',
                              color: '#f59e0b',
                              whiteSpace: 'nowrap',
                            }}>⚠️ Post-Closure Edit</span>
                          )}
                        </div>
                        <div className="timeline-meta">
                          {h.user_name || 'System'} · {formatDateTime(h.created_at)}
                        </div>
                        {h.details && (
                          <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '2px' }}>{h.details}</div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

      </div>

      {/* Comprehensive Edit Work Order Details Modal (HOD & Manager) */}
      {showEditDetailsModal && (
        <div className="modal-overlay" onClick={() => setShowEditDetailsModal(false)}>
          <div className="modal" style={{ maxWidth: '840px', width: '95vw', maxHeight: '90vh', display: 'flex', flexDirection: 'column' }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontSize: '20px' }}>✏️</span>
                <div>
                  <h3 style={{ margin: 0 }}>Edit Work Order Details</h3>
                  <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                    Management Full Access — All fields editable across all departments &amp; statuses
                  </div>
                </div>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-icon"
                onClick={() => setShowEditDetailsModal(false)}
                disabled={submitting}
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveEditDetails} style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
              <div className="modal-body" style={{ overflowY: 'auto', padding: 'var(--space-lg)', flex: 1 }}>
                
                {/* Section 1: Core Identification & Status */}
                <div style={{ marginBottom: 'var(--space-lg)' }}>
                  <h4 style={{ margin: '0 0 var(--space-sm) 0', fontSize: '13px', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--accent-primary)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <span>📌</span> Core Identification &amp; Status
                  </h4>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 'var(--space-md)' }}>
                    <div className="form-group">
                      <label className="form-label" style={{ fontWeight: 600 }}>Work Order # <span style={{ color: 'var(--error)' }}>*</span></label>
                      <input
                        type="text"
                        className="form-input"
                        value={editDetailsForm.wo_number}
                        onChange={e => setEditDetailsForm({ ...editDetailsForm, wo_number: e.target.value })}
                        required
                        placeholder="e.g. 613442"
                      />
                    </div>

                    <div className="form-group">
                      <label className="form-label" style={{ fontWeight: 600 }}>Status</label>
                      <select
                        className="form-input"
                        value={editDetailsForm.status}
                        onChange={e => {
                          const nextStatus = e.target.value;
                          const rdStages = ['Imported', 'Assigned', 'Scheduled', 'In progress', 'RFO', 'Closed'];
                          setEditDetailsForm({
                            ...editDetailsForm,
                            status: nextStatus,
                            ...(isRdWo && rdStages.includes(nextStatus) ? { rd_stage: nextStatus } : {}),
                          });
                        }}
                      >
                        {isRdWo ? (
                          <>
                            <option value="Imported">Imported</option>
                            <option value="Assigned">Assigned</option>
                            <option value="Scheduled">Scheduled</option>
                            <option value="In progress">In progress</option>
                            <option value="RFO">RFO</option>
                            <option value="Closed">Closed</option>
                            <option value="Cancelled">Cancelled</option>
                          </>
                        ) : (
                          <>
                            <option value="Pending RFO">Pending RFO</option>
                            <option value="In field Submission">In field Submission</option>
                            <option value="In field Submitted">In field Submitted</option>
                            <option value="Need to Assign">Need to Assign</option>
                            <option value="Not in Action">Not in Action</option>
                            <option value="In Progress">In Progress</option>
                            <option value="Follow Up">Follow Up</option>
                            <option value="Saved &amp; Follow Up">Saved &amp; Follow Up</option>
                            <option value="Completion, Submitted, and Followup">Completion, Submitted, and Followup</option>
                            <option value="Issue">Issue</option>
                            <option value="Submitted">Submitted</option>
                            <option value="Re-submitted">Re-submitted</option>
                            <option value="Completion, Submitted Only">Completion, Submitted Only</option>
                            <option value="TETP">TETP</option>
                            <option value="Waiting For Conjunction">Waiting For Conjunction</option>
                            <option value="Submitted & No charge on V360">Submitted &amp; No charge on V360</option>
                            <option value="Vendor Submitted, Holding Contractor Invoice">Vendor Submitted, Holding Contractor Invoice</option>
                            <option value="RTV">RTV</option>
                            <option value="Paid &amp; Closed">Paid &amp; Closed</option>
                            <option value="Closed">Closed</option>
                            <option value="Cancelled">Cancelled</option>
                          </>
                        )}
                        {/* Fallback if current status isn't in standard lists */}
                        {editDetailsForm.status && ![
                          'Imported', 'Assigned', 'Scheduled', 'In progress', 'RFO', 'Closed', 'Cancelled',
                          'Pending RFO', 'In field Submission', 'In field Submitted', 'Need to Assign', 'Not in Action',
                          'In Progress', 'Follow Up', 'Saved & Follow Up', 'Saved &amp; Follow Up', 'Completion, Submitted, and Followup', 'Issue',
                          'Submitted', 'Re-submitted', 'Completion, Submitted Only', 'TETP', 'Waiting For Conjunction',
                          'Submitted & No charge on V360', 'Vendor Submitted, Holding Contractor Invoice', 'RTV', 'Paid & Closed', 'Paid &amp; Closed'
                        ].includes(editDetailsForm.status) && (
                          <option value={editDetailsForm.status}>{editDetailsForm.status}</option>
                        )}
                      </select>
                    </div>

                    <div className="form-group">
                      <label className="form-label" style={{ fontWeight: 600 }}>Priority</label>
                      <select
                        className="form-input"
                        value={editDetailsForm.priority}
                        onChange={e => setEditDetailsForm({ ...editDetailsForm, priority: e.target.value })}
                      >
                        <option value="Low">Low</option>
                        <option value="Medium">Medium</option>
                        <option value="High">High</option>
                        <option value="Urgent">Urgent</option>
                      </select>
                    </div>

                    <div className="form-group">
                      <label className="form-label" style={{ fontWeight: 600 }}>Work Type</label>
                      <input
                        type="text"
                        className="form-input"
                        value={editDetailsForm.work_type}
                        onChange={e => setEditDetailsForm({ ...editDetailsForm, work_type: e.target.value })}
                        placeholder="e.g. Bid Request, Damage Report"
                      />
                    </div>

                    {isRdWo && (
                      <div className="form-group">
                        <label className="form-label" style={{ fontWeight: 600 }}>Child Scope (Optional)</label>
                        <input
                          type="text"
                          className="form-input"
                          value={editDetailsForm.child_scope}
                          onChange={e => setEditDetailsForm({ ...editDetailsForm, child_scope: e.target.value })}
                          placeholder="e.g. Phase 2 Plumbing"
                        />
                      </div>
                    )}
                  </div>
                </div>

                {/* Section 2: Property & Entities */}
                <div style={{ marginBottom: 'var(--space-lg)' }}>
                  <h4 style={{ margin: '0 0 var(--space-sm) 0', fontSize: '13px', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--accent-primary)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <span>🏠</span> Property &amp; Entity Associations
                  </h4>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 'var(--space-md)' }}>
                    <div className="form-group" style={{ gridColumn: 'span 2' }}>
                      <label className="form-label" style={{ fontWeight: 600 }}>Property Address <span style={{ color: 'var(--error)' }}>*</span></label>
                      <input
                        type="text"
                        className="form-input"
                        value={editDetailsForm.address}
                        onChange={e => setEditDetailsForm({ ...editDetailsForm, address: e.target.value })}
                        required
                        placeholder="Street, City, State ZIP"
                      />
                    </div>

                    <div className="form-group">
                      <label className="form-label" style={{ fontWeight: 600 }}>State (2-Letter Code)</label>
                      <input
                        type="text"
                        className="form-input"
                        value={editDetailsForm.state}
                        maxLength={2}
                        onChange={e => setEditDetailsForm({ ...editDetailsForm, state: e.target.value.toUpperCase() })}
                        placeholder="e.g. TX, NY, FL (Auto-parsed if blank)"
                      />
                    </div>

                    <div className="form-group">
                      <label className="form-label" style={{ fontWeight: 600 }}>Client</label>
                      <select
                        className="form-input"
                        value={editDetailsForm.client_id}
                        onChange={e => setEditDetailsForm({ ...editDetailsForm, client_id: e.target.value })}
                      >
                        <option value="">— Select Client —</option>
                        {clientsList.map(c => (
                          <option key={c.id} value={c.id}>{c.name}</option>
                        ))}
                      </select>
                    </div>

                    <div className="form-group">
                      <label className="form-label" style={{ fontWeight: 600 }}>LLC</label>
                      <select
                        className="form-input"
                        value={editDetailsForm.llc_id}
                        onChange={e => setEditDetailsForm({ ...editDetailsForm, llc_id: e.target.value })}
                      >
                        <option value="">— Select LLC —</option>
                        {llcsList.map(l => (
                          <option key={l.id} value={l.id}>{l.name}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>

                {/* Section 3: Staff Assignments */}
                <div style={{ marginBottom: 'var(--space-lg)' }}>
                  <h4 style={{ margin: '0 0 var(--space-sm) 0', fontSize: '13px', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--accent-primary)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <span>👥</span> {isRdWo ? 'Team, CRO & Primary Contractor' : 'Staff Assignments'}
                  </h4>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 'var(--space-md)' }}>
                    {isRdWo ? (
                      <div className="form-group">
                        <label className="form-label" style={{ fontWeight: 600 }}>Assigned CRO Team</label>
                        <select
                          className="form-input"
                          value={editDetailsForm.assigned_team_id}
                          onChange={e => setEditDetailsForm({ ...editDetailsForm, assigned_team_id: e.target.value })}
                        >
                          <option value="">— Unassigned —</option>
                          {croTeams.map(t => (
                            <option key={t.id} value={t.id}>{t.name}</option>
                          ))}
                        </select>
                      </div>
                    ) : (
                      <div className="form-group">
                        <label className="form-label" style={{ fontWeight: 600 }}>Assigned BDO</label>
                        <select
                          className="form-input"
                          value={editDetailsForm.assigned_bdo_id}
                          onChange={e => setEditDetailsForm({ ...editDetailsForm, assigned_bdo_id: e.target.value })}
                        >
                          <option value="">— Unassigned —</option>
                          {bdos.map(b => (
                            <option key={b.id} value={b.id}>{b.name}</option>
                          ))}
                        </select>
                      </div>
                    )}

                    <div className="form-group">
                      <label className="form-label" style={{ fontWeight: 600 }}>Assigned CRO / Coordinator</label>
                      <select
                        className="form-input"
                        value={editDetailsForm.assigned_cro_id}
                        onChange={e => setEditDetailsForm({ ...editDetailsForm, assigned_cro_id: e.target.value })}
                      >
                        <option value="">— Unassigned —</option>
                        {cros.map(c => (
                          <option key={c.id} value={c.id}>{c.name}</option>
                        ))}
                      </select>
                    </div>

                    {isRdWo && (
                      <>
                        <div className="form-group">
                          <label className="form-label" style={{ fontWeight: 600 }}>Primary Contractor / Vendor</label>
                          <input
                            type="text"
                            className="form-input"
                            value={editDetailsForm.vendor_name}
                            onChange={e => setEditDetailsForm({ ...editDetailsForm, vendor_name: e.target.value })}
                            placeholder="Contractor or crew name"
                          />
                        </div>
                        <div className="form-group">
                          <label className="form-label" style={{ fontWeight: 600 }}>Contractor Phone</label>
                          <input
                            type="text"
                            className="form-input"
                            value={editDetailsForm.vendor_phone}
                            onChange={e => setEditDetailsForm({ ...editDetailsForm, vendor_phone: e.target.value })}
                            placeholder="(555) 123-4567"
                          />
                        </div>
                      </>
                    )}
                  </div>
                </div>

                {/* Section 3b: Resident Info & WO Item Details (Residential Only) */}
                {isRdWo && (
                  <div style={{ marginBottom: 'var(--space-lg)' }}>
                    <h4 style={{ margin: '0 0 var(--space-sm) 0', fontSize: '13px', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--accent-primary)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <span>🏡</span> Resident Info &amp; WO Item Details (RD Only)
                    </h4>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: 'var(--space-md)', marginBottom: 'var(--space-md)' }}>
                      <div className="form-group" style={{ margin: 0 }}>
                        <label className="form-label" style={{ fontWeight: 600 }}>Resident Info</label>
                        <textarea
                          className="form-input"
                          rows={3}
                          value={editDetailsForm.resident_info}
                          onChange={e => setEditDetailsForm({ ...editDetailsForm, resident_info: e.target.value })}
                          placeholder="Resident contact, occupancy status, access instructions..."
                          style={{ resize: 'vertical' }}
                        />
                      </div>
                      <div className="form-group" style={{ margin: 0 }}>
                        <label className="form-label" style={{ fontWeight: 600 }}>WO Item Details</label>
                        <textarea
                          className="form-input"
                          rows={4}
                          value={editDetailsForm.wo_item_details}
                          onChange={e => setEditDetailsForm({ ...editDetailsForm, wo_item_details: e.target.value })}
                          placeholder="Line-item scope of work, quantities, instructions..."
                          style={{ resize: 'vertical' }}
                        />
                      </div>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 'var(--space-md)' }}>
                      <div className="form-group">
                        <label className="form-label" style={{ fontWeight: 600 }}>Resident Name</label>
                        <input
                          type="text"
                          className="form-input"
                          value={editDetailsForm.resident_name}
                          onChange={e => setEditDetailsForm({ ...editDetailsForm, resident_name: e.target.value })}
                        />
                      </div>
                      <div className="form-group">
                        <label className="form-label" style={{ fontWeight: 600 }}>Resident Phone</label>
                        <input
                          type="text"
                          className="form-input"
                          value={editDetailsForm.resident_phone}
                          onChange={e => setEditDetailsForm({ ...editDetailsForm, resident_phone: e.target.value })}
                        />
                      </div>
                      <div className="form-group">
                        <label className="form-label" style={{ fontWeight: 600 }}>Resident Status</label>
                        <select
                          className="form-input"
                          value={editDetailsForm.resident_status}
                          onChange={e => setEditDetailsForm({ ...editDetailsForm, resident_status: e.target.value })}
                        >
                          <option value="Pending">Pending</option>
                          <option value="Contacted">Contacted</option>
                          <option value="Scheduled">Scheduled</option>
                          <option value="Unresponsive">Unresponsive</option>
                        </select>
                      </div>
                      <div className="form-group" style={{ gridColumn: '1 / -1' }}>
                        <label className="form-label" style={{ fontWeight: 600 }}>Resident Notes</label>
                        <textarea
                          className="form-input"
                          rows={2}
                          value={editDetailsForm.resident_notes}
                          onChange={e => setEditDetailsForm({ ...editDetailsForm, resident_notes: e.target.value })}
                          style={{ resize: 'vertical' }}
                        />
                      </div>
                    </div>
                  </div>
                )}

                {/* Section 3c: Schedule, Field Execution & Notes (Residential Only) */}
                {isRdWo && (
                  <div style={{ marginBottom: 'var(--space-lg)' }}>
                    <h4 style={{ margin: '0 0 var(--space-sm) 0', fontSize: '13px', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--accent-primary)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <span>🔧</span> Schedule, Field Execution &amp; Notes
                    </h4>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 'var(--space-md)' }}>
                      <div className="form-group">
                        <label className="form-label" style={{ fontWeight: 600 }}>Scheduled Date</label>
                        <input
                          type="date"
                          className="form-input"
                          value={editDetailsForm.scheduled_date}
                          onChange={e => setEditDetailsForm({ ...editDetailsForm, scheduled_date: e.target.value })}
                        />
                      </div>
                      <div className="form-group">
                        <label className="form-label" style={{ fontWeight: 600 }}>Scheduled Time</label>
                        <input
                          type="text"
                          className="form-input"
                          value={editDetailsForm.scheduled_time}
                          onChange={e => setEditDetailsForm({ ...editDetailsForm, scheduled_time: e.target.value })}
                          placeholder="e.g. 10:00 AM"
                        />
                      </div>
                      <div className="form-group">
                        <label className="form-label" style={{ fontWeight: 600 }}>Photos Count</label>
                        <input
                          type="number"
                          min="0"
                          step="1"
                          className="form-input"
                          value={editDetailsForm.photos_count}
                          onChange={e => setEditDetailsForm({ ...editDetailsForm, photos_count: e.target.value })}
                        />
                      </div>
                      <div className="form-group" style={{ display: 'flex', alignItems: 'center', paddingTop: '20px' }}>
                        <label style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontWeight: 600, fontSize: '13px', color: 'var(--text-primary)' }}>
                          <input
                            type="checkbox"
                            checked={editDetailsForm.is_onsite_job}
                            onChange={e => setEditDetailsForm({ ...editDetailsForm, is_onsite_job: e.target.checked })}
                            style={{ width: '16px', height: '16px' }}
                          />
                          Onsite Job
                        </label>
                      </div>
                      <div className="form-group" style={{ gridColumn: '1 / -1' }}>
                        <label className="form-label" style={{ fontWeight: 600 }}>Photos Notes</label>
                        <textarea
                          className="form-input"
                          rows={2}
                          value={editDetailsForm.photos_notes}
                          onChange={e => setEditDetailsForm({ ...editDetailsForm, photos_notes: e.target.value })}
                          style={{ resize: 'vertical' }}
                        />
                      </div>
                      <div className="form-group" style={{ gridColumn: '1 / -1' }}>
                        <label className="form-label" style={{ fontWeight: 600 }}>QC Notes</label>
                        <textarea
                          className="form-input"
                          rows={2}
                          value={editDetailsForm.qc_notes}
                          onChange={e => setEditDetailsForm({ ...editDetailsForm, qc_notes: e.target.value })}
                          style={{ resize: 'vertical' }}
                        />
                      </div>
                      <div className="form-group" style={{ gridColumn: '1 / -1' }}>
                        <label className="form-label" style={{ fontWeight: 600 }}>Invoice Notes</label>
                        <textarea
                          className="form-input"
                          rows={2}
                          value={editDetailsForm.invoice_notes}
                          onChange={e => setEditDetailsForm({ ...editDetailsForm, invoice_notes: e.target.value })}
                          style={{ resize: 'vertical' }}
                        />
                      </div>
                      <div className="form-group" style={{ gridColumn: '1 / -1' }}>
                        <label className="form-label" style={{ fontWeight: 600 }}>Onsite Notes</label>
                        <textarea
                          className="form-input"
                          rows={2}
                          value={editDetailsForm.onsite_notes}
                          onChange={e => setEditDetailsForm({ ...editDetailsForm, onsite_notes: e.target.value })}
                          style={{ resize: 'vertical' }}
                        />
                      </div>
                    </div>
                  </div>
                )}

                {/* Section 4: Dates & PPW Reference */}
                <div style={{ marginBottom: 'var(--space-lg)' }}>
                  <h4 style={{ margin: '0 0 var(--space-sm) 0', fontSize: '13px', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--accent-primary)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <span>📅</span> Dates &amp; External References
                  </h4>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 'var(--space-md)' }}>
                    <div className="form-group">
                      <label className="form-label" style={{ fontWeight: 600 }}>PPW #</label>
                      <input
                        type="text"
                        className="form-input"
                        value={editDetailsForm.ppw}
                        onChange={e => setEditDetailsForm({ ...editDetailsForm, ppw: e.target.value })}
                        placeholder="e.g. PPW-88219"
                      />
                    </div>

                    <div className="form-group">
                      <label className="form-label" style={{ fontWeight: 600 }}>PPW Created Date</label>
                      <input
                        type="date"
                        className="form-input"
                        value={editDetailsForm.ppw_date}
                        onChange={e => setEditDetailsForm({ ...editDetailsForm, ppw_date: e.target.value })}
                      />
                    </div>

                    <div className="form-group">
                      <label className="form-label" style={{ fontWeight: 600 }}>RFO Date (Ready for Office)</label>
                      <input
                        type="date"
                        className="form-input"
                        value={editDetailsForm.rfo_date}
                        onChange={e => setEditDetailsForm({ ...editDetailsForm, rfo_date: e.target.value })}
                      />
                    </div>

                    <div className="form-group">
                      <label className="form-label" style={{ fontWeight: 600 }}>Due Date</label>
                      <input
                        type="date"
                        className="form-input"
                        value={editDetailsForm.due_date}
                        onChange={e => setEditDetailsForm({ ...editDetailsForm, due_date: e.target.value })}
                      />
                    </div>

                    {isRdWo && (
                      <>
                        <div className="form-group">
                          <label className="form-label" style={{ fontWeight: 600 }}>ECD Date</label>
                          <input
                            type="date"
                            className="form-input"
                            value={editDetailsForm.ecd_date}
                            onChange={e => setEditDetailsForm({ ...editDetailsForm, ecd_date: e.target.value })}
                          />
                        </div>
                        <div className="form-group">
                          <label className="form-label" style={{ fontWeight: 600 }}>ECD Comment</label>
                          <input
                            type="text"
                            className="form-input"
                            value={editDetailsForm.ecd_comment}
                            onChange={e => setEditDetailsForm({ ...editDetailsForm, ecd_comment: e.target.value })}
                          />
                        </div>
                        <div className="form-group">
                          <label className="form-label" style={{ fontWeight: 600 }}>Client Pay Date</label>
                          <input
                            type="date"
                            className="form-input"
                            value={editDetailsForm.client_pay_date}
                            onChange={e => setEditDetailsForm({ ...editDetailsForm, client_pay_date: e.target.value })}
                          />
                        </div>
                        <div className="form-group">
                          <label className="form-label" style={{ fontWeight: 600 }}>Client Pay Date Type</label>
                          <select
                            className="form-input"
                            value={editDetailsForm.client_pay_date_type}
                            onChange={e => setEditDetailsForm({ ...editDetailsForm, client_pay_date_type: e.target.value })}
                          >
                            <option value="Expected">Expected</option>
                            <option value="Confirmed">Confirmed</option>
                          </select>
                        </div>
                        <div className="form-group" style={{ gridColumn: '1 / -1' }}>
                          <label className="form-label" style={{ fontWeight: 600 }}>Client Pay Date Notes</label>
                          <input
                            type="text"
                            className="form-input"
                            value={editDetailsForm.client_pay_date_notes}
                            onChange={e => setEditDetailsForm({ ...editDetailsForm, client_pay_date_notes: e.target.value })}
                          />
                        </div>
                      </>
                    )}
                  </div>
                </div>

                {/* Section 5: Financials & Bids */}
                <div>
                  <h4 style={{ margin: '0 0 var(--space-sm) 0', fontSize: '13px', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--accent-primary)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <span>💵</span> Financials &amp; Bids
                  </h4>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 'var(--space-md)' }}>
                    <div className="form-group">
                      <label className="form-label" style={{ fontWeight: 600 }}>Approval Amount ($)</label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        className="form-input"
                        value={editDetailsForm.invoice_amount}
                        onChange={e => setEditDetailsForm({ ...editDetailsForm, invoice_amount: e.target.value })}
                        placeholder="0.00"
                      />
                    </div>

                    <div className="form-group">
                      <label className="form-label" style={{ fontWeight: 600 }}>Contractor Payment ($)</label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        className="form-input"
                        value={editDetailsForm.contractor_payment}
                        onChange={e => setEditDetailsForm({ ...editDetailsForm, contractor_payment: e.target.value })}
                        placeholder="0.00"
                      />
                    </div>

                    {isRdWo && (
                      <div className="form-group">
                        <label className="form-label" style={{ fontWeight: 600 }}>Material Cost ($)</label>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          className="form-input"
                          value={editDetailsForm.material_cost}
                          onChange={e => setEditDetailsForm({ ...editDetailsForm, material_cost: e.target.value })}
                          placeholder="0.00"
                        />
                      </div>
                    )}

                    <div className="form-group">
                      <label className="form-label" style={{ fontWeight: 600 }}>{isRdWo ? 'Invoiced Amount to Client ($)' : 'Client Invoice Amount ($)'}</label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        className="form-input"
                        value={editDetailsForm.client_invoice_amount}
                        onChange={e => setEditDetailsForm({ ...editDetailsForm, client_invoice_amount: e.target.value })}
                        placeholder="0.00"
                      />
                    </div>

                    <div className="form-group">
                      <label className="form-label" style={{ fontWeight: 600 }}>Bid Count</label>
                      <input
                        type="number"
                        step="1"
                        min="0"
                        className="form-input"
                        value={editDetailsForm.bid_count}
                        onChange={e => setEditDetailsForm({ ...editDetailsForm, bid_count: e.target.value })}
                        placeholder="0"
                      />
                    </div>

                    <div className="form-group">
                      <label className="form-label" style={{ fontWeight: 600 }}>Bid Amount ($)</label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        className="form-input"
                        value={editDetailsForm.bid_amount}
                        onChange={e => setEditDetailsForm({ ...editDetailsForm, bid_amount: e.target.value })}
                        placeholder="0.00"
                      />
                    </div>
                  </div>
                </div>

              </div>

              <div className="modal-footer" style={{ borderTop: '1px solid var(--border-color)', padding: 'var(--space-md) var(--space-lg)', display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-sm)' }}>
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => setShowEditDetailsModal(false)}
                  disabled={submitting}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={submitting}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                >
                  {submitting ? 'Saving Changes...' : '💾 Save Work Order Details'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Assign Modal */}
      {showAssignModal && (
        <div className="modal-overlay">
          <div className="modal" onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Assign Work Order</h3>
              <button className="btn btn-ghost btn-icon" onClick={() => setShowAssignModal(false)}>✕</button>
            </div>
            <div className="modal-body">
              {wo.department === 'PRESERVATION' ? (
                <>
                  {!isMarkedRfo && wo.status !== 'In field Submission' ? (
                    <div style={{
                      padding: '12px 14px',
                      background: 'rgba(239, 68, 68, 0.08)',
                      border: '1px solid rgba(239, 68, 68, 0.25)',
                      borderRadius: 'var(--radius-sm)',
                      fontSize: '13px',
                      color: 'var(--error)',
                      marginBottom: '16px',
                      lineHeight: 1.4
                    }}>
                      🔒 <strong>BDO assignment locked:</strong> For Preservation, a work order cannot be assigned to a BDO unless it is marked RFO by a CRO. You may assign or update the CRO team below.
                    </div>
                  ) : (
                    <>
                      <p style={{ color: 'var(--text-muted)', fontSize: '13px', marginBottom: '16px' }}>
                        {wo.status === 'In field Submission' ? (
                          <>📍 This BDO will complete the <strong>in-field submission</strong>. When the CRO marks it RFO, the work order is <strong>auto-assigned back to this BDO</strong> (status <strong>Not in Action</strong>), skipping Need to Assign.</>
                        ) : (
                          <>Assigning a BDO sets the status to <strong>Not in Action</strong>. The status will change to <strong>In Progress</strong> once the assigned member starts work.</>
                        )}
                      </p>
                      <div className="form-group">
                        <label className="form-label">Assign BDO</label>
                        <select className="form-select" value={selectedBdo} onChange={e => setSelectedBdo(e.target.value)}>
                          <option value="">Select BDO...</option>
                          {wo.assigned_bdo_id && (
                            <option value="__unassign__" style={{ color: 'var(--error)' }}>
                              -- ✕ Unassign BDO (Make Available Again) --
                            </option>
                          )}
                          {bdos.map(b => (
                            <option key={b.id} value={b.id}>{b.name} ({b.email})</option>
                          ))}
                        </select>
                      </div>
                    </>
                  )}
                </>
              ) : (
                <p style={{ color: 'var(--text-muted)', fontSize: '13px', marginBottom: '16px' }}>
                  Assign a coordinator / employee to oversee and manage this {wo.department === 'RESIDENTIAL_DEVELOPMENT' ? 'Residential Development' : 'Commercial'} work order.
                </p>
              )}
              <div className="form-group">
                <label className="form-label">Assign Team</label>
                <select className="form-select" value={selectedTeam} onChange={e => setSelectedTeam(e.target.value)}>
                  <option value="">No Team Assigned</option>
                  {croTeams.map(t => (
                    <option key={t.id} value={t.id}>{t.name}</option>
                  ))}
                </select>
              </div>
              <div className="form-group">
                <label className="form-label">{wo.department === 'PRESERVATION' ? 'Assign Individual CRO (Optional Log)' : 'Assign Coordinator / Employee'}</label>
                <select className="form-select" value={selectedCro} onChange={e => setSelectedCro(e.target.value)}>
                  <option value="">Select Coordinator...</option>
                  {cros
                    .filter((c: any) => !c.department || c.department === 'ALL' || c.department === wo.department)
                    .map(c => (
                      <option key={c.id} value={c.id}>{c.name} ({c.email})</option>
                    ))}
                </select>
              </div>
            </div>
            <div className="modal-footer" style={{ justifyContent: 'space-between' }}>
              <div>
                {wo.department === 'PRESERVATION' && wo.assigned_bdo_id && (
                  <button
                    type="button"
                    className="btn btn-secondary"
                    style={{ color: 'var(--error)', borderColor: 'rgba(239, 68, 68, 0.4)' }}
                    onClick={handleUnassignBdo}
                    disabled={submitting}
                  >
                    ✕ Unassign Current BDO
                  </button>
                )}
              </div>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button className="btn btn-secondary" onClick={() => setShowAssignModal(false)}>Cancel</button>
                <button className="btn btn-primary" onClick={handleAssign} disabled={submitting}>
                  {submitting ? 'Saving...' : 'Save Assignment'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Move Back to CRO Dashboard Modal (BDO Manager, Manager, HOD) */}
      {showMoveToCroModal && (
        <div className="modal-overlay">
          <div className="modal" style={{ maxWidth: '520px' }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontSize: '20px' }}>↩️</span>
                <h3 style={{ margin: 0 }}>Move Back to CRO Dashboard</h3>
              </div>
              <button className="btn btn-ghost btn-icon" onClick={() => setShowMoveToCroModal(false)} disabled={submitting}>✕</button>
            </div>
            <div className="modal-body">
              <p style={{ color: 'var(--text-secondary)', fontSize: '13px', marginBottom: '14px', lineHeight: 1.5 }}>
                This will move work order <strong>{wo.wo_number}</strong> back to the CRO dashboard in <strong>Pending RFO</strong> status, clear the RFO date, and unassign any assigned BDO so the CRO team can review and process it.
              </p>
              <div className="form-group">
                <label className="form-label" style={{ fontWeight: 600 }}>Reason / Note for CRO (Optional)</label>
                <textarea
                  className="form-input"
                  rows={3}
                  placeholder="Explain why this work order is being sent back to CRO (e.g. missing info, price revision, wrong scope)..."
                  value={moveToCroReason}
                  onChange={e => setMoveToCroReason(e.target.value)}
                  style={{ width: '100%', resize: 'vertical' }}
                />
              </div>
            </div>
            <div className="modal-footer" style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button className="btn btn-secondary" onClick={() => setShowMoveToCroModal(false)} disabled={submitting}>Cancel</button>
              <button className="btn btn-warning" onClick={handleMoveToCro} disabled={submitting}>
                {submitting ? 'Moving...' : '↩️ Confirm Move to CRO'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Issue Modal */}
      {showIssueModal && (
        <div className="modal-overlay">
          <div className="modal" onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h3>{isPreservationWo ? 'Mark Work Order as Issue' : 'Mark as Issue'}</h3>
              <button className="btn btn-ghost btn-icon" onClick={() => setShowIssueModal(false)}>✕</button>
            </div>
            <div className="modal-body">
              <p style={{ color: 'var(--text-secondary)', marginBottom: 'var(--space-md)', fontSize: '14px' }}>
                {isPreservationWo
                  ? 'Select whether this is a BDO Issue or a CRO Issue and provide a clear explanation:'
                  : 'What type of issue is this?'}
              </p>
              <div style={{ display: 'flex', gap: 'var(--space-md)', marginBottom: 'var(--space-md)' }}>
                {isPreservationWo ? (
                  <>
                    <label style={{
                      flex: 1,
                      padding: 'var(--space-lg)',
                      background: issueType === 'BDO' ? 'rgba(245, 158, 11, 0.14)' : 'var(--bg-tertiary)',
                      border: `2px solid ${issueType === 'BDO' ? '#f59e0b' : 'var(--border-secondary)'}`,
                      borderRadius: 'var(--radius-md)',
                      cursor: 'pointer',
                      textAlign: 'center',
                      transition: 'all var(--transition-fast)',
                    }}>
                      <input type="radio" name="issue_type" value="BDO" checked={issueType === 'BDO'} onChange={() => setIssueType('BDO')} style={{ display: 'none' }} />
                      <div style={{ fontSize: '24px', marginBottom: '8px' }}>⚠️</div>
                      <div style={{ fontWeight: 700, fontSize: '14px', color: 'var(--text-primary)' }}>BDO Issue</div>
                      <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '4px' }}>Stays with BDO; BDO marks solved to resume In Progress</div>
                    </label>
                    <label style={{
                      flex: 1,
                      padding: 'var(--space-lg)',
                      background: issueType === 'CRO' ? 'rgba(239, 68, 68, 0.14)' : 'var(--bg-tertiary)',
                      border: `2px solid ${issueType === 'CRO' ? '#ef4444' : 'var(--border-secondary)'}`,
                      borderRadius: 'var(--radius-md)',
                      cursor: 'pointer',
                      textAlign: 'center',
                      transition: 'all var(--transition-fast)',
                    }}>
                      <input type="radio" name="issue_type" value="CRO" checked={issueType === 'CRO'} onChange={() => setIssueType('CRO')} style={{ display: 'none' }} />
                      <div style={{ fontSize: '24px', marginBottom: '8px' }}>🚨</div>
                      <div style={{ fontWeight: 700, fontSize: '14px', color: 'var(--text-primary)' }}>CRO Issue</div>
                      <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '4px' }}>Goes to CRO; BDO locked until CRO marks solved</div>
                    </label>
                  </>
                ) : (
                  <>
                    <label style={{
                      flex: 1,
                      padding: 'var(--space-lg)',
                      background: issueType === 'Client' ? 'var(--accent-primary-light)' : 'var(--bg-tertiary)',
                      border: `2px solid ${issueType === 'Client' ? 'var(--accent-primary)' : 'var(--border-secondary)'}`,
                      borderRadius: 'var(--radius-md)',
                      cursor: 'pointer',
                      textAlign: 'center',
                      transition: 'all var(--transition-fast)',
                    }}>
                      <input type="radio" name="issue_type" value="Client" checked={issueType === 'Client'} onChange={() => setIssueType('Client')} style={{ display: 'none' }} />
                      <div style={{ fontSize: '24px', marginBottom: '8px' }}>🏢</div>
                      <div style={{ fontWeight: 600, fontSize: '14px', color: 'var(--text-primary)' }}>Client Issue</div>
                      <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '4px' }}>Stays with BDO</div>
                    </label>
                    <label style={{
                      flex: 1,
                      padding: 'var(--space-lg)',
                      background: issueType === 'CRO' ? 'var(--accent-primary-light)' : 'var(--bg-tertiary)',
                      border: `2px solid ${issueType === 'CRO' ? 'var(--accent-primary)' : 'var(--border-secondary)'}`,
                      borderRadius: 'var(--radius-md)',
                      cursor: 'pointer',
                      textAlign: 'center',
                      transition: 'all var(--transition-fast)',
                    }}>
                      <input type="radio" name="issue_type" value="CRO" checked={issueType === 'CRO'} onChange={() => setIssueType('CRO')} style={{ display: 'none' }} />
                      <div style={{ fontSize: '24px', marginBottom: '8px' }}>👤</div>
                      <div style={{ fontWeight: 600, fontSize: '14px', color: 'var(--text-primary)' }}>CRO Issue</div>
                      <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '4px' }}>Moves to CRO</div>
                    </label>
                  </>
                )}
              </div>

              <div className="form-group" style={{ marginTop: 'var(--space-md)' }}>
                <label className="form-label" style={{ fontSize: '13px', fontWeight: 600, marginBottom: '6px', display: 'block' }}>
                  {isPreservationWo ? 'Issue Explanation *' : 'Issue Description / Comment'}{' '}
                  <span style={{ color: isPreservationWo ? 'var(--error)' : 'var(--text-muted)', fontWeight: 400 }}>
                    {isPreservationWo ? '(required — posted to comments)' : '(will be posted to comments)'}
                  </span>
                </label>
                <textarea
                  className="form-textarea"
                  rows={3}
                  placeholder="Explain the issue, what happened, and what is needed..."
                  value={issueComment}
                  onChange={e => setIssueComment(e.target.value)}
                  style={{ width: '100%', resize: 'vertical' }}
                />
              </div>
            </div>
            <div className="modal-footer">
              <button className="btn btn-secondary" onClick={() => setShowIssueModal(false)}>Cancel</button>
              <button className="btn btn-danger" onClick={() => {
                if (isPreservationWo && issueComment.trim().length < 3) {
                  showToast('error', 'Please provide an explanation (minimum 3 characters).');
                  return;
                }
                performAction('mark_issue', { issue_type: issueType, comment: issueComment.trim() });
                setShowIssueModal(false);
                setIssueComment('');
              }} disabled={submitting || (isPreservationWo && issueComment.trim().length < 3)}>
                {submitting ? 'Marking...' : `Mark as ${issueType} Issue`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Solve Issue Modal (Preservation CRO Issue / BDO Issue) */}
      {showSolveIssueModal && (
        <div className="modal-overlay">
          <div className="modal" style={{ maxWidth: '520px' }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h3 style={{ margin: 0 }}>
                ✅ Mark {isCroIssue ? 'CRO Issue' : isBdoIssue ? `${wo.issue_type} Issue` : 'Issue'} as Solved
              </h3>
              <button className="btn btn-ghost btn-icon" onClick={() => setShowSolveIssueModal(false)} disabled={submitting}>✕</button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div style={{
                padding: '10px 14px',
                borderRadius: 'var(--radius-sm)',
                background: 'rgba(16, 185, 129, 0.12)',
                border: '1px solid rgba(16, 185, 129, 0.35)',
                color: 'var(--text-primary)',
                fontSize: '13px',
                lineHeight: 1.45,
              }}>
                {isCroIssue
                  ? 'Marking this CRO Issue as solved will set status back to In Progress and notify the assigned BDO so they can resume working on this WO.'
                  : 'Marking this issue as solved will change the status to In Progress so work resumes immediately.'}
              </div>
              <div className="form-group" style={{ margin: 0 }}>
                <label className="form-label" style={{ fontWeight: 600 }}>
                  Resolution Explanation * <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>(min 3 chars — posted to comments)</span>
                </label>
                <textarea
                  className="form-textarea"
                  rows={3}
                  placeholder="Describe how the issue was resolved..."
                  value={solveIssueComment}
                  onChange={e => setSolveIssueComment(e.target.value)}
                  style={{ width: '100%', resize: 'vertical' }}
                />
              </div>
            </div>
            <div className="modal-footer">
              <button type="button" className="btn btn-secondary" onClick={() => setShowSolveIssueModal(false)} disabled={submitting}>
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-success"
                disabled={submitting || solveIssueComment.trim().length < 3}
                onClick={async () => {
                  await performAction('solve_issue', { comment: solveIssueComment.trim() });
                  setShowSolveIssueModal(false);
                  setSolveIssueComment('');
                }}
              >
                {submitting ? 'Saving...' : '✅ Confirm & Mark Solved'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* PPW Job Note Verification Modal */}
      {showPpwModal && (
        <div className="modal-overlay">
          <div className="modal" style={{ maxWidth: '520px' }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontSize: '20px' }}>📋</span>
                <h3 style={{ margin: 0 }}>PPW Job Note Verification</h3>
              </div>
              <button
                className="btn btn-ghost btn-icon"
                onClick={() => setShowPpwModal(false)}
                disabled={submitting}
              >
                ✕
              </button>
            </div>

            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-md)' }}>
              {/* Context Pill */}
              <div style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                padding: '10px 14px',
                background: 'var(--bg-tertiary)',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--border-secondary)',
                fontSize: '13px',
              }}>
                <div>
                  <span style={{ color: 'var(--text-muted)' }}>Work Order: </span>
                  <strong style={{ color: 'var(--text-primary)' }}>{wo.wo_number}</strong>
                </div>
                <div>
                  <span style={{ color: 'var(--text-muted)' }}>PPW Ref: </span>
                  <strong style={{ color: 'var(--accent-primary)' }}>{wo.ppw || 'N/A'}</strong>
                </div>
              </div>

              {/* Prompt Message */}
              <div>
                <h4 style={{ margin: '0 0 4px 0', fontSize: '15px', color: 'var(--text-primary)' }}>
                  Has the PPW Job Note been updated?
                </h4>
                <p style={{ margin: 0, fontSize: '13px', color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                  Whenever a CRO makes a comment, please ensure and verify whether the Job Note in Property Preservation Wizard (PPW) is updated.
                </p>
              </div>

              {/* Selection Cards */}
              <div style={{ display: 'flex', gap: 'var(--space-md)', flexWrap: 'wrap' }}>
                <label style={{
                  flex: 1,
                  minWidth: '130px',
                  padding: 'var(--space-md)',
                  background: ppwStatus === 'Updated' ? 'rgba(34, 197, 94, 0.12)' : 'var(--bg-tertiary)',
                  border: `2px solid ${ppwStatus === 'Updated' ? 'var(--success)' : 'var(--border-secondary)'}`,
                  borderRadius: 'var(--radius-md)',
                  cursor: 'pointer',
                  textAlign: 'center',
                  transition: 'all var(--transition-fast)',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}>
                  <input
                    type="radio"
                    name="ppw_job_note_status"
                    value="Updated"
                    checked={ppwStatus === 'Updated'}
                    onChange={() => setPpwStatus('Updated')}
                    style={{ display: 'none' }}
                  />
                  <div style={{ fontSize: '26px', marginBottom: '6px' }}>✅</div>
                  <div style={{ fontWeight: 600, fontSize: '14px', color: ppwStatus === 'Updated' ? 'var(--success)' : 'var(--text-primary)' }}>
                    Yes, Updated
                  </div>
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px', lineHeight: 1.3 }}>
                    PPW Job note is updated
                  </div>
                </label>

                <label style={{
                  flex: 1,
                  minWidth: '130px',
                  padding: 'var(--space-md)',
                  background: ppwStatus === 'Not Updated' ? 'rgba(245, 158, 11, 0.12)' : 'var(--bg-tertiary)',
                  border: `2px solid ${ppwStatus === 'Not Updated' ? 'var(--warning)' : 'var(--border-secondary)'}`,
                  borderRadius: 'var(--radius-md)',
                  cursor: 'pointer',
                  textAlign: 'center',
                  transition: 'all var(--transition-fast)',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}>
                  <input
                    type="radio"
                    name="ppw_job_note_status"
                    value="Not Updated"
                    checked={ppwStatus === 'Not Updated'}
                    onChange={() => setPpwStatus('Not Updated')}
                    style={{ display: 'none' }}
                  />
                  <div style={{ fontSize: '26px', marginBottom: '6px' }}>⚠️</div>
                  <div style={{ fontWeight: 600, fontSize: '14px', color: ppwStatus === 'Not Updated' ? 'var(--warning)' : 'var(--text-primary)' }}>
                    No, Not Updated
                  </div>
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px', lineHeight: 1.3 }}>
                    PPW note pending update
                  </div>
                </label>

                <label style={{
                  flex: 1,
                  minWidth: '130px',
                  padding: 'var(--space-md)',
                  background: ppwStatus === 'Cancel/Re-assigned' ? 'rgba(239, 68, 68, 0.12)' : 'var(--bg-tertiary)',
                  border: `2px solid ${ppwStatus === 'Cancel/Re-assigned' ? '#ef4444' : 'var(--border-secondary)'}`,
                  borderRadius: 'var(--radius-md)',
                  cursor: 'pointer',
                  textAlign: 'center',
                  transition: 'all var(--transition-fast)',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}>
                  <input
                    type="radio"
                    name="ppw_job_note_status"
                    value="Cancel/Re-assigned"
                    checked={ppwStatus === 'Cancel/Re-assigned'}
                    onChange={() => setPpwStatus('Cancel/Re-assigned')}
                    style={{ display: 'none' }}
                  />
                  <div style={{ fontSize: '26px', marginBottom: '6px' }}>🚫</div>
                  <div style={{ fontWeight: 600, fontSize: '14px', color: ppwStatus === 'Cancel/Re-assigned' ? '#ef4444' : 'var(--text-primary)' }}>
                    Cancel / Re-assigned
                  </div>
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px', lineHeight: 1.3 }}>
                    Client cancelled or re-assigned — remove from PPW
                  </div>
                </label>
              </div>

              {/* Dynamic Alert Banner */}
              {ppwStatus === 'Not Updated' ? (
                <div style={{
                  padding: '10px 12px',
                  background: 'rgba(245, 158, 11, 0.12)',
                  border: '1px solid rgba(245, 158, 11, 0.25)',
                  borderRadius: 'var(--radius-sm)',
                  fontSize: '12px',
                  color: 'var(--warning)',
                  lineHeight: 1.4,
                }}>
                  ⚠️ <strong>Notice:</strong> Your comment will be logged with a flag indicating the PPW Job Note was not updated. Please make sure to update the PPW portal promptly.
                </div>
              ) : ppwStatus === 'Cancel/Re-assigned' ? (
                <div style={{
                  padding: '10px 12px',
                  background: 'rgba(239, 68, 68, 0.1)',
                  border: '1px solid rgba(239, 68, 68, 0.25)',
                  borderRadius: 'var(--radius-sm)',
                  fontSize: '12px',
                  color: '#ef4444',
                  lineHeight: 1.4,
                }}>
                  🚫 <strong>Cancel / Re-assigned:</strong> This work order has been cancelled or re-assigned by the client. It must be <strong>removed from PPW</strong>. This action will be logged.
                </div>
              ) : (
                <div style={{
                  padding: '10px 12px',
                  background: 'rgba(34, 197, 94, 0.1)',
                  border: '1px solid rgba(34, 197, 94, 0.2)',
                  borderRadius: 'var(--radius-sm)',
                  fontSize: '12px',
                  color: 'var(--success)',
                  lineHeight: 1.4,
                }}>
                  ✓ <strong>Confirmed:</strong> PPW Job Note is verified as updated for this work order.
                </div>
              )}

              {/* Optional PPW Note Field */}
              <div className="form-group" style={{ margin: 0 }}>
                <label className="form-label" style={{ fontSize: '12px', display: 'flex', justifyContent: 'space-between' }}>
                  <span>PPW Note Details / Reference</span>
                  <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>Optional</span>
                </label>
                <input
                  type="text"
                  className="form-input form-input-sm"
                  placeholder={ppwStatus === 'Updated' ? "e.g. Updated with vendor completion notes & estimate" : "e.g. Waiting on client confirmation before updating PPW"}
                  value={ppwNote}
                  onChange={e => setPpwNote(e.target.value)}
                />
              </div>
            </div>

            <div className="modal-footer" style={{ borderTop: '1px solid var(--border-secondary)', paddingTop: 'var(--space-md)' }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setShowPpwModal(false)}
                disabled={submitting}
              >
                Cancel
              </button>
              <button
                type="button"
                className={`btn ${ppwStatus === 'Updated' ? 'btn-success' : ppwStatus === 'Cancel/Re-assigned' ? 'btn-danger' : 'btn-warning'}`}
                onClick={() => executeAddComment(ppwStatus, ppwNote)}
                disabled={submitting}
              >
                {submitting ? 'Posting Comment...' : ppwStatus === 'Cancel/Re-assigned' ? '🚫 Confirm Cancel/Re-assign & Post' : `Confirm & Post Comment (${ppwStatus})`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Change Priority Modal */}
      {showPriorityModal && (
        <div className="modal-overlay">
          <div className="modal" style={{ maxWidth: '480px' }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontSize: '20px' }}>⚡</span>
                <h3 style={{ margin: 0 }}>Change Priority: {wo.wo_number}</h3>
              </div>
              <button
                className="btn btn-ghost btn-icon"
                onClick={() => setShowPriorityModal(false)}
                disabled={submitting}
              >
                ✕
              </button>
            </div>
            <div className="modal-body">
              <p style={{ color: 'var(--text-secondary)', fontSize: '13px', marginBottom: '16px' }}>
                Select a new priority level for this work order. Current priority is{' '}
                <span className="priority-badge" data-priority={wo.priority}>{wo.priority}</span>.
              </p>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                {[
                  { value: 'Urgent', label: 'Urgent', icon: '🔥', desc: 'Immediate action needed', color: 'var(--error)' },
                  { value: 'High', label: 'High', icon: '⚡', desc: 'High priority task', color: 'var(--warning)' },
                  { value: 'Medium', label: 'Medium', icon: '🟡', desc: 'Standard turnaround', color: 'var(--accent-primary)' },
                  { value: 'Low', label: 'Low', icon: '🔵', desc: 'Flexible schedule', color: 'var(--text-muted)' },
                ].map(p => {
                  const isSelected = selectedPriority === p.value;
                  return (
                    <div
                      key={p.value}
                      onClick={() => setSelectedPriority(p.value)}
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
                onClick={() => setShowPriorityModal(false)}
                disabled={submitting}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => handleUpdatePriority(selectedPriority)}
                disabled={submitting || selectedPriority === wo.priority}
              >
                {submitting ? 'Updating...' : `Set Priority to ${selectedPriority}`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Change Status Modal */}
      {showStatusModal && (
        <div className="modal-overlay">
          <div className="modal" style={{ maxWidth: '560px' }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontSize: '20px' }}>🔄</span>
                <h3 style={{ margin: 0 }}>Change Work Order Status: {wo.wo_number}</h3>
              </div>
              <button
                className="btn btn-ghost btn-icon"
                onClick={() => setShowStatusModal(false)}
                disabled={submitting}
              >
                ✕
              </button>
            </div>
            <div className="modal-body">
              <p style={{ color: 'var(--text-secondary)', fontSize: '13px', marginBottom: '14px' }}>
                Current status is <span className="status-badge" data-status={wo.status}>{wo.status}</span>. Select a target status below.
              </p>

              {!isPreservationWo && wo.status === 'In field Submission' && user.role === 'BDO' ? (
                <div style={{
                  padding: '12px',
                  background: 'rgba(14, 165, 233, 0.1)',
                  border: '1px solid rgba(14, 165, 233, 0.3)',
                  borderRadius: 'var(--radius-sm)',
                  fontSize: '13px',
                  color: 'var(--accent-primary)',
                  marginBottom: '14px'
                }}>
                  📍 This work order is assigned for In-field Submission. Per workflow rules, the only allowed status transition is <strong>In field Submitted</strong>.
                </div>
              ) : null}

              {isPreservationWo && isMarkedRfo && !isHodOrManagerStrict && user.role !== 'BDO' ? (
                <div style={{
                  padding: '10px 12px',
                  background: 'rgba(234, 179, 8, 0.1)',
                  border: '1px solid rgba(234, 179, 8, 0.3)',
                  borderRadius: 'var(--radius-sm)',
                  fontSize: '12px',
                  color: 'var(--warning)',
                  marginBottom: '14px',
                  lineHeight: 1.4
                }}>
                  🔒 <em>Per Preservation rules, once a work order is marked RFO, only BDO, BDO Manager, Manager, and HOD can move it back to the CRO dashboard (Follow Up / Pending RFO).</em>
                </div>
              ) : null}

              <div className="form-group">
                <label className="form-label" style={{ fontWeight: 600 }}>Select New Status *</label>
                <select
                  className="form-select"
                  value={targetStatus}
                  onChange={e => setTargetStatus(e.target.value)}
                  style={{ width: '100%' }}
                >
                  <option value="">-- Choose New Status --</option>
                  {!isPreservationWo && wo.status === 'In field Submission' && user.role === 'BDO' ? (
                    <option value="In field Submitted">In field Submitted (Returns to CRO)</option>
                  ) : (
                    <>
                      <optgroup label="Submission & Approvals">
                        <option value="Submitted">Submitted</option>
                        <option value="Re-Submitted">Re-Submitted</option>
                        <option value="Completion, Submitted Only">Completion, Submitted Only</option>
                        <option value="TETP">TETP</option>
                        <option value="Waiting For Conjunction">Waiting For Conjunction</option>
                        <option value="Submitted & No charge on V360">Submitted &amp; No charge on V360</option>
                        <option value="Vendor Submitted, Holding Contractor Invoice">Vendor Submitted, Holding Contractor Invoice</option>
                      </optgroup>
                      {(!isPreservationWo || !isMarkedRfo || isHodOrManagerStrict || user.role === 'BDO') && (
                        <optgroup label="Follow Up (Moves to CRO with Mandatory Note)">
                          <option value="Saved & Follow Up">Saved & Follow Up (⚠️ Mandatory Note for CRO)</option>
                          <option value="Completion, Submitted, and Followup">Completion, Submitted, and Followup (⚠️ Mandatory Note for CRO)</option>
                          <option value="Follow Up">Follow Up</option>
                        </optgroup>
                      )}
                      {isPreservationWo && (isHodOrManagerStrict || user.role === 'BDO') && (
                        <optgroup label="Revert to CRO Dashboard">
                          <option value="Pending RFO">Pending RFO (Reset RFO & Unassign BDO)</option>
                        </optgroup>
                      )}
                      <optgroup label="In-Field Workflow">
                        {(isCro || isAdmin(user.role) || (isPreservationWo && user.role === 'BDO')) && (
                          <option value="In field Submission">In field Submission (Sends to HOD/Manager)</option>
                        )}
                        <option value="In field Submitted">In field Submitted (Returns to CRO)</option>
                      </optgroup>
                      <optgroup label="General Progress">
                        <option value="In Progress">In Progress</option>
                        <option value="Not in Action">Not in Action</option>
                        {isPreservationWo && <option value="Need to Assign">Need to Assign</option>}
                        {isPreservationWo && <option value="Issue">Issue</option>}
                        {(isCro || isAdmin(user.role) || (isPreservationWo && user.role === 'BDO')) && (
                          <option value="RTV">RTV (Returned to Vendor)</option>
                        )}
                      </optgroup>
                    </>
                  )}
                </select>
              </div>

              {/* Dynamic Warning for Cancelled Status */}
              {targetStatus === 'Cancelled' && (
                <div style={{
                  padding: '12px',
                  background: 'rgba(239, 68, 68, 0.12)',
                  border: '1px solid rgba(239, 68, 68, 0.35)',
                  borderRadius: 'var(--radius-sm)',
                  fontSize: '13px',
                  color: 'var(--error)',
                  lineHeight: 1.4,
                  marginBottom: '12px'
                }}>
                  🚫 <strong>Warning:</strong> Marking this work order as <strong>Cancelled</strong> stops active work. Once cancelled, it <strong>can only be revived by HOD or Manager with proper reasoning note</strong>.
                </div>
              )}

              {/* Dynamic Warning for Follow-Up Statuses */}
              {(targetStatus === 'Saved & Follow Up' || targetStatus === 'Completion, Submitted, and Followup') && (
                <div style={{
                  padding: '12px',
                  background: 'rgba(245, 158, 11, 0.12)',
                  border: '1px solid rgba(245, 158, 11, 0.35)',
                  borderRadius: 'var(--radius-sm)',
                  fontSize: '13px',
                  color: 'var(--warning)',
                  lineHeight: 1.4,
                  marginBottom: '12px'
                }}>
                  ⚠️ <strong>Notice:</strong> Changing status to <strong>{targetStatus}</strong> will move this work order to the CRO dashboard. A detailed note/comment explaining the follow-up reason is <strong>mandatory</strong>.
                </div>
              )}

              {/* Dynamic Preservation Issue Classification when changing status to Issue */}
              {isPreservationWo && targetStatus === 'Issue' && (
                <div style={{
                  padding: '12px',
                  background: 'rgba(239, 68, 68, 0.1)',
                  border: '1px solid rgba(239, 68, 68, 0.35)',
                  borderRadius: 'var(--radius-sm)',
                  marginBottom: '12px',
                }}>
                  <label className="form-label" style={{ fontWeight: 700, marginBottom: '8px', display: 'block', color: 'var(--text-primary)' }}>
                    Issue Type *
                  </label>
                  <div style={{ display: 'flex', gap: '10px' }}>
                    <label style={{
                      flex: 1,
                      padding: '10px',
                      borderRadius: '6px',
                      border: `2px solid ${statusIssueType === 'BDO' ? '#f59e0b' : 'var(--border-secondary)'}`,
                      background: statusIssueType === 'BDO' ? 'rgba(245, 158, 11, 0.14)' : 'var(--bg-secondary)',
                      cursor: 'pointer',
                    }}>
                      <input type="radio" name="status_issue_type" value="BDO" checked={statusIssueType === 'BDO'} onChange={() => setStatusIssueType('BDO')} style={{ display: 'none' }} />
                      <div style={{ fontWeight: 700, fontSize: '13px' }}>⚠️ BDO Issue</div>
                      <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Stays with BDO; BDO marks solved to resume</div>
                    </label>
                    <label style={{
                      flex: 1,
                      padding: '10px',
                      borderRadius: '6px',
                      border: `2px solid ${statusIssueType === 'CRO' ? '#ef4444' : 'var(--border-secondary)'}`,
                      background: statusIssueType === 'CRO' ? 'rgba(239, 68, 68, 0.14)' : 'var(--bg-secondary)',
                      cursor: 'pointer',
                    }}>
                      <input type="radio" name="status_issue_type" value="CRO" checked={statusIssueType === 'CRO'} onChange={() => setStatusIssueType('CRO')} style={{ display: 'none' }} />
                      <div style={{ fontWeight: 700, fontSize: '13px' }}>🚨 CRO Issue</div>
                      <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Moves to CRO; BDO locked until solved</div>
                    </label>
                  </div>
                </div>
              )}

              {/* Comment field */}
              <div className="form-group" style={{ margin: 0 }}>
                <label className="form-label" style={{ fontWeight: 600, display: 'flex', justifyContent: 'space-between' }}>
                  <span>
                    {(isPreservationWo && targetStatus === 'Issue')
                      ? 'Mandatory Issue Explanation *'
                      : (targetStatus === 'Saved & Follow Up' || targetStatus === 'Completion, Submitted, and Followup')
                        ? 'Mandatory Note for CRO *'
                        : 'Note / Comment'}
                  </span>
                  {((isPreservationWo && targetStatus === 'Issue') || targetStatus === 'Saved & Follow Up' || targetStatus === 'Completion, Submitted, and Followup') ? (
                    <span style={{ color: 'var(--error)', fontSize: '11px', fontWeight: 600 }}>Required</span>
                  ) : (
                    <span style={{ color: 'var(--text-muted)', fontSize: '11px', fontWeight: 400 }}>Optional</span>
                  )}
                </label>
                <textarea
                  className="form-textarea"
                  rows={3}
                  placeholder={
                    (isPreservationWo && targetStatus === 'Issue')
                      ? "Explain why this work order is being marked as an issue (min 3 chars)..."
                      : (targetStatus === 'Saved & Follow Up' || targetStatus === 'Completion, Submitted, and Followup')
                        ? "Explain what needs to be followed up by the CRO..."
                        : "Add details or reasons for this status change (will be saved in activity timeline)..."
                  }
                  value={statusComment}
                  onChange={e => setStatusComment(e.target.value)}
                  style={{ width: '100%', resize: 'vertical' }}
                />
              </div>
            </div>
            <div className="modal-footer">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setShowStatusModal(false)}
                disabled={submitting}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleChangeStatus}
                disabled={
                  submitting ||
                  !targetStatus ||
                  targetStatus === wo.status ||
                  (isPreservationWo && targetStatus === 'Issue' && statusComment.trim().length < 3) ||
                  ((targetStatus === 'Saved & Follow Up' || targetStatus === 'Completion, Submitted, and Followup') && !statusComment.trim())
                }
              >
                {submitting ? 'Updating...' : `Change Status to ${targetStatus || '...'}`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* In-Field Submission Modal (CRO to HOD) */}
      {showInFieldModal && (
        <div className="modal-overlay">
          <div className="modal" style={{ maxWidth: '520px' }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontSize: '20px' }}>📍</span>
                <h3 style={{ margin: 0 }}>Mark In Field Submission: {wo.wo_number}</h3>
              </div>
              <button
                className="btn btn-ghost btn-icon"
                onClick={() => setShowInFieldModal(false)}
                disabled={submitting}
              >
                ✕
              </button>
            </div>
            <div className="modal-body">
              <p style={{ color: 'var(--text-secondary)', fontSize: '13px', lineHeight: 1.5, marginBottom: '16px' }}>
                This work order will be set to <strong>In field Submission</strong> and sent to the <strong>HOD / BDO Manager</strong> queue for assigning to a BDO.
              </p>
              <div style={{
                padding: '12px',
                background: 'rgba(14, 165, 233, 0.1)',
                border: '1px solid rgba(14, 165, 233, 0.3)',
                borderRadius: 'var(--radius-sm)',
                fontSize: '13px',
                color: 'var(--accent-primary)',
                lineHeight: 1.4,
                marginBottom: '16px'
              }}>
                ℹ️ <strong>Workflow:</strong> Once assigned, the BDO completes the field work and submits it as <strong>In field Submitted</strong>, which returns the work order back to CRO to mark RFO.
              </div>
              <div className="form-group" style={{ margin: 0 }}>
                <label className="form-label" style={{ fontWeight: 600 }}>
                  Notes / Instructions for HOD & BDO <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>(Optional)</span>
                </label>
                <textarea
                  className="form-textarea"
                  rows={3}
                  placeholder="Enter any in-field submission notes, requirements, or instructions..."
                  value={inFieldComment}
                  onChange={e => setInFieldComment(e.target.value)}
                  style={{ width: '100%', resize: 'vertical' }}
                />
              </div>
            </div>
            <div className="modal-footer">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setShowInFieldModal(false)}
                disabled={submitting}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-warning"
                onClick={handleInFieldSubmission}
                disabled={submitting}
              >
                {submitting ? 'Marking...' : 'Confirm: In Field Submission'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Work Type & Approval Amount Modal (CRO, BDO, HOD, Manager, BDO Manager) */}
      {showApprovalModal && (
        <div className="modal-overlay">
          <div className="modal" style={{ maxWidth: '520px' }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontSize: '20px' }}>📝</span>
                <div>
                  <h3 style={{ margin: 0, fontSize: '16px' }}>Work Type & Approval Amount</h3>
                  <p style={{ margin: '2px 0 0', fontSize: '12px', color: 'var(--text-muted)' }}>
                    Editable by CRO, BDO, HOD, Manager, and BDO Manager
                  </p>
                </div>
              </div>
              <button
                className="btn btn-ghost btn-icon"
                onClick={() => setShowApprovalModal(false)}
                disabled={submitting}
              >
                ✕
              </button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-md)' }}>
              {/* Approval Amount */}
              <div className="form-group" style={{ margin: 0 }}>
                <label className="form-label" style={{ fontWeight: 600 }}>Approval Amount ($)</label>
                <div style={{ position: 'relative' }}>
                  <span style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)', fontWeight: 600 }}>$</span>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    className="form-input"
                    placeholder="0.00"
                    value={editApprovalAmount}
                    onChange={e => setEditApprovalAmount(e.target.value)}
                    style={{ paddingLeft: '28px' }}
                  />
                </div>
                <span style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '3px', display: 'block' }}>
                  The amount received when the work order was obtained.
                </span>
              </div>

              {/* Work Type selector */}
              <div className="form-group" style={{ margin: '8px 0 0' }}>
                <label className="form-label" style={{ fontWeight: 600 }}>Work Type ({WORK_ORDER_TYPES.length} Available)</label>
                <div style={{ display: 'flex', gap: '8px', marginBottom: '8px', flexWrap: 'wrap' }}>
                  {['Bid Request', 'Bid Approval', 'Initial Grass Cut', 'Winterization'].map(preset => (
                    <button
                      key={preset}
                      type="button"
                      className={`btn btn-sm ${editWorkType === preset ? 'btn-primary' : 'btn-secondary'}`}
                      onClick={() => setEditWorkType(preset)}
                      style={{ fontSize: '12px', padding: '4px 10px' }}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
                <select
                  className="form-select"
                  value={editWorkType}
                  onChange={e => setEditWorkType(e.target.value)}
                >
                  <option value="">Select Work Type...</option>
                  {editWorkType && !WORK_ORDER_TYPES.includes(editWorkType as any) && (
                    <option value={editWorkType}>{editWorkType} (Current)</option>
                  )}
                  {WORK_ORDER_TYPES.map(type => (
                    <option key={type} value={type}>
                      {type}{['Grass re-cut', 'Initial Grass Cut', 'Snow Removal'].includes(type) ? ' 🌿 (Seasonal)' : ''}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="modal-footer">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setShowApprovalModal(false)}
                disabled={submitting}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleSaveApprovalAmount}
                disabled={submitting}
              >
                {submitting ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Preservation BDO Financials & Bids Modal */}
      {showFinancialsModal && (
        <div className="modal-overlay">
          <div className="modal" style={{ maxWidth: '560px' }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontSize: '20px' }}>💰</span>
                <div>
                  <h3 style={{ margin: 0, fontSize: '16px' }}>
                    {isRdWo ? 'Residential Contractor Payment' : 'Preservation BDO Financials & Bids'}: {wo.wo_number}
                  </h3>
                  <p style={{ margin: '2px 0 0', fontSize: '12px', color: 'var(--text-muted)' }}>
                    {isRdWo
                      ? 'Editable by CRO, HOD, and Manager'
                      : 'Editable by assigned BDO, BDO Manager, HOD, and Manager'}
                  </p>
                </div>
              </div>
              <button
                className="btn btn-ghost btn-icon"
                onClick={() => setShowFinancialsModal(false)}
                disabled={submitting}
              >
                ✕
              </button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-md)' }}>
              {financialsError && (
                <div style={{
                  padding: '10px 14px',
                  background: 'rgba(239, 68, 68, 0.12)',
                  border: '1px solid rgba(239, 68, 68, 0.35)',
                  borderRadius: 'var(--radius-sm)',
                  fontSize: '12.5px',
                  color: 'var(--error)'
                }}>
                  {financialsError}
                </div>
              )}

              <div style={{ display: 'grid', gridTemplateColumns: isRdWo ? '1fr' : '1fr 1fr', gap: '14px' }}>
                {/* Contractor Payment */}
                <div className="form-group" style={{ margin: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '2px' }}>
                    <label className="form-label" style={{ fontWeight: 600, margin: 0 }}>
                      Contractor Payment ($)
                    </label>
                    {canManuallyEditContractorPayment ? (
                      <span style={{ fontSize: '10px', color: '#38bdf8', background: 'rgba(56, 189, 248, 0.15)', padding: '1px 5px', borderRadius: '4px', fontWeight: 600 }}>
                        {isBdo ? 'BDO Edit' : 'Manager Override'}
                      </span>
                    ) : (
                      <span style={{ fontSize: '10px', color: '#94a3b8', background: 'rgba(148, 163, 184, 0.15)', padding: '1px 5px', borderRadius: '4px', fontWeight: 600 }}>
                        🔒 Via Payment Request
                      </span>
                    )}
                  </div>
                  <div style={{ position: 'relative' }}>
                    <span style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)', fontWeight: 600 }}>$</span>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      className="form-input"
                      placeholder="0.00"
                      value={editContractorPayment}
                      onChange={e => setEditContractorPayment(e.target.value)}
                      disabled={!canManuallyEditContractorPayment}
                      style={{
                        paddingLeft: '28px',
                        ...(!canManuallyEditContractorPayment ? { opacity: 0.75, cursor: 'not-allowed', background: 'var(--bg-tertiary)' } : {})
                      }}
                    />
                  </div>
                  <span style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '3px', display: 'block' }}>
                    {canManuallyEditContractorPayment
                      ? `${isBdo ? 'BDO' : 'HOD/Manager'} can edit manually (requires mandatory comment below)`
                      : 'Updated via Accounts & Compliance payment requests. Only HOD/Manager can edit manually.'}
                  </span>
                </div>

                {/* Material Cost (Preservation only) */}
                {!isRdWo && (
                  <div className="form-group" style={{ margin: 0 }}>
                    <label className="form-label" style={{ fontWeight: 600 }}>Material Cost ($)</label>
                    <div style={{ position: 'relative' }}>
                      <span style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)', fontWeight: 600 }}>$</span>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        className="form-input"
                        placeholder="0.00"
                        value={editMaterialCost}
                        onChange={e => setEditMaterialCost(e.target.value)}
                        style={{ paddingLeft: '28px' }}
                      />
                    </div>
                    <span style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '3px', display: 'block' }}>
                      Includes Phone Sell amounts and direct supplies
                    </span>
                  </div>
                )}

                {/* Manual Contractor Payment Comment (if user is HOD/Manager or BDO) */}
                {canManuallyEditContractorPayment && (
                  <div className="form-group" style={{ gridColumn: isRdWo ? '1' : 'span 2', margin: 0 }}>
                    <label className="form-label" style={{ fontWeight: 600 }}>
                      Manual Contractor Payment Comment {editContractorPayment !== String(wo.contractor_payment ?? '') && <span style={{ color: 'var(--error)' }}>*</span>}
                    </label>
                    <textarea
                      className="form-input"
                      rows={2}
                      placeholder={isBdo ? "Mandatory explanation when manually updating Contractor Payment..." : "Mandatory explanation when manually altering Contractor Payment without Accounts & Compliance approval..."}
                      value={contractorPaymentComment}
                      onChange={e => setContractorPaymentComment(e.target.value)}
                    />
                    <span style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px', display: 'block' }}>
                      Recorded in work order history and comments audit trail.
                    </span>
                  </div>
                )}

                {/* Total Expense Preview (Preservation only) */}
                {!isRdWo && (
                  <div style={{
                    gridColumn: 'span 2',
                    padding: '9px 14px',
                    background: 'rgba(245, 158, 11, 0.08)',
                    border: '1px solid rgba(245, 158, 11, 0.25)',
                    borderRadius: 'var(--radius-sm)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    fontSize: '12.5px'
                  }}>
                    <span>💼 <strong>Total Expense Preview:</strong></span>
                    <span style={{ fontWeight: 700, color: '#f59e0b' }}>
                      ${((Number(editContractorPayment) || 0) + (Number(editMaterialCost) || 0)).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                  </div>
                )}

                {!isRdWo && (
                  <>
                    {/* Client Invoice Amount (After Discount) */}
                    <div className="form-group" style={{ margin: 0 }}>
                      <label className="form-label" style={{ fontWeight: 600 }}>Client Invoice Amount (After Discount) ($)</label>
                      <div style={{ position: 'relative' }}>
                        <span style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)', fontWeight: 600 }}>$</span>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          className="form-input"
                          placeholder="0.00"
                          value={editClientInvoiceAmount}
                          onChange={e => setEditClientInvoiceAmount(e.target.value)}
                          style={{ paddingLeft: '28px' }}
                        />
                      </div>
                      <span style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '3px', display: 'block' }}>
                        Amount finally invoiced to client after discount
                      </span>
                    </div>

                    {/* Bid Count */}
                    <div className="form-group" style={{ margin: 0 }}>
                      <label className="form-label" style={{ fontWeight: 600 }}>Bid Count</label>
                      <div style={{ position: 'relative' }}>
                        <span style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)', fontWeight: 600 }}>#</span>
                        <input
                          type="number"
                          step="1"
                          min="0"
                          className="form-input"
                          placeholder="0"
                          value={editBidCount}
                          onChange={e => setEditBidCount(e.target.value)}
                          style={{ paddingLeft: '28px' }}
                        />
                      </div>
                      <span style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '3px', display: 'block' }}>
                        Number of bids submitted
                      </span>
                    </div>

                    {/* Bid Amount */}
                    <div className="form-group" style={{ margin: 0 }}>
                      <label className="form-label" style={{ fontWeight: 600 }}>Bid Amount ($)</label>
                      <div style={{ position: 'relative' }}>
                        <span style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)', fontWeight: 600 }}>$</span>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          className="form-input"
                          placeholder="0.00"
                          value={editBidAmount}
                          onChange={e => setEditBidAmount(e.target.value)}
                          style={{ paddingLeft: '28px' }}
                        />
                      </div>
                      <span style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '3px', display: 'block' }}>
                        Total estimated dollar bid value
                      </span>
                    </div>
                  </>
                )}
              </div>

              {/* Approval Amount if missing on WO */}
              {wo.invoice_amount == null && (
                <div style={{ padding: '12px', background: 'rgba(59, 130, 246, 0.08)', border: '1px solid rgba(59, 130, 246, 0.25)', borderRadius: 'var(--radius-sm)' }}>
                  <label className="form-label" style={{ fontWeight: 600, color: 'var(--accent-primary)' }}>
                    Approval Amount ($) <span style={{ fontWeight: 400, fontSize: '11px' }}>(Not present on WO — you can set it now)</span>
                  </label>
                  <div style={{ position: 'relative' }}>
                    <span style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)', fontWeight: 600 }}>$</span>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      className="form-input"
                      placeholder="0.00"
                      value={editApprovalAmount}
                      onChange={e => setEditApprovalAmount(e.target.value)}
                      style={{ paddingLeft: '28px' }}
                    />
                  </div>
                  <span style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '3px', display: 'block' }}>
                    Initial WO approval amount received
                  </span>
                </div>
              )}
            </div>
            <div className="modal-footer">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setShowFinancialsModal(false)}
                disabled={submitting}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleSaveFinancials}
                disabled={submitting}
              >
                {submitting ? 'Saving...' : 'Save Financials'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mandatory BDO Submission Modal for Preservation */}
      {showSubmitModal && (
        <div className="modal-overlay">
          <div className="modal" style={{ maxWidth: '560px' }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontSize: '20px' }}>📤</span>
                <div>
                  <h3 style={{ margin: 0, fontSize: '16px' }}>Submit Work Order: {wo.wo_number}</h3>
                  <p style={{ margin: '2px 0 0', fontSize: '12px', color: 'var(--text-muted)' }}>
                    Fill mandatory financial details before submission
                  </p>
                </div>
              </div>
              <button
                className="btn btn-ghost btn-icon"
                onClick={() => setShowSubmitModal(false)}
                disabled={submitting}
              >
                ✕
              </button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-md)' }}>
              <div style={{
                padding: '12px 14px',
                background: 'rgba(245, 158, 11, 0.1)',
                border: '1px solid rgba(245, 158, 11, 0.3)',
                borderRadius: 'var(--radius-sm)',
                fontSize: '12.5px',
                lineHeight: 1.45,
                color: '#f59e0b',
                display: 'flex',
                alignItems: 'flex-start',
                gap: '8px'
              }}>
                <span style={{ fontSize: '16px', lineHeight: 1 }}>⚠️</span>
                <div>
                  <strong>Mandatory Requirement:</strong> BDO must fill Client Invoice Amount (After Discount), Bid Count, and Bid Amount before submitting this Preservation work order (enter 0 if none). Contractor Payment is updated via Payment Requests to Accounts &amp; Compliance.
                </div>
              </div>

              {submitError && (
                <div style={{
                  padding: '10px 14px',
                  background: 'rgba(239, 68, 68, 0.12)',
                  border: '1px solid rgba(239, 68, 68, 0.35)',
                  borderRadius: 'var(--radius-sm)',
                  fontSize: '12.5px',
                  color: 'var(--error)'
                }}>
                  {submitError}
                </div>
              )}

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px' }}>
                {/* Contractor Payment */}
                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label" style={{ fontWeight: 600 }}>
                    Contractor Payment ($)
                  </label>
                  <div style={{ position: 'relative' }}>
                    <span style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)', fontWeight: 600 }}>$</span>
                    <input
                      type="text"
                      className="form-input"
                      readOnly
                      disabled
                      value={wo.contractor_payment != null ? Number(wo.contractor_payment).toFixed(2) : '0.00'}
                      style={{ paddingLeft: '28px', opacity: 0.85, background: 'var(--bg-tertiary)' }}
                    />
                  </div>
                  <span style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '3px', display: 'block' }}>
                    From approved Payment Requests
                  </span>
                </div>

                {/* Client Invoice Amount (After Discount) */}
                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label" style={{ fontWeight: 600 }}>
                    Client Invoice Amount (After Discount) ($) <span style={{ color: 'var(--error)' }}>*</span>
                  </label>
                  <div style={{ position: 'relative' }}>
                    <span style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)', fontWeight: 600 }}>$</span>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      className="form-input"
                      placeholder="0.00"
                      value={editClientInvoiceAmount}
                      onChange={e => setEditClientInvoiceAmount(e.target.value)}
                      style={{ paddingLeft: '28px' }}
                      required
                    />
                  </div>
                  <span style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '3px', display: 'block' }}>
                    Final client invoice after discount (0 if none)
                  </span>
                </div>

                {/* Bid Count */}
                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label" style={{ fontWeight: 600 }}>
                    Bid Count <span style={{ color: 'var(--error)' }}>*</span>
                  </label>
                  <div style={{ position: 'relative' }}>
                    <span style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)', fontWeight: 600 }}>#</span>
                    <input
                      type="number"
                      step="1"
                      min="0"
                      className="form-input"
                      placeholder="0"
                      value={editBidCount}
                      onChange={e => setEditBidCount(e.target.value)}
                      style={{ paddingLeft: '28px' }}
                      required
                    />
                  </div>
                  <span style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '3px', display: 'block' }}>
                    Number of bids submitted (0 if none)
                  </span>
                </div>

                {/* Bid Amount */}
                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label" style={{ fontWeight: 600 }}>
                    Bid Amount ($) <span style={{ color: 'var(--error)' }}>*</span>
                  </label>
                  <div style={{ position: 'relative' }}>
                    <span style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)', fontWeight: 600 }}>$</span>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      className="form-input"
                      placeholder="0.00"
                      value={editBidAmount}
                      onChange={e => setEditBidAmount(e.target.value)}
                      style={{ paddingLeft: '28px' }}
                      required
                    />
                  </div>
                  <span style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '3px', display: 'block' }}>
                    Total dollar bid value (0 if none)
                  </span>
                </div>
              </div>

              {/* If Approval Amount is not present on WO, BDO can enter it before submission */}
              {wo.invoice_amount == null && (
                <div style={{ padding: '12px', background: 'rgba(59, 130, 246, 0.08)', border: '1px solid rgba(59, 130, 246, 0.25)', borderRadius: 'var(--radius-sm)' }}>
                  <label className="form-label" style={{ fontWeight: 600, color: 'var(--accent-primary)' }}>
                    Approval Amount ($) <span style={{ fontWeight: 400, fontSize: '11px' }}>(Optional: Approval amount was not set when WO was created)</span>
                  </label>
                  <div style={{ position: 'relative' }}>
                    <span style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)', fontWeight: 600 }}>$</span>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      className="form-input"
                      placeholder="0.00"
                      value={editApprovalAmount}
                      onChange={e => setEditApprovalAmount(e.target.value)}
                      style={{ paddingLeft: '28px' }}
                    />
                  </div>
                  <span style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '3px', display: 'block' }}>
                    Initial approval amount received with WO
                  </span>
                </div>
              )}
            </div>
            <div className="modal-footer">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setShowSubmitModal(false)}
                disabled={submitting}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleConfirmSubmit}
                disabled={submitting}
              >
                {submitting ? 'Submitting...' : 'Confirm & Submit Work Order'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Address Modal */}
      {showAddressEditModal && (
        <div className="modal-backdrop">
          <div className="modal-card" style={{ maxWidth: '520px' }}>
            <div className="modal-header">
              <h2 className="modal-title" style={{ fontSize: '16px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span>📍</span> Edit Property Address
              </h2>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => setShowAddressEditModal(false)}
                disabled={submitting}
              >
                ✕
              </button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <p style={{ margin: 0, fontSize: '13px', color: 'var(--text-secondary)' }}>
                Update the physical property address for Work Order <strong>{wo.wo_number}</strong>.
              </p>
              <div className="form-group" style={{ margin: 0 }}>
                <label className="form-label" style={{ fontWeight: 600 }}>
                  Property Address
                </label>
                <input
                  type="text"
                  className="form-input"
                  placeholder="e.g. 126 COLT CT JASPER, GA 30143"
                  value={editAddressValue}
                  onChange={e => setEditAddressValue(e.target.value)}
                  autoFocus
                />
              </div>
            </div>
            <div className="modal-footer">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setShowAddressEditModal(false)}
                disabled={submitting}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleSaveAddress}
                disabled={submitting || !editAddressValue.trim()}
              >
                {submitting ? 'Saving...' : 'Save Address'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Cancel Work Order Modal */}
      {showCancelModal && !(isPreservationWo && user?.role === 'BDO') && (
        <div className="modal-overlay">
          <div className="modal-dialog" onClick={e => e.stopPropagation()} style={{ maxWidth: '480px' }}>
            <div className="modal-header">
              <h3 style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--error)' }}>
                <span>🚫</span> {isHodOrManagerStrict ? 'Cancel Work Order' : 'Request Cancellation'}
              </h3>
              <button className="btn btn-ghost btn-sm" onClick={() => setShowCancelModal(false)}>✕</button>
            </div>
            <div className="modal-body">
              <div style={{
                padding: '12px 14px',
                background: 'rgba(239, 68, 68, 0.1)',
                border: '1px solid rgba(239, 68, 68, 0.25)',
                borderRadius: 'var(--radius-sm)',
                fontSize: '13px',
                color: 'var(--error)',
                lineHeight: 1.5,
                marginBottom: '16px'
              }}>
                {isHodOrManagerStrict
                  ? <>⚠️ <strong>Important Notice:</strong> You are about to cancel Work Order <strong>{wo.wo_number}</strong>. Once cancelled, it can only be reinstated by HOD, Manager, or BDO Manager with a proper reasoning note.</>
                  : <>📋 <strong>Cancellation Request:</strong> You are requesting cancellation for Work Order <strong>{wo.wo_number}</strong>. This will be sent to HOD, Manager, or BDO Manager for approval. A proper reason is required.</>
                }
              </div>

              <div className="form-group" style={{ margin: 0 }}>
                <label className="form-label" style={{ fontWeight: 600 }}>
                  Reason for Cancellation <span style={{ color: 'var(--error)' }}>* (Required)</span>
                </label>
                <textarea
                  className="form-textarea"
                  rows={3}
                  placeholder="e.g., Client cancelled request, duplicate entry, incorrect property address..."
                  value={cancelReason}
                  onChange={e => setCancelReason(e.target.value)}
                  style={{ width: '100%', resize: 'vertical' }}
                  autoFocus
                />
              </div>
            </div>
            <div className="modal-footer">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setShowCancelModal(false)}
                disabled={submitting}
              >
                Keep Active
              </button>
              <button
                type="button"
                className={`btn ${isHodOrManagerStrict ? 'btn-danger' : 'btn-warning'}`}
                onClick={handleCancelWorkOrder}
                disabled={submitting || !cancelReason.trim()}
              >
                {submitting ? 'Submitting...' : isHodOrManagerStrict ? 'Confirm Cancel Work Order' : 'Submit Cancellation Request'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Approve Cancellation Request Modal */}
      {showApproveCancelModal && wo.pending_cancellation && (
        <div className="modal-overlay">
          <div className="modal-dialog" onClick={e => e.stopPropagation()} style={{ maxWidth: '500px' }}>
            <div className="modal-header">
              <h3 style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--error)' }}>
                <span>✅</span> Approve Cancellation Request
              </h3>
              <button className="btn btn-ghost btn-sm" onClick={() => setShowApproveCancelModal(false)}>✕</button>
            </div>
            <div className="modal-body">
              <div style={{ padding: '12px 14px', background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.2)', borderRadius: 'var(--radius-sm)', fontSize: '13px', marginBottom: '16px' }}>
                <div><strong>Requested by:</strong> {wo.pending_cancellation.requested_by_name} ({wo.pending_cancellation.requested_by_role})</div>
                <div style={{ marginTop: '4px' }}><strong>Reason:</strong> {wo.pending_cancellation.reason}</div>
                <div style={{ marginTop: '4px', fontSize: '12px', color: 'var(--text-muted)' }}>Submitted: {formatUtcMinus5DateTime(wo.pending_cancellation.created_at, { shortTz: true })}</div>
              </div>
              <p style={{ fontSize: '13px', color: 'var(--text-secondary)', marginBottom: '12px' }}>
                Approving will mark <strong>{wo.wo_number}</strong> as Cancelled. It can be reinstated later if needed.
              </p>
              <div className="form-group" style={{ margin: 0 }}>
                <label className="form-label" style={{ fontWeight: 600 }}>Approval Note <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>(Optional)</span></label>
                <textarea
                  className="form-textarea"
                  rows={2}
                  placeholder="Add any approval note..."
                  value={approveCancelNote}
                  onChange={e => setApproveCancelNote(e.target.value)}
                  style={{ width: '100%', resize: 'vertical' }}
                />
              </div>
            </div>
            <div className="modal-footer">
              <button type="button" className="btn btn-secondary" onClick={() => setShowApproveCancelModal(false)} disabled={submitting}>Close</button>
              <button type="button" className="btn btn-danger" onClick={handleApproveCancel} disabled={submitting}>
                {submitting ? 'Approving...' : 'Approve & Cancel Work Order'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reinstate / Reject Cancel Modal */}
      {showReinstateModal && (
        <div className="modal-overlay">
          <div className="modal-dialog" onClick={e => e.stopPropagation()} style={{ maxWidth: '500px' }}>
            <div className="modal-header">
              <h3 style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--accent-primary)' }}>
                <span>🔄</span> {isCancelled ? 'Reinstate Work Order' : 'Reject Cancellation Request'}
              </h3>
              <button className="btn btn-ghost btn-sm" onClick={() => setShowReinstateModal(false)}>✕</button>
            </div>
            <div className="modal-body">
              <div style={{ padding: '12px 14px', background: 'rgba(59,130,246,0.08)', border: '1px solid rgba(59,130,246,0.2)', borderRadius: 'var(--radius-sm)', fontSize: '13px', color: 'var(--accent-primary-hover)', lineHeight: 1.5, marginBottom: '16px' }}>
                {isCancelled
                  ? <>ℹ️ <strong>Reinstatement:</strong> You are reinstating Work Order <strong>{wo.wo_number}</strong>. This restores it back to active workflows.</>
                  : <>↩️ <strong>Reject Request:</strong> You are rejecting the cancellation request for Work Order <strong>{wo.wo_number}</strong>. The WO will remain in its current status.</>
                }
              </div>

              {wo.pending_cancellation && !isCancelled && (
                <div style={{ padding: '10px 12px', background: 'rgba(239,68,68,0.06)', border: '1px solid rgba(239,68,68,0.15)', borderRadius: 'var(--radius-sm)', fontSize: '12px', marginBottom: '14px' }}>
                  <strong>Pending request by {wo.pending_cancellation.requested_by_name}:</strong> "{wo.pending_cancellation.reason}"
                </div>
              )}

              <div className="form-group" style={{ marginBottom: '14px' }}>
                <label className="form-label" style={{ fontWeight: 600 }}>
                  Reasoning Note * <span style={{ color: 'var(--error)' }}>(Mandatory)</span>
                </label>
                <textarea
                  className="form-textarea"
                  rows={3}
                  required
                  placeholder={isCancelled ? 'Explain why this WO is being reinstated...' : 'Explain why the cancellation request is being rejected...'}
                  value={reinstateReason}
                  onChange={e => setReinstateReason(e.target.value)}
                  style={{ width: '100%', resize: 'vertical' }}
                  autoFocus
                />
              </div>

              {isCancelled && (
                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label" style={{ fontWeight: 600 }}>Restore Status To</label>
                  <select
                    className="form-select"
                    value={reinstateTargetStatus}
                    onChange={e => setReinstateTargetStatus(e.target.value)}
                    style={{ width: '100%' }}
                  >
                    {previousStatusBeforeCancel && previousStatusBeforeCancel !== 'Cancelled' && (
                      <option value={previousStatusBeforeCancel}>Restore Previous: {previousStatusBeforeCancel}</option>
                    )}
                    <option value="Need to Assign">Need to Assign (Default)</option>
                    <option value="Not in Action">Not in Action (Assigned to BDO)</option>
                    <option value="In Progress">In Progress</option>
                    <option value="Pending RFO">Pending RFO</option>
                    <option value="In field Submission">In field Submission</option>
                    <option value="Issue">Issue</option>
                  </select>
                </div>
              )}
            </div>
            <div className="modal-footer">
              <button type="button" className="btn btn-secondary" onClick={() => setShowReinstateModal(false)} disabled={submitting}>Close</button>
              <button type="button" className="btn btn-primary" onClick={handleReinstate} disabled={submitting || !reinstateReason.trim()}>
                {submitting ? 'Submitting...' : isCancelled ? 'Confirm Reinstate Work Order' : 'Confirm Reject Request'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Legacy Revive Modal (kept for back-compat) */}
      {showReviveModal && (
        <div className="modal-overlay">
          <div className="modal-dialog" onClick={e => e.stopPropagation()} style={{ maxWidth: '480px' }}>
            <div className="modal-header">
              <h3 style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--accent-primary)' }}>
                <span>🔄</span> Revive Work Order
              </h3>
              <button className="btn btn-ghost btn-sm" onClick={() => setShowReviveModal(false)}>✕</button>
            </div>
            <div className="modal-body">
              <div className="form-group" style={{ marginBottom: '14px' }}>
                <label className="form-label" style={{ fontWeight: 600 }}>Reasoning Note * <span style={{ color: 'var(--error)' }}>(Mandatory)</span></label>
                <textarea className="form-textarea" rows={3} required placeholder="Explain why this work order is being revived..." value={reviveReason} onChange={e => setReviveReason(e.target.value)} style={{ width: '100%', resize: 'vertical' }} autoFocus />
              </div>
              <div className="form-group" style={{ margin: 0 }}>
                <label className="form-label" style={{ fontWeight: 600 }}>Restore Status To</label>
                <select className="form-select" value={reviveTargetStatus} onChange={e => setReviveTargetStatus(e.target.value)} style={{ width: '100%' }}>
                  {previousStatusBeforeCancel && previousStatusBeforeCancel !== 'Cancelled' && (
                    <option value={previousStatusBeforeCancel}>Restore Previous: {previousStatusBeforeCancel}</option>
                  )}
                  <option value="Need to Assign">Need to Assign (Default)</option>
                  <option value="Not in Action">Not in Action</option>
                  <option value="In Progress">In Progress</option>
                </select>
              </div>
            </div>
            <div className="modal-footer">
              <button type="button" className="btn btn-secondary" onClick={() => setShowReviveModal(false)} disabled={submitting}>Close</button>
              <button type="button" className="btn btn-primary" onClick={handleReviveWorkOrder} disabled={submitting || !reviveReason.trim()}>
                {submitting ? 'Reviving...' : 'Confirm Revive Work Order'}
              </button>
            </div>
          </div>
        </div>
      )}


      {/* General Issue Flag Modal */}
      {showGeneralIssueModal && (
        <div className="modal-overlay">
          <div className="modal" style={{ maxWidth: '520px', borderColor: 'rgba(239, 68, 68, 0.4)' }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontSize: '20px' }}>⚠️</span>
                <h3 style={{ margin: 0, color: 'var(--text-red-soft)' }}>Mark Work Order as Issue</h3>
              </div>
              <button className="btn btn-ghost btn-icon" onClick={() => setShowGeneralIssueModal(false)}>✕</button>
            </div>
            <div className="modal-body">
              <p style={{ color: 'var(--text-secondary)', fontSize: '13px', marginBottom: '14px' }}>
                Flagging an issue indicates unexpected on-site blockers, contractor delays, or permit complications. You must provide clear reasoning.
              </p>
              <div className="form-group">
                <label className="form-label" style={{ fontWeight: 600 }}>Issue Reason * (Required)</label>
                <textarea
                  className="form-textarea"
                  rows={4}
                  placeholder="Explain the issue encountered..."
                  value={generalIssueReason}
                  onChange={e => setGeneralIssueReason(e.target.value)}
                />
              </div>
            </div>
            <div className="modal-footer">
              <button className="btn btn-secondary" onClick={() => setShowGeneralIssueModal(false)}>Cancel</button>
              <button
                className="btn btn-danger"
                disabled={submitting || generalIssueReason.trim().length < 5}
                onClick={handleFlagGeneralIssue}
              >
                {submitting ? 'Marking...' : '⚠️ Flag as Issue'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* General Issue Resolve Modal */}
      {showResolveGeneralIssueModal && (
        <div className="modal-overlay">
          <div className="modal" style={{ maxWidth: '520px', borderColor: 'rgba(16, 185, 129, 0.4)' }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontSize: '20px' }}>✅</span>
                <h3 style={{ margin: 0, color: '#10b981' }}>Resolve Issue & Mark Active</h3>
              </div>
              <button className="btn btn-ghost btn-icon" onClick={() => setShowResolveGeneralIssueModal(false)}>✕</button>
            </div>
            <div className="modal-body">
              <div className="form-group">
                <label className="form-label" style={{ fontWeight: 600 }}>Resolution Comment * (Required)</label>
                <textarea
                  className="form-textarea"
                  rows={4}
                  placeholder="Explain how the issue was fixed..."
                  value={resolveGeneralIssueComment}
                  onChange={e => setResolveGeneralIssueComment(e.target.value)}
                />
              </div>
            </div>
            <div className="modal-footer">
              <button className="btn btn-secondary" onClick={() => setShowResolveGeneralIssueModal(false)}>Cancel</button>
              <button
                className="btn btn-primary"
                disabled={submitting || !resolveGeneralIssueComment.trim()}
                onClick={handleResolveGeneralIssue}
              >
                {submitting ? 'Updating...' : '✅ Mark Active'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Client Pay Date Modal */}
      {showPayDateModal && (
        <div className="modal-overlay">
          <div className="modal" style={{ maxWidth: '480px' }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontSize: '20px' }}>💵</span>
                <h3 style={{ margin: 0 }}>Client Pay Date</h3>
              </div>
              <button className="btn btn-ghost btn-icon" onClick={() => setShowPayDateModal(false)}>✕</button>
            </div>
            <div className="modal-body">
              <div className="form-row" style={{ marginBottom: '14px' }}>
                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label">Pay Date *</label>
                  <input
                    type="date"
                    className="form-input"
                    value={clientPayDate}
                    onChange={e => setClientPayDate(e.target.value)}
                  />
                </div>
                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label">Date Type</label>
                  <select className="form-select" value={clientPayDateType} onChange={e => setClientPayDateType(e.target.value as any)}>
                    <option value="Expected">Expected (Estimated)</option>
                    <option value="Confirmed">Confirmed (Officially Scheduled)</option>
                  </select>
                </div>
              </div>
              <div className="form-group" style={{ margin: 0 }}>
                <label className="form-label">Notes</label>
                <input
                  type="text"
                  className="form-input"
                  placeholder="e.g. Invoiced Net 30, expected 15th"
                  value={clientPayDateNotes}
                  onChange={e => setClientPayDateNotes(e.target.value)}
                />
              </div>
            </div>
            <div className="modal-footer">
              <button className="btn btn-secondary" onClick={() => setShowPayDateModal(false)}>Cancel</button>
              <button
                className="btn btn-primary"
                disabled={submitting || !clientPayDate}
                onClick={handleSaveClientPayDate}
              >
                {submitting ? 'Saving...' : 'Save Client Pay Date'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Payment Request Modal */}
      {showPaymentModal && !isBdoInPreservation && (
        <div className="modal-overlay">
          <div className="modal" style={{ maxWidth: '540px' }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontSize: '20px' }}>💳</span>
                <h3 style={{ margin: 0 }}>Request Payment from Account & Compliance</h3>
              </div>
              <button className="btn btn-ghost btn-icon" onClick={() => setShowPaymentModal(false)}>✕</button>
            </div>
            <div className="modal-body">
              {paymentSessionExpired && (
                <PaymentSessionRecovery userId={user?.id} onRecovered={() => setPaymentSessionExpired(false)} />
              )}
              <p style={{ color: 'var(--text-secondary)', fontSize: '13px', marginBottom: '14px', lineHeight: 1.4 }}>
                Request advance, partial, or final payment. This request is queued for Account & Compliance review and optional consolidated batch notification to the LLC investor.
              </p>
              <div className="form-row" style={{ marginBottom: '12px' }}>
                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label">Payment Category *</label>
                  <select className="form-select" value={paymentCategory} onChange={e => setPaymentCategory(e.target.value as any)}>
                    <option value="Advance payment">Advance payment</option>
                    <option value="Partial payment">Partial payment</option>
                    <option value="Final Payment">Final Payment</option>
                  </select>
                </div>
                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label">Amount ($) *</label>
                  <input
                    type="number"
                    step="0.01"
                    className="form-input"
                    placeholder="e.g. 500.00"
                    value={paymentAmount}
                    onChange={e => setPaymentAmount(e.target.value)}
                  />
                </div>
              </div>
              <div className="form-row" style={{ marginBottom: '12px' }}>
                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label">Payee Name *</label>
                  <input
                    type="text"
                    className="form-input"
                    placeholder="e.g. Apex Trades or Crew Leader"
                    value={paymentPayeeName}
                    onChange={e => setPaymentPayeeName(e.target.value)}
                  />
                </div>
                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label">Payee Role</label>
                  <select className="form-select" value={paymentPayeeRole} onChange={e => setPaymentPayeeRole(e.target.value)}>
                    <option value="Contractor">Contractor</option>
                    <option value="Crew">Crew</option>
                    <option value="Vendor">Vendor</option>
                    <option value="Other">Other</option>
                  </select>
                </div>
              </div>
              <div className="form-row" style={{ marginBottom: '12px' }}>
                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label">Payment Method</label>
                  <select className="form-select" value={paymentMethod} onChange={e => setPaymentMethod(e.target.value)}>
                    <option value="Zelle">Zelle</option>
                    <option value="Check">Check</option>
                    <option value="ACH / Direct Deposit">ACH / Direct Deposit</option>
                    <option value="Wire Transfer">Wire Transfer</option>
                    <option value="CashApp / Venmo">CashApp / Venmo</option>
                    <option value="Cash">Cash</option>
                  </select>
                </div>
                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label">Payment Details / Account</label>
                  <input
                    type="text"
                    className="form-input"
                    placeholder="e.g. Zelle phone / account #"
                    value={paymentDetails}
                    onChange={e => setPaymentDetails(e.target.value)}
                  />
                </div>
              </div>
              <div className="form-group" style={{ marginBottom: '14px' }}>
                <label className="form-label">Notes / Payment Purpose</label>
                <textarea
                  className="form-textarea"
                  rows={2}
                  placeholder="e.g. Advance for lumber materials..."
                  value={paymentNotes}
                  onChange={e => setPaymentNotes(e.target.value)}
                />
              </div>
              <div style={{
                padding: '10px 14px',
                borderRadius: '6px',
                background: 'rgba(59, 130, 246, 0.08)',
                border: '1px solid rgba(59, 130, 246, 0.25)',
                display: 'flex',
                alignItems: 'flex-start',
                gap: '10px'
              }}>
                <span style={{ fontSize: '18px', lineHeight: 1 }}>⏳</span>
                <div style={{ fontSize: '12px', color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                  <strong style={{ color: 'var(--text-primary)' }}>Stored in Disbursal Queue:</strong> This request is placed in the <strong>Payment Requests & Disbursal Queue</strong> with status <code>QUEUED</code>. No email is sent upon creation. Emails to the LLC Investor/Owner and Account & Compliance will be dispatched once processed (single or batch) from the Payment Requests & Disbursal Queue.
                </div>
              </div>
            </div>
            <div className="modal-footer">
              <button className="btn btn-secondary" onClick={() => setShowPaymentModal(false)}>Cancel</button>
              <button
                className="btn btn-primary"
                disabled={submitting || paymentSessionExpired || !paymentAmount || !paymentPayeeName.trim()}
                onClick={handleCreatePaymentRequest}
              >
                {submitting ? 'Adding to Queue...' : '💳 Add to Payment Queue'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Phone Sell Modal (Sell Only with PDF/Image Upload) */}
      {showPhoneSellModal && !isBdoInPreservation && (
        <div className="modal-overlay">
          <div className="modal" style={{ maxWidth: '520px' }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontSize: '20px' }}>📱</span>
                <h3 style={{ margin: 0 }}>Record Phone Sell</h3>
              </div>
              <button className="btn btn-ghost btn-icon" onClick={() => setShowPhoneSellModal(false)}>✕</button>
            </div>
            <div className="modal-body">
              <div className="form-row" style={{ marginBottom: '12px' }}>
                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label">Amount ($) *</label>
                  <input
                    type="number"
                    step="0.01"
                    className="form-input"
                    placeholder="e.g. 150.00"
                    value={phoneSellAmount}
                    onChange={e => setPhoneSellAmount(e.target.value)}
                  />
                </div>
                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label">Receipt Reference</label>
                  <input
                    type="text"
                    className="form-input"
                    placeholder="e.g. Lowe's Receipt #9281"
                    value={phoneSellReceipt}
                    onChange={e => setPhoneSellReceipt(e.target.value)}
                  />
                </div>
              </div>
              <div className="form-group" style={{ marginBottom: '12px' }}>
                <label className="form-label">Item Description *</label>
                <input
                  type="text"
                  className="form-input"
                  placeholder="e.g. Replacement lockbox and deadbolt hardware"
                  value={phoneSellDesc}
                  onChange={e => setPhoneSellDesc(e.target.value)}
                />
              </div>

              {/* Receipt File Upload */}
              <div className="form-group" style={{ marginBottom: '12px' }}>
                <label className="form-label" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span>Upload Receipt (PDF or Image)</span>
                  {phoneSellReceiptFile && (
                    <span style={{ color: '#10b981', fontSize: '11px', fontWeight: 600 }}>
                      ✓ {(phoneSellReceiptFile.size / 1024).toFixed(1)} KB
                    </span>
                  )}
                </label>
                <div style={{
                  border: '1px dashed var(--border-primary)',
                  borderRadius: 'var(--radius-md)',
                  padding: '10px 14px',
                  background: 'var(--bg-secondary)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '10px'
                }}>
                  <input
                    type="file"
                    id="detailPhoneSellFileInput"
                    accept="application/pdf,image/*"
                    style={{ display: 'none' }}
                    onChange={e => {
                      if (e.target.files && e.target.files[0]) {
                        setPhoneSellReceiptFile(e.target.files[0]);
                      }
                    }}
                  />
                  <label
                    htmlFor="detailPhoneSellFileInput"
                    className="btn btn-secondary btn-sm"
                    style={{ cursor: 'pointer', margin: 0 }}
                  >
                    📁 Choose PDF or Image...
                  </label>
                  {phoneSellReceiptFile ? (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span style={{ fontSize: '12px', color: 'var(--text-primary)', maxWidth: '200px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {phoneSellReceiptFile.name}
                      </span>
                      <button
                        type="button"
                        className="btn btn-ghost btn-icon btn-sm"
                        onClick={() => setPhoneSellReceiptFile(null)}
                      >
                        ✕
                      </button>
                    </div>
                  ) : (
                    <span style={{ fontSize: '11px', color: 'var(--text-tertiary)' }}>
                      Supports .pdf, .jpg, .png, .webp (max 25MB)
                    </span>
                  )}
                </div>
              </div>

              <div className="form-group" style={{ marginBottom: '12px' }}>
                <label className="form-label">Notes</label>
                <input
                  type="text"
                  className="form-input"
                  placeholder="e.g. Authorized by owner, picked up at supply warehouse"
                  value={phoneSellNotes}
                  onChange={e => setPhoneSellNotes(e.target.value)}
                />
              </div>
            </div>
            <div className="modal-footer">
              <button className="btn btn-secondary" onClick={() => setShowPhoneSellModal(false)}>Cancel</button>
              <button
                className="btn btn-primary"
                disabled={submitting || uploadingReceipt || !phoneSellDesc.trim() || !phoneSellAmount}
                onClick={handleCreatePhoneSell}
              >
                {uploadingReceipt ? 'Uploading Receipt...' : submitting ? 'Saving...' : 'Record Phone Sell'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Child Work Order Modal (Residential Development) */}
      {showChildWoModal && (
        <div className="modal-overlay">
          <div className="modal" style={{ maxWidth: '560px' }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontSize: '20px' }}>👶</span>
                <div>
                  <h3 style={{ margin: 0 }}>Create Child Work Order</h3>
                  <span style={{ fontSize: '11px', color: 'var(--text-tertiary)' }}>
                    Master Project: #{wo?.wo_number} · {wo?.address}
                  </span>
                </div>
              </div>
              <button className="btn btn-ghost btn-icon" onClick={() => setShowChildWoModal(false)}>✕</button>
            </div>
            <div className="modal-body">
              <div style={{
                padding: '10px 12px',
                background: 'rgba(99, 102, 241, 0.1)',
                border: '1px solid rgba(99, 102, 241, 0.25)',
                borderRadius: 'var(--radius-md)',
                fontSize: '12px',
                color: 'var(--text-indigo-soft)',
                marginBottom: '14px'
              }}>
                This child work order inherits the property address, client, operating LLC, and resident information from Master Project #{wo?.wo_number}. It operates through its own 6-stage RD pipeline.
              </div>

              <div className="form-row" style={{ marginBottom: '12px' }}>
                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label">Child WO Number *</label>
                  <input
                    type="text"
                    className="form-input"
                    value={childWoNumber}
                    onChange={e => setChildWoNumber(e.target.value)}
                    placeholder="e.g. WO-10023-C1"
                  />
                </div>
                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label">Budget / Approval Amount ($)</label>
                  <input
                    type="number"
                    step="0.01"
                    className="form-input"
                    value={childBudget}
                    onChange={e => setChildBudget(e.target.value)}
                    placeholder="e.g. 2500.00"
                  />
                </div>
              </div>

              <div className="form-group" style={{ marginBottom: '12px' }}>
                <label className="form-label">Scope / Trade Title *</label>
                <input
                  type="text"
                  className="form-input"
                  value={childScope}
                  onChange={e => setChildScope(e.target.value)}
                  placeholder="e.g. Phase 2: Rough Plumbing or Supplemental Drywall Repair"
                />
              </div>

              <div className="form-row" style={{ marginBottom: '12px' }}>
                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label">Work Type</label>
                  <input
                    type="text"
                    className="form-input"
                    value={childWorkType}
                    onChange={e => setChildWorkType(e.target.value)}
                    placeholder="e.g. Residential Construction"
                  />
                </div>
                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label">Priority</label>
                  <select className="form-select" value={childPriority} onChange={e => setChildPriority(e.target.value)}>
                    <option value="Low">Low</option>
                    <option value="Medium">Medium</option>
                    <option value="High">High</option>
                    <option value="Urgent">Urgent</option>
                  </select>
                </div>
              </div>

              <div className="form-row" style={{ marginBottom: '12px' }}>
                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label">Target Due Date</label>
                  <input
                    type="date"
                    className="form-input"
                    value={childDueDate}
                    onChange={e => setChildDueDate(e.target.value)}
                  />
                </div>
                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label">Assign Contractor (Optional)</label>
                  <select
                    className="form-select"
                    value={childContractorId}
                    onChange={e => setChildContractorId(e.target.value)}
                  >
                    <option value="">-- Select Contractor --</option>
                    {contractorsList.map((c: any) => (
                      <option key={c.id} value={c.id}>
                        {c.name} {c.trade ? `(${c.trade})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="form-group" style={{ marginBottom: '14px' }}>
                <label className="form-label">Scope Notes / Instructions</label>
                <textarea
                  className="form-input"
                  rows={2}
                  value={childComment}
                  onChange={e => setChildComment(e.target.value)}
                  placeholder="Specific instructions or notes for this child scope..."
                />
              </div>
            </div>
            <div className="modal-footer">
              <button className="btn btn-secondary" onClick={() => setShowChildWoModal(false)}>Cancel</button>
              <button
                className="btn btn-primary"
                disabled={creatingChild || !childWoNumber.trim() || !childScope.trim()}
                onClick={handleCreateChildWo}
              >
                {creatingChild ? 'Creating...' : 'Create Child Work Order ➔'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Update Due Date (ECD Approved Date) Modal */}
      {showEcdModal && (
        <div className="modal-overlay">
          <div className="modal" style={{ maxWidth: '520px' }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontSize: '20px' }}>📅</span>
                <div>
                  <h3 style={{ margin: 0, fontSize: '16px' }}>Update Due Date (ECD Approved Date)</h3>
                  <p style={{ margin: '2px 0 0', fontSize: '12px', color: 'var(--text-muted)' }}>
                    WO: {wo.wo_number} · Initial Due Date: {formatDate(wo.initial_due_date || wo.due_date)}
                  </p>
                </div>
              </div>
              <button
                className="btn btn-ghost btn-icon"
                onClick={() => setShowEcdModal(false)}
                disabled={submitting}
              >
                ✕
              </button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-md)' }}>
              <div style={{
                padding: '10px 14px',
                background: 'rgba(56, 189, 248, 0.08)',
                border: '1px solid rgba(56, 189, 248, 0.25)',
                borderRadius: 'var(--radius-sm)',
                fontSize: '12.5px',
                color: 'var(--text-secondary)'
              }}>
                ℹ️ <strong>Initial Client Due Date will not be changed.</strong> The ECD Approved Date will be the new due date permitted by the client. A comment detailing client permission is mandatory.
              </div>

              {ecdError && (
                <div style={{
                  padding: '10px 14px',
                  background: 'rgba(239, 68, 68, 0.12)',
                  border: '1px solid rgba(239, 68, 68, 0.35)',
                  borderRadius: 'var(--radius-sm)',
                  fontSize: '12.5px',
                  color: 'var(--error)'
                }}>
                  {ecdError}
                </div>
              )}

              <div className="form-group" style={{ margin: 0 }}>
                <label className="form-label" style={{ fontWeight: 600 }}>
                  ECD Approved Date <span style={{ color: 'var(--error)' }}>*</span>
                </label>
                <input
                  type="date"
                  className="form-input"
                  value={ecdDate}
                  onChange={e => setEcdDate(e.target.value)}
                  required
                />
              </div>

              <div className="form-group" style={{ margin: 0 }}>
                <label className="form-label" style={{ fontWeight: 600 }}>
                  Client Permission Comment <span style={{ color: 'var(--error)' }}>*</span>
                </label>
                <textarea
                  className="form-input"
                  rows={3}
                  placeholder="Mandatory explanation of client approval and extension reason..."
                  value={ecdComment}
                  onChange={e => setEcdComment(e.target.value)}
                  required
                />
              </div>
            </div>
            <div className="modal-footer">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setShowEcdModal(false)}
                disabled={submitting}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleUpdateDueDate}
                disabled={submitting || !ecdDate || !ecdComment.trim()}
              >
                {submitting ? 'Saving...' : 'Save ECD Approved Date'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add Client Representative Modal */}
      {showAddRepModal && (
        <div className="modal-overlay">
          <div className="modal" style={{ maxWidth: '520px' }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontSize: '20px' }}>👥</span>
                <div>
                  <h3 style={{ margin: 0, fontSize: '16px' }}>Add Client Representative</h3>
                  <p style={{ margin: '2px 0 0', fontSize: '12px', color: 'var(--text-muted)' }}>
                    Client: {wo.client_name}
                  </p>
                </div>
              </div>
              <button
                className="btn btn-ghost btn-icon"
                onClick={() => setShowAddRepModal(false)}
                disabled={submitting}
              >
                ✕
              </button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-md)' }}>
              {repError && (
                <div style={{
                  padding: '10px 14px',
                  background: 'rgba(239, 68, 68, 0.12)',
                  border: '1px solid rgba(239, 68, 68, 0.35)',
                  borderRadius: 'var(--radius-sm)',
                  fontSize: '12.5px',
                  color: 'var(--error)'
                }}>
                  {repError}
                </div>
              )}

              <div className="form-group" style={{ margin: 0 }}>
                <label className="form-label" style={{ fontWeight: 600 }}>
                  Representative Name <span style={{ color: 'var(--error)' }}>*</span>
                </label>
                <input
                  type="text"
                  className="form-input"
                  placeholder="e.g. Jane Smith"
                  value={repName}
                  onChange={e => setRepName(e.target.value)}
                  required
                />
              </div>

              <div className="form-row" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label">Title / Role</label>
                  <input
                    type="text"
                    className="form-input"
                    placeholder="e.g. Field Inspector"
                    value={repTitle}
                    onChange={e => setRepTitle(e.target.value)}
                  />
                </div>
                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label">Phone Number</label>
                  <input
                    type="text"
                    className="form-input"
                    placeholder="e.g. (555) 123-4567"
                    value={repPhone}
                    onChange={e => setRepPhone(e.target.value)}
                  />
                </div>
              </div>

              <div className="form-group" style={{ margin: 0 }}>
                <label className="form-label">Email Address</label>
                <input
                  type="email"
                  className="form-input"
                  placeholder="e.g. rep@client.com"
                  value={repEmail}
                  onChange={e => setRepEmail(e.target.value)}
                />
              </div>

              <div className="form-group" style={{ margin: 0 }}>
                <label className="form-label">Notes (Optional)</label>
                <textarea
                  className="form-input"
                  rows={2}
                  placeholder="Special instructions or communication notes..."
                  value={repNotes}
                  onChange={e => setRepNotes(e.target.value)}
                />
              </div>
            </div>
            <div className="modal-footer">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setShowAddRepModal(false)}
                disabled={submitting}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleAddRepresentative}
                disabled={submitting || !repName.trim()}
              >
                {submitting ? 'Adding...' : 'Add Representative'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Address History Modal */}
      <AddressHistoryModal
        address={wo?.address || null}
        isOpen={showAddressModal}
        onClose={() => setShowAddressModal(false)}
        currentWoId={wo?.id}
      />

      {/* Toast */}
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
