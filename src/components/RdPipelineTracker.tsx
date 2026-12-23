import { useState, useEffect } from 'react';
import Link from 'next/link';
import { WorkOrder } from '@/lib/db';
import RdFinancialEditRequests from '@/components/RdFinancialEditRequests';
import PaymentSessionRecovery from '@/components/PaymentSessionRecovery';
import { canReviewRdFinancialEdits } from '@/lib/rdFinancialEditTypes';
import {
  parseUsEasternToEpochMs,
  formatUtcMinus5DateTime,
  getUtcMinus5DateStr,
} from '@/lib/timezone';

interface Props {
  workOrder: WorkOrder;
  onUpdate?: () => void;
  currentUser?: any;
}

export type RdStage = 'Imported' | 'Assigned' | 'Scheduled' | 'In progress' | 'RFO' | 'Closed';

interface AssignedContractor {
  id?: number;
  contractor_id?: number | null;
  contractor_name: string;
  contractor_phone?: string | null;
  trade?: string | null;
  role?: string | null;
  is_primary?: number;
}

interface VisitSchedule {
  id: number;
  work_order_id: number;
  scheduled_date: string;
  scheduled_time?: string | null;
  old_date?: string | null;
  old_time?: string | null;
  reason?: string | null;
  rescheduled_by?: string | null;
  rescheduled_by_role?: string | null;
  created_at: string;
}

interface PhoneSell {
  id: number;
  work_order_id?: number;
  item_type?: string;
  transaction_type?: string;
  item_description?: string;
  item_name?: string;
  amount: number;
  receipt_reference?: string | null;
  receipt_number?: string | null;
  receipt_url?: string | null;
  receipt_filename?: string | null;
  notes?: string | null;
  created_by_name?: string | null;
  created_at: string;
}

export default function RdPipelineTracker({ workOrder, onUpdate, currentUser }: Props) {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Contractors State (Multiple Contractors Support)
  const [contractorsList, setContractorsList] = useState<{ id: number; name: string; phone?: string | null; trade?: string; llc_name?: string | null; payment_method?: string }[]>([]);
  const [contractorsLoading, setContractorsLoading] = useState(true);
  const [contractorsError, setContractorsError] = useState('');
  const [contractorsReload, setContractorsReload] = useState(0);
  const [contractorMode, setContractorMode] = useState<'saved' | 'manual'>('saved');
  const [selectedContractorId, setSelectedContractorId] = useState('');
  const [contractorSaveError, setContractorSaveError] = useState('');
  const [assignmentsLoading, setAssignmentsLoading] = useState(!workOrder.assigned_contractors);
  const [assignmentsError, setAssignmentsError] = useState('');
  const [assignedContractors, setAssignedContractors] = useState<AssignedContractor[]>(() => {
    if ((workOrder as any).assigned_contractors && Array.isArray((workOrder as any).assigned_contractors) && (workOrder as any).assigned_contractors.length > 0) {
      return (workOrder as any).assigned_contractors;
    }
    if (workOrder.vendor_name) {
      return [{
        contractor_name: workOrder.vendor_name,
        contractor_phone: workOrder.vendor_phone || '',
        role: 'Primary Contractor',
        is_primary: 1
      }];
    }
    return [];
  });

  const [newContractorName, setNewContractorName] = useState('');
  const [newContractorPhone, setNewContractorPhone] = useState('');
  const [newContractorTrade, setNewContractorTrade] = useState('');
  const [newContractorRole, setNewContractorRole] = useState('Sub-crew / Trade');
  const [showAddContractorModal, setShowAddContractorModal] = useState(false);

  // Vendor Got Info
  const [vendorGotInfo, setVendorGotInfo] = useState(Boolean(workOrder.vendor_got_resident_info));
  
  // Resident Notes (Replaces rigid separate fields with single flexible note/comment)
  const [residentNotes, setResidentNotes] = useState(
    (workOrder as any).resident_notes ||
    (workOrder.resident_name ? `${workOrder.resident_name}${workOrder.resident_phone ? ` · Tel: ${workOrder.resident_phone}` : ''}` : '')
  );

  // Scheduled Date & Time
  const [scheduledDate, setScheduledDate] = useState(workOrder.scheduled_date || '');
  const [scheduledTime, setScheduledTime] = useState(workOrder.scheduled_time || '10:00 AM - 12:00 PM');
  
  // Unresponsive Resident State
  const [unresponsiveNote, setUnresponsiveNote] = useState('');
  const [showUnresponsiveInput, setShowUnresponsiveInput] = useState(false);

  // In Progress State
  const [photosCount, setPhotosCount] = useState(workOrder.photos_count || 1);
  const [photosNotes, setPhotosNotes] = useState(workOrder.photos_notes || '');
  const [qcNotes, setQcNotes] = useState(workOrder.qc_notes || '');
  
  // Onsite Job Designation
  const [isOnsiteJob, setIsOnsiteJob] = useState(Boolean((workOrder as any).is_onsite_job));
  const [onsiteNotes, setOnsiteNotes] = useState((workOrder as any).onsite_notes || '');
  const [showOnsiteModal, setShowOnsiteModal] = useState(false);

  // RFO / Close State
  const initialClientInv =
    workOrder.client_invoice_amount !== null && workOrder.client_invoice_amount !== undefined
      ? workOrder.client_invoice_amount
      : workOrder.invoice_amount;
  const [invoiceAmount, setInvoiceAmount] = useState(
    workOrder.invoice_amount !== null && workOrder.invoice_amount !== undefined ? String(workOrder.invoice_amount) : ''
  );
  const [clientInvoiceAmount, setClientInvoiceAmount] = useState(
    initialClientInv !== null && initialClientInv !== undefined ? String(initialClientInv) : ''
  );
  const [invoiceNotes, setInvoiceNotes] = useState(workOrder.invoice_notes || '');

  // Closed-stage "Invoiced Amount to Client" inline edit (HOD / Manager) & CRO request trigger
  const [showEditClientInvoice, setShowEditClientInvoice] = useState(false);
  const [editClientInvoiceValue, setEditClientInvoiceValue] = useState('');
  const [editClientInvoiceReason, setEditClientInvoiceReason] = useState('');
  const [savingClientInvoice, setSavingClientInvoice] = useState(false);
  const [finEditOpenKey, setFinEditOpenKey] = useState(0);

  // Reschedule Visit State
  const [showRescheduleModal, setShowRescheduleModal] = useState(false);
  const [rescheduleDate, setRescheduleDate] = useState(workOrder.scheduled_date || '');
  const [rescheduleTime, setRescheduleTime] = useState(workOrder.scheduled_time || '10:00 AM - 12:00 PM');
  const [rescheduleReason, setRescheduleReason] = useState('');
  const [rescheduleHistory, setRescheduleHistory] = useState<VisitSchedule[]>((workOrder as any).visit_schedules || []);
  const [showRescheduleHistoryList, setShowRescheduleHistoryList] = useState(false);

  // Issue Flagging & Resolution State
  const [isIssue, setIsIssue] = useState(Boolean((workOrder as any).is_issue));
  const [showFlagIssueModal, setShowFlagIssueModal] = useState(false);
  const [flagIssueReason, setFlagIssueReason] = useState('');
  const [showResolveIssueModal, setShowResolveIssueModal] = useState(false);
  const [resolveIssueComment, setResolveIssueComment] = useState('');

  // Phone Sell State (Sell only)
  const [phoneSells, setPhoneSells] = useState<PhoneSell[]>((workOrder as any).phone_sells || []);
  const [showPhoneSellModal, setShowPhoneSellModal] = useState(false);
  const [phoneSellDesc, setPhoneSellDesc] = useState('');
  const [phoneSellAmount, setPhoneSellAmount] = useState('');
  const [phoneSellReceipt, setPhoneSellReceipt] = useState('');
  const [phoneSellNotes, setPhoneSellNotes] = useState('');
  const [phoneSellReceiptFile, setPhoneSellReceiptFile] = useState<File | null>(null);
  const [phoneSellReceiptUrl, setPhoneSellReceiptUrl] = useState('');
  const [uploadingReceipt, setUploadingReceipt] = useState(false);

  // Child Work Order State
  const [childrenList, setChildrenList] = useState<any[]>((workOrder as any).child_work_orders || []);
  const [projectFinancials, setProjectFinancials] = useState<any>((workOrder as any).project_financials || null);
  const [showChildWoModal, setShowChildWoModal] = useState(false);
  const [childWoNumber, setChildWoNumber] = useState('');
  const [childScope, setChildScope] = useState('');
  const [childWorkType, setChildWorkType] = useState('Residential Construction');
  const [childBudget, setChildBudget] = useState('');
  const [childPriority, setChildPriority] = useState('Medium');
  const [childDueDate, setChildDueDate] = useState('');
  const [childContractorId, setChildContractorId] = useState('');
  const [childComment, setChildComment] = useState('');
  const [creatingChild, setCreatingChild] = useState(false);

  // Client Pay Date State (Expected or Confirmed)
  const [clientPayDate, setClientPayDate] = useState((workOrder as any).client_pay_date || '');
  const [clientPayDateType, setClientPayDateType] = useState<'Expected' | 'Confirmed'>((workOrder as any).client_pay_date_type || 'Expected');
  const [clientPayDateNotes, setClientPayDateNotes] = useState((workOrder as any).client_pay_date_notes || '');
  const [showClientPayDateModal, setShowClientPayDateModal] = useState(false);

  // Payment Request Modal State
  const [showPaymentRequestModal, setShowPaymentRequestModal] = useState(false);
  const [paymentSessionExpired, setPaymentSessionExpired] = useState(false);
  const [paymentCategory, setPaymentCategory] = useState<'Advance payment' | 'Partial payment' | 'Final Payment'>('Advance payment');
  const [paymentAmount, setPaymentAmount] = useState('');
  const [paymentPayeeName, setPaymentPayeeName] = useState(workOrder.vendor_name || '');
  const [paymentPayeeRole, setPaymentPayeeRole] = useState('Contractor');
  const [paymentMethod, setPaymentMethod] = useState('Zelle');
  const [paymentDetails, setPaymentDetails] = useState('');
  const [paymentNotes, setPaymentNotes] = useState('');
  // Rollback / Revert State
  const stages: { key: RdStage; name: string; icon: string; desc: string }[] = [
    { key: 'Imported', name: 'Imported', icon: '📥', desc: 'No task · Idle timer starts' },
    { key: 'Assigned', name: 'Assigned', icon: '👤', desc: 'Contractors & resident setup' },
    { key: 'Scheduled', name: 'Scheduled', icon: '📅', desc: 'Awaiting scheduled time' },
    { key: 'In progress', name: 'In progress', icon: '🔨', desc: 'At property · Photos · QC · Buy/Sell' },
    { key: 'RFO', name: 'RFO', icon: '📋', desc: 'Turnaround timer · Invoice' },
    { key: 'Closed', name: 'Closed', icon: '🏁', desc: 'Work submitted & closed' },
  ];

  const currentStage: RdStage = (workOrder.rd_stage || workOrder.status || 'Imported') as RdStage;
  const currentStageIndex = stages.findIndex(s => s.key.toLowerCase() === currentStage.toLowerCase()) !== -1
    ? stages.findIndex(s => s.key.toLowerCase() === currentStage.toLowerCase())
    : 0;

  const [showRevertModal, setShowRevertModal] = useState(false);
  const [revertTargetStage, setRevertTargetStage] = useState<RdStage>(
    currentStageIndex > 0 ? stages[currentStageIndex - 1].key : 'Imported'
  );
  const [revertReason, setRevertReason] = useState('');
  const [directApprove, setDirectApprove] = useState(false);
  const [reviewNotes, setReviewNotes] = useState('');
  const [revertSubmitting, setRevertSubmitting] = useState(false);

  const isHodOrManager = Boolean(
    currentUser && (
      currentUser.role === 'SUPER_ADMIN' ||
      currentUser.role === 'HOD' ||
      currentUser.role === 'MANAGER' ||
      currentUser.role === 'BDO_MANAGER'
    )
  );

  const isCro = currentUser?.role === 'CRO';
  const isAccounts = currentUser?.role === 'ACCOUNTS';
  const canSetPayDate = isCro || isAccounts || isHodOrManager;

  const pendingRevert = workOrder.pending_stage_revert;

  useEffect(() => {
    let cancelled = false;
    setContractorsLoading(true);
    setContractorsError('');
    fetch('/api/rd/contractors?department=RESIDENTIAL_DEVELOPMENT')
      .then(async res => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to load saved contractors');
        if (!cancelled) setContractorsList(data.contractors || []);
      })
      .catch(err => {
        if (!cancelled) setContractorsError(err instanceof Error ? err.message : 'Failed to load saved contractors');
      })
      .finally(() => { if (!cancelled) setContractorsLoading(false); });
    return () => { cancelled = true; };
  }, [showAddContractorModal, contractorsReload]);

  // Dashboard queue rows omit assignments; load them before allowing list replacement.
  useEffect(() => {
    let cancelled = false;
    setAssignmentsError('');
    if (workOrder.assigned_contractors) {
      setAssignedContractors(workOrder.assigned_contractors as unknown as AssignedContractor[]);
      setAssignmentsLoading(false);
      return;
    }
    setAssignmentsLoading(true);
    fetch(`/api/work-orders/${workOrder.id}/contractors`)
      .then(async res => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to load assigned contractors');
        if (!cancelled) setAssignedContractors(data.contractors || []);
      })
      .catch(err => {
        if (!cancelled) setAssignmentsError(err instanceof Error ? err.message : 'Failed to load assigned contractors');
      })
      .finally(() => { if (!cancelled) setAssignmentsLoading(false); });
    return () => { cancelled = true; };
  }, [workOrder.id, workOrder.assigned_contractors, contractorsReload]);

  useEffect(() => {
    if ((workOrder as any).visit_schedules) {
      setRescheduleHistory((workOrder as any).visit_schedules);
    }
    if ((workOrder as any).phone_sells) {
      setPhoneSells((workOrder as any).phone_sells);
    }
    if ((workOrder as any).child_work_orders) {
      setChildrenList((workOrder as any).child_work_orders);
    }
    if ((workOrder as any).project_financials) {
      setProjectFinancials((workOrder as any).project_financials);
    }
    setIsIssue(Boolean((workOrder as any).is_issue));
    setIsOnsiteJob(Boolean((workOrder as any).is_onsite_job));
    const syncedClientInv =
      workOrder.client_invoice_amount !== null && workOrder.client_invoice_amount !== undefined
        ? workOrder.client_invoice_amount
        : workOrder.invoice_amount;
    setClientInvoiceAmount(
      syncedClientInv !== null && syncedClientInv !== undefined ? String(syncedClientInv) : ''
    );
  }, [workOrder]);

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

  const handlePipelineAction = async (step: string, payload: Record<string, any>) => {
    setSubmitting(true);
    setError('');
    setSuccessMsg('');

    try {
      const res = await fetch(`/api/work-orders/${workOrder.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'rd_pipeline_step',
          step,
          ...payload,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Failed to update pipeline');
        setSubmitting(false);
        return;
      }

      setSuccessMsg('Pipeline updated successfully');
      setTimeout(() => setSuccessMsg(''), 3000);
      if (onUpdate) onUpdate();
    } catch {
      setError('Network error updating pipeline');
    } finally {
      setSubmitting(false);
    }
  };

  // Persist assignments before changing the visible list or closing the dialog.
  const saveContractors = async (contractors: AssignedContractor[]) => {
    if (submitting || assignmentsLoading || assignmentsError) return false;
    setSubmitting(true);
    setContractorSaveError('');
    setError('');
    try {
      const res = await fetch(`/api/work-orders/${workOrder.id}/contractors`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contractors }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save contractor assignments');
      setAssignedContractors(data.contractors);
      if (onUpdate) onUpdate();
      return true;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to save contractor assignments';
      setContractorSaveError(message);
      setError(message);
      return false;
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddContractor = async () => {
    const selected = contractorMode === 'saved'
      ? contractorsList.find(c => c.id === Number(selectedContractorId))
      : undefined;
    if (contractorMode === 'saved' && !selected) {
      setContractorSaveError('Please select a saved contractor');
      return;
    }
    if (contractorMode === 'manual' && !newContractorName.trim()) {
      setContractorSaveError('Please provide contractor or crew name');
      return;
    }
    if (selected && assignedContractors.some(c => c.contractor_id === selected.id)) {
      setContractorSaveError('This contractor is already assigned to this work order');
      return;
    }

    const newEntry: AssignedContractor = {
      contractor_id: selected?.id || null,
      contractor_name: selected?.name || newContractorName.trim(),
      contractor_phone: newContractorPhone.trim(),
      trade: newContractorTrade.trim(),
      role: newContractorRole,
      is_primary: assignedContractors.length === 0 ? 1 : 0,
    };

    if (await saveContractors([...assignedContractors, newEntry])) {
      setSelectedContractorId('');
      setNewContractorName('');
      setNewContractorPhone('');
      setNewContractorTrade('');
      setShowAddContractorModal(false);
    }
  };

  const handleRemoveContractor = async (index: number) => {
    const updated = assignedContractors.filter((_, i) => i !== index).map(c => ({ ...c }));
    if (updated.length > 0 && !updated.some(c => c.is_primary === 1)) {
      updated[0].is_primary = 1;
    }
    await saveContractors(updated);
  };

  const handleSetPrimaryContractor = async (index: number) => {
    await saveContractors(assignedContractors.map((c, i) => ({
      ...c,
      is_primary: i === index ? 1 : 0,
    })));
  };

  // Submit Visit Reschedule
  const handleRescheduleSubmit = async () => {
    if (!rescheduleReason.trim()) {
      setError('Please provide a reason for rescheduling this visit');
      return;
    }
    setSubmitting(true);
    setError('');

    try {
      const res = await fetch(`/api/work-orders/${workOrder.id}/schedules`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scheduled_date: rescheduleDate,
          scheduled_time: rescheduleTime,
          reason: rescheduleReason.trim(),
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Failed to reschedule visit');
        setSubmitting(false);
        return;
      }

      setSuccessMsg('Visit rescheduled successfully');
      setShowRescheduleModal(false);
      setRescheduleReason('');
      if (onUpdate) onUpdate();
    } catch {
      setError('Network error saving reschedule');
    } finally {
      setSubmitting(false);
    }
  };

  // Submit Issue Flag
  const handleFlagIssue = async () => {
    if (!flagIssueReason.trim() || flagIssueReason.trim().length < 5) {
      setError('Please provide reasoning for marking this project as an issue (min 5 characters)');
      return;
    }
    setSubmitting(true);
    setError('');

    try {
      const res = await fetch(`/api/work-orders/${workOrder.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'flag_issue',
          issue_reason: flagIssueReason.trim(),
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Failed to mark project as issue');
        setSubmitting(false);
        return;
      }

      setSuccessMsg('Project marked as Issue successfully');
      setShowFlagIssueModal(false);
      setFlagIssueReason('');
      setIsIssue(true);
      if (onUpdate) onUpdate();
    } catch {
      setError('Network error updating issue');
    } finally {
      setSubmitting(false);
    }
  };

  // Submit Issue Resolve
  const handleResolveIssue = async () => {
    if (!resolveIssueComment.trim()) {
      setError('Please provide a comment explaining how the issue was fixed');
      return;
    }
    setSubmitting(true);
    setError('');

    try {
      const res = await fetch(`/api/work-orders/${workOrder.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'resolve_issue',
          comment: resolveIssueComment.trim(),
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Failed to resolve issue');
        setSubmitting(false);
        return;
      }

      setSuccessMsg('Issue resolved! Project is now Active');
      setShowResolveIssueModal(false);
      setResolveIssueComment('');
      setIsIssue(false);
      if (onUpdate) onUpdate();
    } catch {
      setError('Network error resolving issue');
    } finally {
      setSubmitting(false);
    }
  };

  // Submit Phone Sell (Sell only, with optional PDF or image upload)
  const handlePhoneSellSubmit = async () => {
    if (!phoneSellDesc.trim() || !phoneSellAmount || isNaN(Number(phoneSellAmount))) {
      setError('Please provide item description and a valid amount');
      return;
    }
    setSubmitting(true);
    setError('');

    let finalReceiptUrl = phoneSellReceiptUrl;

    try {
      if (phoneSellReceiptFile) {
        setUploadingReceipt(true);
        const fd = new FormData();
        fd.append('file', phoneSellReceiptFile);
        const upRes = await fetch('/api/upload', {
          method: 'POST',
          body: fd,
        });
        const upData = await upRes.json();
        if (!upRes.ok) {
          setError(upData.error || 'Failed to upload receipt file');
          setSubmitting(false);
          setUploadingReceipt(false);
          return;
        }
        finalReceiptUrl = upData.url;
        setUploadingReceipt(false);
      }

      const res = await fetch(`/api/work-orders/${workOrder.id}/phone-sells`, {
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

      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Failed to record phone sell');
        setSubmitting(false);
        return;
      }

      setSuccessMsg('Phone sell recorded successfully');
      setShowPhoneSellModal(false);
      setPhoneSellDesc('');
      setPhoneSellAmount('');
      setPhoneSellReceipt('');
      setPhoneSellNotes('');
      setPhoneSellReceiptFile(null);
      setPhoneSellReceiptUrl('');
      if (data.phoneSells) {
        setPhoneSells(data.phoneSells);
      }
      if (onUpdate) onUpdate();
    } catch {
      setError('Network error recording phone sell');
    } finally {
      setSubmitting(false);
      setUploadingReceipt(false);
    }
  };

  const handleDeletePhoneSell = async (sellId: number) => {
    if (!confirm('Are you sure you want to delete this phone sell record?')) return;
    try {
      await fetch(`/api/work-orders/${workOrder.id}/phone-sells?sellId=${sellId}`, { method: 'DELETE' });
      setPhoneSells(phoneSells.filter(s => s.id !== sellId));
      if (onUpdate) onUpdate();
    } catch {
      // non-fatal
    }
  };

  // Open Child Work Order Modal & Fetch Next Child Number
  const handleOpenChildWoModal = async () => {
    try {
      const res = await fetch(`/api/work-orders/${workOrder.id}/children`).then(r => r.json());
      if (res.next_child_wo_number) {
        setChildWoNumber(res.next_child_wo_number);
      } else {
        setChildWoNumber(`${workOrder.wo_number}-C${childrenList.length + 1}`);
      }
      if (res.children) {
        setChildrenList(res.children);
      }
      if (res.project_financials) {
        setProjectFinancials(res.project_financials);
      }
    } catch {
      setChildWoNumber(`${workOrder.wo_number}-C${childrenList.length + 1}`);
    }
    setChildScope('');
    setChildBudget('');
    setChildPriority('Medium');
    setChildDueDate('');
    setChildContractorId('');
    setChildComment('');
    setShowChildWoModal(true);
  };

  // Submit Child Work Order Creation
  const handleCreateChildWoSubmit = async () => {
    if (!childScope.trim()) {
      setError('Please provide a child scope / phase title');
      return;
    }
    setCreatingChild(true);
    setError('');

    try {
      const res = await fetch(`/api/work-orders/${workOrder.id}/children`, {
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
        setError(data.error || 'Failed to create child work order');
        setCreatingChild(false);
        return;
      }

      setSuccessMsg(`✅ Child Work Order ${data.child_wo_number} created successfully.`);
      setShowChildWoModal(false);
      if (data.children) {
        setChildrenList(data.children);
      }
      if (data.project_financials) {
        setProjectFinancials(data.project_financials);
      }
      if (onUpdate) onUpdate();
    } catch {
      setError('Network error creating child work order');
    } finally {
      setCreatingChild(false);
    }
  };

  // Submit Onsite Job Designation
  const handleToggleOnsiteJob = async (status: boolean) => {
    setSubmitting(true);
    setError('');

    try {
      const res = await fetch(`/api/work-orders/${workOrder.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'set_onsite_job',
          is_onsite_job: status ? 1 : 0,
          onsite_notes: onsiteNotes.trim(),
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Failed to update onsite designation');
        setSubmitting(false);
        return;
      }

      setIsOnsiteJob(status);
      setShowOnsiteModal(false);
      setSuccessMsg(status ? 'WO marked as Onsite Job! You may now request payment from Accounts.' : 'Onsite job designation removed.');
      if (onUpdate) onUpdate();

      if (status) {
        // Open payment request modal immediately
        setShowPaymentRequestModal(true);
      }
    } catch {
      setError('Network error updating onsite designation');
    } finally {
      setSubmitting(false);
    }
  };

  // Submit Client Pay Date
  const handleSaveClientPayDate = async () => {
    if (!clientPayDate) {
      setError('Please select expected or confirmed client pay date');
      return;
    }
    setSubmitting(true);
    setError('');

    try {
      const res = await fetch(`/api/work-orders/${workOrder.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'update_client_pay_date',
          client_pay_date: clientPayDate,
          client_pay_date_type: clientPayDateType,
          client_pay_date_notes: clientPayDateNotes.trim(),
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Failed to save client pay date');
        setSubmitting(false);
        return;
      }

      setSuccessMsg('Client pay date saved successfully');
      setShowClientPayDateModal(false);
      if (onUpdate) onUpdate();
    } catch {
      setError('Network error saving client pay date');
    } finally {
      setSubmitting(false);
    }
  };

  // Submit Payment Request to Accounts & Queue Email
  const handleCreatePaymentRequest = async () => {
    if (!paymentAmount || isNaN(Number(paymentAmount)) || Number(paymentAmount) <= 0) {
      setError('Please specify a valid payment amount');
      return;
    }
    if (!paymentPayeeName.trim()) {
      setError('Please specify payee / contractor name');
      return;
    }

    setSubmitting(true);
    setError('');

    try {
      const res = await fetch('/api/payments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          wo_id: workOrder.id,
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
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Failed to create payment request');
        setSubmitting(false);
        return;
      }

      setSuccessMsg('Payment request stored in Payment Requests & Disbursal Queue. Emails will be dispatched once processed from the queue.');
      setShowPaymentRequestModal(false);
      setPaymentAmount('');
      setPaymentNotes('');
      if (onUpdate) onUpdate();
    } catch {
      setError('Network error submitting payment request');
    } finally {
      setSubmitting(false);
    }
  };

  // Submit Stage Rollback Request
  const handleSubmitRevertRequest = async () => {
    if (!revertReason.trim() || revertReason.trim().length < 5) {
      setError('Please provide an explanation (at least 5 characters) for moving back to the previous stage.');
      return;
    }

    setRevertSubmitting(true);
    setError('');
    setSuccessMsg('');

    try {
      const res = await fetch(`/api/work-orders/${workOrder.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'rd_request_stage_revert',
          target_stage: revertTargetStage,
          reason: revertReason.trim(),
          direct_approve: directApprove,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Failed to submit stage revert request');
        setRevertSubmitting(false);
        return;
      }

      setSuccessMsg(data.message || 'Stage revert request submitted successfully');
      setShowRevertModal(false);
      setRevertReason('');
      if (onUpdate) onUpdate();
    } catch {
      setError('Network error submitting stage revert request');
    } finally {
      setRevertSubmitting(false);
    }
  };

  const handleCancelRevert = async (requestId: number) => {
    setRevertSubmitting(true);
    try {
      await fetch(`/api/work-orders/${workOrder.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'rd_cancel_stage_revert', request_id: requestId }),
      });
      if (onUpdate) onUpdate();
    } catch {
      // non-fatal
    } finally {
      setRevertSubmitting(false);
    }
  };

  const primaryContractor = assignedContractors.find(c => c.is_primary === 1) || assignedContractors[0];

  return (
    <div style={{
      background: 'var(--bg-secondary)',
      border: isIssue ? '1px solid rgba(239, 68, 68, 0.6)' : '1px solid rgba(16, 185, 129, 0.3)',
      borderRadius: '12px',
      padding: '20px',
      marginBottom: '24px',
      boxShadow: '0 4px 20px rgba(0, 0, 0, 0.25)',
      position: 'relative'
    }}>
      {/* 🚨 ISSUE ALERT BANNER (If Marked as Issue) */}
      {isIssue && (
        <div style={{
          background: 'rgba(239, 68, 68, 0.15)',
          border: '1px solid rgba(239, 68, 68, 0.45)',
          borderRadius: '8px',
          padding: '14px 18px',
          marginBottom: '18px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '12px'
        }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: '12px' }}>
            <span style={{ fontSize: '26px' }}>🚨</span>
            <div>
              <div style={{ color: 'var(--text-red)', fontWeight: 800, fontSize: '15px' }}>
                PROJECT MARKED AS ISSUE
              </div>
              <div style={{ fontSize: '13px', color: 'var(--text-primary)', marginTop: '2px' }}>
                <strong>Reason:</strong> {(workOrder as any).issue_reason || 'Issue reported on site'}
              </div>
              <div style={{ fontSize: '11px', color: 'var(--text-secondary)', marginTop: '4px' }}>
                Raised by {(workOrder as any).issue_raised_by || 'Staff'} on {((workOrder as any).issue_raised_at ? formatUtcMinus5DateTime((workOrder as any).issue_raised_at, { includeSeconds: false, shortTz: true }) : 'Recently')}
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
            onClick={() => setShowResolveIssueModal(true)}
          >
            ✅ Mark Active / Issue Fixed
          </button>
        </div>
      )}

      {/* Header bar */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: '10px',
        marginBottom: '18px',
        borderBottom: '1px solid var(--tint-border)',
        paddingBottom: '14px'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <span style={{ fontSize: '24px' }}>🏡</span>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 700, color: 'var(--text-primary)' }}>
                Residential Development Workflow Pipeline
              </h3>
              <span style={{
                fontSize: '11px',
                fontWeight: 700,
                padding: '2px 8px',
                borderRadius: '10px',
                background: 'rgba(16, 185, 129, 0.2)',
                color: 'var(--text-emerald)',
                border: '1px solid rgba(16, 185, 129, 0.4)'
              }}>
                STAGE: {currentStage.toUpperCase()}
              </span>

              {isOnsiteJob && (
                <span style={{
                  fontSize: '11px',
                  fontWeight: 700,
                  padding: '2px 8px',
                  borderRadius: '10px',
                  background: 'rgba(245, 158, 11, 0.2)',
                  color: 'var(--text-amber-bright)',
                  border: '1px solid rgba(245, 158, 11, 0.4)'
                }}>
                  📌 ONSITE JOB
                </span>
              )}

              {((workOrder as any).reschedule_count || 0) > 0 && (
                <span style={{
                  fontSize: '11px',
                  fontWeight: 600,
                  padding: '2px 8px',
                  borderRadius: '10px',
                  background: 'rgba(139, 92, 246, 0.2)',
                  color: 'var(--text-violet-soft)',
                  border: '1px solid rgba(139, 92, 246, 0.4)'
                }}>
                  🔄 Rescheduled {(workOrder as any).reschedule_count}x
                </span>
              )}
            </div>
            <span style={{ fontSize: '12px', color: 'var(--text-tertiary)' }}>
              WO #{workOrder.wo_number} · Dedicated RD execution, multi-crew coordination & compliance
            </span>
          </div>
        </div>

        {/* Global Pipeline Action Buttons (Child WO, Issue, Reschedule, Payment, Revert) */}
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
          {/* Child Work Order Option */}
          <button
            type="button"
            className="btn btn-sm btn-secondary"
            style={{ fontSize: '12px', borderColor: 'rgba(16, 185, 129, 0.4)', color: 'var(--text-emerald-bright)', display: 'inline-flex', alignItems: 'center', gap: '5px' }}
            onClick={handleOpenChildWoModal}
            title="Create a child work order / sub-scope under this work order"
          >
            👶 + Child WO
          </button>

          {/* Quick Pay Date update if accessible */}
          {canSetPayDate && (
            <button
              type="button"
              className="btn btn-sm btn-secondary"
              style={{ fontSize: '12px', borderColor: 'rgba(16, 185, 129, 0.4)', color: 'var(--text-emerald-bright)' }}
              onClick={() => setShowClientPayDateModal(true)}
              title="Set or update expected/confirmed client pay date"
            >
              💵 Client Pay Date: {clientPayDate ? `${clientPayDate} (${clientPayDateType})` : 'Set Date'}
            </button>
          )}

          {/* Issue Toggle Button */}
          {!isIssue && currentStage !== 'Closed' && (
            <button
              type="button"
              className="btn btn-sm"
              style={{
                background: 'rgba(239, 68, 68, 0.15)',
                border: '1px solid rgba(239, 68, 68, 0.4)',
                color: 'var(--text-red-soft)',
                fontSize: '12px',
                fontWeight: 600
              }}
              onClick={() => setShowFlagIssueModal(true)}
              title="Mark this project as having an issue with reason"
            >
              ⚠️ Flag Issue
            </button>
          )}

          {/* Payment Request Button */}
          {currentStage !== 'Closed' && (
            <button
              type="button"
              className="btn btn-sm btn-secondary"
              style={{ fontSize: '12px', borderColor: 'rgba(59, 130, 246, 0.4)', color: 'var(--text-blue)' }}
              onClick={() => {
                setPaymentPayeeName(primaryContractor?.contractor_name || workOrder.vendor_name || '');
                setShowPaymentRequestModal(true);
              }}
              title="Request advance, partial, or final payment from Account & Compliance"
            >
              💳 Request Payment
            </button>
          )}

          {/* Rollback Request Button */}
          {pendingRevert ? (
            <div style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              padding: '4px 12px',
              borderRadius: '6px',
              background: 'rgba(245, 158, 11, 0.2)',
              border: '1px solid rgba(245, 158, 11, 0.5)',
              fontSize: '12px',
              color: 'var(--text-amber)',
              fontWeight: 700
            }}>
              <span>⏳ Revert to {pendingRevert.target_stage} Pending Approval</span>
            </div>
          ) : currentStageIndex > 0 && (currentStage !== 'Closed' || isHodOrManager) ? (
            <button
              type="button"
              className="btn btn-sm"
              style={{
                background: currentStage === 'Closed' && isHodOrManager
                  ? 'rgba(245, 158, 11, 0.15)'
                  : 'rgba(239, 68, 68, 0.12)',
                border: currentStage === 'Closed' && isHodOrManager
                  ? '1px solid rgba(245, 158, 11, 0.5)'
                  : '1px solid rgba(239, 68, 68, 0.35)',
                color: currentStage === 'Closed' && isHodOrManager ? 'var(--text-amber)' : 'var(--text-red-soft)',
                fontSize: '12px',
                fontWeight: 600,
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '5px 12px',
                borderRadius: '6px',
                cursor: 'pointer'
              }}
              onClick={() => {
                setRevertTargetStage(stages[currentStageIndex - 1].key);
                setRevertReason('');
                setShowRevertModal(true);
              }}
            >
              <span>
                {currentStage === 'Closed' && isHodOrManager
                  ? '↩️ Manager Override: Reopen Stage'
                  : '↩️ Go Back to Previous Stage'}
              </span>
            </button>
          ) : null}
        </div>
      </div>

      {/* Notification Messages */}
      {error && <div className="login-error" style={{ marginBottom: '16px' }}>{error}</div>}
      {successMsg && (
        <div style={{
          padding: '10px 14px',
          borderRadius: '6px',
          background: 'rgba(16, 185, 129, 0.15)',
          border: '1px solid rgba(16, 185, 129, 0.4)',
          color: 'var(--text-emerald)',
          fontSize: '13px',
          fontWeight: 600,
          marginBottom: '16px'
        }}>
          {successMsg}
        </div>
      )}

      {/* Child Work Order of Master Project Banner */}
      {workOrder.parent_wo_id && (
        <div style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '12px 16px',
          background: 'rgba(99, 102, 241, 0.12)',
          border: '1px solid rgba(99, 102, 241, 0.35)',
          borderRadius: '8px',
          marginBottom: '16px',
          flexWrap: 'wrap',
          gap: '10px'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <span style={{ fontSize: '20px' }}>↳</span>
            <div>
              <div style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-indigo-soft)' }}>
                Child Work Order under Master Project #{workOrder.parent_wo_number || workOrder.parent_wo_id}
              </div>
              <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
                {workOrder.parent_wo_address || workOrder.address} {workOrder.child_scope ? `· Scope / Phase: "${workOrder.child_scope}"` : ''}
              </div>
            </div>
          </div>
          <Link
            href={`/work-orders/${workOrder.parent_wo_id}`}
            className="btn btn-secondary btn-sm"
            style={{ fontSize: '12px', textDecoration: 'none' }}
          >
            📁 View Master Work Order ➔
          </Link>
        </div>
      )}

      {/* Residential-Only Summary: Resident Info & WO Item Details */}
      {(workOrder.resident_info || workOrder.wo_item_details) && (
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
          gap: '12px',
          marginBottom: '16px',
        }}>
          <div style={{
            padding: '12px 14px',
            borderRadius: '8px',
            background: 'var(--bg-card)',
            border: '1px solid var(--border-secondary)',
          }}>
            <div style={{ fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--text-blue)', marginBottom: '4px' }}>
              🏠 Resident Info
            </div>
            <div style={{ fontSize: '13px', color: workOrder.resident_info ? 'var(--text-primary)' : 'var(--text-muted)', whiteSpace: 'pre-wrap', lineHeight: 1.5 }}>
              {workOrder.resident_info || 'Not provided'}
            </div>
          </div>
          <div style={{
            padding: '12px 14px',
            borderRadius: '8px',
            background: 'var(--bg-card)',
            border: '1px solid var(--border-secondary)',
          }}>
            <div style={{ fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--text-emerald)', marginBottom: '4px' }}>
              📋 WO Item Details
            </div>
            <div style={{ fontSize: '13px', color: workOrder.wo_item_details ? 'var(--text-primary)' : 'var(--text-muted)', whiteSpace: 'pre-wrap', lineHeight: 1.5 }}>
              {workOrder.wo_item_details || 'Not provided'}
            </div>
          </div>
        </div>
      )}

      {/* 6-Stage Stepper Bar */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(6, 1fr)',
        gap: '6px',
        marginBottom: '20px',
        background: 'var(--tint-bg)',
        padding: '8px',
        borderRadius: '10px',
        border: '1px solid var(--tint-border)',
        boxShadow: 'var(--tint-card-shadow)'
      }}>
        {stages.map((st, idx) => {
          const isPassed = idx < currentStageIndex;
          const isCurrent = idx === currentStageIndex;

          return (
            <div
              key={st.key}
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                textAlign: 'center',
                padding: '8px 4px',
                borderRadius: '8px',
                background: isCurrent
                  ? 'rgba(16, 185, 129, 0.15)'
                  : isPassed
                  ? 'var(--tint-badge-bg)'
                  : 'transparent',
                border: isCurrent
                  ? '1px solid #10b981'
                  : isPassed
                  ? '1px solid rgba(16, 185, 129, 0.4)'
                  : '1px solid var(--tint-border)',
                transition: 'all 0.2s ease',
                position: 'relative'
              }}
            >
              <div style={{
                width: '28px',
                height: '28px',
                borderRadius: '50%',
                background: isPassed
                  ? '#10b981'
                  : isCurrent
                  ? 'rgba(16, 185, 129, 0.3)'
                  : 'var(--tint-border)',
                color: isPassed ? '#000' : isCurrent ? 'var(--text-emerald)' : 'var(--text-tertiary)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '13px',
                fontWeight: 700,
                marginBottom: '4px'
              }}>
                {isPassed ? '✓' : st.icon}
              </div>

              <span style={{
                fontSize: '11px',
                fontWeight: isCurrent ? 700 : 500,
                color: isCurrent ? 'var(--text-primary)' : isPassed ? 'var(--text-emerald)' : 'var(--text-tertiary)',
                lineHeight: 1.2
              }}>
                {st.name}
              </span>

              <span style={{
                fontSize: '9px',
                color: isCurrent ? 'var(--text-emerald)' : 'var(--text-tertiary)',
                marginTop: '2px',
                textTransform: 'uppercase',
                letterSpacing: '0.04em'
              }}>
                {isPassed ? 'Complete' : isCurrent ? 'Active' : 'Pending'}
              </span>
            </div>
          );
        })}
      </div>

      {/* ========================================================================= */}
      {/* STAGE-SPECIFIC INTERACTIVE TASK CARD */}
      {/* ========================================================================= */}
      <div style={{
        background: 'var(--bg-tertiary)',
        borderRadius: '10px',
        padding: '18px 20px',
        border: '1px solid var(--tint-border)'
      }}>
        {/* Notice when rollback is pending */}
        {pendingRevert && (
          <div style={{
            background: 'rgba(245, 158, 11, 0.12)',
            border: '1px solid rgba(245, 158, 11, 0.35)',
            borderRadius: '8px',
            padding: '12px 16px',
            marginBottom: '16px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '10px'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <span style={{ fontSize: '20px' }}>⚠️</span>
              <div style={{ fontSize: '13px', color: 'var(--text-amber-bright)', lineHeight: 1.4 }}>
                <strong>Notice:</strong> A stage rollback request to revert to <strong>{pendingRevert.target_stage}</strong> is currently pending HOD and Manager approval.
              </div>
            </div>
            {(currentUser?.id === pendingRevert.requested_by_id || currentUser?.role === 'SUPER_ADMIN') && (
              <button
                type="button"
                className="btn btn-sm btn-secondary"
                style={{ fontSize: '11px', borderColor: 'rgba(239, 68, 68, 0.4)', color: 'var(--text-red-soft)' }}
                disabled={revertSubmitting}
                onClick={() => handleCancelRevert(pendingRevert.id)}
              >
                {revertSubmitting ? 'Cancelling...' : '🚫 Cancel Request'}
              </button>
            )}
          </div>
        )}

        {/* STAGE 1: IMPORTED */}
        {currentStage === 'Imported' && (
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
              <span style={{ fontSize: '18px' }}>📥</span>
              <h4 style={{ margin: 0, fontSize: '15px', color: 'var(--text-primary)', fontWeight: 700 }}>
                Stage 1: Imported
              </h4>
            </div>
            <p style={{ fontSize: '13px', color: 'var(--text-secondary)', marginBottom: '14px', lineHeight: 1.5 }}>
              Work order is registered in the system. <strong>No Task required</strong> — Idle timing starts automatically.
            </p>

            <div style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '12px 16px',
              background: 'var(--tint-bg-strong)',
              borderRadius: '8px',
              border: '1px solid var(--tint-border)'
            }}>
              <div>
                <span style={{ fontSize: '12px', color: 'var(--text-tertiary)' }}>Idle Timer:</span>
                <div style={{ fontSize: '18px', fontWeight: 800, color: 'var(--text-blue)' }}>
                  {formatDuration(workOrder.created_at)} in Imported
                </div>
              </div>

              <button
                type="button"
                className="btn btn-primary"
                disabled={submitting}
                onClick={() => handlePipelineAction('move_stage', { target_stage: 'Assigned' })}
              >
                {submitting ? 'Updating...' : 'Assign Contractors & Start Step 2 ➔'}
              </button>
            </div>
          </div>
        )}

        {/* STAGE 2: ASSIGNED (Multi-Contractor & Resident Notes) */}
        {currentStage === 'Assigned' && (
          <div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontSize: '18px' }}>👤</span>
                <h4 style={{ margin: 0, fontSize: '15px', color: 'var(--text-primary)', fontWeight: 700 }}>
                  Stage 2: Assigned Contractors & Resident Communication
                </h4>
              </div>

              {workOrder.resident_status === 'Unresponsive' && (
                <span style={{
                  fontSize: '11px',
                  fontWeight: 700,
                  padding: '3px 8px',
                  borderRadius: '6px',
                  background: 'rgba(239, 68, 68, 0.2)',
                  color: 'var(--text-red)',
                  border: '1px solid rgba(239, 68, 68, 0.4)'
                }}>
                  ⚠️ Resident Unresponsive ({formatDuration(workOrder.resident_unresponsive_since || workOrder.updated_at)})
                </span>
              )}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '16px', marginBottom: '16px' }}>
              {/* Task 1: MULTI-CONTRACTOR ASSIGNMENT */}
              <div style={{
                background: 'var(--tint-bg)',
                padding: '16px',
                borderRadius: '8px',
                border: '1px solid var(--tint-border)'
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                  <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-emerald)' }}>
                    TASK 1: Assign Contractors / Crews ({assignedContractors.length})
                  </div>
                  <button
                    type="button"
                    className="btn btn-sm btn-secondary"
                    style={{ fontSize: '11px', padding: '3px 8px' }}
                    disabled={submitting || assignmentsLoading || Boolean(assignmentsError)}
                    onClick={() => {
                      setContractorMode('saved');
                      setSelectedContractorId('');
                      setNewContractorName('');
                      setNewContractorPhone('');
                      setNewContractorTrade('');
                      setContractorSaveError('');
                      setShowAddContractorModal(true);
                    }}
                  >
                    + Assign Contractor
                  </button>
                </div>

                {/* Assigned Contractors List */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '14px' }}>
                  {assignmentsLoading ? (
                    <div role="status">Loading assigned contractors...</div>
                  ) : assignmentsError ? (
                    <div role="alert">
                      {assignmentsError}
                      <button type="button" className="btn btn-sm btn-secondary" onClick={() => setContractorsReload(n => n + 1)}>Retry</button>
                    </div>
                  ) : assignedContractors.length === 0 ? (
                    <div style={{ fontSize: '12px', color: 'var(--text-tertiary)', fontStyle: 'italic', padding: '8px 0' }}>
                      No contractors assigned yet. Click &quot;+ Assign Contractor&quot; to select a saved contractor or enter a new crew.
                    </div>
                  ) : (
                    assignedContractors.map((c, idx) => (
                      <div
                        key={idx}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          padding: '8px 12px',
                          background: c.is_primary ? 'rgba(16, 185, 129, 0.12)' : 'var(--bg-secondary)',
                          border: c.is_primary ? '1px solid rgba(16, 185, 129, 0.3)' : '1px solid var(--border-secondary)',
                          borderRadius: '6px'
                        }}
                      >
                        <div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <strong style={{ fontSize: '13px', color: 'var(--text-primary)' }}>{c.contractor_name}</strong>
                            {c.is_primary === 1 && (
                              <span style={{ fontSize: '10px', background: '#10b981', color: '#000', fontWeight: 700, padding: '1px 6px', borderRadius: '4px' }}>
                                PRIMARY
                              </span>
                            )}
                            {c.role && c.role !== 'Primary Contractor' && (
                              <span style={{ fontSize: '10px', background: 'var(--tint-badge-bg)', color: 'var(--tint-badge-color)', padding: '1px 6px', borderRadius: '4px' }}>
                                {c.role}
                              </span>
                            )}
                          </div>
                          <div style={{ fontSize: '11px', color: 'var(--text-tertiary)', marginTop: '2px' }}>
                            {c.trade ? `${c.trade} · ` : ''}{c.contractor_phone || 'No phone listed'}
                          </div>
                        </div>

                        <div style={{ display: 'flex', gap: '6px' }}>
                          {!c.is_primary && (
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              style={{ fontSize: '10px', padding: '2px 6px' }}
                              disabled={submitting || assignmentsLoading || Boolean(assignmentsError)}
                              onClick={() => handleSetPrimaryContractor(idx)}
                              title="Make this contractor the primary lead"
                            >
                              Set Primary
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            style={{ fontSize: '11px', color: 'var(--text-red)', padding: '2px 6px' }}
                            disabled={submitting || assignmentsLoading || Boolean(assignmentsError)}
                            onClick={() => handleRemoveContractor(idx)}
                            title="Remove contractor from this WO"
                          >
                            ✕
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                {/* Task 2: Contractor got resident info */}
                <div style={{
                  padding: '10px 12px',
                  background: 'var(--tint-bg)',
                  borderRadius: '6px',
                  border: '1px solid var(--tint-border)'
                }}>
                  <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '6px' }}>
                    TASK 2: Contractor got the resident & access info?
                  </div>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <button
                      type="button"
                      className={`btn btn-sm ${vendorGotInfo ? 'btn-success' : 'btn-secondary'}`}
                      style={{ flex: 1, fontWeight: vendorGotInfo ? 700 : 400 }}
                      onClick={() => setVendorGotInfo(true)}
                    >
                      {vendorGotInfo ? '✅ Yes, Info Provided' : 'Yes'}
                    </button>
                    <button
                      type="button"
                      className={`btn btn-sm ${!vendorGotInfo ? 'btn-danger' : 'btn-secondary'}`}
                      style={{ flex: 1, fontWeight: !vendorGotInfo ? 700 : 400 }}
                      onClick={() => setVendorGotInfo(false)}
                    >
                      {!vendorGotInfo ? '❌ No' : 'No'}
                    </button>
                  </div>
                </div>
              </div>

              {/* Task 3 & 4: RESIDENT INFO AS NOTE / COMMENT & SCHEDULE */}
              <div style={{
                background: 'var(--tint-bg)',
                padding: '16px',
                borderRadius: '8px',
                border: '1px solid var(--tint-border)'
              }}>
                <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-blue)', marginBottom: '10px' }}>
                  TASK 3: Resident Information & Timing Confirmation
                </div>

                {/* Resident info as single consolidated note/comment */}
                <div className="form-group" style={{ marginBottom: '12px' }}>
                  <label className="form-label" style={{ fontSize: '11px', display: 'flex', justifyContent: 'space-between' }}>
                    <span>Resident Info & Access Notes *</span>
                    <span style={{ color: 'var(--text-muted)' }}>Name, tel, gate codes, pet info, availability</span>
                  </label>
                  <textarea
                    className="form-input"
                    rows={3}
                    placeholder="e.g. John Doe (404-555-0100) - Gate code #4821. Resident works from home mornings, prefers Friday 10 AM. Dog inside will be crated."
                    value={residentNotes}
                    onChange={e => setResidentNotes(e.target.value)}
                    style={{ fontSize: '12px' }}
                  />
                </div>

                <div className="form-row" style={{ marginBottom: '12px' }}>
                  <div className="form-group" style={{ margin: 0 }}>
                    <label className="form-label" style={{ fontSize: '11px' }}>Agreed Visit Date</label>
                    <input
                      type="date"
                      className="form-input"
                      value={scheduledDate}
                      onChange={e => setScheduledDate(e.target.value)}
                    />
                  </div>
                  <div className="form-group" style={{ margin: 0 }}>
                    <label className="form-label" style={{ fontSize: '11px' }}>Time Slot</label>
                    <input
                      type="text"
                      className="form-input"
                      placeholder="e.g. 10:00 AM - 12:00 PM"
                      value={scheduledTime}
                      onChange={e => setScheduledTime(e.target.value)}
                    />
                  </div>
                </div>

                {/* Unresponsive Toggle / Action */}
                <div style={{ marginTop: '8px' }}>
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    style={{ color: 'var(--text-red)', padding: '4px 8px', fontSize: '12px' }}
                    onClick={() => setShowUnresponsiveInput(!showUnresponsiveInput)}
                  >
                    {showUnresponsiveInput ? 'Hide Unresponsive Log' : '⚠️ Resident is Unresponsive?'}
                  </button>

                  {showUnresponsiveInput && (
                    <div style={{ marginTop: '8px', padding: '10px', background: 'rgba(239, 68, 68, 0.1)', borderRadius: '6px', border: '1px solid rgba(239, 68, 68, 0.3)' }}>
                      <label className="form-label" style={{ fontSize: '11px', color: 'var(--text-red-soft)' }}>
                        Communication Attempt Note (Sitting Idle trying to reach resident):
                      </label>
                      <input
                        type="text"
                        className="form-input"
                        placeholder="e.g. Called resident twice, left voicemail regarding schedule"
                        value={unresponsiveNote}
                        onChange={e => setUnresponsiveNote(e.target.value)}
                        style={{ marginBottom: '8px', fontSize: '12px' }}
                      />
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        disabled={submitting}
                        onClick={() => handlePipelineAction('mark_resident_unresponsive', {
                          contact_note: unresponsiveNote,
                          resident_notes: residentNotes,
                          vendor_name: primaryContractor?.contractor_name || '',
                          vendor_phone: primaryContractor?.contractor_phone || '',
                          vendor_got_resident_info: vendorGotInfo ? 1 : 0,
                        })}
                      >
                        Log Unresponsive & Sit Idle
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Stage Transition Button */}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button
                type="button"
                className="btn btn-primary"
                disabled={submitting || assignmentsLoading || Boolean(assignmentsError) || assignedContractors.length === 0 || !vendorGotInfo || !residentNotes.trim()}
                onClick={() => handlePipelineAction('confirm_resident_schedule', {
                  vendor_name: primaryContractor?.contractor_name || '',
                  vendor_phone: primaryContractor?.contractor_phone || '',
                  vendor_got_resident_info: vendorGotInfo ? 1 : 0,
                  resident_notes: residentNotes.trim(),
                  scheduled_date: scheduledDate || getUtcMinus5DateStr(),
                  scheduled_time: scheduledTime || '10:00 AM',
                })}
              >
                {submitting ? 'Saving...' : 'Resident Confirmed ➔ Move to Scheduled'}
              </button>
            </div>
            {(!vendorGotInfo || assignedContractors.length === 0 || !residentNotes.trim()) && (
              <span style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'block', textAlign: 'right', marginTop: '4px' }}>
                * At least 1 contractor assigned, resident info noted, and contractor confirmation required.
              </span>
            )}
          </div>
        )}

        {/* STAGE 3: SCHEDULED (With Rescheduling & Phone Sell Options) */}
        {currentStage === 'Scheduled' && (
          <div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontSize: '18px' }}>📅</span>
                <h4 style={{ margin: 0, fontSize: '15px', color: 'var(--text-primary)', fontWeight: 700 }}>
                  Stage 3: Scheduled (Waiting for Visit)
                </h4>
              </div>

              {/* Reschedule Visit Button */}
              <button
                type="button"
                className="btn btn-sm btn-secondary"
                style={{ borderColor: 'rgba(139, 92, 246, 0.4)', color: 'var(--text-violet-soft)' }}
                onClick={() => {
                  setRescheduleDate(workOrder.scheduled_date || '');
                  setRescheduleTime(workOrder.scheduled_time || '');
                  setShowRescheduleModal(true);
                }}
              >
                🔄 Reschedule Visit {((workOrder as any).reschedule_count || 0) > 0 ? `(${(workOrder as any).reschedule_count})` : ''}
              </button>
            </div>
            <p style={{ fontSize: '13px', color: 'var(--text-secondary)', marginBottom: '14px', lineHeight: 1.5 }}>
              Task: <strong>Waiting for the scheduled visit</strong>. Once vendor/contractor arrives on site, CRO moves work order In Progress.
            </p>

            <div style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
              gap: '12px',
              padding: '14px',
              background: 'var(--tint-bg-strong)',
              borderRadius: '8px',
              border: '1px solid var(--tint-border)',
              marginBottom: '16px'
            }}>
              <div>
                <span style={{ fontSize: '11px', color: 'var(--text-tertiary)', textTransform: 'uppercase' }}>Scheduled Date & Time</span>
                <div style={{ fontSize: '16px', fontWeight: 700, color: 'var(--text-emerald)', marginTop: '2px' }}>
                  {workOrder.scheduled_date || 'Appointment Scheduled'} · {workOrder.scheduled_time || 'Pending slot'}
                </div>
                {((workOrder as any).reschedule_count || 0) > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowRescheduleHistoryList(!showRescheduleHistoryList)}
                    style={{ background: 'none', border: 'none', color: 'var(--text-violet-soft)', fontSize: '11px', cursor: 'pointer', padding: 0, marginTop: '4px', textDecoration: 'underline' }}
                  >
                    View {rescheduleHistory.length} Reschedule Logs
                  </button>
                )}
              </div>

              <div>
                <span style={{ fontSize: '11px', color: 'var(--text-tertiary)', textTransform: 'uppercase' }}>Assigned Contractors</span>
                <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)', marginTop: '2px' }}>
                  {assignedContractors.length > 0 ? (
                    assignedContractors.map(c => `${c.contractor_name} (${c.role || 'Crew'})`).join(', ')
                  ) : (
                    workOrder.vendor_name || 'Vendor Assigned'
                  )}
                </div>
              </div>

              <div>
                <span style={{ fontSize: '11px', color: 'var(--text-tertiary)', textTransform: 'uppercase' }}>Resident Notes</span>
                <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '2px', lineHeight: 1.4 }}>
                  {(workOrder as any).resident_notes || workOrder.resident_name || 'Resident contact confirmed'}
                </div>
              </div>
            </div>

            {/* Reschedule History Expander */}
            {showRescheduleHistoryList && rescheduleHistory.length > 0 && (
              <div style={{
                background: 'var(--tint-bg-strong)',
                padding: '12px',
                borderRadius: '8px',
                border: '1px solid rgba(139, 92, 246, 0.25)',
                marginBottom: '16px'
              }}>
                <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-violet-soft)', marginBottom: '8px' }}>
                  📜 Visit Reschedule Audit History
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {rescheduleHistory.map(h => (
                    <div key={h.id} style={{ fontSize: '12px', color: 'var(--text-secondary)', padding: '6px 8px', background: 'var(--tint-card-bg)', borderRadius: '4px' }}>
                      <span style={{ color: 'var(--text-primary)', fontWeight: 600 }}>{h.scheduled_date} ({h.scheduled_time})</span>
                      {h.old_date && <span style={{ color: 'var(--text-tertiary)' }}> — changed from {h.old_date}</span>}
                      <div style={{ color: 'var(--text-amber-bright)', marginTop: '2px' }}>Reason: {h.reason || 'Not specified'}</div>
                      <div style={{ fontSize: '10px', color: 'var(--text-tertiary)', marginTop: '2px' }}>
                        By {h.rescheduled_by || 'CRO'} at {formatUtcMinus5DateTime(h.created_at, { includeSeconds: false, shortTz: true })}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Phone Sell Section in Stage 3 */}
            <div style={{
              background: 'var(--tint-bg)',
              padding: '12px 14px',
              borderRadius: '8px',
              border: '1px solid var(--tint-border)',
              marginBottom: '16px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '10px'
            }}>
              <div>
                <span style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-sky)' }}>📱 Phone Sell Records ({phoneSells.length})</span>
                <div style={{ fontSize: '11px', color: 'var(--text-tertiary)' }}>Record any materials or items sold over phone with receipts.</div>
              </div>
              <button
                type="button"
                className="btn btn-sm btn-secondary"
                style={{ fontSize: '11px' }}
                onClick={() => setShowPhoneSellModal(true)}
              >
                + Record Phone Sell
              </button>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="btn btn-primary"
                disabled={submitting}
                onClick={() => handlePipelineAction('vendor_at_property', {})}
              >
                {submitting ? 'Updating...' : '🚗 Contractor Is at the Property ➔ Move to In Progress'}
              </button>
            </div>
          </div>
        )}

        {/* STAGE 4: IN PROGRESS (Photos, QC, Onsite Designation & Phone Sell) */}
        {currentStage === 'In progress' && (
          <div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontSize: '18px' }}>🔨</span>
                <h4 style={{ margin: 0, fontSize: '15px', color: 'var(--text-primary)', fontWeight: 700 }}>
                  Stage 4: In Progress
                </h4>
              </div>

              {/* Onsite Job Declaration Toggle */}
              <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                <button
                  type="button"
                  className="btn btn-sm"
                  style={{
                    background: isOnsiteJob ? 'rgba(245, 158, 11, 0.2)' : 'var(--tint-card-bg)',
                    border: isOnsiteJob ? '1px solid rgba(245, 158, 11, 0.5)' : '1px solid var(--tint-border)',
                    color: isOnsiteJob ? 'var(--text-amber-bright)' : 'var(--text-secondary)',
                    fontSize: '12px',
                    fontWeight: 600
                  }}
                  onClick={() => setShowOnsiteModal(true)}
                >
                  {isOnsiteJob ? '📌 Onsite Job Active' : '📌 Mark as Onsite Job'}
                </button>

                <button
                  type="button"
                  className="btn btn-sm btn-secondary"
                  style={{ fontSize: '12px', borderColor: 'rgba(56, 189, 248, 0.4)', color: 'var(--text-sky)' }}
                  onClick={() => setShowPhoneSellModal(true)}
                >
                  📱 Phone Sells ({phoneSells.length})
                </button>
              </div>
            </div>
            <p style={{ fontSize: '13px', color: 'var(--text-secondary)', marginBottom: '14px', lineHeight: 1.5 }}>
              Active on-site tasks: Verify contractors on site, check uploaded photos, manage phone sells, and perform Quality Control (QC).
            </p>

            {/* Active Phone Sells Table if any */}
            {phoneSells.length > 0 && (
              <div style={{
                background: 'var(--tint-bg-strong)',
                borderRadius: '8px',
                padding: '12px',
                border: '1px solid rgba(56, 189, 248, 0.25)',
                marginBottom: '16px'
              }}>
                <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-sky)', marginBottom: '8px' }}>
                  📱 Recorded Phone Sells
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {phoneSells.map(s => (
                    <div
                      key={s.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '8px 12px',
                        background: 'var(--tint-card-bg)',
                        borderRadius: '6px',
                        fontSize: '12px'
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <span style={{
                          fontWeight: 700,
                          color: 'var(--text-emerald)',
                          fontSize: '11px',
                          padding: '2px 6px',
                          borderRadius: '4px',
                          background: 'rgba(16, 185, 129, 0.15)'
                        }}>
                          SELL
                        </span>
                        <strong style={{ color: 'var(--text-primary)' }}>{s.item_description || s.item_name}</strong>
                        <span style={{ color: 'var(--text-emerald)', fontWeight: 600 }}>
                          ${Number(s.amount).toFixed(2)}
                        </span>
                        {(s.receipt_reference || s.receipt_number) && (
                          <span style={{ color: 'var(--text-blue)', fontSize: '11px' }}>
                            Ref: {s.receipt_reference || s.receipt_number}
                          </span>
                        )}
                        {s.receipt_url && (
                          <a
                            href={s.receipt_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                              fontSize: '11px',
                              padding: '2px 8px',
                              borderRadius: '4px',
                              background: 'rgba(99, 102, 241, 0.2)',
                              color: 'var(--text-indigo)',
                              textDecoration: 'none',
                              border: '1px solid rgba(99, 102, 241, 0.4)'
                            }}
                          >
                            📄 View Receipt
                          </a>
                        )}
                      </div>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        style={{ color: 'var(--text-red)', fontSize: '11px', padding: '2px 6px' }}
                        onClick={() => handleDeletePhoneSell(s.id)}
                      >
                        ✕
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '12px', marginBottom: '16px' }}>
              {/* Task 1: Vendor at Property */}
              <div style={{
                background: 'var(--tint-bg)',
                padding: '12px',
                borderRadius: '8px',
                border: '1px solid var(--tint-border)'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
                  <span style={{ color: 'var(--text-emerald)', fontSize: '16px' }}>✅</span>
                  <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)' }}>
                    1. Contractor at Property
                  </span>
                </div>
                <span style={{ fontSize: '12px', color: 'var(--text-tertiary)' }}>
                  Arrived: {workOrder.vendor_arrived_at ? formatUtcMinus5DateTime(workOrder.vendor_arrived_at, { includeSeconds: false, shortTz: true }) : 'On Site Verified'}
                </span>
              </div>

              {/* Task 2: Photos Uploaded */}
              <div style={{
                background: 'var(--tint-bg)',
                padding: '12px',
                borderRadius: '8px',
                border: '1px solid var(--tint-border)'
              }}>
                <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-emerald)', marginBottom: '6px' }}>
                  2. Photos Uploaded
                </div>
                <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                  <input
                    type="number"
                    className="form-input"
                    value={photosCount}
                    min={1}
                    onChange={e => setPhotosCount(Number(e.target.value))}
                    style={{ width: '80px', padding: '4px 8px', fontSize: '12px' }}
                  />
                  <span style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>Photos verified</span>
                </div>
              </div>

              {/* Task 3: QC Done */}
              <div style={{
                background: 'var(--tint-bg)',
                padding: '12px',
                borderRadius: '8px',
                border: '1px solid var(--tint-border)',
                gridColumn: '1 / -1'
              }}>
                <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-amber)', marginBottom: '6px' }}>
                  3. Quality Control (QC) Sign-off
                </div>
                <textarea
                  className="form-input"
                  placeholder="Enter QC audit findings / notes (e.g. Verified framing, paint touchups complete, site clean)"
                  rows={2}
                  value={qcNotes}
                  onChange={e => setQcNotes(e.target.value)}
                  style={{ fontSize: '12px', marginBottom: '8px' }}
                />
                <span style={{ fontSize: '11px', color: 'var(--text-tertiary)', display: 'block' }}>
                  Completing QC marks the work order as RFO and starts the submission turnaround timer.
                </span>
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="btn btn-primary"
                disabled={submitting}
                onClick={() => handlePipelineAction('qc_done', {
                  photos_count: photosCount,
                  photos_notes: photosNotes,
                  qc_notes: qcNotes,
                })}
              >
                {submitting ? 'Verifying...' : '✔ QC Done (Will Make Work Order RFO) ➔'}
              </button>
            </div>
          </div>
        )}

        {/* STAGE 5: RFO */}
        {currentStage === 'RFO' && (
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
              <span style={{ fontSize: '18px' }}>📋</span>
              <h4 style={{ margin: 0, fontSize: '15px', color: 'var(--text-primary)', fontWeight: 700 }}>
                Stage 5: RFO (Ready For Office)
              </h4>
            </div>
            <p style={{ fontSize: '13px', color: 'var(--text-secondary)', marginBottom: '14px', lineHeight: 1.5 }}>
              Calculate turnaround time to submit the work order after completing work. After submitting work and invoice, the work order will be Closed.
            </p>

            <div style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '14px 18px',
              background: 'rgba(139, 92, 246, 0.12)',
              borderRadius: '8px',
              border: '1px solid rgba(139, 92, 246, 0.3)',
              marginBottom: '16px',
              flexWrap: 'wrap',
              gap: '12px'
            }}>
              <div>
                <span style={{ fontSize: '11px', textTransform: 'uppercase', color: 'var(--text-violet-soft)', fontWeight: 700 }}>
                  1. Submission Turnaround Clock
                </span>
                <div style={{ fontSize: '20px', fontWeight: 800, color: 'var(--text-primary)', marginTop: '2px' }}>
                  ⏱️ {formatDuration(workOrder.work_completed_at || workOrder.qc_done_at || workOrder.updated_at)} elapsed
                </div>
                <span style={{ fontSize: '11px', color: 'var(--text-tertiary)' }}>
                  Work completed on: {workOrder.work_completed_at ? formatUtcMinus5DateTime(workOrder.work_completed_at, { includeSeconds: false, shortTz: true }) : 'Today'}
                </span>
              </div>

              <div style={{ textAlign: 'right' }}>
                <span style={{ fontSize: '11px', color: 'var(--text-emerald)', fontWeight: 600 }}>
                  ● Quality Inspection: PASSED
                </span>
                <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                  {workOrder.qc_notes || 'All checklist items verified'}
                </div>
              </div>
            </div>

            {/* Task 2: Invoice & Submission */}
            <div style={{
              background: 'var(--tint-bg)',
              padding: '14px',
              borderRadius: '8px',
              border: '1px solid var(--tint-border)',
              marginBottom: '16px'
            }}>
              <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-emerald)', marginBottom: '8px' }}>
                2. CRO Invoice & Work Submission
              </div>
              <div className="form-row">
                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label" style={{ fontSize: '11px' }}>
                    Invoiced Amount to Client ($) *
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    className="form-input"
                    placeholder="e.g. 1850.00"
                    value={clientInvoiceAmount}
                    onChange={e => setClientInvoiceAmount(e.target.value)}
                  />
                  <span style={{ display: 'block', marginTop: '4px', fontSize: '11px', color: 'var(--text-muted)' }}>
                    Same as Approval Amount{workOrder.invoice_amount != null ? ` ($${Number(workOrder.invoice_amount).toFixed(2)})` : ''} by default — change only if client invoice differs.
                  </span>
                </div>
                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label" style={{ fontSize: '11px' }}>Invoice Notes / Reference</label>
                  <input
                    type="text"
                    className="form-input"
                    placeholder="e.g. Invoice INV-2026-902 submitted to client"
                    value={invoiceNotes}
                    onChange={e => setInvoiceNotes(e.target.value)}
                  />
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="btn btn-primary"
                disabled={submitting || !clientInvoiceAmount}
                onClick={() => handlePipelineAction('submit_and_close', {
                  client_invoice_amount: Number(clientInvoiceAmount),
                  invoice_notes: invoiceNotes,
                })}
              >
                {submitting ? 'Submitting...' : '🏁 Submit Work & Close Work Order ➔'}
              </button>
            </div>
          </div>
        )}

        {/* STAGE 6: CLOSED */}
        {currentStage === 'Closed' && (
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
              <span style={{ fontSize: '18px' }}>🏁</span>
              <h4 style={{ margin: 0, fontSize: '15px', color: 'var(--text-emerald)', fontWeight: 700 }}>
                Stage 6: Closed & Settled
              </h4>
            </div>
            <p style={{ fontSize: '13px', color: 'var(--text-secondary)', marginBottom: '14px' }}>
              This work order has completed its full lifecycle through the Residential Development pipeline.
            </p>

            <div style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
              gap: '12px',
              padding: '14px',
              background: 'rgba(16, 185, 129, 0.08)',
              borderRadius: '8px',
              border: '1px solid rgba(16, 185, 129, 0.25)'
            }}>
              <div>
                <span style={{ fontSize: '11px', color: 'var(--text-tertiary)', textTransform: 'uppercase' }}>Turnaround Time</span>
                <div style={{ fontSize: '16px', fontWeight: 700, color: 'var(--text-primary)' }}>
                  {formatDuration(workOrder.work_completed_at, workOrder.submitted_at || workOrder.updated_at)}
                </div>
              </div>

              <div>
                <span style={{ fontSize: '11px', color: 'var(--text-tertiary)', textTransform: 'uppercase' }}>Approval Amount</span>
                <div style={{ fontSize: '16px', fontWeight: 700, color: 'var(--text-primary)' }}>
                  {workOrder.invoice_amount != null ? `$${Number(workOrder.invoice_amount).toFixed(2)}` : '—'}
                </div>
              </div>

              <div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '11px', color: 'var(--text-tertiary)', textTransform: 'uppercase' }}>
                    Invoiced Amount to Client
                  </span>
                  {(() => {
                    const eff = workOrder.client_invoice_amount ?? workOrder.invoice_amount;
                    if (workOrder.invoice_amount == null || eff == null) return null;
                    const isSame = Number(eff) === Number(workOrder.invoice_amount);
                    return (
                      <span style={{
                        fontSize: '10px',
                        fontWeight: 700,
                        padding: '1px 6px',
                        borderRadius: '4px',
                        background: isSame ? 'var(--tint-badge-bg)' : 'var(--warning-bg)',
                        color: isSame ? 'var(--text-secondary)' : 'var(--text-amber)',
                      }}>
                        {isSame ? 'Same as Approval' : 'Adjusted'}
                      </span>
                    );
                  })()}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginTop: '2px' }}>
                  <div style={{ fontSize: '16px', fontWeight: 700, color: 'var(--text-emerald)' }}>
                    {(workOrder.client_invoice_amount ?? workOrder.invoice_amount) != null
                      ? `$${Number(workOrder.client_invoice_amount ?? workOrder.invoice_amount).toFixed(2)}`
                      : '—'}
                  </div>
                  {isHodOrManager ? (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      style={{ fontSize: '11px', padding: '2px 8px' }}
                      onClick={() => {
                        const eff = workOrder.client_invoice_amount ?? workOrder.invoice_amount;
                        setEditClientInvoiceValue(eff != null ? String(eff) : '');
                        setEditClientInvoiceReason('');
                        setShowEditClientInvoice(v => !v);
                      }}
                    >
                      ✏️ Change Amount
                    </button>
                  ) : currentUser?.role === 'CRO' ? (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      style={{ fontSize: '11px', padding: '2px 8px' }}
                      onClick={() => setFinEditOpenKey(k => k + 1)}
                    >
                      📋 Request Change
                    </button>
                  ) : null}
                </div>
              </div>

              <div>
                <span style={{ fontSize: '11px', color: 'var(--text-tertiary)', textTransform: 'uppercase' }}>Contractors</span>
                <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)' }}>
                  {assignedContractors.length > 0 ? assignedContractors.map(c => c.contractor_name).join(', ') : workOrder.vendor_name || 'Vendor Verified'}
                </div>
              </div>

              <div>
                <span style={{ fontSize: '11px', color: 'var(--text-tertiary)', textTransform: 'uppercase' }}>Client Pay Date</span>
                <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-blue)' }}>
                  {clientPayDate ? `${clientPayDate} (${clientPayDateType})` : '—'}
                </div>
              </div>
            </div>

            {isHodOrManager && showEditClientInvoice && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setSavingClientInvoice(true);
                  setError('');
                  setSuccessMsg('');
                  try {
                    const res = await fetch(`/api/work-orders/${workOrder.id}`, {
                      method: 'PUT',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({
                        action: 'update_rd_client_invoice',
                        client_invoice_amount: editClientInvoiceValue.trim(),
                        reason: editClientInvoiceReason.trim() || undefined,
                      }),
                    });
                    const data = await res.json();
                    if (!res.ok) {
                      setError(data.error || 'Failed to update Invoiced Amount to Client');
                      return;
                    }
                    setShowEditClientInvoice(false);
                    setEditClientInvoiceReason('');
                    setSuccessMsg(`Invoiced Amount to Client updated to $${Number(editClientInvoiceValue).toFixed(2)}.`);
                    onUpdate?.();
                  } catch {
                    setError('Network error updating Invoiced Amount to Client');
                  } finally {
                    setSavingClientInvoice(false);
                  }
                }}
                style={{
                  marginTop: '12px',
                  padding: '14px',
                  borderRadius: '8px',
                  background: 'var(--bg-card)',
                  border: '1px solid var(--border-primary)',
                }}
              >
                <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '10px' }}>
                  Update Invoiced Amount to Client (HOD / Manager Permission)
                </div>
                <div className="form-row">
                  <div className="form-group" style={{ margin: 0 }}>
                    <label className="form-label" style={{ fontSize: '11px' }}>New Invoiced Amount ($)*</label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      required
                      className="form-input"
                      value={editClientInvoiceValue}
                      onChange={e => setEditClientInvoiceValue(e.target.value)}
                    />
                  </div>
                  <div className="form-group" style={{ margin: 0 }}>
                    <label className="form-label" style={{ fontSize: '11px' }}>Reason / Note (Optional)</label>
                    <input
                      type="text"
                      className="form-input"
                      placeholder="e.g. Adjusted per final client approval"
                      value={editClientInvoiceReason}
                      onChange={e => setEditClientInvoiceReason(e.target.value)}
                    />
                  </div>
                </div>
                <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end', marginTop: '10px' }}>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={savingClientInvoice}
                    onClick={() => setShowEditClientInvoice(false)}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="btn btn-primary btn-sm"
                    disabled={savingClientInvoice || !editClientInvoiceValue.trim()}
                  >
                    {savingClientInvoice ? 'Saving...' : '💾 Save Amount'}
                  </button>
                </div>
              </form>
            )}
          </div>
        )}

        {currentUser && (currentStage === 'Closed' || workOrder.status === 'Paid & Closed') &&
          (currentUser.role === 'CRO' || canReviewRdFinancialEdits(currentUser)) && (
            <RdFinancialEditRequests
              key={workOrder.id}
              currentUser={currentUser}
              workOrder={workOrder}
              onUpdate={onUpdate}
              initialOpenField={finEditOpenKey > 0 ? 'client_invoice_amount' : null}
              initialOpenKey={finEditOpenKey}
            />
          )}

        {/* ========================================================================= */}
        {/* CHILD WORK ORDERS & PROJECT FINANCIAL ROLLUP MODULE */}
        {/* ========================================================================= */}
        {(!workOrder.parent_wo_id || childrenList.length > 0) && (
          <div style={{
            marginTop: '20px',
            padding: '16px',
            background: 'var(--tint-bg-strong)',
            borderRadius: '10px',
            border: '1px solid var(--tint-border)'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px', flexWrap: 'wrap', gap: '10px' }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span style={{ fontSize: '18px' }}>👶</span>
                  <h4 style={{ margin: 0, fontSize: '15px', color: 'var(--text-primary)', fontWeight: 700 }}>
                    Child Work Orders & Sub-Scopes ({childrenList.length})
                  </h4>
                </div>
                <span style={{ fontSize: '12px', color: 'var(--text-tertiary)' }}>
                  Sub-tasks, trades, and supplemental project scopes linked under #{workOrder.wo_number}
                </span>
              </div>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                style={{ fontSize: '12px' }}
                onClick={handleOpenChildWoModal}
              >
                + Create Child WO
              </button>
            </div>

            {/* Financial Rollup Bar */}
            {projectFinancials && (
              <div style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))',
                gap: '10px',
                padding: '12px 14px',
                background: 'var(--tint-bg)',
                borderRadius: '8px',
                border: '1px solid var(--tint-border)',
                marginBottom: '14px'
              }}>
                <div>
                  <span style={{ fontSize: '10px', textTransform: 'uppercase', color: 'var(--text-tertiary)', fontWeight: 700 }}>
                    Total Project Budget
                  </span>
                  <div style={{ fontSize: '15px', fontWeight: 800, color: 'var(--text-sky)', marginTop: '2px' }}>
                    ${Number(projectFinancials.total_approved_amount || 0).toFixed(2)}
                  </div>
                </div>
                <div>
                  <span style={{ fontSize: '10px', textTransform: 'uppercase', color: 'var(--text-tertiary)', fontWeight: 700 }}>
                    Total Invoiced
                  </span>
                  <div style={{ fontSize: '15px', fontWeight: 800, color: 'var(--text-emerald)', marginTop: '2px' }}>
                    ${Number(projectFinancials.total_client_invoice || 0).toFixed(2)}
                  </div>
                </div>
                <div>
                  <span style={{ fontSize: '10px', textTransform: 'uppercase', color: 'var(--text-tertiary)', fontWeight: 700 }}>
                    Contractor Pay
                  </span>
                  <div style={{ fontSize: '15px', fontWeight: 800, color: 'var(--text-amber)', marginTop: '2px' }}>
                    ${Number(projectFinancials.total_contractor_payment || 0).toFixed(2)}
                  </div>
                </div>
                <div>
                  <span style={{ fontSize: '10px', textTransform: 'uppercase', color: 'var(--text-tertiary)', fontWeight: 700 }}>
                    Phone Sells
                  </span>
                  <div style={{ fontSize: '15px', fontWeight: 800, color: 'var(--text-violet)', marginTop: '2px' }}>
                    ${Number(projectFinancials.total_phone_sells || 0).toFixed(2)}
                  </div>
                </div>
                <div>
                  <span style={{ fontSize: '10px', textTransform: 'uppercase', color: 'var(--text-tertiary)', fontWeight: 700 }}>
                    Net Project Margin
                  </span>
                  <div style={{
                    fontSize: '15px',
                    fontWeight: 800,
                    color: projectFinancials.net_project_margin >= 0 ? 'var(--text-emerald)' : 'var(--text-red)',
                    marginTop: '2px'
                  }}>
                    ${Number(projectFinancials.net_project_margin || 0).toFixed(2)}
                    <span style={{ fontSize: '11px', marginLeft: '4px', opacity: 0.8 }}>
                      ({projectFinancials.margin_percentage?.toFixed(1) || 0}%)
                    </span>
                  </div>
                </div>
                <div>
                  <span style={{ fontSize: '10px', textTransform: 'uppercase', color: 'var(--text-tertiary)', fontWeight: 700 }}>
                    Scopes Completed
                  </span>
                  <div style={{ fontSize: '15px', fontWeight: 800, color: 'var(--text-primary)', marginTop: '2px' }}>
                    {projectFinancials.completed_children || 0} / {childrenList.length}
                  </div>
                </div>
              </div>
            )}

            {/* Warning if parent is at RFO/Closed while children are still active */}
            {(currentStage === 'RFO' || currentStage === 'Closed') && childrenList.some(c => c.rd_stage !== 'Closed' && c.status !== 'Closed') && (
              <div style={{
                padding: '10px 14px',
                borderRadius: '8px',
                background: 'rgba(245, 158, 11, 0.12)',
                border: '1px solid rgba(245, 158, 11, 0.35)',
                color: 'var(--text-amber)',
                fontSize: '12px',
                marginBottom: '12px',
                display: 'flex',
                alignItems: 'center',
                gap: '8px'
              }}>
                <span>⚠️</span>
                <span>
                  <strong>Notice:</strong> {childrenList.filter(c => c.rd_stage !== 'Closed' && c.status !== 'Closed').length} child work order(s) under this project are still active/in progress.
                </span>
              </div>
            )}

            {/* Children List */}
            {childrenList.length === 0 ? (
              <div style={{
                padding: '24px 16px',
                textAlign: 'center',
                color: 'var(--text-tertiary)',
                fontSize: '12px',
                border: '1px dashed var(--tint-border-dashed)',
                borderRadius: '8px'
              }}>
                No child work orders created yet for this project. Use the "+ Create Child WO" button above to add supplemental trades, phases, or specialized sub-jobs.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {childrenList.map((child: any) => (
                  <div
                    key={child.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '10px 14px',
                      background: 'var(--tint-bg)',
                      borderRadius: '8px',
                      border: '1px solid var(--tint-border)',
                      flexWrap: 'wrap',
                      gap: '10px'
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                      <span style={{ fontWeight: 800, color: 'var(--text-sky)', fontSize: '13px' }}>
                        {child.wo_number}
                      </span>
                      <span style={{
                        padding: '2px 8px',
                        borderRadius: '4px',
                        fontSize: '11px',
                        fontWeight: 700,
                        background: child.rd_stage === 'Closed' ? 'rgba(16, 185, 129, 0.2)' : 'rgba(56, 189, 248, 0.15)',
                        color: child.rd_stage === 'Closed' ? 'var(--text-emerald)' : 'var(--text-sky)'
                      }}>
                        {child.rd_stage || child.status}
                      </span>
                      <strong style={{ color: 'var(--text-primary)', fontSize: '12px' }}>
                        {child.child_scope || child.work_type || 'Supplemental Scope'}
                      </strong>
                      <span style={{ color: 'var(--text-tertiary)', fontSize: '11px' }}>
                        Contractor: {child.contractor_names || child.vendor_name || 'Not Assigned'}
                      </span>
                      {child.invoice_amount ? (
                        <span style={{ color: 'var(--text-emerald)', fontSize: '11px', fontWeight: 600 }}>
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
      </div>

      {/* ========================================================================= */}
      {/* MODAL 1: ADD CONTRACTOR MODAL */}
      {/* ========================================================================= */}
      {showAddContractorModal && (
        <div style={modalOverlayStyle}>
          <div style={modalCardStyle}>
            <div style={modalHeaderStyle}>
              <h3 style={{ margin: 0, fontSize: '17px', color: 'var(--text-primary)' }}>+ Assign Contractor / Crew</h3>
              <button type="button" disabled={submitting} onClick={() => setShowAddContractorModal(false)} className="btn btn-ghost btn-sm">✕</button>
            </div>
            <div style={{ display: 'flex', gap: '8px', marginBottom: '12px' }}>
              {(['saved', 'manual'] as const).map(mode => (
                <button
                  key={mode}
                  type="button"
                  className={`btn btn-sm ${contractorMode === mode ? 'btn-primary' : 'btn-secondary'}`}
                  aria-pressed={contractorMode === mode}
                  disabled={submitting}
                  onClick={() => {
                    setContractorMode(mode);
                    setSelectedContractorId('');
                    setNewContractorName('');
                    setNewContractorPhone('');
                    setNewContractorTrade('');
                    setContractorSaveError('');
                  }}
                >
                  {mode === 'saved' ? 'Select Saved Contractor' : 'Enter New Contractor'}
                </button>
              ))}
            </div>
            {contractorMode === 'saved' ? (
              <div className="form-group" style={{ marginBottom: '12px' }}>
                <label htmlFor="rd-saved-contractor" className="form-label">Saved Contractor / Crew *</label>
                <select
                  id="rd-saved-contractor"
                  className="form-input"
                  value={selectedContractorId}
                  disabled={submitting || contractorsLoading || Boolean(contractorsError)}
                  onChange={e => {
                    const selected = contractorsList.find(c => c.id === Number(e.target.value));
                    setSelectedContractorId(e.target.value);
                    setNewContractorPhone(selected?.phone || '');
                    setNewContractorTrade(selected?.trade || '');
                    setContractorSaveError('');
                  }}
                >
                  <option value="">{contractorsLoading ? 'Loading saved contractors...' : 'Select a saved contractor...'}</option>
                  {contractorsList.map(c => {
                    const assigned = assignedContractors.some(a => a.contractor_id === c.id);
                    return (
                      <option key={c.id} value={c.id} disabled={assigned}>
                        {[c.name, c.trade, c.llc_name].filter(Boolean).join(' · ')}{assigned ? ' (Already assigned)' : ''}
                      </option>
                    );
                  })}
                </select>
                {contractorsError ? (
                  <div role="alert" style={{ marginTop: '8px', color: 'var(--text-secondary)' }}>
                    {contractorsError}{' '}
                    <button type="button" className="btn btn-sm btn-secondary" onClick={() => setContractorsReload(n => n + 1)}>Retry</button>
                  </div>
                ) : !contractorsLoading && contractorsList.length === 0 ? (
                  <p style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                    No saved contractors are available for your permitted Residential LLCs. Manage saved contractors in <Link href="/rd/contractors">Contractors &amp; Crews</Link>, or enter a new contractor for this work order.
                  </p>
                ) : null}
              </div>
            ) : (
              <div className="form-group" style={{ marginBottom: '12px' }}>
                <label htmlFor="rd-new-contractor" className="form-label">Contractor / Crew Name *</label>
                <input
                  id="rd-new-contractor"
                  type="text"
                  className="form-input"
                  placeholder="e.g. Apex Trades Group or Southside Framing Crew"
                  value={newContractorName}
                  disabled={submitting}
                  onChange={e => setNewContractorName(e.target.value)}
                />
                <p style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>Adds a contractor to this work order. To save a reusable profile, use <Link href="/rd/contractors">Contractors &amp; Crews</Link>.</p>
              </div>
            )}
            {contractorSaveError && <p role="alert" style={{ color: 'var(--text-primary)' }}>{contractorSaveError}</p>}
            <div className="form-row" style={{ marginBottom: '12px' }}>
              <div className="form-group" style={{ margin: 0 }}>
                <label className="form-label" style={{ fontSize: '12px' }}>Phone Number</label>
                <input
                  type="text"
                  className="form-input"
                  placeholder="(404) 555-0192"
                  value={newContractorPhone}
                  onChange={e => setNewContractorPhone(e.target.value)}
                />
              </div>
              <div className="form-group" style={{ margin: 0 }}>
                <label className="form-label" style={{ fontSize: '12px' }}>Trade Specialty</label>
                <input
                  type="text"
                  className="form-input"
                  placeholder="e.g. Plumbing, HVAC, Drywall"
                  value={newContractorTrade}
                  onChange={e => setNewContractorTrade(e.target.value)}
                />
              </div>
            </div>
            <div className="form-group" style={{ marginBottom: '18px' }}>
              <label className="form-label" style={{ fontSize: '12px' }}>Role on this WO</label>
              <select className="form-input" value={newContractorRole} onChange={e => setNewContractorRole(e.target.value)}>
                <option value="Primary Contractor">Primary Contractor</option>
                <option value="Sub-crew / Trade">Sub-crew / Trade</option>
                <option value="Specialist / Electrician">Specialist / Electrician</option>
                <option value="Specialist / Plumber">Specialist / Plumber</option>
                <option value="Assistant Crew">Assistant Crew</option>
              </select>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <button type="button" className="btn btn-secondary" disabled={submitting} onClick={() => setShowAddContractorModal(false)}>Cancel</button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={submitting || assignmentsLoading || Boolean(assignmentsError) || (contractorMode === 'saved' ? contractorsLoading || Boolean(contractorsError) || !selectedContractorId : !newContractorName.trim())}
                onClick={handleAddContractor}
              >
                {submitting ? 'Saving...' : 'Assign to Work Order'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 2: RESCHEDULE VISIT MODAL */}
      {/* ========================================================================= */}
      {showRescheduleModal && (
        <div style={modalOverlayStyle}>
          <div style={modalCardStyle}>
            <div style={modalHeaderStyle}>
              <h3 style={{ margin: 0, fontSize: '17px', color: 'var(--text-primary)' }}>🔄 Reschedule Contractor Visit</h3>
              <button type="button" onClick={() => setShowRescheduleModal(false)} className="btn btn-ghost btn-sm">✕</button>
            </div>
            <div className="form-row" style={{ marginBottom: '14px' }}>
              <div className="form-group" style={{ margin: 0 }}>
                <label className="form-label" style={{ fontSize: '12px' }}>New Scheduled Date *</label>
                <input
                  type="date"
                  className="form-input"
                  value={rescheduleDate}
                  onChange={e => setRescheduleDate(e.target.value)}
                />
              </div>
              <div className="form-group" style={{ margin: 0 }}>
                <label className="form-label" style={{ fontSize: '12px' }}>New Time Slot *</label>
                <input
                  type="text"
                  className="form-input"
                  placeholder="e.g. 2:00 PM - 4:00 PM"
                  value={rescheduleTime}
                  onChange={e => setRescheduleTime(e.target.value)}
                />
              </div>
            </div>
            <div className="form-group" style={{ marginBottom: '18px' }}>
              <label className="form-label" style={{ fontSize: '12px' }}>Reschedule Reason * (Required)</label>
              <textarea
                className="form-input"
                rows={3}
                placeholder="Explain why visit is being rescheduled (e.g. Resident called requesting afternoon; vendor vehicle broke down; weather delay)..."
                value={rescheduleReason}
                onChange={e => setRescheduleReason(e.target.value)}
              />
              <span style={{ fontSize: '11px', color: 'var(--text-tertiary)', marginTop: '4px', display: 'block' }}>
                Rescheduling history is logged permanently for audit and compliance.
              </span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <button type="button" className="btn btn-secondary" onClick={() => setShowRescheduleModal(false)}>Cancel</button>
              <button type="button" className="btn btn-primary" disabled={submitting || !rescheduleReason.trim()} onClick={handleRescheduleSubmit}>
                {submitting ? 'Saving...' : 'Confirm Reschedule'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 3: FLAG PROJECT AS ISSUE MODAL */}
      {/* ========================================================================= */}
      {showFlagIssueModal && (
        <div style={modalOverlayStyle}>
          <div style={{ ...modalCardStyle, borderColor: 'rgba(239, 68, 68, 0.4)' }}>
            <div style={modalHeaderStyle}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontSize: '20px' }}>⚠️</span>
                <h3 style={{ margin: 0, fontSize: '17px', color: 'var(--text-red-soft)' }}>Mark Project as Issue</h3>
              </div>
              <button type="button" onClick={() => setShowFlagIssueModal(false)} className="btn btn-ghost btn-sm">✕</button>
            </div>
            <div className="form-group" style={{ marginBottom: '18px' }}>
              <label className="form-label" style={{ fontSize: '12px', color: 'var(--text-primary)' }}>Issue Reason & Detail * (Required)</label>
              <textarea
                className="form-input"
                rows={4}
                placeholder="Explain the issue encountered (e.g. Material shortage, unexpected structural damage requiring permit, contractor dispute, resident refusing entry)..."
                value={flagIssueReason}
                onChange={e => setFlagIssueReason(e.target.value)}
              />
              <span style={{ fontSize: '11px', color: 'var(--text-tertiary)', marginTop: '4px', display: 'block' }}>
                Can be raised at any stage prior to closing. Once the issue is resolved, staff can mark it active again.
              </span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <button type="button" className="btn btn-secondary" onClick={() => setShowFlagIssueModal(false)}>Cancel</button>
              <button
                type="button"
                className="btn btn-danger"
                disabled={submitting || flagIssueReason.trim().length < 5}
                onClick={handleFlagIssue}
              >
                {submitting ? 'Marking...' : '⚠️ Flag as Issue'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 4: RESOLVE ISSUE MODAL */}
      {/* ========================================================================= */}
      {showResolveIssueModal && (
        <div style={modalOverlayStyle}>
          <div style={{ ...modalCardStyle, borderColor: 'rgba(16, 185, 129, 0.4)' }}>
            <div style={modalHeaderStyle}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontSize: '20px' }}>✅</span>
                <h3 style={{ margin: 0, fontSize: '17px', color: 'var(--text-emerald)' }}>Resolve Issue & Mark Active</h3>
              </div>
              <button type="button" onClick={() => setShowResolveIssueModal(false)} className="btn btn-ghost btn-sm">✕</button>
            </div>
            <div className="form-group" style={{ marginBottom: '18px' }}>
              <label className="form-label" style={{ fontSize: '12px', color: 'var(--text-primary)' }}>Resolution Comment * (Required)</label>
              <textarea
                className="form-input"
                rows={4}
                placeholder="Explain how the issue was fixed (e.g. Permits granted, alternate contractor dispatched, resident re-contacted and agreed)..."
                value={resolveIssueComment}
                onChange={e => setResolveIssueComment(e.target.value)}
              />
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <button type="button" className="btn btn-secondary" onClick={() => setShowResolveIssueModal(false)}>Cancel</button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={submitting || !resolveIssueComment.trim()}
                onClick={handleResolveIssue}
              >
                {submitting ? 'Updating...' : '✅ Mark Active'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 5: RECORD PHONE SELL */}
      {/* ========================================================================= */}
      {showPhoneSellModal && (
        <div style={modalOverlayStyle}>
          <div style={modalCardStyle}>
            <div style={modalHeaderStyle}>
              <h3 style={{ margin: 0, fontSize: '17px', color: 'var(--text-primary)' }}>📱 Record Phone Sell</h3>
              <button type="button" onClick={() => setShowPhoneSellModal(false)} className="btn btn-ghost btn-sm">✕</button>
            </div>
            <p style={{ fontSize: '12px', color: 'var(--text-secondary)', marginBottom: '14px' }}>
              Record items or materials sold over the phone for this work order and attach a receipt file in PDF or image format.
            </p>
            <div className="form-row" style={{ marginBottom: '12px' }}>
              <div className="form-group" style={{ margin: 0 }}>
                <label className="form-label" style={{ fontSize: '12px' }}>Amount ($) *</label>
                <input
                  type="number"
                  step="0.01"
                  className="form-input"
                  placeholder="e.g. 145.50"
                  value={phoneSellAmount}
                  onChange={e => setPhoneSellAmount(e.target.value)}
                />
              </div>
              <div className="form-group" style={{ margin: 0 }}>
                <label className="form-label" style={{ fontSize: '12px' }}>Receipt # or Reference</label>
                <input
                  type="text"
                  className="form-input"
                  placeholder="e.g. Invoice #9821 / Lowe's Receipt"
                  value={phoneSellReceipt}
                  onChange={e => setPhoneSellReceipt(e.target.value)}
                />
              </div>
            </div>
            <div className="form-group" style={{ marginBottom: '12px' }}>
              <label className="form-label" style={{ fontSize: '12px' }}>Item Description *</label>
              <input
                type="text"
                className="form-input"
                placeholder="e.g. Replacement water heater element & brass fittings"
                value={phoneSellDesc}
                onChange={e => setPhoneSellDesc(e.target.value)}
              />
            </div>

            {/* Receipt File Upload (PDF or Image) */}
            <div className="form-group" style={{ marginBottom: '14px' }}>
              <label className="form-label" style={{ fontSize: '12px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span>📎 Upload Receipt (PDF or Image)</span>
                {phoneSellReceiptFile && (
                  <span style={{ color: 'var(--text-emerald)', fontSize: '11px', fontWeight: 600 }}>
                    ✓ Ready: {(phoneSellReceiptFile.size / 1024).toFixed(1)} KB
                  </span>
                )}
              </label>
              <div style={{
                border: '1px dashed var(--tint-border-dashed)',
                borderRadius: '8px',
                padding: '10px 14px',
                background: 'var(--tint-bg)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '10px'
              }}>
                <input
                  type="file"
                  id="phoneSellReceiptFileInput"
                  accept="application/pdf,image/*"
                  style={{ display: 'none' }}
                  onChange={e => {
                    if (e.target.files && e.target.files[0]) {
                      setPhoneSellReceiptFile(e.target.files[0]);
                    }
                  }}
                />
                <label
                  htmlFor="phoneSellReceiptFileInput"
                  className="btn btn-secondary btn-sm"
                  style={{ cursor: 'pointer', margin: 0, fontSize: '11px' }}
                >
                  📁 Choose PDF or Image...
                </label>
                {phoneSellReceiptFile ? (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span style={{ fontSize: '11px', color: 'var(--text-indigo-soft)', maxWidth: '220px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {phoneSellReceiptFile.name}
                    </span>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      style={{ padding: '2px 6px', color: 'var(--text-red)', fontSize: '11px' }}
                      onClick={() => setPhoneSellReceiptFile(null)}
                    >
                      ✕
                    </button>
                  </div>
                ) : (
                  <span style={{ fontSize: '11px', color: 'var(--text-tertiary)' }}>
                    Accepts .pdf, .jpg, .png, .webp (max 25MB)
                  </span>
                )}
              </div>
            </div>

            <div className="form-group" style={{ marginBottom: '18px' }}>
              <label className="form-label" style={{ fontSize: '12px' }}>Notes</label>
              <input
                type="text"
                className="form-input"
                placeholder="e.g. Authorized by owner, picked up at branch"
                value={phoneSellNotes}
                onChange={e => setPhoneSellNotes(e.target.value)}
              />
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <button type="button" className="btn btn-secondary" onClick={() => setShowPhoneSellModal(false)}>Cancel</button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={submitting || uploadingReceipt || !phoneSellDesc.trim() || !phoneSellAmount}
                onClick={handlePhoneSellSubmit}
              >
                {uploadingReceipt ? 'Uploading Receipt...' : submitting ? 'Saving...' : 'Record Phone Sell'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 6: ONSITE JOB DESIGNATION */}
      {/* ========================================================================= */}
      {showOnsiteModal && (
        <div style={modalOverlayStyle}>
          <div style={modalCardStyle}>
            <div style={modalHeaderStyle}>
              <h3 style={{ margin: 0, fontSize: '17px', color: 'var(--text-primary)' }}>📌 Onsite Work Order Designation</h3>
              <button type="button" onClick={() => setShowOnsiteModal(false)} className="btn btn-ghost btn-sm">✕</button>
            </div>
            <p style={{ fontSize: '13px', color: 'var(--text-secondary)', marginBottom: '14px', lineHeight: 1.4 }}>
              During In Progress stage, CRO can designate that this work order is handled on-site. Once marked, you can queue payment requests for crew/contractors. The requests will be held in the Payment Requests & Disbursal Queue until processed.
            </p>
            <div className="form-group" style={{ marginBottom: '18px' }}>
              <label className="form-label" style={{ fontSize: '12px' }}>Onsite Notes / Scope of Onsite Work</label>
              <textarea
                className="form-input"
                rows={3}
                placeholder="e.g. In-person repair of burst pipe and subfloor reconstruction required on-site..."
                value={onsiteNotes}
                onChange={e => setOnsiteNotes(e.target.value)}
              />
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              {isOnsiteJob ? (
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={submitting}
                  onClick={() => handleToggleOnsiteJob(false)}
                >
                  Remove Onsite Designation
                </button>
              ) : <div />}
              <div style={{ display: 'flex', gap: '10px' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setShowOnsiteModal(false)}>Cancel</button>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={submitting}
                  onClick={() => handleToggleOnsiteJob(true)}
                >
                  {submitting ? 'Saving...' : 'Declare Onsite & Request Payment ➔'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 7: CLIENT PAY DATE */}
      {/* ========================================================================= */}
      {showClientPayDateModal && (
        <div style={modalOverlayStyle}>
          <div style={modalCardStyle}>
            <div style={modalHeaderStyle}>
              <h3 style={{ margin: 0, fontSize: '17px', color: 'var(--text-primary)' }}>💵 Expected / Confirmed Client Pay Date</h3>
              <button type="button" onClick={() => setShowClientPayDateModal(false)} className="btn btn-ghost btn-sm">✕</button>
            </div>
            <p style={{ fontSize: '12px', color: 'var(--text-secondary)', marginBottom: '14px' }}>
              Record or update the date the client is expected or confirmed to pay WinGrow for this work order. Accessible to CRO and Accounting & Compliance.
            </p>
            <div className="form-row" style={{ marginBottom: '14px' }}>
              <div className="form-group" style={{ margin: 0 }}>
                <label className="form-label" style={{ fontSize: '12px' }}>Pay Date *</label>
                <input
                  type="date"
                  className="form-input"
                  value={clientPayDate}
                  onChange={e => setClientPayDate(e.target.value)}
                />
              </div>
              <div className="form-group" style={{ margin: 0 }}>
                <label className="form-label" style={{ fontSize: '12px' }}>Date Type</label>
                <select className="form-input" value={clientPayDateType} onChange={e => setClientPayDateType(e.target.value as any)}>
                  <option value="Expected">Expected (Estimated)</option>
                  <option value="Confirmed">Confirmed (Officially Scheduled)</option>
                </select>
              </div>
            </div>
            <div className="form-group" style={{ marginBottom: '18px' }}>
              <label className="form-label" style={{ fontSize: '12px' }}>Notes</label>
              <input
                type="text"
                className="form-input"
                placeholder="e.g. Net 15 agreed with client accounts portal"
                value={clientPayDateNotes}
                onChange={e => setClientPayDateNotes(e.target.value)}
              />
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <button type="button" className="btn btn-secondary" onClick={() => setShowClientPayDateModal(false)}>Cancel</button>
              <button
                type="button"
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

      {/* ========================================================================= */}
      {/* MODAL 8: PAYMENT REQUEST (Queue Single or Batch for Accounts & Investor) */}
      {/* ========================================================================= */}
      {showPaymentRequestModal && (
        <div style={modalOverlayStyle}>
          <div style={modalCardStyle}>
            <div style={modalHeaderStyle}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontSize: '20px' }}>💳</span>
                <h3 style={{ margin: 0, fontSize: '17px', color: 'var(--text-primary)' }}>Request Payment from Account & Compliance</h3>
              </div>
              <button type="button" onClick={() => setShowPaymentRequestModal(false)} className="btn btn-ghost btn-sm">✕</button>
            </div>
            {paymentSessionExpired && (
              <PaymentSessionRecovery userId={currentUser?.id} onRecovered={() => setPaymentSessionExpired(false)} />
            )}
            <p style={{ fontSize: '12px', color: 'var(--text-secondary)', marginBottom: '14px', lineHeight: 1.4 }}>
              Payment request will be placed in the <strong>Payment Requests & Disbursal Queue</strong> with status <code>QUEUED</code>. No email is sent upon creation. Emails to the LLC Investor/Owner and Account & Compliance will be dispatched once processed (single or batch) from the Payment Queue.
            </p>

            <div className="form-row" style={{ marginBottom: '12px' }}>
              <div className="form-group" style={{ margin: 0 }}>
                <label className="form-label" style={{ fontSize: '12px' }}>Payment Category *</label>
                <select className="form-input" value={paymentCategory} onChange={e => setPaymentCategory(e.target.value as any)}>
                  <option value="Advance payment">Advance payment</option>
                  <option value="Partial payment">Partial payment</option>
                  <option value="Final Payment">Final Payment</option>
                </select>
              </div>
              <div className="form-group" style={{ margin: 0 }}>
                <label className="form-label" style={{ fontSize: '12px' }}>Amount ($) *</label>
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
                <label className="form-label" style={{ fontSize: '12px' }}>Payee Name *</label>
                <input
                  type="text"
                  className="form-input"
                  placeholder="e.g. Apex Trades Group"
                  value={paymentPayeeName}
                  onChange={e => setPaymentPayeeName(e.target.value)}
                />
              </div>
              <div className="form-group" style={{ margin: 0 }}>
                <label className="form-label" style={{ fontSize: '12px' }}>Payee Role</label>
                <select className="form-input" value={paymentPayeeRole} onChange={e => setPaymentPayeeRole(e.target.value)}>
                  <option value="Contractor">Contractor</option>
                  <option value="Crew">Crew</option>
                  <option value="Vendor">Vendor</option>
                  <option value="Specialist">Specialist</option>
                  <option value="Other">Other</option>
                </select>
              </div>
            </div>

            <div className="form-row" style={{ marginBottom: '12px' }}>
              <div className="form-group" style={{ margin: 0 }}>
                <label className="form-label" style={{ fontSize: '12px' }}>Payment Method</label>
                <select className="form-input" value={paymentMethod} onChange={e => setPaymentMethod(e.target.value)}>
                  <option value="Zelle">Zelle</option>
                  <option value="Check">Check</option>
                  <option value="ACH / Direct Deposit">ACH / Direct Deposit</option>
                  <option value="Wire Transfer">Wire Transfer</option>
                  <option value="CashApp / Venmo">CashApp / Venmo</option>
                  <option value="Cash">Cash</option>
                </select>
              </div>
              <div className="form-group" style={{ margin: 0 }}>
                <label className="form-label" style={{ fontSize: '12px' }}>Payment Details / Account</label>
                <input
                  type="text"
                  className="form-input"
                  placeholder="e.g. Zelle: billing@apextrades.com / (404) 555-0192"
                  value={paymentDetails}
                  onChange={e => setPaymentDetails(e.target.value)}
                />
              </div>
            </div>

            <div className="form-group" style={{ marginBottom: '14px' }}>
              <label className="form-label" style={{ fontSize: '12px' }}>Notes / Scope for Payment</label>
              <textarea
                className="form-input"
                rows={2}
                placeholder="e.g. Advance materials payment for 1st floor framing drywall package"
                value={paymentNotes}
                onChange={e => setPaymentNotes(e.target.value)}
              />
            </div>

            <div style={{
              padding: '10px 14px',
              borderRadius: '6px',
              background: 'rgba(59, 130, 246, 0.08)',
              border: '1px solid rgba(59, 130, 246, 0.25)',
              marginBottom: '18px',
              display: 'flex',
              alignItems: 'flex-start',
              gap: '10px'
            }}>
              <span style={{ fontSize: '18px', lineHeight: 1 }}>⏳</span>
              <div style={{ fontSize: '12px', color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                <strong style={{ color: 'var(--text-primary)' }}>Added to Payment Queue:</strong> This request is saved with status <code>QUEUED</code>. Emails to the LLC Investor/Owner and Account & Compliance will only be dispatched when processed from the <strong>Payment Requests & Disbursal Queue</strong>.
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <button type="button" className="btn btn-secondary" onClick={() => setShowPaymentRequestModal(false)}>Cancel</button>
              <button
                type="button"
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

      {/* ========================================================================= */}
      {/* MODAL 9: STAGE ROLLBACK MODAL */}
      {/* ========================================================================= */}
      {showRevertModal && (
        <div style={modalOverlayStyle}>
          <div style={{ ...modalCardStyle, borderColor: 'rgba(239, 68, 68, 0.4)' }}>
            <div style={modalHeaderStyle}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <span style={{ fontSize: '24px' }}>↩️</span>
                <div>
                  <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 800, color: 'var(--text-primary)' }}>
                    Go Back to Previous Stage
                  </h3>
                  <span style={{ fontSize: '12px', color: 'var(--text-tertiary)' }}>
                    WO #{workOrder.wo_number} · Residential Development Pipeline
                  </span>
                </div>
              </div>
              <button type="button" onClick={() => setShowRevertModal(false)} className="btn btn-ghost btn-sm">✕</button>
            </div>

            <div className="form-group" style={{ marginBottom: '16px' }}>
              <label className="form-label" style={{ fontSize: '12px', fontWeight: 700 }}>Explanation & Reason for Rollback *</label>
              <textarea
                className="form-input"
                rows={4}
                placeholder="Explain why you need to go back to the previous stage..."
                value={revertReason}
                onChange={e => setRevertReason(e.target.value)}
              />
            </div>

            {isHodOrManager && (
              <div style={{
                padding: '10px 14px',
                borderRadius: '8px',
                background: 'rgba(16, 185, 129, 0.1)',
                border: '1px solid rgba(16, 185, 129, 0.3)',
                marginBottom: '18px',
                display: 'flex',
                alignItems: 'center',
                gap: '10px'
              }}>
                <input
                  type="checkbox"
                  id="directApproveCheck"
                  checked={directApprove}
                  onChange={e => setDirectApprove(e.target.checked)}
                  style={{ width: '16px', height: '16px', cursor: 'pointer' }}
                />
                <label htmlFor="directApproveCheck" style={{ fontSize: '12px', color: 'var(--text-primary)', cursor: 'pointer', margin: 0 }}>
                  <strong style={{ color: 'var(--text-emerald)' }}>👑 Manager Override:</strong> Apply rollback immediately without waiting for additional review
                </label>
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <button type="button" className="btn btn-secondary" onClick={() => setShowRevertModal(false)}>Cancel</button>
              <button
                type="button"
                className="btn btn-primary"
                style={{
                  background: directApprove ? 'linear-gradient(135deg, #10b981 0%, #059669 100%)' : 'linear-gradient(135deg, #f59e0b 0%, #d97706 100%)',
                  borderColor: directApprove ? '#10b981' : '#f59e0b',
                  color: '#000',
                  fontWeight: 700
                }}
                disabled={revertSubmitting || revertReason.trim().length < 5}
                onClick={handleSubmitRevertRequest}
              >
                {revertSubmitting ? 'Submitting...' : directApprove ? '⚡ Approve & Revert Now ➔' : 'Submit for Review ➔'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 10: CREATE CHILD WORK ORDER MODAL */}
      {/* ========================================================================= */}
      {showChildWoModal && (
        <div style={modalOverlayStyle}>
          <div style={{ ...modalCardStyle, maxWidth: '580px' }}>
            <div style={modalHeaderStyle}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <span style={{ fontSize: '22px' }}>👶</span>
                <div>
                  <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 800, color: 'var(--text-primary)' }}>
                    Create Child Work Order
                  </h3>
                  <span style={{ fontSize: '12px', color: 'var(--text-tertiary)' }}>
                    Master Project: #{workOrder.wo_number} · {workOrder.address}
                  </span>
                </div>
              </div>
              <button type="button" onClick={() => setShowChildWoModal(false)} className="btn btn-ghost btn-sm">✕</button>
            </div>

            <div style={{
              padding: '10px 12px',
              background: 'rgba(99, 102, 241, 0.1)',
              border: '1px solid rgba(99, 102, 241, 0.25)',
              borderRadius: '8px',
              fontSize: '12px',
              color: 'var(--text-indigo-soft)',
              marginBottom: '14px'
            }}>
              This child work order inherits the property address, client, operating LLC, and resident contact information from Master Project #{workOrder.wo_number}. It will have its own independent RD stage pipeline and scheduling.
            </div>

            <div className="form-row" style={{ marginBottom: '12px' }}>
              <div className="form-group" style={{ margin: 0 }}>
                <label className="form-label" style={{ fontSize: '12px' }}>Child WO Number *</label>
                <input
                  type="text"
                  className="form-input"
                  value={childWoNumber}
                  onChange={e => setChildWoNumber(e.target.value)}
                  placeholder="e.g. WO-10023-C1"
                />
              </div>
              <div className="form-group" style={{ margin: 0 }}>
                <label className="form-label" style={{ fontSize: '12px' }}>Budget / Approval Amount ($)</label>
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
              <label className="form-label" style={{ fontSize: '12px' }}>Scope / Trade Title *</label>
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
                <label className="form-label" style={{ fontSize: '12px' }}>Work Type</label>
                <input
                  type="text"
                  className="form-input"
                  value={childWorkType}
                  onChange={e => setChildWorkType(e.target.value)}
                  placeholder="e.g. Residential Construction"
                />
              </div>
              <div className="form-group" style={{ margin: 0 }}>
                <label className="form-label" style={{ fontSize: '12px' }}>Priority</label>
                <select className="form-input" value={childPriority} onChange={e => setChildPriority(e.target.value)}>
                  <option value="Low">Low</option>
                  <option value="Medium">Medium</option>
                  <option value="High">High</option>
                  <option value="Urgent">Urgent</option>
                </select>
              </div>
            </div>

            <div className="form-row" style={{ marginBottom: '12px' }}>
              <div className="form-group" style={{ margin: 0 }}>
                <label className="form-label" style={{ fontSize: '12px' }}>Target Due Date</label>
                <input
                  type="date"
                  className="form-input"
                  value={childDueDate}
                  onChange={e => setChildDueDate(e.target.value)}
                />
              </div>
              <div className="form-group" style={{ margin: 0 }}>
                <label className="form-label" style={{ fontSize: '12px' }}>Assign Contractor (Optional)</label>
                <select
                  className="form-input"
                  value={childContractorId}
                  onChange={e => setChildContractorId(e.target.value)}
                >
                  <option value="">-- Select Contractor --</option>
                  {contractorsList.map(c => (
                    <option key={c.id} value={c.id}>
                      {c.name} {c.trade ? `(${c.trade})` : ''}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="form-group" style={{ marginBottom: '18px' }}>
              <label className="form-label" style={{ fontSize: '12px' }}>Scope Notes / Instructions</label>
              <textarea
                className="form-input"
                rows={2}
                value={childComment}
                onChange={e => setChildComment(e.target.value)}
                placeholder="Specific instructions or notes for this child scope..."
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <button type="button" className="btn btn-secondary" onClick={() => setShowChildWoModal(false)}>Cancel</button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={creatingChild || !childWoNumber.trim() || !childScope.trim()}
                onClick={handleCreateChildWoSubmit}
              >
                {creatingChild ? 'Creating...' : 'Create Child Work Order ➔'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

const modalOverlayStyle: React.CSSProperties = {
  position: 'fixed',
  top: 0,
  left: 0,
  right: 0,
  bottom: 0,
  background: 'rgba(0, 0, 0, 0.78)',
  backdropFilter: 'blur(5px)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  zIndex: 10000,
  padding: '20px'
};

const modalCardStyle: React.CSSProperties = {
  background: 'var(--bg-card)',
  border: '1px solid var(--border-primary)',
  borderRadius: '14px',
  width: '100%',
  maxWidth: '560px',
  boxShadow: 'var(--shadow-lg)',
  padding: '24px',
  position: 'relative',
  color: 'var(--text-primary)',
};

const modalHeaderStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  marginBottom: '16px',
  borderBottom: '1px solid var(--border-secondary)',
  paddingBottom: '12px'
};
