'use client';

import { useState, useEffect, FormEvent } from 'react';
import { useDepartment } from '@/contexts/DepartmentContext';
import { useAuth, isAdmin } from '@/contexts/AuthContext';
import Link from 'next/link';
import { SortableTh } from '@/components/SortableTh';
import { useTableSort } from '@/lib/tableSort';

type Contractor = {
  id: number;
  name: string;
  trade: string;
  llc_id?: number | null;
  llc_name?: string | null;
  lead_contact?: string | null;
  phone?: string | null;
  email?: string | null;
  payment_method?: string | null;
  payment_details?: string | null;
  active_sites: number;
  rating: number;
  insurance_status: string;
  notes?: string | null;
  created_at: string;
};

type LLC = {
  id: number;
  name: string;
  department: string;
  team_id?: number | null;
  team_name?: string | null;
  cros?: Array<{ id: number; name: string; email: string }>;
};

const COMMON_TRADES = [
  'Excavation & Concrete',
  'Rough Carpentry & Framing',
  'HVAC, Electrical & Plumbing',
  'Roofing & Siding',
  'Drywall, Tape & Finish',
  'Tile & Flooring',
  'Paint & Trim',
  'Cabinetry & Millwork',
  'Landscaping & Grading',
  'General Remodeling',
  'Residential Field Crew',
  'Cleanout & Trashout Crew',
  'Punchout & Finish Crew'
];

export default function RdContractorsPage() {
  const { currentDepartment } = useDepartment();
  const { user } = useAuth();
  const [contractors, setContractors] = useState<Contractor[]>([]);
  const [llcs, setLlcs] = useState<LLC[]>([]);
  const [selectedFilterLlc, setSelectedFilterLlc] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // View Details Modal State
  const [viewingContractor, setViewingContractor] = useState<Contractor | null>(null);

  // Add Modal State
  const [showAddModal, setShowAddModal] = useState(false);
  const [addName, setAddName] = useState('');
  const [addTrade, setAddTrade] = useState(COMMON_TRADES[0]);
  const [customTrade, setCustomTrade] = useState('');
  const [addLlcId, setAddLlcId] = useState<string>('');
  const [addLead, setAddLead] = useState('');
  const [addPhone, setAddPhone] = useState('');
  const [addEmail, setAddEmail] = useState('');
  const [addPaymentMethod, setAddPaymentMethod] = useState('Zelle');
  const [addPaymentDetails, setAddPaymentDetails] = useState('');
  const [addSites, setAddSites] = useState(0);
  const [addRating, setAddRating] = useState(5.0);
  const [addInsurance, setAddInsurance] = useState('Verified');
  const [addNotes, setAddNotes] = useState('');
  const [addError, setAddError] = useState('');
  const [addSubmitting, setAddSubmitting] = useState(false);

  // Edit Modal State
  const [editContractor, setEditContractor] = useState<Contractor | null>(null);
  const [editName, setEditName] = useState('');
  const [editTrade, setEditTrade] = useState('');
  const [editLlcId, setEditLlcId] = useState<string>('');
  const [editLead, setEditLead] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editPaymentMethod, setEditPaymentMethod] = useState('Zelle');
  const [editPaymentDetails, setEditPaymentDetails] = useState('');
  const [editSites, setEditSites] = useState(0);
  const [editRating, setEditRating] = useState(5.0);
  const [editInsurance, setEditInsurance] = useState('Verified');
  const [editNotes, setEditNotes] = useState('');
  const [editError, setEditError] = useState('');
  const [editSubmitting, setEditSubmitting] = useState(false);

  // Dispatch Action Modal State
  const [dispatchContractor, setDispatchContractor] = useState<Contractor | null>(null);
  const [dispatchSite, setDispatchSite] = useState('');
  const [dispatchNotes, setDispatchNotes] = useState('');
  const [dispatchSubmitting, setDispatchSubmitting] = useState(false);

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

  const contractorSort = useTableSort(contractors, {
    extractors: {
      name: (c) => c.name,
      llc_name: (c) => c.llc_name || '',
      trade: (c) => c.trade,
      payment_method: (c) => c.payment_method || 'Zelle',
      lead_contact: (c) => c.lead_contact || '',
      phone: (c) => c.phone || '',
      active_sites: (c) => Number(c.active_sites) || 0,
      rating: (c) => Number(c.rating) || 0,
      insurance_status: (c) => c.insurance_status || '',
    },
  });

  const fetchContractors = async (llcFilter = selectedFilterLlc) => {
    try {
      setLoading(true);
      const url = llcFilter ? `/api/rd/contractors?llc_id=${encodeURIComponent(llcFilter)}` : '/api/rd/contractors';
      const res = await fetch(url);
      if (res.ok) {
        const data = await res.json();
        setContractors(data.contractors || []);
      } else {
        showToast('error', 'Failed to load contractors');
      }
    } catch {
      showToast('error', 'Network error loading contractors');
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
    fetchContractors();
    fetchLlcs();
  }, []);

  const handleOpenAdd = () => {
    setAddName('');
    setAddTrade(COMMON_TRADES[0]);
    setCustomTrade('');
    const allowed = isHodOrManager ? llcs : llcs.filter(l => l.cros?.some(c => c.id === user?.id));
    setAddLlcId(allowed.length > 0 ? String(allowed[0].id) : '');
    setAddLead('');
    setAddPhone('');
    setAddEmail('');
    setAddSites(0);
    setAddRating(5.0);
    setAddInsurance('Verified');
    setAddNotes('');
    setAddError('');
    setShowAddModal(true);
  };

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setAddSubmitting(true);
    setAddError('');

    const resolvedTrade = addTrade === 'Other' ? customTrade.trim() : addTrade;
    if (!addName.trim()) {
      setAddError('Contractor company name is required.');
      setAddSubmitting(false);
      return;
    }
    if (!resolvedTrade) {
      setAddError('Primary trade specialization is required.');
      setAddSubmitting(false);
      return;
    }
    if (!addLlcId) {
      setAddError('Associated LLC is required. Contractors & Crews must belong to an LLC.');
      setAddSubmitting(false);
      return;
    }

    try {
      const res = await fetch('/api/rd/contractors', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: addName.trim(),
          trade: resolvedTrade,
          llc_id: Number(addLlcId),
          lead_contact: addLead.trim(),
          phone: addPhone.trim(),
          email: addEmail.trim(),
          payment_method: addPaymentMethod,
          payment_details: addPaymentDetails.trim(),
          active_sites: addSites,
          rating: addRating,
          insurance_status: addInsurance,
          notes: addNotes.trim(),
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setAddError(data.error || 'Failed to onboard contractor.');
        setAddSubmitting(false);
        return;
      }

      showToast('success', `Contractor "${addName.trim()}" onboarded successfully.`);
      setShowAddModal(false);
      fetchContractors(selectedFilterLlc);
    } catch {
      setAddError('An unexpected server error occurred.');
    } finally {
      setAddSubmitting(false);
    }
  };

  const handleOpenEdit = (c: Contractor) => {
    setEditContractor(c);
    setEditName(c.name);
    setEditTrade(c.trade);
    setEditLlcId(c.llc_id ? String(c.llc_id) : '');
    setEditLead(c.lead_contact || '');
    setEditPhone(c.phone || '');
    setEditEmail(c.email || '');
    setEditPaymentMethod(c.payment_method || 'Zelle');
    setEditPaymentDetails(c.payment_details || '');
    setEditSites(c.active_sites || 0);
    setEditRating(c.rating || 5.0);
    setEditInsurance(c.insurance_status || 'Verified');
    setEditNotes(c.notes || '');
    setEditError('');
  };

  const handleSaveEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editContractor) return;
    setEditSubmitting(true);
    setEditError('');

    if (!editLlcId) {
      setEditError('Associated LLC is required.');
      setEditSubmitting(false);
      return;
    }

    try {
      const res = await fetch(`/api/rd/contractors/${editContractor.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: editName.trim(),
          trade: editTrade.trim(),
          llc_id: Number(editLlcId),
          lead_contact: editLead.trim(),
          phone: editPhone.trim(),
          email: editEmail.trim(),
          payment_method: editPaymentMethod,
          payment_details: editPaymentDetails.trim(),
          active_sites: editSites,
          rating: editRating,
          insurance_status: editInsurance,
          notes: editNotes.trim(),
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setEditError(data.error || 'Failed to update contractor.');
        setEditSubmitting(false);
        return;
      }

      showToast('success', 'Contractor updated successfully.');
      setEditContractor(null);
      fetchContractors(selectedFilterLlc);
    } catch {
      setEditError('An unexpected error occurred while updating.');
    } finally {
      setEditSubmitting(false);
    }
  };

  const handleDelete = async (c: Contractor) => {
    if (!confirm(`Are you sure you want to remove contractor "${c.name}" from Residential Development?`)) {
      return;
    }

    try {
      const res = await fetch(`/api/rd/contractors/${c.id}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok) {
        showToast('error', data.error || 'Failed to remove contractor');
        return;
      }
      showToast('success', data.message || 'Contractor removed');
      fetchContractors(selectedFilterLlc);
    } catch {
      showToast('error', 'Network error deleting contractor');
    }
  };

  const handleDispatch = async (e: FormEvent) => {
    e.preventDefault();
    if (!dispatchContractor) return;
    setDispatchSubmitting(true);

    try {
      const newSites = (dispatchContractor.active_sites || 0) + 1;
      await fetch(`/api/rd/contractors/${dispatchContractor.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          active_sites: newSites,
          notes: dispatchNotes ? `${dispatchContractor.notes || ''}\n[Dispatched to ${dispatchSite}: ${dispatchNotes}]`.trim() : dispatchContractor.notes,
        }),
      });

      showToast('success', `Crew dispatched for ${dispatchContractor.name} to "${dispatchSite || 'Designated Job Site'}".`);
      setDispatchContractor(null);
      setDispatchSite('');
      setDispatchNotes('');
      fetchContractors(selectedFilterLlc);
    } catch {
      showToast('error', 'Failed to dispatch crew');
    } finally {
      setDispatchSubmitting(false);
    }
  };

  return (
    <div style={{ maxWidth: '1280px', margin: '0 auto', paddingBottom: '40px' }}>
      <div className="page-header">
        <div className="page-header-row">
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{ fontSize: '24px' }}>👷</span>
              <h2>Contractors & Residential Crews</h2>
              <span className="tag" style={{ background: 'rgba(16, 185, 129, 0.15)', color: 'var(--text-emerald)', border: '1px solid rgba(16, 185, 129, 0.3)' }}>
                {currentDepartment.short_name}
              </span>
            </div>
            <p style={{ marginTop: '4px' }}>
              Subcontractor roster, LLC affiliation, trade allocation, and insurance compliance
            </p>
          </div>
          {canManage && (
            <button className="btn btn-primary" onClick={handleOpenAdd}>
              + Add Contractor / Crew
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
          <span style={{ fontSize: '28px' }}>🔨</span>
          <div>
            <div style={{ fontWeight: 700, color: 'var(--text-emerald)', fontSize: '15px' }}>
              Residential Development Contractor & Crew Network
            </div>
            <div style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>
              Contractors and crews are organized by LLC. Only team members of an LLC can view and manage their LLC&apos;s contractors, while HOD and Managers retain department-wide visibility.
            </div>
          </div>
        </div>
        <Link href="/dashboard" className="btn btn-secondary btn-sm">
          ← Back to RD Overview
        </Link>
      </div>

      {/* Filter and Overview Bar */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: '12px',
        marginBottom: '16px',
        padding: '12px 16px',
        background: 'var(--bg-card)',
        borderRadius: '8px',
        border: '1px solid var(--border-color)'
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
              fetchContractors(val);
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
                fetchContractors('');
              }}
            >
              Clear Filter
            </button>
          )}
        </div>

        <div style={{ fontSize: '13px', color: 'var(--text-muted)' }}>
          Showing <strong>{contractors.length}</strong> contractor{contractors.length === 1 ? '' : 's'} / crew{contractors.length === 1 ? '' : 's'}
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
          Loading active contractors and crews...
        </div>
      ) : contractors.length === 0 ? (
        <div style={{
          background: 'var(--bg-secondary)',
          border: '1px dashed var(--border-secondary)',
          borderRadius: '12px',
          padding: '48px 24px',
          textAlign: 'center'
        }}>
          <span style={{ fontSize: '42px', display: 'block', marginBottom: '12px' }}>🏗️</span>
          <h3 style={{ margin: '0 0 8px 0', color: 'var(--text-primary)' }}>
            {selectedFilterLlc ? 'No Contractors Found For This LLC' : 'No Contractors or Crews Available'}
          </h3>
          <p style={{ color: 'var(--text-muted)', maxWidth: '480px', margin: '0 auto 20px auto', fontSize: '14px' }}>
            {selectedFilterLlc
              ? 'There are currently no trade subcontractors or field crews onboarded under this selected LLC.'
              : isHodOrManager
                ? 'There are currently no trade subcontractors or residential crews registered in Residential Development. Onboard your first contractor or crew to begin scheduling work orders.'
                : 'You do not have any contractors or crews visible for your assigned LLC(s), or your LLC has not yet onboarded any.'
            }
          </p>
          {canManage && (
            <button className="btn btn-primary" onClick={handleOpenAdd}>
              + Add Contractor / Crew
            </button>
          )}
        </div>
      ) : (
        <div className="table-container">
          <table>
            <thead>
              <tr>
                <SortableTh label="Contractor / Residential Crew" columnKey="name" sortKey={contractorSort.sortKey} sortDirection={contractorSort.sortDirection} onSort={contractorSort.handleSort} />
                <SortableTh label="Associated LLC" columnKey="llc_name" sortKey={contractorSort.sortKey} sortDirection={contractorSort.sortDirection} onSort={contractorSort.handleSort} />
                <SortableTh label="Primary Trade" columnKey="trade" sortKey={contractorSort.sortKey} sortDirection={contractorSort.sortDirection} onSort={contractorSort.handleSort} />
                <SortableTh label="Payment Method" columnKey="payment_method" sortKey={contractorSort.sortKey} sortDirection={contractorSort.sortDirection} onSort={contractorSort.handleSort} />
                <SortableTh label="Lead Contact" columnKey="lead_contact" sortKey={contractorSort.sortKey} sortDirection={contractorSort.sortDirection} onSort={contractorSort.handleSort} />
                <SortableTh label="Phone" columnKey="phone" sortKey={contractorSort.sortKey} sortDirection={contractorSort.sortDirection} onSort={contractorSort.handleSort} />
                <SortableTh label="Active Job Sites" columnKey="active_sites" sortKey={contractorSort.sortKey} sortDirection={contractorSort.sortDirection} onSort={contractorSort.handleSort} />
                <SortableTh label="Rating" columnKey="rating" sortKey={contractorSort.sortKey} sortDirection={contractorSort.sortDirection} onSort={contractorSort.handleSort} />
                <SortableTh label="COI & Insurance" columnKey="insurance_status" sortKey={contractorSort.sortKey} sortDirection={contractorSort.sortDirection} onSort={contractorSort.handleSort} />
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {contractorSort.sortedItems.map(c => (
                <tr key={c.id}>
                  <td style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                    <div
                      style={{ cursor: 'pointer', color: 'var(--text-primary)' }}
                      onClick={() => setViewingContractor(c)}
                      title="Click to view full contractor detail"
                    >
                      {c.name}
                    </div>
                    {c.email && (
                      <div style={{ fontSize: '12px', color: 'var(--text-muted)', fontWeight: 400 }}>{c.email}</div>
                    )}
                  </td>
                  <td>
                    <span className="tag" style={{
                      background: 'rgba(59, 130, 246, 0.12)',
                      color: 'var(--text-blue)',
                      border: '1px solid rgba(59, 130, 246, 0.25)',
                      fontWeight: 600,
                      fontSize: '11px'
                    }}>
                      🏢 {c.llc_name || 'Unassigned'}
                    </span>
                  </td>
                  <td style={{ color: 'var(--text-emerald)', fontWeight: 500 }}>{c.trade}</td>
                  <td>
                    <span style={{ fontWeight: 600, color: 'var(--text-sky)', fontSize: '12px' }}>
                      💳 {c.payment_method || 'Zelle'}
                    </span>
                    {c.payment_details && (
                      <div style={{ fontSize: '11px', color: 'var(--text-tertiary)', marginTop: '2px' }}>
                        {c.payment_details}
                      </div>
                    )}
                  </td>
                  <td>{c.lead_contact || '—'}</td>
                  <td>{c.phone || '—'}</td>
                  <td>
                    <span className="tag" style={{ background: 'var(--tint-badge-bg)', color: 'var(--text-primary)' }}>
                      📍 {c.active_sites} Sites
                    </span>
                  </td>
                  <td style={{ color: 'var(--text-amber)', fontWeight: 600 }}>⭐ {Number(c.rating).toFixed(1)} / 5.0</td>
                  <td>
                    <span style={{
                      color: c.insurance_status.toLowerCase().includes('verified') ? 'var(--text-green-bright)' : 'var(--text-amber)',
                      fontSize: '12px',
                      fontWeight: 600
                    }}>
                      🛡️ {c.insurance_status}
                    </span>
                  </td>
                  <td>
                    <div style={{ display: 'flex', gap: '6px' }}>
                      <button
                        className="btn btn-sm btn-ghost"
                        onClick={() => setViewingContractor(c)}
                        title="View contractor detail"
                      >
                        👁️ Detail
                      </button>
                      <button
                        className="btn btn-sm btn-ghost"
                        onClick={() => {
                          setDispatchContractor(c);
                          setDispatchSite('');
                          setDispatchNotes('');
                        }}
                        title={`Dispatch crew for ${c.name}`}
                      >
                        📅 Dispatch
                      </button>
                      {canManage && (
                        <>
                          <button
                            className="btn btn-sm btn-ghost"
                            onClick={() => handleOpenEdit(c)}
                            title="Edit contractor details"
                          >
                            ✏️
                          </button>
                          <button
                            className="btn btn-sm btn-ghost"
                            style={{ color: 'var(--error)' }}
                            onClick={() => handleDelete(c)}
                            title="Remove contractor"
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
      {/* VIEW CONTRACTOR DETAIL MODAL */}
      {/* ========================================================================= */}
      {viewingContractor && (
        <div className="modal-overlay" onClick={() => setViewingContractor(null)}>
          <div className="modal" style={{ maxWidth: '580px' }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span style={{ fontSize: '20px' }}>👷</span>
                  <h3 style={{ margin: 0 }}>{viewingContractor.name}</h3>
                </div>
                <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                  Contractor & Residential Crew Specification Details
                </span>
              </div>
              <button className="btn btn-ghost btn-icon" onClick={() => setViewingContractor(null)}>✕</button>
            </div>
            <div className="modal-body">
              <div style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: '12px',
                marginBottom: '16px',
                padding: '14px',
                background: 'var(--bg-secondary)',
                borderRadius: '8px',
                border: '1px solid var(--border-color)'
              }}>
                <div>
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>Associated LLC</div>
                  <div style={{ fontSize: '14px', fontWeight: 600, color: 'var(--text-blue)', marginTop: '2px' }}>
                    🏢 {viewingContractor.llc_name || 'Unassigned'}
                  </div>
                </div>
                <div>
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>Primary Trade</div>
                  <div style={{ fontSize: '14px', fontWeight: 600, color: 'var(--text-emerald)', marginTop: '2px' }}>
                    🔨 {viewingContractor.trade}
                  </div>
                </div>
                <div>
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>Lead Foreman / Contact</div>
                  <div style={{ fontSize: '13px', color: 'var(--text-primary)', marginTop: '2px' }}>
                    {viewingContractor.lead_contact || 'Unspecified'}
                  </div>
                </div>
                <div>
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>Phone</div>
                  <div style={{ fontSize: '13px', color: 'var(--text-primary)', marginTop: '2px' }}>
                    {viewingContractor.phone ? <a href={`tel:${viewingContractor.phone}`} style={{ color: 'var(--primary)' }}>{viewingContractor.phone}</a> : '—'}
                  </div>
                </div>
                <div>
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>Email</div>
                  <div style={{ fontSize: '13px', color: 'var(--text-primary)', marginTop: '2px' }}>
                    {viewingContractor.email ? <a href={`mailto:${viewingContractor.email}`} style={{ color: 'var(--primary)' }}>{viewingContractor.email}</a> : '—'}
                  </div>
                </div>
                <div>
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>Insurance & COI Status</div>
                  <div style={{ fontSize: '13px', fontWeight: 600, color: viewingContractor.insurance_status.toLowerCase().includes('verified') ? 'var(--text-green-bright)' : 'var(--text-amber)', marginTop: '2px' }}>
                    🛡️ {viewingContractor.insurance_status}
                  </div>
                </div>
                <div>
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>Active Job Sites</div>
                  <div style={{ fontSize: '13px', color: 'var(--text-primary)', marginTop: '2px' }}>
                    📍 {viewingContractor.active_sites} Active Sites
                  </div>
                </div>
                <div>
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>Performance Rating</div>
                  <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-amber)', marginTop: '2px' }}>
                    ⭐ {Number(viewingContractor.rating).toFixed(1)} / 5.0
                  </div>
                </div>
                <div>
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>Payment Method</div>
                  <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-sky)', marginTop: '2px' }}>
                    💳 {viewingContractor.payment_method || 'Zelle'}
                  </div>
                </div>
                <div style={{ gridColumn: 'span 2' }}>
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>Payment Account / Details</div>
                  <div style={{ fontSize: '13px', color: 'var(--text-primary)', marginTop: '2px' }}>
                    {viewingContractor.payment_details || '—'}
                  </div>
                </div>
              </div>

              <div>
                <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '4px' }}>
                  Notes & Equipment Specifications
                </div>
                <div style={{
                  padding: '12px',
                  borderRadius: '6px',
                  background: 'var(--bg-input)',
                  border: '1px solid var(--border-color)',
                  fontSize: '13px',
                  color: viewingContractor.notes ? 'var(--text-primary)' : 'var(--text-muted)',
                  whiteSpace: 'pre-wrap',
                  minHeight: '60px'
                }}>
                  {viewingContractor.notes || 'No specialized notes or equipment specifications logged.'}
                </div>
              </div>
            </div>
            <div className="modal-footer" style={{ justifyContent: 'space-between' }}>
              <div>
                {canManage && (
                  <button
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      const c = viewingContractor;
                      setViewingContractor(null);
                      handleOpenEdit(c);
                    }}
                  >
                    ✏️ Edit Contractor
                  </button>
                )}
              </div>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button
                  className="btn btn-primary btn-sm"
                  onClick={() => {
                    const c = viewingContractor;
                    setViewingContractor(null);
                    setDispatchContractor(c);
                    setDispatchSite('');
                    setDispatchNotes('');
                  }}
                >
                  📅 Dispatch Crew
                </button>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setViewingContractor(null)}>
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* ONBOARD CONTRACTOR MODAL */}
      {/* ========================================================================= */}
      {showAddModal && (
        <div className="modal-overlay" onClick={() => setShowAddModal(false)}>
          <div className="modal" style={{ maxWidth: '580px' }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3 style={{ margin: 0 }}>Onboard Contractor / Residential Crew</h3>
                <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                  Register trade contractor or residential field crew under a Residential LLC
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

                {userAllowedLlcs.length === 0 && !isHodOrManager && (
                  <div style={{
                    padding: '12px 14px',
                    borderRadius: '8px',
                    background: 'rgba(245, 158, 11, 0.15)',
                    border: '1px solid rgba(245, 158, 11, 0.35)',
                    color: 'var(--text-amber-bright)',
                    fontSize: '13px',
                    marginBottom: '16px'
                  }}>
                    ⚠️ You are not assigned to any LLC in Residential Development. Only team members of an LLC can onboard contractors/crews. Please contact your HOD or Manager to be assigned to an LLC.
                  </div>
                )}

                {/* Associated LLC Selection */}
                <div className="form-group">
                  <label className="form-label">Associated LLC *</label>
                  <select
                    className="form-select"
                    value={addLlcId}
                    onChange={e => setAddLlcId(e.target.value)}
                    required
                  >
                    <option value="">-- Select LLC --</option>
                    {userAllowedLlcs.map(l => (
                      <option key={l.id} value={l.id}>{l.name}</option>
                    ))}
                  </select>
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px' }}>
                    {isHodOrManager
                      ? 'As HOD / Manager, you have permission to onboard contractors and crews for any LLC in Residential Development.'
                      : 'Contractors and crews are tied to your assigned LLC. Only members of this LLC can view and dispatch them.'}
                  </div>
                </div>

                <div className="form-group">
                  <label className="form-label">Contractor Company or Crew Name *</label>
                  <input
                    type="text"
                    className="form-input"
                    placeholder="e.g. Apex Foundation Specialists or Southside Framing Crew"
                    value={addName}
                    onChange={e => setAddName(e.target.value)}
                    required
                    autoFocus
                  />
                </div>

                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label">Primary Trade Specialization *</label>
                    <select
                      className="form-select"
                      value={addTrade}
                      onChange={e => setAddTrade(e.target.value)}
                    >
                      {COMMON_TRADES.map(t => (
                        <option key={t} value={t}>{t}</option>
                      ))}
                      <option value="Other">Other (Custom Trade...)</option>
                    </select>
                  </div>

                  {addTrade === 'Other' && (
                    <div className="form-group">
                      <label className="form-label">Custom Trade Name *</label>
                      <input
                        type="text"
                        className="form-input"
                        placeholder="e.g. Solar & Geothermal"
                        value={customTrade}
                        onChange={e => setCustomTrade(e.target.value)}
                        required
                      />
                    </div>
                  )}
                </div>

                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label">Lead Foreman / Contact</label>
                    <input
                      type="text"
                      className="form-input"
                      placeholder="e.g. Marcus Brody"
                      value={addLead}
                      onChange={e => setAddLead(e.target.value)}
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Phone Number</label>
                    <input
                      type="tel"
                      className="form-input"
                      placeholder="(555) 234-5678"
                      value={addPhone}
                      onChange={e => setAddPhone(e.target.value)}
                    />
                  </div>
                </div>

                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label">Email Address</label>
                    <input
                      type="email"
                      className="form-input"
                      placeholder="contact@apextrades.com"
                      value={addEmail}
                      onChange={e => setAddEmail(e.target.value)}
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">COI & Insurance Status</label>
                    <select
                      className="form-select"
                      value={addInsurance}
                      onChange={e => setAddInsurance(e.target.value)}
                    >
                      <option value="Verified">Verified (Active Policy)</option>
                      <option value="Verified (Exp 2027)">Verified (Exp 2027)</option>
                      <option value="Verified (Exp 2026)">Verified (Exp 2026)</option>
                      <option value="Under Review">Under Review</option>
                      <option value="Pending COI">Pending COI Submission</option>
                    </select>
                  </div>
                </div>

                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label">Preferred Payment Method</label>
                    <select
                      className="form-select"
                      value={addPaymentMethod}
                      onChange={e => setAddPaymentMethod(e.target.value)}
                    >
                      <option value="Zelle">Zelle</option>
                      <option value="Check">Check</option>
                      <option value="ACH / Direct Deposit">ACH / Direct Deposit</option>
                      <option value="Wire Transfer">Wire Transfer</option>
                      <option value="CashApp / Venmo">CashApp / Venmo</option>
                      <option value="Cash">Cash</option>
                    </select>
                  </div>
                  <div className="form-group">
                    <label className="form-label">Payment Account Details</label>
                    <input
                      type="text"
                      className="form-input"
                      placeholder="e.g. Zelle: billing@contractor.com / (555) 234-5678"
                      value={addPaymentDetails}
                      onChange={e => setAddPaymentDetails(e.target.value)}
                    />
                  </div>
                </div>

                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label">Initial Active Sites</label>
                    <input
                      type="number"
                      min="0"
                      className="form-input"
                      value={addSites}
                      onChange={e => setAddSites(Number(e.target.value))}
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Initial Rating (1 - 5)</label>
                    <input
                      type="number"
                      step="0.1"
                      min="1.0"
                      max="5.0"
                      className="form-input"
                      value={addRating}
                      onChange={e => setAddRating(Number(e.target.value))}
                    />
                  </div>
                </div>

                <div className="form-group">
                  <label className="form-label">Notes & Equipment Specs</label>
                  <textarea
                    className="form-input"
                    rows={2}
                    placeholder="Licensed crew size, specialized equipment, supplier agreements..."
                    value={addNotes}
                    onChange={e => setAddNotes(e.target.value)}
                  />
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={() => setShowAddModal(false)}>
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={addSubmitting || (!isHodOrManager && userAllowedLlcs.length === 0)}
                >
                  {addSubmitting ? 'Onboarding...' : 'Add Contractor / Crew'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* EDIT CONTRACTOR MODAL */}
      {/* ========================================================================= */}
      {editContractor && (
        <div className="modal-overlay" onClick={() => setEditContractor(null)}>
          <div className="modal" style={{ maxWidth: '580px' }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3 style={{ margin: 0 }}>Edit Contractor: {editContractor.name}</h3>
                <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                  Update contact information, trade scope, LLC affiliation, or compliance rating
                </span>
              </div>
              <button className="btn btn-ghost btn-icon" onClick={() => setEditContractor(null)}>✕</button>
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

                <div className="form-group">
                  <label className="form-label">Associated LLC *</label>
                  <select
                    className="form-select"
                    value={editLlcId}
                    onChange={e => setEditLlcId(e.target.value)}
                    required
                  >
                    <option value="">-- Select LLC --</option>
                    {userAllowedLlcs.map(l => (
                      <option key={l.id} value={l.id}>{l.name}</option>
                    ))}
                  </select>
                </div>

                <div className="form-group">
                  <label className="form-label">Company Name *</label>
                  <input
                    type="text"
                    className="form-input"
                    value={editName}
                    onChange={e => setEditName(e.target.value)}
                    required
                  />
                </div>

                <div className="form-group">
                  <label className="form-label">Primary Trade *</label>
                  <input
                    type="text"
                    className="form-input"
                    value={editTrade}
                    onChange={e => setEditTrade(e.target.value)}
                    required
                  />
                </div>

                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label">Lead Contact</label>
                    <input
                      type="text"
                      className="form-input"
                      value={editLead}
                      onChange={e => setEditLead(e.target.value)}
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Phone</label>
                    <input
                      type="tel"
                      className="form-input"
                      value={editPhone}
                      onChange={e => setEditPhone(e.target.value)}
                    />
                  </div>
                </div>

                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label">Email Address</label>
                    <input
                      type="email"
                      className="form-input"
                      value={editEmail}
                      onChange={e => setEditEmail(e.target.value)}
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Insurance Status</label>
                    <input
                      type="text"
                      className="form-input"
                      value={editInsurance}
                      onChange={e => setEditInsurance(e.target.value)}
                    />
                  </div>
                </div>

                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label">Preferred Payment Method</label>
                    <select
                      className="form-select"
                      value={editPaymentMethod}
                      onChange={e => setEditPaymentMethod(e.target.value)}
                    >
                      <option value="Zelle">Zelle</option>
                      <option value="Check">Check</option>
                      <option value="ACH / Direct Deposit">ACH / Direct Deposit</option>
                      <option value="Wire Transfer">Wire Transfer</option>
                      <option value="CashApp / Venmo">CashApp / Venmo</option>
                      <option value="Cash">Cash</option>
                    </select>
                  </div>
                  <div className="form-group">
                    <label className="form-label">Payment Account Details</label>
                    <input
                      type="text"
                      className="form-input"
                      placeholder="e.g. Zelle: billing@contractor.com / (555) 234-5678"
                      value={editPaymentDetails}
                      onChange={e => setEditPaymentDetails(e.target.value)}
                    />
                  </div>
                </div>

                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label">Active Sites</label>
                    <input
                      type="number"
                      min="0"
                      className="form-input"
                      value={editSites}
                      onChange={e => setEditSites(Number(e.target.value))}
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Rating (1 - 5)</label>
                    <input
                      type="number"
                      step="0.1"
                      min="1.0"
                      max="5.0"
                      className="form-input"
                      value={editRating}
                      onChange={e => setEditRating(Number(e.target.value))}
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
                <button type="button" className="btn btn-secondary" onClick={() => setEditContractor(null)}>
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

      {/* ========================================================================= */}
      {/* DISPATCH CREW MODAL */}
      {/* ========================================================================= */}
      {dispatchContractor && (
        <div className="modal-overlay" onClick={() => setDispatchContractor(null)}>
          <div className="modal" style={{ maxWidth: '500px' }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3 style={{ margin: 0 }}>Dispatch Crew: {dispatchContractor.name}</h3>
                <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                  Assign trade team to residential development site
                </span>
              </div>
              <button className="btn btn-ghost btn-icon" onClick={() => setDispatchContractor(null)}>✕</button>
            </div>
            <form onSubmit={handleDispatch}>
              <div className="modal-body">
                <div style={{
                  padding: '12px 16px',
                  borderRadius: '8px',
                  background: 'rgba(16, 185, 129, 0.1)',
                  border: '1px solid rgba(16, 185, 129, 0.25)',
                  marginBottom: '16px',
                  fontSize: '13px'
                }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div style={{ fontWeight: 600, color: 'var(--text-emerald)' }}>{dispatchContractor.trade}</div>
                    <span className="tag" style={{ background: 'rgba(59, 130, 246, 0.15)', color: 'var(--text-blue)', fontSize: '11px', fontWeight: 600 }}>
                      🏢 {dispatchContractor.llc_name || 'Unassigned'}
                    </span>
                  </div>
                  <div style={{ color: 'var(--text-secondary)', marginTop: '4px' }}>
                    Lead: {dispatchContractor.lead_contact || 'Unspecified'} • {dispatchContractor.phone || 'No phone'}
                  </div>
                </div>

                <div className="form-group">
                  <label className="form-label">Destination Job Site / Address *</label>
                  <input
                    type="text"
                    className="form-input"
                    placeholder="e.g. Lot 24, Oakwood Manor Subdivision"
                    value={dispatchSite}
                    onChange={e => setDispatchSite(e.target.value)}
                    required
                    autoFocus
                  />
                </div>

                <div className="form-group">
                  <label className="form-label">Dispatch Work Scope / Instructions</label>
                  <textarea
                    className="form-input"
                    rows={3}
                    placeholder="Framing inspection prep, material delivery coordinates, gate code..."
                    value={dispatchNotes}
                    onChange={e => setDispatchNotes(e.target.value)}
                  />
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={() => setDispatchContractor(null)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={dispatchSubmitting}>
                  {dispatchSubmitting ? 'Dispatching...' : 'Confirm Dispatch'}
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
