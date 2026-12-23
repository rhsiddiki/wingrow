'use client';

import { useState, useEffect, useCallback } from 'react';
import { useAuth, isAdmin } from '@/contexts/AuthContext';
import Link from 'next/link';
import { formatUtcMinus5Date, formatUtcMinus5DateTime } from '@/lib/timezone';
import { SortableTh } from '@/components/SortableTh';
import { useTableSort } from '@/lib/tableSort';

interface PaymentRequestItem {
  id: number;
  work_order_id: number;
  wo_number?: string;
  property_address?: string;
  department?: string;
  category: 'Advance payment' | 'Partial payment' | 'Final Payment';
  amount: number;
  payee_name: string;
  payee_role?: string | null;
  payment_method?: string | null;
  payment_details?: string | null;
  status: 'QUEUED' | 'PROCESSED' | 'APPROVED' | 'PAID' | 'REJECTED';
  batch_id?: string | null;
  processed_at?: string | null;
  notes?: string | null;
  accounting_notes?: string | null;
  notify_investor?: number;
  investor_email_sent?: number;
  llc_name?: string | null;
  owner_name?: string | null;
  owner_email?: string | null;
  llc_email?: string | null;
  requested_by_name?: string | null;
  created_at: string;
}

interface EmailLogItem {
  id: number;
  email_type: string;
  sender_email: string;
  recipient_email: string;
  subject: string;
  status: string;
  batch_id?: string | null;
  work_order_id?: number | null;
  sent_at: string;
}

export default function PaymentsPage() {
  const { user } = useAuth();
  const [requests, setRequests] = useState<PaymentRequestItem[]>([]);
  const [emailLogs, setEmailLogs] = useState<EmailLogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [deptFilter, setDeptFilter] = useState<string>('ALL');
  const [activeTab, setActiveTab] = useState<'queue' | 'logs'>('queue');

  // Selected for batch
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [processing, setProcessing] = useState(false);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Accounting Review Modal State
  const [showReviewModal, setShowReviewModal] = useState(false);
  const [reviewPayment, setReviewPayment] = useState<PaymentRequestItem | null>(null);
  const [reviewStatus, setReviewStatus] = useState<'APPROVED' | 'PAID' | 'REJECTED'>('APPROVED');
  const [accountingNotes, setAccountingNotes] = useState('');

  const isAccounts = user?.role === 'ACCOUNTS';
  const isSuperAdminOrHod = isAdmin(user?.role || '');

  const showToast = (type: 'success' | 'error', message: string) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 4000);
  };

  const fetchPayments = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/payments');
      const data = await res.json();
      setRequests(data.paymentRequests || []);
      setEmailLogs(data.emailLogs || []);
    } catch {
      showToast('error', 'Failed to load payment requests');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchPayments();
  }, [fetchPayments]);

  // Select / Deselect All
  const handleToggleSelectAll = (filteredList: PaymentRequestItem[]) => {
    const queuedFiltered = filteredList.filter(r => r.status === 'QUEUED').map(r => r.id);
    if (selectedIds.length === queuedFiltered.length && queuedFiltered.length > 0) {
      setSelectedIds([]);
    } else {
      setSelectedIds(queuedFiltered);
    }
  };

  const handleToggleSelect = (id: number) => {
    if (selectedIds.includes(id)) {
      setSelectedIds(selectedIds.filter(x => x !== id));
    } else {
      setSelectedIds([...selectedIds, id]);
    }
  };

  // Process Batch
  const handleProcessBatch = async () => {
    if (selectedIds.length === 0) {
      showToast('error', 'Select at least one queued payment request to process.');
      return;
    }

    if (!confirm(`Are you sure you want to process ${selectedIds.length} payment requests in batch? This will send a consolidated email to each LLC investor and master ledger to Accounting.`)) {
      return;
    }

    setProcessing(true);
    try {
      const res = await fetch('/api/payments/batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          request_ids: selectedIds,
          action: 'batch'
        })
      });

      const data = await res.json();
      if (!res.ok) {
        showToast('error', data.error || 'Failed to process batch');
        return;
      }

      showToast('success', data.message || `Successfully processed batch of ${selectedIds.length} payments!`);
      setSelectedIds([]);
      fetchPayments();
    } catch {
      showToast('error', 'Network error during batch processing');
    } finally {
      setProcessing(false);
    }
  };

  // Process Single
  const handleProcessSingle = async (paymentId: number) => {
    if (!confirm('Process this payment request now? This will dispatch the notification email to the LLC investor and notify Account & Compliance.')) {
      return;
    }
    setProcessing(true);
    try {
      const res = await fetch('/api/payments/batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          request_ids: [paymentId],
          mode: 'single'
        })
      });

      const data = await res.json();
      if (!res.ok) {
        showToast('error', data.error || 'Failed to process payment');
        return;
      }

      showToast('success', data.message || 'Payment request processed and email dispatched.');
      fetchPayments();
    } catch {
      showToast('error', 'Network error processing payment');
    } finally {
      setProcessing(false);
    }
  };

  // Submit Accounting Review
  const handleSubmitReview = async () => {
    if (!reviewPayment) return;
    setProcessing(true);
    try {
      const res = await fetch(`/api/payments/${reviewPayment.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status: reviewStatus,
          accounting_notes: accountingNotes.trim()
        })
      });

      const data = await res.json();
      if (!res.ok) {
        showToast('error', data.error || 'Failed to update payment');
        return;
      }

      showToast('success', `Payment marked as ${reviewStatus}`);
      setShowReviewModal(false);
      setReviewPayment(null);
      setAccountingNotes('');
      fetchPayments();
    } catch {
      showToast('error', 'Network error updating payment');
    } finally {
      setProcessing(false);
    }
  };

  // Filter logic
  const filteredRequests = requests.filter(r => {
    if (statusFilter !== 'ALL' && r.status !== statusFilter) return false;
    if (categoryFilter !== 'ALL' && r.category !== categoryFilter) return false;
    if (deptFilter !== 'ALL' && r.department !== deptFilter) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      const matchWo = (r.wo_number || '').toLowerCase().includes(q);
      const matchPayee = (r.payee_name || '').toLowerCase().includes(q);
      const matchAddr = (r.property_address || '').toLowerCase().includes(q);
      const matchLlc = (r.llc_name || '').toLowerCase().includes(q);
      if (!matchWo && !matchPayee && !matchAddr && !matchLlc) return false;
    }
    return true;
  });

  const queueSort = useTableSort(filteredRequests, {
    extractors: {
      wo_dept: (p) => `${p.wo_number || p.work_order_id} ${p.department || ''}`.trim(),
      category: (p) => p.category,
      amount: (p) => Number(p.amount) || 0,
      payee: (p) => `${p.payee_name || ''} ${p.payment_method || ''}`.trim(),
      llc_investor: (p) => `${p.llc_name || ''} ${p.owner_name || ''}`.trim(),
      status: (p) => p.status,
      created_at: (p) => p.created_at,
    },
  });

  const logsSort = useTableSort(emailLogs, {
    extractors: {
      email_type: (l) => l.email_type,
      sender_email: (l) => l.sender_email,
      recipient_email: (l) => l.recipient_email,
      subject: (l) => l.subject,
      status: (l) => l.status,
      sent_at: (l) => l.sent_at,
    },
  });

  const queuedCount = requests.filter(r => r.status === 'QUEUED').length;
  const queuedTotal = requests
    .filter(r => r.status === 'QUEUED')
    .reduce((sum, r) => sum + Number(r.amount || 0), 0);

  const processedCount = requests.filter(r => r.status === 'PROCESSED').length;
  const paidCount = requests.filter(r => r.status === 'PAID').length;
  const paidTotal = requests
    .filter(r => r.status === 'PAID')
    .reduce((sum, r) => sum + Number(r.amount || 0), 0);

  const selectedTotal = requests
    .filter(r => selectedIds.includes(r.id))
    .reduce((sum, r) => sum + Number(r.amount || 0), 0);

  if (user?.role === 'BDO') {
    return (
      <div className="page-content" style={{ maxWidth: '600px', margin: '40px auto', padding: '24px 20px', textAlign: 'center' }}>
        <div className="card" style={{ padding: '36px 24px', border: '1px solid var(--border-primary)' }}>
          <span style={{ fontSize: '48px', display: 'block', marginBottom: '16px' }}>🔒</span>
          <h2 style={{ margin: '0 0 10px 0', fontSize: '20px', color: 'var(--text-primary)' }}>Access Restricted</h2>
          <p style={{ color: 'var(--text-muted)', fontSize: '13.5px', lineHeight: 1.6, margin: '0 0 24px 0' }}>
            BDOs do not have access to Payment Requests. In Preservation, contractor payments are managed directly on the work order.
          </p>
          <Link href="/work-orders" className="btn btn-primary" style={{ display: 'inline-flex', padding: '8px 20px' }}>
            View Work Orders
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="page-content" style={{ maxWidth: '1400px', margin: '0 auto', padding: '24px 20px' }}>
      {/* Page Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <span style={{ fontSize: '26px' }}>💳</span>
            <div>
              <h2 style={{ margin: 0, fontSize: '22px', fontWeight: 800, color: 'var(--text-primary)' }}>
                Payment Requests & Disbursal Queue
              </h2>
              <span style={{ fontSize: '12px', color: 'var(--text-tertiary)' }}>
                Account & Compliance centralized queue · Notification emails are dispatched once requests are processed (single or batch) from this queue
              </span>
            </div>
          </div>
        </div>

        {/* Tab Switcher */}
        <div style={{ display: 'flex', gap: '6px', background: 'var(--bg-secondary)', padding: '4px', borderRadius: '8px', border: '1px solid var(--border-primary)' }}>
          <button
            type="button"
            className={`btn btn-sm ${activeTab === 'queue' ? 'btn-primary' : 'btn-ghost'}`}
            onClick={() => setActiveTab('queue')}
            style={{ fontSize: '12px' }}
          >
            📋 Requests Queue ({requests.length})
          </button>
          <button
            type="button"
            className={`btn btn-sm ${activeTab === 'logs' ? 'btn-primary' : 'btn-ghost'}`}
            onClick={() => setActiveTab('logs')}
            style={{ fontSize: '12px' }}
          >
            📨 Email Logs ({emailLogs.length})
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
        gap: '14px',
        marginBottom: '20px'
      }}>
        {/* Queued Card */}
        <div style={{
          background: 'var(--bg-secondary)',
          border: '1px solid rgba(245, 158, 11, 0.35)',
          borderRadius: '10px',
          padding: '16px',
          boxShadow: '0 2px 10px rgba(0,0,0,0.15)'
        }}>
          <div style={{ fontSize: '11px', textTransform: 'uppercase', color: '#fbbf24', fontWeight: 700 }}>
            ⏳ Queued For Dispatch
          </div>
          <div style={{ fontSize: '24px', fontWeight: 800, color: 'var(--text-primary)', marginTop: '4px' }}>
            {queuedCount} <span style={{ fontSize: '14px', color: 'var(--text-tertiary)', fontWeight: 500 }}>requests</span>
          </div>
          <div style={{ fontSize: '13px', color: '#fbbf24', marginTop: '4px', fontWeight: 600 }}>
            ${queuedTotal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Total Queued
          </div>
        </div>

        {/* Processed Card */}
        <div style={{
          background: 'var(--bg-secondary)',
          border: '1px solid rgba(59, 130, 246, 0.35)',
          borderRadius: '10px',
          padding: '16px',
          boxShadow: '0 2px 10px rgba(0,0,0,0.15)'
        }}>
          <div style={{ fontSize: '11px', textTransform: 'uppercase', color: '#60a5fa', fontWeight: 700 }}>
            📨 Dispatched & With Accounts
          </div>
          <div style={{ fontSize: '24px', fontWeight: 800, color: 'var(--text-primary)', marginTop: '4px' }}>
            {processedCount} <span style={{ fontSize: '14px', color: 'var(--text-tertiary)', fontWeight: 500 }}>dispatched</span>
          </div>
          <div style={{ fontSize: '12px', color: 'var(--text-tertiary)', marginTop: '4px' }}>
            Consolidated & notified to investors
          </div>
        </div>

        {/* Paid Card */}
        <div style={{
          background: 'var(--bg-secondary)',
          border: '1px solid rgba(16, 185, 129, 0.35)',
          borderRadius: '10px',
          padding: '16px',
          boxShadow: '0 2px 10px rgba(0,0,0,0.15)'
        }}>
          <div style={{ fontSize: '11px', textTransform: 'uppercase', color: '#34d399', fontWeight: 700 }}>
            ✅ Settled & Paid Out
          </div>
          <div style={{ fontSize: '24px', fontWeight: 800, color: 'var(--text-primary)', marginTop: '4px' }}>
            {paidCount} <span style={{ fontSize: '14px', color: 'var(--text-tertiary)', fontWeight: 500 }}>paid</span>
          </div>
          <div style={{ fontSize: '13px', color: '#34d399', marginTop: '4px', fontWeight: 600 }}>
            ${paidTotal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Settled
          </div>
        </div>
      </div>

      {activeTab === 'queue' ? (
        <>
          {/* Batch Floating Action Bar (If items selected) */}
          {selectedIds.length > 0 && (
            <div style={{
              background: 'linear-gradient(135deg, rgba(30, 41, 59, 0.98) 0%, rgba(15, 23, 42, 0.98) 100%)',
              border: '1px solid rgba(59, 130, 246, 0.5)',
              borderRadius: '12px',
              padding: '14px 20px',
              marginBottom: '20px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              boxShadow: '0 12px 30px rgba(0,0,0,0.5)',
              flexWrap: 'wrap',
              gap: '12px'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                <span style={{ fontSize: '24px' }}>⚡</span>
                <div>
                  <div style={{ fontSize: '14px', fontWeight: 700, color: '#fff' }}>
                    {selectedIds.length} Payment Request{selectedIds.length > 1 ? 's' : ''} Selected
                  </div>
                  <div style={{ fontSize: '12px', color: '#93c5fd' }}>
                    Total: <strong>${selectedTotal.toFixed(2)}</strong> · Batch processing consolidates all entries into one email per investor and single package to Accounts.
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setSelectedIds([])}
                  style={{ color: 'var(--text-tertiary)' }}
                >
                  Clear Selection
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={processing}
                  onClick={handleProcessBatch}
                  style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: '6px' }}
                >
                  {processing ? 'Processing Batch...' : '⚡ Process in Batch & Notify Investors ➔'}
                </button>
              </div>
            </div>
          )}

          {/* Filters Bar */}
          <div style={{
            background: 'var(--bg-secondary)',
            borderRadius: '10px',
            padding: '14px',
            marginBottom: '16px',
            border: '1px solid var(--border-primary)',
            display: 'flex',
            flexWrap: 'wrap',
            gap: '12px',
            alignItems: 'center'
          }}>
            {/* Search */}
            <div style={{ flex: '1 1 240px' }}>
              <input
                type="text"
                className="form-input"
                placeholder="Search by WO#, Payee, Address, or LLC..."
                value={search}
                onChange={e => setSearch(e.target.value)}
                style={{ fontSize: '12px' }}
              />
            </div>

            {/* Department Filter */}
            <div style={{ minWidth: '150px' }}>
              <select
                className="form-select form-input-sm"
                value={deptFilter}
                onChange={e => setDeptFilter(e.target.value)}
              >
                <option value="ALL">All Departments</option>
                <option value="RESIDENTIAL_DEVELOPMENT">Residential Dev</option>
                <option value="PRESERVATION">Preservation</option>
                <option value="COMMERCIAL">Commercial</option>
              </select>
            </div>

            {/* Category Filter */}
            <div style={{ minWidth: '150px' }}>
              <select
                className="form-select form-input-sm"
                value={categoryFilter}
                onChange={e => setCategoryFilter(e.target.value)}
              >
                <option value="ALL">All Categories</option>
                <option value="Advance payment">Advance payment</option>
                <option value="Partial payment">Partial payment</option>
                <option value="Final Payment">Final Payment</option>
              </select>
            </div>

            {/* Status Filter */}
            <div style={{ minWidth: '140px' }}>
              <select
                className="form-select form-input-sm"
                value={statusFilter}
                onChange={e => setStatusFilter(e.target.value)}
              >
                <option value="ALL">All Statuses</option>
                <option value="QUEUED">Queued (Pending Dispatch)</option>
                <option value="PROCESSED">Processed / Sent</option>
                <option value="APPROVED">Approved</option>
                <option value="PAID">Paid</option>
                <option value="REJECTED">Rejected</option>
              </select>
            </div>

            {/* Refresh */}
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={fetchPayments}
              disabled={loading}
              title="Refresh Queue"
            >
              🔄 Refresh
            </button>
          </div>

          {/* Table Container */}
          <div className="card" style={{ overflow: 'hidden' }}>
            {loading ? (
              <div style={{ padding: '40px', textAlign: 'center', color: 'var(--text-tertiary)' }}>
                Loading payment requests...
              </div>
            ) : filteredRequests.length === 0 ? (
              <div style={{ padding: '40px', textAlign: 'center', color: 'var(--text-muted)' }}>
                No payment requests found matching your filter criteria.
              </div>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table className="table" style={{ width: '100%', margin: 0, fontSize: '12px' }}>
                  <thead>
                    <tr style={{ background: 'var(--bg-secondary)', borderBottom: '1px solid var(--border-secondary)' }}>
                      <th style={{ padding: '10px 14px', width: '38px' }}>
                        <input
                          type="checkbox"
                          checked={
                            filteredRequests.filter(r => r.status === 'QUEUED').length > 0 &&
                            selectedIds.length === filteredRequests.filter(r => r.status === 'QUEUED').length
                          }
                          onChange={() => handleToggleSelectAll(filteredRequests)}
                          title="Select all queued requests"
                        />
                      </th>
                      <SortableTh label="WO & Department" columnKey="wo_dept" sortKey={queueSort.sortKey} sortDirection={queueSort.sortDirection} onSort={queueSort.handleSort} style={{ padding: '10px 14px' }} />
                      <SortableTh label="Category" columnKey="category" sortKey={queueSort.sortKey} sortDirection={queueSort.sortDirection} onSort={queueSort.handleSort} style={{ padding: '10px 14px' }} />
                      <SortableTh label="Amount" columnKey="amount" sortKey={queueSort.sortKey} sortDirection={queueSort.sortDirection} onSort={queueSort.handleSort} style={{ padding: '10px 14px' }} />
                      <SortableTh label="Payee & Method" columnKey="payee" sortKey={queueSort.sortKey} sortDirection={queueSort.sortDirection} onSort={queueSort.handleSort} style={{ padding: '10px 14px' }} />
                      <SortableTh label="LLC & Investor" columnKey="llc_investor" sortKey={queueSort.sortKey} sortDirection={queueSort.sortDirection} onSort={queueSort.handleSort} style={{ padding: '10px 14px' }} />
                      <SortableTh label="Status" columnKey="status" sortKey={queueSort.sortKey} sortDirection={queueSort.sortDirection} onSort={queueSort.handleSort} style={{ padding: '10px 14px' }} />
                      <SortableTh label="Requested" columnKey="created_at" sortKey={queueSort.sortKey} sortDirection={queueSort.sortDirection} onSort={queueSort.handleSort} style={{ padding: '10px 14px' }} />
                      <th style={{ padding: '10px 14px', textAlign: 'right' }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {queueSort.sortedItems.map(p => {
                      const isSelected = selectedIds.includes(p.id);
                      return (
                        <tr
                          key={p.id}
                          style={{
                            background: isSelected ? 'rgba(59, 130, 246, 0.08)' : 'transparent',
                            borderBottom: '1px solid var(--border-primary)'
                          }}
                        >
                          <td style={{ padding: '10px 14px' }}>
                            {p.status === 'QUEUED' ? (
                              <input
                                type="checkbox"
                                checked={isSelected}
                                onChange={() => handleToggleSelect(p.id)}
                              />
                            ) : (
                              <span style={{ fontSize: '10px', color: 'var(--text-muted)' }}>—</span>
                            )}
                          </td>

                          <td style={{ padding: '10px 14px' }}>
                            <Link
                              href={`/work-orders/${p.work_order_id}`}
                              style={{ fontWeight: 700, color: 'var(--accent-primary-hover)', textDecoration: 'none' }}
                            >
                              WO #{p.wo_number || p.work_order_id}
                            </Link>
                            <div style={{ fontSize: '11px', color: 'var(--text-tertiary)', marginTop: '2px' }}>
                              {p.department === 'RESIDENTIAL_DEVELOPMENT' ? '🏡 Residential' : p.department === 'COMMERCIAL' ? '🏢 Commercial' : '📋 Preservation'}
                            </div>
                            {p.property_address && (
                              <div style={{ fontSize: '11px', color: 'var(--text-secondary)', marginTop: '2px', maxWidth: '220px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                📍 {p.property_address}
                              </div>
                            )}
                          </td>

                          <td style={{ padding: '10px 14px' }}>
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

                          <td style={{ padding: '10px 14px', fontSize: '14px', fontWeight: 800, color: 'var(--text-primary)' }}>
                            ${Number(p.amount).toFixed(2)}
                          </td>

                          <td style={{ padding: '10px 14px' }}>
                            <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{p.payee_name}</div>
                            <div style={{ fontSize: '11px', color: 'var(--text-tertiary)' }}>
                              {p.payee_role || 'Contractor'} · {p.payment_method}
                            </div>
                            {p.payment_details && (
                              <div style={{ fontSize: '11px', color: '#60a5fa', marginTop: '2px' }}>
                                {p.payment_details}
                              </div>
                            )}
                          </td>

                          <td style={{ padding: '10px 14px' }}>
                            <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{p.llc_name || 'LLC'}</div>
                            {p.owner_name && (
                              <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
                                Owner: {p.owner_name}
                              </div>
                            )}
                            {p.owner_email && (
                              <div style={{ fontSize: '10px', color: 'var(--text-tertiary)' }}>
                                {p.owner_email}
                              </div>
                            )}
                          </td>

                          <td style={{ padding: '10px 14px' }}>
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
                                : p.status === 'PROCESSED'
                                ? 'rgba(139, 92, 246, 0.2)'
                                : 'rgba(245, 158, 11, 0.2)',
                              color: p.status === 'PAID'
                                ? '#10b981'
                                : p.status === 'APPROVED'
                                ? '#60a5fa'
                                : p.status === 'REJECTED'
                                ? '#f87171'
                                : p.status === 'PROCESSED'
                                ? '#c4b5fd'
                                : '#fbbf24',
                            }}>
                              {p.status === 'QUEUED' ? '⏳ QUEUED' : p.status === 'PROCESSED' ? '✉️ PROCESSED' : p.status}
                            </span>
                            {p.status === 'QUEUED' && (
                              <div style={{ fontSize: '9px', color: '#fbbf24', marginTop: '2px' }}>
                                Email pending dispatch
                              </div>
                            )}
                            {p.status === 'PROCESSED' && (
                              <div style={{ fontSize: '9px', color: '#a78bfa', marginTop: '2px' }}>
                                Email sent {p.batch_id ? `(${p.batch_id})` : ''}
                              </div>
                            )}
                            {p.batch_id && p.status !== 'PROCESSED' && (
                              <div style={{ fontSize: '9px', color: 'var(--text-muted)', marginTop: '2px' }}>
                                {p.batch_id}
                              </div>
                            )}
                          </td>

                          <td style={{ padding: '10px 14px', color: 'var(--text-secondary)' }}>
                            <div>{p.requested_by_name || 'Staff'}</div>
                            <div style={{ fontSize: '10px', color: 'var(--text-tertiary)' }}>
                              {formatUtcMinus5Date(p.created_at)}
                            </div>
                          </td>

                          <td style={{ padding: '10px 14px', textAlign: 'right' }}>
                            <div style={{ display: 'inline-flex', gap: '6px', alignItems: 'center' }}>
                              {p.status === 'QUEUED' && (
                                <button
                                  type="button"
                                  className="btn btn-sm btn-secondary"
                                  style={{ fontSize: '11px', borderColor: 'rgba(59, 130, 246, 0.4)', color: '#60a5fa', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                                  disabled={processing}
                                  onClick={() => handleProcessSingle(p.id)}
                                  title="Process this single request now and dispatch notification email to investor"
                                >
                                  ⚡ Process & Send Email
                                </button>
                              )}

                              {(isAccounts || isSuperAdminOrHod) && (
                                <button
                                  type="button"
                                  className="btn btn-sm btn-ghost"
                                  style={{ fontSize: '11px', color: '#10b981', border: '1px solid rgba(16, 185, 129, 0.3)' }}
                                  onClick={() => {
                                    setReviewPayment(p);
                                    setReviewStatus('APPROVED');
                                    setAccountingNotes(p.accounting_notes || '');
                                    setShowReviewModal(true);
                                  }}
                                >
                                  Review / Pay
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      ) : (
        /* Email Logs Tab */
        <div className="card" style={{ overflow: 'hidden' }}>
          <div className="card-header" style={{ borderBottom: '1px solid var(--border-secondary)' }}>
            <h3 className="card-title" style={{ fontSize: '15px' }}>Dispatched Email & Notification Audit Log</h3>
          </div>
          {emailLogs.length === 0 ? (
            <div style={{ padding: '40px', textAlign: 'center', color: 'var(--text-muted)' }}>
              No email dispatch records found yet.
            </div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table className="table" style={{ width: '100%', margin: 0, fontSize: '12px' }}>
                <thead>
                  <tr style={{ background: 'var(--bg-secondary)', borderBottom: '1px solid var(--border-secondary)' }}>
                    <SortableTh label="Type" columnKey="email_type" sortKey={logsSort.sortKey} sortDirection={logsSort.sortDirection} onSort={logsSort.handleSort} style={{ padding: '10px 14px' }} />
                    <SortableTh label="Sender (LLC Email)" columnKey="sender_email" sortKey={logsSort.sortKey} sortDirection={logsSort.sortDirection} onSort={logsSort.handleSort} style={{ padding: '10px 14px' }} />
                    <SortableTh label="Recipient (Investor / Accts)" columnKey="recipient_email" sortKey={logsSort.sortKey} sortDirection={logsSort.sortDirection} onSort={logsSort.handleSort} style={{ padding: '10px 14px' }} />
                    <SortableTh label="Subject" columnKey="subject" sortKey={logsSort.sortKey} sortDirection={logsSort.sortDirection} onSort={logsSort.handleSort} style={{ padding: '10px 14px' }} />
                    <SortableTh label="Status" columnKey="status" sortKey={logsSort.sortKey} sortDirection={logsSort.sortDirection} onSort={logsSort.handleSort} style={{ padding: '10px 14px' }} />
                    <SortableTh label="Sent Date & Time" columnKey="sent_at" sortKey={logsSort.sortKey} sortDirection={logsSort.sortDirection} onSort={logsSort.handleSort} style={{ padding: '10px 14px' }} />
                  </tr>
                </thead>
                <tbody>
                  {logsSort.sortedItems.map(l => (
                    <tr key={l.id} style={{ borderBottom: '1px solid var(--border-primary)' }}>
                      <td style={{ padding: '10px 14px' }}>
                        <span style={{ fontSize: '10px', background: 'var(--tint-badge-bg)', color: 'var(--tint-badge-color)', padding: '2px 6px', borderRadius: '4px', fontWeight: 700 }}>
                          {l.email_type}
                        </span>
                      </td>
                      <td style={{ padding: '10px 14px', color: '#60a5fa' }}>{l.sender_email}</td>
                      <td style={{ padding: '10px 14px', color: 'var(--text-primary)', fontWeight: 600 }}>{l.recipient_email}</td>
                      <td style={{ padding: '10px 14px', color: 'var(--text-secondary)', maxWidth: '280px' }}>{l.subject}</td>
                      <td style={{ padding: '10px 14px' }}>
                        <span style={{ fontSize: '10px', color: '#10b981', background: 'rgba(16, 185, 129, 0.15)', padding: '2px 6px', borderRadius: '4px', fontWeight: 700 }}>
                          {l.status}
                        </span>
                      </td>
                      <td style={{ padding: '10px 14px', color: 'var(--text-tertiary)' }}>
                        {formatUtcMinus5DateTime(l.sent_at, { shortTz: true })}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Accounting Review Modal */}
      {showReviewModal && reviewPayment && (
        <div style={modalOverlayStyle}>
          <div style={modalCardStyle}>
            <div style={modalHeaderStyle}>
              <h3 style={{ margin: 0, fontSize: '17px', color: 'var(--text-primary)' }}>
                Account & Compliance Review: #{reviewPayment.wo_number || reviewPayment.work_order_id}
              </h3>
              <button type="button" onClick={() => setShowReviewModal(false)} className="btn btn-ghost btn-sm">✕</button>
            </div>
            <div style={{ background: 'var(--tint-bg)', border: '1px solid var(--tint-border)', padding: '12px', borderRadius: '8px', marginBottom: '14px', fontSize: '12px' }}>
              <div><strong>Payee:</strong> {reviewPayment.payee_name} ({reviewPayment.payment_method})</div>
              <div><strong>Amount:</strong> ${Number(reviewPayment.amount).toFixed(2)} ({reviewPayment.category})</div>
              {reviewPayment.notes && <div style={{ marginTop: '4px', color: 'var(--text-secondary)' }}>Note: {reviewPayment.notes}</div>}
            </div>

            <div className="form-group" style={{ marginBottom: '14px' }}>
              <label className="form-label" style={{ fontSize: '12px' }}>Review Decision</label>
              <select className="form-select" value={reviewStatus} onChange={e => setReviewStatus(e.target.value as any)}>
                <option value="APPROVED">APPROVED (Authorized by Accounts)</option>
                <option value="PAID">PAID (Funds Disbursed / Settled)</option>
                <option value="REJECTED">REJECTED (Declined)</option>
              </select>
            </div>

            <div className="form-group" style={{ marginBottom: '18px' }}>
              <label className="form-label" style={{ fontSize: '12px' }}>Accounting Notes / Reference</label>
              <textarea
                className="form-textarea"
                rows={3}
                placeholder="e.g. Check #4891 issued or Zelle transaction reference #9281..."
                value={accountingNotes}
                onChange={e => setAccountingNotes(e.target.value)}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <button type="button" className="btn btn-secondary" onClick={() => setShowReviewModal(false)}>Cancel</button>
              <button type="button" className="btn btn-primary" disabled={processing} onClick={handleSubmitReview}>
                {processing ? 'Saving...' : 'Confirm Decision'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Toast */}
      {toast && (
        <div className="toast-container">
          <div className={`toast toast-${toast.type}`}>
            {toast.type === 'success' ? '✅' : '❌'} {toast.message}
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
  maxWidth: '520px',
  boxShadow: 'var(--shadow-lg)',
  padding: '24px',
  position: 'relative'
};

const modalHeaderStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  marginBottom: '16px',
  borderBottom: '1px solid var(--border-secondary)',
  paddingBottom: '12px'
};
