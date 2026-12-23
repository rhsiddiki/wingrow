'use client';

import { useState, useEffect, FormEvent } from 'react';
import { useAuth, isAdmin } from '@/contexts/AuthContext';
import { useDepartment } from '@/contexts/DepartmentContext';
import { useTableSort } from '@/lib/tableSort';
import { SortableTh } from '@/components/SortableTh';

type Client = {
  id: number;
  name: string;
  department?: string;
  active?: number;
  created_at: string;
  wo_count?: number;
};

export default function ClientsPage() {
  const { user } = useAuth();
  const { activeDepartment, currentDepartment } = useDepartment();
  const [clients, setClients] = useState<Client[]>([]);
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'DEACTIVATED'>('ALL');
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const isPreservation = activeDepartment === 'PRESERVATION';
  const filteredClients = isPreservation
    ? clients.filter(c => {
        const isActive = c.active !== 0;
        if (statusFilter === 'ACTIVE') return isActive;
        if (statusFilter === 'DEACTIVATED') return !isActive;
        return true;
      })
    : clients;

  const {
    sortedItems: sortedClients,
    sortKey,
    sortDirection,
    handleSort,
  } = useTableSort(filteredClients, {
    extractors: {
      id: (c) => c.id,
      name: (c) => c.name,
      active: (c) => (c.active === 0 ? 0 : 1),
      wo_count: (c) => c.wo_count || 0,
      created_at: (c) => new Date(c.created_at).getTime(),
    },
  });

  // Add Client Modal State
  const [showAddModal, setShowAddModal] = useState(false);
  const [addName, setAddName] = useState('');
  const [addError, setAddError] = useState('');
  const [addSubmitting, setAddSubmitting] = useState(false);

  // Edit Client Modal State
  const [editClient, setEditClient] = useState<Client | null>(null);
  const [editName, setEditName] = useState('');
  const [editError, setEditError] = useState('');
  const [editSubmitting, setEditSubmitting] = useState(false);

  // Client Representatives Modal State
  const [repClient, setRepClient] = useState<Client | null>(null);
  const [reps, setReps] = useState<any[]>([]);
  const [loadingReps, setLoadingReps] = useState(false);
  const [repName, setRepName] = useState('');
  const [repTitle, setRepTitle] = useState('');
  const [repEmail, setRepEmail] = useState('');
  const [repPhone, setRepPhone] = useState('');
  const [repNotes, setRepNotes] = useState('');
  const [repError, setRepError] = useState('');
  const [repSubmitting, setRepSubmitting] = useState(false);

  const fetchClients = async () => {
    try {
      const res = await fetch(`/api/clients?department=${activeDepartment}`);
      const data = await res.json();
      setClients(data.clients || []);
    } catch {
      showToast('error', 'Failed to load clients');
    } finally {
      setLoading(false);
    }
  };

  const fetchReps = async (clientId: number) => {
    setLoadingReps(true);
    try {
      const res = await fetch(`/api/clients/${clientId}/representatives`);
      const data = await res.json();
      setReps(data.representatives || []);
    } catch {
      showToast('error', 'Failed to load representatives');
    } finally {
      setLoadingReps(false);
    }
  };

  const handleOpenReps = (c: Client) => {
    setRepClient(c);
    setRepName('');
    setRepTitle('');
    setRepEmail('');
    setRepPhone('');
    setRepNotes('');
    setRepError('');
    fetchReps(c.id);
  };

  const handleCreateRep = async (e: FormEvent) => {
    e.preventDefault();
    if (!repClient || !repName.trim()) return;
    setRepSubmitting(true);
    setRepError('');
    try {
      const res = await fetch(`/api/clients/${repClient.id}/representatives`, {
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
      setRepName('');
      setRepTitle('');
      setRepEmail('');
      setRepPhone('');
      setRepNotes('');
      showToast('success', 'Representative added');
      fetchReps(repClient.id);
    } catch {
      setRepError('Network error');
    } finally {
      setRepSubmitting(false);
    }
  };

  const handleDeleteRep = async (repId: number) => {
    if (!repClient || !confirm('Are you sure you want to remove this representative?')) return;
    try {
      const res = await fetch(`/api/clients/${repClient.id}/representatives?rep_id=${repId}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        const d = await res.json();
        showToast('error', d.error || 'Failed to delete representative');
        return;
      }
      showToast('success', 'Representative deleted');
      fetchReps(repClient.id);
    } catch {
      showToast('error', 'Network error');
    }
  };

  const [pendingWatcherItems, setPendingWatcherItems] = useState<Array<{
    wo_number: string;
    sender: string;
    missingReason: string;
    missingClientName?: string | null;
    createdAt: string;
  }>>([]);

  const fetchPendingWatcherItems = async () => {
    try {
      const res = await fetch('/api/teams/watcher');
      if (res.ok) {
        const data = await res.json();
        const pending = data.status?.lastResult?.pendingItems || [];
        setPendingWatcherItems(pending.filter((p: any) => p.missingClientName));
      }
    } catch {}
  };

  useEffect(() => {
    fetchClients();
    if (activeDepartment === 'PRESERVATION') {
      fetchPendingWatcherItems();
    } else {
      setPendingWatcherItems([]);
    }
  }, [activeDepartment]);

  const showToast = (type: 'success' | 'error', message: string) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 3500);
  };

  // Add Client
  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setAddSubmitting(true);
    setAddError('');

    try {
      const res = await fetch('/api/clients', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: addName, department: activeDepartment }),
      });

      if (!res.ok) {
        const d = await res.json();
        setAddError(d.error || 'Failed to create client');
        setAddSubmitting(false);
        return;
      }

      setShowAddModal(false);
      setAddName('');
      showToast('success', `Client created successfully in ${currentDepartment.short_name}!`);
      fetchClients();
      if (activeDepartment === 'PRESERVATION') {
        setTimeout(fetchPendingWatcherItems, 2000);
      }
    } catch {
      setAddError('Network error occurred');
    } finally {
      setAddSubmitting(false);
    }
  };

  // Open Edit Modal
  const handleOpenEdit = (c: Client) => {
    setEditClient(c);
    setEditName(c.name);
    setEditError('');
  };

  // Save Edit Client
  const handleSaveEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editClient) return;
    setEditSubmitting(true);
    setEditError('');

    try {
      const res = await fetch(`/api/clients/${editClient.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: editName }),
      });

      if (!res.ok) {
        const d = await res.json();
        setEditError(d.error || 'Failed to update client');
        setEditSubmitting(false);
        return;
      }

      setEditClient(null);
      showToast('success', `Client "${editName}" updated successfully`);
      fetchClients();
    } catch {
      setEditError('Network error occurred');
    } finally {
      setEditSubmitting(false);
    }
  };

  // Toggle Client Active / Deactivated (Preservation)
  const handleToggleClientActive = async (target: Client) => {
    const currentlyActive = target.active !== 0;
    const nextActive = currentlyActive ? 0 : 1;
    const confirmMsg = currentlyActive
      ? `Deactivate Client "${target.name}"?\n\nExisting work orders for "${target.name}" will remain fully available to work on, but NO new work orders can be imported or added for this client.`
      : `Reactivate Client "${target.name}"?\n\nNew work orders will be allowed to be added and imported for this client again.`;
    if (!window.confirm(confirmMsg)) return;

    try {
      const res = await fetch(`/api/clients/${target.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ active: nextActive }),
      });
      if (!res.ok) {
        const d = await res.json();
        showToast('error', d.error || 'Failed to update client status');
        return;
      }
      setClients(prev => prev.map(c => (c.id === target.id ? { ...c, active: nextActive } : c)));
      showToast(
        'success',
        nextActive === 0
          ? `Client "${target.name}" deactivated — new work orders blocked; existing WOs stay workable.`
          : `Client "${target.name}" reactivated.`
      );
    } catch {
      showToast('error', 'Network error updating client status');
    }
  };

  // Delete Client
  const handleDeleteClient = async (target: Client) => {
    if (target.wo_count && target.wo_count > 0) {
      showToast('error', `Cannot delete "${target.name}" because it is currently linked to ${target.wo_count} work order(s). Please reassign or close these work orders before deleting.`);
      return;
    }

    if (!window.confirm(`Are you sure you want to permanently delete client "${target.name}"? This action cannot be undone.`)) {
      return;
    }

    try {
      const res = await fetch(`/api/clients/${target.id}`, {
        method: 'DELETE',
      });

      if (!res.ok) {
        const d = await res.json();
        showToast('error', d.error || 'Failed to delete client');
        return;
      }

      if (editClient && editClient.id === target.id) {
        setEditClient(null);
      }

      showToast('success', `Client "${target.name}" deleted successfully`);
      fetchClients();
    } catch {
      showToast('error', 'Network error occurred');
    }
  };

  if (!user || !isAdmin(user.role)) {
    return (
      <div className="empty-state">
        <h3>Access Denied</h3>
        <p>You must be an administrator or HOD to view this page.</p>
      </div>
    );
  }

  const isHod = isAdmin(user.role);

  return (
    <>
      <div className="page-header">
        <div className="page-header-row">
          <div>
            <h2>Client Organizations</h2>
            <p>Manage external client organizations and track associated work order volume</p>
          </div>
          <button className="btn btn-primary" onClick={() => setShowAddModal(true)}>
            + Add Client
          </button>
        </div>
      </div>

      {pendingWatcherItems.length > 0 && (
        <div style={{
          background: 'linear-gradient(135deg, rgba(245, 158, 11, 0.12) 0%, rgba(217, 119, 6, 0.08) 100%)',
          border: '1px solid rgba(245, 158, 11, 0.4)',
          borderRadius: '8px',
          padding: '14px 18px',
          marginBottom: '20px',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px', flexWrap: 'wrap', gap: '8px' }}>
            <span style={{ fontSize: '13px', fontWeight: 700, color: '#fbbf24', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span>⚠️</span> Teams Chat Watcher: {pendingWatcherItems.length} message(s) from today are waiting for a missing Client
            </span>
            <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
              Adding the client will automatically trigger the watcher to create the Work Order!
            </span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {pendingWatcherItems.map((item, idx) => (
              <div key={idx} style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                background: 'var(--tint-bg)',
                padding: '8px 12px',
                borderRadius: '6px',
                flexWrap: 'wrap',
                gap: '8px'
              }}>
                <div style={{ fontSize: '12px' }}>
                  <span style={{ fontWeight: 700, color: 'var(--text-primary)' }}>WO# {item.wo_number}</span>
                  <span style={{ color: 'var(--text-secondary)', marginLeft: '10px' }}>
                    Missing: <strong style={{ color: '#fbbf24' }}>&quot;{item.missingClientName}&quot;</strong>
                  </span>
                  <span style={{ color: 'var(--text-tertiary)', marginLeft: '10px', fontSize: '11px' }}>
                    (Posted by {item.sender})
                  </span>
                </div>
                {item.missingClientName && (
                  <button
                    type="button"
                    className="btn btn-secondary"
                    style={{ padding: '4px 10px', fontSize: '11px', background: 'rgba(245, 158, 11, 0.2)', color: '#fbbf24', borderColor: 'rgba(245, 158, 11, 0.4)' }}
                    onClick={() => {
                      setAddName(item.missingClientName || '');
                      setShowAddModal(true);
                    }}
                  >
                    + Quick Add &quot;{item.missingClientName}&quot; & Create WO
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {isPreservation && clients.length > 0 && (
        <div className="filter-bar" style={{ marginBottom: '14px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
            <button
              type="button"
              className={`btn btn-sm ${statusFilter === 'ALL' ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setStatusFilter('ALL')}
            >
              All Clients ({clients.length})
            </button>
            <button
              type="button"
              className={`btn btn-sm ${statusFilter === 'ACTIVE' ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setStatusFilter('ACTIVE')}
            >
              Active ({clients.filter(c => c.active !== 0).length})
            </button>
            <button
              type="button"
              className={`btn btn-sm ${statusFilter === 'DEACTIVATED' ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setStatusFilter('DEACTIVATED')}
            >
              Deactivated ({clients.filter(c => c.active === 0).length})
            </button>
          </div>
          <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
            Deactivated clients keep existing work orders open for work, but block new WO imports/additions.
          </span>
        </div>
      )}

      <div className="table-container">
        {loading ? (
          <div className="loading-spinner"><div className="spinner" /></div>
        ) : sortedClients.length === 0 ? (
          <div className="empty-state">
            <div className="icon">🏢</div>
            <h3>No clients found</h3>
            <p>{statusFilter === 'DEACTIVATED' ? 'No deactivated clients in Preservation' : 'Add your first client organization to begin processing work orders'}</p>
          </div>
        ) : (
          <table>
            <thead>
              <tr>
                <SortableTh
                  label="ID"
                  columnKey="id"
                  sortKey={sortKey}
                  sortDirection={sortDirection}
                  onSort={handleSort}
                  style={{ width: '80px' }}
                />
                <SortableTh
                  label="Client Name"
                  columnKey="name"
                  sortKey={sortKey}
                  sortDirection={sortDirection}
                  onSort={handleSort}
                />
                {isPreservation && (
                  <SortableTh
                    label="Status"
                    columnKey="active"
                    sortKey={sortKey}
                    sortDirection={sortDirection}
                    onSort={handleSort}
                    style={{ width: '120px' }}
                  />
                )}
                <SortableTh
                  label="Linked Work Orders"
                  columnKey="wo_count"
                  sortKey={sortKey}
                  sortDirection={sortDirection}
                  onSort={handleSort}
                  style={{ width: '190px' }}
                />
                <SortableTh
                  label="Created"
                  columnKey="created_at"
                  sortKey={sortKey}
                  sortDirection={sortDirection}
                  onSort={handleSort}
                  style={{ width: '140px' }}
                />
                <th style={{ width: isPreservation ? '280px' : '170px' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {sortedClients.map(c => (
                <tr key={c.id} style={isPreservation && c.active === 0 ? { opacity: 0.78 } : undefined}>
                  <td>#{c.id}</td>
                  <td style={{ color: 'var(--text-primary)', fontWeight: 600 }}>
                    🏢 {c.name}
                  </td>
                  {isPreservation && (
                    <td>
                      <span className={`entity-status-pill ${c.active === 0 ? 'inactive' : 'active'}`}>
                        {c.active === 0 ? 'Deactivated' : 'Active'}
                      </span>
                    </td>
                  )}
                  <td>
                    <span
                      className="tag"
                      style={{
                        background: c.wo_count && c.wo_count > 0 ? 'rgba(59, 130, 246, 0.12)' : 'var(--bg-tertiary)',
                        color: c.wo_count && c.wo_count > 0 ? 'var(--accent-primary)' : 'var(--text-muted)',
                        border: '1px solid var(--border-secondary)',
                        padding: '3px 8px',
                        borderRadius: '6px',
                        fontSize: '12px',
                        fontWeight: 500,
                      }}
                    >
                      📋 {c.wo_count || 0} order{c.wo_count === 1 ? '' : 's'}
                    </span>
                  </td>
                  <td>{new Date(c.created_at).toLocaleDateString()}</td>
                  <td>
                    <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                      <button
                        className="btn btn-sm btn-secondary"
                        onClick={() => handleOpenReps(c)}
                        title="Manage Client Representatives"
                      >
                        👥 Reps
                      </button>
                      <button
                        className="btn btn-sm btn-primary"
                        onClick={() => handleOpenEdit(c)}
                        title="Modify client in full"
                      >
                        ✏️ Edit
                      </button>
                      {isPreservation && (
                        <button
                          className={`btn btn-sm ${c.active === 0 ? 'btn-success' : 'btn-warning'}`}
                          onClick={() => handleToggleClientActive(c)}
                          title={c.active === 0 ? 'Reactivate client for new work orders' : 'Deactivate client (blocks new WOs, keeps existing)'}
                        >
                          {c.active === 0 ? '✅ Reactivate' : '⏸️ Deactivate'}
                        </button>
                      )}
                      {isHod && (
                        <button
                          className="btn btn-sm btn-ghost"
                          style={{ color: 'var(--error)' }}
                          onClick={() => handleDeleteClient(c)}
                          title="Delete client (HOD only)"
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
        )}
      </div>

      {/* ========================================================================= */}
      {/* ADD CLIENT MODAL */}
      {/* ========================================================================= */}
      {showAddModal && (
        <div className="modal-overlay" onClick={() => setShowAddModal(false)}>
          <div className="modal" style={{ maxWidth: '480px' }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3 style={{ margin: 0 }}>Add New Client</h3>
                <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Create a new client entity for work orders</span>
              </div>
              <button className="btn btn-ghost btn-icon" onClick={() => setShowAddModal(false)}>✕</button>
            </div>
            <form onSubmit={handleCreate}>
              <div className="modal-body">
                {addError && <div className="login-error">{addError}</div>}
                <div className="form-group">
                  <label className="form-label">Client Name *</label>
                  <input
                    type="text"
                    className="form-input"
                    placeholder="e.g. MCS, Safeguard, Cyprexx"
                    value={addName}
                    onChange={e => setAddName(e.target.value)}
                    required
                    autoFocus
                  />
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={() => setShowAddModal(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={addSubmitting}>
                  {addSubmitting ? 'Creating...' : 'Create Client'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* FULL MODIFY CLIENT MODAL */}
      {/* ========================================================================= */}
      {editClient && (
        <div className="modal-overlay" onClick={() => setEditClient(null)}>
          <div className="modal" style={{ maxWidth: '500px' }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3 style={{ margin: 0 }}>Modify Client: {editClient.name}</h3>
                <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Update client details or remove client entity</span>
              </div>
              <button className="btn btn-ghost btn-icon" onClick={() => setEditClient(null)}>✕</button>
            </div>
            <form onSubmit={handleSaveEdit}>
              <div className="modal-body">
                {editError && <div className="login-error">{editError}</div>}

                <div className="form-group">
                  <label className="form-label">Client ID</label>
                  <input
                    type="text"
                    className="form-input"
                    value={`#${editClient.id}`}
                    disabled
                    style={{ background: 'var(--bg-tertiary)', color: 'var(--text-muted)' }}
                  />
                </div>

                <div className="form-group">
                  <label className="form-label">Client Organization Name *</label>
                  <input
                    type="text"
                    className="form-input"
                    value={editName}
                    onChange={e => setEditName(e.target.value)}
                    required
                    autoFocus
                  />
                </div>

                <div style={{ marginTop: '16px', padding: '12px', background: 'var(--bg-tertiary)', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-secondary)' }}>
                  <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '4px' }}>
                    📊 Associated Work Orders
                  </div>
                  <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                    Currently linked to <strong style={{ color: 'var(--text-primary)' }}>{editClient.wo_count || 0}</strong> work order(s).
                    {editClient.wo_count && editClient.wo_count > 0 ? (
                      <span style={{ display: 'block', marginTop: '4px', color: 'var(--status-follow-up)' }}>
                        ⚠️ Clients with active work orders cannot be deleted until their orders are reassigned.
                      </span>
                    ) : (
                      <span style={{ display: 'block', marginTop: '4px', color: 'var(--text-muted)' }}>
                        Safe to delete if no longer required.
                      </span>
                    )}
                  </div>
                </div>
              </div>
              <div className="modal-footer" style={{ display: 'flex', justifyContent: 'space-between' }}>
                {isHod ? (
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    onClick={() => handleDeleteClient(editClient)}
                    disabled={Boolean(editClient.wo_count && editClient.wo_count > 0)}
                    title={editClient.wo_count && editClient.wo_count > 0 ? 'Cannot delete client with linked work orders' : 'Permanently delete client'}
                  >
                    🗑️ Delete Client
                  </button>
                ) : <div />}

                <div style={{ display: 'flex', gap: '8px' }}>
                  <button type="button" className="btn btn-secondary" onClick={() => setEditClient(null)}>
                    Cancel
                  </button>
                  <button type="submit" className="btn btn-primary" disabled={editSubmitting}>
                    {editSubmitting ? 'Saving...' : 'Save Changes'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* ========================================================================= */}
      {/* Client Representatives Modal */}
      {/* ========================================================================= */}
      {repClient && (
        <div className="modal-overlay" onClick={() => setRepClient(null)}>
          <div className="modal" style={{ maxWidth: '620px' }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontSize: '20px' }}>👥</span>
                <div>
                  <h3 style={{ margin: 0, fontSize: '16px' }}>Client Representatives: {repClient.name}</h3>
                  <p style={{ margin: '2px 0 0', fontSize: '12px', color: 'var(--text-muted)' }}>
                    Representatives and contacts communicated with for work orders
                  </p>
                </div>
              </div>
              <button className="btn btn-ghost btn-icon" onClick={() => setRepClient(null)}>
                ✕
              </button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              {/* Existing Representatives List */}
              <div>
                <h4 style={{ fontSize: '13px', margin: '0 0 8px', color: 'var(--text-secondary)' }}>
                  Current Representatives ({reps.length})
                </h4>
                {loadingReps ? (
                  <div className="loading-spinner"><div className="spinner" /></div>
                ) : reps.length === 0 ? (
                  <div style={{ padding: '14px', background: 'var(--bg-secondary)', borderRadius: 'var(--radius-sm)', color: 'var(--text-muted)', fontSize: '12.5px', textAlign: 'center' }}>
                    No representatives added yet for this client.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '220px', overflowY: 'auto' }}>
                    {reps.map(rep => (
                      <div
                        key={rep.id}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          padding: '8px 12px',
                          background: 'var(--bg-secondary)',
                          border: '1px solid var(--border-secondary)',
                          borderRadius: 'var(--radius-sm)',
                          fontSize: '12.5px',
                        }}
                      >
                        <div>
                          <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                            👤 {rep.name} {rep.title && <span style={{ fontWeight: 400, color: 'var(--text-muted)' }}>· {rep.title}</span>}
                          </div>
                          <div style={{ display: 'flex', gap: '12px', marginTop: '2px', fontSize: '11.5px', color: 'var(--text-secondary)' }}>
                            {rep.phone && <span>📞 {rep.phone}</span>}
                            {rep.email && <span>✉️ {rep.email}</span>}
                          </div>
                          {rep.notes && (
                            <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px', fontStyle: 'italic' }}>
                              💬 {rep.notes}
                            </div>
                          )}
                        </div>
                        <button
                          type="button"
                          className="btn btn-sm btn-ghost"
                          style={{ color: 'var(--error)', padding: '2px 8px' }}
                          onClick={() => handleDeleteRep(rep.id)}
                          title="Delete representative"
                        >
                          🗑️
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Add New Representative Form */}
              <form onSubmit={handleCreateRep} style={{ borderTop: '1px solid var(--border-secondary)', paddingTop: '14px' }}>
                <h4 style={{ fontSize: '13px', margin: '0 0 10px', color: 'var(--text-secondary)' }}>
                  + Add New Representative
                </h4>
                {repError && (
                  <div style={{ padding: '8px 12px', background: 'rgba(239, 68, 68, 0.12)', border: '1px solid rgba(239, 68, 68, 0.35)', borderRadius: 'var(--radius-sm)', color: 'var(--error)', fontSize: '12px', marginBottom: '10px' }}>
                    {repError}
                  </div>
                )}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginBottom: '10px' }}>
                  <div className="form-group" style={{ margin: 0 }}>
                    <label className="form-label" style={{ fontSize: '12px' }}>Name *</label>
                    <input
                      type="text"
                      className="form-input"
                      placeholder="e.g. John Doe"
                      value={repName}
                      onChange={e => setRepName(e.target.value)}
                      required
                    />
                  </div>
                  <div className="form-group" style={{ margin: 0 }}>
                    <label className="form-label" style={{ fontSize: '12px' }}>Title / Role</label>
                    <input
                      type="text"
                      className="form-input"
                      placeholder="e.g. Inspector"
                      value={repTitle}
                      onChange={e => setRepTitle(e.target.value)}
                    />
                  </div>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginBottom: '10px' }}>
                  <div className="form-group" style={{ margin: 0 }}>
                    <label className="form-label" style={{ fontSize: '12px' }}>Phone</label>
                    <input
                      type="text"
                      className="form-input"
                      placeholder="e.g. (555) 000-0000"
                      value={repPhone}
                      onChange={e => setRepPhone(e.target.value)}
                    />
                  </div>
                  <div className="form-group" style={{ margin: 0 }}>
                    <label className="form-label" style={{ fontSize: '12px' }}>Email</label>
                    <input
                      type="email"
                      className="form-input"
                      placeholder="e.g. rep@client.com"
                      value={repEmail}
                      onChange={e => setRepEmail(e.target.value)}
                    />
                  </div>
                </div>
                <div className="form-group" style={{ margin: '0 0 12px' }}>
                  <label className="form-label" style={{ fontSize: '12px' }}>Notes</label>
                  <textarea
                    className="form-input"
                    rows={2}
                    placeholder="Territory, special notes..."
                    value={repNotes}
                    onChange={e => setRepNotes(e.target.value)}
                  />
                </div>
                <button
                  type="submit"
                  className="btn btn-primary btn-sm"
                  disabled={repSubmitting || !repName.trim()}
                >
                  {repSubmitting ? 'Adding...' : 'Add Representative'}
                </button>
              </form>
            </div>
            <div className="modal-footer">
              <button type="button" className="btn btn-secondary" onClick={() => setRepClient(null)}>
                Close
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
