'use client';

import { useState, useEffect, FormEvent } from 'react';
import Link from 'next/link';
import { useAuth, isAdmin } from '@/contexts/AuthContext';
import { useDepartment } from '@/contexts/DepartmentContext';

type CroMember = { id: number; name: string; email: string };
type LlcItem = { id: number; name: string };
type ClientItem = { id: number; name: string };
type Team = {
  id: number;
  name: string;
  department?: string;
  description: string | null;
  created_at: string;
  updated_at: string;
  members?: CroMember[];
  llcs?: LlcItem[];
  clients?: ClientItem[];
  member_count?: number;
  llc_count?: number;
  client_count?: number;
  wo_count?: number;
};

export default function TeamsAdminPage() {
  const { user } = useAuth();
  const { activeDepartment, currentDepartment } = useDepartment();
  const [teams, setTeams] = useState<Team[]>([]);
  const [availableCros, setAvailableCros] = useState<CroMember[]>([]);
  const [availableLlcs, setAvailableLlcs] = useState<LlcItem[]>([]);
  const [availableClients, setAvailableClients] = useState<ClientItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Modal State
  const [showModal, setShowModal] = useState(false);
  const [editingTeam, setEditingTeam] = useState<Team | null>(null);
  const [teamName, setTeamName] = useState('');
  const [teamDescription, setTeamDescription] = useState('');
  const [selectedCroIds, setSelectedCroIds] = useState<number[]>([]);
  const [selectedLlcIds, setSelectedLlcIds] = useState<number[]>([]);
  const [selectedClientIds, setSelectedClientIds] = useState<number[]>([]);
  const [modalSubmitting, setModalSubmitting] = useState(false);
  const [modalError, setModalError] = useState('');

  // Delete State
  const [deletingId, setDeletingId] = useState<number | null>(null);

  const showToast = (type: 'success' | 'error', message: string) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 3500);
  };

  const loadData = async () => {
    setLoading(true);
    try {
      const deptQuery = activeDepartment ? `?department=${encodeURIComponent(activeDepartment)}` : '';
      const [teamsRes, usersRes, llcsRes, clientsRes] = await Promise.all([
        fetch(`/api/cro-teams${deptQuery}`).then(r => r.json()),
        fetch(`/api/users${deptQuery}`).then(r => r.json()),
        fetch(`/api/llcs${deptQuery}`).then(r => r.json()),
        fetch(`/api/clients${deptQuery}`).then(r => r.json()),
      ]);

      setTeams(teamsRes.teams || []);
      const users = usersRes.users || [];
      setAvailableCros(users.filter((u: any) => u.role === 'CRO' && u.active === 1));
      setAvailableLlcs(llcsRes.llcs || []);
      setAvailableClients(clientsRes.clients || []);
    } catch {
      showToast('error', 'Failed to load teams data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [activeDepartment]);

  const openCreateModal = () => {
    setEditingTeam(null);
    setTeamName('');
    setTeamDescription('');
    setSelectedCroIds([]);
    setSelectedLlcIds([]);
    setSelectedClientIds([]);
    setModalError('');
    setShowModal(true);
  };

  const openEditModal = (t: Team) => {
    setEditingTeam(t);
    setTeamName(t.name);
    setTeamDescription(t.description || '');
    setSelectedCroIds(t.members ? t.members.map(m => m.id) : []);
    setSelectedLlcIds(t.llcs ? t.llcs.map(l => l.id) : []);
    setSelectedClientIds(t.clients ? t.clients.map(c => c.id) : []);
    setModalError('');
    setShowModal(true);
  };

  const handleSaveTeam = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = teamName.trim();
    if (!trimmed) {
      setModalError('Team name is required');
      return;
    }

    setModalSubmitting(true);
    setModalError('');

    try {
      const url = editingTeam ? `/api/cro-teams/${editingTeam.id}` : '/api/cro-teams';
      const method = editingTeam ? 'PUT' : 'POST';

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: trimmed,
          department: activeDepartment,
          description: teamDescription.trim() || null,
          cro_ids: selectedCroIds,
          llc_ids: selectedLlcIds,
          client_ids: selectedClientIds,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setModalError(data.error || 'Failed to save team');
        return;
      }

      showToast('success', editingTeam ? `Team "${trimmed}" updated successfully` : `Team "${trimmed}" created successfully`);
      setShowModal(false);
      loadData();
    } catch {
      setModalError('Network error while saving team');
    } finally {
      setModalSubmitting(false);
    }
  };

  const handleDeleteTeam = async (team: Team) => {
    if (!window.confirm(`Are you sure you want to delete team "${team.name}"? Assigned LLCs and work orders will be unlinked, but no work order data or history logs will be lost.`)) {
      return;
    }

    setDeletingId(team.id);
    try {
      const res = await fetch(`/api/cro-teams/${team.id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) {
        showToast('error', data.error || 'Failed to delete team');
        return;
      }
      showToast('success', data.message || `Team "${team.name}" deleted`);
      loadData();
    } catch {
      showToast('error', 'Network error deleting team');
    } finally {
      setDeletingId(null);
    }
  };

  const toggleCroId = (id: number) => {
    setSelectedCroIds(prev =>
      prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
    );
  };

  const toggleLlcId = (id: number) => {
    setSelectedLlcIds(prev =>
      prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
    );
  };

  const toggleClientId = (id: number) => {
    setSelectedClientIds(prev =>
      prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
    );
  };

  if (!user || !isAdmin(user.role)) {
    return (
      <div className="empty-state">
        <div className="icon">🔒</div>
        <h3>Access Restricted</h3>
        <p>CRO Team management is reserved for Head of Department (HOD) and Managers.</p>
        <Link href="/dashboard" className="btn btn-primary" style={{ marginTop: '16px' }}>
          Back to Dashboard
        </Link>
      </div>
    );
  }

  const filteredTeams = teams.filter(t => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      t.name.toLowerCase().includes(q) ||
      (t.description && t.description.toLowerCase().includes(q)) ||
      (t.members && t.members.some(m => m.name.toLowerCase().includes(q))) ||
      (t.llcs && t.llcs.some(l => l.name.toLowerCase().includes(q))) ||
      (t.clients && t.clients.some(c => c.name.toLowerCase().includes(q)))
    );
  });

  return (
    <>
      {toast && (
        <div className={`toast toast-${toast.type}`}>
          {toast.type === 'success' ? '✓' : '⚠️'} {toast.message}
        </div>
      )}

      <div className="page-header">
        <div className="page-header-row">
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <h2>CRO Teams & LLC Assignments</h2>
              {currentDepartment && (
                <span className="badge" style={{
                  background: `${currentDepartment.color}20`,
                  color: currentDepartment.color,
                  border: `1px solid ${currentDepartment.color}40`,
                  fontSize: '12px',
                  fontWeight: 600,
                  padding: '3px 10px',
                  borderRadius: '20px',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px'
                }}>
                  {currentDepartment.icon} {currentDepartment.short_name || currentDepartment.name}
                </span>
              )}
            </div>
            <p>
              HOD and Managers can create teams with CRO members for <strong>{currentDepartment?.name || 'the department'}</strong>. Teams are assigned LLCs and handle their work orders collectively. Member updates do not break work order assignments, while audit logs retain individual CRO accountability.
            </p>
          </div>
          <button type="button" className="btn btn-primary" onClick={openCreateModal}>
            ➕ Create Team
          </button>
        </div>
      </div>

      {/* Info Notice Banner */}
      <div style={{
        padding: '14px 18px',
        background: 'rgba(99, 102, 241, 0.08)',
        border: '1px solid rgba(99, 102, 241, 0.25)',
        borderRadius: 'var(--radius-md)',
        marginBottom: '20px',
        fontSize: '13px',
        lineHeight: 1.5,
        color: 'var(--text-secondary)'
      }}>
        💡 <strong>Department-Specific Teams:</strong> Teams belong strictly to <strong>{currentDepartment?.name || 'this department'}</strong>. Even if the company operates under LLCs shared or named similarly across departments, teams and their member assignments remain fully isolated and distinct per department.
      </div>

      {/* Search Bar */}
      <div className="card" style={{ padding: '12px 16px', marginBottom: '20px', display: 'flex', gap: '12px', alignItems: 'center' }}>
        <span style={{ fontSize: '16px', opacity: 0.6 }}>🔍</span>
        <input
          type="text"
          className="form-input"
          style={{ border: 'none', background: 'transparent', padding: '4px 0', fontSize: '14px', width: '100%' }}
          placeholder="Search teams by name, CRO member, or assigned LLC..."
          value={search}
          onChange={e => setSearch(e.target.value)}
        />
        {search && (
          <button className="btn btn-ghost btn-sm" onClick={() => setSearch('')}>
            Clear
          </button>
        )}
      </div>

      {loading ? (
        <div className="loading-spinner"><div className="spinner" /></div>
      ) : filteredTeams.length === 0 ? (
        <div className="empty-state">
          <div className="icon">🛡️</div>
          <h3>{search ? 'No matching teams found' : `No Teams created for ${currentDepartment?.name || 'this department'} yet`}</h3>
          <p>{search ? 'Try adjusting your search query.' : `Create your first team to assign CRO members and link ${currentDepartment?.short_name || currentDepartment?.name || ''} LLCs.`}</p>
          {!search && (
            <button className="btn btn-primary" onClick={openCreateModal} style={{ marginTop: '14px' }}>
              ➕ Create First Team
            </button>
          )}
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(360px, 1fr))', gap: '20px' }}>
          {filteredTeams.map(t => (
            <div key={t.id} className="card" style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
              <div className="card-header" style={{ paddingBottom: '12px', borderBottom: '1px solid var(--border-secondary)' }}>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span style={{ fontSize: '20px' }}>🛡️</span>
                    <h3 className="card-title" style={{ fontSize: '16px' }}>{t.name}</h3>
                  </div>
                  {t.description && (
                    <p style={{ margin: '4px 0 0', fontSize: '13px', color: 'var(--text-muted)' }}>
                      {t.description}
                    </p>
                  )}
                </div>
                <span className="tag" style={{ background: 'rgba(16, 185, 129, 0.12)', color: 'var(--success)', fontWeight: 600 }}>
                  {t.wo_count || 0} WOs
                </span>
              </div>

              <div style={{ padding: '16px 20px', flex: 1, display: 'flex', flexDirection: 'column', gap: '16px' }}>
                {/* CRO Members */}
                <div>
                  <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: '8px', letterSpacing: '0.04em' }}>
                    CRO Members ({t.members?.length || 0})
                  </div>
                  {t.members && t.members.length > 0 ? (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                      {t.members.map(m => (
                        <span key={m.id} style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '5px',
                          background: 'rgba(99, 102, 241, 0.12)',
                          border: '1px solid rgba(99, 102, 241, 0.25)',
                          borderRadius: '6px',
                          padding: '3px 8px',
                          fontSize: '12px',
                          color: 'var(--accent-primary-hover)',
                          fontWeight: 500,
                        }}>
                          👤 {m.name}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <div style={{ fontSize: '13px', color: 'var(--text-muted)', fontStyle: 'italic' }}>
                      No CRO members assigned yet.
                    </div>
                  )}
                </div>

                {/* Assigned LLCs */}
                <div>
                  <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: '8px', letterSpacing: '0.04em' }}>
                    Assigned LLCs ({t.llcs?.length || 0})
                  </div>
                  {t.llcs && t.llcs.length > 0 ? (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                      {t.llcs.map(l => (
                        <span key={l.id} style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '5px',
                          background: 'rgba(245, 158, 11, 0.12)',
                          border: '1px solid rgba(245, 158, 11, 0.25)',
                          borderRadius: '6px',
                          padding: '3px 8px',
                          fontSize: '12px',
                          color: '#d97706',
                          fontWeight: 500,
                        }}>
                          🏛️ {l.name}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <div style={{ fontSize: '13px', color: 'var(--text-muted)', fontStyle: 'italic' }}>
                      No LLCs assigned yet.
                    </div>
                  )}
                </div>

                {/* Optional Clients */}
                <div>
                  <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: '8px', letterSpacing: '0.04em', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <span>Optional Clients ({t.clients?.length || 0})</span>
                    <span style={{ fontSize: '11px', textTransform: 'none', fontWeight: 400, color: 'var(--text-muted)' }}>(scoped to team LLCs)</span>
                  </div>
                  {t.clients && t.clients.length > 0 ? (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                      {t.clients.map(c => (
                        <span key={c.id} style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '5px',
                          background: 'rgba(16, 185, 129, 0.12)',
                          border: '1px solid rgba(16, 185, 129, 0.25)',
                          borderRadius: '6px',
                          padding: '3px 8px',
                          fontSize: '12px',
                          color: 'var(--success)',
                          fontWeight: 500,
                        }}>
                          🎯 {c.name}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <div style={{ fontSize: '13px', color: 'var(--text-muted)', fontStyle: 'italic' }}>
                      No optional clients assigned.
                    </div>
                  )}
                </div>
              </div>

              <div style={{
                padding: '12px 20px',
                borderTop: '1px solid var(--border-secondary)',
                background: 'var(--bg-secondary)',
                display: 'flex',
                justifyContent: 'flex-end',
                gap: '8px'
              }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => openEditModal(t)}
                  title="Edit team details, members, and LLCs"
                >
                  ✏️ Edit Team
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  style={{ color: 'var(--error)' }}
                  onClick={() => handleDeleteTeam(t)}
                  disabled={deletingId === t.id}
                  title="Delete this team"
                >
                  {deletingId === t.id ? 'Deleting...' : '🗑️ Delete'}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Create / Edit Team Modal */}
      {showModal && (
        <div className="modal-overlay" onClick={() => !modalSubmitting && setShowModal(false)}>
          <div className="modal" style={{ maxWidth: '580px' }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h3>
                {editingTeam ? `Edit Team: ${editingTeam.name}` : `Create New Team (${currentDepartment?.short_name || currentDepartment?.name || activeDepartment})`}
              </h3>
              <button
                type="button"
                className="btn btn-ghost btn-icon"
                onClick={() => !modalSubmitting && setShowModal(false)}
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveTeam}>
              <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                {modalError && (
                  <div style={{
                    padding: '10px 14px',
                    background: 'rgba(239, 68, 68, 0.12)',
                    border: '1px solid rgba(239, 68, 68, 0.3)',
                    borderRadius: 'var(--radius-sm)',
                    color: 'var(--error)',
                    fontSize: '13px'
                  }}>
                    ⚠️ {modalError}
                  </div>
                )}

                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label">Team Name *</label>
                  <input
                    type="text"
                    className="form-input"
                    placeholder="e.g. Northeast CRO Team, Metro Operations"
                    value={teamName}
                    onChange={e => setTeamName(e.target.value)}
                    required
                    autoFocus
                  />
                </div>

                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label">Description (Optional)</label>
                  <input
                    type="text"
                    className="form-input"
                    placeholder="e.g. Handles New York & New Jersey client LLCs"
                    value={teamDescription}
                    onChange={e => setTeamDescription(e.target.value)}
                  />
                </div>

                {/* CRO Members Multi-Select */}
                <div>
                  <label className="form-label" style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>Select CRO Members ({currentDepartment?.short_name || 'Department'})</span>
                    <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{selectedCroIds.length} selected</span>
                  </label>
                  <div style={{
                    maxHeight: '150px',
                    overflowY: 'auto',
                    border: '1px solid var(--border-primary)',
                    borderRadius: 'var(--radius-md)',
                    padding: '8px 12px',
                    background: 'var(--bg-primary)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '6px'
                  }}>
                    {availableCros.length === 0 ? (
                      <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>No active CRO users found for {currentDepartment?.name || 'this department'}.</div>
                    ) : (
                      availableCros.map(c => {
                        const checked = selectedCroIds.includes(c.id);
                        return (
                          <label key={c.id} style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '13px', padding: '4px 0' }}>
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleCroId(c.id)}
                            />
                            <span style={{ fontWeight: checked ? 600 : 400 }}>{c.name}</span>
                            <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>({c.email})</span>
                          </label>
                        );
                      })
                    )}
                  </div>
                </div>

                {/* LLCs Multi-Select */}
                <div>
                  <label className="form-label" style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>Assign LLCs to this Team ({currentDepartment?.short_name || 'Department'})</span>
                    <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{selectedLlcIds.length} selected</span>
                  </label>
                  <div style={{
                    maxHeight: '150px',
                    overflowY: 'auto',
                    border: '1px solid var(--border-primary)',
                    borderRadius: 'var(--radius-md)',
                    padding: '8px 12px',
                    background: 'var(--bg-primary)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '6px'
                  }}>
                    {availableLlcs.length === 0 ? (
                      <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>No LLCs registered yet for {currentDepartment?.name || 'this department'}.</div>
                    ) : (
                      availableLlcs.map(l => {
                        const checked = selectedLlcIds.includes(l.id);
                        return (
                          <label key={l.id} style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '13px', padding: '4px 0' }}>
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleLlcId(l.id)}
                            />
                            <span style={{ fontWeight: checked ? 600 : 400 }}>{l.name}</span>
                          </label>
                        );
                      })
                    )}
                  </div>
                </div>

                {/* Optional Clients Multi-Select */}
                <div>
                  <label className="form-label" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span>🎯 Optional Clients (Cross-LLC Routing)</span>
                    <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{selectedClientIds.length} selected</span>
                  </label>
                  <p style={{ margin: '0 0 6px 0', fontSize: '11px', color: 'var(--text-muted)', lineHeight: 1.4 }}>
                    Work orders from these clients will be visible to this team even if the work order&apos;s LLC is not assigned to this team.
                  </p>
                  <div style={{
                    maxHeight: '150px',
                    overflowY: 'auto',
                    border: '1px solid var(--border-primary)',
                    borderRadius: 'var(--radius-md)',
                    padding: '8px 12px',
                    background: 'var(--bg-primary)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '6px'
                  }}>
                    {availableClients.length === 0 ? (
                      <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>No clients registered yet for {currentDepartment?.name || 'this department'}.</div>
                    ) : (
                      availableClients.map(c => {
                        const checked = selectedClientIds.includes(c.id);
                        return (
                          <label key={c.id} style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '13px', padding: '4px 0' }}>
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleClientId(c.id)}
                            />
                            <span style={{ fontWeight: checked ? 600 : 400 }}>{c.name}</span>
                          </label>
                        );
                      })
                    )}
                  </div>
                </div>
              </div>

              <div className="modal-footer">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setShowModal(false)}
                  disabled={modalSubmitting}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={modalSubmitting || !teamName.trim()}
                >
                  {modalSubmitting ? 'Saving...' : editingTeam ? 'Update Team' : 'Create Team'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
