'use client';

import { useState, useEffect, useRef, useCallback, FormEvent } from 'react';
import dynamic from 'next/dynamic';
import { useDepartment } from '@/contexts/DepartmentContext';
import { useAuth, isAdmin, isHod } from '@/contexts/AuthContext';
import Link from 'next/link';
import { formatUtcMinus5DateTime } from '@/lib/timezone';
import { SortableTh } from '@/components/SortableTh';
import { useTableSort } from '@/lib/tableSort';

const PreservationCrewsMap = dynamic(() => import('@/components/PreservationCrewsMap'), {
  ssr: false,
  loading: () => (
    <div style={{
      padding: '80px 24px',
      textAlign: 'center',
      background: 'var(--bg-card)',
      borderRadius: 'var(--radius-md)',
      border: '1px solid var(--border-color)',
      color: 'var(--text-secondary)'
    }}>
      <div style={{ fontSize: '36px', marginBottom: '12px' }}>🗺️</div>
      <div style={{ fontSize: '15px', fontWeight: 600, color: 'var(--text-primary)' }}>Loading Leaflet Map...</div>
      <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '4px' }}>Rendering crew coordinates and proximity engine</div>
    </div>
  ),
});

type PreservationContractor = {
  id: number;
  llc_id: number;
  llc_name?: string | null;
  name: string;
  phone?: string | null;
  address?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  vendor_packet_url?: string | null;
  vendor_packet_name?: string | null;
  vendor_packet_size?: number | null;
  vendor_packet_uploaded_at?: string | null;
  status: 'Active' | 'Inactive' | 'Pending Packet';
  notes?: string | null;
  department: string;
  created_by_id?: number | null;
  created_by_name?: string | null;
  created_at: string;
  updated_at: string;
};

type LLC = {
  id: number;
  name: string;
  department: string;
  team_id?: number | null;
  team_name?: string | null;
  cros?: Array<{ id: number; name: string; email: string }>;
};

function formatFileSize(bytes?: number | null): string {
  if (!bytes || bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
}

export default function PreservationContractorsPage() {
  const { currentDepartment } = useDepartment();
  const { user } = useAuth();

  const [contractors, setContractors] = useState<PreservationContractor[]>([]);
  const [llcs, setLlcs] = useState<LLC[]>([]);
  const [allowedLlcIds, setAllowedLlcIds] = useState<number[] | null>(null);
  const [isHodOrManager, setIsHodOrManager] = useState(false);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Filters
  const [filterLlc, setFilterLlc] = useState<string>('all');
  const [filterStatus, setFilterStatus] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [viewMode, setViewMode] = useState<'cards' | 'table' | 'map'>('cards');
  const [focusedContractorId, setFocusedContractorId] = useState<number | null>(null);

  const contractorSort = useTableSort(contractors, {
    extractors: {
      name: (c) => c.name,
      llc_name: (c) => c.llc_name || `LLC #${c.llc_id}`,
      phone: (c) => c.phone || '',
      address: (c) => c.address || '',
      status: (c) => c.status,
      vendor_packet: (c) => c.vendor_packet_name || (c.vendor_packet_url ? 'Packet.pdf' : ''),
    },
  });

  // Modals
  const [showOnboardModal, setShowOnboardModal] = useState(false);
  const [editingContractor, setEditingContractor] = useState<PreservationContractor | null>(null);
  const [packetModalContractor, setPacketModalContractor] = useState<PreservationContractor | null>(null);
  const [deletingContractor, setDeletingContractor] = useState<PreservationContractor | null>(null);
  const [viewingContractor, setViewingContractor] = useState<PreservationContractor | null>(null);

  // Onboard Form State
  const [onboardName, setOnboardName] = useState('');
  const [onboardLlcId, setOnboardLlcId] = useState<string>('');
  const [onboardPhone, setOnboardPhone] = useState('');
  const [onboardAddress, setOnboardAddress] = useState('');
  const [onboardStatus, setOnboardStatus] = useState<'Active' | 'Pending Packet' | 'Inactive'>('Active');
  const [onboardNotes, setOnboardNotes] = useState('');
  const [onboardFile, setOnboardFile] = useState<File | null>(null);
  const [onboardSubmitting, setOnboardSubmitting] = useState(false);
  const [onboardError, setOnboardError] = useState<string | null>(null);
  const onboardFileInputRef = useRef<HTMLInputElement>(null);

  // Edit Form State
  const [editName, setEditName] = useState('');
  const [editLlcId, setEditLlcId] = useState<string>('');
  const [editPhone, setEditPhone] = useState('');
  const [editAddress, setEditAddress] = useState('');
  const [editStatus, setEditStatus] = useState<'Active' | 'Pending Packet' | 'Inactive'>('Active');
  const [editNotes, setEditNotes] = useState('');
  const [editSubmitting, setEditSubmitting] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  // Packet Modal Form State
  const [packetFile, setPacketFile] = useState<File | null>(null);
  const [packetSubmitting, setPacketSubmitting] = useState(false);
  const [packetError, setPacketError] = useState<string | null>(null);
  const packetFileInputRef = useRef<HTMLInputElement>(null);

  const showToast = (type: 'success' | 'error', message: string) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 4000);
  };

  const isPreservationRole = Boolean(
    user && (
      user.role === 'SUPER_ADMIN' ||
      user.role === 'HOD' ||
      user.role === 'MANAGER' ||
      user.role === 'BDO_MANAGER' ||
      user.role === 'CRO'
    )
  );

  const isSuperOrHodOrManager = Boolean(
    user && (
      user.role === 'SUPER_ADMIN' ||
      user.role === 'HOD' ||
      user.role === 'MANAGER' ||
      user.role === 'BDO_MANAGER'
    )
  );

  // Fetch LLCs
  const fetchLlcs = useCallback(async () => {
    try {
      const res = await fetch('/api/llcs?department=PRESERVATION');
      if (res.ok) {
        const data = await res.json();
        setLlcs(data.llcs || []);
      }
    } catch (e) {
      console.error('Error fetching LLCs:', e);
    }
  }, []);

  // Fetch Contractors
  const fetchContractors = useCallback(async () => {
    try {
      setLoading(true);
      const params = new URLSearchParams();
      if (filterLlc !== 'all') params.append('llc_id', filterLlc);
      if (filterStatus !== 'ALL') params.append('status', filterStatus);
      if (searchQuery.trim()) params.append('search', searchQuery.trim());

      const res = await fetch(`/api/preservation/contractors?${params.toString()}`);
      if (res.ok) {
        const data = await res.json();
        setContractors(data.contractors || []);
        setAllowedLlcIds(data.allowedLlcIds ?? null);
        setIsHodOrManager(Boolean(data.isHodOrManager));
      } else {
        const err = await res.json();
        showToast('error', err.error || 'Failed to fetch contractors');
      }
    } catch {
      showToast('error', 'Network error fetching contractors');
    } finally {
      setLoading(false);
    }
  }, [filterLlc, filterStatus, searchQuery]);

  useEffect(() => {
    if (isPreservationRole) {
      fetchLlcs();
      fetchContractors();
    }
  }, [isPreservationRole, fetchLlcs, fetchContractors]);

  // Compute available LLCs for current user (Strict CRO LLC Isolation)
  const userAllowedLlcs = isSuperOrHodOrManager
    ? llcs
    : llcs.filter(l => {
        if (!allowedLlcIds) {
          // Fallback to checking cros list if allowedLlcIds is not yet populated
          return l.cros?.some(c => c.id === user?.id);
        }
        return allowedLlcIds.includes(l.id);
      });

  // Handle Onboard Submit
  const handleOnboardSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!onboardName.trim()) {
      setOnboardError('Contractor / Crew name is required');
      return;
    }
    if (!onboardLlcId) {
      setOnboardError('Please select an LLC entity');
      return;
    }

    try {
      setOnboardSubmitting(true);
      setOnboardError(null);

      const formData = new FormData();
      formData.append('name', onboardName.trim());
      formData.append('llc_id', onboardLlcId);
      if (onboardPhone.trim()) formData.append('phone', onboardPhone.trim());
      if (onboardAddress.trim()) formData.append('address', onboardAddress.trim());
      formData.append('status', onboardFile ? onboardStatus : (onboardStatus === 'Active' && !onboardFile ? 'Active' : onboardStatus));
      if (onboardNotes.trim()) formData.append('notes', onboardNotes.trim());
      if (onboardFile) formData.append('vendor_packet', onboardFile);

      const res = await fetch('/api/preservation/contractors', {
        method: 'POST',
        body: formData,
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to onboard contractor');
      }

      if (data.geocodingWarning) {
        showToast('error', data.geocodingWarning);
      } else {
        showToast('success', data.message || `Successfully onboarded "${onboardName}"`);
      }
      setShowOnboardModal(false);
      resetOnboardForm();
      fetchContractors();
    } catch (err: any) {
      setOnboardError(err.message || 'Error onboarding contractor');
    } finally {
      setOnboardSubmitting(false);
    }
  };

  const resetOnboardForm = () => {
    setOnboardName('');
    setOnboardLlcId('');
    setOnboardPhone('');
    setOnboardAddress('');
    setOnboardStatus('Active');
    setOnboardNotes('');
    setOnboardFile(null);
    setOnboardError(null);
  };

  // Open Edit Modal
  const openEditModal = (c: PreservationContractor) => {
    setEditingContractor(c);
    setEditName(c.name);
    setEditLlcId(String(c.llc_id));
    setEditPhone(c.phone || '');
    setEditAddress(c.address || '');
    setEditStatus(c.status);
    setEditNotes(c.notes || '');
    setEditError(null);
  };

  // Handle Edit Submit
  const handleEditSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingContractor) return;
    if (!editName.trim()) {
      setEditError('Name is required');
      return;
    }

    try {
      setEditSubmitting(true);
      setEditError(null);

      const res = await fetch(`/api/preservation/contractors/${editingContractor.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: editName.trim(),
          llc_id: isSuperOrHodOrManager ? Number(editLlcId) : undefined,
          phone: editPhone.trim() || null,
          address: editAddress.trim() || null,
          status: editStatus,
          notes: editNotes.trim() || null,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to update contractor');
      }

      if (data.geocodingWarning) {
        showToast('error', data.geocodingWarning);
      } else {
        showToast('success', 'Contractor updated successfully');
      }
      setEditingContractor(null);
      fetchContractors();
    } catch (err: any) {
      setEditError(err.message || 'Error updating contractor');
    } finally {
      setEditSubmitting(false);
    }
  };

  // Handle Packet Upload / Replace
  const handlePacketUpload = async (e: FormEvent) => {
    e.preventDefault();
    if (!packetModalContractor) return;
    if (!packetFile) {
      setPacketError('Please select a PDF document');
      return;
    }

    try {
      setPacketSubmitting(true);
      setPacketError(null);

      const formData = new FormData();
      formData.append('vendor_packet', packetFile);

      const res = await fetch(`/api/preservation/contractors/${packetModalContractor.id}`, {
        method: 'PATCH',
        body: formData,
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to upload vendor packet');
      }

      showToast('success', `Vendor packet attached to ${packetModalContractor.name}`);
      setPacketModalContractor(null);
      setPacketFile(null);
      fetchContractors();
    } catch (err: any) {
      setPacketError(err.message || 'Error uploading vendor packet');
    } finally {
      setPacketSubmitting(false);
    }
  };

  // Handle Packet Removal
  const handlePacketRemove = async (c: PreservationContractor) => {
    if (!confirm(`Are you sure you want to remove the vendor packet for ${c.name}?`)) return;

    try {
      const res = await fetch(`/api/preservation/contractors/${c.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ remove_vendor_packet: true }),
      });

      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || 'Failed to remove vendor packet');
      }

      showToast('success', 'Vendor packet agreement removed');
      if (packetModalContractor?.id === c.id) {
        setPacketModalContractor(null);
      }
      fetchContractors();
    } catch (err: any) {
      showToast('error', err.message || 'Error removing packet');
    }
  };

  // Handle Delete Contractor
  const handleDeleteContractor = async () => {
    if (!deletingContractor) return;

    try {
      const res = await fetch(`/api/preservation/contractors/${deletingContractor.id}`, {
        method: 'DELETE',
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to delete contractor');
      }

      showToast('success', data.message || 'Contractor removed');
      setDeletingContractor(null);
      fetchContractors();
    } catch (err: any) {
      showToast('error', err.message || 'Failed to delete contractor');
    }
  };

  // KPI Calculations
  const totalCrews = contractors.length;
  const activeCrews = contractors.filter(c => c.status === 'Active').length;
  const packetsAttached = contractors.filter(c => Boolean(c.vendor_packet_url)).length;
  const packetsPending = contractors.filter(c => !c.vendor_packet_url || c.status === 'Pending Packet').length;

  if (!isPreservationRole) {
    return (
      <div style={{ padding: '32px 24px', maxWidth: '800px', margin: '40px auto', textAlign: 'center' }}>
        <div style={{
          background: 'var(--bg-card)',
          border: '1px solid var(--border-color)',
          borderRadius: 'var(--radius-lg)',
          padding: '40px 24px',
          boxShadow: 'var(--shadow-md)',
        }}>
          <div style={{ fontSize: '48px', marginBottom: '16px' }}>🔒</div>
          <h2 style={{ fontSize: '20px', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '8px' }}>
            Access Restricted to Preservation Leadership & CROs
          </h2>
          <p style={{ color: 'var(--text-secondary)', fontSize: '14px', lineHeight: 1.6, maxWidth: '520px', margin: '0 auto 20px' }}>
            This crew onboarding module is exclusively available for Head of Department, Managers, and CROs assigned to Preservation LLCs.
          </p>
          <Link href="/work-orders" className="btn btn-primary">
            Return to Work Orders
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div style={{ padding: '24px 28px', maxWidth: '1600px', margin: '0 auto', minHeight: '100vh' }}>
      {/* Toast Notification */}
      {toast && (
        <div style={{
          position: 'fixed',
          top: '24px',
          right: '24px',
          zIndex: 9999,
          padding: '12px 20px',
          borderRadius: 'var(--radius-md)',
          background: toast.type === 'success' ? '#065f46' : '#991b1b',
          color: '#fff',
          boxShadow: '0 8px 24px rgba(0,0,0,0.3)',
          display: 'flex',
          alignItems: 'center',
          gap: '10px',
          fontSize: '14px',
          fontWeight: 500,
          animation: 'slideIn 0.2s ease',
        }}>
          <span>{toast.type === 'success' ? '✓' : '⚠️'}</span>
          <span>{toast.message}</span>
        </div>
      )}

      {/* Header Banner */}
      <div style={{
        background: 'linear-gradient(135deg, rgba(99, 102, 241, 0.12) 0%, rgba(30, 41, 59, 0.4) 100%)',
        border: '1px solid var(--border-color)',
        borderRadius: 'var(--radius-lg)',
        padding: '24px 28px',
        marginBottom: '24px',
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '20px',
        boxShadow: 'var(--shadow-sm)'
      }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '6px' }}>
            <span style={{
              fontSize: '11px',
              fontWeight: 700,
              textTransform: 'uppercase',
              letterSpacing: '0.08em',
              background: 'rgba(99, 102, 241, 0.2)',
              color: 'var(--accent-primary-hover)',
              padding: '3px 10px',
              borderRadius: 'var(--radius-full)',
              border: '1px solid rgba(99, 102, 241, 0.3)'
            }}>
              Preservation Department
            </span>

            {isSuperOrHodOrManager ? (
              <span style={{
                fontSize: '11px',
                fontWeight: 600,
                background: 'rgba(34, 197, 94, 0.15)',
                color: '#4ade80',
                padding: '3px 10px',
                borderRadius: 'var(--radius-full)',
                border: '1px solid rgba(34, 197, 94, 0.25)'
              }}>
                🛡️ HOD / Manager Mode (All LLCs Visible)
              </span>
            ) : (
              <span style={{
                fontSize: '11px',
                fontWeight: 600,
                background: 'rgba(59, 130, 246, 0.15)',
                color: '#60a5fa',
                padding: '3px 10px',
                borderRadius: 'var(--radius-full)',
                border: '1px solid rgba(59, 130, 246, 0.25)'
              }}>
                👤 CRO Scoped View (Assigned LLC Crews Only)
              </span>
            )}
          </div>

          <h1 style={{ fontSize: '24px', fontWeight: 800, color: 'var(--text-primary)', margin: '0 0 6px 0', letterSpacing: '-0.02em' }}>
            Preservation Contractors & Crews
          </h1>
          <p style={{ margin: 0, fontSize: '13px', color: 'var(--text-secondary)', maxWidth: '650px' }}>
            Onboard, organize, and manage field contractors and crews bound to LLC entities. Review contact details and verify vendor packet PDF agreements.
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <button
            onClick={() => {
              setFocusedContractorId(null);
              setViewMode(viewMode === 'map' ? 'cards' : 'map');
            }}
            className={viewMode === 'map' ? 'btn btn-primary' : 'btn btn-secondary'}
            style={{
              padding: '10px 16px',
              fontWeight: 600,
              fontSize: '13px',
              display: 'flex',
              alignItems: 'center',
              gap: '6px'
            }}
          >
            <span>🗺️</span> {viewMode === 'map' ? 'Back to Cards' : 'Map & Proximity'}
          </button>

          <button
            onClick={() => {
              resetOnboardForm();
              if (userAllowedLlcs.length === 1) {
                setOnboardLlcId(String(userAllowedLlcs[0].id));
              }
              setShowOnboardModal(true);
            }}
            disabled={userAllowedLlcs.length === 0}
            className="btn btn-primary"
            style={{
              padding: '10px 20px',
              fontWeight: 600,
              fontSize: '13px',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              boxShadow: '0 4px 12px rgba(99, 102, 241, 0.35)',
              opacity: userAllowedLlcs.length === 0 ? 0.6 : 1,
              cursor: userAllowedLlcs.length === 0 ? 'not-allowed' : 'pointer'
            }}
            title={userAllowedLlcs.length === 0 ? 'No assigned LLCs available to onboard crews' : 'Onboard a new contractor or crew'}
          >
            <span style={{ fontSize: '16px' }}>+</span> Onboard Contractor / Crew
          </button>
        </div>
      </div>

      {/* CRO Warning if no LLCs assigned */}
      {!isSuperOrHodOrManager && userAllowedLlcs.length === 0 && !loading && (
        <div style={{
          background: 'rgba(245, 158, 11, 0.1)',
          border: '1px solid rgba(245, 158, 11, 0.3)',
          borderRadius: 'var(--radius-md)',
          padding: '16px 20px',
          marginBottom: '20px',
          color: '#fbbf24',
          fontSize: '13px',
          display: 'flex',
          alignItems: 'center',
          gap: '12px',
        }}>
          <span style={{ fontSize: '20px' }}>⚠️</span>
          <div>
            <strong>No LLC Entities Assigned to Your CRO Account:</strong> You currently have no Preservation LLCs assigned in the system. Contractors and crews are strictly bound to an LLC, so please request an administrator or manager to assign you to an LLC team.
          </div>
        </div>
      )}

      {/* KPI Cards */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
        gap: '16px',
        marginBottom: '24px'
      }}>
        <div style={{
          background: 'var(--bg-card)',
          border: '1px solid var(--border-color)',
          borderRadius: 'var(--radius-md)',
          padding: '16px 20px',
          boxShadow: 'var(--shadow-sm)'
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
            <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              Total Crews
            </span>
            <span style={{ fontSize: '18px' }}>👷</span>
          </div>
          <div style={{ fontSize: '28px', fontWeight: 800, color: 'var(--text-primary)' }}>
            {totalCrews}
          </div>
          <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px' }}>
            {isSuperOrHodOrManager ? 'Across all Preservation LLCs' : `Bound to your ${userAllowedLlcs.length} assigned LLC(s)`}
          </div>
        </div>

        <div style={{
          background: 'var(--bg-card)',
          border: '1px solid var(--border-color)',
          borderRadius: 'var(--radius-md)',
          padding: '16px 20px',
          boxShadow: 'var(--shadow-sm)'
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
            <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              Active Crews
            </span>
            <span style={{ fontSize: '18px' }}>🟢</span>
          </div>
          <div style={{ fontSize: '28px', fontWeight: 800, color: '#4ade80' }}>
            {activeCrews}
          </div>
          <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px' }}>
            Ready for dispatch and work orders
          </div>
        </div>

        <div style={{
          background: 'var(--bg-card)',
          border: '1px solid var(--border-color)',
          borderRadius: 'var(--radius-md)',
          padding: '16px 20px',
          boxShadow: 'var(--shadow-sm)'
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
            <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              Packets Attached
            </span>
            <span style={{ fontSize: '18px' }}>📄</span>
          </div>
          <div style={{ fontSize: '28px', fontWeight: 800, color: 'var(--accent-primary-hover)' }}>
            {packetsAttached}
          </div>
          <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px' }}>
            PDF agreements on file
          </div>
        </div>

        <div style={{
          background: 'var(--bg-card)',
          border: '1px solid var(--border-color)',
          borderRadius: 'var(--radius-md)',
          padding: '16px 20px',
          boxShadow: 'var(--shadow-sm)'
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
            <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              Pending Agreements
            </span>
            <span style={{ fontSize: '18px' }}>⏳</span>
          </div>
          <div style={{ fontSize: '28px', fontWeight: 800, color: packetsPending > 0 ? '#fbbf24' : 'var(--text-secondary)' }}>
            {packetsPending}
          </div>
          <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px' }}>
            Can be uploaded or attached later
          </div>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div style={{
        background: 'var(--bg-card)',
        border: '1px solid var(--border-color)',
        borderRadius: 'var(--radius-md)',
        padding: '16px 20px',
        marginBottom: '20px',
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '14px'
      }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '12px', flex: 1, minWidth: '300px' }}>
          {/* Search Input */}
          <div style={{ position: 'relative', flex: '1 1 240px', minWidth: '200px' }}>
            <span style={{
              position: 'absolute',
              left: '12px',
              top: '50%',
              transform: 'translateY(-50%)',
              color: 'var(--text-muted)',
              fontSize: '14px'
            }}>🔍</span>
            <input
              type="text"
              placeholder="Search crew name, phone, address..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              style={{
                width: '100%',
                padding: '9px 12px 9px 36px',
                background: 'var(--bg-input)',
                border: '1px solid var(--border-color)',
                borderRadius: 'var(--radius-sm)',
                color: 'var(--text-primary)',
                fontSize: '13px',
                outline: 'none',
              }}
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                style={{
                  position: 'absolute',
                  right: '10px',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  background: 'none',
                  border: 'none',
                  color: 'var(--text-muted)',
                  cursor: 'pointer',
                  fontSize: '14px'
                }}
              >✕</button>
            )}
          </div>

          {/* LLC Entity Filter */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <span style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 500 }}>LLC:</span>
            <select
              value={filterLlc}
              onChange={(e) => setFilterLlc(e.target.value)}
              style={{
                padding: '9px 12px',
                background: 'var(--bg-input)',
                border: '1px solid var(--border-color)',
                borderRadius: 'var(--radius-sm)',
                color: 'var(--text-primary)',
                fontSize: '13px',
                cursor: 'pointer'
              }}
            >
              {isSuperOrHodOrManager ? (
                <option value="all">All Preservation LLCs ({llcs.length})</option>
              ) : (
                <option value="all">All Assigned LLCs ({userAllowedLlcs.length})</option>
              )}
              {userAllowedLlcs.map(l => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </div>

          {/* Status Filter */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <span style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 500 }}>Status:</span>
            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              style={{
                padding: '9px 12px',
                background: 'var(--bg-input)',
                border: '1px solid var(--border-color)',
                borderRadius: 'var(--radius-sm)',
                color: 'var(--text-primary)',
                fontSize: '13px',
                cursor: 'pointer'
              }}
            >
              <option value="ALL">All Statuses</option>
              <option value="Active">Active</option>
              <option value="Pending Packet">Pending Packet</option>
              <option value="Inactive">Inactive</option>
            </select>
          </div>
        </div>

        {/* View Toggle */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '4px', background: 'var(--bg-input)', padding: '3px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-color)' }}>
          <button
            onClick={() => setViewMode('cards')}
            style={{
              padding: '6px 12px',
              fontSize: '12px',
              fontWeight: 600,
              background: viewMode === 'cards' ? 'var(--accent-primary)' : 'transparent',
              color: viewMode === 'cards' ? '#fff' : 'var(--text-secondary)',
              border: 'none',
              borderRadius: 'var(--radius-sm)',
              cursor: 'pointer'
            }}
          >
            📇 Cards
          </button>
          <button
            onClick={() => setViewMode('table')}
            style={{
              padding: '6px 12px',
              fontSize: '12px',
              fontWeight: 600,
              background: viewMode === 'table' ? 'var(--accent-primary)' : 'transparent',
              color: viewMode === 'table' ? '#fff' : 'var(--text-secondary)',
              border: 'none',
              borderRadius: 'var(--radius-sm)',
              cursor: 'pointer'
            }}
          >
            📋 Table
          </button>
          <button
            onClick={() => {
              setFocusedContractorId(null);
              setViewMode('map');
            }}
            style={{
              padding: '6px 12px',
              fontSize: '12px',
              fontWeight: 600,
              background: viewMode === 'map' ? 'var(--accent-primary)' : 'transparent',
              color: viewMode === 'map' ? '#fff' : 'var(--text-secondary)',
              border: 'none',
              borderRadius: 'var(--radius-sm)',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '4px'
            }}
          >
            <span>🗺️</span> Map View
          </button>
        </div>
      </div>

      {/* Main Content Area */}
      {loading ? (
        <div style={{
          padding: '60px',
          textAlign: 'center',
          color: 'var(--text-secondary)',
          background: 'var(--bg-card)',
          borderRadius: 'var(--radius-md)',
          border: '1px solid var(--border-color)'
        }}>
          <div style={{ fontSize: '32px', marginBottom: '12px', animation: 'spin 1s linear infinite' }}>⏳</div>
          <div style={{ fontSize: '14px', fontWeight: 500 }}>Loading Preservation contractors & crews...</div>
        </div>
      ) : contractors.length === 0 ? (
        <div style={{
          padding: '60px 24px',
          textAlign: 'center',
          background: 'var(--bg-card)',
          borderRadius: 'var(--radius-md)',
          border: '1px dashed var(--border-color)'
        }}>
          <div style={{ fontSize: '48px', marginBottom: '16px' }}>👷‍♂️</div>
          <h3 style={{ fontSize: '18px', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '8px' }}>
            No Contractors or Crews Found
          </h3>
          <p style={{ color: 'var(--text-secondary)', fontSize: '13px', maxWidth: '440px', margin: '0 auto 20px', lineHeight: 1.5 }}>
            {searchQuery || filterLlc !== 'all' || filterStatus !== 'ALL'
              ? 'No crews match the specified search query or filters. Try adjusting your filter settings.'
              : 'No contractors or crews have been onboarded for your visible Preservation LLCs yet.'}
          </p>
          {userAllowedLlcs.length > 0 && (
            <button
              onClick={() => {
                resetOnboardForm();
                if (filterLlc !== 'all') {
                  setOnboardLlcId(filterLlc);
                } else if (userAllowedLlcs.length === 1) {
                  setOnboardLlcId(String(userAllowedLlcs[0].id));
                }
                setShowOnboardModal(true);
              }}
              className="btn btn-primary"
              style={{ padding: '8px 18px', fontSize: '13px', fontWeight: 600 }}
            >
              + Onboard First Crew
            </button>
          )}
        </div>
      ) : viewMode === 'map' ? (
        /* MAP PROXIMITY VIEW */
        <PreservationCrewsMap
          contractors={contractors}
          isHodOrManager={isSuperOrHodOrManager}
          selectedLlcId={filterLlc}
          onSelectContractor={(c) => openEditModal(c)}
          onRefresh={fetchContractors}
          focusedContractorId={focusedContractorId}
        />
      ) : viewMode === 'cards' ? (
        /* CARDS GRID VIEW */
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(360px, 1fr))',
          gap: '20px',
        }}>
          {contractors.map(c => {
            const hasPacket = Boolean(c.vendor_packet_url);
            return (
              <div
                key={c.id}
                style={{
                  background: 'var(--bg-card)',
                  border: '1px solid var(--border-color)',
                  borderRadius: 'var(--radius-md)',
                  padding: '20px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '14px',
                  boxShadow: 'var(--shadow-sm)',
                  position: 'relative',
                  transition: 'transform 0.15s ease, border-color 0.15s ease',
                }}
              >
                {/* Header: Crew Name & Status */}
                <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '10px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                    <div style={{
                      width: '42px',
                      height: '42px',
                      borderRadius: 'var(--radius-md)',
                      background: 'rgba(99, 102, 241, 0.15)',
                      border: '1px solid rgba(99, 102, 241, 0.25)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: '20px',
                      flexShrink: 0
                    }}>
                      👷
                    </div>
                    <div>
                      <h3 style={{
                        fontSize: '16px',
                        fontWeight: 700,
                        color: 'var(--text-primary)',
                        margin: '0 0 4px 0',
                        lineHeight: 1.2
                      }}>
                        {c.name}
                      </h3>
                      <div style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                        fontSize: '11px',
                        fontWeight: 600,
                        background: 'rgba(255, 255, 255, 0.05)',
                        border: '1px solid var(--border-color)',
                        padding: '2px 8px',
                        borderRadius: 'var(--radius-sm)',
                        color: 'var(--text-secondary)'
                      }}>
                        <span>🏛️</span>
                        <span>{c.llc_name || `LLC #${c.llc_id}`}</span>
                      </div>
                    </div>
                  </div>

                  {/* Status Badge */}
                  <span style={{
                    fontSize: '11px',
                    fontWeight: 700,
                    padding: '3px 8px',
                    borderRadius: 'var(--radius-full)',
                    background: c.status === 'Active'
                      ? 'rgba(34, 197, 94, 0.15)'
                      : c.status === 'Pending Packet'
                      ? 'rgba(245, 158, 11, 0.15)'
                      : 'rgba(100, 116, 139, 0.15)',
                    color: c.status === 'Active'
                      ? '#4ade80'
                      : c.status === 'Pending Packet'
                      ? '#fbbf24'
                      : '#94a3b8',
                    border: `1px solid ${
                      c.status === 'Active'
                        ? 'rgba(34, 197, 94, 0.3)'
                        : c.status === 'Pending Packet'
                        ? 'rgba(245, 158, 11, 0.3)'
                        : 'rgba(100, 116, 139, 0.3)'
                    }`
                  }}>
                    ● {c.status}
                  </span>
                </div>

                {/* Contact & Location Details */}
                <div style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '6px',
                  background: 'var(--bg-input)',
                  padding: '12px 14px',
                  borderRadius: 'var(--radius-sm)',
                  fontSize: '12px',
                  border: '1px solid var(--border-subtle)'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span style={{ color: 'var(--text-muted)' }}>📞</span>
                    {c.phone ? (
                      <a
                        href={`tel:${c.phone}`}
                        style={{ color: 'var(--text-primary)', textDecoration: 'none', fontWeight: 500 }}
                      >
                        {c.phone}
                      </a>
                    ) : (
                      <span style={{ color: 'var(--text-muted)', fontStyle: 'italic' }}>No phone recorded</span>
                    )}
                  </div>

                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: '8px' }}>
                    <span style={{ color: 'var(--text-muted)', marginTop: '1px' }}>📍</span>
                    {c.address ? (
                      <span style={{ color: 'var(--text-primary)', fontWeight: 400, lineHeight: 1.4 }}>
                        {c.address}
                      </span>
                    ) : (
                      <span style={{ color: 'var(--text-muted)', fontStyle: 'italic' }}>No address specified</span>
                    )}
                  </div>
                </div>

                {/* Vendor Packet Agreement Box */}
                <div style={{
                  padding: '12px 14px',
                  borderRadius: 'var(--radius-sm)',
                  background: hasPacket ? 'rgba(99, 102, 241, 0.08)' : 'rgba(245, 158, 11, 0.05)',
                  border: `1px solid ${hasPacket ? 'rgba(99, 102, 241, 0.25)' : 'rgba(245, 158, 11, 0.2)'}`,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '10px'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                    <span style={{ fontSize: '20px', flexShrink: 0 }}>
                      {hasPacket ? '📑' : '⚠️'}
                    </span>
                    <div style={{ minWidth: 0 }}>
                      <div style={{
                        fontSize: '12px',
                        fontWeight: 600,
                        color: hasPacket ? 'var(--text-primary)' : '#fbbf24',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis'
                      }}>
                        {hasPacket ? (c.vendor_packet_name || 'Vendor Packet Agreement') : 'Vendor Packet Agreement'}
                      </div>
                      <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                        {hasPacket
                          ? `${formatFileSize(c.vendor_packet_size)} • Signed Agreement`
                          : 'Optional — can be attached anytime'}
                      </div>
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                    {hasPacket ? (
                      <>
                        <a
                          href={c.vendor_packet_url!}
                          target="_blank"
                          rel="noreferrer"
                          className="btn btn-secondary"
                          style={{
                            padding: '5px 10px',
                            fontSize: '11px',
                            fontWeight: 600,
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            textDecoration: 'none'
                          }}
                          title="Open PDF agreement in new tab"
                        >
                          <span>↗</span> View
                        </a>
                        <button
                          onClick={() => {
                            setPacketModalContractor(c);
                            setPacketFile(null);
                            setPacketError(null);
                          }}
                          className="btn btn-ghost"
                          style={{ padding: '5px 8px', fontSize: '11px' }}
                          title="Replace or update PDF"
                        >
                          🔄
                        </button>
                      </>
                    ) : (
                      <button
                        onClick={() => {
                          setPacketModalContractor(c);
                          setPacketFile(null);
                          setPacketError(null);
                        }}
                        className="btn btn-secondary"
                        style={{
                          padding: '5px 12px',
                          fontSize: '11px',
                          fontWeight: 600,
                          borderColor: 'rgba(245, 158, 11, 0.4)',
                          color: '#fbbf24'
                        }}
                      >
                        + Attach PDF
                      </button>
                    )}
                  </div>
                </div>

                {/* Notes if present */}
                {c.notes && (
                  <div style={{
                    fontSize: '12px',
                    color: 'var(--text-secondary)',
                    lineHeight: 1.4,
                    background: 'rgba(255, 255, 255, 0.02)',
                    padding: '8px 12px',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border-subtle)'
                  }}>
                    <strong style={{ color: 'var(--text-muted)', fontSize: '11px', textTransform: 'uppercase' }}>Notes: </strong>
                    {c.notes}
                  </div>
                )}

                {/* Footer Actions */}
                <div style={{
                  marginTop: 'auto',
                  paddingTop: '12px',
                  borderTop: '1px solid var(--border-color)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '8px'
                }}>
                  <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                    Added {formatUtcMinus5DateTime(c.created_at).split(',')[0]}
                  </span>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <button
                      onClick={() => {
                        setFocusedContractorId(c.id);
                        setViewMode('map');
                      }}
                      className="btn btn-ghost"
                      style={{ padding: '5px 8px', fontSize: '12px', color: 'var(--accent-primary-hover)' }}
                      title="Locate crew on interactive map"
                    >
                      📍 Map
                    </button>
                    <button
                      onClick={() => openEditModal(c)}
                      className="btn btn-ghost"
                      style={{ padding: '5px 10px', fontSize: '12px', color: 'var(--text-secondary)' }}
                    >
                      ✏️ Edit
                    </button>
                    <button
                      onClick={() => setDeletingContractor(c)}
                      className="btn btn-ghost"
                      style={{ padding: '5px 8px', fontSize: '12px', color: '#ef4444' }}
                      title="Remove contractor"
                    >
                      🗑️
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* TABLE VIEW */
        <div style={{
          background: 'var(--bg-card)',
          border: '1px solid var(--border-color)',
          borderRadius: 'var(--radius-md)',
          overflow: 'hidden',
          boxShadow: 'var(--shadow-sm)'
        }}>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '13px' }}>
              <thead>
                <tr style={{ background: 'var(--bg-input)', borderBottom: '1px solid var(--border-color)' }}>
                  <SortableTh label="Contractor / Crew" columnKey="name" sortKey={contractorSort.sortKey} sortDirection={contractorSort.sortDirection} onSort={contractorSort.handleSort} style={{ padding: '12px 16px', fontWeight: 600, color: 'var(--text-secondary)' }} />
                  <SortableTh label="Bound LLC" columnKey="llc_name" sortKey={contractorSort.sortKey} sortDirection={contractorSort.sortDirection} onSort={contractorSort.handleSort} style={{ padding: '12px 16px', fontWeight: 600, color: 'var(--text-secondary)' }} />
                  <SortableTh label="Phone" columnKey="phone" sortKey={contractorSort.sortKey} sortDirection={contractorSort.sortDirection} onSort={contractorSort.handleSort} style={{ padding: '12px 16px', fontWeight: 600, color: 'var(--text-secondary)' }} />
                  <SortableTh label="Address" columnKey="address" sortKey={contractorSort.sortKey} sortDirection={contractorSort.sortDirection} onSort={contractorSort.handleSort} style={{ padding: '12px 16px', fontWeight: 600, color: 'var(--text-secondary)' }} />
                  <SortableTh label="Status" columnKey="status" sortKey={contractorSort.sortKey} sortDirection={contractorSort.sortDirection} onSort={contractorSort.handleSort} style={{ padding: '12px 16px', fontWeight: 600, color: 'var(--text-secondary)' }} />
                  <SortableTh label="Vendor Packet (PDF)" columnKey="vendor_packet" sortKey={contractorSort.sortKey} sortDirection={contractorSort.sortDirection} onSort={contractorSort.handleSort} style={{ padding: '12px 16px', fontWeight: 600, color: 'var(--text-secondary)' }} />
                  <th style={{ padding: '12px 16px', fontWeight: 600, color: 'var(--text-secondary)', textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {contractorSort.sortedItems.map(c => {
                  const hasPacket = Boolean(c.vendor_packet_url);
                  return (
                    <tr
                      key={c.id}
                      style={{
                        borderBottom: '1px solid var(--border-color)',
                        transition: 'background 0.1s ease',
                      }}
                    >
                      <td style={{ padding: '12px 16px', fontWeight: 600, color: 'var(--text-primary)' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <span style={{ fontSize: '16px' }}>👷</span>
                          <span>{c.name}</span>
                        </div>
                      </td>
                      <td style={{ padding: '12px 16px', color: 'var(--text-secondary)' }}>
                        <span style={{
                          background: 'rgba(255, 255, 255, 0.05)',
                          padding: '3px 8px',
                          borderRadius: 'var(--radius-sm)',
                          border: '1px solid var(--border-subtle)',
                          fontSize: '12px',
                          fontWeight: 500
                        }}>
                          {c.llc_name || `LLC #${c.llc_id}`}
                        </span>
                      </td>
                      <td style={{ padding: '12px 16px', color: 'var(--text-secondary)' }}>
                        {c.phone ? (
                          <a href={`tel:${c.phone}`} style={{ color: 'var(--text-primary)', textDecoration: 'none' }}>
                            {c.phone}
                          </a>
                        ) : '—'}
                      </td>
                      <td style={{ padding: '12px 16px', color: 'var(--text-secondary)', maxWidth: '240px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {c.address || '—'}
                      </td>
                      <td style={{ padding: '12px 16px' }}>
                        <span style={{
                          fontSize: '11px',
                          fontWeight: 700,
                          padding: '2px 8px',
                          borderRadius: 'var(--radius-full)',
                          background: c.status === 'Active'
                            ? 'rgba(34, 197, 94, 0.15)'
                            : c.status === 'Pending Packet'
                            ? 'rgba(245, 158, 11, 0.15)'
                            : 'rgba(100, 116, 139, 0.15)',
                          color: c.status === 'Active'
                            ? '#4ade80'
                            : c.status === 'Pending Packet'
                            ? '#fbbf24'
                            : '#94a3b8',
                        }}>
                          {c.status}
                        </span>
                      </td>
                      <td style={{ padding: '12px 16px' }}>
                        {hasPacket ? (
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <a
                              href={c.vendor_packet_url!}
                              target="_blank"
                              rel="noreferrer"
                              style={{
                                color: 'var(--accent-primary-hover)',
                                textDecoration: 'none',
                                fontWeight: 500,
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                                fontSize: '12px'
                              }}
                            >
                              <span>📄</span> {c.vendor_packet_name?.substring(0, 20) || 'Packet.pdf'}
                            </a>
                            <button
                              onClick={() => {
                                setPacketModalContractor(c);
                                setPacketFile(null);
                                setPacketError(null);
                              }}
                              className="btn btn-ghost"
                              style={{ padding: '2px 6px', fontSize: '11px' }}
                              title="Update agreement PDF"
                            >
                              🔄
                            </button>
                          </div>
                        ) : (
                          <button
                            onClick={() => {
                              setPacketModalContractor(c);
                              setPacketFile(null);
                              setPacketError(null);
                            }}
                            className="btn btn-ghost"
                            style={{
                              padding: '3px 8px',
                              fontSize: '11px',
                              color: '#fbbf24',
                              border: '1px dashed rgba(245, 158, 11, 0.3)'
                            }}
                          >
                            + Attach PDF
                          </button>
                        )}
                      </td>
                      <td style={{ padding: '12px 16px', textAlign: 'right' }}>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                          <button
                            onClick={() => {
                              setFocusedContractorId(c.id);
                              setViewMode('map');
                            }}
                            className="btn btn-ghost"
                            style={{ padding: '4px 8px', fontSize: '12px', color: 'var(--accent-primary-hover)' }}
                            title="Locate crew on interactive map"
                          >
                            📍 Map
                          </button>
                          <button
                            onClick={() => openEditModal(c)}
                            className="btn btn-ghost"
                            style={{ padding: '4px 8px', fontSize: '12px' }}
                            title="Edit details"
                          >
                            ✏️
                          </button>
                          <button
                            onClick={() => setDeletingContractor(c)}
                            className="btn btn-ghost"
                            style={{ padding: '4px 8px', fontSize: '12px', color: '#ef4444' }}
                            title="Delete contractor"
                          >
                            🗑️
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ============================================================== */}
      {/* ONBOARD CONTRACTOR / CREW MODAL */}
      {/* ============================================================== */}
      {showOnboardModal && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: 'rgba(0, 0, 0, 0.75)',
          backdropFilter: 'blur(4px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 1000,
          padding: '20px',
        }}>
          <div style={{
            background: 'var(--bg-card)',
            border: '1px solid var(--border-color)',
            borderRadius: 'var(--radius-lg)',
            width: '100%',
            maxWidth: '620px',
            maxHeight: '90vh',
            overflowY: 'auto',
            padding: '28px',
            boxShadow: 'var(--shadow-lg)',
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <div>
                <span style={{
                  fontSize: '11px',
                  fontWeight: 700,
                  textTransform: 'uppercase',
                  color: 'var(--accent-primary-hover)',
                  letterSpacing: '0.05em'
                }}>
                  Preservation Operations
                </span>
                <h2 style={{ fontSize: '20px', fontWeight: 800, color: 'var(--text-primary)', margin: '4px 0 0 0' }}>
                  Onboard Contractor / Crew
                </h2>
              </div>
              <button
                onClick={() => setShowOnboardModal(false)}
                style={{
                  background: 'none',
                  border: 'none',
                  color: 'var(--text-muted)',
                  fontSize: '20px',
                  cursor: 'pointer',
                  padding: '4px'
                }}
              >
                ✕
              </button>
            </div>

            <p style={{ color: 'var(--text-secondary)', fontSize: '13px', marginBottom: '20px', lineHeight: 1.5 }}>
              Enter the crew&apos;s contact details and select the bound LLC entity. The vendor packet agreement is optional and can be uploaded immediately or attached later.
            </p>

            {onboardError && (
              <div style={{
                background: 'rgba(239, 68, 68, 0.1)',
                border: '1px solid rgba(239, 68, 68, 0.3)',
                borderRadius: 'var(--radius-sm)',
                padding: '10px 14px',
                color: '#ef4444',
                fontSize: '13px',
                marginBottom: '16px'
              }}>
                ⚠️ {onboardError}
              </div>
            )}

            <form onSubmit={handleOnboardSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              {/* Crew / Contractor Name */}
              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '6px' }}>
                  Contractor / Crew Name <span style={{ color: '#ef4444' }}>*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Apex Property Preservation LLC or John Doe Crew"
                  value={onboardName}
                  onChange={(e) => setOnboardName(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '10px 14px',
                    background: 'var(--bg-input)',
                    border: '1px solid var(--border-color)',
                    borderRadius: 'var(--radius-sm)',
                    color: 'var(--text-primary)',
                    fontSize: '13px',
                    outline: 'none'
                  }}
                />
              </div>

              {/* Bound LLC Entity */}
              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '6px' }}>
                  Bound LLC Entity <span style={{ color: '#ef4444' }}>*</span>
                </label>
                <select
                  required
                  value={onboardLlcId}
                  onChange={(e) => setOnboardLlcId(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '10px 14px',
                    background: 'var(--bg-input)',
                    border: '1px solid var(--border-color)',
                    borderRadius: 'var(--radius-sm)',
                    color: 'var(--text-primary)',
                    fontSize: '13px',
                    outline: 'none',
                    cursor: 'pointer'
                  }}
                >
                  <option value="">-- Select an LLC Entity --</option>
                  {userAllowedLlcs.map(l => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </select>
                <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px' }}>
                  {isSuperOrHodOrManager
                    ? 'All Preservation LLCs are selectable by HOD/Manager'
                    : 'Crews are strictly isolated to your assigned LLC(s)'}
                </div>
              </div>

              {/* Phone & Address in 2 columns */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '6px' }}>
                    Phone Number
                  </label>
                  <input
                    type="tel"
                    placeholder="e.g. (555) 234-5678"
                    value={onboardPhone}
                    onChange={(e) => setOnboardPhone(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '10px 14px',
                      background: 'var(--bg-input)',
                      border: '1px solid var(--border-color)',
                      borderRadius: 'var(--radius-sm)',
                      color: 'var(--text-primary)',
                      fontSize: '13px',
                      outline: 'none'
                    }}
                  />
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '6px' }}>
                    Status
                  </label>
                  <select
                    value={onboardStatus}
                    onChange={(e) => setOnboardStatus(e.target.value as any)}
                    style={{
                      width: '100%',
                      padding: '10px 14px',
                      background: 'var(--bg-input)',
                      border: '1px solid var(--border-color)',
                      borderRadius: 'var(--radius-sm)',
                      color: 'var(--text-primary)',
                      fontSize: '13px',
                      outline: 'none',
                      cursor: 'pointer'
                    }}
                  >
                    <option value="Active">Active (Ready for dispatch)</option>
                    <option value="Pending Packet">Pending Packet</option>
                    <option value="Inactive">Inactive</option>
                  </select>
                </div>
              </div>

              {/* Address */}
              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '6px' }}>
                  Operating / Physical Address
                </label>
                <input
                  type="text"
                  placeholder="e.g. 1420 Main St, Suite 200, Dallas, TX 75201"
                  value={onboardAddress}
                  onChange={(e) => setOnboardAddress(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '10px 14px',
                    background: 'var(--bg-input)',
                    border: '1px solid var(--border-color)',
                    borderRadius: 'var(--radius-sm)',
                    color: 'var(--text-primary)',
                    fontSize: '13px',
                    outline: 'none'
                  }}
                />
              </div>

              {/* Vendor Packet PDF (Optional) */}
              <div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
                  <label style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-secondary)' }}>
                    Vendor Packet PDF Agreement
                  </label>
                  <span style={{ fontSize: '11px', color: 'var(--accent-primary-hover)', fontWeight: 600 }}>
                    Optional (can be added later)
                  </span>
                </div>

                <div
                  onClick={() => onboardFileInputRef.current?.click()}
                  style={{
                    border: '2px dashed var(--border-color)',
                    borderRadius: 'var(--radius-md)',
                    padding: '16px 20px',
                    textAlign: 'center',
                    background: onboardFile ? 'rgba(99, 102, 241, 0.08)' : 'var(--bg-input)',
                    cursor: 'pointer',
                    transition: 'border-color 0.15s ease',
                  }}
                >
                  <input
                    type="file"
                    ref={onboardFileInputRef}
                    accept=".pdf,.doc,.docx"
                    style={{ display: 'none' }}
                    onChange={(e) => {
                      if (e.target.files && e.target.files[0]) {
                        setOnboardFile(e.target.files[0]);
                      }
                    }}
                  />
                  {onboardFile ? (
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px' }}>
                      <span style={{ fontSize: '24px' }}>📄</span>
                      <div style={{ textAlign: 'left' }}>
                        <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)' }}>
                          {onboardFile.name}
                        </div>
                        <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                          {formatFileSize(onboardFile.size)} • Click to change
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setOnboardFile(null);
                        }}
                        style={{
                          marginLeft: '12px',
                          background: 'none',
                          border: 'none',
                          color: '#ef4444',
                          cursor: 'pointer',
                          fontSize: '14px'
                        }}
                      >
                        ✕ Remove
                      </button>
                    </div>
                  ) : (
                    <div>
                      <div style={{ fontSize: '24px', marginBottom: '4px' }}>📁</div>
                      <div style={{ fontSize: '13px', fontWeight: 500, color: 'var(--text-primary)' }}>
                        Click to upload signed Vendor Packet PDF
                      </div>
                      <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>
                        Supports PDF, DOC, DOCX up to 50MB (Leave blank if pending)
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Notes */}
              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '6px' }}>
                  Operational Notes & Comments
                </label>
                <textarea
                  rows={2}
                  placeholder="Specialties, equipment, service radius, or packet notes..."
                  value={onboardNotes}
                  onChange={(e) => setOnboardNotes(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '10px 14px',
                    background: 'var(--bg-input)',
                    border: '1px solid var(--border-color)',
                    borderRadius: 'var(--radius-sm)',
                    color: 'var(--text-primary)',
                    fontSize: '13px',
                    outline: 'none',
                    resize: 'vertical'
                  }}
                />
              </div>

              {/* Action Buttons */}
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '8px' }}>
                <button
                  type="button"
                  onClick={() => setShowOnboardModal(false)}
                  className="btn btn-ghost"
                  style={{ padding: '9px 18px', fontSize: '13px' }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={onboardSubmitting}
                  className="btn btn-primary"
                  style={{ padding: '9px 22px', fontSize: '13px', fontWeight: 600 }}
                >
                  {onboardSubmitting ? 'Onboarding...' : 'Complete Onboarding'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ============================================================== */}
      {/* EDIT CONTRACTOR MODAL */}
      {/* ============================================================== */}
      {editingContractor && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: 'rgba(0, 0, 0, 0.75)',
          backdropFilter: 'blur(4px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 1000,
          padding: '20px',
        }}>
          <div style={{
            background: 'var(--bg-card)',
            border: '1px solid var(--border-color)',
            borderRadius: 'var(--radius-lg)',
            width: '100%',
            maxWidth: '560px',
            maxHeight: '90vh',
            overflowY: 'auto',
            padding: '28px',
            boxShadow: 'var(--shadow-lg)',
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <div>
                <span style={{ fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--accent-primary-hover)' }}>
                  Update Contractor Info
                </span>
                <h2 style={{ fontSize: '18px', fontWeight: 800, color: 'var(--text-primary)', margin: '4px 0 0 0' }}>
                  {editingContractor.name}
                </h2>
              </div>
              <button
                onClick={() => setEditingContractor(null)}
                style={{ background: 'none', border: 'none', color: 'var(--text-muted)', fontSize: '20px', cursor: 'pointer' }}
              >
                ✕
              </button>
            </div>

            {editError && (
              <div style={{
                background: 'rgba(239, 68, 68, 0.1)',
                border: '1px solid rgba(239, 68, 68, 0.3)',
                borderRadius: 'var(--radius-sm)',
                padding: '10px 14px',
                color: '#ef4444',
                fontSize: '13px',
                marginBottom: '16px'
              }}>
                ⚠️ {editError}
              </div>
            )}

            <form onSubmit={handleEditSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '6px' }}>
                  Contractor / Crew Name
                </label>
                <input
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '10px 14px',
                    background: 'var(--bg-input)',
                    border: '1px solid var(--border-color)',
                    borderRadius: 'var(--radius-sm)',
                    color: 'var(--text-primary)',
                    fontSize: '13px',
                  }}
                />
              </div>

              {/* LLC reassignment (only HOD / Manager can reassign) */}
              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '6px' }}>
                  Bound LLC Entity
                </label>
                <select
                  disabled={!isSuperOrHodOrManager}
                  value={editLlcId}
                  onChange={(e) => setEditLlcId(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '10px 14px',
                    background: 'var(--bg-input)',
                    border: '1px solid var(--border-color)',
                    borderRadius: 'var(--radius-sm)',
                    color: 'var(--text-primary)',
                    fontSize: '13px',
                    opacity: isSuperOrHodOrManager ? 1 : 0.7,
                    cursor: isSuperOrHodOrManager ? 'pointer' : 'not-allowed'
                  }}
                >
                  {llcs.map(l => (
                    <option key={l.id} value={l.id}>{l.name}</option>
                  ))}
                </select>
                {!isSuperOrHodOrManager && (
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px' }}>
                    Only HOD and Managers can reassign a crew to another LLC
                  </div>
                )}
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '6px' }}>
                    Phone
                  </label>
                  <input
                    type="tel"
                    value={editPhone}
                    onChange={(e) => setEditPhone(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '10px 14px',
                      background: 'var(--bg-input)',
                      border: '1px solid var(--border-color)',
                      borderRadius: 'var(--radius-sm)',
                      color: 'var(--text-primary)',
                      fontSize: '13px',
                    }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '6px' }}>
                    Status
                  </label>
                  <select
                    value={editStatus}
                    onChange={(e) => setEditStatus(e.target.value as any)}
                    style={{
                      width: '100%',
                      padding: '10px 14px',
                      background: 'var(--bg-input)',
                      border: '1px solid var(--border-color)',
                      borderRadius: 'var(--radius-sm)',
                      color: 'var(--text-primary)',
                      fontSize: '13px',
                    }}
                  >
                    <option value="Active">Active</option>
                    <option value="Pending Packet">Pending Packet</option>
                    <option value="Inactive">Inactive</option>
                  </select>
                </div>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '6px' }}>
                  Address
                </label>
                <input
                  type="text"
                  value={editAddress}
                  onChange={(e) => setEditAddress(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '10px 14px',
                    background: 'var(--bg-input)',
                    border: '1px solid var(--border-color)',
                    borderRadius: 'var(--radius-sm)',
                    color: 'var(--text-primary)',
                    fontSize: '13px',
                  }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '6px' }}>
                  Notes
                </label>
                <textarea
                  rows={2}
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '10px 14px',
                    background: 'var(--bg-input)',
                    border: '1px solid var(--border-color)',
                    borderRadius: 'var(--radius-sm)',
                    color: 'var(--text-primary)',
                    fontSize: '13px',
                  }}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '10px' }}>
                <button
                  type="button"
                  onClick={() => setEditingContractor(null)}
                  className="btn btn-ghost"
                  style={{ padding: '8px 16px', fontSize: '13px' }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={editSubmitting}
                  className="btn btn-primary"
                  style={{ padding: '8px 20px', fontSize: '13px', fontWeight: 600 }}
                >
                  {editSubmitting ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ============================================================== */}
      {/* VENDOR PACKET PDF ATTACH / UPDATE MODAL */}
      {/* ============================================================== */}
      {packetModalContractor && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: 'rgba(0, 0, 0, 0.75)',
          backdropFilter: 'blur(4px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 1000,
          padding: '20px',
        }}>
          <div style={{
            background: 'var(--bg-card)',
            border: '1px solid var(--border-color)',
            borderRadius: 'var(--radius-lg)',
            width: '100%',
            maxWidth: '520px',
            padding: '28px',
            boxShadow: 'var(--shadow-lg)',
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <div>
                <span style={{ fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--accent-primary-hover)' }}>
                  Vendor Agreement Packet
                </span>
                <h2 style={{ fontSize: '18px', fontWeight: 800, color: 'var(--text-primary)', margin: '4px 0 0 0' }}>
                  {packetModalContractor.name}
                </h2>
              </div>
              <button
                onClick={() => setPacketModalContractor(null)}
                style={{ background: 'none', border: 'none', color: 'var(--text-muted)', fontSize: '20px', cursor: 'pointer' }}
              >
                ✕
              </button>
            </div>

            {/* Current Packet Info */}
            {packetModalContractor.vendor_packet_url ? (
              <div style={{
                background: 'rgba(99, 102, 241, 0.1)',
                border: '1px solid rgba(99, 102, 241, 0.25)',
                borderRadius: 'var(--radius-md)',
                padding: '14px 16px',
                marginBottom: '18px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '12px'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <span style={{ fontSize: '24px' }}>📄</span>
                  <div>
                    <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)' }}>
                      {packetModalContractor.vendor_packet_name || 'Vendor Packet Agreement'}
                    </div>
                    <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                      {formatFileSize(packetModalContractor.vendor_packet_size)}
                      {packetModalContractor.vendor_packet_uploaded_at && ` • Uploaded ${packetModalContractor.vendor_packet_uploaded_at}`}
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <a
                    href={packetModalContractor.vendor_packet_url}
                    target="_blank"
                    rel="noreferrer"
                    className="btn btn-secondary"
                    style={{ padding: '4px 10px', fontSize: '12px', textDecoration: 'none' }}
                  >
                    View
                  </a>
                  <button
                    onClick={() => handlePacketRemove(packetModalContractor)}
                    className="btn btn-ghost"
                    style={{ padding: '4px 8px', fontSize: '12px', color: '#ef4444' }}
                    title="Remove agreement"
                  >
                    🗑️
                  </button>
                </div>
              </div>
            ) : (
              <div style={{
                background: 'rgba(245, 158, 11, 0.08)',
                border: '1px solid rgba(245, 158, 11, 0.25)',
                borderRadius: 'var(--radius-md)',
                padding: '12px 16px',
                marginBottom: '18px',
                fontSize: '12px',
                color: '#fbbf24',
                display: 'flex',
                alignItems: 'center',
                gap: '10px'
              }}>
                <span>⚠️</span>
                <span>No vendor packet agreement is currently attached for this crew.</span>
              </div>
            )}

            {packetError && (
              <div style={{
                background: 'rgba(239, 68, 68, 0.1)',
                border: '1px solid rgba(239, 68, 68, 0.3)',
                borderRadius: 'var(--radius-sm)',
                padding: '10px 14px',
                color: '#ef4444',
                fontSize: '13px',
                marginBottom: '16px'
              }}>
                ⚠️ {packetError}
              </div>
            )}

            <form onSubmit={handlePacketUpload}>
              <div
                onClick={() => packetFileInputRef.current?.click()}
                style={{
                  border: '2px dashed var(--border-color)',
                  borderRadius: 'var(--radius-md)',
                  padding: '24px 20px',
                  textAlign: 'center',
                  background: packetFile ? 'rgba(99, 102, 241, 0.08)' : 'var(--bg-input)',
                  cursor: 'pointer',
                  marginBottom: '18px'
                }}
              >
                <input
                  type="file"
                  ref={packetFileInputRef}
                  accept=".pdf,.doc,.docx"
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    if (e.target.files && e.target.files[0]) {
                      setPacketFile(e.target.files[0]);
                    }
                  }}
                />
                {packetFile ? (
                  <div>
                    <span style={{ fontSize: '32px' }}>📄</span>
                    <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)', marginTop: '4px' }}>
                      {packetFile.name}
                    </div>
                    <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                      {formatFileSize(packetFile.size)} • Click to select a different file
                    </div>
                  </div>
                ) : (
                  <div>
                    <span style={{ fontSize: '32px' }}>📁</span>
                    <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)', marginTop: '4px' }}>
                      {packetModalContractor.vendor_packet_url ? 'Upload replacement Vendor Packet PDF' : 'Upload Vendor Packet PDF'}
                    </div>
                    <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>
                      Select a signed agreement PDF or DOC up to 50MB
                    </div>
                  </div>
                )}
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
                <button
                  type="button"
                  onClick={() => setPacketModalContractor(null)}
                  className="btn btn-ghost"
                  style={{ padding: '8px 16px', fontSize: '13px' }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!packetFile || packetSubmitting}
                  className="btn btn-primary"
                  style={{
                    padding: '8px 20px',
                    fontSize: '13px',
                    fontWeight: 600,
                    opacity: !packetFile ? 0.6 : 1,
                    cursor: !packetFile ? 'not-allowed' : 'pointer'
                  }}
                >
                  {packetSubmitting ? 'Uploading...' : 'Save Agreement PDF'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ============================================================== */}
      {/* DELETE CONFIRMATION MODAL */}
      {/* ============================================================== */}
      {deletingContractor && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: 'rgba(0, 0, 0, 0.75)',
          backdropFilter: 'blur(4px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 1000,
          padding: '20px',
        }}>
          <div style={{
            background: 'var(--bg-card)',
            border: '1px solid var(--border-color)',
            borderRadius: 'var(--radius-lg)',
            width: '100%',
            maxWidth: '440px',
            padding: '24px',
            boxShadow: 'var(--shadow-lg)',
            textAlign: 'center'
          }}>
            <div style={{ fontSize: '40px', marginBottom: '12px' }}>⚠️</div>
            <h3 style={{ fontSize: '18px', fontWeight: 800, color: 'var(--text-primary)', marginBottom: '8px' }}>
              Delete Contractor / Crew?
            </h3>
            <p style={{ color: 'var(--text-secondary)', fontSize: '13px', lineHeight: 1.5, marginBottom: '20px' }}>
              Are you sure you want to remove <strong>&ldquo;{deletingContractor.name}&rdquo;</strong> from {deletingContractor.llc_name || 'Preservation'}? Any uploaded agreement packets will also be removed.
            </p>
            <div style={{ display: 'flex', justifyContent: 'center', gap: '12px' }}>
              <button
                type="button"
                onClick={() => setDeletingContractor(null)}
                className="btn btn-ghost"
                style={{ padding: '8px 18px', fontSize: '13px' }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDeleteContractor}
                style={{
                  padding: '8px 20px',
                  fontSize: '13px',
                  fontWeight: 600,
                  background: '#dc2626',
                  color: '#fff',
                  border: 'none',
                  borderRadius: 'var(--radius-sm)',
                  cursor: 'pointer'
                }}
              >
                Yes, Delete Crew
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
