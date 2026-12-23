'use client';

import { useState, useEffect, FormEvent } from 'react';
import { useDepartment } from '@/contexts/DepartmentContext';
import { useAuth, isAdmin } from '@/contexts/AuthContext';
import Link from 'next/link';
import { SortableTh } from '@/components/SortableTh';
import { useTableSort } from '@/lib/tableSort';

type LlcOption = {
  id: number;
  name: string;
  cros?: { id: number; name: string }[];
};

type Permit = {
  id: number;
  permit_no: string;
  project: string;
  type: string;
  llc_id?: number | null;
  llc_name?: string | null;
  status: string;
  authority?: string | null;
  submitted?: string | null;
  target?: string | null;
  notes?: string | null;
  created_at: string;
};

const PERMIT_TYPES = [
  'Building & Structural',
  'MEP (Mechanical, Electrical, Plumbing)',
  'Zoning & Setback Variance',
  'Site Grading & Land Disturbance',
  'Environmental & Stormwater',
  'Occupancy Certificate (CO)'
];

const PERMIT_STATUSES = [
  'Draft',
  'Under Review',
  'Pending Re-submission',
  'Approved',
  'Issued',
  'Rejected'
];

export default function RdPermitsPage() {
  const { currentDepartment } = useDepartment();
  const { user } = useAuth();
  const [permits, setPermits] = useState<Permit[]>([]);
  const [llcs, setLlcs] = useState<LlcOption[]>([]);
  const [selectedFilterLlc, setSelectedFilterLlc] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Add Modal State
  const [showAddModal, setShowAddModal] = useState(false);
  const [addPermitNo, setAddPermitNo] = useState('');
  const [addProject, setAddProject] = useState('');
  const [addType, setAddType] = useState(PERMIT_TYPES[0]);
  const [addLlcId, setAddLlcId] = useState<string>('');
  const [addStatus, setAddStatus] = useState('Under Review');
  const [addAuthority, setAddAuthority] = useState('City Building & Planning Dept');
  const [addSubmitted, setAddSubmitted] = useState(new Date().toISOString().split('T')[0]);
  const [addTarget, setAddTarget] = useState('');
  const [addNotes, setAddNotes] = useState('');
  const [addError, setAddError] = useState('');
  const [addSubmitting, setAddSubmitting] = useState(false);

  // Edit Modal State
  const [editPermit, setEditPermit] = useState<Permit | null>(null);
  const [editPermitNo, setEditPermitNo] = useState('');
  const [editProject, setEditProject] = useState('');
  const [editType, setEditType] = useState('');
  const [editLlcId, setEditLlcId] = useState<string>('');
  const [editStatus, setEditStatus] = useState('');
  const [editAuthority, setEditAuthority] = useState('');
  const [editSubmitted, setEditSubmitted] = useState('');
  const [editTarget, setEditTarget] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editError, setEditError] = useState('');
  const [editSubmitting, setEditSubmitting] = useState(false);

  const isHodOrManager = Boolean(
    user && (user.role === 'SUPER_ADMIN' || user.role === 'HOD' || user.role === 'MANAGER' || user.role === 'BDO_MANAGER')
  );
  const canManage = Boolean(
    user && (isAdmin(user.role) || user.department === 'RESIDENTIAL_DEVELOPMENT' || currentDepartment.short_name === 'RD')
  );

  // LLCs accessible to this user
  const userAllowedLlcs = isHodOrManager
    ? llcs
    : llcs.filter(l => l.cros?.some(c => c.id === user?.id));

  const showToast = (type: 'success' | 'error', message: string) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 3500);
  };

  const permitSort = useTableSort(permits, {
    extractors: {
      permit_no: (p) => p.permit_no,
      project: (p) => p.project,
      llc_name: (p) => p.llc_name || '',
      type: (p) => p.type,
      status: (p) => p.status,
      authority: (p) => p.authority || '',
      submitted_date: (p) => p.submitted,
      target_date: (p) => p.target,
    },
  });

  const fetchPermits = async (llcFilter = selectedFilterLlc) => {
    try {
      setLoading(true);
      const url = llcFilter ? `/api/rd/permits?llc_id=${encodeURIComponent(llcFilter)}` : '/api/rd/permits';
      const res = await fetch(url);
      if (res.ok) {
        const data = await res.json();
        setPermits(data.permits || []);
      } else {
        showToast('error', 'Failed to load permits');
      }
    } catch {
      showToast('error', 'Network error loading permits');
    } finally {
      setLoading(false);
    }
  };

  const fetchLlcs = async () => {
    try {
      const res = await fetch('/api/llcs?department=RESIDENTIAL_DEVELOPMENT');
      if (res.ok) {
        const data = await res.json();
        setLlcs(data.llcs || []);
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    fetchPermits();
    fetchLlcs();
  }, []);

  const handleOpenAdd = () => {
    setAddPermitNo(`PMT-${new Date().getFullYear()}-${Math.floor(100 + Math.random() * 900)}`);
    setAddProject('');
    setAddType(PERMIT_TYPES[0]);
    const allowed = isHodOrManager ? llcs : llcs.filter(l => l.cros?.some(c => c.id === user?.id));
    setAddLlcId(allowed.length > 0 ? String(allowed[0].id) : '');
    setAddStatus('Under Review');
    setAddAuthority('City Building & Planning Dept');
    setAddSubmitted(new Date().toISOString().split('T')[0]);
    setAddTarget('');
    setAddNotes('');
    setAddError('');
    setShowAddModal(true);
  };

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setAddSubmitting(true);
    setAddError('');

    if (!addPermitNo.trim() || !addProject.trim()) {
      setAddError('Permit number and Project name/address are required.');
      setAddSubmitting(false);
      return;
    }

    if (!addLlcId) {
      setAddError('Please select an LLC.');
      setAddSubmitting(false);
      return;
    }

    try {
      const res = await fetch('/api/rd/permits', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          permit_no: addPermitNo.trim(),
          project: addProject.trim(),
          type: addType,
          llc_id: addLlcId ? Number(addLlcId) : null,
          status: addStatus,
          authority: addAuthority.trim(),
          submitted: addSubmitted,
          target: addTarget,
          notes: addNotes.trim(),
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setAddError(data.error || 'Failed to log permit');
        setAddSubmitting(false);
        return;
      }

      showToast('success', `Permit ${addPermitNo} logged successfully.`);
      setShowAddModal(false);
      fetchPermits();
    } catch {
      setAddError('Network error while saving permit.');
    } finally {
      setAddSubmitting(false);
    }
  };

  const handleOpenEdit = (p: Permit) => {
    setEditPermit(p);
    setEditPermitNo(p.permit_no);
    setEditProject(p.project);
    setEditType(p.type);
    setEditLlcId(p.llc_id ? String(p.llc_id) : '');
    setEditStatus(p.status);
    setEditAuthority(p.authority || '');
    setEditSubmitted(p.submitted || '');
    setEditTarget(p.target || '');
    setEditNotes(p.notes || '');
    setEditError('');
  };

  const handleSaveEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editPermit) return;
    setEditSubmitting(true);
    setEditError('');

    try {
      const res = await fetch(`/api/rd/permits/${editPermit.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          permit_no: editPermitNo.trim(),
          project: editProject.trim(),
          type: editType,
          llc_id: editLlcId ? Number(editLlcId) : null,
          status: editStatus,
          authority: editAuthority.trim(),
          submitted: editSubmitted,
          target: editTarget,
          notes: editNotes.trim(),
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setEditError(data.error || 'Failed to update permit');
        setEditSubmitting(false);
        return;
      }

      showToast('success', 'Permit updated successfully.');
      setEditPermit(null);
      fetchPermits();
    } catch {
      setEditError('Network error updating permit.');
    } finally {
      setEditSubmitting(false);
    }
  };

  const handleDelete = async (p: Permit) => {
    if (!confirm(`Are you sure you want to delete permit "${p.permit_no}"?`)) return;

    try {
      const res = await fetch(`/api/rd/permits/${p.id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) {
        showToast('error', data.error || 'Failed to delete permit');
        return;
      }
      showToast('success', data.message || 'Permit deleted');
      fetchPermits();
    } catch {
      showToast('error', 'Network error deleting permit');
    }
  };

  return (
    <div style={{ maxWidth: '1280px', margin: '0 auto', paddingBottom: '40px' }}>
      <div className="page-header">
        <div className="page-header-row">
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{ fontSize: '24px' }}>📑</span>
              <h2>Plans & Municipal Permits</h2>
              <span className="tag" style={{ background: 'rgba(16, 185, 129, 0.15)', color: 'var(--text-emerald)', border: '1px solid rgba(16, 185, 129, 0.3)' }}>
                {currentDepartment.short_name}
              </span>
            </div>
            <p style={{ marginTop: '4px' }}>
              Track architectural drawings, city permit approvals, zoning applications, and inspection sign-offs
            </p>
          </div>
          {canManage && (
            <button className="btn btn-primary" onClick={handleOpenAdd}>
              + Log New Permit
            </button>
          )}
        </div>
      </div>

      <div style={{
        background: 'rgba(16, 185, 129, 0.08)',
        border: '1px solid rgba(16, 185, 129, 0.25)',
        borderRadius: '10px',
        padding: '16px 20px',
        marginBottom: '20px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: '12px'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <span style={{ fontSize: '28px' }}>🏗️</span>
          <div>
            <div style={{ fontWeight: 700, color: 'var(--text-emerald)', fontSize: '15px' }}>
              Residential Development Division Workflow
            </div>
            <div style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>
              Permit tracking and municipal zoning documentation segregated exclusively for Residential Development builds.
            </div>
          </div>
        </div>
        <Link href="/dashboard" className="btn btn-secondary btn-sm">
          ← Back to RD Overview
        </Link>
      </div>

      {/* LLC Filtering Bar */}
      <div style={{
        background: 'var(--bg-secondary)',
        border: '1px solid var(--border-secondary)',
        borderRadius: '10px',
        padding: '14px 18px',
        marginBottom: '20px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: '12px'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <span style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-secondary)' }}>
            🏢 LLC Filter:
          </span>
          <select
            className="form-select"
            style={{ minWidth: '220px', padding: '6px 12px', fontSize: '13px' }}
            value={selectedFilterLlc}
            onChange={e => {
              const val = e.target.value;
              setSelectedFilterLlc(val);
              fetchPermits(val);
            }}
          >
            <option value="">
              {isHodOrManager ? `All Residential LLCs (${llcs.length})` : `All My Assigned LLCs (${userAllowedLlcs.length})`}
            </option>
            {userAllowedLlcs.map(l => (
              <option key={l.id} value={l.id}>{l.name}</option>
            ))}
          </select>

          {selectedFilterLlc && (
            <button
              className="btn btn-secondary btn-sm"
              onClick={() => {
                setSelectedFilterLlc('');
                fetchPermits('');
              }}
            >
              Clear Filter
            </button>
          )}
        </div>

        <div style={{ fontSize: '13px', color: 'var(--text-muted)' }}>
          Showing <strong>{permits.length}</strong> permit{permits.length === 1 ? '' : 's'}
          {selectedFilterLlc && userAllowedLlcs.find(l => String(l.id) === selectedFilterLlc) && (
            <span style={{ marginLeft: '6px' }}>
              for <strong>{userAllowedLlcs.find(l => String(l.id) === selectedFilterLlc)?.name}</strong>
            </span>
          )}
        </div>
      </div>

      {loading ? (
        <div style={{ textAlign: 'center', padding: '60px 0', color: 'var(--text-muted)' }}>
          <div className="spinner" style={{ margin: '0 auto 12px' }} />
          Loading municipal permits...
        </div>
      ) : permits.length === 0 ? (
        <div style={{
          background: 'var(--bg-secondary)',
          border: '1px dashed var(--border-secondary)',
          borderRadius: '12px',
          padding: '48px 24px',
          textAlign: 'center'
        }}>
          <span style={{ fontSize: '42px', display: 'block', marginBottom: '12px' }}>📋</span>
          <h3 style={{ margin: '0 0 8px 0', color: 'var(--text-primary)' }}>No Active Permits Logged</h3>
          <p style={{ color: 'var(--text-muted)', maxWidth: '460px', margin: '0 auto 20px auto', fontSize: '14px' }}>
            There are no city permits, building drawings, or variance applications recorded yet.
            Log a new permit to track approval deadlines.
          </p>
          {canManage && (
            <button className="btn btn-primary" onClick={handleOpenAdd}>
              + Log New Permit
            </button>
          )}
        </div>
      ) : (
        <div className="table-container">
          <table>
            <thead>
              <tr>
                <SortableTh label="Permit No." columnKey="permit_no" sortKey={permitSort.sortKey} sortDirection={permitSort.sortDirection} onSort={permitSort.handleSort} />
                <SortableTh label="Project / Job Site" columnKey="project" sortKey={permitSort.sortKey} sortDirection={permitSort.sortDirection} onSort={permitSort.handleSort} />
                <SortableTh label="LLC" columnKey="llc_name" sortKey={permitSort.sortKey} sortDirection={permitSort.sortDirection} onSort={permitSort.handleSort} />
                <SortableTh label="Permit Type" columnKey="type" sortKey={permitSort.sortKey} sortDirection={permitSort.sortDirection} onSort={permitSort.handleSort} />
                <SortableTh label="Status" columnKey="status" sortKey={permitSort.sortKey} sortDirection={permitSort.sortDirection} onSort={permitSort.handleSort} />
                <SortableTh label="Issuing Authority" columnKey="authority" sortKey={permitSort.sortKey} sortDirection={permitSort.sortDirection} onSort={permitSort.handleSort} />
                <SortableTh label="Submitted" columnKey="submitted_date" sortKey={permitSort.sortKey} sortDirection={permitSort.sortDirection} onSort={permitSort.handleSort} />
                <SortableTh label="Target Approval" columnKey="target_date" sortKey={permitSort.sortKey} sortDirection={permitSort.sortDirection} onSort={permitSort.handleSort} />
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {permitSort.sortedItems.map(p => (
                <tr key={p.id}>
                  <td style={{ fontFamily: 'monospace', fontWeight: 600, color: 'var(--text-emerald)' }}>{p.permit_no}</td>
                  <td style={{ fontWeight: 500, color: 'var(--text-primary)' }}>{p.project}</td>
                  <td>
                    {p.llc_name ? (
                      <span className="tag" style={{ background: 'rgba(59, 130, 246, 0.15)', color: 'var(--text-blue)', border: '1px solid rgba(59, 130, 246, 0.3)' }}>
                        {p.llc_name}
                      </span>
                    ) : (
                      <span style={{ color: 'var(--text-muted)', fontSize: '12px' }}>—</span>
                    )}
                  </td>
                  <td>{p.type}</td>
                  <td>
                    <span className="tag" style={{
                      background: p.status === 'Approved' ? 'rgba(74, 222, 128, 0.15)' :
                                  p.status === 'Rejected' ? 'rgba(239, 68, 68, 0.15)' : 'rgba(245, 158, 11, 0.15)',
                      color: p.status === 'Approved' ? 'var(--text-green-bright)' :
                             p.status === 'Rejected' ? 'var(--text-red)' : 'var(--text-amber)',
                      border: `1px solid ${p.status === 'Approved' ? 'rgba(74, 222, 128, 0.3)' : 'rgba(245, 158, 11, 0.3)'}`
                    }}>
                      {p.status}
                    </span>
                  </td>
                  <td>{p.authority || '—'}</td>
                  <td>{p.submitted || '—'}</td>
                  <td>{p.target || '—'}</td>
                  <td>
                    <div style={{ display: 'flex', gap: '6px' }}>
                      {canManage && (
                        <>
                          <button
                            className="btn btn-sm btn-ghost"
                            onClick={() => handleOpenEdit(p)}
                            title="Edit permit"
                          >
                            ✏️ Edit
                          </button>
                          <button
                            className="btn btn-sm btn-ghost"
                            style={{ color: 'var(--error)' }}
                            onClick={() => handleDelete(p)}
                            title="Delete permit"
                          >
                            🗑️
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* ========================================================================= */}
      {/* LOG PERMIT MODAL */}
      {/* ========================================================================= */}
      {showAddModal && (
        <div className="modal-overlay" onClick={() => setShowAddModal(false)}>
          <div className="modal" style={{ maxWidth: '560px' }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3 style={{ margin: 0 }}>Log New City / Municipal Permit</h3>
                <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                  Record application for Residential Development builds
                </span>
              </div>
              <button className="btn btn-ghost btn-icon" onClick={() => setShowAddModal(false)}>✕</button>
            </div>
            <form onSubmit={handleCreate}>
              <div className="modal-body">
                {addError && (
                  <div style={{
                    padding: '10px 14px',
                    borderRadius: '8px',
                    background: 'rgba(239, 68, 68, 0.15)',
                    border: '1px solid rgba(239, 68, 68, 0.3)',
                    color: 'var(--text-red)',
                    fontSize: '13px',
                    marginBottom: '16px'
                  }}>
                    ⚠️ {addError}
                  </div>
                )}

                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label">Permit Tracking No. *</label>
                    <input
                      type="text"
                      className="form-input"
                      value={addPermitNo}
                      onChange={e => setAddPermitNo(e.target.value)}
                      required
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Permit Classification *</label>
                    <select
                      className="form-select"
                      value={addType}
                      onChange={e => setAddType(e.target.value)}
                    >
                      {PERMIT_TYPES.map(t => (
                        <option key={t} value={t}>{t}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="form-group">
                  <label className="form-label">Project / Development Lot Address *</label>
                  <input
                    type="text"
                    className="form-input"
                    placeholder="e.g. Oakridge Residential Heights - Lot 14"
                    value={addProject}
                    onChange={e => setAddProject(e.target.value)}
                    required
                  />
                </div>

                <div className="form-group">
                  <label className="form-label">Operating LLC *</label>
                  <select
                    className="form-select"
                    value={addLlcId}
                    onChange={e => setAddLlcId(e.target.value)}
                    required
                  >
                    <option value="">Select LLC...</option>
                    {userAllowedLlcs.map(l => (
                      <option key={l.id} value={l.id}>{l.name}</option>
                    ))}
                  </select>
                </div>

                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label">Issuing Municipal Authority</label>
                    <input
                      type="text"
                      className="form-input"
                      value={addAuthority}
                      onChange={e => setAddAuthority(e.target.value)}
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Review Status</label>
                    <select
                      className="form-select"
                      value={addStatus}
                      onChange={e => setAddStatus(e.target.value)}
                    >
                      {PERMIT_STATUSES.map(s => (
                        <option key={s} value={s}>{s}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label">Date Submitted</label>
                    <input
                      type="date"
                      className="form-input"
                      value={addSubmitted}
                      onChange={e => setAddSubmitted(e.target.value)}
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Target Approval Date</label>
                    <input
                      type="date"
                      className="form-input"
                      value={addTarget}
                      onChange={e => setAddTarget(e.target.value)}
                    />
                  </div>
                </div>

                <div className="form-group">
                  <label className="form-label">Notes & Inspection Checkpoints</label>
                  <textarea
                    className="form-input"
                    rows={2}
                    placeholder="City inspector contact, plan revision requirements, engineer sign-off..."
                    value={addNotes}
                    onChange={e => setAddNotes(e.target.value)}
                  />
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={() => setShowAddModal(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={addSubmitting}>
                  {addSubmitting ? 'Saving...' : 'Log Permit'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* EDIT PERMIT MODAL */}
      {/* ========================================================================= */}
      {editPermit && (
        <div className="modal-overlay" onClick={() => setEditPermit(null)}>
          <div className="modal" style={{ maxWidth: '560px' }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3 style={{ margin: 0 }}>Modify Permit: {editPermit.permit_no}</h3>
                <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                  Update status or inspection notes
                </span>
              </div>
              <button className="btn btn-ghost btn-icon" onClick={() => setEditPermit(null)}>✕</button>
            </div>
            <form onSubmit={handleSaveEdit}>
              <div className="modal-body">
                {editError && (
                  <div style={{
                    padding: '10px 14px',
                    borderRadius: '8px',
                    background: 'rgba(239, 68, 68, 0.15)',
                    border: '1px solid rgba(239, 68, 68, 0.3)',
                    color: 'var(--text-red)',
                    fontSize: '13px',
                    marginBottom: '16px'
                  }}>
                    ⚠️ {editError}
                  </div>
                )}

                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label">Permit No. *</label>
                    <input
                      type="text"
                      className="form-input"
                      value={editPermitNo}
                      onChange={e => setEditPermitNo(e.target.value)}
                      required
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Classification *</label>
                    <select
                      className="form-select"
                      value={editType}
                      onChange={e => setEditType(e.target.value)}
                    >
                      {PERMIT_TYPES.map(t => (
                        <option key={t} value={t}>{t}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="form-group">
                  <label className="form-label">Project / Lot Address *</label>
                  <input
                    type="text"
                    className="form-input"
                    value={editProject}
                    onChange={e => setEditProject(e.target.value)}
                    required
                  />
                </div>

                <div className="form-group">
                  <label className="form-label">Operating LLC *</label>
                  <select
                    className="form-select"
                    value={editLlcId}
                    onChange={e => setEditLlcId(e.target.value)}
                    required
                  >
                    <option value="">Select LLC...</option>
                    {userAllowedLlcs.map(l => (
                      <option key={l.id} value={l.id}>{l.name}</option>
                    ))}
                  </select>
                </div>

                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label">Authority</label>
                    <input
                      type="text"
                      className="form-input"
                      value={editAuthority}
                      onChange={e => setEditAuthority(e.target.value)}
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Status</label>
                    <select
                      className="form-select"
                      value={editStatus}
                      onChange={e => setEditStatus(e.target.value)}
                    >
                      {PERMIT_STATUSES.map(s => (
                        <option key={s} value={s}>{s}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label">Date Submitted</label>
                    <input
                      type="date"
                      className="form-input"
                      value={editSubmitted}
                      onChange={e => setEditSubmitted(e.target.value)}
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Target Approval</label>
                    <input
                      type="date"
                      className="form-input"
                      value={editTarget}
                      onChange={e => setEditTarget(e.target.value)}
                    />
                  </div>
                </div>

                <div className="form-group">
                  <label className="form-label">Notes</label>
                  <textarea
                    className="form-input"
                    rows={2}
                    value={editNotes}
                    onChange={e => setEditNotes(e.target.value)}
                  />
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={() => setEditPermit(null)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={editSubmitting}>
                  {editSubmitting ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Toast Notification */}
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
