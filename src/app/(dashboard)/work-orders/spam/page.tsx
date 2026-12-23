'use client';

import { useState, useEffect, useCallback, FormEvent } from 'react';
import Link from 'next/link';
import { useAuth, isAdmin } from '@/contexts/AuthContext';
import { useDepartment } from '@/contexts/DepartmentContext';
import { WORK_ORDER_TYPES } from '@/lib/workOrderTypes';
import { formatUtcMinus5DateTime } from '@/lib/timezone';
import { useTableSort } from '@/lib/tableSort';
import { SortableTh } from '@/components/SortableTh';
import { Pagination } from '@/components/Pagination';

type SpamItem = {
  id: number;
  department: string;
  source: string;
  sender: string | null;
  sender_email: string | null;
  raw_message: string;
  raw_payload: string | null;
  failure_reason: string;
  parsed_wo_number: string | null;
  parsed_address: string | null;
  parsed_client_name: string | null;
  parsed_llc_name: string | null;
  parsed_work_type: string | null;
  parsed_invoice_amount: number | null;
  parsed_ppw: string | null;
  parsed_ppw_date: string | null;
  parsed_due_date: string | null;
  parsed_priority: string | null;
  status: 'SPAM' | 'IMPORTED' | 'DISMISSED';
  imported_wo_id: number | null;
  imported_wo_number?: string | null;
  imported_wo_status?: string | null;
  reviewed_by_name?: string | null;
  reviewed_at: string | null;
  created_at: string;
  updated_at: string;
};

type Counts = {
  spam: number;
  imported: number;
  dismissed: number;
  total: number;
};

type Option = { id: number; name: string; active?: number };

const ALLOWED_ROLES = new Set(['SUPER_ADMIN', 'HOD', 'MANAGER', 'BDO_MANAGER', 'CRO']);

function matchEntityId(rawName: string | null | undefined, list: Option[]): string {
  if (!rawName || list.length === 0) return '';
  const target = rawName.trim().toLowerCase();
  const exact = list.find(e => e.name.trim().toLowerCase() === target);
  if (exact) return String(exact.id);
  const partial = list.find(e => {
    const en = e.name.trim().toLowerCase();
    return en.includes(target) || target.includes(en);
  });
  return partial ? String(partial.id) : '';
}

export default function PreservationSpamPage() {
  const { user } = useAuth();
  const { activeDepartment } = useDepartment();

  const [items, setItems] = useState<SpamItem[]>([]);
  const [counts, setCounts] = useState<Counts>({ spam: 0, imported: 0, dismissed: 0, total: 0 });
  const [loading, setLoading] = useState(true);
  const [statusTab, setStatusTab] = useState<'SPAM' | 'IMPORTED' | 'DISMISSED' | 'ALL'>('SPAM');
  const [sourceFilter, setSourceFilter] = useState<string>('ALL');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);

  const [clients, setClients] = useState<Option[]>([]);
  const [llcs, setLlcs] = useState<Option[]>([]);

  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string; woId?: number; woNumber?: string } | null>(null);

  // Edit & Import Modal state
  const [activeItem, setActiveItem] = useState<SpamItem | null>(null);
  const [showPayload, setShowPayload] = useState(false);
  const [editWoNumber, setEditWoNumber] = useState('');
  const [editAddress, setEditAddress] = useState('');
  const [editClientId, setEditClientId] = useState('');
  const [editLlcId, setEditLlcId] = useState('');
  const [editWorkType, setEditWorkType] = useState('Bid Request');
  const [editInvoiceAmount, setEditInvoiceAmount] = useState('');
  const [editPpw, setEditPpw] = useState('');
  const [editPpwDate, setEditPpwDate] = useState('');
  const [editDueDate, setEditDueDate] = useState('');
  const [editPriority, setEditPriority] = useState('Medium');
  const [editComment, setEditComment] = useState('');
  const [modalError, setModalError] = useState('');
  const [savingDraft, setSavingDraft] = useState(false);
  const [importing, setImporting] = useState(false);

  const showToast = (type: 'success' | 'error', message: string, woId?: number, woNumber?: string) => {
    setToast({ type, message, woId, woNumber });
    setTimeout(() => setToast(null), 5000);
  };

  const fetchItems = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        status: statusTab,
        source: sourceFilter,
        search,
      });
      const res = await fetch(`/api/work-orders/spam?${qs.toString()}`);
      if (res.ok) {
        const data = await res.json();
        setItems(data.items || []);
        if (data.counts) setCounts(data.counts);
      }
    } catch {
      showToast('error', 'Failed to load Spam / Failed Imports queue');
    } finally {
      setLoading(false);
    }
  }, [statusTab, sourceFilter, search]);

  const fetchActiveEntities = useCallback(async () => {
    try {
      const [cRes, lRes] = await Promise.all([
        fetch('/api/clients?department=PRESERVATION&active_only=1'),
        fetch('/api/llcs?department=PRESERVATION&active_only=1'),
      ]);
      if (cRes.ok) {
        const cData = await cRes.json();
        setClients(cData.clients || []);
      }
      if (lRes.ok) {
        const lData = await lRes.json();
        setLlcs(lData.llcs || []);
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (user && ALLOWED_ROLES.has(user.role) && activeDepartment === 'PRESERVATION') {
      fetchItems();
      fetchActiveEntities();
    } else {
      setLoading(false);
    }
  }, [user, activeDepartment, fetchItems, fetchActiveEntities]);

  useEffect(() => {
    setPage(1);
  }, [statusTab, sourceFilter, search, pageSize]);

  const {
    sortedItems,
    sortKey,
    sortDirection,
    handleSort,
  } = useTableSort(items, {
    extractors: {
      created_at: (i) => i.created_at || '',
      source: (i) => `${i.source} ${i.sender || ''}`,
      failure_reason: (i) => i.failure_reason || '',
      parsed_wo_number: (i) => i.parsed_wo_number || '',
      client_llc: (i) => `${i.parsed_client_name || ''} ${i.parsed_llc_name || ''}`.trim(),
      parsed_address: (i) => i.parsed_address || '',
      status: (i) => i.status,
    },
  });

  const totalPages = Math.max(1, Math.ceil(sortedItems.length / pageSize));
  const paginatedItems = sortedItems.slice((page - 1) * pageSize, page * pageSize);

  const openEditModal = (item: SpamItem) => {
    setActiveItem(item);
    setShowPayload(false);
    setEditWoNumber(item.parsed_wo_number || '');
    setEditAddress(item.parsed_address || '');
    setEditClientId(matchEntityId(item.parsed_client_name, clients));
    setEditLlcId(matchEntityId(item.parsed_llc_name, llcs));
    setEditWorkType(item.parsed_work_type || 'Bid Request');
    setEditInvoiceAmount(item.parsed_invoice_amount != null ? String(item.parsed_invoice_amount) : '');
    setEditPpw(item.parsed_ppw || '');
    setEditPpwDate(item.parsed_ppw_date || '');
    setEditDueDate(item.parsed_due_date || '');
    setEditPriority(item.parsed_priority || 'Medium');
    setEditComment('');
    setModalError('');
  };

  const handleSaveDraft = async () => {
    if (!activeItem) return;
    setSavingDraft(true);
    setModalError('');
    try {
      const selectedClient = clients.find(c => String(c.id) === editClientId);
      const selectedLlc = llcs.find(l => String(l.id) === editLlcId);

      const res = await fetch(`/api/work-orders/spam/${activeItem.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          parsed_wo_number: editWoNumber.trim(),
          parsed_address: editAddress.trim(),
          parsed_client_name: selectedClient ? selectedClient.name : activeItem.parsed_client_name,
          parsed_llc_name: selectedLlc ? selectedLlc.name : activeItem.parsed_llc_name,
          parsed_work_type: editWorkType,
          parsed_invoice_amount: editInvoiceAmount === '' ? null : Number(editInvoiceAmount),
          parsed_ppw: editPpw.trim() || null,
          parsed_ppw_date: editPpwDate || null,
          parsed_due_date: editDueDate || null,
          parsed_priority: editPriority,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setModalError(data.error || 'Failed to save draft edits');
        return;
      }

      showToast('success', 'Draft edits saved to Spam queue');
      setActiveItem(data.item);
      fetchItems();
    } catch {
      setModalError('Network error saving draft');
    } finally {
      setSavingDraft(false);
    }
  };

  const handleImportWorkOrder = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeItem) return;
    setImporting(true);
    setModalError('');

    try {
      const res = await fetch(`/api/work-orders/spam/${activeItem.id}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          wo_number: editWoNumber.trim(),
          address: editAddress.trim(),
          client_id: editClientId ? Number(editClientId) : null,
          llc_id: editLlcId ? Number(editLlcId) : null,
          work_type: editWorkType,
          invoice_amount: editInvoiceAmount === '' ? null : Number(editInvoiceAmount),
          ppw: editPpw.trim() || null,
          ppw_date: editPpwDate || null,
          due_date: editDueDate || null,
          priority: editPriority,
          comment: editComment.trim() || null,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setModalError(data.error || 'Failed to import Work Order');
        return;
      }

      setActiveItem(null);
      showToast('success', `Work Order #${data.wo_number} imported and ready for RFO`, data.wo_id, data.wo_number);
      fetchItems();
    } catch {
      setModalError('Network error importing Work Order');
    } finally {
      setImporting(false);
    }
  };

  const handleUpdateStatus = async (item: SpamItem, nextStatus: 'SPAM' | 'DISMISSED') => {
    try {
      const res = await fetch(`/api/work-orders/spam/${item.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: nextStatus }),
      });
      if (!res.ok) {
        const d = await res.json();
        showToast('error', d.error || 'Failed to update entry');
        return;
      }
      showToast('success', nextStatus === 'DISMISSED' ? 'Entry moved to Dismissed' : 'Entry restored to Pending Spam');
      fetchItems();
    } catch {
      showToast('error', 'Network error updating entry');
    }
  };

  const handleDelete = async (item: SpamItem) => {
    if (!window.confirm('Permanently delete this spam record? This cannot be undone.')) return;
    try {
      const res = await fetch(`/api/work-orders/spam/${item.id}`, { method: 'DELETE' });
      if (!res.ok) {
        const d = await res.json();
        showToast('error', d.error || 'Failed to delete entry');
        return;
      }
      showToast('success', 'Spam entry deleted permanently');
      fetchItems();
    } catch {
      showToast('error', 'Network error deleting entry');
    }
  };

  if (!user || !ALLOWED_ROLES.has(user.role)) {
    return (
      <div className="empty-state">
        <div className="icon">🔒</div>
        <h3>Access Denied</h3>
        <p>Only Preservation management and CROs can access the Spam / Failed Imports folder.</p>
      </div>
    );
  }

  if (activeDepartment !== 'PRESERVATION') {
    return (
      <div className="empty-state">
        <div className="icon">🏚️</div>
        <h3>Preservation Only</h3>
        <p>The Spam / Failed Imports folder is strictly for the Preservation department. Switch to Preservation to manage quarantined imports.</p>
      </div>
    );
  }

  return (
    <>
      <div className="page-header">
        <div className="page-header-row">
          <div>
            <h2>🗑️ Spam / Failed Imports</h2>
            <p>
              Work orders that failed automatic parsing/import or arrived for deactivated LLCs/Clients are quarantined here so you can fix fields and import them cleanly.
            </p>
          </div>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button type="button" className="btn btn-secondary" onClick={fetchItems}>
              ↻ Refresh
            </button>
            <Link href="/work-orders" className="btn btn-primary">
              ← All Work Orders
            </Link>
          </div>
        </div>
      </div>

      {/* Summary / Status Tabs */}
      <div className="filter-bar" style={{ marginBottom: '16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <button
            type="button"
            className={`btn btn-sm ${statusTab === 'SPAM' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setStatusTab('SPAM')}
          >
            Pending Spam ({counts.spam})
          </button>
          <button
            type="button"
            className={`btn btn-sm ${statusTab === 'IMPORTED' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setStatusTab('IMPORTED')}
          >
            Imported ({counts.imported})
          </button>
          <button
            type="button"
            className={`btn btn-sm ${statusTab === 'DISMISSED' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setStatusTab('DISMISSED')}
          >
            Dismissed ({counts.dismissed})
          </button>
          <button
            type="button"
            className={`btn btn-sm ${statusTab === 'ALL' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setStatusTab('ALL')}
          >
            All ({counts.total})
          </button>
        </div>

        <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
          <select
            className="form-select"
            style={{ width: '150px', padding: '6px 10px', fontSize: '13px' }}
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value)}
            aria-label="Filter by source"
          >
            <option value="ALL">All Sources</option>
            <option value="MS_TEAMS">MS Teams</option>
            <option value="API">External API</option>
            <option value="MANUAL">Manual</option>
          </select>
          <input
            type="text"
            className="form-input"
            style={{ width: '240px', padding: '6px 12px', fontSize: '13px' }}
            placeholder="Search WO#, address, reason, client..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>

      <div className="table-container">
        {loading ? (
          <div className="loading-spinner"><div className="spinner" /></div>
        ) : sortedItems.length === 0 ? (
          <div className="empty-state">
            <div className="icon">✨</div>
            <h3>No items in {statusTab === 'SPAM' ? 'Pending Spam' : statusTab.toLowerCase()}</h3>
            <p>
              {statusTab === 'SPAM'
                ? 'All incoming Preservation work order dispatches were processed cleanly.'
                : 'Try adjusting your tab or search filters.'}
            </p>
          </div>
        ) : (
          <>
            <table>
              <thead>
                <tr>
                  <SortableTh
                    label="Received (US Time)"
                    columnKey="created_at"
                    sortKey={sortKey}
                    sortDirection={sortDirection}
                    onSort={handleSort}
                    style={{ width: '165px' }}
                  />
                  <SortableTh
                    label="Source / Sender"
                    columnKey="source"
                    sortKey={sortKey}
                    sortDirection={sortDirection}
                    onSort={handleSort}
                    style={{ width: '175px' }}
                  />
                  <SortableTh
                    label="Failure Reason"
                    columnKey="failure_reason"
                    sortKey={sortKey}
                    sortDirection={sortDirection}
                    onSort={handleSort}
                    style={{ width: '230px' }}
                  />
                  <SortableTh
                    label="Parsed WO #"
                    columnKey="parsed_wo_number"
                    sortKey={sortKey}
                    sortDirection={sortDirection}
                    onSort={handleSort}
                    style={{ width: '130px' }}
                  />
                  <SortableTh
                    label="Parsed Client / LLC"
                    columnKey="client_llc"
                    sortKey={sortKey}
                    sortDirection={sortDirection}
                    onSort={handleSort}
                    style={{ width: '170px' }}
                  />
                  <SortableTh
                    label="Address & Snippet"
                    columnKey="parsed_address"
                    sortKey={sortKey}
                    sortDirection={sortDirection}
                    onSort={handleSort}
                  />
                  <SortableTh
                    label="Status"
                    columnKey="status"
                    sortKey={sortKey}
                    sortDirection={sortDirection}
                    onSort={handleSort}
                    style={{ width: '110px' }}
                  />
                  <th style={{ width: '215px' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {paginatedItems.map(item => (
                  <tr key={item.id}>
                    <td style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                      {formatUtcMinus5DateTime(item.created_at, { shortTz: true, includeSeconds: false })}
                    </td>
                    <td>
                      <div style={{ fontSize: '11px', fontWeight: 700, color: 'var(--accent-primary-hover)' }}>
                        {item.source}
                      </div>
                      <div style={{ fontSize: '12px', color: 'var(--text-primary)', marginTop: '2px', wordBreak: 'break-word' }}>
                        {item.sender || 'Unknown Sender'}
                      </div>
                    </td>
                    <td>
                      <span className="spam-reason-pill">{item.failure_reason}</span>
                    </td>
                    <td style={{ fontWeight: 700, color: 'var(--text-primary)' }}>
                      {item.parsed_wo_number ? (
                        item.status === 'IMPORTED' && item.imported_wo_id ? (
                          <Link href={`/work-orders/${item.imported_wo_id}`} style={{ color: 'var(--accent-primary)' }}>
                            #{item.parsed_wo_number}
                          </Link>
                        ) : (
                          `#${item.parsed_wo_number}`
                        )
                      ) : (
                        <span style={{ color: 'var(--error)', fontSize: '12px', fontStyle: 'italic' }}>Missing</span>
                      )}
                    </td>
                    <td style={{ fontSize: '12px' }}>
                      <div>
                        <span style={{ color: 'var(--text-muted)' }}>Client: </span>
                        <strong>{item.parsed_client_name || '—'}</strong>
                      </div>
                      <div style={{ marginTop: '2px' }}>
                        <span style={{ color: 'var(--text-muted)' }}>LLC: </span>
                        <strong>{item.parsed_llc_name || '—'}</strong>
                      </div>
                    </td>
                    <td style={{ fontSize: '12px' }}>
                      <div style={{ color: 'var(--text-primary)', fontWeight: 500 }}>
                        {item.parsed_address || <span style={{ color: 'var(--text-muted)', fontStyle: 'italic' }}>Address not parsed</span>}
                      </div>
                      <div style={{ color: 'var(--text-muted)', fontSize: '11px', marginTop: '3px', maxWidth: '300px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {item.raw_message.replace(/\s+/g, ' ')}
                      </div>
                    </td>
                    <td>
                      <span className={`spam-status-pill ${item.status.toLowerCase()}`}>
                        {item.status === 'SPAM' ? 'Pending Spam' : item.status === 'IMPORTED' ? 'Imported' : 'Dismissed'}
                      </span>
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                        {item.status !== 'IMPORTED' ? (
                          <button
                            type="button"
                            className="btn btn-sm btn-primary"
                            onClick={() => openEditModal(item)}
                          >
                            ✏️ Edit & Import
                          </button>
                        ) : item.imported_wo_id ? (
                          <Link href={`/work-orders/${item.imported_wo_id}`} className="btn btn-sm btn-secondary">
                            View WO ↗
                          </Link>
                        ) : null}

                        {item.status === 'SPAM' && (
                          <button
                            type="button"
                            className="btn btn-sm btn-secondary"
                            onClick={() => handleUpdateStatus(item, 'DISMISSED')}
                            title="Dismiss non-WO or duplicate item"
                          >
                            Dismiss
                          </button>
                        )}
                        {item.status === 'DISMISSED' && (
                          <button
                            type="button"
                            className="btn btn-sm btn-secondary"
                            onClick={() => handleUpdateStatus(item, 'SPAM')}
                          >
                            Restore
                          </button>
                        )}
                        {isAdmin(user.role) && (
                          <button
                            type="button"
                            className="btn btn-sm btn-ghost"
                            style={{ color: 'var(--error)' }}
                            onClick={() => handleDelete(item)}
                            title="Delete permanently"
                          >
                            🗑️
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Pagination
              currentPage={page}
              totalPages={totalPages}
              totalItems={sortedItems.length}
              pageSize={pageSize}
              onPageChange={setPage}
              onPageSizeChange={setPageSize}
              itemName="spam entries"
            />
          </>
        )}
      </div>

      {/* Edit & Import Modal */}
      {activeItem && (
        <div className="modal-overlay" onClick={() => setActiveItem(null)}>
          <div className="modal" style={{ maxWidth: '820px', width: '95%' }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3 style={{ margin: 0 }}>Edit & Import Quarantined Work Order</h3>
                <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                  Source: {activeItem.source} · Sender: {activeItem.sender || 'Unknown'} · {formatUtcMinus5DateTime(activeItem.created_at, { shortTz: true })}
                </span>
              </div>
              <button type="button" className="btn btn-ghost btn-icon" onClick={() => setActiveItem(null)}>✕</button>
            </div>

            <form onSubmit={handleImportWorkOrder}>
              <div className="modal-body" style={{ maxHeight: '72vh', overflowY: 'auto' }}>
                <div className="spam-modal-alert">
                  <strong>Failure Reason:</strong> {activeItem.failure_reason}
                </div>

                {modalError && (
                  <div className="login-error" style={{ marginBottom: '12px' }}>{modalError}</div>
                )}

                <div style={{ marginBottom: '14px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                    <label className="form-label" style={{ margin: 0 }}>Original Raw Dispatch</label>
                    {activeItem.raw_payload && (
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        onClick={() => setShowPayload(v => !v)}
                      >
                        {showPayload ? 'Show Readable Text' : 'Show Raw JSON Payload'}
                      </button>
                    )}
                  </div>
                  <pre className="spam-raw-box">
                    {showPayload && activeItem.raw_payload ? activeItem.raw_payload : activeItem.raw_message}
                  </pre>
                </div>

                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label">WO Number *</label>
                    <input
                      type="text"
                      className="form-input"
                      value={editWoNumber}
                      onChange={e => setEditWoNumber(e.target.value)}
                      placeholder="e.g. TZITLFB or 2812345"
                      required
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Work Type *</label>
                    <select className="form-select" value={editWorkType} onChange={e => setEditWorkType(e.target.value)} required>
                      {!WORK_ORDER_TYPES.includes(editWorkType as any) && editWorkType && (
                        <option value={editWorkType}>{editWorkType}</option>
                      )}
                      {WORK_ORDER_TYPES.map(t => (
                        <option key={t} value={t}>{t}</option>
                      ))}
                    </select>
                  </div>
                  <div className="form-group">
                    <label className="form-label">Priority</label>
                    <select className="form-select" value={editPriority} onChange={e => setEditPriority(e.target.value)}>
                      <option value="Low">Low</option>
                      <option value="Medium">Medium</option>
                      <option value="High">High</option>
                      <option value="Urgent">Urgent</option>
                    </select>
                  </div>
                </div>

                <div className="form-group">
                  <label className="form-label">Property Address *</label>
                  <input
                    type="text"
                    className="form-input"
                    value={editAddress}
                    onChange={e => setEditAddress(e.target.value)}
                    placeholder="Full street address, city, state, zip"
                    required
                  />
                </div>

                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label">
                      Active Client *
                      {activeItem.parsed_client_name && (
                        <span style={{ fontWeight: 400, color: 'var(--text-muted)', marginLeft: '6px', fontSize: '11px' }}>
                          (Parsed: &quot;{activeItem.parsed_client_name}&quot;)
                        </span>
                      )}
                    </label>
                    <select className="form-select" value={editClientId} onChange={e => setEditClientId(e.target.value)} required>
                      <option value="">Select active Preservation client...</option>
                      {clients.map(c => (
                        <option key={c.id} value={c.id}>{c.name}</option>
                      ))}
                    </select>
                  </div>
                  <div className="form-group">
                    <label className="form-label">
                      Active LLC *
                      {activeItem.parsed_llc_name && (
                        <span style={{ fontWeight: 400, color: 'var(--text-muted)', marginLeft: '6px', fontSize: '11px' }}>
                          (Parsed: &quot;{activeItem.parsed_llc_name}&quot;)
                        </span>
                      )}
                    </label>
                    <select className="form-select" value={editLlcId} onChange={e => setEditLlcId(e.target.value)} required>
                      <option value="">Select active Preservation LLC...</option>
                      {llcs.map(l => (
                        <option key={l.id} value={l.id}>{l.name}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label">Approval Amount ($)</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      className="form-input"
                      value={editInvoiceAmount}
                      onChange={e => setEditInvoiceAmount(e.target.value)}
                      placeholder="Optional"
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">PPW</label>
                    <input
                      type="text"
                      className="form-input"
                      value={editPpw}
                      onChange={e => setEditPpw(e.target.value)}
                      placeholder="Optional PPW reference"
                    />
                  </div>
                </div>

                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label">PPW Created Date</label>
                    <input
                      type="date"
                      className="form-input"
                      value={editPpwDate}
                      onChange={e => setEditPpwDate(e.target.value)}
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Due Date</label>
                    <input
                      type="date"
                      className="form-input"
                      value={editDueDate}
                      onChange={e => setEditDueDate(e.target.value)}
                    />
                  </div>
                </div>

                <div className="form-group">
                  <label className="form-label">Import Note (Optional)</label>
                  <input
                    type="text"
                    className="form-input"
                    value={editComment}
                    onChange={e => setEditComment(e.target.value)}
                    placeholder="Optional note explaining fix/correction"
                  />
                </div>
              </div>

              <div className="modal-footer" style={{ justifyContent: 'space-between' }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={savingDraft || importing}
                  onClick={handleSaveDraft}
                >
                  {savingDraft ? 'Saving...' : '💾 Save Draft'}
                </button>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button type="button" className="btn btn-secondary" onClick={() => setActiveItem(null)}>
                    Cancel
                  </button>
                  <button type="submit" className="btn btn-primary" disabled={importing || savingDraft}>
                    {importing ? 'Importing...' : '✅ Import as Work Order'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {toast && (
        <div className={`toast toast-${toast.type}`}>
          <span>{toast.message}</span>
          {toast.woId && (
            <Link
              href={`/work-orders/${toast.woId}`}
              style={{ marginLeft: '10px', textDecoration: 'underline', fontWeight: 700, color: 'inherit' }}
            >
              Open WO #{toast.woNumber} →
            </Link>
          )}
        </div>
      )}
    </>
  );
}
